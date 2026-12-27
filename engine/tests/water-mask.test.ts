import { describe, expect, it } from "vitest";
import * as THREE from "three";

import { WaterMask } from "../src/world/water-mask";

function triGeometry(tris: number[][][], offsetX = 0): THREE.BufferGeometry {
  const positions: number[] = [];
  for (const tri of tris) {
    for (const pt of tri) positions.push(pt[0]! + offsetX, 0, pt[1]!);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  return g;
}

describe("water mask", () => {
  it("detects points inside baked water triangles and rejects land", () => {
    const mask = new WaterMask();
    mask.addGeometry(triGeometry([[[0, 0], [40, 0], [40, 40]], [[0, 0], [40, 40], [0, 40]]]));
    expect(mask.triangleCount).toBe(2);
    expect(mask.contains(20, 20)).toBe(true);
    expect(mask.contains(39.5, 1)).toBe(true);
    // negative controls: land points and points just outside the square
    expect(mask.contains(-1, 20)).toBe(false);
    expect(mask.contains(20, 41)).toBe(false);
    expect(mask.contains(Number.NaN, 3)).toBe(false);
    expect(mask.containsNear(-0.1, 20, 0.35)).toBe(true);
    expect(mask.containsNear(-2, 20, 0.35)).toBe(false);
  });

  it("handles large triangles stored outside the spatial grid", () => {
    const mask = new WaterMask();
    // 1000 m triangle exceeds the grid-bucket limit
    mask.addGeometry(triGeometry([[[0, 0], [1000, 0], [0, 1000]]]));
    expect(mask.contains(100, 100)).toBe(true);
    expect(mask.contains(600, 600)).toBe(false);
  });

  it("queries thousands of huge shoreline triangles without scanning them all", () => {
    const mask = new WaterMask();
    // Model a lake mesh with many large overlapping-bbox triangles plus one
    // real water corner triangle. A linear scan of the huge set froze the
    // pedestrian bootstrap for minutes in the real Lindau build.
    const huge: number[][][] = [];
    for (let i = 0; i < 4000; i++) {
      const x = -2000 + (i % 5) * 100;
      huge.push([[x, 500], [x + 1800, 500], [x, 2600]]);
    }
    huge.push([[100, 100], [140, 100], [100, 140]]);
    mask.addGeometry(triGeometry(huge));
    expect(mask.contains(110, 110)).toBe(true);
    expect(mask.contains(-50, -50)).toBe(false);
    const started = performance.now();
    let hits = 0;
    for (let i = 0; i < 8000; i++) {
      const x = -300 + (i % 61) * 7;
      const z = -200 + (i % 53) * 6;
      if (mask.containsNear(x, z, 0.35)) hits++;
    }
    expect(performance.now() - started).toBeLessThan(3000);
    expect(hits).toBeGreaterThan(0);
  });

  it("ignores empty/malformed geometry", () => {
    const mask = new WaterMask();
    mask.addGeometry(new THREE.BufferGeometry());
    expect(mask.triangleCount).toBe(0);
    expect(mask.contains(0, 0)).toBe(false);
  });
});
