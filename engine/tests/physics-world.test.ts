import * as fs from "node:fs";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";

import RAPIER from "@dimforge/rapier3d-compat";
import * as THREE from "three";

import {
  ChunkColliders,
  chunkColliderData,
  collectColliderMeshes,
  trimeshFromMesh,
} from "../src/world/chunk-colliders";
import { interactionGroups } from "../src/world/physics-world";
import { decodeTerrain, sampleHeight } from "../src/world/terrain";
import type { CityPack } from "../src/world/city-pack";

const BUILD = path.resolve(import.meta.dirname, "..", "..", "cities", "_fixture", "build");

function packStub(): CityPack {
  return {
    manifest: {
      city: "_fixture",
      version: 1,
      chunkSize: 250,
      chunks: [{ id: "c_0_-1", ix: 0, iz: -1, files: {
        terrain: "chunks/c_0_-1/terrain.bin",
        meta: "chunks/c_0_-1/meta.json",
      } }],
    },
    content: {},
    i18n: {},
    url: (rel: string) => rel,
    file: (rel: string) => path.join(BUILD, rel),
  } as unknown as CityPack;
}

// Local fetch shim so chunkColliderData works headless from disk.
beforeAll(() => {
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const file = path.join(BUILD, String(input).replace(/^.*?build\//, ""));
    const buf = fs.readFileSync(file);
    const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
    return {
      ok: true,
      arrayBuffer: async () => ab,
      json: async () => JSON.parse(String(buf)),
    } as unknown as Response;
  }) as typeof fetch;
});

function syntheticWallsMesh(): THREE.Mesh {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(
    [0, 0, 0, 2, 0, 0, 2, 4, 0, 0, 4, 0], 3));
  geo.setIndex([0, 1, 2, 0, 2, 3]);
  const mesh = new THREE.Mesh(geo);
  mesh.name = "walls";
  mesh.position.set(10, 5, 20);
  return mesh;
}

