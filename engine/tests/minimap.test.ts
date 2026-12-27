import { describe, expect, it } from "vitest";

import {
  minimapArrowAngle,
  minimapVisibleTiles,
  selectMinimapZoom,
} from "../src/world/minimap";

describe("minimap helpers", () => {
  it("picks a tight zoom on foot and a wider zoom at speed", () => {
    expect(selectMinimapZoom(0, [0, 1, 2, 3], [4, 2, 1, 0.5])).toEqual({
      zoom: 3, mpp: 0.5,
    });
    expect(selectMinimapZoom(14, [0, 1, 2, 3], [4, 2, 1, 0.5])).toEqual({
      zoom: 1, mpp: 2,
    });
    expect(selectMinimapZoom(Number.NaN, [0, 1], [4, 2])).toEqual({
      zoom: 1, mpp: 2,
    });
    expect(selectMinimapZoom(0, [], [])).toEqual({ zoom: 0, mpp: 1 });
  });

  it("returns only visible tiles centred on the target", () => {
    const tiles = minimapVisibleTiles(0, 0, 1, 256);
    // centre sits exactly on the corner of four 256 m tiles
    expect(tiles.map((t) => [t.tx, t.ty]).sort()).toEqual([
      [-1, -1], [-1, 0], [0, -1], [0, 0],
    ]);
    const west = tiles.find((t) => t.tx === -1 && t.ty === -1)!;
    expect(west.px).toBe(-128);
    expect(west.py).toBe(-128);
    expect(minimapVisibleTiles(0, 0, 0)).toEqual([]);
    expect(minimapVisibleTiles(Number.NaN, 0, 1)).toEqual([]);
  });

  it("maps headings onto clockwise arrow rotation", () => {
    expect(minimapArrowAngle(0, -1)).toBeCloseTo(0, 6); // north = up
    expect(minimapArrowAngle(1, 0)).toBeCloseTo(Math.PI / 2, 6); // east = right
    expect(minimapArrowAngle(0, 1)).toBeCloseTo(Math.PI, 6); // south = down
    expect(minimapArrowAngle(-1, 0)).toBeCloseTo(-Math.PI / 2, 6);
    expect(minimapArrowAngle(0, 0)).toBe(0);
    expect(minimapArrowAngle(Number.NaN, 1)).toBe(0);
  });
});
