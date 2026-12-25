import RAPIER from "@dimforge/rapier3d-compat";

import carDef from "../../assets/vehicles/car_compact.json";
import { Car } from "../../src/vehicles/car";
import type { VehicleDef } from "../../src/vehicles/vehicle-def";
import { interactionGroups } from "../../src/world/physics-world";

export const DT = 1 / 60;
export const KMH = 1 / 3.6;
export const CAR = carDef as unknown as VehicleDef;
const WORLD_G = interactionGroups(["world"], ["world", "player", "vehicles", "cargo"]);
const VEH_G = interactionGroups(["vehicles"], ["world", "cargo"]);
const RAY_G = interactionGroups(["vehicles"], ["world"]);

export interface Rig {
  world: RAPIER.World;
  queue: RAPIER.EventQueue;
  car: Car;
  t: number;
  step(n?: number): void;
  addBox(hx: number, hy: number, hz: number, pos: [number, number, number], rotEuler?: [number, number, number]): void;
  /** Set the chassis velocity along its own forward axis (m/s). */
  launch(speedMs: number): void;
}

export async function makeRig(opts: {
  def?: VehicleDef; spawnY?: number; headingDeg?: number; flat?: boolean; at?: [number, number];
} = {}): Promise<Rig> {
  await RAPIER.init();
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  const queue = new RAPIER.EventQueue(true);
  const rig = {} as Rig;
  rig.world = world;
  rig.queue = queue;
  rig.t = 0;
  rig.addBox = (hx, hy, hz, pos, rot = [0, 0, 0]) => {
    const body = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(...pos));
    const q = new RAPIER.Quaternion(0, 0, 0, 1);
    const [rx, ry, rz] = rot;
    // intrinsic X then Y then Z; only single-axis rotations are used in tests
    const s = (a: number) => Math.sin(a / 2), c = (a: number) => Math.cos(a / 2);
    q.x = s(rx) * c(ry) * c(rz); q.y = c(rx) * s(ry) * c(rz); q.z = c(rx) * c(ry) * s(rz); q.w = c(rx) * c(ry) * c(rz);
    world.createCollider(RAPIER.ColliderDesc.cuboid(hx, hy, hz).setRotation(q).setCollisionGroups(WORLD_G).setFriction(1), body);
  };
  if (opts.flat !== false) rig.addBox(3000, 0.5, 3000, [0, -0.5, 0]);
  const [sx, sz] = opts.at ?? [0, 0];
  rig.car = new Car(world, VEH_G, opts.def ?? CAR, RAY_G);
  rig.car.spawn({ x: sx, y: opts.spawnY ?? 0.75, z: sz }, opts.headingDeg ?? 0);
  rig.step = (n = 1) => {
    for (let i = 0; i < n; i++) {
      rig.car.update(DT);
      world.step(queue);
      rig.car.applyContactForces(queue, DT);
      rig.t += DT;
    }
  };
  rig.launch = (v) => {
    const s = rig.car.state();
    const yaw = (s.headingDeg * Math.PI) / 180;
    rig.car.body.setLinvel({ x: Math.sin(yaw) * v, y: 0, z: -Math.cos(yaw) * v }, true);
  };
  return rig;
}

/** Let the car settle on its suspension. */
export function settle(rig: Rig, seconds = 1.5): void { rig.step(Math.round(seconds / DT)); }
