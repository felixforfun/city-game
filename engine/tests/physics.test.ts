import { describe, expect, it } from "vitest";
import { createPhysicsDemo } from "../src/physics/init";

describe("Rapier physics demo", () => {
  it("drops a box onto the ground plane and lets it settle", async () => {
    const demo = await createPhysicsDemo();
    const startY = demo.boxBody.translation().y;
    expect(startY).toBeGreaterThan(1);

    for (let i = 0; i < 360; i += 1) demo.step();

    const end = demo.boxBody.translation();
    expect(end.y).toBeLessThan(startY);
    // box half-height is 0.3; ground plane top is at y = 0
    expect(end.y).toBeGreaterThan(0.25);
    expect(end.y).toBeLessThan(0.35);
    expect(Math.abs(demo.boxBody.linvel().y)).toBeLessThan(0.1);
  });
});
