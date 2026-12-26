/** A6 `delivery_run` archetype (A5.1/A6 AS.3 implementation).
 *
 * Pick up at each stop's pickup place, then drop it off at its dropoff
 * place. Stops are completed in order. Optional timer and fragile/damage
 * limit. Metric is `time_s` (lower is better) or `score` (higher is better):
 * score = max(0, 1000 - elapsed*4) - damage*5.
 */

import type {
  ActivityContext,
  ActivityRun,
  ArchetypeModule,
  HudState,
  PlaceRef,
  Requirement,
} from "../../gameplay/types";

export type DeliveryMode = "on_foot" | "car" | "bicycle" | "boat";

export interface DeliveryStop {
  pickup: PlaceRef;
  dropoff: PlaceRef;
  item: string;
}

export interface DeliveryRunParams {
  vehicle: DeliveryMode;
  stops: DeliveryStop[];
  fragile?: boolean;
  damage_limit?: number;
  time_limit_s?: number;
}

export const PICKUP_RADIUS_M = 5;
export const DROPOFF_RADIUS_M = 5;
export const SCORE_BASE = 1000;
export const SCORE_TIME_PENALTY_PER_S = 4;
export const SCORE_DAMAGE_PENALTY = 5;
const DEFAULT_FRAGILE_DAMAGE_LIMIT = 30;

function validateParams(params: DeliveryRunParams): void {
  if (!params || typeof params !== "object") {
    throw new Error("delivery_run: params must be an object");
  }
  const modes: DeliveryMode[] = ["on_foot", "car", "bicycle", "boat"];
  if (!modes.includes(params.vehicle)) {
    throw new Error(`delivery_run: unknown vehicle mode '${String(params.vehicle)}'`);
  }
  if (!Array.isArray(params.stops) || params.stops.length === 0) {
    throw new Error("delivery_run: at least one stop is required");
  }
  params.stops.forEach((stop, index) => {
    if (!stop || typeof stop !== "object") {
      throw new Error(`delivery_run: stop ${index} must be an object`);
    }
    if (!stop.pickup || !stop.dropoff) {
      throw new Error(`delivery_run: stop ${index} needs pickup and dropoff`);
    }
    if (typeof stop.item !== "string" || stop.item.length === 0) {
      throw new Error(`delivery_run: stop ${index} needs an item`);
    }
  });
  if (
    params.damage_limit !== undefined &&
    (!Number.isFinite(params.damage_limit) || params.damage_limit < 0)
  ) {
    throw new Error("delivery_run: damage_limit must be >= 0");
  }
  if (
    params.time_limit_s !== undefined &&
    (!Number.isFinite(params.time_limit_s) || params.time_limit_s <= 0)
  ) {
    throw new Error("delivery_run: time_limit_s must be > 0");
  }
}

