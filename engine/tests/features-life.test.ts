import { describe, expect, it } from "vitest";
import * as THREE from "three";

import { AmbientLife } from "../src/life/ambient-life";
import {
  characterVariantFor,
  createCarModelRenderer,
  createPedCharacterRenderer,
  specialCharacterPedIndex,
} from "../src/life/life-model-renderer";
import {
  CAR_MODEL_URLS,
  CHARACTER_SCALE,
  CHARACTER_URLS,
  KRAMPUS_URL,
  loadCarGeometries,
  loadCharacterTemplates,
  loadCharacterTemplate,
  normalizeCharacterClips,
} from "../src/life/models";
import { parseLiveliness } from "../src/life/liveliness";
import { PedestrianSim } from "../src/life/pedestrian-sim";
import { TrafficSim } from "../src/life/traffic-sim";
import type { RoadGraph } from "../src/life/road-network";
import {
  NATURAL_RUN_SPEED,
  NATURAL_WALK_SPEED,
  PlayerAvatar,
  avatarClipTimeScale,
  selectAvatarClip,
} from "../src/player/avatar";
import {
  RUN_SPEED, WALK_SPEED, groundSpeedFromDisplacement,
} from "../src/world/character-controller";
import {
  parkedSpawnDrop,
  parkedSpotHash,
  PARKED_SPAWN_CLEARANCE,
} from "../src/vehicles/parked-cars";
import { loadPlayerCarScene } from "../src/vehicles/driving";
import { getVehicleDef, PARKED_CAR_MIX, pickParkedCarType } from "../src/vehicles/vehicle-catalog";
import { vehicleModelDropY } from "../src/vehicles/vehicle-def";

function loopGraph(size = 100): RoadGraph {
  return {
    edges: [
      { a: 1, b: 2, way: "w/1", class: "residential", car: true, length: size, maxspeed: 30, oneway: false, layer: 0, elev: "ground", points: [[0, 0], [size, 0]] },
      { a: 2, b: 3, way: "w/2", class: "residential", car: true, length: size, maxspeed: 30, oneway: false, layer: 0, elev: "ground", points: [[size, 0], [size, size]] },
      { a: 3, b: 4, way: "w/3", class: "residential", car: true, length: size, maxspeed: 30, oneway: false, layer: 0, elev: "ground", points: [[size, size], [0, size]] },
      { a: 4, b: 1, way: "w/4", class: "residential", car: true, length: size, maxspeed: 30, oneway: false, layer: 0, elev: "ground", points: [[0, size], [0, 0]] },
    ],
  };
}

const BOUNDS = { minX: -10, maxX: 110, minZ: -10, maxZ: 110 };

function runCars(hazardsAt?: (x: number, z: number, tx: number, tz: number) => Array<{ x: number; z: number; radius: number }>) {
  const sim = new TrafficSim(loopGraph(), { bounds: BOUNDS, count: 1, seed: 4, minComponentLength: 0 });
  for (let i = 0; i < 30; i++) sim.update(0.05);
  const car = sim.snapshotCars()[0]!;
  const hazards = hazardsAt ? hazardsAt(car.x, car.z, car.tx, car.tz) : [];
  for (let i = 0; i < 60; i++) sim.update(0.05, hazards);
  return sim.snapshotCars()[0]!;
}

