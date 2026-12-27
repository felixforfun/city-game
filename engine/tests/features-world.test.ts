import { describe, expect, it } from "vitest";
import * as THREE from "three";

import {
  MAX_FACADE_OVERRIDES,
  createFacadeMaterial,
} from "../src/world/facade-material";
import { GroundLayer } from "../src/world/ground-layer";
import { createRoofMaterial } from "../src/world/roof-material";
import { createRoadMaterials } from "../src/world/roads-material";
import { loadSurfaceTextures } from "../src/world/surface-textures";
import {
  collectLandmarkOverrides,
  parseLandmarkVisual,
} from "../src/landmarks/visuals";
import {
  collectLandmarkDecor,
  footprintRotation,
  parseLandmarkDecor,
} from "../src/landmarks/decor";
import type { CityPack } from "../src/world/city-pack";

describe("landmark visuals", () => {
  it("matches landmark OSM refs through chunk building/POI metadata", () => {
    const metas = [
      {
        buildings: [
          { bid: 433, poi: "poi_osm_n1", id: "DEBY_LOD2_344090" },
          { bid: 706, poi: "poi_osm_n2" },
          { bid: 900, id: "w/999" },
        ],
        pois: [
          { id: "poi_osm_n1", osm: "n/1" },
          { id: "poi_osm_n2", osm: "n/2" },
        ],
      },
    ];
    const landmarks = [
      { id: "a", ref: { osm: "n/1" }, visual: { wall: "#d8ad72", pattern: "fresco", style: 0 } },
      { id: "b", ref: { osm: "n/2" }, visual: { wall: "#d9cbb1", style: 1, pattern: "ashlar" } },
      { id: "c", ref: { osm: "w/999" }, visual: { wall: "#aabbcc" } },
      // duplicate bid should be ignored after the first match
      { id: "d", ref: { osm: "n/1" }, visual: { wall: "#000000" } },
      { id: "e", ref: { osm: "n/missing" }, visual: { wall: "#ffffff" } },
    ];
    const out = collectLandmarkOverrides(landmarks, metas);
    expect(out.map((o) => o.bid)).toEqual([433, 706, 900]);
    expect(out[0]!.pattern).toBe("fresco");
    expect(out[1]!.style).toBe(1);
  });

  it("rejects malformed visual hints and clamps ranges", () => {
    expect(parseLandmarkVisual(1, { pattern: "fresco" })).toBeNull();
    expect(parseLandmarkVisual(1, { wall: "green" })).toBeNull();
    expect(parseLandmarkVisual(Number.NaN, { wall: "#ffffff" })).toBeNull();
    expect(parseLandmarkVisual(1, null)).toBeNull();
    const parsed = parseLandmarkVisual(1, {
      wall: "#112233", style: 99, plinth_height_m: 100, pattern: "unknown",
    })!;
    expect(parsed.style).toBe(7);
    expect(parsed.plinthHeight).toBe(8);
    expect(parsed.pattern).toBeUndefined();
    expect(parsed.windows).toBeUndefined();
    expect(parseLandmarkVisual(1, { wall: "#112233", windows: false })!.windows).toBe(false);
    // negative control: no matching metadata produces no overrides
    expect(collectLandmarkOverrides([{ ref: { osm: "n/1" }, visual: { wall: "#ffffff" } }], [])).toEqual([]);
  });

  it("passes overrides to facade shader uniforms and pads the fixed arrays", () => {
    const mat = createFacadeMaterial({
      atlas: new THREE.Texture(),
      litRatio: 0,
      overrides: [{
        bid: 433, wall: "#d8ad72", style: 2, pattern: "ashlar",
        plinth: "#8b7862", plinthHeight: 1.1, cornice: "#e4d3b5", trim: "#7a4d2c",
      }],
    });
    const shader = {
      uniforms: {} as Record<string, { value: unknown }>,
      vertexShader: "void main() { #include <begin_vertex> }",
      fragmentShader: "void main() { void(); #include <map_fragment> #include <color_fragment> #include <emissivemap_fragment> }",
    };
    expect(mat.side).toBe(THREE.DoubleSide);
    expect(createRoofMaterial().side).toBe(THREE.DoubleSide);
    (mat.onBeforeCompile as unknown as (s: typeof shader) => void)(shader);
    expect(shader.uniforms.uOverrideCount!.value).toBe(1);
    expect((shader.uniforms.uOverrideBid!.value as number[]).length).toBe(MAX_FACADE_OVERRIDES);
    expect((shader.uniforms.uOverrideBid!.value as number[])[0]).toBe(433);
    expect(shader.uniforms.uOverridePattern!.value).toEqual([2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
    expect(shader.uniforms.uOverrideWindows!.value).toEqual([1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1]);
    expect(shader.fragmentShader).toContain("findOverride");
    expect(shader.fragmentShader).toContain("uOverrideWall");
    // negative control: no overrides => count 0, shader still has fallback path
    const plain = createFacadeMaterial({ atlas: new THREE.Texture(), litRatio: 0 });
    (plain.onBeforeCompile as unknown as (s: typeof shader) => void)(shader);
    expect(shader.uniforms.uOverrideCount!.value).toBe(0);
    expect(shader.fragmentShader).toContain("gOverride >= 0");
    // windows:false is passed as a 0 flag so stone towers skip the grid
    const noWin = createFacadeMaterial({
      atlas: new THREE.Texture(),
      litRatio: 0,
      overrides: [{ bid: 14, wall: "#a7a195", windows: false }],
    });
    (noWin.onBeforeCompile as unknown as (s: typeof shader) => void)(shader);
    expect((shader.uniforms.uOverrideWindows!.value as number[])[0]).toBe(0);
    expect(shader.fragmentShader).toContain("windowsOn");
    // generic (non-landmark) walls get relief detail: plinth, string course,
    // cornice and half-timber framing for the timber-frame style.
    expect(shader.fragmentShader).toContain("half-timber");
    expect(shader.fragmentShader).toContain("string course");
    expect(shader.fragmentShader).toContain("stone plinth course");
    expect(shader.fragmentShader).toContain("plaster/render mottling");
    expect(shader.fragmentShader).toContain("if (si == 2)");
  });
});

describe("landmark decor", () => {
  it("computes footprint orientation from the longest edge", () => {
    // rectangle rotated 16.7 deg clockwise: corners of a 8x7 box
    const wkt = "POLYGON ((0 0, 8 0, 8 7, 0 7, 0 0))";
    expect(footprintRotation(wkt)).toBeCloseTo(0, 5);
    const rot = footprintRotation("POLYGON ((0 0, 8 -2, 10 6, 2 8, 0 0))");
    expect(rot).toBeCloseTo(Math.atan2(2, 8), 4);
    expect(footprintRotation(undefined)).toBe(0);
    expect(footprintRotation("POLYGON EMPTY")).toBe(0);
  });

  it("parses new decor kinds and drops malformed entries", () => {
    const specs = parseLandmarkDecor({
      decor: [
        { kind: "pyramid_roof", base_y: 20, height: 14, half_width: 4.7, colors: ["#3f7d4e"] },
        { kind: "glow_band", y0: 17, y1: 20, half_width: 4.2, color: "#f0c258" },
        { kind: "embrasures", base_y: 11, half_width: 4, count: 2 },
        { kind: "awning", x: 1, z: 9, y: 3.3, width: 10, depth: 1.4, color: "#8d2f2f" },
        { kind: "balcony", x: 0, z: 9, y: 8.5, width: 5, depth: 1, color: "#333333" },
        { kind: "flag", x: 5, z: 0, base_y: 16, height: 5, color: "#2b5fa8", band: "#ffffff" },
        { kind: "sign_band", x: 0, z: 9, y: 10, width: 8, height: 0.7, color: "#d4af4f" },
        { kind: "oriel", x: 2, z: 6, y0: 4, y1: 9, width: 2.4, depth: 1.1 },
        { kind: "pyramid_roof", colors: [] }, // negative: no colours
        { kind: "unknown" },
        null,
      ],
    });
    expect(specs.map((s) => s.kind)).toEqual([
      "pyramid_roof", "glow_band", "embrasures", "awning",
      "balcony", "flag", "sign_band", "oriel",
    ]);
    const flag = specs[5]!;
    if (flag.kind === "flag") expect(flag.height).toBe(5);
    // clamps extreme values rather than emitting NaN
    const clamped = parseLandmarkDecor({
      decor: [{ kind: "awning", x: 9999, width: -5, depth: 999 }],
    });
    if (clamped[0]?.kind === "awning") {
      expect(clamped[0].x).toBe(60);
      expect(clamped[0].width).toBe(0.5);
      expect(clamped[0].depth).toBe(8);
    }
  });

  it("matches a standalone POI node to the building containing it", () => {
    const metas = [{
      buildings: [{
        bid: 77, centroid: [-157.7, 216.8] as [number, number],
        footprint: "POLYGON ((0 0, 10 0, 10 10, 0 10, 0 0))",
      }],
      pois: [
        { id: "poi_inside", osm: "n/77", pos: [4, 3.5, 6] },
        { id: "poi_far", osm: "n/78", pos: [40, 3.5, 40] },
      ],
    }];
    const landmarks = [
      { id: "in", name: "Hotel", ref: { osm: "n/77" },
        visual: { wall: "#efe4bf", decor: [{ kind: "awning", x: 2, z: 6, width: 8 }] } },
      { id: "out", name: "Far", ref: { osm: "n/78" }, visual: { wall: "#efe4bf" } },
    ];
    const overrides = collectLandmarkOverrides(landmarks, metas);
    expect(overrides.map((o) => o.bid)).toEqual([77]);
    const decor = collectLandmarkDecor(landmarks, metas);
    expect(decor).toHaveLength(1);
    expect(decor[0]!.id).toBe("in");
  });

  it("matches decor placements through POI metadata with footprint rotation", () => {
    const metas = [{
      buildings: [{
        bid: 14, poi: "poi_osm_n1",
        centroid: [-66.2, 206.9] as [number, number],
        footprint: "POLYGON ((0 0, 8 -2, 10 6, 2 8, 0 0))",
      }],
      pois: [{ id: "poi_osm_n1", osm: "n/1" }],
    }];
    const landmarks = [{
      id: "tower", name: "Tower", ref: { osm: "n/1" },
      visual: { wall: "#aaaaaa", decor: [{ kind: "embrasures", base_y: 10, half_width: 4, count: 2 }] },
    }];
    const out = collectLandmarkDecor(landmarks, metas);
    expect(out).toHaveLength(1);
    expect(out[0]!.x).toBe(-66.2);
    expect(out[0]!.z).toBe(206.9);
    expect(out[0]!.rotation).toBeCloseTo(Math.atan2(2, 8), 4);
    // negative control: no metadata or no decor => no placement
    expect(collectLandmarkDecor(landmarks, [])).toEqual([]);
    expect(collectLandmarkDecor([{ ref: { osm: "n/1" }, visual: { wall: "#aaaaaa" } }], metas)).toEqual([]);
  });
});

describe("surface textures", () => {
  it("loads and configures CC0 ground/road textures", async () => {
    const loader = {
      loadAsync: async () => new THREE.Texture(),
    } as unknown as THREE.TextureLoader;
    const tex = await loadSurfaceTextures(loader);
    expect(tex.groundAtlas?.flipY).toBe(false);
    expect(tex.groundAtlas?.colorSpace).toBe(THREE.SRGBColorSpace);
    expect(tex.groundAtlas?.generateMipmaps).toBe(false);
    expect(tex.asphalt?.wrapS).toBe(THREE.RepeatWrapping);
    expect(tex.cobble?.wrapT).toBe(THREE.RepeatWrapping);
  });

  it("negative control: failed texture loads leave fallbacks available", async () => {
    const loader = {
      loadAsync: async (url: string) => {
        if (url.includes("cobble")) throw new Error("404");
        return new THREE.Texture();
      },
    } as unknown as THREE.TextureLoader;
    const partial = await loadSurfaceTextures(loader);
    expect(partial.groundAtlas).toBeTruthy();
    expect(partial.asphalt).toBeTruthy();
    expect(partial.cobble).toBeUndefined();
    const none = await loadSurfaceTextures({
      loadAsync: async () => { throw new Error("offline"); },
    } as unknown as THREE.TextureLoader);
    expect(none).toEqual({});
  });

  it("ground and road materials switch to photo textures only when present", () => {
    const tex = new THREE.Texture();
    const roads = createRoadMaterials({ asphalt: tex });
    expect(roads.asphalt.name).toBe("road-asphalt");
    expect(roads.asphalt.userData.hasSurfaceTexture).toBe(true);
    const shader = {
      uniforms: {} as Record<string, { value: unknown }>,
      vertexShader: "void main() { #include <begin_vertex> }",
      fragmentShader: "void main() { #include <map_fragment> }",
    };
    (roads.asphalt.onBeforeCompile as unknown as (s: typeof shader) => void)(shader);
    expect(shader.uniforms.uHasMap!.value).toBe(1);
    expect(shader.uniforms.uAlbedoMap!.value).toBe(tex);
    const fallback = createRoadMaterials();
    (fallback.cobble.onBeforeCompile as unknown as (s: typeof shader) => void)(shader);
    expect(shader.uniforms.uHasMap!.value).toBe(0);
    expect(fallback.cobble.userData.hasSurfaceTexture).toBe(false);
  });

  it("GroundLayer accepts a prebuilt surface atlas without canvas access", () => {
    const manifest = {
      city: "_fixture", version: "test",
      frame: { crs: "EPSG:25832", origin: [500000, 5300000] as [number, number], h0: 100 },
      chunkSize: 250, chunks: [],
    };
    const pack: CityPack = {
      manifest,
      content: {}, i18n: {},
      url: (rel: string) => `http://test/${rel}`,
      file: (rel: string) => `http://test/build/${rel}`,
    };
    const withTexture = new GroundLayer(pack, new THREE.Scene(), { groundAtlas: new THREE.Texture() });
    expect(withTexture.count).toBe(0);
    withTexture.dispose();
    // negative control: no surface and no DOM canvas cannot build the atlas
    expect(() => new GroundLayer(pack, new THREE.Scene())).toThrow();
  });
});
