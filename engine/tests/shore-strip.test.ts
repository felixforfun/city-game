import { describe, expect, it } from "vitest";
import * as THREE from "three";

import { buildShorelineStripGeometry } from "../src/world/water-layer";

function quadGrid(cols: number, rows: number, size: number): THREE.BufferGeometry {
  const positions: number[] = [];
  const indices: number[] = [];
  for (let r = 0; r <= rows; r++) {
    for (let c = 0; c <= cols; c++) {
      positions.push(c * size, 5, r * size);
    }
  }
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const a = r * (cols + 1) + c;
      const b = a + 1;
      const d = a + cols + 1;
      const e = d + 1;
      indices.push(a, d, b, b, d, e);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  g.setIndex(indices);
  return g;
}

describe("pale shoreline strip", () => {
  it("wraps only the outer boundary edges of a water mesh", () => {
    // 1x1 quad has 4 boundary edges, 2 triangles → no interior edge.
    const geo = buildShorelineStripGeometry([quadGrid(1, 1, 10)], 2, 0.05)!;
    const pos = geo.getAttribute("position");
    expect(pos.count).toBe(4 * 6);
    // 2x2 grid has 8 outer boundary edges and 4 interior edges that must
    // yield no ribbon triangles.
    const inner = buildShorelineStripGeometry([quadGrid(2, 2, 10)], 2, 0.05)!;
    expect(inner.getAttribute("position").count).toBe(8 * 6);
    // lift applied above water surface
    expect(pos.getY(0)).toBeCloseTo(5.05, 5);
    // negative control: interior-only geometry has no boundary
    const closed = new THREE.BufferGeometry();
    closed.setAttribute("position", new THREE.Float32BufferAttribute([
      0, 5, 0, 1, 5, 0, 0, 5, 1, 1, 5, 1,
    ], 3));
    closed.setIndex([0, 1, 2, 1, 3, 2]);
    // this is two triangles sharing the diagonal: the outer edges still exist
    expect(buildShorelineStripGeometry([closed], 2, 0.04)).not.toBeNull();
    expect(buildShorelineStripGeometry([], 2, 0.04)).toBeNull();
  });
});
