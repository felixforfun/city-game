/** A7.5-thin headless flow runner: loads real activity content from a city
 * pack, runs the real activity host + archetype against a lightweight
 * simulated player/vehicle, and checks success, fail and wrong-order paths.
 * Node-only QA tool; not imported by main.ts. */

import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

import { getArchetype } from "../activities/registry";
import { medalFor } from "../gameplay/activity-host";
import {
  createPlaceIndex,
  PlaceResolver,
  type LandmarkContent,
  type PlaceChunkMeta,
} from "../gameplay/places";
import type { ActivityContent } from "../gameplay/types";
import type { Manifest } from "../world/city-pack";
import {
  advanceCountdown,
  freshSystem,
  resolveStops,
} from "./flow-sim";
import type {
  ActivityFlowResult,
  FlowCaseResult,
  FlowReport,
  FlowScenarioInput,
} from "./flow-sim";

export type {
  ActivityFlowResult,
  FlowCaseResult,
  FlowReport,
  FlowScenarioInput,
} from "./flow-sim";

function runSuccess(activity: ActivityContent, places: PlaceResolver, locale: Record<string, string>): FlowCaseResult {
  const failures: string[] = [];
  const { host, sim, store } = freshSystem(activity, places, locale);
  host.start();
  const start = host.resolve(activity.start);
  const activeStart = sim.inVehicle ? sim.vehicle?.position : sim.player;
  if (!activeStart || Math.hypot(activeStart.x - start.x, activeStart.z - start.z) > 0.01) {
    failures.push("start did not teleport the active body to the activity start");
  }
  advanceCountdown(host);
  const stops = resolveStops(places, activity);
  // HUD while running before first pickup.
  const runningHud = host.hud();
  if (!runningHud) {
    failures.push("HUD state missing while running");
  } else {
    if (runningHud.objectiveKey !== `act.${activity.id}.objective.pickup`) {
      failures.push(`unexpected pickup objective key '${runningHud.objectiveKey}'`);
    }
    if (!runningHud.target) failures.push("HUD target missing while running");
    if (runningHud.timerS !== null && runningHud.timerS <= 0) {
      failures.push("HUD timer is not positive at start");
    }
  }
  let runningSeconds = 0;
  const step = (dt: number) => {
    if (host.currentPhase === "running") runningSeconds += dt;
    host.update(dt);
  };
  for (let i = 0; i < stops.length; i++) {
    const stop = stops[i]!;
    sim.ctx.teleport!(stop.pickup);
    step(1);
    if (host.snapshot().phase === "result") break;
    sim.ctx.teleport!(stop.dropoff);
    step(1);
    if (host.snapshot().phase === "result") break;
  }
  const snap = host.snapshot();
  const picked = sim.log.filter((e) => e.type === "itemPicked");
  const dropped = sim.log.filter((e) => e.type === "itemDropped");
  const ended = sim.log.filter((e) => e.type === "activityEnded");
  if (snap.phase !== "result" || snap.status !== "success") {
    failures.push(`success path ended as phase=${snap.phase} status=${snap.status}`);
  }
  if (picked.length !== stops.length) {
    failures.push(`expected ${stops.length} itemPicked events, got ${picked.length}`);
  }
  if (dropped.length !== stops.length) {
    failures.push(`expected ${stops.length} itemDropped events, got ${dropped.length}`);
  }
  if (ended.length !== 1) {
    failures.push(`expected 1 activityEnded event, got ${ended.length}`);
  } else {
    const payload = ended[0]!.payload as { status?: string; metric?: number; medal?: string | null };
    if (payload.status !== "success") failures.push("activityEnded did not report success");
    if (payload.metric !== snap.result?.metric) failures.push("activityEnded metric mismatch");
    if (payload.medal !== snap.result?.medal) failures.push("activityEnded medal mismatch");
  }
  if (snap.result) {
    const expectedMedal = medalFor(activity.medals, snap.result.metric);
    if (snap.result.medal !== expectedMedal) {
      failures.push(`medal ${snap.result.medal} != expected ${expectedMedal}`);
    }
    if (activity.medals.metric === "time_s" && Math.abs(snap.result.metric - runningSeconds) > 0.05) {
      failures.push(`time metric ${snap.result.metric} != simulated ${runningSeconds}`);
    }
    if (activity.medals.metric !== "time_s" && !Number.isFinite(snap.result.metric)) {
      failures.push("metric is not finite");
    }
    const best = store.get(activity.id);
    if (!best || best.metric !== snap.result.metric) {
      failures.push("best result was not stored after success");
    }
  }
  return {
    name: "success",
    pass: failures.length === 0,
    detail: {
      phase: snap.phase,
      status: snap.status,
      metric: snap.result?.metric ?? null,
      medal: snap.result?.medal ?? null,
      running_seconds: runningSeconds,
      events: sim.log.map((e) => e.type),
    },
    failures,
  };
}