describe("player avatar", () => {
  it("selects clips from speed and grounded state", () => {
    expect(selectAvatarClip({ speed: 0, grounded: true, running: false })).toBe("idle");
    expect(selectAvatarClip({ speed: 2, grounded: true, running: false })).toBe("walk");
    expect(selectAvatarClip({ speed: 6, grounded: true, running: false })).toBe("run");
    expect(selectAvatarClip({ speed: 0, grounded: false, running: false })).toBe("jump");
    // negative controls: bad speeds never produce NaN behaviour
    expect(selectAvatarClip({ speed: Number.NaN, grounded: true, running: false })).toBe("idle");
    expect(selectAvatarClip({ speed: -3, grounded: true, running: false })).toBe("idle");
  });

  it("matches walk/run playback rate to ground speed so feet don't slide", () => {
    // Foot speed scales linearly with timeScale: at the controller's actual
    // ground speeds the stride speed equals the travel speed.
    expect(avatarClipTimeScale("walk", WALK_SPEED) * NATURAL_WALK_SPEED)
      .toBeCloseTo(WALK_SPEED, 5);
    expect(avatarClipTimeScale("run", RUN_SPEED) * NATURAL_RUN_SPEED)
      .toBeCloseTo(RUN_SPEED, 5);
    // The natural speeds sit in a realistic human range.
    expect(NATURAL_WALK_SPEED).toBeGreaterThan(0.9);
    expect(NATURAL_WALK_SPEED).toBeLessThan(1.5);
    expect(NATURAL_RUN_SPEED).toBeGreaterThan(3.2);
    expect(NATURAL_RUN_SPEED).toBeLessThan(4.6);
    // Negative controls: bad input stays finite and in a sane clamp band.
    expect(avatarClipTimeScale("walk", Number.NaN)).toBe(0.55);
    expect(avatarClipTimeScale("run", -2)).toBe(0.55);
    expect(avatarClipTimeScale("idle", 9)).toBe(1);
  });

  it("derives stable avatar speed from fixed-step displacement, not frame gaps", () => {
    const stepDt = 1 / 60;
    expect(groundSpeedFromDisplacement(0, -WALK_SPEED * stepDt, stepDt))
      .toBeCloseTo(WALK_SPEED, 5);
    // Negative controls: no movement, zero dt and teleports read as idle.
    expect(groundSpeedFromDisplacement(0, 0, stepDt)).toBe(0);
    expect(groundSpeedFromDisplacement(0.1, 0, 0)).toBe(0);
    expect(groundSpeedFromDisplacement(50, 0, stepDt)).toBe(0);
  });

  it("varies parked car type and occupancy with the session seed", () => {
    // Same spot/seed is stable; different seeds hash independently.
    expect(parkedSpotHash(12.3, -45.6, 2, 99, 1))
      .toBe(parkedSpotHash(12.3, -45.6, 2, 99, 1));
    const types = new Set<string>();
    for (let seed = 1; seed <= 40; seed++) {
      types.add(pickParkedCarType(parkedSpotHash(12.3, -45.6, 2, seed, 1)));
    }
    expect(types.size).toBeGreaterThan(1);
    const occupancy = new Set<boolean>();
    for (let seed = 1; seed <= 40; seed++) {
      occupancy.add((parkedSpotHash(12.3, -45.6, 0, seed, 2) % 1000) < 450);
    }
    expect(occupancy.size).toBe(2);
    // Negative control: different spots at the same seed are not identical.
    expect(parkedSpotHash(12.3, -45.6, 2, 7, 1))
      .not.toBe(parkedSpotHash(13.3, -45.6, 2, 7, 1));
  });

  it("includes Cybertruck and Golf GTI in the parked-car mix", () => {
    const ids = PARKED_CAR_MIX.map((e) => e.id);
    expect(ids).toContain("cybertruck");
    expect(ids).toContain("classic_car");
    for (const entry of PARKED_CAR_MIX) {
      expect(entry.weight).toBeGreaterThan(0);
      expect(getVehicleDef(entry.id).model).toBeTruthy();
    }
    const seen = new Set<string>();
    for (let seed = 1; seed <= 400; seed++) seen.add(pickParkedCarType(seed * 7919));
    for (const id of ids) expect(seen.has(id)).toBe(true);
  });

  it("seats car visuals and parked spawns on their suspension sag", () => {
    for (const { id } of PARKED_CAR_MIX) {
      const def = getVehicleDef(id);
      expect(def.wheels.staticSagM).toBeGreaterThan(0);
      expect(def.wheels.staticSagM).toBeLessThan(def.wheels.suspensionRestLength);
      const drop = vehicleModelDropY(def);
      const rest = -(def.wheels.suspensionRestLength + def.wheels.radius);
      expect(drop).toBeGreaterThan(rest); // model ground raised out of the road
      expect(drop).toBeCloseTo(rest + def.wheels.staticSagM!, 6);
      expect(parkedSpawnDrop(id)).toBeCloseTo(
        def.wheels.suspensionRestLength + def.wheels.radius + PARKED_SPAWN_CLEARANCE, 6);
    }
    // Negative control: a definition without sag uses its full rest height.
    const plain = getVehicleDef("bus");
    expect(vehicleModelDropY(plain)).toBeCloseTo(
      -(plain.wheels.suspensionRestLength + plain.wheels.radius), 6);
  });

  it("seats car GLB tyres at dropY even when the source mesh extends below its origin", async () => {
    const scene = new THREE.Group();
    // Source cars have wheel treads at negative y relative to the model origin.
    const geo = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.214, 0);
    scene.add(new THREE.Mesh(geo, new THREE.MeshStandardMaterial()));
    const loader = { loadAsync: async () => ({ scene, animations: [] }) };
    const seated = await loadPlayerCarScene(loader as never, "test.glb", -0.545);
    expect(seated).not.toBeNull();
    seated!.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(seated!);
    expect(box.min.y).toBeCloseTo(-0.545, 4);
    // Negative control: a failed load resolves null (placeholder stays).
    const failed = await loadPlayerCarScene(
      { loadAsync: async () => { throw new Error("offline"); } } as never,
      "missing.glb", -0.545,
    );
    expect(failed).toBeNull();
  });

  it("falls back to a capsule until a character template arrives", () => {
    const avatar = new PlayerAvatar();
    expect(avatar.loaded).toBe(false);
    expect(avatar.root.getObjectByName("player-avatar-fallback")).toBeTruthy();
    avatar.update(0.016, {
      x: 3, yFeet: -1, z: 2, speed: 0, moveX: 0, moveZ: 0,
      grounded: true, running: false, visible: true,
    });
    expect(avatar.root.visible).toBe(true);
    expect(avatar.root.position.x).toBe(3);
    expect(avatar.root.position.y).toBe(-1);
    expect(avatar.clip).toBeNull();
    avatar.dispose();
  });

  it("plays idle/walk/run/jump clips and hides when asked", () => {
    const clip = (name: string) => new THREE.AnimationClip(name, 1, []);
    const template = {
      scene: new THREE.Group(),
      animations: [clip("Idle"), clip("Walk"), clip("Run"), clip("Jump")],
    };
    const avatar = new PlayerAvatar({ template });
    expect(avatar.loaded).toBe(true);
    expect(avatar.clip).toBe("idle");
    const base = {
      x: 0, yFeet: 0, z: 0, speed: 0, moveX: 0, moveZ: 1,
      grounded: true, running: false, visible: true,
    };
    avatar.update(0.016, { ...base, speed: 2 });
    expect(avatar.clip).toBe("walk");
    avatar.update(0.016, { ...base, speed: 6 });
    expect(avatar.clip).toBe("run");
    avatar.update(0.016, { ...base, grounded: false, speed: 0 });
    expect(avatar.clip).toBe("jump");
    avatar.update(0.016, { ...base, visible: false });
    expect(avatar.isVisible).toBe(false);
    // Initial facing: point away from the follow camera without moving.
    avatar.face(0, -1);
    expect(avatar.root.children[0]!.rotation.y).toBeCloseTo(Math.PI, 5);
    avatar.face(0, 0);
    expect(avatar.root.children[0]!.rotation.y).toBeCloseTo(Math.PI, 5);
    avatar.dispose();
  });

  it("derives a one-shot jump clip when the model ships Walk/Run only", () => {
    const clip = (name: string) => new THREE.AnimationClip(name, 1, []);
    const avatar = new PlayerAvatar({
      template: {
        scene: new THREE.Group(),
        animations: [clip("Idle"), clip("Walk"), clip("Run")],
      },
    });
    const base = {
      x: 0, yFeet: 0, z: 0, speed: 0, moveX: 0, moveZ: 1,
      grounded: true, running: false, visible: true,
    };
    avatar.update(0.016, base);
    expect(avatar.clip).toBe("idle");
    avatar.update(0.016, { ...base, grounded: false });
    expect(avatar.clip).toBe("jump");
    avatar.update(0.016, base);
    expect(avatar.clip).toBe("idle");
    avatar.dispose();
  });

  it("negative control: template without clips still loads as a static body", () => {
    const avatar = new PlayerAvatar({ template: { scene: new THREE.Group(), animations: [] } });
    expect(avatar.loaded).toBe(true);
    avatar.update(0.016, {
      x: 0, yFeet: 0, z: 0, speed: 0, moveX: 0, moveZ: 0,
      grounded: true, running: false, visible: true,
    });
    expect(avatar.root.visible).toBe(true);
    avatar.dispose();
  });
});

