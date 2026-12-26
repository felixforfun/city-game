import { describe, expect, it } from "vitest";

import {
  PICKUP_RADIUS_M,
  SCORE_BASE,
  deliveryRequirements,
  deliveryRun,
  deliveryRunModule,
  type DeliveryRunParams,
} from "../src/activities/delivery_run";
import { GameEventBus } from "../src/gameplay/events";
import { createPlaceIndex, PlaceResolver } from "../src/gameplay/places";
import { TimerSystem } from "../src/gameplay/timers";
import type {
  ActivityContext,
  ActivityRun,
  PlaceRef,
  Vec3,
} from "../src/gameplay/types";

const places = new PlaceResolver(
  createPlaceIndex({
    chunkMetas: [{
      pois: [
        { id: "poi_pickup", osm: "n/1", pos: [0, 0, 0] },
        { id: "poi_dropoff", osm: "n/2", pos: [30, 0, 40] },
        { id: "poi_pickup2", osm: "n/3", pos: [-20, 0, 10] },
        { id: "poi_dropoff2", osm: "n/4", pos: [-40, 0, 30] },
      ],
    }],
  }),
);

const twoStopParams: DeliveryRunParams = {
  vehicle: "on_foot",
  stops: [
    {
      pickup: { poi: "poi_pickup" },
      dropoff: { poi: "poi_dropoff" },
      item: "basket",
    },
    {
      pickup: { poi: "poi_pickup2" },
      dropoff: { poi: "poi_dropoff2" },
      item: "banner",
    },
  ],
  time_limit_s: 20,
};

interface Harness {
  ctx: ActivityContext;
  player: Vec3;
  vehicle: { position: Vec3; speedMs: number; damage: number } | null;
  inVehicle: boolean;
  events: GameEventBus;
  timers: TimerSystem;
  log: string[];
}

function harness(metricName: ActivityContext["metricName"] = "time_s"): Harness {
  const events = new GameEventBus();
  const timers = new TimerSystem(events);
  const h: Harness = {
    ctx: null as unknown as ActivityContext,
    player: { x: 100, y: 0, z: 100 },
    vehicle: { position: { x: 100, y: 0, z: 100 }, speedMs: 0, damage: 0 },
    inVehicle: false,
    events,
    timers,
    log: [],
  };
  h.ctx = {
    activityId: "act_test",
    metricName,
    places,
    events,
    timers,
    getPlayerPosition: () => ({ ...h.player }),
    getVehicle: () => (h.vehicle
      ? { position: { ...h.vehicle.position }, speedMs: h.vehicle.speedMs, damage: h.vehicle.damage }
      : null),
    isInVehicle: () => h.inVehicle,
    translate: (key, fallback) => fallback ?? key,
  };
  events.on("itemPicked", (e) => h.log.push(`picked:${e.item}:${e.stopIndex}`));
  events.on("itemDropped", (e) => h.log.push(`dropped:${e.item}:${e.stopIndex}`));
  events.on("timerExpired", (e) => h.log.push(`timer:${e.timerId}`));
  return h;
}

function teleportTo(h: Harness, place: PlaceRef): void {
  const p = places.resolve(place);
  if (h.inVehicle) h.vehicle!.position = { x: p.x, y: p.y, z: p.z };
  else h.player = { x: p.x, y: p.y, z: p.z };
}

/** Advance the shared timers (as the activity host does) and the run. */
function advance(h: Harness, run: ActivityRun, dt: number): void {
  h.timers.update(dt);
  run.update(dt);
}