function runFail(activity: ActivityContent, places: PlaceResolver, locale: Record<string, string>): FlowCaseResult {
  let failures: string[] = [];
  const params = activity.params as { time_limit_s?: number; damage_limit?: number; fragile?: boolean };
  const { host, sim } = freshSystem(activity, places, locale);
  host.start();
  advanceCountdown(host);
  let mode = "";
  if (typeof params.time_limit_s === "number") {
    mode = "timer_expiry";
    const limit = params.time_limit_s;
    let guard = 0;
    const maxSteps = Math.ceil(limit) + 5;
    while (host.snapshot().phase === "running" && guard++ < maxSteps) host.update(1);
  } else if (typeof params.damage_limit === "number" || params.fragile) {
    mode = "damage_limit";
    const limit = typeof params.damage_limit === "number"
      ? params.damage_limit
      : 30;
    if (sim.vehicle) sim.vehicle.damage = limit + 1;
    else (sim as { forceDamage?: number }).forceDamage = limit + 1;
    host.update(1);
  } else {
    failures.push("activity has no fail condition (time_limit_s, damage_limit or fragile)");
  }
  // For on-foot activities damage cannot fail; only timer expiry is usable.
  if (mode === "damage_limit" && !sim.vehicle) {
    failures = [];
    failures.push("on-foot activity has no damage source; provide time_limit_s for the fail path");
  }
  const snap = host.snapshot();
  const ended = sim.log.filter((e) => e.type === "activityEnded");
  const expired = sim.log.filter((e) => e.type === "timerExpired");
  if (mode && !failures.length) {
    if (snap.phase !== "result" || snap.status !== "fail") {
      failures.push(`fail path ended as phase=${snap.phase} status=${snap.status}`);
    }
    if (ended.length !== 1 || (ended[0]!.payload as { status?: string }).status !== "fail") {
      failures.push("activityEnded did not report fail");
    }
    if (snap.result?.medal !== null) failures.push("failed run must not have a medal");
    if (mode === "timer_expiry" && expired.length === 0) {
      failures.push("timerExpired event was not emitted");
    }
  }
  return {
    name: "fail",
    pass: failures.length === 0,
    detail: {
      mode,
      phase: snap.phase,
      status: snap.status,
      metric: snap.result?.metric ?? null,
      events: sim.log.map((e) => e.type),
    },
    failures,
  };
}

function runWrongOrder(activity: ActivityContent, places: PlaceResolver, locale: Record<string, string>): FlowCaseResult {
  const failures: string[] = [];
  const { host, sim } = freshSystem(activity, places, locale);
  host.start();
  advanceCountdown(host);
  const stops = resolveStops(places, activity);
  const first = stops[0];
  if (first) {
    sim.ctx.teleport!(first.dropoff);
    host.update(0.5);
    if (host.snapshot().status !== "running") {
      failures.push("dropoff-first unexpectedly ended the run");
    }
    if (sim.log.some((e) => e.type === "itemPicked" || e.type === "itemDropped")) {
      failures.push("pickup/dropoff fired before pickup was collected");
    }
    const hud = host.hud();
    if (!hud || hud.phase !== "pickup" || hud.stopIndex !== 0) {
      failures.push("wrong-order visit advanced the delivery phase");
    }
  }
  if (stops.length > 1) {
    const second = stops[1]!;
    sim.ctx.teleport!(second.pickup);
    host.update(0.5);
    if (sim.log.some((e) => (e.payload as { stopIndex?: number }).stopIndex === 1)) {
      failures.push("second stop completed before the first stop");
    }
    if (host.snapshot().status !== "running") {
      failures.push("visiting later stop unexpectedly changed status");
    }
  }
  return {
    name: "wrong_order",
    pass: failures.length === 0,
    detail: { stops: stops.length, events: sim.log.map((e) => e.type) },
    failures,
  };
}

