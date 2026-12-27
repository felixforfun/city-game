import { describe, expect, it, vi } from "vitest";
import * as THREE from "three";

import { GroundLayer } from "../src/world/ground-layer";
import {
  assignRoadMaterials,
  createRoadMaterials,
} from "../src/world/roads-material";
import {
  buildBenchGeometry,
  buildFountainGeometry,
  buildLampGeometry,
  buildTreeGeometry,
  buildUmbrellaGeometry,
  buildWallGeometry,
  PropsLayer,
} from "../src/world/props-layer";
import { createWaterMaterial, WaterLayer } from "../src/world/water-layer";
import {
  parseTimeParam,
  SKY_PRESETS,
  SkyDome,
} from "../src/world/sky";
import {
  installGameApi,
  installPositionPicker,
  type GameApi,
  type GameApiContext,
} from "../src/core/game-api";
import { installShotMode, type ShotSpec } from "../src/core/shot-mode";
import type { CityPack, Manifest } from "../src/world/city-pack";

function packWith(): CityPack {
  const manifest: Manifest = {
    city: "_fixture",
    version: "test",
    frame: { crs: "EPSG:25832", origin: [500000, 5300000], h0: 100 },
    chunkSize: 250,
    chunks: [],
  };
  return {
    manifest,
    content: {},
    i18n: {},
    url: (rel: string) => `http://test/${rel}`,
    file: (rel: string) => `http://test/build/${rel}`,
  };
}

/** R16 negative control: every test below has a wrong-input counterpart. */

function meshNamed(name: string): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1));
  mesh.name = name;
  mesh.material = new THREE.MeshStandardMaterial();
  return mesh;
}

describe("A2.5-thin road materials", () => {
  it("creates distinct asphalt and cobble materials", () => {
    const mats = createRoadMaterials();
    expect(mats.asphalt.name).toBe("road-asphalt");
    expect(mats.cobble.name).toBe("road-cobble");
    expect(mats.paint.name).toBe("road-marking");
    expect(mats.asphalt).not.toBe(mats.cobble);
    expect(mats.paint).not.toBe(mats.asphalt);
    expect(typeof mats.asphalt.onBeforeCompile).toBe("function");
  });

  it("assigns asphalt to roads/bridges, cobble to sidewalks/plazas/piers", () => {
    const mats = createRoadMaterials();
    const root = new THREE.Group();
    root.add(
      meshNamed("roads"),
      meshNamed("roads_3"),
      meshNamed("road_markings"),
      meshNamed("bridges"),
      meshNamed("sidewalks"),
      meshNamed("plazas_1"),
      meshNamed("piers"),
      meshNamed("walls"),
      meshNamed("roofs"),
      meshNamed("unrelated"),
    );
    expect(assignRoadMaterials(root, mats)).toBe(7);
    const byName = (n: string) =>
      (root.getObjectByName(n) as THREE.Mesh).material === mats.asphalt;
    expect(byName("roads")).toBe(true);
    expect(byName("bridges")).toBe(true);
    expect((root.getObjectByName("road_markings") as THREE.Mesh).material).toBe(
      mats.paint,
    );
    expect((root.getObjectByName("sidewalks") as THREE.Mesh).material).toBe(
      mats.cobble,
    );
    expect((root.getObjectByName("plazas_1") as THREE.Mesh).material).toBe(
      mats.cobble,
    );
    expect((root.getObjectByName("walls") as THREE.Mesh).material).not.toBe(
      mats.asphalt,
    );
  });

  it("negative control: unknown names are left untouched", () => {
    const mats = createRoadMaterials();
    const root = new THREE.Group();
    const stranger = meshNamed("traffic_cones");
    root.add(stranger);
    const before = stranger.material;
    expect(assignRoadMaterials(root, mats)).toBe(0);
    expect(stranger.material).toBe(before);
  });
});