describe("delivery_run contract", () => {
  it("exposes id, version, schema path and requirements", () => {
    expect(deliveryRun.id).toBe("delivery_run");
    expect(deliveryRun.version).toBe(1);
    expect(deliveryRun.paramsSchemaPath).toBe("schemas/archetypes/delivery_run.json");
    const reqs = deliveryRequirements(twoStopParams);
    expect(reqs).toEqual([
      { type: "route", mode: "on_foot", from: { poi: "poi_pickup" }, to: { poi: "poi_dropoff" } },
      { type: "route", mode: "on_foot", from: { poi: "poi_pickup2" }, to: { poi: "poi_dropoff2" } },
    ]);
    expect(deliveryRunModule().requirements(twoStopParams)).toHaveLength(2);
  });

  it("rejects malformed params with explicit errors", () => {
    expect(() => deliveryRequirements({ ...twoStopParams, vehicle: "plane" as never }))
      .toThrow(/unknown vehicle mode/);
    expect(() => deliveryRequirements({ ...twoStopParams, stops: [] }))
      .toThrow(/at least one stop/);
    expect(() => deliveryRequirements({
      ...twoStopParams,
      stops: [{ pickup: { poi: "poi_pickup" }, dropoff: { poi: "poi_dropoff" } } as never],
    })).toThrow(/item/);
    expect(() => deliveryRequirements({ ...twoStopParams, damage_limit: -1 }))
      .toThrow(/damage_limit/);
    expect(() => deliveryRequirements({ ...twoStopParams, time_limit_s: 0 }))
      .toThrow(/time_limit_s/);
  });
});