export function missingLocaleKeys(
  activity: ActivityContent,
  locales: Record<string, Record<string, string>>,
): string[] {
  const keys = [
    activity.title_key,
    activity.desc_key,
    `act.${activity.id}.objective.pickup`,
    `act.${activity.id}.objective.dropoff`,
  ];
  const missing: string[] = [];
  for (const [lang, dict] of Object.entries(locales)) {
    for (const key of keys) {
      if (!(key in dict)) missing.push(`${lang}:${key}`);
    }
  }
  return missing;
}

export function runActivityFlow(input: FlowScenarioInput): ActivityFlowResult {
  const { activity, places, locales } = input;
  const archetype = getArchetype(activity.archetype);
  if (!archetype) {
    return {
      id: activity.id,
      archetype: activity.archetype,
      pass: true,
      skipped: `archetype '${activity.archetype}' has no engine module in AS.3 thin scope`,
      missing_locale_keys: [],
      cases: [],
      failures: [],
    };
  }
  const missing = missingLocaleKeys(activity, locales);
  const locale = Object.values(locales)[0] ?? {};
  const cases: FlowCaseResult[] = [];
  for (const fn of [runSuccess, runFail, runWrongOrder]) {
    try {
      cases.push(fn(activity, places, locale));
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      cases.push({
        name: fn === runSuccess ? "success" : fn === runFail ? "fail" : "wrong_order",
        pass: false,
        detail: {},
        failures: [message],
      });
    }
  }
  const failures: string[] = [];
  if (missing.length) failures.push(`missing locale keys: ${missing.join(", ")}`);
  for (const c of cases) {
    for (const f of c.failures) failures.push(`${c.name}: ${f}`);
  }
  return {
    id: activity.id,
    archetype: activity.archetype,
    pass: failures.length === 0,
    missing_locale_keys: missing,
    cases,
    failures,
  };
}

export async function runCityFlow(cityDir: string): Promise<FlowReport> {
  const base = path.resolve(cityDir);
  const manifestPath = path.join(base, "build", "manifest.json");
  const manifest = JSON.parse(await readFile(manifestPath, "utf8")) as Manifest;
  const chunkMetas: PlaceChunkMeta[] = [];
  for (const chunk of manifest.chunks) {
    const rel = chunk.files.meta;
    if (!rel) continue;
    chunkMetas.push(
      JSON.parse(await readFile(path.join(base, "build", rel), "utf8")) as PlaceChunkMeta,
    );
  }
  let landmarks: LandmarkContent[];
  try {
    const doc = JSON.parse(
      await readFile(path.join(base, "content", "landmarks.json"), "utf8"),
    ) as { landmarks?: LandmarkContent[] };
    landmarks = doc.landmarks ?? [];
  } catch {
    landmarks = [];
  }
  const index = createPlaceIndex({
    chunkMetas,
    landmarks,
    heightAt: () => null,
  });
  const places = new PlaceResolver(index);
  const locales: Record<string, Record<string, string>> = {};
  try {
    const names = (await readdir(path.join(base, "content", "i18n")))
      .filter((name) => name.endsWith(".json"));
    for (const name of names.sort()) {
      locales[name.replace(/\.json$/, "")] = JSON.parse(
        await readFile(path.join(base, "content", "i18n", name), "utf8"),
      ) as Record<string, string>;
    }
  } catch {
    /* missing locale directory is reported by validation */
  }
  const activityResults: ActivityFlowResult[] = [];
  const failureList: FlowReport["failures"] = [];
  const skipped: string[] = [];
  let files: string[];
  try {
    files = (await readdir(path.join(base, "content", "activities")))
      .filter((name) => name.endsWith(".json"))
      .sort();
  } catch {
    files = [];
  }
  for (const file of files) {
    const activity = JSON.parse(
      await readFile(path.join(base, "content", "activities", file), "utf8"),
    ) as ActivityContent;
    const result = runActivityFlow({ activity, places, locales });
    activityResults.push(result);
    if (result.skipped) skipped.push(`${result.id}: ${result.skipped}`);
    for (const fail of result.failures) {
      failureList.push({ activity: result.id, message: fail });
    }
  }
  return {
    tool: "flowtest",
    version: 1,
    pass: failureList.length === 0,
    activities: activityResults,
    failures: failureList,
    skipped,
  };
}
