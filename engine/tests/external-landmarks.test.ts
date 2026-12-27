import { describe, expect, it } from "vitest";
import * as THREE from "three";

import {
  LandmarkModelLayer,
  collectExternalLandmarks,
  loadExternalLandmarks,
  parseExternalLandmarkModel,
  type ExternalLandmarkSource,
  type LoadExternalLandmarkOptions,
} from "../src/landmarks/external";
import type { CityPack } from "../src/world/city-pack";

const URLS = { "models/landmarks/hall.glb": "https://assets.test/hall.glb" };

function source(model: unknown, extra: Partial<ExternalLandmarkSource> = {}): ExternalLandmarkSource {
  return { id: "lm_test", name: "Test Hall", ...extra, model };
}

function fakePack(landmarks: ExternalLandmarkSource[]): CityPack {
  return {
    manifest: {
      city: "fixture",
      version: "test",
      frame: { crs: "EPSG:25832", origin: [0, 0], h0: 0 },
      chunkSize: 250,
      chunks: [],
    },
    content: { landmarks: { landmarks } },
    i18n: {},
    url: (rel: string) => rel,
    file: (rel: string) => rel,
  } as unknown as CityPack;
}

function fakeGltf() {
  const opaqueGeo = new THREE.BoxGeometry(2, 4, 3);
  const glassGeo = new THREE.BoxGeometry(1, 1, 1);
  const childGeo = new THREE.BoxGeometry(1, 2, 1);
  const opaqueMat = new THREE.MeshStandardMaterial({ name: "body" });
  const glassMat = new THREE.MeshStandardMaterial({ name: "glass", transparent: true });
  const childMat = new THREE.MeshStandardMaterial({ name: "sign" });
  const root = new THREE.Group();
  const body = new THREE.Mesh(opaqueGeo, opaqueMat);
  body.name = "body";
  const glass = new THREE.Mesh(glassGeo, glassMat);
  glass.name = "glass";
  const holder = new THREE.Group();
  const sign = new THREE.Mesh(childGeo, childMat);
  sign.name = "sign";
  holder.add(sign);
  root.add(body, glass, holder);
  const disposed: string[] = [];
  for (const [label, mesh] of [["body", body], ["glass", glass], ["sign", sign]] as const) {
    mesh.geometry.addEventListener("dispose", () => disposed.push(`geo:${label}`));
    (mesh.material as THREE.Material).addEventListener("dispose", () => disposed.push(`mat:${label}`));
  }
  return { scene: root, disposed };
}

