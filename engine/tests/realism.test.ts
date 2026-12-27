import { describe, expect, it } from "vitest";
import * as THREE from "three";

import { assignFacadeMaterials } from "../src/world/facade-material";
import {
  createRoofMaterial,
  DEFAULT_ROOF_PALETTE,
} from "../src/world/roof-material";
import {
  buildNetwork,
  mulberry32,
  samplePath,
  type RoadGraph,
} from "../src/life/road-network";
import { TrafficSim } from "../src/life/traffic-sim";
import { PedestrianSim } from "../src/life/pedestrian-sim";
import { AmbientLife } from "../src/life/ambient-life";

function meshNamed(name: string): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1));
  mesh.name = name;
  return mesh;
}

describe("roof material", () => {
  it("is separate from the facade material and drives its own roof shader", () => {
    const mat = createRoofMaterial();
    expect(mat.name).toBe("roof");
    expect(mat.vertexColors).toBe(false);
    expect(typeof mat.onBeforeCompile).toBe("function");

    const shader = {
      uniforms: {} as Record<string, { value: unknown }>,
      vertexShader: "void main() { #include <begin_vertex> }",
      fragmentShader: "void main() { #include <color_fragment> }",
    };
    (mat.onBeforeCompile as unknown as (s: typeof shader) => void)(shader);
    expect(shader.uniforms.uRoofPaletteN!.value).toBe(DEFAULT_ROOF_PALETTE.length);
    expect((shader.uniforms.uRoofPalette!.value as THREE.Vector3[]).length).toBe(12);
    expect(shader.vertexShader).toContain("vRoofBid = _bid");
    expect(shader.fragmentShader).toContain("uRoofPalette[ri]");
    expect(shader.fragmentShader).toContain("diffuseColor.rgb *= roof");
    // roofs must not sample the facade atlas
    expect(shader.fragmentShader).not.toContain("uFacadeAtlas");
  });

  it("uses the identity roof palette and falls back on bad or empty input", () => {
    const palette = ["#112233", "#445566", "not-a-colour"];
    const mat = createRoofMaterial({ palette });
    const shader = {
      uniforms: {} as Record<string, { value: unknown }>,
      vertexShader: "",
      fragmentShader: "",
    };
    (mat.onBeforeCompile as unknown as (s: typeof shader) => void)(shader);
    // Two valid colours; invalid entry and remaining slots use fallbacks.
    expect(shader.uniforms.uRoofPaletteN!.value).toBe(3);
    const colors = shader.uniforms.uRoofPalette!.value as THREE.Vector3[];
    expect(colors[0]!.x).toBeCloseTo(new THREE.Color("#112233").r);
    expect(colors[1]!.y).toBeCloseTo(new THREE.Color("#445566").g);
    expect(colors[2]!.z).toBeCloseTo(
      new THREE.Color(DEFAULT_ROOF_PALETTE[2]).b,
    );

    // negative control: empty palette doesn't produce zero colours
    const empty = createRoofMaterial({ palette: [] });
    (empty.onBeforeCompile as unknown as (s: typeof shader) => void)(shader);
    expect(shader.uniforms.uRoofPaletteN!.value).toBe(DEFAULT_ROOF_PALETTE.length);
  });

  it("assigns walls to the facade and roofs to the roof material", () => {
    const facade = new THREE.MeshStandardMaterial();
    const roof = createRoofMaterial();
    const root = new THREE.Group();
    root.add(
      meshNamed("walls"),
      meshNamed("walls_2"),
      meshNamed("roofs"),
      meshNamed("roofs_3"),
      meshNamed("roads"),
    );
    expect(assignFacadeMaterials(root, facade, roof)).toBe(4);
    expect((root.getObjectByName("walls") as THREE.Mesh).material).toBe(facade);
    expect((root.getObjectByName("walls_2") as THREE.Mesh).material).toBe(facade);
    expect((root.getObjectByName("roofs") as THREE.Mesh).material).toBe(roof);
    expect((root.getObjectByName("roofs_3") as THREE.Mesh).material).toBe(roof);
    expect((root.getObjectByName("roads") as THREE.Mesh).material).not.toBe(facade);
  });

  it("negative control: without a roof material roofs keep the old facade material", () => {
    const facade = new THREE.MeshStandardMaterial();
    const root = new THREE.Group();
    root.add(meshNamed("roofs_1"));
    expect(assignFacadeMaterials(root, facade)).toBe(1);
    expect((root.getObjectByName("roofs_1") as THREE.Mesh).material).toBe(facade);
  });
});