function distance2D(
  a: { x: number; z: number },
  b: { x: number; z: number },
): number {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

function currentDamage(ctx: ActivityContext): number {
  return Math.max(0, ctx.getVehicle()?.damage ?? 0);
}

export function deliveryRequirements(
  params: DeliveryRunParams,
): Requirement[] {
  validateParams(params);
  return params.stops.map((stop) => ({
    type: "route",
    mode: params.vehicle,
    from: stop.pickup,
    to: stop.dropoff,
  }));
}

export function deliveryRunModule(): ArchetypeModule<DeliveryRunParams> {
  return {
    id: "delivery_run",
    version: 1,
    paramsSchemaPath: "schemas/archetypes/delivery_run.json",
    requirements: deliveryRequirements,
    create(ctx, params) {
      return createDeliveryRun(ctx, params);
    },
  };
}

export const deliveryRun: ArchetypeModule<DeliveryRunParams> =
  deliveryRunModule();

function createDeliveryRun(
  ctx: ActivityContext,
  params: DeliveryRunParams,
): ActivityRun {
  validateParams(params);
  const resolvedStops = params.stops.map((stop) => ({
    stop,
    pickup: ctx.places.resolve(stop.pickup),
    dropoff: ctx.places.resolve(stop.dropoff),
  }));
  const timerId = `${ctx.activityId}:delivery_time`;
  const damageLimit =
    params.damage_limit ??
    (params.fragile ? DEFAULT_FRAGILE_DAMAGE_LIMIT : undefined);

  let state: "running" | "success" | "fail" = "running";
  let started = false;
  let disposed = false;
  let elapsed = 0;
  let stopIndex = 0;
  let phase: "pickup" | "dropoff" = "pickup";
  let carrying: string | null = null;
  let score = SCORE_BASE;
  let offTimer: (() => void) | null = null;

  const fail = () => {
    if (state !== "running") return;
    state = "fail";
    cleanup();
  };

  const cleanup = () => {
    offTimer?.();
    offTimer = null;
    if (ctx.timers.has(timerId)) ctx.timers.remove(timerId);
  };

  const finish = () => {
    if (state !== "running") return;
    state = "success";
    cleanup();
  };

  const activePosition = () => {
    if (params.vehicle === "on_foot") return ctx.getPlayerPosition();
    return ctx.getVehicle()?.position ?? ctx.getPlayerPosition();
  };

  const canAct = () => {
    if (params.vehicle === "on_foot") return !ctx.isInVehicle();
    return ctx.isInVehicle();
  };

  const currentTarget = () => {
    const active = resolvedStops[stopIndex];
    if (!active) return null;
    return phase === "pickup" ? active.pickup : active.dropoff;
  };

  const updateScore = () => {
    score = Math.max(
      0,
      Math.max(0, SCORE_BASE - elapsed * SCORE_TIME_PENALTY_PER_S) -
        currentDamage(ctx) * SCORE_DAMAGE_PENALTY,
    );
  };

  const run: ActivityRun = {
    start() {
      if (started || disposed) return;
      started = true;
      elapsed = 0;
      stopIndex = 0;
      phase = "pickup";
      carrying = null;
      state = "running";
      score = SCORE_BASE;
      if (params.time_limit_s !== undefined) {
        offTimer = ctx.events.on("timerExpired", (event) => {
          if (event.timerId === timerId) fail();
        });
        ctx.timers.add(timerId, params.time_limit_s);
      }
    },

    update(dt: number) {
      if (state !== "running" || !started || disposed) return;
      if (!Number.isFinite(dt) || dt <= 0) return;
      elapsed += dt;
      const damage = currentDamage(ctx);
      if (damageLimit !== undefined && damage > damageLimit) {
        fail();
        return;
      }
      if (!canAct()) return;
      const active = resolvedStops[stopIndex];
      if (!active) {
        finish();
        return;
      }
      const pos = activePosition();
      const target = phase === "pickup" ? active.pickup : active.dropoff;
      const radius =
        phase === "pickup" ? PICKUP_RADIUS_M : DROPOFF_RADIUS_M;
      if (distance2D(pos, target) > radius) return;
      if (phase === "pickup") {
        phase = "dropoff";
        carrying = active.stop.item;
        ctx.events.emit("itemPicked", {
          item: active.stop.item,
          stopIndex,
        });
      } else {
        ctx.events.emit("itemDropped", {
          item: active.stop.item,
          stopIndex,
        });
        stopIndex++;
        carrying = null;
        if (stopIndex >= resolvedStops.length) {
          updateScore();
          finish();
        } else {
          phase = "pickup";
        }
      }
    },

    status() {
      return state;
    },

    metric() {
      if (ctx.metricName === "score") {
        updateScore();
        return Math.round(score);
      }
      return Math.round(elapsed * 100) / 100;
    },

    hud(): HudState {
      const target = currentTarget();
      const pos = activePosition();
      const distanceM = target ? distance2D(pos, target) : null;
      const remaining =
        params.time_limit_s !== undefined
          ? ctx.timers.remaining(timerId)
          : null;
      const objectiveKey = `act.${ctx.activityId}.objective.${phase}`;
      return {
        objectiveKey,
        objectiveFallback:
          phase === "pickup"
            ? `Pick up ${carrying ?? resolvedStops[stopIndex]?.stop.item ?? "cargo"}`
            : `Deliver ${carrying ?? "cargo"}`,
        distanceM,
        target: target ? { x: target.x, y: target.y, z: target.z } : null,
        timerS:
          remaining !== null
            ? remaining
            : params.time_limit_s !== undefined
              ? params.time_limit_s
              : null,
        status: state,
        stopIndex: Math.min(stopIndex, resolvedStops.length),
        stopCount: resolvedStops.length,
        phase,
        carrying,
        metric: run.metric(),
        damage: ctx.getVehicle()?.damage ?? null,
        damageLimit: damageLimit ?? null,
      };
    },

    dispose() {
      if (disposed) return;
      disposed = true;
      cleanup();
      state = "fail";
    },
  };
  return run;
}
