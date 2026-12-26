import { describe, expect, it } from "vitest";

import { GameEventBus } from "../src/gameplay/events";
import {
  createPlaceIndex,
  PlaceResolver,
  type PlaceChunkMeta,
} from "../src/gameplay/places";
import { TimerSystem } from "../src/gameplay/timers";
import type { PlaceRef, Vec3 } from "../src/gameplay/types";
import {
  ZoneSystem,
  boxZone,
  prismZone,
  sphereZone,
  zoneContains,
  zoneFromPlace,
} from "../src/gameplay/zones";

describe("A5.1 event bus", () => {
  it("delivers typed events, supports on/off/once and clears", () => {
    const bus = new GameEventBus();
    const seen: string[] = [];
    const off = bus.on("itemPicked", (e) => seen.push(`on:${e.item}`));
    bus.once("itemPicked", (e) => seen.push(`once:${e.item}`));
    bus.emit("itemPicked", { item: "crate" });
    bus.emit("itemPicked", { item: "jug" });
    off();
    bus.emit("itemPicked", { item: "basket" });
    expect(seen).toEqual(["on:crate", "once:crate", "on:jug"]);
    expect(bus.listenerCount("itemPicked")).toBe(0);
    bus.on("discovered", () => seen.push("x"));
    expect(bus.listenerCount()).toBe(1);
    bus.clear();
    expect(bus.listenerCount()).toBe(0);
  });

  it("keeps delivering to remaining handlers when one unsubscribes mid-emit", () => {
    const bus = new GameEventBus();
    const seen: string[] = [];
    const offFirst = bus.on("enterZone", () => {
      seen.push("first");
      offFirst();
    });
    bus.on("enterZone", () => seen.push("second"));
    bus.emit("enterZone", { zoneId: "z", bodyId: "p" });
    bus.emit("enterZone", { zoneId: "z", bodyId: "p" });
    expect(seen).toEqual(["first", "second", "second"]);
  });
});

describe("A5.1 timers", () => {
  it("expires once and emits timerExpired; repeat restarts", () => {
    const bus = new GameEventBus();
    const timers = new TimerSystem(bus);
    const expired: string[] = [];
    bus.on("timerExpired", (e) => expired.push(e.timerId));
    timers.add("one", 2);
    timers.add("tick", 1, { repeat: true });
    timers.update(0.5);
    expect(timers.remaining("one")).toBeCloseTo(1.5);
    expect(expired).toEqual([]);
    timers.update(1.5);
    expect(expired).toContain("one");
    expect(timers.has("one")).toBe(false);
    expect(timers.has("tick")).toBe(true);
    expect(timers.remaining("tick")).toBeCloseTo(1);
    timers.update(0.5);
    expect(expired.filter((id) => id === "tick")).toHaveLength(1);
    expect(timers.remaining("tick")).toBeCloseTo(0.5);
    timers.remove("tick");
    expect(timers.remaining("tick")).toBeNull();
  });

  it("pauses with the game and ignores non-positive dt", () => {
    const timers = new TimerSystem();
    timers.add("race", 10);
    timers.setPaused(true);
    timers.update(20);
    expect(timers.remaining("race")).toBe(10);
    timers.setPaused(false);
    timers.update(0);
    timers.update(-1);
    timers.update(Number.NaN);
    expect(timers.remaining("race")).toBe(10);
    timers.update(4);
    expect(timers.remaining("race")).toBe(6);
  });

  it("rejects invalid timer definitions", () => {
    const timers = new TimerSystem();
    expect(() => timers.add("", 1)).toThrow(/id/);
    expect(() => timers.add("a", 0)).toThrow(/positive/);
    expect(() => timers.add("a", -2)).toThrow(/positive/);
    expect(() => timers.add("a", Number.POSITIVE_INFINITY)).toThrow(/positive/);
  });

  it("does not corrupt a timer replaced by its expiry listener", () => {
    const bus = new GameEventBus();
    const timers = new TimerSystem(bus);
    bus.on("timerExpired", (e) => {
      if (e.timerId === "a") timers.add("a", 5);
    });
    timers.add("a", 1);
    timers.update(1);
    expect(timers.remaining("a")).toBe(5);
  });
});

