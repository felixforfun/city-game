import { describe, expect, it } from "vitest";
import { summarizeFrameDeltas } from "../src/debug/bench-overlay";

describe("summarizeFrameDeltas", () => {
  it("returns null until enough samples exist", () => {
    expect(summarizeFrameDeltas(Array.from({ length: 39 }, () => 16))).toBeNull();
  });

  it("computes fps and percentiles from frame deltas", () => {
    const deltas = Array.from({ length: 100 }, (_, i) => (i >= 94 ? 50 : 16));
    const stats = summarizeFrameDeltas(deltas);
    expect(stats).not.toBeNull();
    expect(stats?.samples).toBe(100);
    expect(stats?.fps).toBeGreaterThan(50);
    expect(stats?.p50).toBe(16);
    expect(stats?.p95).toBeGreaterThanOrEqual(50);
    expect(stats?.max).toBe(50);
  });
});
