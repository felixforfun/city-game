import { describe, expect, it } from "vitest";

import { livelinessAt, parseLiveliness } from "../src/life/liveliness";
import { PedestrianSim } from "../src/life/pedestrian-sim";

const raw = {
  hotspots: [
    {
      id: "h1",
      pos: [10, 10],
      radius_m: 20,
      crowd: 3,
      ambience: "harbor",
      performers: [
        { id: "p1", kind: "living_statue", pos: [11, 11], heading_deg: 90, prop: "plinth" },
        { id: "p2", kind: "musician", pos: [12, 12], prop: "guitar" },
        { id: "p3", kind: "painter", pos: [13, 13], prop: "easel" },
      ],
    },
  ],
};

describe("liveliness parser", () => {
  it("parses hotspots, performers and defaults", () => {
    const spots = parseLiveliness(raw);
    expect(spots).toHaveLength(1);
    const h = spots[0]!;
    expect(h.crowd).toBe(3);
    expect(h.ambience).toBe("harbor");
    expect(h.performers.map((p) => p.kind)).toEqual([
      "living_statue", "musician", "painter",
    ]);
    expect(h.performers[0]!.heading).toBeCloseTo(Math.PI / 2, 6);
    expect(h.performers[1]!.prop).toBe("guitar");
    expect(h.performers[1]!.heading).toBe(0);
  });

  it("drops malformed hotspots and performers", () => {
    const spots = parseLiveliness({
      hotspots: [
        null,
        { id: "bad", pos: ["x", 1], radius_m: 10 },
        { id: "bad2", pos: [0, 0], radius_m: 0 },
        {
          id: "ok",
          pos: [1, 2],
          radius_m: 5,
          crowd: -4,
          ambience: "space",
          performers: [
            { id: "x", kind: "dancer", pos: [1, 2] },
            { id: "y", kind: "musician", pos: [1, 2], prop: "tuba" },
          ],
        },
      ],
    });
    expect(spots).toHaveLength(1);
    const h = spots[0]!;
    expect(h.crowd).toBe(0);
    expect(h.ambience).toBeUndefined();
    expect(h.performers).toHaveLength(1);
    expect(h.performers[0]!.prop).toBe("none");
    expect(parseLiveliness(null)).toEqual([]);
    expect(parseLiveliness({ hotspots: "nope" })).toEqual([]);
  });

  it("falls off from hotspot centre and is zero far away", () => {
    const spots = parseLiveliness(raw);
    expect(livelinessAt(spots, 10, 10)).toBeCloseTo(1, 6);
    const near = livelinessAt(spots, 20, 10);
    expect(near).toBeGreaterThan(0);
    expect(near).toBeLessThan(1);
    expect(livelinessAt(spots, 500, 500)).toBe(0);
    expect(livelinessAt([], 10, 10)).toBe(0);
  });
});

describe("hotspot crowd spawn", () => {
  const graph = {
    edges: [],
    nodes: [],
  } as unknown as ConstructorParameters<typeof PedestrianSim>[0];
  const bounds = { minX: -100, maxX: 100, minZ: -100, maxZ: 100 };

  it("adds tourists and stationary performers with roles", () => {
    const spots = parseLiveliness(raw);
    const without = new PedestrianSim(graph, { bounds, count: 0, seed: 4 });
    const withSpots = new PedestrianSim(graph, {
      bounds, count: 0, seed: 4, hotspots: spots,
    });
    expect(without.snapshotPedestrians()).toHaveLength(0);
    const list = withSpots.snapshotPedestrians();
    // 3 performers + 3 tourists
    expect(list).toHaveLength(6);
    expect(list.map((p) => p.role)).toEqual([
      "living_statue", "musician", "painter", "tourist", "tourist", "tourist",
    ]);
    const statue = list[0]!;
    expect(statue.speed).toBe(0);
    expect(statue.yOffset ?? 0).toBeGreaterThan(0.2);
    const before = list.slice(3).map((p) => [p.x, p.z]);
    for (let i = 0; i < 40; i++) withSpots.update(0.05);
    const after = withSpots.snapshotPedestrians().slice(3);
    const moved = after.some((p, i) =>
      Math.hypot(p.x - before[i]![0]!, p.z - before[i]![1]!) > 0.5);
    expect(moved).toBe(true);
    for (const p of after) {
      expect(Math.hypot(p.x - 10, p.z - 10)).toBeLessThan(35);
    }
  });

  it("spreads tourists along walkable paths inside a hotspot", () => {
    const pathGraph = {
      edges: [{
        a: "a", b: "b", class: "pedestrian", length: 80,
        points: [[-40, 0], [40, 0]],
      }],
      nodes: {},
    } as unknown as ConstructorParameters<typeof PedestrianSim>[0];
    const spots = parseLiveliness({
      hotspots: [{
        id: "prom", pos: [0, 0], radius_m: 35, crowd: 12, ambience: "harbor",
        performers: [],
      }],
    });
    const sim = new PedestrianSim(pathGraph, {
      bounds, count: 0, seed: 7, hotspots: spots, minComponentLength: 0,
    });
    const tourists = sim.snapshotPedestrians();
    expect(tourists).toHaveLength(12);
    // Every tourist sits on the path (within the small lateral jitter) and
    // the group spans a wide stretch of it rather than one 20 m disk.
    for (const p of tourists) expect(Math.abs(p.z)).toBeLessThan(1.0);
    const xs = tourists.map((p) => p.x);
    expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(30);
    for (let i = 0; i < 80; i++) sim.update(0.05);
    for (const p of sim.snapshotPedestrians()) {
      expect(Math.abs(p.z)).toBeLessThan(1.0);
      expect(Math.abs(p.x)).toBeLessThan(36);
    }
  });
});