describe("A5.1 zones", () => {
  const center: Vec3 = { x: 10, y: 2, z: -5 };

  it("checks sphere, box and polygon prism containment", () => {
    const sphere = sphereZone("s", center, 4);
    expect(zoneContains(sphere, center)).toBe(true);
    expect(zoneContains(sphere, { x: 14, y: 2, z: -5 })).toBe(true);
    expect(zoneContains(sphere, { x: 14.01, y: 2, z: -5 })).toBe(false);
    const box = boxZone("b", center, { x: 2, y: 1, z: 3 });
    expect(zoneContains(box, { x: 12, y: 3, z: -2 })).toBe(true);
    expect(zoneContains(box, { x: 12.1, y: 3, z: -2 })).toBe(false);
    const prism = prismZone("p", [[0, 0], [4, 0], [4, 4], [0, 4]], 0, 3);
    expect(zoneContains(prism, { x: 2, y: 1, z: 2 })).toBe(true);
    expect(zoneContains(prism, { x: 2, y: 4, z: 2 })).toBe(false);
    expect(zoneContains(prism, { x: 5, y: 1, z: 2 })).toBe(false);
    // Concave L-shape: the notch must be outside.
    const l = prismZone("l", [[0, 0], [4, 0], [4, 1], [1, 1], [1, 4], [0, 4]], 0, 2);
    expect(zoneContains(l, { x: 0.5, y: 1, z: 0.5 })).toBe(true);
    expect(zoneContains(l, { x: 3, y: 1, z: 3 })).toBe(false);
  });

  it("rejects invalid zone shapes", () => {
    expect(() => sphereZone("", center, 1)).toThrow(/id/);
    expect(() => sphereZone("s", center, 0)).toThrow(/radius/);
    expect(() => boxZone("b", center, { x: -1, y: 0, z: 0 })).toThrow(/half extents/);
    expect(() => prismZone("p", [[0, 0], [1, 1]], 0, 1)).toThrow(/3 points/);
    expect(() => prismZone("p", [[0, 0], [1, 0], [1, 1]], 2, 1)).toThrow(/minY/);
  });

  it("emits enterZone/exitZone transitions for a moving test body", () => {
    const bus = new GameEventBus();
    const zones = new ZoneSystem(bus);
    const events: string[] = [];
    bus.on("enterZone", (e) => events.push(`enter:${e.zoneId}:${e.bodyId}`));
    bus.on("exitZone", (e) => events.push(`exit:${e.zoneId}:${e.bodyId}`));
    zones.add(sphereZone("market", { x: 0, y: 0, z: 0 }, 5));
    zones.add(boxZone("square", { x: 0, y: 0, z: 0 }, { x: 3, y: 2, z: 3 }));
    zones.update("player", { x: 20, y: 0, z: 20 });
    expect(events).toEqual([]);
    zones.update("player", { x: 1, y: 0, z: 1 });
    zones.update("player", { x: 2, y: 0, z: 1 });
    expect(events).toEqual(["enter:market:player", "enter:square:player"]);
    zones.update("player", { x: 10, y: 0, z: 0 });
    // Zones are evaluated in insertion order.
    expect(events.slice(2)).toEqual(["exit:market:player", "exit:square:player"]);
    // Both body IDs are tracked independently.
    zones.updateAll([
      { id: "player", pos: { x: 1, y: 0, z: 0 } },
      { id: "car", pos: { x: 1, y: 0, z: 0 } },
    ]);
    expect(zones.insideBodies("market").sort()).toEqual(["car", "player"]);
    zones.removeBody("car");
    expect(zones.insideBodies("market")).toEqual(["player"]);
    expect(() => zones.add(sphereZone("market", center, 1))).toThrow(/exists/);
  });

  it("resolves place-based zones through the place resolver", () => {
    const metas: PlaceChunkMeta[] = [
      { pois: [{ id: "poi_a", osm: "n/1", pos: [4, 3, 6] }] },
    ];
    const resolver = new PlaceResolver(createPlaceIndex({ chunkMetas: metas }));
    const zone = zoneFromPlace(
      "start",
      { poi: "poi_a" },
      { kind: "prism", points: [[-1, -1], [1, -1], [1, 1], [-1, 1]], height: 4 },
      resolver,
    );
    expect(zone.kind).toBe("prism");
    expect(zoneContains(zone, { x: 4, y: 4, z: 6 })).toBe(true);
    expect(zoneContains(zone, { x: 4, y: 8, z: 6 })).toBe(false);
    expect(() => zoneFromPlace("bad", { poi: "poi_a" }, { kind: "sphere", radius: 2 }))
      .toThrow(/resolver required/);
  });
});

