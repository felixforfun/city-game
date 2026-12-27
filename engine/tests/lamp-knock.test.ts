import { beforeAll, describe, expect, it } from "vitest";
import RAPIER from "@dimforge/rapier3d-compat";

import {
  ChunkColliders,
  LAMP_KNOCK_MIN_SPEED,
  type LampKnockFootprint,
  type TerrainColliderData,
} from "../src/world/chunk-colliders";
import { interactionGroups } from "../src/world/physics-world";

const WORLD_G = interactionGroups(["world"], ["world", "player", "vehicles", "cargo"]);
const VEH_G = interactionGroups(["vehicles"], ["world", "cargo", "vehicles"]);
const DT = 1 / 60;

function lampTerrain(lamps: number[][]): TerrainColliderData {
  return {
    heights: new Float32Array(9), // n = 2 → 3×3 flat grid at y = 0
    meta: { step: 2, n: 2, min: 0, scale: 1 },
    x0: 0,
    z0: 0,
    size: 4,
    props: { lamp_street: lamps },
  };
}

function footprint(x: number, z: number, speed: number): LampKnockFootprint {
  return {
    x, y: 0.7, z,
    forwardX: 1, forwardZ: 0,
    rightX: 0, rightZ: 1,
    halfWidth: 0.5, halfLength: 0.8,
    vx: speed, vz: 0, speed,
  };
}

describe("street lamps knocked over by vehicles", () => {
  beforeAll(async () => { await RAPIER.init(); });

  it("topples a lamp in the car footprint and settles it on the ground", () => {
    const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    const colliders = new ChunkColliders(world, WORLD_G, { decimate: 1 });
    const terrain = lampTerrain([
      [1, 0, 1, 0],
      [3, 0, 1, 0],
    ]);
    expect(colliders.add("c_0_0", terrain)).toBe(3); // terrain + 2 lamps

    // Not knocked by a miss, and not by a slow creep below threshold.
    expect(colliders.knockLampsInFootprint(footprint(1, 3, 6))).toBe(0);
    expect(colliders.knockLampsInFootprint(
      footprint(1, 1, LAMP_KNOCK_MIN_SPEED * 0.5),
    )).toBe(0);

    expect(colliders.knockLampsInFootprint(footprint(1, 1, 6))).toBe(1);
    expect(colliders.knockLampsInFootprint(footprint(1, 1, 6))).toBe(0); // already down
    const first: Array<{ index: number; pos: { x: number; y: number; z: number }; quat: { x: number; y: number; z: number; w: number } }> = [];
    colliders.syncKnockedLamps((chunkId, index, pos, quat) => {
      expect(chunkId).toBe("c_0_0");
      first.push({ index, pos, quat });
    });
    // The untouched second lamp stays upright; the knocked one starts at its row.
    expect(first).toHaveLength(1);
    expect(first[0]!.index).toBe(0);
    expect(first[0]!.pos.x).toBeCloseTo(1, 3);
    expect(first[0]!.pos.z).toBeCloseTo(1, 3);
    expect(first[0]!.pos.y).toBeCloseTo(0, 3);

    for (let i = 0; i < 240; i++) world.step();
    let tiltedUpY = 1;
    colliders.syncKnockedLamps((_chunkId, _index, _pos, quat) => {
      tiltedUpY = 1 - 2 * (quat.x * quat.x + quat.z * quat.z);
    });
    expect(tiltedUpY).toBeLessThan(0.5); // tipped more than 60° from upright

    // The second lamp can still be knocked by a footprint that overlaps it.
    expect(colliders.knockLampsInFootprint(footprint(3, 1, 8))).toBe(1);
    let count = 0;
    colliders.syncKnockedLamps(() => count++);
    expect(count).toBe(2);

    colliders.remove("c_0_0");
    count = 0;
    colliders.syncKnockedLamps(() => count++);
    expect(count).toBe(0);
    expect(colliders.size).toBe(0);
  });

  it("upright lamp colliders do not block a vehicle body", () => {
    const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    const colliders = new ChunkColliders(world, WORLD_G, { decimate: 1 });
    expect(colliders.add("c_0_0", lampTerrain([[1, 0, 1, 0]]))).toBe(2);

    const body = world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(1, 1, 0)
        .setGravityScale(0)
        .setLinvel(0, 0, 5),
    );
    world.createCollider(
      RAPIER.ColliderDesc.ball(0.3).setMass(100).setCollisionGroups(VEH_G),
      body,
    );
    for (let i = 0; i < 60; i++) world.step();
    // Passed through the lamp at z = 1 instead of being stopped by it.
    expect(body.translation().z).toBeGreaterThan(3);
    expect(colliders.knockLampsInFootprint(footprint(1, 1, 4))).toBe(1);
  });
});
