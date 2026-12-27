import { beforeAll, describe, expect, it } from "vitest";

import RAPIER from "@dimforge/rapier3d-compat";

import {
  FEET_OFFSET,
  JUMP_VELOCITY,
  OnFootController,
  RUN_SPEED,
  WALK_SPEED,
  groundSpeedFromDisplacement,
} from "../src/world/character-controller";
import { interactionGroups } from "../src/world/physics-world";

const DT = 1 / 60;
const GROUPS = interactionGroups(["player"], ["world"]);
const FLAT = { x: 0, y: -9.81, z: 0 };

function rig() {
  const world = new RAPIER.World(FLAT);
  const ground = world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
  world.createCollider(
    // 200 m wide: a 10 s run covers 46 m and must stay on the ground
    RAPIER.ColliderDesc.cuboid(100, 0.5, 50).setTranslation(0, -0.5, 0),
    ground,
  );
  const c = new OnFootController(world, GROUPS);
  c.spawn(0, 0, 0);
  return { world, c };
}

function walk(c: OnFootController, world: RAPIER.World, seconds: number,
              input = { moveX: 1, moveZ: 0, run: false, jump: false }) {
  const steps = Math.round(seconds / DT);
  for (let s = 0; s < steps; s++) {
    c.update(DT, input);
    world.step();
  }
}

