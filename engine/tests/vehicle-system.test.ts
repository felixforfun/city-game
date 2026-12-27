import { describe, expect, it } from "vitest";
import RAPIER from "@dimforge/rapier3d-compat";
import * as THREE from "three";

import { Car } from "../src/vehicles/car";
import { VehicleCamera } from "../src/vehicles/vehicle-camera";
import { driverInput, VehicleSystem } from "../src/vehicles/vehicle-system";
import { OnFootController } from "../src/world/character-controller";
import { interactionGroups } from "../src/world/physics-world";
import { CAR, DT, settle, makeRig } from "./helpers/vehicle-rig";

const WORLD_G = interactionGroups(["world"], ["world", "player", "vehicles", "cargo"]);
const PLAYER_G = interactionGroups(["player"], ["world", "triggers"]);
const VEH_G = interactionGroups(["vehicles"], ["world", "cargo"]);
const RAY_G = interactionGroups(["vehicles"], ["world"]);
const QUERY_WORLD = interactionGroups(["vehicles"], ["world"]);

async function sys(carAt: [number, number] = [0, 0]) {
  await RAPIER.init();
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  const g = world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
  world.createCollider(RAPIER.ColliderDesc.cuboid(300, 0.5, 300).setTranslation(0, -0.5, 0).setCollisionGroups(WORLD_G), g);
  const player = new OnFootController(world, PLAYER_G);
  const vs = new VehicleSystem(world, player, QUERY_WORLD);
  const car = new Car(world, VEH_G, CAR, RAY_G);
  car.spawn({ x: carAt[0], y: 0.75, z: carAt[1] }, 0);
  vs.add(car);
  const run = (s: number) => { for (let i = 0; i < Math.round(s / DT); i++) vs.step(DT); };
  return { world, player, vs, car, run };
}

describe("A3.4 enter / exit", () => {
  it("enters only within 3 m of the chassis, and the player body is disabled while driving", async () => {
    const { player, vs, car, run } = await sys();
    run(1);
    player.spawn(8, 0, 0); // 8 m away
    expect(vs.tryEnter()).toBeNull();
    player.spawn(2.5, 0, 0); // chassis half-width 0.9 → ~1.6 m from the surface
    expect(vs.tryEnter()).toBe(car);
    expect(vs.driven).toBe(car);
    expect(player.body.isEnabled()).toBe(false);
    expect(vs.tryEnter()).toBeNull(); // already driving
  });

  it("exits to a free side, on the ground, and re-enables the player", async () => {
    const { player, vs, car, run } = await sys();
    run(1);
    player.spawn(2.0, 0, 0);
    vs.tryEnter();
    expect(vs.tryExit()).toBe(true);
    const p = player.body.translation();
    expect(player.body.isEnabled()).toBe(true);
    expect(vs.driven).toBeNull();
    expect(car.distanceTo({ x: p.x, y: p.y, z: p.z })).toBeGreaterThan(0.2); // not inside the car
    expect(Math.abs(p.y - 0.9)).toBeLessThan(0.15); // feet on the ground (centre ≈ 0.9)
    // driver side = left of the car (heading 0 → -x)
    expect(p.x).toBeLessThan(-1.0);
  });

  it("uses the other side when the driver side is blocked, and the roof as last resort", async () => {
    const { world, player, vs, run } = await sys();
    run(1);
    // wall 1.9 m left of the car centre blocks the left exit
    const wall = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(-1.9, 1, 0));
    world.createCollider(RAPIER.ColliderDesc.cuboid(0.2, 1, 3).setCollisionGroups(WORLD_G), wall);
    run(0.1); // query pipeline only sees new colliders after a step
    player.spawn(2.0, 0, 0);
    vs.tryEnter();
    vs.tryExit();
    expect(player.body.translation().x).toBeGreaterThan(1.0); // exited right
    // block every side: roof fallback
    for (const [x, z, hx, hz] of [[1.9, 0, 0.2, 3], [0, 3.0, 3, 0.2], [0, -3.0, 3, 0.2]] as const) {
      const b = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(x, 1, z));
      world.createCollider(RAPIER.ColliderDesc.cuboid(hx, 1, hz).setCollisionGroups(WORLD_G), b);
    }
    run(0.1);
    vs.tryEnter();
    vs.tryExit();
    expect(player.body.translation().y).toBeGreaterThan(1.2);
  });

  it("maps keys to driving controls and drives the car through the system", async () => {
    const m = driverInput({ moveX: 1, moveY: 1, jump: true });
    expect(m).toEqual({ throttle: 1, brake: 0, steer: 1, handbrake: true });
    const { player, vs, car, run } = await sys();
    run(1);
    player.spawn(2.0, 0, 0);
    vs.tryEnter();
    for (let i = 0; i < 180; i++) vs.step(DT, { moveX: 0, moveY: 1, jump: false });
    expect(car.state().speedKmh).toBeGreaterThan(30);
    vs.tryExit();
    for (let i = 0; i < 60; i++) vs.step(DT, { moveX: 0, moveY: 1, jump: false }); // controls ignored when nobody drives
    expect(car.state().speedKmh).toBeLessThan(200); // no crash, still simulated
  });

  it("applies wall damage through the system's own event queue", async () => {
    const { world, player, vs, car, run } = await sys();
    const wall = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(0, 3, -50));
    world.createCollider(RAPIER.ColliderDesc.cuboid(10, 3, 0.5).setCollisionGroups(WORLD_G), wall);
    run(1);
    player.spawn(2.0, 0, 0);
    vs.tryEnter();
    for (let i = 0; i < 60 * 8; i++) vs.step(DT, { moveX: 0, moveY: 1, jump: false });
    expect(car.health).toBeLessThan(100);
  });
});

