/** A3.6: every vehicle definition in assets/vehicles/ passes the same headless
 * test table, against the targets in its OWN `tests` block (design intent,
 * not whatever the simulation happened to produce). New definitions are
 * picked up automatically. */

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import type { VehicleDef } from "../src/vehicles/vehicle-def";
import { DT, KMH, makeRig, settle } from "./helpers/vehicle-rig";

const DIR = join(__dirname, "..", "assets", "vehicles");
const defs: VehicleDef[] = readdirSync(DIR)
  .filter((f) => f.endsWith(".json"))
  .sort()
  .map((f) => JSON.parse(readFileSync(join(DIR, f), "utf8")) as VehicleDef);

type Tests = Record<string, number | [number, number]>;
const win = (v: number | [number, number] | undefined, fallback: [number, number]): [number, number] =>
  Array.isArray(v) ? v : fallback;

describe.each(defs.map((d) => [d.id, d] as const))("A3.6 %s — headless table", (_id, def) => {
  const T = def.tests as Tests;
  const accelKmh = (T["accelKmh"] as number | undefined) ?? 100;
  const accelWin = win(T["accelS"] ?? T["zeroTo100s"], [6, 9]);
  const topWin = win(T["topSpeedKmh"], [140, 170]);
  const brakeFrom = (T["brakeFromKmh"] as number | undefined) ?? 100;
  const brakeMax = ((T["brakeMaxM"] ?? T["brake100mMax"]) as number | undefined) ?? 40;
  const turnAt = (T["turnAtKmh"] as number | undefined) ?? 15;
  const turnWin = win(T["turnCircleM"], [9, 13]);
  const rollMax = (T["rollMaxDeg"] as number | undefined) ?? 20;
  const settleMax = (T["settleS"] as number | undefined) ?? 1.5;
  const spawnY = 1.3;

  it("idle 10 s on flat: drift < 0.05 m", async () => {
    const rig = await makeRig({ def, spawnY });
    settle(rig, 2);
    const p0 = rig.car.state().position;
    rig.step(600);
    const p1 = rig.car.state().position;
    expect(Math.hypot(p1.x - p0.x, p1.z - p0.z)).toBeLessThan(0.05);
  }, 30000); // 600 sync physics steps blow the 5 s default under worker load

  it("acceleration time is inside the window", async () => {
    const rig = await makeRig({ def, spawnY });
    settle(rig, 1.5);
    rig.car.setInput({ throttle: 1 });
    let t = NaN;
    for (let i = 0; i < 60 * 40 && Number.isNaN(t); i++) {
      rig.step();
      if (rig.car.state().speedKmh >= accelKmh) t = (i + 1) * DT;
    }
    expect(t).toBeGreaterThanOrEqual(accelWin[0]);
    expect(t).toBeLessThanOrEqual(accelWin[1]);
  });

  it("top speed after 40 s is inside the window", async () => {
    const rig = await makeRig({ def, spawnY });
    settle(rig, 1.5);
    rig.car.setInput({ throttle: 1 });
    rig.step(40 * 60);
    const v = rig.car.state().speedKmh;
    expect(v).toBeGreaterThanOrEqual(topWin[0]);
    expect(v).toBeLessThanOrEqual(topWin[1]);
  }, 30000);

  it("full brake stops within the distance (and not implausibly fast)", async () => {
    const rig = await makeRig({ def, spawnY });
    settle(rig, 1.5);
    rig.launch(brakeFrom * KMH);
    rig.car.setInput({ brake: 1 });
    const p0 = rig.car.state().position;
    let n = 0;
    while (rig.car.state().forwardSpeed > 0.2 && n++ < 60 * 30) rig.step();
    const p1 = rig.car.state().position;
    const dist = Math.hypot(p1.x - p0.x, p1.z - p0.z);
    expect(dist).toBeLessThanOrEqual(brakeMax);
    expect(dist).toBeGreaterThan(((brakeFrom * KMH) ** 2) / (2 * 1.6 * 9.81)); // harder than 1.6 g is not credible
  }, 30000);

  it("turning circle at low speed is inside the window", async () => {
    const rig = await makeRig({ def, spawnY });
    settle(rig, 1.5);
    const target = turnAt * KMH;
    rig.launch(target);
    rig.car.setInput({ steer: 1 });
    const pts: { x: number; z: number }[] = [];
    for (let i = 0; i < 60 * 25; i++) {
      const s = rig.car.state();
      rig.car.setInput({
        throttle: Math.min(1, Math.max(0, (target - s.forwardSpeed) * 0.8)),
        brake: s.forwardSpeed > target + 1 ? 0.3 : 0,
      });
      rig.step();
      if (i > 60 * 8) pts.push({ x: s.position.x, z: s.position.z });
    }
    const cx = pts.reduce((a, p) => a + p.x, 0) / pts.length;
    const cz = pts.reduce((a, p) => a + p.z, 0) / pts.length;
    const d = (2 * pts.reduce((a, p) => a + Math.hypot(p.x - cx, p.z - cz), 0)) / pts.length;
    expect(d).toBeGreaterThanOrEqual(turnWin[0]);
    expect(d).toBeLessThanOrEqual(turnWin[1]);
  }, 30000);

  it("full lock at 85 % of top speed: roll below the limit, never upside down", async () => {
    const rig = await makeRig({ def, spawnY });
    settle(rig, 1.5);
    const top = (topWin[0] + topWin[1]) / 2;
    rig.launch(0.85 * top * KMH);
    rig.car.setInput({ steer: 1 });
    let maxRoll = 0;
    for (let i = 0; i < 180; i++) {
      rig.step();
      maxRoll = Math.max(maxRoll, Math.abs(rig.car.state().rollDeg));
    }
    expect(rig.car.state().upsideDown).toBe(false);
    expect(maxRoll).toBeLessThan(rollMax);
  }, 30000);

  it("drop from 1.5 m settles within the limit", async () => {
    const rig = await makeRig({ def, spawnY: 1.5 + spawnY });
    let landed = -1, settled = -1;
    for (let i = 0; i < 60 * 8; i++) {
      rig.step();
      if (landed < 0 && rig.car.state().wheelsInContact >= 1) landed = rig.t;
      if (landed >= 0 && settled < 0 && Math.abs(rig.car.body.linvel().y) < 0.05 && rig.car.state().grounded) settled = rig.t;
    }
    expect(landed).toBeGreaterThan(0);
    expect(settled).toBeGreaterThan(0);
    expect(settled - landed).toBeLessThan(settleMax);
  }, 30000);
});
