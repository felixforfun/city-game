/** A3.4: vehicle definition (engine/assets/vehicles/*.json). Pure data:
 * the same shape serves the car now and the other vehicle classes later. */

export type Vec3Tuple = [number, number, number];

/** Per-vehicle engine sound profile; every field has a safe default in the
 * audio engine so older definitions keep working unchanged. */
export interface VehicleAudioProfile {
  idleHz: number;
  pitchPerMs: number;
  maxHz: number;
  gainBase: number;
  gainPerMs: number;
  gainMax: number;
  mainWave: string;
  subWave: string;
  mainGain: number;
  subGain: number;
  harmGain: number;
  fifthGain: number;
  filterBase: number;
  filterPerMs: number;
  filterMax: number;
  /** Key of a recorded engine loop in the audio engine's sample table. */
  sample?: string;
  /** Native pitch (Hz) of the recorded loop at playbackRate 1. */
  samplePitchHz?: number;
  /** Share of the engine layer carried by the sample loop once loaded (0..1). */
  sampleMix?: number;
  /** Electric drivetrain: uses the motor whine loop and near-silent standstill. */
  ev?: boolean;
}

/** Profile after defaults have been merged; `sample` is null for synth-only cars. */
export type ResolvedVehicleAudioProfile =
  Required<Omit<VehicleAudioProfile, "sample">> & { sample: string | null };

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
    /** Static suspension sag at rest (m), used to seat the GLB visual. */
    staticSagM?: number;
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
    /** Collision energy (J) absorbed per health point. Defaults to 8 × mass. */
    joulesPerHealth?: number;
    /** Collisions below this energy (J) only bump the bodywork. Defaults to mass. */
    minImpactEnergyJ?: number;
    lightSmokeAt: number;
    heavySmokeAt: number;
    heavyPowerScale: number;
  };
  seat: Vec3Tuple;
  chaseCamera: { distanceMin: number; distanceMax: number; fovMin: number; fovMax: number };
  /** Optional engine sound parameters overriding the built-in default. */
  audio?: Partial<VehicleAudioProfile>;
  /** Numeric targets used by the headless test table (card A3.4/A3.6). */
  tests: Record<string, number | [number, number]>;
}

/** Vertical model offset that seats a vehicle GLB's tyres on the ground
 * when the chassis is at static equilibrium. */
export function vehicleModelDropY(def: VehicleDef): number {
  const w = def.wheels;
  return -(w.suspensionRestLength + w.radius - (w.staticSagM ?? 0));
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
  if (def.audio) {
    const a = def.audio;
    for (const key of [
      "idleHz", "pitchPerMs", "maxHz", "gainBase", "gainPerMs", "gainMax",
      "mainGain", "subGain", "harmGain", "fifthGain",
      "filterBase", "filterPerMs", "filterMax", "sampleMix",
    ] as const) {
      const v = a[key];
      if (v !== undefined && (!Number.isFinite(v) || v < 0)) {
        fail(`audio.${key} must be a finite non-negative number`);
      }
    }
    if (a.sampleMix !== undefined && a.sampleMix > 1) {
      fail("audio.sampleMix must be between 0 and 1");
    }
    if (a.samplePitchHz !== undefined && (!Number.isFinite(a.samplePitchHz) || a.samplePitchHz <= 0)) {
      fail("audio.samplePitchHz must be a finite positive number");
    }
    if (a.sample !== undefined &&
        (typeof a.sample !== "string" || !/^[a-z0-9][a-z0-9_-]*$/i.test(a.sample))) {
      fail("audio.sample must be a sample-loop key");
    }
    if (a.ev !== undefined && typeof a.ev !== "boolean") {
      fail("audio.ev must be a boolean");
    }
    for (const key of ["mainWave", "subWave"] as const) {
      const v = a[key];
      if (v !== undefined && (typeof v !== "string" || v.length === 0)) {
        fail(`audio.${key} must be a non-empty string`);
      }
    }
  }
  return def;
}