describe("A2.7-thin prop geometries", () => {
  it("builds merged, y-grounded geometries", () => {
    for (const g of [
      buildTreeGeometry(),
      buildLampGeometry(),
      buildBenchGeometry(),
      buildWallGeometry(),
      buildFountainGeometry(),
      buildUmbrellaGeometry(),
    ]) {
      expect(g).toBeInstanceOf(THREE.BufferGeometry);
      g.computeBoundingBox();
      expect(g.boundingBox!.min.y).toBeGreaterThanOrEqual(-0.01);
      expect(g.boundingBox!.max.y).toBeGreaterThan(0.3);
    }
  });

  it("wall has white plaster + terracotta coping and fountain is a wall stele", () => {
    const wall = buildWallGeometry();
    wall.computeBoundingBox();
    const wc = wall.getAttribute("color");
    expect(wc).toBeTruthy();
    expect(wall.boundingBox!.max.z).toBeGreaterThan(0.19); // coping overhang
    const fountain = buildFountainGeometry();
    fountain.computeBoundingBox();
    // Stele is tall and shallow; benches spread wider than the basin.
    expect(fountain.boundingBox!.max.y).toBeGreaterThan(2.2);
    expect(fountain.boundingBox!.max.x - fountain.boundingBox!.min.x).toBeGreaterThan(3.2);
    expect(fountain.boundingBox!.max.z).toBeGreaterThan(0.6);
    expect(fountain.boundingBox!.min.z).toBeLessThan(-0.7);
  });
});

