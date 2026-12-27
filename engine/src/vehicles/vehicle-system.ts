/** A3.4: owns the vehicles in a world: enter/exit, driver input mapping,
 * the single physics step (with the contact-force event queue for damage). */

import RAPIER from "@dimforge/rapier3d-compat";

import { CAPSULE_HALF_HEIGHT, CAPSULE_RADIUS, FEET_OFFSET, type OnFootController } from "../world/character-controller";
import type { Car } from "./car";
import type { VehicleInput } from "./vehicle-controller";

/** Subset of input/bindings ActionState the driver needs. */
export interface DriverControls {
  moveX: number;
  moveY: number;
  jump: boolean;
}

/** W/S = throttle/brake-reverse, A/D = steer, Space = handbrake. */
export function driverInput(c: DriverControls): Partial<VehicleInput> {
  return { throttle: c.moveY, brake: 0, steer: c.moveX, handbrake: c.jump };
}

export const ENTER_RANGE_M = 3;
/** Largest ground height difference between the car and an exit spot, m. */
const MAX_EXIT_STEP = 0.8;

export class VehicleSystem {
  readonly cars: Car[] = [];
  readonly queue = new RAPIER.EventQueue(true);
  driven: Car | null = null;
  /** Parking brake engaged on entry / spawn; released by throttle or brake. */
  private parkingBrake = false;
  private readonly capsule = new RAPIER.Capsule(CAPSULE_HALF_HEIGHT, CAPSULE_RADIUS);

  constructor(
    private readonly world: RAPIER.World,
    private readonly player: OnFootController,
    /** Query groups for ground rays (world geometry only). */
    private readonly worldQuery: number,
  ) {}

  add(car: Car): Car {
    this.cars.push(car);
    return car;
  }

  /** Remove and dispose a car that is not being driven. */
  remove(car: Car): boolean {
    if (car === this.driven) return false;
    const i = this.cars.indexOf(car);
    if (i < 0) return false;
    this.cars.splice(i, 1);
    car.dispose();
    return true;
  }

  nearest(p: { x: number; y: number; z: number }, maxDist = ENTER_RANGE_M): Car | null {
    let best: Car | null = null;
    let bestD = maxDist;
    for (const c of this.cars) {
      const d = c.distanceTo(p);
      if (d <= bestD) { best = c; bestD = d; }
    }
    return best;
  }

  /** Enter the nearest vehicle within range. */
  tryEnter(): Car | null {
    if (this.driven) return null;
    const t = this.player.body.translation();
    const car = this.nearest({ x: t.x, y: t.y, z: t.z });
    if (!car) return null;
    this.driven = car;
    this.player.body.setEnabled(false);
    this.parkingBrake = true;
    car.setInput({ throttle: 0, brake: 0, steer: 0, handbrake: true });
    return car;
  }

  private groundY(x: number, fromY: number, z: number): number | null {
    const hit = this.world.castRay(
      new RAPIER.Ray({ x, y: fromY, z }, { x: 0, y: -1, z: 0 }), 8, true,
      undefined, this.worldQuery,
    );
    return hit ? fromY - hit.timeOfImpact : null;
  }

  /** Candidate exit spots in priority order: driver side, passenger side,
   * behind, in front; each checked for ground and free space (shape query). */
  private exitSpot(car: Car): { x: number; y: number; z: number } | null {
    const { forward, right } = car.axes();
    const [hx, , hz] = car.def.chassis.halfExtents;
    const side = hx + CAPSULE_RADIUS + 0.35;
    const back = hz + CAPSULE_RADIUS + 0.35;
    const o = car.body.translation();
    const carGround = this.groundY(o.x, o.y + 0.4, o.z) ?? o.y - 0.75;
    const cands: [number, number][] = [
      [-right[0] * side, -right[2] * side],
      [right[0] * side, right[2] * side],
      [forward[0] * -back, forward[2] * -back],
      [forward[0] * back, forward[2] * back],
    ];
    for (const [dx, dz] of cands) {
      const x = o.x + dx, z = o.z + dz;
      // Ray from just above the chassis floor, not from high above: a ray from
      // overhead would land on a wall top or a roof and "exit" onto it.
      const gy = this.groundY(x, o.y + 0.4, z);
      if (gy === null || Math.abs(gy - carGround) > MAX_EXIT_STEP) continue;
      const pos = { x, y: gy + FEET_OFFSET + 0.05, z };
      const blocked = this.world.intersectionWithShape(
        pos, { x: 0, y: 0, z: 0, w: 1 }, this.capsule,
        undefined, undefined, car.chassis,
      );
      if (!blocked) return { x, y: gy, z };
    }
    return null;
  }

  /** Leave the driven vehicle; falls back to the roof if every side is blocked. */
  tryExit(): boolean {
    const car = this.driven;
    if (!car) return false;
    const spot = this.exitSpot(car);
    const seat = car.seat();
    const at = spot ?? { x: seat.x, y: seat.y + 1.2, z: seat.z };
    this.player.body.setEnabled(true);
    this.player.spawn(at.x, at.y, at.z);
    // Leaving a car parks it: keep the handbrake on so it stays put.
    car.setInput({ throttle: 0, brake: 0, steer: 0, handbrake: true });
    this.parkingBrake = false;
    this.driven = null;
    return true;
  }

  /** One fixed step: drive input → car forces → world step → damage. */
  step(dt: number, controls?: DriverControls): void {
    if (this.driven && controls) {
      const wantsDrive = Math.abs(controls.moveY) > 0.05;
      if (this.parkingBrake && wantsDrive) this.parkingBrake = false;
      this.driven.setInput({
        ...driverInput(controls),
        handbrake: controls.jump || this.parkingBrake,
      });
    }
    for (const c of this.cars) c.update(dt);
    this.world.step(this.queue);
    for (const c of this.cars) c.applyContactForces(this.queue, dt);
  }
}
