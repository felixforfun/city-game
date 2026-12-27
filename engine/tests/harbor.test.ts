import * as THREE from "three";
import { describe, expect, it } from "vitest";

import { parseHarbor, vesselPoseAt } from "../src/world/harbor";
import { HarborLayer, HARBOR_MODEL_URLS } from "../src/world/harbor-layer";
import {
  buildVessel,
  createBuildCtx,
  disposeBuildCtx,
} from "../src/world/harbor-meshes";

const base = {
  vessels: [
    {
      id: "vessel_a",
      kind: "ferry",
      pos: [10, 20],
      heading_deg: 90,
      length_m: 24,
      beam_m: 5.4,
      label: "FERRY",
    },
    {
      id: "vessel_b",
      kind: "sailboat",
      rig: "sail",
      pos: [0, 0],
      heading_deg: 0,
      length_m: 8,
      beam_m: 2.5,
      motion: {
        kind: "loop",
        path: [[0, 0], [10, 0], [10, 10], [0, 10]],
        speed_mps: 2,
        bob_m: 0.1,
        period_s: 4,
        heel_deg: 8,
        phase: 0,
      },
    },
  ],
  jetties: [
    { id: "jetty_a", from: [0, 0], to: [10, 0], width_m: 2.4, piles: true, lamps: true },
  ],
};

