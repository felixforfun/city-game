import { describe, expect, it } from "vitest";

import {
  hudDamageLabel,
  hudDamagePercent,
  hudSpeedKmh,
} from "../src/vehicles/driving-hud";

describe("driving HUD formatting", () => {
  it("maps health to whole damage percent and clamps out-of-range input", () => {
    expect(hudDamagePercent(100)).toBe(0);
    expect(hudDamagePercent(64)).toBe(36);
    expect(hudDamagePercent(0)).toBe(100);
    expect(hudDamagePercent(-20)).toBe(100);
    expect(hudDamagePercent(180)).toBe(0);
    expect(hudDamagePercent(Number.NaN)).toBe(0);
  });

  it("labels damage tiers and drops unknown levels to OK", () => {
    expect(hudDamageLabel("ok")).toBe("OK");
    expect(hudDamageLabel("light_smoke")).toBe("DAMAGED");
    expect(hudDamageLabel("heavy_smoke")).toBe("CRITICAL");
    expect(hudDamageLabel("dead")).toBe("WRECKED");
    expect(hudDamageLabel("weird")).toBe("OK");
  });

  it("rounds speed and rejects negative/NaN values", () => {
    expect(hudSpeedKmh(42.6)).toBe(43);
    expect(hudSpeedKmh(-3)).toBe(0);
    expect(hudSpeedKmh(Number.NaN)).toBe(0);
  });
});
