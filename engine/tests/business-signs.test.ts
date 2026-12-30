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
    expect(s.style).toBe("painted_board");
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

  it("accepts real-brand entries and colours only with the demo opt-in", () => {
    const raw = {
      demo_real_branding: true,
      businesses: [
        {
          poi: "poi_linked",
          name: "Real Brand",
          category: "clothes",
          sign_style: "fascia",
          fictional: false,
          sign_bg: "#cc1122",
          sign_fg: "#ffffff",
          sign_font: "sans",
        },
        { poi: "p2", name: "Bad Colour", category: "shop", fictional: false, sign_bg: "red" },
        { poi: "p3", name: "No Flag", category: "shop" },
      ],
    };
    const entries = parseBusinesses(raw);
    expect(entries).toHaveLength(2);
    expect(entries[0]!.fictional).toBe(false);
    expect(entries[0]!.sign_bg).toBe("#cc1122");
    expect(entries[0]!.sign_fg).toBe("#ffffff");
    expect(entries[0]!.sign_font).toBe("sans");
    expect(entries[0]!.sign_style).toBe("fascia");
    expect(entries[1]!.sign_style).toBe("painted_board");
    expect(entries[1]!.sign_bg).toBeUndefined();

    const placed = placeBusinessSigns(entries.slice(0, 1), meta);
    expect(placed).toHaveLength(1);
    expect(placed[0]!.sign_bg).toBe("#cc1122");
    expect(placed[0]!.sign_font).toBe("sans");

    // Same real-brand payload without the opt-in is rejected (negative control).
    expect(parseBusinesses({ businesses: [{ poi: "p1", name: "Real Brand", fictional: false }] })).toEqual([]);
  });

  it("builds flush fascia bands clamped to the shop bay with 2.7-3.2 m mounting", () => {
    const wide: SignMeta = {
      buildings: [{ id: "b", poi: "poi_linked", centroid: [0, 0],
        walls: [{ mid: [5, 0], dir: [0, 10], length: 10 }] }],
      pois: [{ id: "poi_linked", pos: [5.1, 4, 2] }],
    };
    const entries = parseBusinesses({ businesses: [{
      poi: "poi_linked", name: "Brezlwinkl am Markt", category: "bakery",
      fictional: true, sign_style: "fascia", sign_bg: "#112233", sign_fg: "#ffffff",
    }] });
    const out = placeBusinessSigns(entries, wide);
    expect(out).toHaveLength(1);
    const s = out[0]!;
    expect(s.style).toBe("fascia");
    expect(s.height).toBeGreaterThanOrEqual(0.55);
    expect(s.height).toBeLessThanOrEqual(0.75);
    expect(s.mountY).toBeGreaterThanOrEqual(2.7);
    expect(s.mountY).toBeLessThanOrEqual(3.2);
    expect(s.wallOffset).toBeLessThanOrEqual(0.08);
    expect(s.x).toBeCloseTo(5 + s.wallOffset, 4);
    expect(s.width).toBeLessThanOrEqual(4.2);
    // Narrow bay clamps the band to the available wall length.
    const narrow: SignMeta = {
      buildings: [{ id: "b", poi: "poi_linked", centroid: [0, 0],
        walls: [{ mid: [5, 0], dir: [0, 2.4], length: 2.4 }] }],
      pois: [{ id: "poi_linked", pos: [5.1, 4, 0] }],
    };
    const fit = placeBusinessSigns(entries, narrow)[0]!;
    expect(fit.width).toBeLessThanOrEqual(2.4);
    // Negative control: unknown style falls back to painted_board.
    const unknown = parseBusinesses({ businesses: [{
      poi: "poi_linked", name: "Unknown", category: "shop", fictional: true,
      sign_style: "neon_blimp",
    }] })[0]!;
    expect(unknown.sign_style).toBe("painted_board");
  });

  it("hangs double-sided signs with wall-tangent normal and >=2.4 m clearance", () => {
    const entries = parseBusinesses({ businesses: [{
      poi: "poi_linked", name: "Gilde", category: "pub", fictional: true,
      sign_style: "hanging",
    }] });
    const out = placeBusinessSigns(entries, meta);
    expect(out).toHaveLength(1);
    const s = out[0]!;
    expect(s.yaw).toBeCloseTo(Math.PI / 2 - Math.PI / 2, 4); // wall tangent +/- Z
    expect(s.doubleSided).toBe(true);
    expect(s.projection).toBeGreaterThanOrEqual(0.5);
    expect(s.projection).toBeLessThanOrEqual(0.8);
    expect(s.mountY - s.height / 2).toBeGreaterThanOrEqual(2.4);
    expect(Math.abs(s.x - s.anchorX)).toBeGreaterThan(0.3);
    expect(Math.abs(s.z - s.anchorZ)).toBeLessThan(1e-6);
  });

  it("gates menu cases to opted-in businesses and clamps 1.4-1.7 m mount", () => {
    const entries = parseBusinesses({ businesses: [{
      poi: "poi_linked", name: "Tageskarte", category: "cafe", fictional: true,
      sign_style: "menu_case",
    }] });
    const out = placeBusinessSigns(entries, meta);
    expect(out).toHaveLength(1);
    expect(out[0]!.mountY).toBeGreaterThanOrEqual(1.4);
    expect(out[0]!.mountY).toBeLessThanOrEqual(1.7);
    expect(out[0]!.width).toBeCloseTo(0.5, 4);
    // Negative: no menu_case entries means no menu cases, even with shops.
    const none = placeBusinessSigns(parseBusinesses({ businesses: [{
      poi: "poi_linked", name: "Stube", category: "restaurant", fictional: true,
    }] }), meta);
    expect(none.every((p) => p.style !== "menu_case")).toBe(true);
  });
});
