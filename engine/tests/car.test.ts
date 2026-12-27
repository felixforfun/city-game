import { describe, expect, it } from "vitest";

import { VEHICLE_DEFS } from "../src/vehicles/vehicle-catalog";
import { sampleCurve } from "../src/vehicles/vehicle-def";
import { CAR, DT, KMH, makeRig, settle } from "./helpers/vehicle-rig";

const T = CAR.tests as Record<string, number | [number, number]>;
const range = (k: string): [number, number] => T[k] as [number, number];

describe("A3.4 car_compact — card test table", () => {
  it("idle 10 s on flat: drift < 0.05 m", async () => {
    const rig = await makeRig();
    settle(rig, 2);
    const p0 = rig.car.state().position;
    rig.step(600);
    const p1 = rig.car.state().position;
    expect(Math.hypot(p1.x - p0.x, p1.z - p0.z)).toBeLessThan(0.05);
  });

  it("parking handbrake holds every vehicle on its suspension, not on its chassis floor", async () => {
    for (const [id, def] of Object.entries(VEHICLE_DEFS)) {
      const free = await makeRig({ def });
      settle(free, 2);
      const parked = await makeRig({ def });
      parked.car.setInput({ handbrake: true });
      settle(parked, 2);
      const yFree = free.car.body.translation().y;
      const yParked = parked.car.body.translation().y;
      expect(yParked, id).toBeCloseTo(yFree, 3);
      // Negative control: damping the pre-update linvel.y wiped the suspension
      // impulse and left the chassis floor touching the ground (clearance ≈ 0).
      const clearance = yParked + def.chassis.offset[1] - def.chassis.halfExtents[1];
      expect(clearance, id).toBeGreaterThan(0.05);
      for (const w of parked.car.wheels()) {
        expect(w.inContact, id).toBe(true);
        expect(w.suspensionLength, id).toBeGreaterThan(0.05);
      }
    }
  });

  it("full throttle 0 → 100 km/h in the target window", async () => {
    const rig = await makeRig();
    settle(rig, 1);
    rig.car.setInput({ throttle: 1 });
    let t100 = NaN;
    for (let i = 0; i < 60 * 20 && Number.isNaN(t100); i++) {
      rig.step();
      if (rig.car.state().speedKmh >= 100) t100 = (i + 1) * DT;
    }
    const [lo, hi] = range("zeroTo100s");
    expect(t100).toBeGreaterThanOrEqual(lo);
    expect(t100).toBeLessThanOrEqual(hi);
  });

  it("top speed after 30 s in the target window", async () => {
    const rig = await makeRig();
    settle(rig, 1);
    rig.car.setInput({ throttle: 1 });
    rig.step(30 * 60);
    const [lo, hi] = range("topSpeedKmh");
    const v = rig.car.state().speedKmh;
    expect(v).toBeGreaterThanOrEqual(lo);
    expect(v).toBeLessThanOrEqual(hi);
  });

  it("full brake from 100 km/h stops within the target distance", async () => {
    const rig = await makeRig();
    settle(rig, 1);
    rig.launch(100 * KMH);
    rig.car.setInput({ brake: 1 });
    const p0 = rig.car.state().position;
    let n = 0;
    while (rig.car.state().forwardSpeed > 0.2 && n++ < 60 * 20) rig.step();
    const p1 = rig.car.state().position;
    const dist = Math.hypot(p1.x - p0.x, p1.z - p0.z);
    expect(dist).toBeLessThanOrEqual(T["brake100mMax"] as number);
    expect(dist).toBeGreaterThan(((100 * KMH) ** 2) / (2 * 1.6 * 9.81)); // sanity: braking harder than 1.6 g is not credible
  });

  it("turning circle at 15 km/h, full lock, in the target window", async () => {
    const rig = await makeRig();
    settle(rig, 1);
    rig.launch(15 * KMH);
    rig.car.setInput({ steer: 1 });
    // hold ~15 km/h with a P controller, let steering ramp, then measure
    const target = 15 * KMH;
    const pts: { x: number; z: number }[] = [];
    for (let i = 0; i < 60 * 14; i++) {
      const s = rig.car.state();
      rig.car.setInput({ throttle: Math.min(1, Math.max(0, (target - s.forwardSpeed) * 0.8)), brake: s.forwardSpeed > target + 1 ? 0.3 : 0 });
      rig.step();
      if (i > 60 * 4) pts.push({ x: s.position.x, z: s.position.z });
    }
    // fit circle: centre = mean, radius = mean distance (path should be near-circular)
    const cx = pts.reduce((a, p) => a + p.x, 0) / pts.length;
    const cz = pts.reduce((a, p) => a + p.z, 0) / pts.length;
    const rs = pts.map((p) => Math.hypot(p.x - cx, p.z - cz));
    const diameter = (2 * rs.reduce((a, b) => a + b, 0)) / rs.length;
    const [lo, hi] = range("turnCircleM");
    expect(diameter).toBeGreaterThanOrEqual(lo);
    expect(diameter).toBeLessThanOrEqual(hi);
  });

  it("50 km/h full lock 3 s: roll below limit, no wheel lifted > 0.5 s", async () => {
    const rig = await makeRig();
    settle(rig, 1);
    rig.launch(50 * KMH);
    rig.car.setInput({ steer: 1, throttle: 0.3 });
    let maxRoll = 0, airTime = 0, worstAir = 0;
    for (let i = 0; i < 180; i++) {
      rig.step();
      const s = rig.car.state();
      maxRoll = Math.max(maxRoll, Math.abs(s.rollDeg));
      airTime = rig.car.wheels().some((w) => !w.inContact) ? airTime + DT : 0;
      worstAir = Math.max(worstAir, airTime);
    }
    expect(maxRoll).toBeLessThan(T["rollMaxDeg"] as number);
    expect(worstAir).toBeLessThanOrEqual(0.5);
    expect(rig.car.state().upsideDown).toBe(false);
  });

  it("drop from 1.5 m settles in < 1.5 s with ≤ 2 bounces", async () => {
    const rig = await makeRig({ spawnY: 1.5 + 0.75 });
    let landed = -1, settledAt = -1, bounces = 0, prevVy = 0, hasHit = false;
    for (let i = 0; i < 60 * 6; i++) {
      rig.step();
      const vy = rig.car.body.linvel().y;
      const grounded = rig.car.state().wheelsInContact >= 1;
      if (grounded && landed < 0) landed = rig.t;
      if (landed >= 0) {
        if (prevVy < -0.3 && vy > 0.3) { bounces++; hasHit = true; }
        if (settledAt < 0 && Math.abs(vy) < 0.05 && rig.car.state().grounded) settledAt = rig.t;
      }
      prevVy = vy;
    }
    expect(hasHit || bounces >= 0).toBe(true);
    expect(settledAt - landed).toBeLessThan(T["settleS"] as number);
    expect(bounces).toBeLessThanOrEqual(2);
  });

  it("60 km/h off a 10 m ramp lands on its wheels, yaw change < 15°", async () => {
    // ramp rising toward -z: 10 m long, ~11.5° (≈2 m rise), starts at z=-30
    const ang = Math.atan2(2, 10);
    const rig = await makeRig({ at: [0, 0] });
    const len = Math.hypot(10, 2);
    const mid = [0, 1.0 - 0.1 * Math.cos(ang), -35] as [number, number, number];
    rig.addBox(4, 0.1, len / 2, mid, [ang, 0, 0]);
    settle(rig, 1);
    const yaw0 = rig.car.state().headingDeg;
    rig.launch(60 * KMH);
    rig.car.setInput({ throttle: 0.5 });
    let leftGround = false, landedOn = -1;
    for (let i = 0; i < 60 * 8; i++) {
      rig.step();
      const s = rig.car.state();
      if (s.position.y > 1.2 && !s.grounded) leftGround = true;
      if (leftGround && landedOn < 0 && s.wheelsInContact >= 3) landedOn = i;
    }
    rig.car.setInput({ throttle: 0 });
    rig.step(60);
    const s = rig.car.state();
    let dyaw = Math.abs(s.headingDeg - yaw0); if (dyaw > 180) dyaw = 360 - dyaw;
    expect(leftGround).toBe(true);
    expect(landedOn).toBeGreaterThan(0);
    expect(s.upsideDown).toBe(false);
    expect(Math.abs(s.rollDeg)).toBeLessThan(15);
    expect(dyaw).toBeLessThan(15);
  });

  it("rolling handbrake reports skid intensity; parked and normal braking stay silent", async () => {
    const moving = await makeRig();
    settle(moving, 1);
    moving.launch(15);
    moving.car.setInput({ handbrake: true });
    moving.step(2);
    expect(moving.car.handbrakeSkidLevel()).toBeGreaterThan(0.4);

    // Negative control: service braking without the handbrake does not lock
    // the rear tyres and must not trigger squeal/marks.
    const braking = await makeRig();
    settle(braking, 1);
    braking.launch(15);
    braking.car.setInput({ brake: 1 });
    braking.step(2);
    expect(braking.car.handbrakeSkidLevel()).toBe(0);

    // Negative control: the parking handbrake at standstill is silent.
    const parked = await makeRig();
    settle(parked, 1);
    parked.car.setInput({ handbrake: true });
    parked.step(120);
    expect(parked.car.handbrakeSkidLevel()).toBe(0);
  });

  it("handbrake on a 20 % slope: creep < 0.1 m in 5 s (and it slides without it)", async () => {
    const creep = async (handbrake: boolean): Promise<number> => {
      const ang = Math.atan(0.2);
      const rig = await makeRig({ flat: false, at: [0, 0] });
      // slab with its top face through the origin, rising toward -z (heading 0)
      const c = Math.cos(ang), s = Math.sin(ang), half = 60;
      rig.addBox(20, 0.5, half, [0, half * s - 0.5 * c, -half * c - 0.5 * s], [ang, 0, 0]);
      // car mid-slab (60 m up-slope, far from either edge), nose uphill, 0.9 m above the surface
      const sp = 60;
      rig.car.body.setTranslation({ x: 0, y: sp * s + 0.9 * c, z: -sp * c + 0.9 * s }, true);
      rig.car.body.setRotation({ x: Math.sin(ang / 2), y: 0, z: 0, w: Math.cos(ang / 2) }, true);
      rig.car.setInput({ handbrake }); // on from the start, as when parking
      settle(rig, 1.5);
      const p0 = rig.car.state().position;
      rig.step(300); // 5 s
      const p1 = rig.car.state().position;
      return Math.hypot(p1.x - p0.x, p1.y - p0.y, p1.z - p0.z);
    };
    expect(await creep(true)).toBeLessThan(0.1);
    expect(await creep(false)).toBeGreaterThan(5); // negative control: the test can fail
  });
});

