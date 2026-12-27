/** A3.4: arcade car on Rapier's DynamicRayCastVehicleController.
 *
 * Conventions verified against rapier3d-compat 0.21.0 (R8): wheel axle
 * +x makes a positive engine force drive toward local -z (three.js
 * "forward"); a positive wheel steering angle turns LEFT, so player
 * input (+1 = right) is negated before it reaches the wheels. */

import RAPIER from "@dimforge/rapier3d-compat";

import { headingToYaw } from "../core/helpers";
import { sampleCurve, validateVehicleDef, type VehicleDef } from "./vehicle-def";
import type {
  DamageLevel, Placement, VehicleController, VehicleInput, VehicleState,
} from "./vehicle-controller";

type V3 = [number, number, number];

function rotate(q: { x: number; y: number; z: number; w: number }, v: V3): V3 {
  // v' = v + 2w(q×v) + 2 q×(q×v)
  const [vx, vy, vz] = v;
  const tx = 2 * (q.y * vz - q.z * vy);
  const ty = 2 * (q.z * vx - q.x * vz);
  const tz = 2 * (q.x * vy - q.y * vx);
  return [
    vx + q.w * tx + (q.y * tz - q.z * ty),
    vy + q.w * ty + (q.z * tx - q.x * tz),
    vz + q.w * tz + (q.x * ty - q.y * tx),
  ];
}
const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
/** Sign of the anti-roll torque about the forward axis; verified by the
 * roll test in tests/car.test.ts (flip it and that test fails). */
const ROLL_SIGN = 1;
/** Below this forward speed (m/s) the handbrake acts as a parking brake on all wheels. */
const PARK_SPEED = 1.0;
/** Measured on rapier3d-compat 0.21.0 across 1100–9000 kg: peak deceleration in g
 * ≈ 6.6 × (total wheel brake) / mass, linear up to ~1.4 g, then it saturates. */
const BRAKE_UNITS_PER_G = 6.6;
/** Per-step horizontal velocity factor of the parking lock. */
const PARK_DAMP = 0.2;
const clamp = (x: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, x));

export interface CrashEvent {
  /** Kinetic energy absorbed by the collision (J). */
  energyJ: number;
  /** Change in speed magnitude across the impact (m/s). */
  dvMs: number;
  /** 0..1 cue strength for audio/effects. */
  severity: number;
  /** Health points lost (0 when already dead or below threshold). */
  healthLost: number;
}

export interface WheelInfo {
  inContact: boolean;
  suspensionLength: number;
  rotation: number;
  steering: number;
  /** Chassis-local hard point, for placing wheel meshes. */
  hardPoint: V3;
}

/** Ground height query for the safety respawn (null = unknown/no ground). */
export type GroundQuery = (x: number, z: number) => number | null;

export class Car implements VehicleController {
  readonly def: VehicleDef;
  health = 100;
  body!: RAPIER.RigidBody;
  chassis!: RAPIER.Collider;

  private ctl!: RAPIER.DynamicRayCastVehicleController;
  private input: VehicleInput = { throttle: 0, brake: 0, steer: 0, handbrake: false };
  private steerAngle = 0;
  private flippedFor = 0;
  private safeTimer = 0;
  private lastSafe: { p: Placement; headingDeg: number } | null = null;
  private groundQuery: GroundQuery | null = null;
  private voidY = -25;
  private disposed = false;
  private preStepVel: V3 = [0, 0, 0];
  private pendingCrashes: CrashEvent[] = [];
  /** 0..1 locked-rear handbrake skid intensity (audio + tyre marks). */
  private handbrakeSkid = 0;

  constructor(
    private readonly world: RAPIER.World,
    private readonly groups: number,
    def: VehicleDef,
    /** Query groups for the wheel rays (normally world geometry only). */
    private readonly rayGroups: number = 0xffffffff,
  ) {
    this.def = validateVehicleDef(def);
  }

  setGroundQuery(q: GroundQuery | null): void { this.groundQuery = q; }

  /** Absolute floor (frame y) below the lowest terrain: falling past it
   * means the car left the streamed colliders — rescue even when the
   * ground query returns null (hole / unloaded chunk). */
  setVoidY(y: number): void { this.voidY = y; }