describe("A2.7-thin PropsLayer instancing", () => {
  function packWith(files: Record<string, string | undefined>): CityPack {
    const manifest: Manifest = {
      city: "_fixture",
      version: "test",
      frame: { crs: "EPSG:25832", origin: [500000, 5300000], h0: 100 },
      chunkSize: 250,
      chunks: [
        {
          id: "c_0_0",
          ix: 0,
          iz: 0,
          tier: "hero",
          district: "",
          files: { props: files.props ?? "chunks/c_0_0/props.json" },
        },
      ],
    };
    return {
      manifest,
      content: {},
      i18n: {},
      url: (rel: string) => `http://test/${rel}`,
      file: (rel: string) => `http://test/build/${rel}`,
    };
  }

  it("instances one mesh per rendered type and skips unrendered types", async () => {
    const fetchMock = (url: string | URL): Promise<Response> => {
      if (!String(url).endsWith("props.json")) {
        return Promise.resolve(new Response("{}", { status: 404 }));
      }
      return Promise.resolve(
        new Response(
          JSON.stringify({
            instances: {
              tree: [[1, 2, 3, 90, 1.2]],
              lamp_street: [[5, 2, 7, 0]],
              bench: [[9, 2, 1, 45]],
              wall: [[10, 2, 4, 30, 5.5, 2.5]],
              fountain: [[1, 2, 8, 0, 1]],
              cafe_umbrella: [[3, 2, 8, 12, 1]],
              car_parked: [[0, 2, 0, 0]], // A2.7 full card
              unknown_type: [[0, 0, 0, 0]], // negative control
            },
          }),
        ),
      );
    };
    const realFetch = globalThis.fetch;
    globalThis.fetch = fetchMock as typeof fetch;
    try {
      const scene = new THREE.Scene();
      const layer = new PropsLayer(packWith({}), scene);
      const added = await layer.add("c_0_0");
      expect(added).toBe(6); // tree, lamp, bench, wall, fountain, umbrella
      expect(layer.meshCount).toBe(6);
      const wallMesh = scene.children.find(
        (c) => c instanceof THREE.InstancedMesh && c.name === "props:wall",
      ) as THREE.InstancedMesh | undefined;
      expect(wallMesh).toBeTruthy();
      const mat4 = new THREE.Matrix4();
      wallMesh!.getMatrixAt(0, mat4);
      const wallScale = new THREE.Vector3();
      mat4.decompose(new THREE.Vector3(), new THREE.Quaternion(), wallScale);
      expect(wallScale.x).toBeCloseTo(5.5);
      expect(wallScale.y).toBeCloseTo(2.5);
      const tree = scene.children.find(
        (c) => c instanceof THREE.InstancedMesh,
      ) as THREE.InstancedMesh;
      expect(tree.count).toBe(1);
      // re-add is idempotent
      expect(await layer.add("c_0_0")).toBe(0);
      layer.remove("c_0_0");
      expect(layer.meshCount).toBe(0);
    } finally {
      globalThis.fetch = realFetch;
    }
  });

  it("applies knocked lamp transforms before and after the props chunk resolves", async () => {
    const realFetch = globalThis.fetch;
    globalThis.fetch = ((url: string | URL) => {
      if (String(url).endsWith("props.json")) {
        return Promise.resolve(new Response(JSON.stringify({
          instances: { lamp_street: [[5, 2, 7, 0, 1]] },
        })));
      }
      return Promise.resolve(new Response("{}", { status: 404 }));
    }) as typeof fetch;
    try {
      const scene = new THREE.Scene();
      const layer = new PropsLayer(packWith({}), scene);
      const q1 = new THREE.Quaternion().setFromAxisAngle(
        new THREE.Vector3(1, 0, 0), Math.PI / 2,
      );
      layer.updateLamp("c_0_0", 0, { x: 5, y: 2, z: 7 },
        { x: q1.x, y: q1.y, z: q1.z, w: q1.w });
      expect(await layer.add("c_0_0")).toBe(1);
      const lamp = scene.children.find(
        (c) => c instanceof THREE.InstancedMesh && c.name === "props:lamp_street",
      ) as THREE.InstancedMesh;
      expect(lamp.frustumCulled).toBe(false);
      const m = new THREE.Matrix4();
      const p = new THREE.Vector3();
      const q = new THREE.Quaternion();
      lamp.getMatrixAt(0, m);
      m.decompose(p, q, new THREE.Vector3());
      expect(p.x).toBeCloseTo(5);
      expect(p.y).toBeCloseTo(2);
      expect(p.z).toBeCloseTo(7);
      expect(q.angleTo(q1)).toBeLessThan(1e-3);

      const q2 = new THREE.Quaternion().setFromAxisAngle(
        new THREE.Vector3(0, 0, 1), Math.PI / 2,
      );
      layer.updateLamp("c_0_0", 0, { x: 6, y: 1, z: 8 },
        { x: q2.x, y: q2.y, z: q2.z, w: q2.w });
      lamp.getMatrixAt(0, m);
      m.decompose(p, q, new THREE.Vector3());
      expect(p.x).toBeCloseTo(6);
      expect(p.z).toBeCloseTo(8);
      expect(q.angleTo(q2)).toBeLessThan(1e-3);

      // Negative control: an unknown instance index is stored harmlessly.
      layer.updateLamp("c_0_0", 5, { x: 0, y: 0, z: 0 },
        { x: 0, y: 0, z: 0, w: 1 });
      lamp.getMatrixAt(0, m);
      m.decompose(p, q, new THREE.Vector3());
      expect(p.x).toBeCloseTo(6);
      layer.remove("c_0_0");
    } finally {
      globalThis.fetch = realFetch;
    }
  });

  it("negative control: missing props.json adds nothing", async () => {
    const realFetch = globalThis.fetch;
    globalThis.fetch = (() =>
      Promise.resolve(new Response("{}", { status: 404 }))) as typeof fetch;
    try {
      const scene = new THREE.Scene();
      const layer = new PropsLayer(packWith({ props: undefined }), scene);
      expect(await layer.add("c_0_0")).toBe(0);
    } finally {
      globalThis.fetch = realFetch;
    }
  });
});