describe("external GLB landmarks", () => {
  it("parses valid external_glb models and rejects malformed or other strategies", () => {
    const parsed = parseExternalLandmarkModel({
      strategy: "external_glb",
      glb: "models/landmarks/hall.glb",
      placement: { position: [10, -20], offset: [1, 2], y: 3.5, yaw_deg: 12, scale: 2 },
    });
    expect(parsed).toEqual({
      glb: "models/landmarks/hall.glb",
      position: [10, -20],
      offset: [1, 2],
      y: 3.5,
      yawDeg: 12,
      scale: 2,
    });
    // scale clamps and non-finite placement values are ignored
    const clamped = parseExternalLandmarkModel({
      strategy: "external_glb",
      glb: "models/landmarks/hall.glb",
      placement: { position: [NaN, 1], y: Infinity, scale: 100 },
    })!;
    expect(clamped.position).toBeNull();
    expect(clamped.y).toBeNull();
    expect(clamped.scale).toBe(20);
    // negative controls: other strategies, traversal, unknown directory
    expect(parseExternalLandmarkModel({ strategy: "kit_replace", glb: "models/landmarks/hall.glb" })).toBeNull();
    expect(parseExternalLandmarkModel({ strategy: "external_glb", glb: "../secret.glb" })).toBeNull();
    expect(parseExternalLandmarkModel({ strategy: "external_glb", glb: "models/landmarks/../hall.glb" })).toBeNull();
    expect(parseExternalLandmarkModel({ strategy: "external_glb", glb: "cars/hall.glb" })).toBeNull();
    expect(parseExternalLandmarkModel(null)).toBeNull();
  });

  it("resolves explicit placement, offsets and metadata fallbacks", () => {
    const explicit = collectExternalLandmarks([
      source({
        strategy: "external_glb",
        glb: "models/landmarks/hall.glb",
        placement: { position: [70, -250], offset: [0.5, -1], y: 3.3, yaw_deg: 7.2, scale: 1 },
      }),
    ], [], URLS);
    expect(explicit).toHaveLength(1);
    expect(explicit[0]).toMatchObject({
      id: "lm_test", url: URLS["models/landmarks/hall.glb"],
      x: 70.5, z: -251, y: 3.3, scale: 1,
    });
    expect(explicit[0]!.yaw).toBeCloseTo((7.2 * Math.PI) / 180, 6);

    // no explicit placement: centroid + footprint orientation from chunk meta
    const metas = [{
      buildings: [{
        bid: 5, osm: "w/1", centroid: [40, -60] as [number, number],
        footprint: "POLYGON ((36 -64, 44 -66, 46 -58, 38 -56, 36 -64))",
      }],
      pois: [{ id: "p", osm: "w/1", pos: [40, 2, -60] }],
    }];
    const fallback = collectExternalLandmarks([
      source({
        strategy: "external_glb",
        glb: "models/landmarks/hall.glb",
        placement: { offset: [1, -2] },
      }, { ref: { osm: "w/1" } }),
    ], metas, URLS);
    expect(fallback).toHaveLength(1);
    expect(fallback[0]!.x).toBe(41);
    expect(fallback[0]!.z).toBe(-62);
    expect(fallback[0]!.y).toBeNull();
    // longest edge (8, -2) => atan2(2, 8)
    expect(fallback[0]!.yaw).toBeCloseTo(Math.atan2(2, 8), 4);

    // negative controls: no matching metadata or unmapped model URL => skipped
    expect(collectExternalLandmarks([
      source({ strategy: "external_glb", glb: "models/landmarks/hall.glb" }, { ref: { osm: "w/999" } }),
    ], metas, URLS)).toEqual([]);
    expect(collectExternalLandmarks([
      source({ strategy: "external_glb", glb: "models/landmarks/missing.glb", placement: { position: [0, 0] } }),
    ], [], URLS)).toEqual([]);
  });

  it("loads a GLB into a placed group, splits collider meshes and disposes it", async () => {
    let requested = "";
    const fake = fakeGltf();
    const loadAsync = (async (url: string) => {
      requested = url;
      return { scene: fake.scene };
    }) as unknown as NonNullable<LoadExternalLandmarkOptions["loader"]>["loadAsync"];
    const objects = await loadExternalLandmarks(fakePack([
      source({
        strategy: "external_glb",
        glb: "models/landmarks/hall.glb",
        placement: { position: [10, 20], y: 4, yaw_deg: 90, scale: 1.5 },
      }),
    ]), { modelUrls: URLS, loader: { loadAsync } });
    expect(requested).toBe(URLS["models/landmarks/hall.glb"]);
    expect(objects).toHaveLength(1);
    const model = objects[0]!;
    expect(model.object.position.toArray()).toEqual([10, 4, 20]);
    expect(model.object.rotation.y).toBeCloseTo(Math.PI / 2, 6);
    expect(model.object.scale.x).toBeCloseTo(1.5, 6);
    expect(model.object.name).toBe("landmark-model:lm_test");
    // opaque body + sign receive colliders/shadows; blended glass is skipped
    expect(model.colliderMeshes).toHaveLength(2);
    expect(model.colliderMeshes.map((m) => m.name).sort()).toEqual(["body", "sign"]);
    const glass = model.object.getObjectByName("glass") as THREE.Mesh;
    expect(glass.castShadow).toBe(false);
    expect(glass.receiveShadow).toBe(true);
    expect((model.colliderMeshes[0]!.material as THREE.Material).name).not.toBe("glass");

    const scene = new THREE.Scene();
    scene.add(model.object);
    model.dispose();
    expect(model.object.parent).toBeNull();
    expect(fake.disposed.sort()).toEqual([
      "geo:body", "geo:glass", "geo:sign",
      "mat:body", "mat:glass", "mat:sign",
    ]);
  });

  it("negative control: loader failure yields no object instead of throwing", async () => {
    const objects = await loadExternalLandmarks(fakePack([
      source({
        strategy: "external_glb",
        glb: "models/landmarks/hall.glb",
        placement: { position: [0, 0] },
      }),
    ]), {
      modelUrls: URLS,
      loader: { loadAsync: async () => { throw new Error("404"); } },
    });
    expect(objects).toEqual([]);
  });

  it("scene layer adds models, snaps only y-less models to terrain and disposes", () => {
    const scene = new THREE.Scene();
    const layer = new LandmarkModelLayer(scene);
    const mk = (id: string, y: number | null) => {
      const object = new THREE.Group();
      object.position.set(1, y ?? 0, 2);
      return {
        id, name: id, spec: { id, name: id, glb: "g", url: "u", x: 1, z: 2, y, yaw: 0, scale: 1 },
        object, colliderMeshes: [], dispose: () => object.removeFromParent(),
      };
    };
    layer.set([mk("fixed", 3), mk("grounded", null)]);
    expect(layer.count).toBe(2);
    expect(layer.group.children).toHaveLength(2);
    expect(scene.children).toContain(layer.group);
    layer.sync(() => 7.5);
    expect(layer.group.children[0]!.position.y).toBe(3);
    expect(layer.group.children[1]!.position.y).toBe(7.5);
    layer.sync(() => null);
    expect(layer.group.children[1]!.position.y).toBe(7.5);
    layer.dispose();
    expect(scene.children).not.toContain(layer.group);
    expect(layer.count).toBe(0);
  });
});
