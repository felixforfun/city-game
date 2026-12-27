import { describe, expect, it } from "vitest";

import { resolveWorldSpawn } from "../src/world/spawn";

const world = {
  default_spawn: "sp_hotel",
  default_vehicle_spot: "vs_hotel",
  spawns: [
    {
      id: "sp_hotel",
      place: { pos: [-189.2, 232.0], src: "tool:test" },
      heading_deg: 307.4,
    },
    {
      id: "sp_other",
      place: { pos: [-100, 20], src: "tool:test" },
      heading_deg: 90,
    },
    {
      id: "sp_poi",
      place: { poi: "poi_osm_n1" },
      heading_deg: 0,
    },
  ],
  vehicle_spots: [
    {
      id: "vs_hotel",
      place: { pos: [-191.0, 233.2], src: "tool:test" },
      heading_deg: 312.4,
      vehicle: "car_compact",
    },
  ],
};

describe("world start spawn", () => {
  it("resolves the default spawn and its car spot", () => {
    const plan = resolveWorldSpawn(world);
    expect(plan.spawnId).toBe("sp_hotel");
    expect(plan.player).toEqual({ x: -189.2, z: 232.0, headingDeg: 307.4 });
    expect(plan.vehicle).toEqual({ x: -191.0, z: 233.2, headingDeg: 312.4 });
  });

  it("applies place offsets and normalises headings", () => {
    const plan = resolveWorldSpawn({
      default_spawn: "sp_a",
      spawns: [
        {
          id: "sp_a",
          place: { pos: [10, 20], offset: [2, -3], src: "tool:test" },
          heading_deg: -45,
        },
      ],
    });
    expect(plan.player).toEqual({ x: 12, z: 17, headingDeg: 315 });
  });

  it("honours ?spawn=<id> without attaching the default car", () => {
    const plan = resolveWorldSpawn(world, "sp_other");
    expect(plan.spawnId).toBe("sp_other");
    expect(plan.player?.x).toBe(-100);
    expect(plan.vehicle).toBeNull();
  });

  it("negative controls: unknown ids and non-pos places resolve to null", () => {
    expect(resolveWorldSpawn(world, "sp_missing").player).toBeNull();
    expect(resolveWorldSpawn(world, "sp_poi").player).toBeNull();
    expect(resolveWorldSpawn({ default_spawn: "sp_bad", spawns: [
      { id: "sp_bad", place: { pos: [1, "x"], src: "tool:test" }, heading_deg: 0 },
    ] }).player).toBeNull();
    expect(resolveWorldSpawn(null).player).toBeNull();
  });
});