describe("CC0 model loaders", () => {
  it("keeps successful files and drops failed ones", async () => {
    const geometry = new THREE.BoxGeometry(1, 1, 1);
    const loader = {
      loadAsync: async (url: string) => {
        if (url.includes("normalcar2")) throw new Error("404");
        if (url.includes("woman_sweater")) throw new Error("404");
        if (url.includes("man_tshirt") || url.includes("teacher")) {
          return { scene: new THREE.Group(), animations: [] };
        }
        const scene = new THREE.Group();
        scene.add(new THREE.Mesh(geometry));
        return { scene, animations: [] };
      },
    } as unknown as Parameters<typeof loadCarGeometries>[1];
    expect(CAR_MODEL_URLS).toHaveLength(9);
    expect(CAR_MODEL_URLS.some((u) => u.endsWith("cybertruck_ambient.glb"))).toBe(true);
    expect(CAR_MODEL_URLS.some((u) => u.endsWith("vw_golf_gti_ambient.glb"))).toBe(true);
    expect(CHARACTER_URLS).toHaveLength(6);
    expect(CHARACTER_SCALE).toBe(1);
    const cars = await loadCarGeometries(CAR_MODEL_URLS, loader);
    expect(cars).toHaveLength(8);
    const chars = await loadCharacterTemplates(CHARACTER_URLS, loader);
    expect(chars).toHaveLength(5);
  });

  it("spreads the look palette across all six character templates", () => {
    const seen = new Set<number>();
    for (let shirt = 0; shirt < 9; shirt++) {
      for (let pants = 0; pants < 6; pants++) {
        for (let skin = 0; skin < 5; skin++) {
          for (let hair = 0; hair < 5; hair++) {
            const v = characterVariantFor({ shirt, pants, skin, hair }, 6);
            expect(v).toBeGreaterThanOrEqual(0);
            expect(v).toBeLessThan(6);
            seen.add(v);
          }
        }
      }
    }
    expect([...seen].sort()).toEqual([0, 1, 2, 3, 4, 5]);
    // negative controls: zero templates and negative look values stay safe
    expect(characterVariantFor({ shirt: 0, pants: 0, skin: 0, hair: 0 }, 0)).toBe(0);
    expect(characterVariantFor({ shirt: -5, pants: 0, skin: 0, hair: 0 }, 6)).toBeGreaterThanOrEqual(0);
  });

  it("normalises mixed-case source clip names for avatar and peds", async () => {
    const source = [
      new THREE.AnimationClip("walk", 1, []),
      new THREE.AnimationClip("run", 0.6, []),
      new THREE.AnimationClip("Idle", 0, []),
      new THREE.AnimationClip("custom", 1, []),
    ];
    expect(normalizeCharacterClips(source).map((c) => c.name)).toEqual([
      "Walk", "Run", "Idle", "custom",
    ]);
    const loader = {
      loadAsync: async () => ({
        scene: new THREE.Group(),
        animations: [
          new THREE.AnimationClip("walk", 1, []),
          new THREE.AnimationClip("run", 0.6, []),
          new THREE.AnimationClip("Idle", 0, []),
        ],
      }),
    } as unknown as Parameters<typeof loadCharacterTemplate>[1];
    const tpl = await loadCharacterTemplate("x.glb", loader);
    expect(tpl.animations.map((c) => c.name)).toEqual(["Walk", "Run", "Idle"]);
  });

  it("negative control: all failed loads resolve to empty sets", async () => {
    const loader = {
      loadAsync: async () => { throw new Error("offline"); },
    } as unknown as Parameters<typeof loadCarGeometries>[1];
    expect(await loadCarGeometries(CAR_MODEL_URLS, loader)).toEqual([]);
    expect(await loadCharacterTemplates(CHARACTER_URLS, loader)).toEqual([]);
  });
});