describe("A5.1 place resolver", () => {
  const metas: PlaceChunkMeta[] = [
    {
      pois: [{ id: "poi_a", osm: "n/10", pos: [10, 5, 20], category: "fountain" }],
      entrances: [
        { id: "ent_a", osm: "n/11", pos: [12, 4, 22] },
        { id: "ent_dup", osm: "n/10", pos: [99, 0, 99] },
      ],
      buildings: [{ id: "w/500", centroid: [30, 40] }],
    },
  ];
  const landmarks = [{ id: "lm_tower", ref: { osm: "w/500" } }];
  const resolver = new PlaceResolver(
    createPlaceIndex({
      chunkMetas: metas,
      landmarks,
      heightAt: (x, z) => x * 0.01 - z * 0.02,
    }),
  );

  it("resolves poi, entrance, osm, landmark and pos sources", () => {
    expect(resolver.resolve({ poi: "poi_a" })).toMatchObject({
      x: 10, y: 5, z: 20, source: "poi", refId: "poi_a",
    });
    expect(resolver.resolve({ entrance: "ent_a" })).toMatchObject({
      x: 12, y: 4, z: 22, source: "entrance",
    });
    expect(resolver.resolve({ osm: "n/10" })).toMatchObject({
      x: 10, y: 5, z: 20, source: "poi",
    });

    expect(resolver.resolve({ osm: "n/11" })).toMatchObject({
      x: 12, y: 4, z: 22, source: "entrance",
    });
    expect(resolver.resolve({ osm: "w/500" })).toMatchObject({
      x: 30, z: 40, source: "osm",
    });
    expect(resolver.resolve({ landmark: "lm_tower" })).toMatchObject({
      x: 30, z: 40, source: "landmark", refId: "lm_tower",
    });
  });

  it("applies offsets and snaps y=null to the terrain height", () => {
    const offset = resolver.resolve({ poi: "poi_a", offset: [2, -3] });
    expect(offset).toMatchObject({ x: 12, y: 5, z: 17 });
    const snapped = resolver.resolve({ poi: "poi_a", y: null, offset: [2, -3] });
    expect(snapped.y).toBeCloseTo(12 * 0.01 - 17 * 0.02);
    const pos = resolver.resolve({ pos: [7, 9], src: "tool:test" });
    expect(pos.y).toBeCloseTo(7 * 0.01 - 9 * 0.02);
    expect(pos.source).toBe("pos");
    const explicit = resolver.resolve({ pos: [7, 9], src: "tool:test", y: 42 });
    expect(explicit.y).toBe(42);
  });

  it("fails explicitly for unknown or malformed places", () => {
    expect(() => resolver.resolve({ poi: "poi_missing" })).toThrow(/unknown POI/);
    expect(() => resolver.resolve({ entrance: "ent_missing" })).toThrow(/unknown entrance/);
    expect(() => resolver.resolve({ osm: "n/999" })).toThrow(/unknown OSM/);
    expect(() => resolver.resolve({ landmark: "lm_missing" })).toThrow(/unknown landmark/);
    expect(() => resolver.resolve({ landmark: "lm_tower", poi: "poi_a" } as PlaceRef))
      .toThrow(/exactly one/);
    expect(() => resolver.resolve({ offset: [1, 1] } as unknown as PlaceRef))
      .toThrow(/exactly one/);
    expect(() => resolver.resolve({ pos: [1, 2], src: "tool:x" })).not.toThrow();
    expect(() => resolver.resolve({ pos: [1] as unknown as [number, number], src: "tool:x" }))
      .toThrow(/\[x, z\]/);
    const noHeight = new PlaceResolver(createPlaceIndex({}));
    expect(() => noHeight.resolve({ pos: [1, 2], src: "tool:x" })).toThrow(/no ground height/);
    expect(noHeight.tryResolve({ poi: "none" })).toBeNull();
    // Landmark without a build reference or with an unknown OSM ref must fail.
    const bare = new PlaceResolver(createPlaceIndex({
      landmarks: [{ id: "lm_bare" }, { id: "lm_absent", ref: { osm: "w/404" } }],
    }));
    expect(() => bare.resolve({ landmark: "lm_bare" })).toThrow(/no place reference/);
    expect(() => bare.resolve({ landmark: "lm_absent" })).toThrow(/not in the build/);
  });

  it("prefers a POI over an entrance when both share the same OSM node", () => {
    const resolved = resolver.resolve({ osm: "n/10" });
    expect(resolved.source).toBe("poi");
    expect(resolved.x).toBe(10);
  });
});
