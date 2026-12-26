/** A7.5-thin flow simulation helpers: lightweight mutable player/vehicle
 * context and host setup shared by the flow scenarios. Node-only. */

import { getArchetype } from "../activities/registry";
import {
  ActivityHost,
  MemoryBestStore,
  type ActivityHostOptions,
} from "../gameplay/activity-host";
import { GameEventBus } from "../gameplay/events";
import type { PlaceResolver } from "../gameplay/places";
import { TimerSystem } from "../gameplay/timers";
import type {
  ActivityContent,
  ActivityContext,
  PlaceRef,
  Vec3,
} from "../gameplay/types";

export interface FlowCaseResult {
  name: "success" | "fail" | "wrong_order";
  pass: boolean;
  detail: Record<string, unknown>;
  failures: string[];
}

export interface ActivityFlowResult {
  id: string;
  archetype: string;
  pass: boolean;
  skipped?: string;
  missing_locale_keys: string[];
  cases: FlowCaseResult[];
  failures: string[];
}

export interface FlowReport {
  tool: string;
  version: number;
  pass: boolean;
  activities: ActivityFlowResult[];
  failures: { activity: string; message: string }[];
  skipped: string[];
}

export interface FlowScenarioInput {
  activity: ActivityContent;
  places: PlaceResolver;
  locales: Record<string, Record<string, string>>;
  bestStore?: MemoryBestStore;
}

interface SimState {
  events: GameEventBus;
  timers: TimerSystem;
  player: Vec3;
  vehicle: { position: Vec3; speedMs: number; damage: number } | null;
  inVehicle: boolean;
  log: Array<{ type: string; payload: unknown }>;
  ctx: ActivityContext;
}

function makeSim(
  activity: ActivityContent,
  places: PlaceResolver,
  events: GameEventBus,
  timers: TimerSystem,
  locale: Record<string, string>,
): SimState {
  const vehicleMode = (activity.params as { vehicle?: string }).vehicle !== "on_foot";
  const sim: SimState = {
    events,
    timers,
    player: { x: 0, y: 0, z: 0 },
    vehicle: vehicleMode ? { position: { x: 0, y: 0, z: 0 }, speedMs: 0, damage: 0 } : null,
    inVehicle: vehicleMode,
    log: [],
    ctx: null as unknown as ActivityContext,
  };
  const teleport = (pos: Vec3) => {
    if (sim.inVehicle && sim.vehicle) {
      sim.vehicle.position = { ...pos };
    } else {
      sim.player = { ...pos };
    }
  };
  sim.ctx = {
    activityId: activity.id,
    metricName: activity.medals.metric,
    places,
    events,
    timers,
    getPlayerPosition: () => ({ ...sim.player }),
    getVehicle: () => (sim.vehicle
      ? {
          position: { ...sim.vehicle.position },
          speedMs: sim.vehicle.speedMs,
          damage: sim.vehicle.damage,
        }
      : null),
    isInVehicle: () => sim.inVehicle,
    teleport,
    translate: (key, fallback) => locale[key] ?? fallback ?? key,
  };
  return sim;
}

export function freshSystem(
  activity: ActivityContent,
  places: PlaceResolver,
  locale: Record<string, string>,
  bestStore?: MemoryBestStore,
) {
  const events = new GameEventBus();
  const timers = new TimerSystem(events);
  const sim = makeSim(activity, places, events, timers, locale);
  const archetype = getArchetype(activity.archetype);
  if (!archetype) throw new Error(`unsupported archetype '${activity.archetype}'`);
  for (const type of [
    "itemPicked", "itemDropped", "activityEnded", "timerExpired",
  ] as const) {
    events.on(type, (payload) => sim.log.push({ type, payload }));
  }
  const store = bestStore ?? new MemoryBestStore();
  const opts: ActivityHostOptions = {
    cityId: "qa",
    activity,
    archetype,
    places,
    events,
    timers,
    getPlayerPosition: sim.ctx.getPlayerPosition,
    getVehicle: sim.ctx.getVehicle,
    isInVehicle: sim.ctx.isInVehicle,
    teleport: sim.ctx.teleport,
    translate: sim.ctx.translate,
    bestStore: store,
    countdownSeconds: 3,
  };
  return { host: new ActivityHost(opts), sim, store, events, timers };
}

export function advanceCountdown(host: ActivityHost): void {
  let guard = 0;
  while (host.currentPhase === "countdown" && guard++ < 100) host.update(0.5);
  if (host.currentPhase !== "running") {
    throw new Error(`countdown did not enter running (phase ${host.currentPhase})`);
  }
}

interface ResolvedStop {
  pickup: ReturnType<PlaceResolver["resolve"]>;
  dropoff: ReturnType<PlaceResolver["resolve"]>;
  item: string;
}

export function resolveStops(places: PlaceResolver, activity: ActivityContent): ResolvedStop[] {
  const stops = (activity.params as { stops?: unknown[] }).stops;
  if (!Array.isArray(stops)) throw new Error("params.stops missing");
  return stops.map((raw, index) => {
    const stop = raw as { pickup: PlaceRef; dropoff: PlaceRef; item: string };
    return {
      pickup: places.resolve(stop.pickup),
      dropoff: places.resolve(stop.dropoff),
      item: stop.item,
      ...{ index },
    } as ResolvedStop;
  });
}

