import { describe, expect, it } from "vitest";

import { nearestNamedStreet, type StreetGraph } from "../src/world/street-hud";

const graph: StreetGraph = {
  edges: [
    { name: "Harbour Lane", points: [[0, 0], [100, 0]] },
    { name: "Market Street", points: [[50, -20], [50, 40]] },
    { points: [[0, 5], [100, 5]] }, // unnamed service road
    { name: "  ", points: [[0, -30], [100, -30]] },
  ],
};

describe("street name lookup", () => {
  it("finds the nearest named edge and its distance", () => {
    const hit = nearestNamedStreet(10, 3, graph);
    expect(hit?.name).toBe("Harbour Lane");
    expect(hit?.distance).toBeCloseTo(3);
    const nearMarket = nearestNamedStreet(52, 10, graph);
    expect(nearMarket?.name).toBe("Market Street");
    expect(nearMarket?.distance).toBeCloseTo(2);
  });

  it("returns null beyond the distance cut-off or away from named edges", () => {
    expect(nearestNamedStreet(10, 60, graph, 25)).toBeNull();
    expect(nearestNamedStreet(10, 100, graph)).toBeNull();
  });

  it("ignores unnamed edges even when closer", () => {
    // 3 m from the unnamed service road, but 7 m from Harbour Lane
    const hit = nearestNamedStreet(10, 8, graph);
    expect(hit?.name).toBe("Harbour Lane");
    expect(hit?.distance).toBeCloseTo(8);
  });
});
