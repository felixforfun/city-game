import { describe, expect, it } from "vitest";

import {
  ActivityHost,
  LocalBestStore,
  MemoryBestStore,
  isBetter,
  medalFor,
  type StorageLike,
} from "../src/gameplay/activity-host";
import {
  distanceM,
  formatMetric,
  formatSpeed,
  formatTimer,
  waypointArrowDeg,
} from "../src/gameplay/activity-hud";
import { GameEventBus } from "../src/gameplay/events";
import { createPlaceIndex, PlaceResolver } from "../src/gameplay/places";
import { TimerSystem } from "../src/gameplay/timers";
import { deliveryRun } from "../src/activities/delivery_run";
import type {
  ActivityContent,
  ArchetypeModule,
  PlaceRef,
  Vec3,
} from "../src/gameplay/types";

const places = new PlaceResolver(
  createPlaceIndex({
    chunkMetas: [{
      pois: [
        { id: "poi_a", osm: "n/1", pos: [0, 0, 0] },
        { id: "poi_b", osm: "n/2", pos: [10, 0, 0] },
      ],
    }],
  }),
);

function fakeStorage(): StorageLike & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value);
    },
  };
}

const activity: ActivityContent = {
  id: "act_host_test",
  archetype: "delivery_run",
  title_key: "act.act_host_test.title",
  desc_key: "act.act_host_test.desc",
  district: "insel",
  start: { poi: "poi_a" },
  params: {
    vehicle: "on_foot",
    stops: [{ pickup: { poi: "poi_a" }, dropoff: { poi: "poi_b" }, item: "crate" }],
    time_limit_s: 30,
  },
  medals: { metric: "time_s", better: "lower", bronze: 30, silver: 20, gold: 10 },
};
const firstStop = (a: ActivityContent) =>
  (a.params as { stops: { pickup: PlaceRef; dropoff: PlaceRef }[] }).stops[0]!;

function setup(opts: {
  activity?: ActivityContent;
  archetype?: ArchetypeModule<unknown>;
  store?: MemoryBestStore;
  countdown?: number;
} = {}) {
  const events = new GameEventBus();
  const timers = new TimerSystem(events);
  let player: Vec3 = { x: 99, y: 0, z: 99 };
  const ended: unknown[] = [];
  events.on("activityEnded", (e) => ended.push(e));
  const host = new ActivityHost({
    cityId: "test",
    activity: opts.activity ?? activity,
    archetype: opts.archetype ?? (deliveryRun as unknown as ArchetypeModule<unknown>),
    places,
    events,
    timers,
    getPlayerPosition: () => ({ ...player }),
    getVehicle: () => null,
    isInVehicle: () => false,
    teleport: (pos) => { player = { ...pos }; },
    translate: (key, fallback) => fallback ?? key,
    bestStore: opts.store,
    countdownSeconds: opts.countdown ?? 3,
  });
  return {
    host, events, timers, ended,
    player: () => player,
    move: (ref: PlaceRef) => {
      const p = places.resolve(ref);
      player = { x: p.x, y: p.y, z: p.z };
    },
  };
}