describe("ambient life avoidance", () => {
  it("cars brake and stop for a hazard ahead in their lane", () => {
    const free = runCars();
    const stopped = runCars((x, z, tx, tz) => [{ x: x + tx * 6, z: z + tz * 6, radius: 0.55 }]);
    expect(free.speed).toBeGreaterThan(2);
    expect(stopped.speed).toBeLessThan(0.5);
  });

  it("negative controls: hazards behind or off-lane do not change cars", () => {
    const free = runCars();
    const behind = runCars((x, z, tx, tz) => [{ x: x - tx * 6, z: z - tz * 6, radius: 0.55 }]);
    const offLane = runCars((x, z, tx, tz) => [{ x: x + tx * 6 - tz * 8, z: z + tz * 6 + tx * 8, radius: 0.55 }]);
    expect(behind).toEqual(free);
    expect(offLane).toEqual(free);
  });

  it("pedestrians dive aside from a hazard on them and ignore a distant one", () => {
    const make = () => {
      const sim = new PedestrianSim(loopGraph(), { bounds: BOUNDS, count: 1, seed: 9, minComponentLength: 0 });
      for (let i = 0; i < 20; i++) sim.update(0.05);
      return sim;
    };
    const base = make();
    const p0 = base.snapshotPedestrians()[0]!;
    const free = make();
    const far = make();
    for (let i = 0; i < 20; i++) {
      free.update(0.05);
      far.update(0.05, [{ x: p0.x + 12, z: p0.z + 12, radius: 0.55 }]);
    }
    expect(far.snapshotPedestrians()).toEqual(free.snapshotPedestrians());
    const blocked = make();
    for (let i = 0; i < 6; i++) blocked.update(0.05, [{ x: p0.x, z: p0.z, radius: 0.55 }]);
    const mid = blocked.snapshotPedestrians()[0]!;
    expect(mid.dodging).toBe(true);
    expect(mid.yOffset ?? 0).toBeGreaterThan(0.2);
    expect(Math.abs((mid.x - p0.x) * -p0.tz + (mid.z - p0.z) * p0.tx)).toBeGreaterThan(0.3);
    expect(mid.speed).toBeLessThan(p0.speed);
  });

  it("dodges to the side away from a stationary hazard, not through it", () => {
    const sim = new PedestrianSim(loopGraph(), { bounds: BOUNDS, count: 1, seed: 9, minComponentLength: 0 });
    for (let i = 0; i < 20; i++) sim.update(0.05);
    const p0 = sim.snapshotPedestrians()[0]!;
    // Hazard sitting 0.5 m to the pedestrian's right side.
    const rx = -p0.tz, rz = p0.tx;
    const hazard = { x: p0.x + rx * 0.5, z: p0.z + rz * 0.5, radius: 0.55 };
    for (let i = 0; i < 10; i++) sim.update(0.05, [hazard]);
    const p1 = sim.snapshotPedestrians()[0]!;
    const lateral = (p1.x - hazard.x) * rx + (p1.z - hazard.z) * rz;
    // Moved further to the left (negative side) rather than into the hazard.
    expect(lateral).toBeLessThan(-0.35);
    expect(Math.hypot(p1.x - hazard.x, p1.z - hazard.z)).toBeGreaterThan(0.8);
  });

  it("hotspot tourists and performers dodge vehicles and are never passed through", () => {
    const spots = parseLiveliness({
      hotspots: [{
        id: "prom", pos: [50, 50], radius_m: 18, crowd: 3,
        performers: [{ id: "s1", kind: "musician", pos: [50, 50], heading_deg: 0, prop: "guitar" }],
      }],
    });
    const make = () => {
      const sim = new PedestrianSim(loopGraph(), {
        bounds: BOUNDS, count: 1, seed: 12, hotspots: spots, minComponentLength: 0,
      });
      for (let i = 0; i < 20; i++) sim.update(0.05);
      return sim;
    };
    // A moving car predicted to hit a tourist makes them dive aside.
    const sim = make();
    const tourists = sim.snapshotPedestrians().filter((p) => p.role === "tourist");
    expect(tourists.length).toBe(3);
    const t0 = tourists[0]!;
    const car = {
      x: t0.x + t0.tx * 16, z: t0.z + t0.tz * 16,
      vx: -t0.tx * 11, vz: -t0.tz * 11,
      radius: 1.6, kind: "vehicle" as const,
    };
    for (let i = 0; i < 4; i++) sim.update(0.05, [car]);
    const after = sim.snapshotPedestrians();
    const moved = after.filter((p) => p.role === "tourist")
      .some((p) => p.dodging || (p.yOffset ?? 0) > 0.1);
    expect(moved).toBe(true);

    // A stationary hazard dropped on top of every crowd member pushes them
    // all clear instead of leaving the car overlapping a body.
    const overlapSim = make();
    const base = overlapSim.snapshotPedestrians();
    const hazard = { x: base[base.length - 1]!.x, z: base[base.length - 1]!.z, radius: 0.6 };
    for (let i = 0; i < 16; i++) overlapSim.update(0.05, [hazard]);
    const escaped = overlapSim.snapshotPedestrians();
    for (const p of escaped) {
      expect(Math.hypot(p.x - hazard.x, p.z - hazard.z)).toBeGreaterThan(0.65);
    }
  });

  it("pedestrians sidestep a moving vehicle predicted to hit them", () => {
    const sim = new PedestrianSim(loopGraph(), { bounds: BOUNDS, count: 1, seed: 9, minComponentLength: 0 });
    for (let i = 0; i < 20; i++) sim.update(0.05);
    const p0 = sim.snapshotPedestrians()[0]!;
    // Car approaching head-on along the footway at 10 m/s.
    const hazard = {
      x: p0.x + p0.tx * 14, z: p0.z + p0.tz * 14,
      vx: -p0.tx * 10, vz: -p0.tz * 10,
      radius: 1.6, kind: "vehicle" as const,
    };
    for (let i = 0; i < 4; i++) sim.update(0.05, [hazard]);
    const p1 = sim.snapshotPedestrians()[0]!;
    expect(p1.dodging).toBe(true);
  });
});