describe("A3.1 physics world and colliders", () => {
  beforeAll(async () => { await RAPIER.init(); });

  it("groups encode membership (high 16) and filter (low 16)", () => {
    expect(interactionGroups(["world"], ["player"])).toBe((1 << 16) | (1 << 1));
  });

  it("collectColliderMeshes includes road surfaces and excludes paint/rail", () => {
    const root = new THREE.Group();
    const walls = syntheticWallsMesh();
    const road = syntheticWallsMesh();
    road.name = "roads";
    const sidewalk = syntheticWallsMesh();
    sidewalk.name = "sidewalks";
    const roof = syntheticWallsMesh();
    roof.name = "roofs_2";
    const paint = syntheticWallsMesh();
    paint.name = "road_markings";
    const rail = syntheticWallsMesh();
    rail.name = "rail";
    root.add(walls, road, sidewalk, roof, paint, rail);
    const found = collectColliderMeshes(root);
    expect(found).toHaveLength(4);
    expect(found).toContain(walls);
    expect(found).toContain(road);
    expect(found).toContain(sidewalk);
    expect(found).toContain(roof);
    expect(found).not.toContain(paint);
    expect(found).not.toContain(rail);
  });

  it("trimeshFromMesh applies the node world transform", () => {
    const mesh = syntheticWallsMesh();
    const tri = trimeshFromMesh(mesh)!;
    expect(tri.verts[0]).toBe(10);  // x0 + node x
    expect(tri.verts[1]).toBe(5);   // y0 + node y
    expect(tri.verts[2]).toBe(20);  // z0 + node z
    expect(Array.from(tri.idx.slice(0, 3))).toEqual([0, 1, 2]);
  });

  it(
    "dropped sphere rests on fixture terrain at the sampled height ±0.05 m",
    async () => {
      const data = await chunkColliderData(packStub(), "c_0_-1");
      expect(data).not.toBeNull();
      const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
      const colliders = new ChunkColliders(
        world, interactionGroups(["world"], ["world", "player"]), { decimate: 1 },
      );
      expect(colliders.add("c_0_-1", data!)).toBe(1);
      expect(colliders.add("c_0_-1", data!)).toBe(0); // idempotent

      const x = data!.x0 + data!.size / 2;
      const z = data!.z0 + data!.size / 2;
      const h0 = sampleHeight(data!.heights, data!.meta, data!.x0, data!.z0, x, z);
      const rb = world.createRigidBody(
        RAPIER.RigidBodyDesc.dynamic().setTranslation(x, h0 + 5, z).setCcdEnabled(true),
      );
      world.createCollider(RAPIER.ColliderDesc.ball(0.5).setRestitution(0), rb);
      for (let s = 0; s < 900; s++) world.step();
      const t = rb.translation();
      const expected = sampleHeight(data!.heights, data!.meta, data!.x0, data!.z0, t.x, t.z);
      expect(Math.abs(t.y - 0.5 - expected)).toBeLessThanOrEqual(0.05);

      expect(colliders.terrainHeight(x, z)).toBeCloseTo(h0, 3);
      colliders.remove("c_0_-1");
      expect(colliders.size).toBe(0);
      expect(colliders.terrainHeight(x, z)).toBeNull();
    },
    // 900 synchronous trimesh steps blow the 5 s default under parallel
    // worker load (flake in full-suite runs, passes solo).
    30000,
  );

  it("addStatic attaches and removes world-space external mesh colliders", async () => {
    const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    const colliders = new ChunkColliders(
      world, interactionGroups(["world"], ["world", "player"]), { decimate: 1 },
    );
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(
      [-5, 0, -5, 5, 0, -5, 5, 0, 5, -5, 0, 5], 3));
    geo.setIndex([0, 2, 1, 0, 3, 2]);
    const mesh = new THREE.Mesh(geo);
    mesh.name = "landmark_body";
    mesh.position.set(2, 8, 4);
    const root = new THREE.Group();
    root.add(mesh);
    root.position.set(1, 0, 0); // world transform of mesh becomes (3, 8, 4)
    root.updateMatrixWorld(true);

    expect(colliders.addStatic("landmark:test", [mesh])).toBe(1);
    expect(colliders.addStatic("landmark:test", [mesh])).toBe(0); // idempotent
    const drop = (x: number) => {
      const rb = world.createRigidBody(
        RAPIER.RigidBodyDesc.dynamic().setTranslation(x, 12, 4).setCcdEnabled(true),
      );
      world.createCollider(RAPIER.ColliderDesc.ball(0.5).setRestitution(0), rb);
      for (let s = 0; s < 120; s++) world.step();
      return rb.translation().y;
    };
    // Plane sits at y=8 under world x in [-2, 8]; sphere comes to rest at 8.5.
    const resting = drop(3);
    expect(resting).toBeGreaterThan(8.4);
    expect(resting).toBeLessThan(8.6);
    colliders.removeStatic("landmark:test");
    expect(drop(-3)).toBeLessThan(0); // no collider left: falls through
  });

  it("decodeTerrain + sampleHeight: rows run along +z, cols along +x", () => {
    const meta = { step: 2, n: 2, min: 0, scale: 1 };
    const buf = new ArrayBuffer(18);
    const dv = new DataView(buf);
    [0, 0, 0, 0, 0, 0, 12, 12, 12].forEach((h, i) => dv.setUint16(i * 2, h, true));
    const decoded = decodeTerrain(buf, meta);
    expect(sampleHeight(decoded, meta, 0, 0, 0, 4)).toBe(12); // last row (z+)
    expect(sampleHeight(decoded, meta, 0, 0, 4, 0)).toBe(0);  // first row
    expect(sampleHeight(decoded, meta, 0, 0, 2, 3)).toBe(6);  // half of row 1→2 step
  });
});