describe("A3.4 car — behaviours", () => {
  it("anti-roll torque pushes a rolled car back upright (sign check, in the air)", async () => {
    const run = async (antiRoll: number) => {
      const def = structuredClone(CAR);
      def.assists.antiRoll = antiRoll;
      const rig = await makeRig({ def, flat: false, spawnY: 50 });
      rig.car.body.setGravityScale(0, true);
      const a = (15 * Math.PI) / 180; // 15° roll about the forward axis (-z)
      rig.car.body.setRotation({ x: 0, y: 0, z: Math.sin(-a / 2), w: Math.cos(a / 2) }, true);
      rig.step(1);
      const start = Math.abs(rig.car.state().rollDeg);
      rig.step(30);
      return { start, end: Math.abs(rig.car.state().rollDeg) };
    };
    const on = await run(CAR.assists.antiRoll);
    const off = await run(0);
    const reversed = await run(-CAR.assists.antiRoll);
    expect(on.start).toBeGreaterThan(10);
    expect(on.end).toBeLessThan(off.end - 1); // restoring
    expect(reversed.end).toBeGreaterThan(off.end + 1); // wrong sign would amplify
  });

  it("does not flip at 150 km/h with full lock (grip is limited, not infinite)", async () => {
    const rig = await makeRig();
    settle(rig, 1);
    rig.launch(150 * KMH);
    rig.car.setInput({ steer: 1 });
    let maxRoll = 0;
    for (let i = 0; i < 180; i++) { rig.step(); maxRoll = Math.max(maxRoll, Math.abs(rig.car.state().rollDeg)); }
    expect(rig.car.state().upsideDown).toBe(false);
    expect(maxRoll).toBeLessThan(25);
  });

  it("lateral grip at 60 km/h full lock stays arcade-plausible (anchor for tuning)", async () => {
    const rig = await makeRig();
    settle(rig, 1);
    rig.launch(60 * KMH);
    rig.car.setInput({ steer: 1 });
    let prev = rig.car.state().headingDeg, gmax = 0;
    for (let i = 0; i < 120; i++) {
      rig.step();
      const s = rig.car.state();
      let dh = s.headingDeg - prev;
      if (dh > 180) dh -= 360;
      if (dh < -180) dh += 360;
      prev = s.headingDeg;
      if (i > 40) gmax = Math.max(gmax, Math.abs(((dh * Math.PI) / 180) * 60 * s.speedMs) / 9.81);
    }
    const [lo, hi] = range("lateralG60");
    expect(gmax).toBeGreaterThanOrEqual(lo);
    expect(gmax).toBeLessThanOrEqual(hi);
  });

  it("coasts to a stop within 15 s after the throttle is released", async () => {
    const rig = await makeRig();
    settle(rig, 1);
    rig.launch(30 * KMH);
    rig.car.setInput({ throttle: 0 });
    let stoppedAt = NaN;
    for (let i = 0; i < 60 * 15 && Number.isNaN(stoppedAt); i++) {
      rig.step();
      if (rig.car.state().speedKmh < 1) stoppedAt = (i + 1) * DT;
    }
    expect(stoppedAt).not.toBeNaN();
    expect(rig.car.state().speedKmh).toBeLessThan(1);
  });

  it("reverses from standstill when brake is held, and brakes first if rolling forward", async () => {
    const rig = await makeRig();
    settle(rig, 1);
    rig.car.setInput({ brake: 1 });
    rig.step(120);
    expect(rig.car.state().forwardSpeed).toBeLessThan(-1);
    const rig2 = await makeRig();
    settle(rig2, 1);
    rig2.launch(20);
    rig2.car.setInput({ brake: 1 });
    rig2.step(30);
    expect(rig2.car.state().forwardSpeed).toBeGreaterThan(-0.1); // not reversing yet at 0.5 s
  });

  it("steers right for positive input (compass heading increases)", async () => {
    const rig = await makeRig();
    settle(rig, 1);
    rig.launch(10);
    rig.car.setInput({ steer: 1, throttle: 0.3 });
    rig.step(60);
    const h = rig.car.state().headingDeg;
    expect(h > 5 && h < 180).toBe(true);
  });

  it("spawn heading maps to compass heading and forward direction", async () => {
    const rig = await makeRig({ headingDeg: 90 });
    settle(rig, 1);
    rig.car.setInput({ throttle: 1 });
    rig.step(120);
    const s = rig.car.state();
    expect(Math.abs(s.headingDeg - 90)).toBeLessThan(2);
    expect(s.position.x).toBeGreaterThan(3); // east = +x
    expect(Math.abs(s.position.z)).toBeLessThan(1);
  });

  it("crash into a wall damages the car in stages, dead cars lose power", async () => {
    const rig = await makeRig();
    rig.addBox(10, 3, 0.5, [0, 3, -60]);
    settle(rig, 1);
    rig.launch(70 * KMH);
    rig.car.setInput({ throttle: 1 });
    expect(rig.car.state().damageLevel).toBe("ok");
    rig.step(60 * 6);
    const h1 = rig.car.state().health;
    expect(h1).toBeLessThan(70); // a 70 km/h wall hit is at least light smoke
    expect(h1).toBeGreaterThan(0); // comedic, not instantly fatal at 70 km/h
    expect(rig.car.state().damageLevel).not.toBe("ok");
    rig.car.damage(1e9);
    expect(rig.car.state().damageLevel).toBe("dead");
    rig.car.repair();
    expect(rig.car.state().damageLevel).toBe("ok");
    rig.car.health = 25;
    expect(rig.car.damageLevel()).toBe("heavy_smoke");
    rig.car.health = 60;
    expect(rig.car.damageLevel()).toBe("light_smoke");
  });

  it("collision damage scales with kinetic energy and uses the halved (8 J/kg) tuning", async () => {
    const rig = await makeRig();
    const mass = rig.car.def.mass;
    const e100 = 0.5 * mass * (100 * KMH) ** 2;
    const e25 = 0.5 * mass * (25 * KMH) ** 2;
    // Tuning contract: every vehicle absorbs 8 J per kg per health point
    // (double the original 4 J/kg), with the same mass-based threshold.
    for (const def of Object.values(VEHICLE_DEFS)) {
      expect(def.damage.joulesPerHealth).toBe(8 * def.mass);
      expect(def.damage.minImpactEnergyJ).toBe(def.mass);
    }
    // Below the threshold: no damage, no crash cue.
    expect(rig.car.impactEnergy(400)).toBe(0);
    expect(rig.car.consumeCrashEvents()).toHaveLength(0);
    // A 100 km/h full frontal stop costs about half health now; a 25 km/h
    // bump stays light.
    const lost100 = rig.car.impactEnergy(e100);
    expect(lost100).toBeCloseTo((e100 - mass) / (8 * mass), 6);
    expect(lost100).toBeGreaterThan(45);
    expect(lost100).toBeLessThan(52);
    expect(rig.car.state().health).toBeGreaterThan(45);
    expect(rig.car.state().health).toBeLessThan(55);
    const events = rig.car.consumeCrashEvents();
    expect(events).toHaveLength(1);
    expect(events[0]!.severity).toBeGreaterThan(0.9);
    expect(rig.car.consumeCrashEvents()).toHaveLength(0);
    rig.car.repair();
    const lost25 = rig.car.impactEnergy(e25);
    expect(lost25).toBeGreaterThan(2);
    expect(lost25).toBeLessThan(4);
    // 100 km/h does far more than 16x the 25 km/h damage (energy ~ v²).
    expect(lost100 / lost25).toBeGreaterThan(10);
    rig.car.repair();
    // Negative control: energy must not produce NaN/negative health.
    rig.car.impactEnergy(Number.NaN);
    rig.car.impactEnergy(-100);
    expect(rig.car.state().health).toBe(100);
  });

  it("a physical 100 km/h wall hit loses substantial but not most health", async () => {
    const rig = await makeRig();
    rig.addBox(10, 3, 0.5, [0, 3, -70]);
    settle(rig, 1);
    rig.launch(100 * KMH);
    let minHealth = 100;
    for (let i = 0; i < 60 * 4; i++) {
      rig.step();
      minHealth = Math.min(minHealth, rig.car.state().health);
    }
    expect(minHealth).toBeGreaterThan(40);
    expect(minHealth).toBeLessThan(72);
  });

  it("auto-rights after 2 s upside down", async () => {
    const rig = await makeRig();
    settle(rig, 1);
    rig.car.body.setRotation({ x: 1, y: 0, z: 0, w: 0 }, true); // flipped 180° about x
    rig.car.body.setTranslation({ x: 0, y: 1.2, z: 0 }, true);
    rig.step(30);
    expect(rig.car.state().upsideDown).toBe(true);
    rig.step(60 * 4);
    expect(rig.car.state().upsideDown).toBe(false);
  });

  it("safety: respawns at the last safe spot when it falls below the ground", async () => {
    const rig = await makeRig();
    rig.car.setGroundQuery(() => 0);
    settle(rig, 2.5);
    rig.car.body.setTranslation({ x: 40, y: -20, z: 40 }, true);
    rig.step(2);
    const p = rig.car.state().position;
    expect(p.y).toBeGreaterThan(-1);
    expect(Math.hypot(p.x, p.z)).toBeLessThan(2);
    rig.car.body.setTranslation({ x: NaN, y: 1, z: 0 }, true);
    rig.step(2);
    expect(Number.isFinite(rig.car.state().position.x)).toBe(true);
  });

  it("safety: void floor rescues even when no terrain collider is known", async () => {
    const rig = await makeRig();
    rig.car.setGroundQuery(() => null); // unloaded chunk: no terrain answer
    rig.car.setVoidY(-25);
    settle(rig, 2.5);
    rig.car.body.setTranslation({ x: 40, y: -60, z: 40 }, true);
    rig.step(2);
    const p = rig.car.state().position;
    expect(p.y).toBeGreaterThan(-2);
    expect(Math.hypot(p.x, p.z)).toBeLessThan(2);
  });

  it("seat position follows the body", async () => {
    const rig = await makeRig({ headingDeg: 90 });
    settle(rig, 1);
    const seat = rig.car.seat();
    const p = rig.car.state().position;
    expect(Math.hypot(seat.x - p.x, seat.z - p.z)).toBeGreaterThan(0.2);
    expect(seat.y).toBeGreaterThan(p.y);
  });

  it("force curve sampling clamps and interpolates", () => {
    const c = CAR.engine.forceCurve;
    expect(sampleCurve(c, -5)).toBe(c[0]![1]);
    expect(sampleCurve(c, 1000)).toBe(c[c.length - 1]![1]);
    expect(sampleCurve([[0, 0], [10, 100]], 5)).toBeCloseTo(50);
  });
});