describe("CC0 model renderers", () => {
  it("instances one mesh per car model and hides cars without terrain", () => {
    const cars = [
      { x: 0, z: 0, tx: 1, tz: 0, heading: 0, speed: 1, color: 0, model: 0 },
      { x: 5, z: 0, tx: 1, tz: 0, heading: 0, speed: 1, color: 1, model: 1 },
      { x: 9, z: 0, tx: 1, tz: 0, heading: 0, speed: 1, color: 2, model: 2 },
    ];
    const renderer = createCarModelRenderer(cars, [
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.BoxGeometry(1, 1, 1),
    ]);
    expect(renderer.group.children).toHaveLength(2);
    expect(renderer.update(cars, (x) => (x < 8 ? 0 : null))).toBe(2);
    renderer.dispose();
  });

  it("clones skinned/static character templates and reports visibility", () => {
    const template = {
      scene: new THREE.Group(),
      animations: [new THREE.AnimationClip("Idle", 1, []), new THREE.AnimationClip("Walk", 1, [])],
    };
    const peds = [{
      x: 1, z: 2, tx: 1, tz: 0, heading: 0, phase: 0, speed: 1.2, moving: true,
      scale: 1, look: { shirt: 0, pants: 0, skin: 0, hair: 0 },
    }];
    const renderer = createPedCharacterRenderer(peds, [template]);
    expect(renderer.group.children).toHaveLength(1);
    expect(renderer.update(peds, () => 3)).toBe(1);
    expect(renderer.group.children[0]!.position.y).toBe(3);
    renderer.advance(0.1);
    renderer.update(peds, () => null);
    expect(renderer.group.children[0]!.visible).toBe(false);
    renderer.dispose();
  });

  it("assigns one special walking character outside the six-template pool", () => {
    expect(CHARACTER_URLS).toHaveLength(6);
    expect(KRAMPUS_URL).toContain("krampus.glb");
    const template = {
      scene: new THREE.Group(),
      animations: [new THREE.AnimationClip("Idle", 1, []), new THREE.AnimationClip("Walk", 1, [])],
    };
    const special = {
      scene: new THREE.Group(),
      animations: [new THREE.AnimationClip("Idle", 1, []), new THREE.AnimationClip("Walk", 1, [])],
    };
    const peds = [
      { x: 0, z: 0, tx: 1, tz: 0, heading: 0, phase: 0, speed: 0, moving: false, scale: 1, look: { shirt: 0, pants: 0, skin: 0, hair: 0 }, role: "living_statue" as const },
      { x: 1, z: 0, tx: 1, tz: 0, heading: 0, phase: 0, speed: 1.2, moving: true, scale: 1, look: { shirt: 0, pants: 0, skin: 0, hair: 0 }, role: "pedestrian" as const },
      { x: 2, z: 0, tx: 1, tz: 0, heading: 0, phase: 0, speed: 1.2, moving: true, scale: 1, look: { shirt: 1, pants: 0, skin: 0, hair: 0 } },
    ];
    expect(specialCharacterPedIndex(peds)).toBe(1);
    // A seeded session picks uniformly among moving walkers and stays
    // reproducible for the same seed.
    const chosen = new Set<number>();
    for (let seed = 1; seed <= 24; seed++) {
      const pick = specialCharacterPedIndex(peds, seed);
      expect([1, 2]).toContain(pick);
      expect(specialCharacterPedIndex(peds, seed)).toBe(pick);
      chosen.add(pick);
    }
    expect(chosen.size).toBe(2);
    // Negative control: no eligible walker (only a statue) yields -1.
    expect(specialCharacterPedIndex([peds[0]!], 3)).toBe(-1);
    const renderer = createPedCharacterRenderer(peds, [template], special);
    expect(renderer.group.children).toHaveLength(3);
    expect(renderer.update(peds, () => 0)).toBe(3);
    // Exactly one holder is marked as the special character.
    const specialWraps = renderer.group.children.filter(
      (holder) => holder.name === "ped-special",
    );
    expect(specialWraps).toHaveLength(1);
    expect(specialWraps[0]!.position.x).toBe(1);
    renderer.dispose();
    // Negative control: no special template and no crowd templates renders nobody.
    const empty = createPedCharacterRenderer(peds, [], null);
    expect(empty.group.children).toHaveLength(0);
    empty.dispose();
  });

  it("AmbientLife uses model paths when provided and keeps fallback otherwise", () => {
    const models = {
      carGeometries: [new THREE.BoxGeometry(1, 1, 1)],
      characters: [{ scene: new THREE.Group(), animations: [] }],
    };
    const withModels = new AmbientLife({
      scene: new THREE.Scene(), graph: loopGraph(), bounds: BOUNDS,
      heightAt: () => 0, carCount: 2, pedCount: 2, seed: 1, models,
    });
    expect(withModels.stats().cars).toBe(2);
    expect(withModels.layer.group.children).toHaveLength(2);
    withModels.update(0.1);
    withModels.sync();
    withModels.dispose();
    const fallback = new AmbientLife({
      scene: new THREE.Scene(), graph: loopGraph(), bounds: BOUNDS,
      heightAt: () => 0, carCount: 2, pedCount: 2, seed: 1,
    });
    expect(fallback.layer.group.children).toHaveLength(9);
    fallback.dispose();
  });
});

