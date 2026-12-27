import { describe, expect, it } from "vitest";

import {
  parseBusinesses,
  placeBusinessSigns,
  type SignMeta,
} from "../src/world/business-signs";

const meta: SignMeta = {
  buildings: [{
    id: "b1",
    poi: "poi_linked",
    centroid: [0, 0],
    walls: [{ mid: [5, 0], dir: [0, 10], length: 10 }],
  }],
  pois: [
    { id: "poi_linked", pos: [5.1, 4, 2] },
    { id: "poi_near", pos: [5.2, 4, -3] },
    { id: "poi_far", pos: [30, 4, 30] },
  ],
};

describe("business signs", () => {
  it("parses fictional businesses and drops malformed/real-brand entries", () => {
    const entries = parseBusinesses({
      businesses: [
        { poi: "p1", name: "Brezlwinkl", category: "bakery", fictional: true },
        { poi: "p2", name: "Real Corp", category: "shop", fictional: false }, // negative
        { poi: "p3", name: "", category: "cafe", fictional: true },
        null,
      ],
    });
    expect(entries).toHaveLength(1);
    expect(entries[0]!.sign_style).toBe("painted_board");
    expect(parseBusinesses(null)).toEqual([]);
  });

  it("anchors signs on the outward-facing wall and clamps along the wall", () => {
    const businesses = parseBusinesses({
      businesses: [
        { poi: "poi_linked", name: "Stube am Markt", category: "restaurant", fictional: true },
      ],
    });
    const out = placeBusinessSigns(businesses, meta);
    expect(out).toHaveLength(1);
    const s = out[0]!;
    // Wall lies at x=5 running along z; outward normal points +x.
    expect(s.x).toBeCloseTo(5.2, 4);
    expect(s.z).toBeCloseTo(2, 4);
    expect(s.yaw).toBeCloseTo(Math.PI / 2, 4);
    expect(s.width).toBeLessThanOrEqual(3.6);
  });

  it("snaps unlinked shop POIs within 5 m of a facade and ignores distant ones", () => {
    const near = placeBusinessSigns(
      parseBusinesses({ businesses: [{ poi: "poi_near", name: "Café Ufer", category: "cafe", fictional: true }] }),
      meta,
    );
    expect(near).toHaveLength(1);
    expect(near[0]!.z).toBeCloseTo(-3, 4);
    const far = placeBusinessSigns(
      parseBusinesses({ businesses: [{ poi: "poi_far", name: "Lost Shop", category: "shop", fictional: true }] }),
      meta,
    );
    expect(far).toEqual([]);
  });
});
