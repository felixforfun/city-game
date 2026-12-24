import { describe, expect, it } from "vitest";
import vectors from "../../tests/vectors.json";
import {
  chunkOf,
  fnv1a32,
  frameFromUTM,
  headingToYaw,
  mulberry32,
  seeded,
  utmFromFrame,
} from "../src/core/helpers";

describe("shared helper vectors (tests/vectors.json)", () => {
  it("fnv1a32", () => {
    for (const c of vectors.fnv1a32) {
      expect(fnv1a32(c.input)).toBe(c.output);
    }
  });

  it("mulberry32", () => {
    for (const c of vectors.mulberry32) {
      const rng = mulberry32(c.seed);
      for (const value of c.values) {
        expect(rng()).toBeCloseTo(value, 12);
      }
    }
  });

  it("seeded", () => {
    for (const c of vectors.seeded) {
      const rng = seeded(c.seed, c.id);
      for (const value of c.values) {
        expect(rng()).toBeCloseTo(value, 12);
      }
    }
  });

  it("headingToYaw", () => {
    for (const c of vectors.headingToYaw) {
      expect(headingToYaw(c.input)).toBeCloseTo(c.output, 12);
    }
  });

  it("frameFromUTM and utmFromFrame", () => {
    for (const c of vectors.frameFromUTM) {
      const [x, y, z] = frameFromUTM(c.e, c.n, c.h, c.frame);
      expect(x).toBeCloseTo(c.x, 6);
      expect(y).toBeCloseTo(c.y, 9);
      expect(z).toBeCloseTo(c.z, 6);

      const [e, n, h] = utmFromFrame(x, y, z, c.frame);
      expect(e).toBeCloseTo(c.e, 5);
      expect(n).toBeCloseTo(c.n, 5);
      expect(h).toBeCloseTo(c.h, 9);
    }
  });

  it("chunkOf", () => {
    for (const c of vectors.chunkOf) {
      expect(chunkOf(c.x, c.z, c.s)).toBe(c.id);
    }
  });
});