describe("A2.6-thin water", () => {
  it("water material is transparent with a fresnel patch", () => {
    const mat = createWaterMaterial({ skyColor: 0x88aacc });
    expect(mat.transparent).toBe(true);
    expect(mat.opacity).toBeLessThan(1);
    expect(mat.side).toBe(THREE.DoubleSide);
    expect(typeof mat.onBeforeCompile).toBe("function");
  });

  it("WaterLayer without entries loads nothing (negative control)", async () => {
    const manifest: Manifest = {
      city: "_fixture",
      version: "test",
      frame: { crs: "EPSG:25832", origin: [500000, 5300000], h0: 100 },
      chunkSize: 250,
      chunks: [],
    };
    const pack: CityPack = {
      manifest,
      content: {},
      i18n: {},
      url: (rel: string) => `http://test/${rel}`,
      file: (rel: string) => `http://test/build/${rel}`,
    };
    const scene = new THREE.Scene();
    const layer = new WaterLayer(pack, scene);
    expect(await layer.loadAll()).toBe(0);
    expect(layer.meshCount).toBe(0);
  });
});

describe("A2.3-thin ground layer retry", () => {
  const g = globalThis as unknown as Record<string, unknown>;
  const saved: Record<string, unknown> = {};

  // minimal 2d-context stub for the atlas canvas
  const ctxStub = {
    fillStyle: "", strokeStyle: "", lineWidth: 1,
    fillRect: () => {}, beginPath: () => {},
    moveTo: () => {}, lineTo: () => {}, stroke: () => {},
  };
  const canvasStub = {
    width: 0, height: 0,
    getContext: () => ctxStub,
  };

  function stubEnv(failGroundPngTimes: number): string[] {
    saved.document = g.document;
    saved.createImageBitmap = g.createImageBitmap;
    saved.fetch = g.fetch;
    g.document = { createElement: () => canvasStub };
    g.createImageBitmap = async () => ({ width: 4, height: 4 });
    const urls: string[] = [];
    let pngFails = failGroundPngTimes;
    g.fetch = (async (input: string | URL) => {
      const url = String(input);
      urls.push(url);
      if (url.endsWith("g.png") && pngFails-- > 0) {
        return new Response("missing", { status: 404 });
      }
      if (url.endsWith("m.json")) {
        return new Response(JSON.stringify({
          terrain: { step: 5, n: 2, min: 1, scale: 0.01 },
          ground: { step: 5, n: 2 },
        }), { status: 200 });
      }
      // terrain.bin: (n+1)^2 little-endian uint16
      const bin = new Uint16Array(9).buffer;
      return url.endsWith("g.png")
        ? new Response(new ArrayBuffer(4), { status: 200 })
        : new Response(bin, { status: 200 });
    }) as typeof fetch;
    return urls;
  }

  function restoreEnv(): void {
    g.document = saved.document;
    g.createImageBitmap = saved.createImageBitmap;
    g.fetch = saved.fetch;
  }

  function chunkPack(): CityPack {
    const pack = packWith();
    pack.manifest.chunks = [{
      id: "c_0_0", ix: 0, iz: 0,
      tier: "hero", district: "",
      files: { terrain: "t.bin", meta: "m.json", ground: "g.png" },
    }];
    return pack;
  }

  it("retries a transiently failed chunk and adds its mesh", async () => {
    vi.useFakeTimers();
    stubEnv(1);
    try {
      const layer = new GroundLayer(chunkPack(), new THREE.Scene());
      await layer.add("c_0_0");
      expect(layer.count).toBe(0); // fetch failed -> no mesh yet
      await vi.advanceTimersByTimeAsync(1500);
      expect(layer.count).toBe(1); // retry succeeded
      layer.dispose();
    } finally {
      restoreEnv();
      vi.useRealTimers();
    }
  });

  it("gives up after MAX_ATTEMPTS (negative control: permanent failure)", async () => {
    vi.useFakeTimers();
    const urls = stubEnv(Number.POSITIVE_INFINITY);
    try {
      const layer = new GroundLayer(chunkPack(), new THREE.Scene());
      await layer.add("c_0_0");
      for (let i = 0; i < GroundLayer.MAX_ATTEMPTS; i++) {
        await vi.advanceTimersByTimeAsync(60000);
      }
      expect(layer.count).toBe(0); // never added
      const pngFetches = urls.filter((u) => u.endsWith("g.png")).length;
      expect(pngFetches).toBe(GroundLayer.MAX_ATTEMPTS); // bounded retries
      layer.dispose();
      await vi.advanceTimersByTimeAsync(60000); // no late timers
      expect(layer.count).toBe(0);
    } finally {
      restoreEnv();
      vi.useRealTimers();
    }
  });

  it("remove() cancels a pending retry (chunk left the stream range)", async () => {
    vi.useFakeTimers();
    stubEnv(1);
    try {
      const layer = new GroundLayer(chunkPack(), new THREE.Scene());
      await layer.add("c_0_0");
      expect(layer.count).toBe(0);
      layer.remove("c_0_0");
      await vi.advanceTimersByTimeAsync(60000);
      expect(layer.count).toBe(0); // retry was cancelled
    } finally {
      restoreEnv();
      vi.useRealTimers();
    }
  });
});