/** A small connected street loop plus a one-way spur. */
function miniGraph(): RoadGraph {
  const edges = [
    {
      a: 1, b: 2, way: "w/1", class: "residential", car: true,
      length: 60, maxspeed: 30, oneway: false, layer: 0, elev: "ground",
      points: [[0, 0], [60, 0]] as [number, number][],
    },
    {
      a: 2, b: 3, way: "w/2", class: "residential", car: true,
      length: 60, maxspeed: 30, oneway: false, layer: 0, elev: "ground",
      points: [[60, 0], [60, 60]] as [number, number][],
    },
    {
      a: 3, b: 4, way: "w/3", class: "residential", car: true,
      length: 60, maxspeed: 30, oneway: false, layer: 0, elev: "ground",
      points: [[60, 60], [0, 60]] as [number, number][],
    },
    {
      a: 4, b: 1, way: "w/4", class: "residential", car: true,
      length: 60, maxspeed: 30, oneway: false, layer: 0, elev: "ground",
      points: [[0, 60], [0, 0]] as [number, number][],
    },
    {
      a: 2, b: 5, way: "w/5", class: "living_street", car: true,
      length: 40, maxspeed: 20, oneway: true, layer: 0, elev: "ground",
      points: [[60, 0], [100, 0]] as [number, number][],
    },
    {
      a: 1, b: 6, way: "w/6", class: "footway", car: false,
      length: 50, oneway: false, layer: 0, elev: "ground",
      points: [[0, 0], [-50, 0]] as [number, number][],
    },
    {
      a: 3, b: 7, way: "w/7", class: "pedestrian", car: false,
      length: 50, oneway: false, layer: 0, elev: "ground",
      points: [[60, 60], [60, 110]] as [number, number][],
    },
    {
      // negative control: tunnel edges must be ignored by ambient cars
      a: 1, b: 8, way: "w/8", class: "residential", car: true,
      length: 30, oneway: false, layer: 0, elev: "tunnel",
      points: [[0, 0], [-30, -30]] as [number, number][],
    },
  ];
  return { edges };
}

const BOUNDS = { minX: -20, maxX: 150, minZ: -20, maxZ: 150 };