describe("harbor parser", () => {
  it("parses valid vessels and jetties with defaults", () => {
    const spec = parseHarbor(base);
    expect(spec.vessels).toHaveLength(2);
    expect(spec.jetties).toHaveLength(1);
    const ferry = spec.vessels[0]!;
    expect(ferry.kind).toBe("ferry");
    expect(ferry.headingDeg).toBe(90);
    expect(ferry.colors.hull).toMatch(/^#/);
    expect(ferry.motion.kind).toBe("static");
    expect(ferry.motion.bobM).toBe(0.03);
    expect(spec.vessels[1]!.rig).toBe("sail");
    expect(spec.vessels[1]!.motion.kind).toBe("loop");
    expect(spec.vessels[1]!.motion.path).toHaveLength(4);
  });

  it("normalises heading and clamps sizes", () => {
    const spec = parseHarbor({
      vessels: [{
        id: "vessel_c",
        kind: "motorboat",
        pos: [1, 2],
        heading_deg: -90,
        length_m: 999,
        beam_m: 0.1,
      }],
      jetties: [],
    });
    const v = spec.vessels[0]!;
    expect(v.headingDeg).toBe(270);
    expect(v.lengthM).toBe(60);
    expect(v.beamM).toBe(1.1);
  });

  it("accepts vessel model paths and rejects unsafe paths", () => {
    const spec = parseHarbor({
      vessels: [
        { id: "vessel_model", kind: "steamboat", pos: [0, 0], heading_deg: 0,
          length_m: 56.84, beam_m: 13, model: "models/vessels/paddle_steamer.glb" },
        { id: "vessel_traversal", kind: "ferry", pos: [0, 0], heading_deg: 0,
          length_m: 20, beam_m: 5, model: "models/vessels/../secret.glb" },
        { id: "vessel_wrong_dir", kind: "ferry", pos: [0, 0], heading_deg: 0,
          length_m: 20, beam_m: 5, model: "models/landmarks/rail_station.glb" },
      ],
      jetties: [],
    });
    expect(spec.vessels[0]!.model).toBe("models/vessels/paddle_steamer.glb");
    expect(spec.vessels[1]!.model).toBeUndefined();
    expect(spec.vessels[2]!.model).toBeUndefined();
  });

  it("drops malformed records instead of throwing", () => {
    const spec = parseHarbor({
      vessels: [
        null,
        { id: "bad", kind: "ferry", pos: [0, 0] },
        { id: "vessel_x", kind: "submarine", pos: [0, 0] },
        { id: "vessel_y", kind: "ferry", pos: ["x", 0] },
        { id: "vessel_z", kind: "sailboat", pos: [0, 0], heading_deg: 0, length_m: 8, beam_m: 2,
          motion: { kind: "loop", path: [[0, 0], [1, 1]] } },
      ],
      jetties: [
        { id: "jetty_bad", from: [0, 0], to: [0, 0], width_m: 2 },
        { id: "x", from: [0, 0], to: [5, 0], width_m: 2 },
      ],
    });
    expect(spec.vessels).toHaveLength(1);
    expect(spec.vessels[0]!.id).toBe("vessel_z");
    expect(spec.vessels[0]!.motion.kind).toBe("static");
    expect(spec.jetties).toHaveLength(0);
    expect(parseHarbor(null)).toEqual({ waterBody: undefined, vessels: [], jetties: [] });
    expect(parseHarbor("nope").vessels).toEqual([]);
  });
});

describe("vessel motion", () => {
  it("keeps static vessels at their anchor with heading", () => {
    const spec = parseHarbor(base);
    const ferry = spec.vessels[0]!;
    const p = vesselPoseAt(ferry, 123);
    expect(p.x).toBe(10);
    expect(p.z).toBe(20);
    expect(p.headingRad).toBeCloseTo(Math.PI / 2, 6);
  });

  it("moves loop vessels around the closed path with tangents", () => {
    const spec = parseHarbor(base);
    const boat = spec.vessels[1]!;
    const p0 = vesselPoseAt(boat, 0);
    expect(p0.x).toBeCloseTo(0, 5);
    expect(p0.z).toBeCloseTo(0, 5);
    expect(p0.headingRad).toBeCloseTo(Math.PI / 2, 5); // east along +X
    const p5 = vesselPoseAt(boat, 5); // 10 m = end of first segment
    expect(p5.x).toBeCloseTo(10, 5);
    expect(p5.z).toBeCloseTo(0, 5);
    const p10 = vesselPoseAt(boat, 10);
    expect(p10.x).toBeCloseTo(10, 5);
    expect(p10.z).toBeCloseTo(10, 5);
    expect(p10.headingRad).toBeCloseTo(0, 5); // south along +Z
    const p125 = vesselPoseAt(boat, 12.5);
    expect(p125.x).toBeCloseTo(5, 5);
    expect(p125.z).toBeCloseTo(10, 5);
    expect(p125.headingRad).toBeCloseTo(-Math.PI / 2, 5); // west along -X
    const wrap = vesselPoseAt(boat, 40); // full 40 m loop wraps to start
    expect(wrap.x).toBeCloseTo(0, 5);
    expect(wrap.z).toBeCloseTo(0, 5);
  });
});

describe("vessel meshes", () => {
  it("builds a detailed paddle steamer with wheels, railing and aft mast", () => {
    const spec = parseHarbor({
      vessels: [
        { id: "vessel_steam", kind: "steamboat", pos: [0, 0], heading_deg: 0,
          length_m: 27, beam_m: 5.5 },
        { id: "vessel_ferry", kind: "ferry", pos: [0, 0], heading_deg: 0,
          length_m: 27, beam_m: 5.5 },
      ],
      jetties: [],
    });
    const ctx = createBuildCtx();
    const steam = new THREE.Group();
    buildVessel(steam, spec.vessels[0]!, ctx);
    expect(steam.getObjectByName("paddle-wheel:port")).toBeTruthy();
    expect(steam.getObjectByName("paddle-wheel:starboard")).toBeTruthy();
    expect(steam.getObjectByName("steam-railing:starboard")).toBeTruthy();
    expect(steam.getObjectByName("aft-mast")).toBeTruthy();
    expect(steam.getObjectByName("aft-ensign")).toBeTruthy();
    let steamMeshes = 0;
    steam.traverse((o) => { if ((o as THREE.Mesh).isMesh) steamMeshes++; });
    expect(steamMeshes).toBeGreaterThan(30);

    // Negative control: a motor ferry has no paddle wheels or aft ensign.
    const ferry = new THREE.Group();
    buildVessel(ferry, spec.vessels[1]!, ctx);
    expect(ferry.getObjectByName("paddle-wheel:port")).toBeUndefined();
    expect(ferry.getObjectByName("aft-ensign")).toBeUndefined();
    disposeBuildCtx(ctx);
  });
});

describe("harbor layer external models", () => {
  it("loads a vessel GLB, animates paddle-wheel axles and disposes resources", async () => {
    const scene = new THREE.Scene();
    const root = new THREE.Group();
    const disposed: string[] = [];
    const wheels: THREE.Mesh[] = [];
    for (const name of ["paddle-wheel:port", "paddle-wheel:starboard"]) {
      const geo = new THREE.BoxGeometry(1, 1, 1);
      const mat = new THREE.MeshStandardMaterial({ name });
      geo.addEventListener("dispose", () => disposed.push(`geo:${name}`));
      mat.addEventListener("dispose", () => disposed.push(`mat:${name}`));
      const mesh = new THREE.Mesh(geo, mat);
      // GLTFLoader runs names through PropertyBinding.sanitizeNodeName().
      mesh.name = THREE.PropertyBinding.sanitizeNodeName(name);
      wheels.push(mesh);
      root.add(mesh);
    }
    const requested: string[] = [];
    const loader = {
      loadAsync: async (url: string) => {
        requested.push(url);
        return { scene: root };
      },
    } as unknown as ConstructorParameters<typeof HarborLayer>[0]["loader"];
    const spec = parseHarbor({
      vessels: [{
        id: "vessel_model",
        kind: "steamboat",
        pos: [10, 20],
        heading_deg: 90,
        length_m: 56.84,
        beam_m: 13,
        model: "models/vessels/paddle_steamer.glb",
        motion: { kind: "static", bob_m: 0.05, period_s: 4, phase: 0 },
      }],
      jetties: [],
    });
    const layer = new HarborLayer({
      spec, waterLevel: 0.29, scene, loader,
    });
    await layer.ready;
    expect(requested).toEqual([HARBOR_MODEL_URLS["models/vessels/paddle_steamer.glb"]]);
    const vessel = layer.group.getObjectByName("vessel_model")!;
    expect(wheels.map((w) => w.name)).toEqual([
      "paddle-wheelport", "paddle-wheelstarboard",
    ]);
    expect(vessel.getObjectByName("paddle-wheelport")).toBe(wheels[0]);
    expect(vessel.getObjectByName("paddle-wheelstarboard")).toBe(wheels[1]);
    expect(wheels[0]!.castShadow).toBe(true);
    expect(vessel.position.y).toBeCloseTo(0.29, 6);
    layer.update(1);
    expect(wheels[0]!.rotation.x).toBeCloseTo(0.8, 6);
    expect(wheels[1]!.rotation.x).toBeCloseTo(0.8, 6);
    expect(vessel.position.y).toBeGreaterThan(0.29);
    layer.update(1);
    expect(wheels[0]!.rotation.x).toBeCloseTo(1.6, 6);
    layer.dispose();
    expect(scene.children).not.toContain(layer.group);
    expect(disposed.sort()).toEqual([
      "geo:paddle-wheel:port", "geo:paddle-wheel:starboard",
      "mat:paddle-wheel:port", "mat:paddle-wheel:starboard",
    ]);
  });

  it("negative controls: missing URL or failed load falls back to the procedural vessel", async () => {
    const scene = new THREE.Scene();
    let calls = 0;
    const loader = {
      loadAsync: async () => {
        calls++;
        throw new Error("404");
      },
    } as unknown as ConstructorParameters<typeof HarborLayer>[0]["loader"];
    const unmappedSpec = parseHarbor({
      vessels: [{
        id: "vessel_unmapped", kind: "steamboat", pos: [0, 0], heading_deg: 0,
        length_m: 30, beam_m: 7, model: "models/vessels/missing.glb",
      }],
      jetties: [],
    });
    const unmapped = new HarborLayer({
      spec: unmappedSpec, waterLevel: 0, scene, loader, modelUrls: {},
    });
    await unmapped.ready;
    expect(calls).toBe(0);
    expect(unmapped.group.getObjectByName("vessel_unmapped")
      ?.getObjectByName("paddle-wheel:port")).toBeTruthy();
    unmapped.dispose();

    const failingSpec = parseHarbor({
      vessels: [{
        id: "vessel_failing", kind: "steamboat", pos: [0, 0], heading_deg: 0,
        length_m: 30, beam_m: 7, model: "models/vessels/test_ship.glb",
      }],
      jetties: [],
    });
    const failing = new HarborLayer({
      spec: failingSpec, waterLevel: 0, scene, loader,
      modelUrls: { "models/vessels/test_ship.glb": "https://assets.test/missing.glb" },
    });
    await failing.ready;
    expect(calls).toBe(1);
    expect(failing.group.getObjectByName("vessel_failing")
      ?.getObjectByName("paddle-wheel:starboard")).toBeTruthy();
    failing.dispose();
  });
});