describe("A3.2 on-foot controller (card numeric checks)", () => {
  beforeAll(async () => { await RAPIER.init(); });

  it("walking 10 s on flat covers 17 ± 1 m", () => {
    const { world, c } = rig();
    walk(c, world, 10);
    expect(c.body.translation().x).toBeGreaterThanOrEqual(16.0);
    expect(c.body.translation().x).toBeLessThanOrEqual(18.0);
  });

  it("run speed is 4.6 m/s", () => {
    const { world, c } = rig();
    walk(c, world, 10, { moveX: 1, moveZ: 0, run: true, jump: false });
    const x = c.body.translation().x;
    expect(Math.abs(x - RUN_SPEED * 10)).toBeLessThanOrEqual(1);
  });

  it("update reports the position it moved to, so per-step speed is non-zero", () => {
    const { world, c } = rig();
    for (let s = 0; s < 30; s++) {
      c.update(DT, { moveX: 0, moveZ: 0, run: false, jump: false });
      world.step();
    }
    const before = c.body.translation();
    const st = c.update(DT, { moveX: 1, moveZ: 0, run: false, jump: false });
    expect(groundSpeedFromDisplacement(st.x - before.x, st.z - before.z, DT))
      .toBeCloseTo(WALK_SPEED, 3);
    world.step();
    expect(c.body.translation().x).toBeCloseTo(st.x, 5);
    // Negative control: standing still reads zero ground speed.
    const idleBefore = c.body.translation();
    const idle = c.update(DT, { moveX: 0, moveZ: 0, run: false, jump: false });
    expect(groundSpeedFromDisplacement(
      idle.x - idleBefore.x, idle.z - idleBefore.z, DT,
    )).toBe(0);
  });

  it("climbs a 0.3 m step", () => {
    const { world, c } = rig();
    const step = world.createRigidBody(RAPIER.RigidBodyDesc.fixed()
      .setTranslation(2, 0.15, 0)); // 0.3 m tall box top at y=0.3
    world.createCollider(RAPIER.ColliderDesc.cuboid(0.3, 0.15, 2), step);
    walk(c, world, 1.5); // x ≈ 2.5 — past the near face on the box
    const feet = c.body.translation().y - FEET_OFFSET;
    expect(feet).toBeGreaterThanOrEqual(0.25); // stepped up onto the box
    expect(c.isGrounded).toBe(true);
  });

  it("stops sliding on a 30° ramp (idle) and climbs it", () => {
    const { world, c } = rig();
    const ang = 30 * Math.PI / 180;
    const ramp = world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
    // surface through (0,0) rising toward +x at 30°; half-thickness 0.1
    const cx = 2.5 * Math.cos(ang) - 0.1 * Math.sin(ang);
    const cy = 2.5 * Math.sin(ang) + 0.1 * Math.cos(ang);
    world.createCollider(
      RAPIER.ColliderDesc.cuboid(5, 0.1, 2)
        .setTranslation(cx, cy, 0)
        .setRotation({ w: Math.cos(ang / 2), x: 0, y: 0, z: Math.sin(ang / 2) }),
      ramp,
    );
    c.spawn(0, 0, 0);
    walk(c, world, 1);          // x ≈ 1.7, on the ramp at y ≈ 0.85
    walk(c, world, 2, { moveX: 0, moveZ: 0, run: false, jump: false }); // idle
    const t = c.body.translation();
    expect(t.x).toBeGreaterThan(1);                    // stayed up the ramp
    expect(t.y - FEET_OFFSET).toBeGreaterThan(0.5);    // gained height
    expect(c.isGrounded).toBe(true);                   // not sliding off
  });

  it("slides down a 55° ramp when idle", () => {
    const { world, c } = rig();
    const ang = 55 * Math.PI / 180;
    const ramp = world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
    const cx = 2.5 * Math.cos(ang) - 0.1 * Math.sin(ang);
    const cy = 2.5 * Math.sin(ang) + 0.1 * Math.cos(ang);
    world.createCollider(
      RAPIER.ColliderDesc.cuboid(5, 0.1, 2)
        .setTranslation(cx, cy, 0)
        .setRotation({ w: Math.cos(ang / 2), x: 0, y: 0, z: Math.sin(ang / 2) }),
      ramp,
    );
    c.spawn(0, 0, 0);
    walk(c, world, 0.5); // walk partway up
    const x0 = c.body.translation().x;
    walk(c, world, 3, { moveX: 0, moveZ: 0, run: false, jump: false });
    // rapier's kinematic slide is gentle (no slope acceleration), but the
    // character must move back down the 55° ramp instead of sticking
    expect(c.body.translation().x).toBeLessThan(x0 - 0.2);
    expect(c.isGrounded).toBe(true);
  });

  it("jump apex ≈ 1.1 m on flat ground", () => {
    const { world, c } = rig();
    for (let s = 0; s < 30; s++) { c.update(DT, { moveX: 0, moveZ: 0, run: false, jump: false }); world.step(); }
    expect(c.isGrounded).toBe(true);
    let apex = 0;
    for (let s = 0; s < 120; s++) {
      const st = c.update(DT, { moveX: 0, moveZ: 0, run: false, jump: s === 0 });
      world.step();
      apex = Math.max(apex, st.y - FEET_OFFSET);
    }
    expect(apex).toBeGreaterThan(0.9);
    expect(apex).toBeLessThan(1.3);
  });

  it("JUMP_VELOCITY matches the apex target", () => {
    expect(JUMP_VELOCITY).toBeCloseTo(Math.sqrt(2 * 9.81 * 1.1), 2);
    expect(WALK_SPEED).toBeCloseTo(1.7, 2);
    expect(RUN_SPEED).toBeCloseTo(4.6, 2);
  });

  it("safety net: rescues capsule from void / NaN to last safe spot", () => {
    const { world, c } = rig();
    c.setSafety(() => 0, -25);
    // settle > 2 s so a safe spot is recorded, then move to another spot
    for (let s = 0; s < 150; s++) { c.update(DT, { moveX: 1, moveZ: 0, run: false, jump: false }); world.step(); }
    expect(c.rescues).toBe(0); // negative control: normal walking never rescues
    c.body.setTranslation({ x: 10, y: -50, z: 0 }, true);
    const st = c.update(DT, { moveX: 0, moveZ: 0, run: false, jump: false });
    expect(c.rescues).toBe(1);
    expect(st.y).toBeGreaterThan(-1);
    expect(st.x).toBeLessThan(10);
    c.body.setTranslation({ x: NaN, y: 1, z: 0 }, true);
    const st2 = c.update(DT, { moveX: 0, moveZ: 0, run: false, jump: false });
    expect(c.rescues).toBe(2);
    expect(Number.isFinite(st2.x)).toBe(true);
  });

  it("player is blocked by a car but never pushes it", async () => {
    // Production groups: capsule physically collides with the world only;
    // its controller query still includes vehicles as obstacles.
    const PHYS = interactionGroups(["player"], ["world"]);
    const QUERY = interactionGroups(["player"], ["world", "vehicles"]);
    const VEH = interactionGroups(["vehicles"], ["world", "vehicles", "player"]);
    const makeWorld = (playerG: number, vehG: number, carX: number) => {
      const world = new RAPIER.World(FLAT);
      const ground = world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
      world.createCollider(
        RAPIER.ColliderDesc.cuboid(100, 0.5, 50).setTranslation(0, -0.5, 0),
        ground,
      );
      const car = world.createRigidBody(
        RAPIER.RigidBodyDesc.dynamic().setTranslation(carX, 0.7, 0),
      );
      world.createCollider(
        RAPIER.ColliderDesc.cuboid(0.9, 0.7, 0.9)
          .setMass(1200)
          .setCollisionGroups(vehG),
        car,
      );
      const c = new OnFootController(world, playerG, QUERY);
      c.spawn(0, 0, 0);
      for (let s = 0; s < 30; s++) {
        c.update(DT, { moveX: 0, moveZ: 0, run: false, jump: false });
        world.step();
      }
      return { world, c, car };
    };
    const blocked = makeWorld(PHYS, VEH, 3);
    const carX0 = blocked.car.translation().x;
    walk(blocked.c, blocked.world, 2, { moveX: 1, moveZ: 0, run: false, jump: false });
    // Blocked at the car's near face (3 - 0.9 - 0.35 = 1.75), not passing.
    expect(blocked.c.body.translation().x).toBeLessThan(2.0);
    expect(blocked.c.body.translation().x).toBeGreaterThan(1.4);
    expect(Math.abs(blocked.car.translation().x - carX0)).toBeLessThan(0.05);

    // Negative control: old groups where the kinematic capsule physically
    // touched a car. Dropping the player just inside the car's side shoves
    // it away; with the new groups the same overlap leaves the car parked.
    const overlapPush = (playerG: number, vehG: number) => {
      const world = new RAPIER.World(FLAT);
      const ground = world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
      world.createCollider(
        RAPIER.ColliderDesc.cuboid(100, 0.5, 50).setTranslation(0, -0.5, 0),
        ground,
      );
      const car = world.createRigidBody(
        RAPIER.RigidBodyDesc.dynamic().setTranslation(1.0, 0.7, 0),
      );
      world.createCollider(
        RAPIER.ColliderDesc.cuboid(0.9, 0.7, 0.9)
          .setMass(1200)
          .setCollisionGroups(vehG),
        car,
      );
      const c = new OnFootController(world, playerG, QUERY);
      c.spawn(0, 0, 0);
      for (let s = 0; s < 60; s++) {
        c.update(DT, { moveX: 0, moveZ: 0, run: false, jump: false });
        world.step();
      }
      return car.translation().x - 1.0;
    };
    expect(Math.abs(overlapPush(PHYS, VEH))).toBeLessThan(0.05);
    const buggy = overlapPush(
      interactionGroups(["player"], ["world", "vehicles"]),
      interactionGroups(["vehicles"], ["world", "player", "vehicles"]),
    );
    expect(buggy).toBeGreaterThan(0.03);
  });

  it("safety net: rescues when falling 5 m below the queried terrain", () => {
    const { world, c } = rig();
    c.setSafety(() => 0, Number.NEGATIVE_INFINITY);
    for (let s = 0; s < 30; s++) { c.update(DT, { moveX: 0, moveZ: 0, run: false, jump: false }); world.step(); }
    c.body.setTranslation({ x: 0, y: -6, z: 0 }, true);
    const st = c.update(DT, { moveX: 0, moveZ: 0, run: false, jump: false });
    expect(c.rescues).toBe(1);
    expect(st.y).toBeGreaterThan(0);
  });
});