describe("road network helpers", () => {
  it("samples positions by arc length and reverses tangents", () => {
    const net = buildNetwork(miniGraph(), BOUNDS, {
      filter: (e) => e.car === true,
    });
    const p = net.paths.find((x) => x.edge.way === "w/1")!;
    const f = samplePath(p, 30, 1);
    expect(f.x).toBeCloseTo(30);
    expect(f.z).toBeCloseTo(0);
    expect(f.tx).toBeCloseTo(1);
    const b = samplePath(p, 30, -1);
    expect(b.tx).toBeCloseTo(-1);
    expect(samplePath(p, 999, 1).x).toBeCloseTo(60);
  });

  it("negative control: out-of-bounds edges are dropped", () => {
    const net = buildNetwork(miniGraph(), {
      minX: 500, maxX: 600, minZ: 500, maxZ: 600,
    });
    expect(net.paths).toHaveLength(0);
  });

  it("mulberry32 is deterministic and stays in [0, 1)", () => {
    const a = mulberry32(42);
    const b = mulberry32(42);
    for (let i = 0; i < 20; i++) {
      const v = a();
      expect(v).toBe(b());
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });
});

describe("ambient traffic", () => {
  it("moves cars along the loop, keeps them in bounds and avoids tunnels", () => {
    const sim = new TrafficSim(miniGraph(), {
      bounds: BOUNDS, count: 8, seed: 7, minComponentLength: 0,
    });
    expect(sim.cars.length).toBe(8);
    expect(sim.network.paths.some((p) => p.edge.elev === "tunnel")).toBe(false);
    const before = sim.snapshotCars();
    for (let i = 0; i < 200; i++) sim.update(0.05);
    const after = sim.snapshotCars();
    expect(after).toHaveLength(8);
    let moved = 0;
    for (let i = 0; i < after.length; i++) {
      const a = after[i]!;
      expect(Number.isFinite(a.x) && Number.isFinite(a.z)).toBe(true);
      expect(a.x).toBeGreaterThanOrEqual(BOUNDS.minX - 5);
      expect(a.x).toBeLessThanOrEqual(BOUNDS.maxX + 5);
      expect(a.z).toBeGreaterThanOrEqual(BOUNDS.minZ - 5);
      expect(a.z).toBeLessThanOrEqual(BOUNDS.maxZ + 5);
      expect(a.speed).toBeGreaterThanOrEqual(0);
      if (Math.hypot(a.x - before[i]!.x, a.z - before[i]!.z) > 0.5) moved++;
    }
    expect(moved).toBeGreaterThan(0);
  });

  it("is deterministic for a seed and differs for another", () => {
    const run = (seed: number) => {
      const sim = new TrafficSim(miniGraph(), {
        bounds: BOUNDS, count: 6, seed, minComponentLength: 0,
      });
      for (let i = 0; i < 80; i++) sim.update(0.05);
      return sim.snapshotCars();
    };
    const a = run(11);
    const b = run(11);
    expect(a).toEqual(b);
    const c = run(12);
    expect(c).not.toEqual(a);
  });

  it("negative control: no car edges in bounds means no cars", () => {
    const sim = new TrafficSim(miniGraph(), {
      bounds: { minX: 500, maxX: 600, minZ: 500, maxZ: 600 }, count: 5,
    });
    expect(sim.cars).toHaveLength(0);
    sim.update(0.1); // must not throw on an empty network
    expect(sim.cars).toHaveLength(0);
  });
});

describe("ambient pedestrians", () => {
  it("spawns walkers, advances them and keeps valid state", () => {
    const sim = new PedestrianSim(miniGraph(), {
      bounds: BOUNDS, count: 10, seed: 3, minComponentLength: 0,
    });
    expect(sim.pedestrians.length).toBe(10);
    const before = sim.snapshotPedestrians();
    for (let i = 0; i < 200; i++) sim.update(0.05);
    const after = sim.snapshotPedestrians();
    expect(after).toHaveLength(10);
    let moved = 0;
    for (let i = 0; i < after.length; i++) {
      const p = after[i]!;
      expect(Number.isFinite(p.x) && Number.isFinite(p.z)).toBe(true);
      expect(Number.isFinite(p.heading)).toBe(true);
      expect(p.phase).toBeGreaterThanOrEqual(0);
      expect(p.scale).toBeGreaterThan(0.8);
      if (Math.hypot(p.x - before[i]!.x, p.z - before[i]!.z) > 0.5) moved++;
    }
    expect(moved).toBeGreaterThan(0);
  });

  it("negative control: out-of-bounds network spawns nobody", () => {
    const sim = new PedestrianSim(miniGraph(), {
      bounds: { minX: 500, maxX: 600, minZ: 500, maxZ: 600 }, count: 10,
    });
    expect(sim.pedestrians).toHaveLength(0);
    sim.update(0.1);
    expect(sim.pedestrians).toHaveLength(0);
  });
});

describe("ambient life layer", () => {
  it("instances cars and pedestrians and hides those without terrain", () => {
    const scene = new THREE.Scene();
    const life = new AmbientLife({
      scene,
      graph: miniGraph(),
      bounds: BOUNDS,
      focus: [30, 30],
      heightAt: (x) => (x >= 0 ? 2 : null),
      carCount: 4,
      pedCount: 6,
      seed: 5,
    });
    expect(scene.getObjectByName("ambient-life")).toBe(life.layer.group);
    const stats = life.stats();
    expect(stats.cars).toBe(4);
    expect(stats.pedestrians).toBe(6);
    expect(stats.visibleCars).toBeGreaterThanOrEqual(0);
    expect(stats.visibleCars).toBeLessThanOrEqual(stats.cars);
    expect(stats.visiblePedestrians).toBeLessThanOrEqual(stats.pedestrians);
    expect(life.layer.group.children.length).toBe(9);
    life.update(0.1);
    life.sync();
    life.dispose();
    expect(scene.getObjectByName("ambient-life")).toBeUndefined();
  });

  it("seed determines traffic and pedestrian placement across sessions", () => {
    const make = (seed: number) => {
      const life = new AmbientLife({
        scene: new THREE.Scene(),
        graph: miniGraph(),
        bounds: BOUNDS,
        focus: [30, 30],
        heightAt: () => 0,
        carCount: 4,
        pedCount: 8,
        seed,
      });
      const cars = life.traffic.snapshotCars().map((c) => [
        c.x, c.z, c.model, c.color,
      ]);
      const peds = life.pedestrians.snapshotPedestrians().map((p) => [
        p.x, p.z, p.look.shirt, p.look.skin, p.heading,
      ]);
      life.dispose();
      return { cars, peds };
    };
    const a = make(11);
    const aAgain = make(11);
    const b = make(23);
    expect(a.cars.length).toBeGreaterThan(0);
    expect(a.peds.length).toBeGreaterThan(0);
    expect(aAgain).toEqual(a);
    expect(b).not.toEqual(a);
  });

  it("negative control: no graph paths produces no draw meshes", () => {
    const scene = new THREE.Scene();
    const life = new AmbientLife({
      scene,
      graph: { edges: [] },
      bounds: BOUNDS,
      heightAt: () => 0,
    });
    expect(life.stats().cars).toBe(0);
    expect(life.stats().pedestrians).toBe(0);
    expect(life.layer.group.children.length).toBe(0);
    life.dispose();
  });
});
