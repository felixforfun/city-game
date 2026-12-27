import { describe, expect, it } from "vitest";
import * as THREE from "three";

import { ShoreProximity } from "../src/world/shore";

function quadGeometry(): THREE.BufferGeometry {
  // Two triangles sharing the diagonal (0,0)-(10,10): only the outer
  // square edges are shoreline boundary edges.
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute([
    0, 0, 0,
    10, 0, 0,
    10, 0, 10,
    0, 0, 10,
  ], 3));
  geo.setIndex([0, 1, 2, 0, 2, 3]);
  return geo;
}

describe("shore proximity", () => {
  it("extracts only boundary edges from a triangle mesh", () => {
    const shore = new ShoreProximity({ near: 2, far: 20 });
    shore.addGeometry(quadGeometry());
    // 4 boundary edges sampled every 4 m; the shared diagonal is skipped.
    expect(shore.pointCount).toBe(16);
    expect(shore.proximityAt(0, 0)).toBe(1);
    expect(shore.proximityAt(5, 0)).toBe(1);
    expect(shore.proximityAt(5, 5)).toBeGreaterThan(0);
    expect(shore.proximityAt(5, 5)).toBeLessThan(1);
    expect(shore.proximityAt(100, 100)).toBe(0);
  });

  it("returns zero before any water geometry and ignores bad input", () => {
    const shore = new ShoreProximity();
    expect(shore.pointCount).toBe(0);
    expect(shore.proximityAt(0, 0)).toBe(0);
    shore.addPoint(Number.NaN, 0);
    shore.addPoint(0, Number.POSITIVE_INFINITY);
    expect(shore.pointCount).toBe(0);
    const empty = new THREE.BufferGeometry();
    shore.addGeometry(empty);
    expect(shore.pointCount).toBe(0);
  });

  it("handles non-indexed meshes and smooth falloff", () => {
    const shore = new ShoreProximity({ near: 1, far: 11, cell: 4 });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute([
      0, 0, 0, 3, 0, 0, 0, 0, 3,
    ], 3));
    shore.addGeometry(geo);
    expect(shore.pointCount).toBe(7);
    expect(shore.proximityAt(0, 0)).toBe(1);
    const mid = shore.proximityAt(0, 6);
    expect(mid).toBeGreaterThan(0);
    expect(mid).toBeLessThan(1);
    expect(shore.proximityAt(0, 20)).toBe(0);
    expect(shore.proximityAt(Number.NaN, 0)).toBe(0);
  });
});
