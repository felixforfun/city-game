import { beforeAll, describe, expect, it } from "vitest";
import * as THREE from "three";
import RAPIER from "@dimforge/rapier3d-compat";

import { AmbientCarColliders } from "../src/life/ambient-car-colliders";
import { AmbientLife } from "../src/life/ambient-life";
import type { RoadGraph } from "../src/life/road-network";
import { interactionGroups } from "../src/world/physics-world";

const BOUNDS = { minX: -10, maxX: 110, minZ: -10, maxZ: 110 };

function loopGraph(size = 100): RoadGraph {
  return {
    edges: [
      { a: 1, b: 2, way: "w/1", class: "residential", car: true, length: size, maxspeed: 30, oneway: false, layer: 0, elev: "ground", points: [[0, 0], [size, 0]] },
      { a: 2, b: 3, way: "w/2", class: "residential", car: true, length: size, maxspeed: 30, oneway: false, layer: 0, elev: "ground", points: [[size, 0], [size, size]] },
      { a: 3, b: 4, way: "w/3", class: "residential", car: true, length: size, maxspeed: 30, oneway: false, layer: 0, elev: "ground", points: [[size, size], [0, size]] },
      { a: 4, b: 1, way: "w/4", class: "residential", car: true, length: size, maxspeed: 30, oneway: false, layer: 0, elev: "ground", points: [[0, size], [0, 0]] },
    ],
  };
}

const CRASHED = {
  x: 0, z: 0, tx: 1, tz: 0, heading: 0, speed: 0, color: 0, model: 8,
  crashed: true,
};

function projectileWorld(groups: number) {
  const world = new RAPIER.World({ x: 0, y: 0, z: 0 });
  const body = world.createRigidBody(
    RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(-9, 0.7, 0)
      .setLinvel(16, 0, 0)
      .lockRotations(),
  );
  world.createCollider(
    RAPIER.ColliderDesc.cuboid(0.4, 0.4, 0.4).setCollisionGroups(groups),
    body,
  );
  return { world, body };
}

describe("crashed ambient car colliders", () => {
  beforeAll(async () => { await RAPIER.init(); });

  it("blocks a moving vehicle instead of letting it pass through", () => {
    const groups = interactionGroups(["vehicles"], ["world", "vehicles"]);
    const { world, body } = projectileWorld(groups);
    const colliders = new AmbientCarColliders(world, groups);
    const states = [CRASHED];
    colliders.sync(states, () => 0);
    expect(colliders.count).toBe(1);
    const wreck = colliders.body(0)!;
    expect(wreck.translation().y).toBeCloseTo(0.7, 5);
    for (let i = 0; i < 120; i++) {
      colliders.sync(states, () => 0);
      world.step();
    }
    const x = body.translation().x;
    // Stopped in front of the 3.98 m long wreck (front face at x ≈ -1.99).
    expect(x).toBeLessThan(-1.8);
    expect(x).toBeGreaterThan(-9);

    // Negative control: the same projectile without the wreck passes through.
    const free = projectileWorld(groups);
    for (let i = 0; i < 120; i++) free.world.step();
    expect(free.body.translation().x).toBeGreaterThan(10);
  });

  it("follows the crash slide and disappears when the car recovers", () => {
    const groups = interactionGroups(["vehicles"], ["world", "vehicles"]);
    const world = new RAPIER.World({ x: 0, y: 0, z: 0 });
    const colliders = new AmbientCarColliders(world, groups);
    const states = [{ ...CRASHED }];
    colliders.sync(states, () => 0);
    const wreck = colliders.body(0)!;
    world.step();
    expect(wreck.translation().x).toBeCloseTo(0, 5);

    states[0]!.x = 2.5;
    states[0]!.z = -1.5;
    states[0]!.heading = Math.PI / 2;
    colliders.sync(states, () => 0);
    world.step();
    expect(wreck.translation().x).toBeCloseTo(2.5, 4);
    expect(wreck.translation().z).toBeCloseTo(-1.5, 4);
    expect(Math.abs(wreck.rotation().y)).toBeCloseTo(Math.sin(Math.PI / 4), 4);

    states[0]!.crashed = false;
    colliders.sync(states, () => 0);
    expect(colliders.count).toBe(0);
    expect(colliders.has(0)).toBe(false);
    expect(world.colliders.len()).toBe(0);
  });

  it("AmbientLife wires wreck colliders on impact and clears them on recovery", () => {
    const groups = interactionGroups(["vehicles"], ["world", "vehicles"]);
    const world = new RAPIER.World({ x: 0, y: 0, z: 0 });
    const life = new AmbientLife({
      scene: new THREE.Scene(),
      graph: loopGraph(),
      bounds: BOUNDS,
      heightAt: () => 0,
      carCount: 1,
      pedCount: 0,
      seed: 4,
      physics: { world, vehicleGroups: groups },
    });
    for (let i = 0; i < 30; i++) life.update(0.05);
    const car = life.traffic.snapshotCars()[0]!;
    life.update(0.05, [{
      x: car.x, z: car.z, vx: 10, vz: 0, radius: 1.6, kind: "vehicle",
    }]);
    life.sync();
    expect(life.traffic.cars[0]!.crashed).toBe(true);
    expect(life.crashedCarColliderCount()).toBe(1);
    expect(world.colliders.len()).toBe(1);

    for (let i = 0; i < 320; i++) life.update(0.05);
    life.sync();
    expect(life.traffic.cars[0]!.crashed).toBe(false);
    expect(life.crashedCarColliderCount()).toBe(0);
    life.dispose();
  });
});