describe("delivery_run run", () => {
  it("completes stops in order, emits events and reports time and HUD", () => {
    const h = harness();
    const run: ActivityRun = deliveryRun.create(h.ctx, twoStopParams);
    run.start();
    expect(run.status()).toBe("running");
    const hud0 = run.hud();
    expect(hud0.objectiveKey).toBe("act.act_test.objective.pickup");
    expect(hud0.target).toMatchObject({ x: 0, z: 0 });
    expect(hud0.stopIndex).toBe(0);
    expect(hud0.stopCount).toBe(2);
    expect(hud0.phase).toBe("pickup");
    expect(hud0.timerS).toBeCloseTo(20);

    advance(h, run, 2);
    expect(h.log).toEqual([]);
    teleportTo(h, twoStopParams.stops[0]!.pickup);
    advance(h, run, 1);
    expect(h.log).toEqual(["picked:basket:0"]);
    expect(run.hud().phase).toBe("dropoff");
    expect(run.hud().carrying).toBe("basket");
    expect(run.hud().objectiveKey).toBe("act.act_test.objective.dropoff");
    expect(run.hud().target).toMatchObject({ x: 30, z: 40 });

    // Standing just inside the 5 m dropoff radius completes the stop.
    const drop = places.resolve(twoStopParams.stops[0]!.dropoff);
    h.player = { x: drop.x + PICKUP_RADIUS_M - 0.01, y: drop.y, z: drop.z };
    advance(h, run, 1);
    expect(h.log).toEqual(["picked:basket:0", "dropped:basket:0"]);
    expect(run.status()).toBe("running");
    expect(run.hud().stopIndex).toBe(1);
    expect(run.hud().phase).toBe("pickup");

    teleportTo(h, twoStopParams.stops[1]!.pickup);
    advance(h, run, 1);
    teleportTo(h, twoStopParams.stops[1]!.dropoff);
    advance(h, run, 1);
    expect(run.status()).toBe("success");
    expect(run.metric()).toBeCloseTo(6);
    expect(h.timers.has("act_test:delivery_time")).toBe(false);
    run.dispose();
    run.dispose();
  });

  it("does not advance on dropoff-first or outside the radius (negative controls)", () => {
    const h = harness();
    const run = deliveryRun.create(h.ctx, twoStopParams);
    run.start();
    teleportTo(h, twoStopParams.stops[0]!.dropoff);
    run.update(1);
    expect(h.log).toEqual([]);
    expect(run.status()).toBe("running");
    expect(run.hud().phase).toBe("pickup");
    const pickup = places.resolve(twoStopParams.stops[0]!.pickup);
    h.player = { x: pickup.x + PICKUP_RADIUS_M + 0.5, y: pickup.y, z: pickup.z };
    run.update(1);
    expect(h.log).toEqual([]);
    // Second stop pickup before the first stop is done does nothing.
    teleportTo(h, twoStopParams.stops[1]!.pickup);
    run.update(1);
    expect(h.log).toEqual([]);
    expect(run.hud().stopIndex).toBe(0);
  });

  it("fails when the pausable timer expires", () => {
    const h = harness();
    const run = deliveryRun.create(h.ctx, { ...twoStopParams, time_limit_s: 5 });
    run.start();
    advance(h, run, 3);
    expect(run.status()).toBe("running");
    h.timers.setPaused(true);
    advance(h, run, 10);
    expect(run.status()).toBe("running");
    expect(h.timers.remaining("act_test:delivery_time")).toBeCloseTo(2);
    h.timers.setPaused(false);
    advance(h, run, 3);
    expect(h.log).toContain("timer:act_test:delivery_time");
    expect(run.status()).toBe("fail");
    expect(run.hud().status).toBe("fail");
  });

  it("fails when vehicle damage exceeds the limit; explicit limit wins", () => {
    const carParams: DeliveryRunParams = {
      vehicle: "car",
      stops: [twoStopParams.stops[0]!],
      fragile: true,
      damage_limit: 10,
    };
    const h = harness();
    h.inVehicle = true;
    const run = deliveryRun.create(h.ctx, carParams);
    run.start();
    h.vehicle!.damage = 10;
    run.update(1);
    expect(run.status()).toBe("running");
    h.vehicle!.damage = 10.5;
    run.update(1);
    expect(run.status()).toBe("fail");
    expect(run.hud().damageLimit).toBe(10);
  });

  it("uses the fragile default limit when damage_limit is omitted", () => {
    const h = harness();
    h.inVehicle = true;
    const run = deliveryRun.create(h.ctx, {
      vehicle: "car",
      stops: [twoStopParams.stops[0]!],
      fragile: true,
    });
    run.start();
    h.vehicle!.damage = 31;
    run.update(1);
    expect(run.status()).toBe("fail");
  });

  it("requires the matching body mode for pickups", () => {
    const onFootInCar = harness();
    onFootInCar.inVehicle = true;
    const runFoot = deliveryRun.create(onFootInCar.ctx, twoStopParams);
    runFoot.start();
    teleportTo(onFootInCar, twoStopParams.stops[0]!.pickup);
    runFoot.update(1);
    expect(onFootInCar.log).toEqual([]);
    expect(runFoot.status()).toBe("running");

    const carOnFoot = harness();
    carOnFoot.inVehicle = false;
    const runCar = deliveryRun.create(carOnFoot.ctx, {
      vehicle: "car",
      stops: [twoStopParams.stops[0]!],
    });
    runCar.start();
    teleportTo(carOnFoot, twoStopParams.stops[0]!.pickup);
    runCar.update(1);
    expect(carOnFoot.log).toEqual([]);
    carOnFoot.inVehicle = true;
    teleportTo(carOnFoot, twoStopParams.stops[0]!.pickup);
    runCar.update(1);
    expect(carOnFoot.log).toEqual(["picked:basket:0"]);
  });

  it("scores time bonus minus damage for score metrics", () => {
    const h = harness("score");
    h.inVehicle = true;
    const run = deliveryRun.create(h.ctx, {
      vehicle: "car",
      stops: [twoStopParams.stops[0]!],
      damage_limit: 100,
    });
    run.start();
    h.vehicle!.damage = 4;
    teleportTo(h, twoStopParams.stops[0]!.pickup);
    run.update(2);
    teleportTo(h, twoStopParams.stops[0]!.dropoff);
    run.update(3);
    // elapsed 5 s: 1000 - 5*4 - 4*5 = 960
    expect(run.metric()).toBe(SCORE_BASE - 20 - 20);
    expect(run.status()).toBe("success");
  });

  it("dispose cleans timers and freezes status", () => {
    const h = harness();
    const run = deliveryRun.create(h.ctx, twoStopParams);
    run.start();
    expect(h.timers.has("act_test:delivery_time")).toBe(true);
    run.dispose();
    expect(h.timers.has("act_test:delivery_time")).toBe(false);
    run.update(1);
    expect(run.status()).toBe("fail");
  });
});
