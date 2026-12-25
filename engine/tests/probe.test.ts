import { beforeAll, describe, expect, it } from "vitest";

import RAPIER from "@dimforge/rapier3d-compat";
import * as THREE from "three";

import { runDropProbes, seededProbePoints } from "../src/qa/probe";
import {
  ChunkColliders,
  type TerrainColliderData,
} from "../src/world/chunk-colliders";
import { interactionGroups } from "../src/world/physics-world";
import { sampleHeight, sampleTerrainSurface } from "../src/world/terrain";

const WORLD = interactionGroups(["world"], ["world", "player"]);

/** 4 m × 4 m heightfield with a twist in every cell, so bilinear and
 * triangle-interpolated heights differ measurably. */
function twistedTerrain(): TerrainColliderData {
  const meta = { step: 1, n: 4, min: 0, scale: 1 };
  const heights = new Float32Array(25);
  for (let i = 0; i <= meta.n; i++) {
    for (let j = 0; j <= meta.n; j++) {
      heights[i * (meta.n + 1) + j] = ((i * 3 + j * 5) % 7) * 0.25;
    }
  }
  return { heights, meta, x0: 0, z0: 0, size: 4 };
}

function terrainAt(data: TerrainColliderData, x: number, z: number): number {
  return sampleTerrainSurface(data.heights, data.meta, data.x0, data.z0, x, z);
}

function upwardQuad(y: number, name: string): THREE.Mesh {
  const geo = new THREE.PlaneGeometry(4, 4);
  geo.rotateX(-Math.PI / 2);
  const mesh = new THREE.Mesh(geo);
  mesh.name = name;
  mesh.position.set(2, y, 2);
  mesh.updateWorldMatrix(true, false);
  return mesh;
}

async function worldWith(
  terrain: TerrainColliderData | null,
  meshes: THREE.Mesh[] = [],
): Promise<RAPIER.World> {
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  const colliders = new ChunkColliders(world, WORLD, { decimate: 1 });
  if (terrain) colliders.add("terrain", terrain);
  if (meshes.length) colliders.add("meshes", null, meshes);
  // Fixed colliders are not visible to castRay until the broad phase is
  // stepped (same quirk as the real probe runner).
  world.step();
  return world;
}

const BOUNDS = { minX: 0.15, minZ: 0.15, maxX: 3.85, maxZ: 3.85 };