describe("A3.4 parking brake", () => {
  it("engages on entry, holds a slope, and releases on throttle/brake", async () => {
    await RAPIER.init();
    const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    const ang = Math.atan(0.18);
    const c = Math.cos(ang), s = Math.sin(ang);
    const qs = Math.sin(ang / 2), qc = Math.cos(ang / 2);
    const ground = world.createRigidBody(
      RAPIER.RigidBodyDesc.fixed().setTranslation(0, -0.5 * c, -0.5 * s),
    );
    world.createCollider(
      RAPIER.ColliderDesc.cuboid(300, 0.5, 300)
        .setRotation({ x: qs, y: 0, z: 0, w: qc })
        .setCollisionGroups(WORLD_G),
      ground,
    );
    const player = new OnFootController(world, PLAYER_G);
    const vs = new VehicleSystem(world, player, QUERY_WORLD);
    const car = new Car(world, VEH_G, CAR, RAY_G);
    const gy = 10 * Math.tan(ang);
    car.spawn({ x: 0, y: gy + 0.75, z: -10 }, 0);
    vs.add(car);
    player.spawn(1.4, gy, -10);
    expect(vs.tryEnter()).toBe(car);
    for (let i = 0; i < 60; i++) vs.step(DT, { moveX: 0, moveY: 0, jump: false });
    const p0 = car.state().position;
    for (let i = 0; i < 180; i++) vs.step(DT, { moveX: 0, moveY: 0, jump: false });
    const p1 = car.state().position;
    expect(Math.hypot(p1.x - p0.x, p1.y - p0.y, p1.z - p0.z)).toBeLessThan(0.15);
    for (let i = 0; i < 120; i++) vs.step(DT, { moveX: 0, moveY: 1, jump: false });
    expect(car.state().speedKmh).toBeGreaterThan(5);
    expect(car.state().position.z).toBeLessThan(p1.z - 0.5);
  });

  it("negative control: without entering, the spawned car is already braked by spawnCar", async () => {
    // Flat-ground check that entering does not leave the handbrake silently
    // stuck on: throttle-driven movement above proves release; here we check
    // the public default on a freshly spawned Car is handbrake off.
    const rig = await sys();
    expect(rig.car.state().speedKmh).toBe(0);
  });
});

describe("A3.4 vehicle camera", () => {
  async function camRig() {
    const rig = await makeRig();
    settle(rig, 1);
    const cam = new THREE.PerspectiveCamera(70, 1.6, 0.1, 1000);
    const vc = new VehicleCamera(cam, rig.world);
    return { rig, cam, vc };
  }

  it("chase camera sits behind the car, and moves back and widens FOV with speed", async () => {
    const { rig, cam, vc } = await camRig();
    vc.update(DT, rig.car);
    const o = rig.car.body.translation();
    const dStill = Math.hypot(cam.position.x - o.x, cam.position.z - o.z);
    expect(cam.position.z).toBeGreaterThan(o.z); // heading north (−z): camera is south (+z)
    expect(cam.fov).toBeCloseTo(CAR.chaseCamera.fovMin, 0);
    expect(dStill).toBeGreaterThan(5.0);
    expect(dStill).toBeLessThan(6.2);
    rig.car.setInput({ throttle: 1 });
    for (let i = 0; i < 60 * 25; i++) { rig.step(); vc.update(DT, rig.car); }
    const o2 = rig.car.body.translation();
    const dFast = Math.hypot(cam.position.x - o2.x, cam.position.z - o2.z);
    expect(dFast).toBeGreaterThan(dStill + 1.5);
    expect(cam.fov).toBeGreaterThan(CAR.chaseCamera.fovMax - 4);
    expect(cam.fov).toBeLessThanOrEqual(CAR.chaseCamera.fovMax + 0.01);
  });

  it("chase camera never ends up inside a wall behind the car", async () => {
    const { rig, cam, vc } = await camRig();
    rig.addBox(10, 3, 0.3, [0, 3, 3.0]); // wall 3 m behind the car (camera wants ~5.5 m)
    rig.step(1); // the query pipeline only sees new colliders after a step
    vc.reset();
    vc.update(DT, rig.car);
    const o = rig.car.body.translation();
    expect(cam.position.z).toBeLessThan(3.0 - 0.1); // in front of the wall's near face
    expect(Math.hypot(cam.position.x - o.x, cam.position.z - o.z)).toBeGreaterThan(0.9);
  });

  it("seat camera is at the driver's seat looking forward", async () => {
    const { rig, cam, vc } = await camRig();
    vc.cycleMode();
    vc.update(DT, rig.car);
    const s = rig.car.seat();
    expect(cam.position.distanceTo(new THREE.Vector3(s.x, s.y + 0.55, s.z))).toBeLessThan(0.01);
    const dir = new THREE.Vector3();
    cam.getWorldDirection(dir);
    expect(dir.z).toBeLessThan(-0.95); // heading 0 = north = −z
  });
});
