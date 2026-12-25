import { describe, expect, it } from "vitest";

import {
  buildTerrainGeometry,
  decodeTerrain,
  GROUND_CLASSES,
  groundUvFor,
} from "../src/world/terrain";
import { tileOrigin } from "../src/world/ground-atlas";

describe("decodeTerrain (A2.3)", () => {
  it("maps u16 values through min + value*scale", () => {
    const meta = { step: 1, n: 1, min: -12.4, scale: 0.01 };
    const buf = new ArrayBuffer(8);
    const dv = new DataView(buf);
    dv.setUint16(0, 0, true);
    dv.setUint16(2, 1000, true);
    const h = decodeTerrain(buf, meta);
    expect(h[0]).toBeCloseTo(-12.4);
    expect(h[1]).toBeCloseTo(-12.4 + 10);
  });

  it("rejects truncated terrain.bin", () => {
    expect(() => decodeTerrain(new ArrayBuffer(2), { step: 1, n: 2, min: 0, scale: 1 }))
      .toThrow(/too small/);
  });
});

describe("buildTerrainGeometry (A2.3)", () => {
  const meta = { step: 2, n: 2, min: 0, scale: 1 };
  const heights = new Float32Array([1, 2, 3, 4, 5, 6, 7, 8, 9]);
  const geo = buildTerrainGeometry(heights, meta, 4, 100, 200);

  it("grid spans (x0..x0+size, z0..z0+size) with heights", () => {
    const pos = geo.getAttribute("position");
    expect(pos.count).toBe(9 + 12); // 3x3 grid + 3 skirt verts per edge
    // first vertex is the north-west corner
    expect(pos.getX(0)).toBe(100);
    expect(pos.getY(0)).toBe(1);
    expect(pos.getZ(0)).toBe(200);
    // last grid vertex is the south-east corner
    expect(pos.getX(8)).toBe(104);
    expect(pos.getY(8)).toBe(9);
    expect(pos.getZ(8)).toBe(204);
  });

  it("skirt verts mirror their edge vertex 2 m lower", () => {
    const pos = geo.getAttribute("position");
    for (let k = 9; k < pos.count; k++) {
      let found = false;
      for (let j = 0; j < 9 && !found; j++) {
        if (pos.getX(j) === pos.getX(k) && pos.getZ(j) === pos.getZ(k)) {
          expect(pos.getY(k)).toBeCloseTo(pos.getY(j) - 2);
          found = true;
        }
      }
      expect(found).toBe(true); // every skirt vert sits under an edge vert
    }
  });

  it("normals point up for a flat-ish grid", () => {
    const nor = geo.getAttribute("normal");
    expect(nor.getY(0)).toBeGreaterThan(0.5);
  });

  it("uv is local 0..1 across the chunk", () => {
    const uv = geo.getAttribute("uv");
    expect(uv.getX(8)).toBe(1);
    expect(uv.getY(8)).toBe(1);
    expect(uv.getX(0)).toBe(0);
    expect(uv.getY(0)).toBe(0);
  });

  it("all attributes cover every indexed vertex (ANGLE draw validity)", () => {
    // Live bug: the normal buffer covered only the grid vertices, not the
    // skirt verts, so ANGLE rejected every terrain draw with
    // GL_INVALID_OPERATION "vertex buffer is not big enough" and the
    // ground vanished on real GPUs (software renderers tolerated it).
    const pos = geo.getAttribute("position");
    const nor = geo.getAttribute("normal");
    const uv = geo.getAttribute("uv");
    expect(nor.count).toBe(pos.count);
    expect(uv.count).toBe(pos.count);
    const idx = geo.getIndex()!;
    let max = 0;
    for (let i = 0; i < idx.count; i++) max = Math.max(max, idx.getX(i));
    expect(max).toBeLessThan(pos.count);
    // negative control: the old code produced normal.count == 9 < 21 here.
  });
});

describe("ground class table (A1.9 contract)", () => {
  it("has exactly the 13 card classes", () => {
    expect(GROUND_CLASSES.length).toBe(13);
    expect(GROUND_CLASSES[0]).toBe("soil");
    expect(GROUND_CLASSES[7]).toBe("plaza");
    expect(GROUND_CLASSES[9]).toBe("lakebed");
  });

  it("atlas tiles map 4 per row", () => {
    expect(tileOrigin(0)).toEqual([0, 0]);
    expect(tileOrigin(3)).toEqual([3, 0]);
    expect(tileOrigin(8)).toEqual([0, 2]);
    expect(tileOrigin(12)).toEqual([0, 3]);
  });
});

describe("groundUvFor", () => {
  it("maps world metres to chunk-local 0..1", () => {
    const [u, v] = groundUvFor(150, -350, 0, -500, 250);
    expect(u).toBeCloseTo(0.6);
    expect(v).toBeCloseTo(0.6);
  });
});