describe("A5.4 activity host", () => {
  it("runs countdown, teleports to start, then runs the archetype", () => {
    const s = setup();
    s.host.start();
    expect(s.host.currentPhase).toBe("countdown");
    expect(s.player()).toMatchObject({ x: 0, z: 0 });
    expect(s.host.snapshot().countdownS).toBe(3);
    s.host.update(2);
    expect(s.host.currentPhase).toBe("countdown");
    s.host.update(1);
    expect(s.host.currentPhase).toBe("running");
    expect(s.host.hud()?.stopIndex).toBe(0);
  });

  it("completes, awards the medal, stores the best and emits activityEnded", () => {
    const store = new MemoryBestStore();
    const s = setup({ store });
    s.host.start();
    s.host.update(3);
    s.host.update(4);
    s.move(firstStop(activity).pickup);
    s.host.update(1);
    s.move(firstStop(activity).dropoff);
    s.host.update(4);
    const snap = s.host.snapshot();
    expect(snap.phase).toBe("result");
    expect(snap.status).toBe("success");
    expect(snap.result?.metric).toBe(9);
    expect(snap.result?.medal).toBe("gold");
    expect(store.get("act_host_test")?.metric).toBe(9);
    expect(s.ended).toHaveLength(1);
    expect(s.ended[0]).toMatchObject({
      activityId: "act_host_test", status: "success", metric: 9, medal: "gold",
    });
    // timer paused on result
    expect(s.timers.paused).toBe(true);
  });

  it("restart resets the run and quit returns to idle", () => {
    const store = new MemoryBestStore();
    const s = setup({ store });
    s.host.start();
    s.host.update(3);
    s.move(firstStop(activity).pickup);
    s.host.update(1);
    s.move(firstStop(activity).dropoff);
    s.host.update(1);
    expect(s.host.currentPhase).toBe("result");
    s.host.restart();
    expect(s.host.currentPhase).toBe("countdown");
    s.host.update(3);
    expect(s.host.currentPhase).toBe("running");
    expect(s.host.hud()?.stopIndex).toBe(0);
    s.host.quit();
    expect(s.host.currentPhase).toBe("idle");
    expect(s.host.hud()).toBeNull();
    expect(s.host.active).toBe(false);
  });

  it("keeps the better best result and supports higher-is-better metrics", () => {
    const store = new MemoryBestStore();
    const higher: ActivityContent = {
      ...activity,
      id: "act_score",
      medals: { metric: "score", better: "higher", bronze: 50, silver: 100, gold: 200 },
      params: {
        vehicle: "on_foot",
        stops: [{ pickup: { poi: "poi_a" }, dropoff: { poi: "poi_b" }, item: "crate" }],
        time_limit_s: 30,
      },
    };
    store.set("act_score", { metric: 5000, medal: "gold", activityId: "act_score" });
    const s = setup({ activity: higher, store });
    s.host.start();
    s.host.update(3);
    s.move(firstStop(higher).pickup);
    s.host.update(1);
    s.move(firstStop(higher).dropoff);
    s.host.update(1);
    expect(s.host.snapshot().result?.metric).toBe(992);
    expect(s.host.snapshot().result?.best?.metric).toBe(5000);
    expect(s.host.snapshot().result?.medal).toBe("gold");
  });

  it("fails on timer expiry without awarding a medal", () => {
    const s = setup();
    s.host.start();
    s.host.update(3);
    for (let i = 0; i < 35; i++) s.host.update(1);
    const snap = s.host.snapshot();
    expect(snap.phase).toBe("result");
    expect(snap.status).toBe("fail");
    expect(snap.result?.medal).toBeNull();
    expect(snap.result?.best).toBeNull();
    expect(s.ended[0]).toMatchObject({ status: "fail", medal: null });
  });

  it("computes lower/higher medals with boundary checks and rejects NaN", () => {
    const lower = { metric: "time_s", better: "lower", bronze: 30, silver: 20, gold: 10 } as const;
    expect(medalFor(lower, 10)).toBe("gold");
    expect(medalFor(lower, 10.01)).toBe("silver");
    expect(medalFor(lower, 20)).toBe("silver");
    expect(medalFor(lower, 20.01)).toBe("bronze");
    expect(medalFor(lower, 30)).toBe("bronze");
    expect(medalFor(lower, 30.01)).toBeNull();
    expect(medalFor(lower, Number.NaN)).toBeNull();
    const higher = { metric: "score", better: "higher", bronze: 10, silver: 20, gold: 30 } as const;
    expect(medalFor(higher, 30)).toBe("gold");
    expect(medalFor(higher, 29.9)).toBe("silver");
    expect(medalFor(higher, 9.9)).toBeNull();
    expect(isBetter(lower, 5, 10)).toBe(true);
    expect(isBetter(lower, 15, 10)).toBe(false);
    expect(isBetter(higher, 15, 10)).toBe(true);
    expect(isBetter(higher, 5, 10)).toBe(false);
  });

  it("persists best results per key and tolerates corrupt storage", () => {
    const storage = fakeStorage();
    const store = new LocalBestStore(storage, "town");
    expect(store.get("act_a")).toBeNull();
    store.set("act_a", { metric: 12.5, medal: "silver", activityId: "act_a" });
    expect(storage.data.has("citygame:town:v1:activities")).toBe(true);
    expect(new LocalBestStore(storage, "town").get("act_a")).toMatchObject({
      metric: 12.5, medal: "silver",
    });
    storage.data.set("citygame:town:v1:activities", "{broken");
    expect(store.get("act_a")).toBeNull();
    const throwing: StorageLike = {
      getItem: () => { throw new Error("blocked"); },
      setItem: () => { throw new Error("blocked"); },
    };
    const safe = new LocalBestStore(throwing, "town");
    expect(safe.get("act_a")).toBeNull();
    expect(() => safe.set("act_a", { metric: 1, medal: null, activityId: "act_a" })).not.toThrow();
  });
});

describe("A5.6 HUD helpers", () => {
  it("computes distance and waypoint arrow bearing relative to camera forward", () => {
    const from = { x: 0, z: 0 };
    expect(distanceM(from, { x: 3, z: 4 })).toBe(5);
    const north = { x: 0, z: -1 };
    expect(waypointArrowDeg(north, from, { x: 0, z: -10 })).toBeCloseTo(0);
    expect(waypointArrowDeg(north, from, { x: 10, z: 0 })).toBeCloseTo(90);
    expect(waypointArrowDeg(north, from, { x: 0, z: 10 })).toBeCloseTo(180);
    expect(waypointArrowDeg(north, from, { x: -10, z: 0 })).toBeCloseTo(270);
    expect(waypointArrowDeg({ x: 1, z: 0 }, from, { x: 10, z: 0 })).toBeCloseTo(0);
    expect(waypointArrowDeg(north, from, from)).toBeNull();
    expect(waypointArrowDeg({ x: 0, z: 0 }, from, { x: 1, z: 0 })).toBeNull();
  });

  it("formats timer, speed and metric", () => {
    expect(formatTimer(null)).toBe("");
    expect(formatTimer(Number.NaN)).toBe("");
    expect(formatTimer(0)).toBe("0:00");
    expect(formatTimer(0.2)).toBe("0:01");
    expect(formatTimer(59.1)).toBe("1:00");
    expect(formatTimer(61)).toBe("1:01");
    expect(formatTimer(-4)).toBe("0:00");
    expect(formatSpeed(0)).toBe("0");
    expect(formatSpeed(12.6)).toBe("13");
    expect(formatSpeed(-2)).toBe("0");
    expect(formatSpeed(Number.NaN)).toBe("0");
    expect(formatMetric(12)).toBe("12");
    expect(formatMetric(12.345)).toBe("12.3");
  });
});