describe("A7.3 physics probe", () => {
  beforeAll(async () => {
    await RAPIER.init();
  });

  it("seeded points are deterministic, bounded and seed-dependent", () => {
    const a = seededProbePoints(7, 50, BOUNDS);
    const b = seededProbePoints(7, 50, BOUNDS);
    const c = seededProbePoints(8, 50, BOUNDS);
    expect(a).toEqual(b);
    expect(a).not.toEqual(c);
    expect(a).toHaveLength(50);
    for (const p of a) {
      expect(p.x).toBeGreaterThanOrEqual(BOUNDS.minX);
      expect(p.x).toBeLessThanOrEqual(BOUNDS.maxX);
      expect(p.z).toBeGreaterThanOrEqual(BOUNDS.minZ);
      expect(p.z).toBeLessThanOrEqual(BOUNDS.maxZ);
    }
  });

  it("sampleTerrainSurface follows the rendered anti-diagonal split", () => {
    const meta = { step: 1, n: 2, min: 0, scale: 1 };
    // a=0 b=1 d=1 c=4 in the single cell.
    const heights = new Float32Array([0, 1, 0, 1, 4, 0, 0, 0, 0]);
    // Height matrix rows +z: [0,1,?], [1,4,?], ... build with n=2 grid:
    heights[0] = 0; heights[1] = 1; heights[2] = 0;
    heights[3] = 1; heights[4] = 4; heights[5] = 0;
    heights[6] = 0; heights[7] = 0; heights[8] = 0;
    // Inside triangle a,b,d: u=v=0.25 → linear 0.5, bilinear 0.625.
    expect(sampleTerrainSurface(heights, meta, 0, 0, 0.25, 0.25)).toBeCloseTo(0.5, 6);
    expect(sampleHeight(heights, meta, 0, 0, 0.25, 0.25)).toBeCloseTo(0.625, 6);
    // Inside triangle b,d,c: u=v=0.75 → 4 - 0.75 - 0.75 = 2.5.
    expect(sampleTerrainSurface(heights, meta, 0, 0, 0.75, 0.75)).toBeCloseTo(2.5, 6);
  });

  it("passes when terrain collider matches the rendered surface", async () => {
    const terrain = twistedTerrain();
    const world = await worldWith(terrain);
    const report = runDropProbes(
      world, BOUNDS, (x, z) => terrainAt(terrain, x, z), [],
      { seed: 3, count: 60 },
    );
    expect(report.pass).toBe(true);
    expect(report.failures).toBe(0);
    expect(report.fallThroughs).toBe(0);
    expect(report.terrainHits).toBe(60);
    expect(report.meshHits).toBe(0);
    expect(report.maxAbsDeltaM).toBeLessThan(1e-3);
  });

  it("negative control: empty world reports every probe as fall-through", async () => {
    const terrain = twistedTerrain();
    const world = await worldWith(null);
    const report = runDropProbes(
      world, BOUNDS, (x, z) => terrainAt(terrain, x, z), [],
      { seed: 3, count: 25 },
    );
    expect(report.pass).toBe(false);
    expect(report.fallThroughs).toBe(25);
    expect(report.failures).toBe(25);
    expect(report.failuresSample[0]?.reason).toBe("fall-through");
  });

  it("negative control: height offset above tolerance fails", async () => {
    const terrain = twistedTerrain();
    const world = await worldWith(terrain);
    const report = runDropProbes(
      world, BOUNDS,
      (x, z) => terrainAt(terrain, x, z) + 0.5,
      [],
      { seed: 3, count: 20 },
    );
    expect(report.pass).toBe(false);
    expect(report.failures).toBe(20);
    expect(report.failuresSample[0]?.reason).toBe("height-mismatch");
    expect(report.failuresSample[0]?.deltaM).toBeCloseTo(0.5, 2);
  });

  it("matches architecture meshes and classifies them as mesh hits", async () => {
    const terrain = twistedTerrain();
    const roof = upwardQuad(2, "roofs");
    const world = await worldWith(terrain, [roof]);
    const report = runDropProbes(
      world, BOUNDS, (x, z) => terrainAt(terrain, x, z), [roof],
      { seed: 3, count: 25 },
    );
    expect(report.pass).toBe(true);
    expect(report.meshHits).toBe(25);
    expect(report.terrainHits).toBe(0);
    expect(report.maxAbsDeltaM).toBeLessThan(1e-3);
  });

  it("treats low architecture as authoritative regardless of tolerance", async () => {
    const meta = { step: 1, n: 4, min: 0, scale: 1 };
    const flat: TerrainColliderData = {
      heights: new Float32Array(25), meta, x0: 0, z0: 0, size: 4,
    };
    const roof = upwardQuad(0.15, "piers");
    const world = await worldWith(flat, [roof]);
    const report = runDropProbes(
      world, BOUNDS, () => 0, [roof],
      { seed: 3, count: 10, toleranceM: 0.2 },
    );
    expect(report.pass).toBe(true);
    expect(report.meshHits).toBe(10);
    expect(report.terrainHits).toBe(0);
  });

  it("negative control: missing roof collider is not excused by terrain", async () => {
    const terrain = twistedTerrain();
    const roof = upwardQuad(2, "roofs");
    const world = await worldWith(terrain);
    const report = runDropProbes(
      world, BOUNDS, (x, z) => terrainAt(terrain, x, z), [roof],
      { seed: 3, count: 15 },
    );
    expect(report.pass).toBe(false);
    expect(report.failures).toBe(15);
    expect(report.failuresSample[0]?.reason).toBe("height-mismatch");
    expect(report.failuresSample[0]?.deltaM).toBeGreaterThan(1);
  });

  it("accepts ground contact under a rendered prop canopy", async () => {
    const terrain = twistedTerrain();
    const prop = upwardQuad(1, "prop:tree");
    const world = await worldWith(terrain);
    const report = runDropProbes(
      world, BOUNDS, (x, z) => terrainAt(terrain, x, z), [prop],
      { seed: 3, count: 15 },
    );
    expect(report.pass).toBe(true);
    expect(report.terrainHits).toBe(15);
    expect(report.meshHits).toBe(0);
  });
});