  spawn(at: Placement, headingDeg: number): void {
    const d = this.def;
    const yaw = headingToYaw(headingDeg);
    const rot = { x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) };
    this.body = this.world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(at.x, at.y, at.z)
        .setRotation(rot)
        .setLinearDamping(0.02)
        .setAngularDamping(0.4)
        .setCanSleep(false)
        .setCcdEnabled(true),
    );
    this.body.setGravityScale(d.assists.gravityScale ?? 1, true);

    const [hx, hy, hz] = d.chassis.halfExtents;
    const [ox, oy, oz] = d.chassis.offset;
    const m = d.mass;
    const w = hx * 2, h = hy * 2, l = hz * 2;
    const inertia = {
      x: (m / 12) * (h * h + l * l),
      y: (m / 12) * (w * w + l * l),
      z: (m / 12) * (w * w + h * h),
    };
    const [cx, cy, cz] = d.chassis.centerOfMass;
    this.chassis = this.world.createCollider(
      RAPIER.ColliderDesc.cuboid(hx, hy, hz)
        .setTranslation(ox, oy, oz)
        .setMassProperties(m, { x: cx, y: cy, z: cz }, inertia, { x: 0, y: 0, z: 0, w: 1 })
        .setFriction(0.3)
        .setRestitution(0.05)
        .setCollisionGroups(this.groups)
        .setActiveEvents(RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS)
        .setContactForceEventThreshold(d.damage.thresholdN),
      this.body,
    );

    this.ctl = this.world.createVehicleController(this.body);
    this.ctl.indexUpAxis = 1;
    this.ctl.setIndexForwardAxis = 2;
    const wh = d.wheels;
    wh.positions.forEach((p, i) => {
      this.ctl.addWheel(
        { x: p[0], y: p[1], z: p[2] }, { x: 0, y: -1, z: 0 }, { x: 1, y: 0, z: 0 },
        wh.suspensionRestLength, wh.radius,
      );
      this.ctl.setWheelMaxSuspensionTravel(i, wh.maxSuspensionTravel);
      this.ctl.setWheelSuspensionStiffness(i, wh.suspensionStiffness);
      this.ctl.setWheelSuspensionCompression(i, wh.compressionDamping);
      this.ctl.setWheelSuspensionRelaxation(i, wh.relaxationDamping);
      this.ctl.setWheelMaxSuspensionForce(i, wh.maxSuspensionForce);
      this.ctl.setWheelSideFrictionStiffness(i, wh.sideFrictionStiffness);
      this.setSlip(i, 1);
    });
    this.steerAngle = 0;
    this.health = 100;
    this.handbrakeSkid = 0;
    this.lastSafe = { p: { ...at }, headingDeg };
  }

  setInput(input: Partial<VehicleInput>): void {
    this.input = { ...this.input, ...input };
  }

  private setSlip(i: number, scale: number): void {
    const front = this.def.wheels.front.includes(i);
    const base = front ? this.def.wheels.frictionSlipFront : this.def.wheels.frictionSlipRear;
    this.ctl.setWheelFrictionSlip(i, base * scale);
  }

  /** Rapier wheel-brake units for a wanted peak deceleration (see BRAKE_UNITS_PER_G). */
  private brakeUnits(decelG: number): number {
    return (decelG * this.def.mass) / BRAKE_UNITS_PER_G;
  }

  private frame(): { f: V3; r: V3; u: V3 } {
    const q = this.body.rotation();
    return { f: rotate(q, [0, 0, -1]), r: rotate(q, [1, 0, 0]), u: rotate(q, [0, 1, 0]) };
  }

  private powerScale(): number {
    const lvl = this.damageLevel();
    if (lvl === "dead") return 0;
    if (lvl === "heavy_smoke") return this.def.damage.heavyPowerScale;
    return 1;
  }

  damageLevel(): DamageLevel {
    const d = this.def.damage;
    if (this.health <= 0) return "dead";
    if (this.health <= d.heavySmokeAt) return "heavy_smoke";
    if (this.health <= d.lightSmokeAt) return "light_smoke";
    return "ok";
  }

  update(dt: number): void {
    if (this.disposed) return;
    const d = this.def;
    const t = this.body.translation();
    if (!Number.isFinite(t.x + t.y + t.z)) { this.respawnSafe(); return; }

    const { f, r, u } = this.frame();
    const v = this.body.linvel();
    const vel: V3 = [v.x, v.y, v.z];
    const fwd = dot(vel, f);
    const speed = Math.hypot(v.x, v.y, v.z);
    const inp = this.input;
    const n = d.wheels.positions.length;

    // --- drive / brake / reverse (arcade mapping) ---------------------
    let engine = 0;
    let brake = clamp(inp.brake, 0, 1);
    const thr = clamp(inp.throttle, -1, 1);
    const wantsReverse = thr < 0 || (brake > 0 && thr <= 0 && fwd < 0.5);
    if (wantsReverse) {
      const amount = Math.max(-thr, brake);
      if (fwd > 1.0) brake = Math.max(brake, amount); // still rolling forward: brake first
      else {
        if (fwd > -d.engine.reverseMaxSpeed) engine = -d.engine.reverseForce * amount;
        brake = 0;
      }
    } else if (thr > 0 && speed < d.engine.topSpeedCap) {
      engine = sampleCurve(d.engine.forceCurve, Math.max(0, fwd)) * thr;
    }
    engine *= this.powerScale();
    const nDriven = Math.max(1, d.wheels.driven.length);
    for (let i = 0; i < n; i++) {
      const driven = d.wheels.driven.includes(i);
      this.ctl.setWheelEngineForce(i, driven ? engine / nDriven : 0);
      const isRear = !d.wheels.front.includes(i);
      let b = brake * this.brakeUnits(d.engine.brakeDecelG) / n;
      if (inp.handbrake) {
        // Parking brake: at (near) standstill all wheels hold; while rolling only the rear locks (drift).
        if (Math.abs(fwd) < PARK_SPEED) b += this.brakeUnits(d.engine.handbrakeDecelG) / n;
        else if (isRear) b += this.brakeUnits(d.engine.handbrakeDecelG) / Math.max(1, n - d.wheels.front.length);
      }
      this.ctl.setWheelBrake(i, b);
      this.setSlip(i, inp.handbrake && isRear && Math.abs(fwd) >= PARK_SPEED ? d.engine.handbrakeRearGrip : 1);
    }

    // --- steering (speed sensitive, rate limited) -----------------------
    const sens = 1 - d.steering.speedSensitivity * Math.min(1, Math.abs(fwd) / d.steering.fullSensitivitySpeed);
    const target = clamp(inp.steer, -1, 1) * d.steering.maxAngleRad * sens;
    const maxStep = d.steering.rateRadPerS * dt;
    this.steerAngle += clamp(target - this.steerAngle, -maxStep, maxStep);
    for (const i of d.wheels.front) this.ctl.setWheelSteering(i, -this.steerAngle);

    // --- aero, downforce and assists ---------------------------------
    this.body.resetForces(true);
    this.body.resetTorques(true);
    if (speed > 0.01) {
      const drag = d.aero.dragK * speed + d.aero.rollingResistance / speed;
      this.body.addForce({ x: -v.x * drag, y: 0, z: -v.z * drag }, true);
    }
    // Engine braking when coasting (throttle and brake released). Drag alone
    // is tiny at urban speeds, so the car would glide for a minute after
    // letting go. Capped below the 20 % slope gravity component (0.2 g) so
    // a car still rolls downhill with the handbrake off.
    if (Math.abs(thr) < 0.02 && brake < 0.02 && !inp.handbrake &&
        speed > 0.2 && this.groundedCount() >= 2) {
      const decel = (d.engine.coastDecelG ?? 0.12) * 9.81 * d.mass;
      const hs = Math.hypot(v.x, v.z);
      if (hs > 1e-3) {
        this.body.addForce(
          { x: (-v.x / hs) * decel, y: 0, z: (-v.z / hs) * decel }, true,
        );
      }
    }
    if (this.groundedCount() > 0) {
      this.body.addForce({ x: 0, y: -d.aero.downforceK * speed * speed, z: 0 }, true);
    }
    const av = this.body.angvel();
    const yawScale = clamp(speed / 15, 0, 1);
    const rollSin = dot(r, [0, 1, 0]);
    const roll = ROLL_SIGN * d.assists.antiRoll * rollSin; // torque about the forward axis
    this.body.addTorque({
      x: f[0] * roll,
      y: f[1] * roll - d.assists.yawDamping * av.y * yawScale,
      z: f[2] * roll,
    }, true);

    this.ctl.updateVehicle(dt, undefined, this.rayGroups, (c) => c.handle !== this.chassis.handle);

    // Locked rear wheels under a rolling handbrake produce the squeal and
    // rubber marks. Standstill handbrake use is a silent parking brake.
    this.handbrakeSkid = 0;
    if (inp.handbrake) {
      const rearGrounded = d.wheels.positions.some(
        (_, i) => !d.wheels.front.includes(i) && this.ctl.wheelIsInContact(i),
      );
      const lv = this.body.linvel();
      const groundSpeed = Math.hypot(lv.x, lv.z);
      if (rearGrounded && groundSpeed >= PARK_SPEED) {
        this.handbrakeSkid = clamp(0.2 + (groundSpeed - PARK_SPEED) / 10, 0, 1);
      }
    }

    // Parking lock: Rapier's wheel brake saturates and leaves a slow creep on
    // slopes (measured 0.04 m/s on 20 %), so at standstill the handbrake also
    // damps the chassis, like static friction. Only x/z are damped: updateVehicle
    // has already applied the suspension's vertical impulse to linvel, and
    // overwriting y with the pre-update velocity makes the car sink onto its
    // chassis until its springs bottom out.
    if (inp.handbrake && Math.abs(fwd) < PARK_SPEED && speed < PARK_SPEED && this.groundedCount() >= 3 && thr <= 0) {
      const cur = this.body.linvel();
      this.body.setLinvel({ x: cur.x * PARK_DAMP, y: cur.y, z: cur.z * PARK_DAMP }, true);
    }

    // --- flip recovery and safety --------------------------------------
    if (u[1] < 0.2 && this.groundedCount() <= 1) this.flippedFor += dt; else this.flippedFor = 0;
    if (d.assists.autoRightSeconds > 0 && this.flippedFor >= d.assists.autoRightSeconds) this.right();
    this.updateSafety(dt);
    const lv = this.body.linvel();
    this.preStepVel = [lv.x, lv.y, lv.z];
  }

  /** 0..1 intensity of the rolling handbrake skid (0 when parked/off). */
  handbrakeSkidLevel(): number { return this.handbrakeSkid; }

  /** Upright the car in place (auto-right after a flip, or the R key). */
  right(): void {
    const { f } = this.frame();
    const yaw = Math.atan2(-f[0], -f[2]);
    const t = this.body.translation();
    this.body.setRotation({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) }, true);
    this.body.setTranslation({ x: t.x, y: t.y + 1.0, z: t.z }, true);
    this.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    this.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    this.flippedFor = 0;
    this.handbrakeSkid = 0;
  }

  private respawnSafe(): void {
    const s = this.lastSafe;
    if (!s) return;
    const yaw = headingToYaw(s.headingDeg);
    this.body.setTranslation({ x: s.p.x, y: s.p.y + 0.5, z: s.p.z }, true);
    this.body.setRotation({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) }, true);
    this.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    this.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    this.steerAngle = 0;
    this.handbrakeSkid = 0;
  }

  /** Card step 6: record a safe spot every 2 s while grounded; teleport back
   * when NaN or more than 5 m below the terrain. */
  private updateSafety(dt: number): void {
    const t = this.body.translation();
    if (!Number.isFinite(t.x + t.y + t.z)) { this.respawnSafe(); return; }
    if (t.y < this.voidY) { this.respawnSafe(); return; }
    if (this.groundQuery) {
      const gy = this.groundQuery(t.x, t.z);
      if (gy !== null && t.y < gy - 5) { this.respawnSafe(); return; }
    }
    this.safeTimer += dt;
    if (this.safeTimer >= 2 && this.groundedCount() >= 3 && this.frame().u[1] > 0.7) {
      this.safeTimer = 0;
      this.lastSafe = { p: { x: t.x, y: t.y, z: t.z }, headingDeg: this.state().headingDeg };
    }
  }

  /** Drain contact-force events from the step queue and convert each impact
   * into collision damage from the velocity change over the physics step.
   * Contact force × dt badly under-counted short, hard impacts (a 100 km/h
   * frontal hit only cost ~3 health); kinetic energy scales with v², matching
   * how crashes actually feel. */
  applyContactForces(queue: RAPIER.EventQueue, _dt: number): void {
    const handle = this.chassis.handle;
    queue.drainContactForceEvents((ev) => {
      if (ev.collider1() !== handle && ev.collider2() !== handle) return;
      const v = this.body.linvel();
      const dvx = v.x - this.preStepVel[0];
      const dvy = v.y - this.preStepVel[1];
      const dvz = v.z - this.preStepVel[2];
      const dvMs = Math.hypot(dvx, dvy, dvz);
      this.impactEnergy(0.5 * this.def.mass * dvMs * dvMs);
    });
  }

  /** Apply collision damage for a given absorbed impact energy in joules.
   * Returns health lost and queues a crash cue for audio/visual feedback. */
  impactEnergy(energyJ: number): number {
    if (!Number.isFinite(energyJ) || energyJ <= 0) return 0;
    const d = this.def.damage;
    const perHealth = d.joulesPerHealth ?? 8 * this.def.mass;
    const minEnergy = d.minImpactEnergyJ ?? this.def.mass;
    if (energyJ <= minEnergy) return 0;
    const nominal = (energyJ - minEnergy) / perHealth;
    const before = this.health;
    this.health = Math.max(0, this.health - nominal);
    const healthLost = before - this.health;
    if (healthLost > 0.05 || nominal > 0.05) {
      const dvMs = Math.sqrt((2 * energyJ) / this.def.mass);
      const severity = clamp(nominal / 40, 0.12, 1);
      this.pendingCrashes.push({ energyJ, dvMs, severity, healthLost });
    }
    return healthLost;
  }

  /** Drain queued crash cues (one per damaging impact). */
  consumeCrashEvents(): CrashEvent[] {
    const out = this.pendingCrashes;
    this.pendingCrashes = [];
    return out;
  }

  /** Impulse-style damage in N·s above the threshold (legacy callers/tests). */
  damage(impulseNs: number): void {
    if (impulseNs <= 0) return;
    this.health = Math.max(0, this.health - impulseNs / this.def.damage.impulsePerHealth);
  }

  repair(): void {
    this.health = 100;
    this.pendingCrashes.length = 0;
  }

  private groundedCount(): number {
    let c = 0;
    for (let i = 0; i < this.def.wheels.positions.length; i++) if (this.ctl.wheelIsInContact(i)) c++;
    return c;
  }

  wheels(): WheelInfo[] {
    return this.def.wheels.positions.map((_, i) => ({
      inContact: this.ctl.wheelIsInContact(i),
      suspensionLength: this.ctl.wheelSuspensionLength(i) ?? this.def.wheels.suspensionRestLength,
      rotation: this.ctl.wheelRotation(i) ?? 0,
      steering: this.ctl.wheelSteering(i) ?? 0,
      hardPoint: this.def.wheels.positions[i]!,
    }));
  }

  state(): VehicleState {
    const { f, r, u } = this.frame();
    const v = this.body.linvel();
    const fwd = dot([v.x, v.y, v.z], f);
    const speed = Math.hypot(v.x, v.y, v.z);
    const t = this.body.translation();
    const deg = 180 / Math.PI;
    const wic = this.groundedCount();
    return {
      forwardSpeed: fwd,
      speedMs: speed,
      speedKmh: speed * 3.6,
      health: this.health,
      damageLevel: this.damageLevel(),
      grounded: wic >= 2,
      wheelsInContact: wic,
      rollDeg: Math.asin(clamp(r[1], -1, 1)) * deg,
      pitchDeg: Math.asin(clamp(f[1], -1, 1)) * deg,
      upsideDown: u[1] < 0,
      headingDeg: ((Math.atan2(f[0], -f[2]) * deg) % 360 + 360) % 360,
      position: { x: t.x, y: t.y, z: t.z },
    };
  }


  /** Distance from a world point to the chassis box (0 when inside). */
  distanceTo(pt: Placement): number {
    const q = this.body.rotation();
    const o = this.body.translation();
    // world → chassis-local: rotate by the inverse (conjugate) quaternion
    const inv = { x: -q.x, y: -q.y, z: -q.z, w: q.w };
    const l = rotate(inv, [pt.x - o.x, pt.y - o.y, pt.z - o.z]);
    const [hx, hy, hz] = this.def.chassis.halfExtents;
    const [ox, oy, oz] = this.def.chassis.offset;
    const dx = Math.max(Math.abs(l[0] - ox) - hx, 0);
    const dy = Math.max(Math.abs(l[1] - oy) - hy, 0);
    const dz = Math.max(Math.abs(l[2] - oz) - hz, 0);
    return Math.hypot(dx, dy, dz);
  }

  /** Unit vectors of the chassis in world space. */
  axes(): { forward: V3; right: V3; up: V3 } {
    const { f, r, u } = this.frame();
    return { forward: f, right: r, up: u };
  }

  seat(): Placement {
    const q = this.body.rotation();
    const t = this.body.translation();
    const s = rotate(q, this.def.seat);
    return { x: t.x + s[0], y: t.y + s[1], z: t.z + s[2] };
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.world.removeVehicleController(this.ctl);
    this.world.removeRigidBody(this.body);
  }
}