describe("A2.8-thin sky", () => {
  it("has three presets with distinct night lighting", () => {
    expect(SKY_PRESETS.night.sunIntensity).toBeLessThan(SKY_PRESETS.day.sunIntensity);
    expect(SKY_PRESETS.dusk.hemiIntensity).toBeLessThan(SKY_PRESETS.day.hemiIntensity);
    expect(SKY_PRESETS.night.sunCastShadow).toBe(false);
  });

  it("applies a preset to dome, fog and lights", () => {
    const scene = new THREE.Scene();
    const dome = new SkyDome(scene, 1000, "day");
    const fog = new THREE.Fog(0x000000, 10, 100);
    const hemi = new THREE.HemisphereLight(0xffffff, 0x000000, 0);
    const sun = new THREE.DirectionalLight(0xffffff, 0);
    dome.apply("night", { fog, hemi, sun });
    expect(sun.intensity).toBe(0.25);
    expect(sun.castShadow).toBe(false);
    expect(hemi.intensity).toBe(0.5);
    expect(fog.color.getHex()).toBe(SKY_PRESETS.night.horizon);
    // negative control: unknown time leaves the preset untouched
    dome.apply("twilight" as never, { fog, hemi, sun });
    expect(sun.intensity).toBe(0.25);
    scene.remove(dome.mesh);
    dome.mesh.geometry.dispose();
  });

  it("parses the time param; anything else is day", () => {
    expect(parseTimeParam(undefined)).toBe("day");
    expect(parseTimeParam("dusk")).toBe("dusk");
    expect(parseTimeParam("night")).toBe("night");
    expect(parseTimeParam("high-noon")).toBe("day");
  });
});

describe("A2.13-thin shot mode", () => {
  const g = globalThis as unknown as {
    window?: unknown;
    document?: { title: string };
    fetch?: typeof fetch;
  };
  const realWindow = g.window;
  const realDocument = g.document;
  const realFetch = g.fetch;

  function stubGlobals(search: string, shots: ShotSpec[] = []): void {
    g.window = { location: { search } };
    g.document = { title: "" };
    g.fetch = ((_url: string | URL) => {
      void _url;
      return Promise.resolve(
        new Response(JSON.stringify({ shots }), { status: 200 }),
      );
    }) as typeof fetch;
  }

  function camera(): THREE.PerspectiveCamera {
    const cam = new THREE.PerspectiveCamera();
    cam.position.set(1, 2, 3);
    return cam;
  }

  function restore(): void {
    g.window = realWindow;
    g.document = realDocument;
    g.fetch = realFetch;
  }

  it("returns false without a shot param (negative control)", async () => {
    stubGlobals("?city=fixture");
    try {
      const cam = camera();
      const active = await installShotMode(packWith(), cam, {
        streamerIdle: () => true,
        onRendered: () => {},
      });
      expect(active).toBe(false);
      expect(cam.position.z).toBe(3); // camera untouched
    } finally {
      restore();
    }
  });

  it("unknown shot id reports SHOT_MISSING", async () => {
    stubGlobals("?shot=nope");
    try {
      const active = await installShotMode(packWith(), camera(), {
        streamerIdle: () => true,
        onRendered: () => {},
      });
      expect(active).toBe(true);
      expect(g.document!.title).toBe("SHOT_MISSING");
    } finally {
      restore();
    }
  });

  it("a known shot pins the camera and reports SHOT_READY", async () => {
    stubGlobals("?shot=aerial-01", [
      { id: "aerial-01", pos: [10, 20, 30], target: [0, 0, 0], fov: 55 },
    ]);
    try {
      const cam = camera();
      const active = await installShotMode(packWith(), cam, {
        streamerIdle: () => true,
        onRendered: (fn) => {
          fn();
          fn();
        },
      });
      expect(active).toBe(true);
      expect(cam.position.toArray()).toEqual([10, 20, 30]);
      expect(cam.fov).toBe(55);
      expect(g.document!.title).toBe("SHOT_READY");
    } finally {
      restore();
    }
  });
});

