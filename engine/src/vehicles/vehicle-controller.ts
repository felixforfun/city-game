/** A3.4 step 0: the interface every vehicle class implements (car now;
 * boat, bike, aircraft in A4). Enter/exit, damage, safety respawn,
 * cameras and the HUD talk only to this. */

import type { VehicleDef } from "./vehicle-def";

export interface VehicleInput {
  /** -1..1. Positive = forward. Negative or `brake` while (nearly) stopped = reverse. */
  throttle: number;
  /** 0..1 */
  brake: number;
  /** -1..1. Positive = right. */
  steer: number;
  handbrake: boolean;
  /** Class-specific extra axis (e.g. flaps); unused by the car. */
  aux?: number;
}

export type DamageLevel = "ok" | "light_smoke" | "heavy_smoke" | "dead";

export interface VehicleState {
  /** Signed speed along the vehicle's forward axis, m/s. */
  forwardSpeed: number;
  speedMs: number;
  speedKmh: number;
  health: number;
  damageLevel: DamageLevel;
  /** At least two wheels (or the class's equivalent) touching the surface. */
  grounded: boolean;
  wheelsInContact: number;
  rollDeg: number;
  pitchDeg: number;
  upsideDown: boolean;
  /** Compass degrees, 0 = north (-z), 90 = east (+x). */
  headingDeg: number;
  position: { x: number; y: number; z: number };
}

export interface Placement {
  x: number;
  y: number;
  z: number;
}

export interface VehicleController {
  readonly def: VehicleDef;
  spawn(placement: Placement, headingDeg: number): void;
  setInput(input: Partial<VehicleInput>): void;
  /** Before world.step(): apply controls, forces and assists. */
  update(dt: number): void;
  state(): VehicleState;
  /** Driver's-seat position in world space. */
  seat(): Placement;
  dispose(): void;
}