describe("pedestrians stay out of water", () => {
  it("drops walk edges crossing water and keeps dry promenade lanes", () => {
    const graph: RoadGraph = {
      edges: [
        { a: 1, b: 2, way: "w/prom", class: "residential", car: true, length: 100,
          maxspeed: 30, oneway: false, layer: 0, elev: "ground",
          points: [[0, 0], [100, 0]] },
        { a: 3, b: 4, way: "w/wet", class: "footway", car: false, length: 80,
          maxspeed: null, oneway: false, layer: 0, elev: "ground",
          points: [[20, 30], [100, 30]] },
      ],
    };
    const bounds = { minX: -10, maxX: 110, minZ: -20, maxZ: 60 };
    // Water is z > 0: the footway at z=30 is submerged and the +lane side
    // of the promenade is over the bank.
    const isWater = (x: number, z: number) => z > 0 && x > -20 && x < 120;
    const sim = new PedestrianSim(graph, {
      bounds, count: 20, seed: 11, isWater, minComponentLength: 0,
    });
    expect(sim.pedestrians.length).toBeGreaterThan(0);
    // every walker stays on the dry side of the bank, including after moving
    for (let i = 0; i < 120; i++) sim.update(0.05, []);
    for (const p of sim.pedestrians) expect(isWater(p.x, p.z)).toBe(false);
    // the submerged footway was removed from the network
    expect(sim.network.paths.some((p) => p.edge.way === "w/wet")).toBe(false);
    // negative control: without a water predicate the wet edge remains usable
    const drySim = new PedestrianSim(graph, { bounds, count: 12, seed: 11, minComponentLength: 0 });
    expect(drySim.network.paths.some((p) => p.edge.way === "w/wet")).toBe(true);
  });

  it("filters hotspot crowd samples and performers out of water", () => {
    const graph: RoadGraph = {
      edges: [
        { a: 1, b: 2, way: "w/prom", class: "residential", car: true, length: 120,
          maxspeed: 30, oneway: false, layer: 0, elev: "ground",
          points: [[0, 0], [120, 0]] },
      ],
    };
    const bounds = { minX: -10, maxX: 130, minZ: -20, maxZ: 60 };
    const isWater = (x: number, z: number) => z > 0 && x > -20 && x < 140;
    const hotspots = parseLiveliness({
      hotspots: [{
        id: "test_quay",
        pos: [60, 5], radius_m: 60, crowd: 10,
        performers: [
          { id: "dry_mus", kind: "musician", pos: [50, -2], heading_deg: 0, prop: "guitar" },
          { id: "wet_statue", kind: "living_statue", pos: [60, 25], heading_deg: 0, prop: "plinth" },
        ],
      }],
    });
    const sim = new PedestrianSim(graph, { bounds, count: 0, seed: 3, isWater, hotspots });
    expect(sim.pedestrians.length).toBeGreaterThan(0);
    for (let i = 0; i < 100; i++) sim.update(0.05, []);
    for (const p of sim.pedestrians) {
      expect(isWater(p.x, p.z)).toBe(false);
      expect(p.role).not.toBe("living_statue");
    }
    expect(sim.pedestrians.some((p) => p.role === "musician")).toBe(true);
  });
});
