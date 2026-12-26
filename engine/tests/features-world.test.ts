import { describe, expect, it } from "vitest";
import * as THREE from "three";

import {
  MAX_FACADE_OVERRIDES,
  createFacadeMaterial,
} from "../src/world/facade-material";
import { GroundLayer } from "../src/world/ground-layer";
import { createRoadMaterials } from "../src/world/roads-material";
import { loadSurfaceTextures } from "../src/world/surface-textures";
import {
  collectLandmarkOverrides,
  parseLandmarkVisual,
} from "../src/landmarks/visuals";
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
    (mat.onBeforeCompile as unknown as (s: typeof shader) => void)(shader);
    expect(shader.uniforms.uOverrideCount!.value).toBe(1);
    expect((shader.uniforms.uOverrideBid!.value as number[]).length).toBe(MAX_FACADE_OVERRIDES);
    expect((shader.uniforms.uOverrideBid!.value as number[])[0]).toBe(433);
    expect(shader.uniforms.uOverridePattern!.value).toEqual([2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
    expect(shader.fragmentShader).toContain("findOverride");
    expect(shader.fragmentShader).toContain("uOverrideWall");
    // negative control: no overrides => count 0, shader still has fallback path
    const plain = createFacadeMaterial({ atlas: new THREE.Texture(), litRatio: 0 });
    (plain.onBeforeCompile as unknown as (s: typeof shader) => void)(shader);
    expect(shader.uniforms.uOverrideCount!.value).toBe(0);
    expect(shader.fragmentShader).toContain("gOverride >= 0");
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
