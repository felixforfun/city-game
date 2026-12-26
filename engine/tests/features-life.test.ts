import { describe, expect, it } from "vitest";
import * as THREE from "three";

import { AmbientLife } from "../src/life/ambient-life";
import { createCarModelRenderer, createPedCharacterRenderer } from "../src/life/life-model-renderer";
import {
  CAR_MODEL_URLS,
  CHARACTER_SCALE,
  CHARACTER_URLS,
  loadCarGeometries,
  loadCharacterTemplates,
  loadCharacterTemplate,
  normalizeCharacterClips,
} from "../src/life/models";
import { PedestrianSim } from "../src/life/pedestrian-sim";
import { TrafficSim } from "../src/life/traffic-sim";
import type { RoadGraph } from "../src/life/road-network";
import { PlayerAvatar, selectAvatarClip } from "../src/player/avatar";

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
    expect(CAR_MODEL_URLS).toHaveLength(7);
    expect(CHARACTER_URLS).toHaveLength(3);
    expect(CHARACTER_SCALE).toBe(1);
    const cars = await loadCarGeometries(CAR_MODEL_URLS, loader);
    expect(cars).toHaveLength(6);
    const chars = await loadCharacterTemplates(CHARACTER_URLS, loader);
    expect(chars).toHaveLength(2);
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

  it("pedestrians stop for a hazard on them and ignore a distant one", () => {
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
    for (let i = 0; i < 20; i++) blocked.update(0.05, [{ x: p0.x, z: p0.z, radius: 0.55 }]);
    const p1 = blocked.snapshotPedestrians()[0]!;
    expect(p1.speed).toBeLessThan(0.1);
    expect(Math.hypot(p1.x - p0.x, p1.z - p0.z)).toBeLessThan(0.8);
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