describe("A2.12-thin game API", () => {
  function ctx(): GameApiContext & { spawned: () => void } {
    let resolveSpawn!: () => void;
    let h = 4.2;
    let lastSpawn = { x: 0, yFeet: 0, z: 0 };
    const base: GameApiContext = {
      playerSpawned: () =>
        new Promise<boolean>((r) => {
          resolveSpawn = () => r(true);
        }),
      terrainHeight: (x: number) => (x > 100 ? null : h),
      spawn: (x: number, yFeet: number) => {
        h = yFeet;
        lastSpawn = { x, yFeet, z: 0 };
      },
      playerPos: () => ({ x: 0, y: 4, z: 0 }),
      grounded: () => true,
      streamerStats: () => ({ visible: 9, pending: 0, cached: 9 }),
      facadeCount: () => 7,
      roadCount: () => 2,
      propCount: () => 3,
      fps: () => 60,
      groundMeshes: () => [],
    };
    void lastSpawn;
    return { ...base, spawned: () => resolveSpawn() } as GameApiContext & {
      spawned: () => void;
    };
  }

  it("ready() resolves on spawn; teleport uses the terrain height", async () => {
    const c = ctx();
    const target: { __game?: GameApi } = {};
    const api = installGameApi(c, target);
    expect(target.__game).toBe(api);
    let ready = false;
    void api.ready().then((r) => (ready = r));
    expect(ready).toBe(false);
    c.spawned();
    await Promise.resolve();
    await Promise.resolve();
    expect(ready).toBe(true);
    const stats = api.teleport({ pos: [50, 60] });
    expect(stats.facades).toBe(7);
    expect(stats.roads).toBe(2);
    expect(stats.chunks.visible).toBe(9);
  });

  it("negative control: teleport off-terrain throws", () => {
    const c = ctx();
    const api = installGameApi(c, {});
    expect(() => api.teleport({ pos: [200, 0] })).toThrow(/no terrain/);
  });

  it("picker ignores drags (negative control)", () => {
    const listeners = new Map<string, (e: unknown) => void>();
    const canvas = {
      addEventListener: (t: string, f: (e: unknown) => void) =>
        listeners.set(t, f),
      removeEventListener: (t: string) => listeners.delete(t),
    } as unknown as HTMLCanvasElement;
    const logged: string[] = [];
    const log = console.log;
    console.log = (...args: unknown[]) => logged.push(String(args[0]));
    try {
      const dispose = installPositionPicker(
        canvas,
        new THREE.PerspectiveCamera(),
        { groundMeshes: () => [] },
      );
      listeners.get("pointerdown")!({ clientX: 10, clientY: 10 });
      listeners.get("pointerup")!({ clientX: 200, clientY: 200 });
      expect(logged).toEqual([]); // a drag is a look, never a pick
      dispose();
      expect(listeners.size).toBe(0);
    } finally {
      console.log = log;
    }
  });
});
