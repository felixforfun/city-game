/** A3.4: vehicle definition (engine/assets/vehicles/*.json). Pure data:
 * the same shape serves the car now and the other vehicle classes later. */

export type Vec3Tuple = [number, number, number];

export interface VehicleDef {
  id: string;
  class: "car" | "boat" | "bicycle" | "motorbike" | "soapbox" | "plane" | "helicopter";
  model: string | null;
  mass: number;
  chassis: { halfExtents: Vec3Tuple; offset: Vec3Tuple; centerOfMass: Vec3Tuple };
  wheels: {
    positions: Vec3Tuple[];
    front: number[];
    driven: number[];
    radius: number;
    suspensionRestLength: number;
    maxSuspensionTravel: number;
    suspensionStiffness: number;
    compressionDamping: number;
    relaxationDamping: number;
    maxSuspensionForce: number;
    frictionSlipFront: number;
    frictionSlipRear: number;
    sideFrictionStiffness: number;
  };
  steering: {
    maxAngleRad: number;
    rateRadPerS: number;
    /** 0..1: fraction of max steering removed at fullSensitivitySpeed. */
    speedSensitivity: number;
    fullSensitivitySpeed: number;
  };
  engine: {
    /** [speed m/s, total engine force N] pairs, ascending speed. */
    forceCurve: [number, number][];
    reverseForce: number;
    reverseMaxSpeed: number;
    /** Peak service-brake deceleration in g (wheel brakes are not friction-limited in Rapier). */
    brakeDecelG: number;
    /** Engine-braking deceleration in g when coasting (throttle and brake released). */
    coastDecelG?: number;
    /** Peak handbrake deceleration in g (rear wheels while rolling, all wheels parked). */
    handbrakeDecelG: number;
    /** Rear friction-slip multiplier while the handbrake is held. */
    handbrakeRearGrip: number;
    topSpeedCap: number;
  };
  aero: { dragK: number; rollingResistance: number; downforceK: number };
  assists: { yawDamping: number; antiRoll: number; autoRightSeconds: number; gravityScale?: number };
  damage: {
    thresholdN: number;
    impulsePerHealth: number;
    lightSmokeAt: number;
    heavySmokeAt: number;
    heavyPowerScale: number;
  };
  seat: Vec3Tuple;
  chaseCamera: { distanceMin: number; distanceMax: number; fovMin: number; fovMax: number };
  /** Numeric targets used by the headless test table (card A3.4/A3.6). */
  tests: Record<string, number | [number, number]>;
}

/** Linear interpolation on an ascending [x, y] table, clamped at both ends. */
export function sampleCurve(curve: [number, number][], x: number): number {
  const first = curve[0];
  const last = curve[curve.length - 1];
  if (!first || !last) return 0;
  if (x <= first[0]) return first[1];
  if (x >= last[0]) return last[1];
  for (let i = 1; i < curve.length; i++) {
    const a = curve[i - 1]!;
    const b = curve[i]!;
    if (x <= b[0]) {
      const t = (x - a[0]) / (b[0] - a[0]);
      return a[1] + (b[1] - a[1]) * t;
    }
  }
  return last[1];
}

/** Throws with a readable message on the mistakes a hand-edited JSON makes. */
export function validateVehicleDef(def: VehicleDef): VehicleDef {
  const fail = (m: string): never => { throw new Error(`vehicle ${def.id}: ${m}`); };
  const n = def.wheels.positions.length;
  if (n < 2) fail("needs at least 2 wheels");
  for (const i of [...def.wheels.front, ...def.wheels.driven]) {
    if (!Number.isInteger(i) || i < 0 || i >= n) fail(`wheel index ${i} out of range 0..${n - 1}`);
  }
  const c = def.engine.forceCurve;
  for (let i = 1; i < c.length; i++) {
    if (c[i]![0] <= c[i - 1]![0]) fail("forceCurve speeds must ascend");
  }
  if (def.mass <= 0) fail("mass must be positive");
  return def;
}
