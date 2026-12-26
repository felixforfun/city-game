/** Ambient traffic simulation: cars follow the road graph's car edges,
 * keep to the right lane, slow for the car ahead, choose a straight-ish
 * continuation at intersections and turn around at dead ends. No physics
 * bodies: these are visual city-life agents, independent of the player's
 * Rapier vehicle. */

import {
  buildNetwork,
  mulberry32,
  outgoingDirection,
  pickWeighted,
  samplePath,
  type GraphEdge,
  type Network,
  type NetworkPath,
  type RoadGraph,
  type Rng,
  type WorldBounds,
} from "./road-network";
import type { LifeHazard } from "./avoidance";

export const TRAFFIC_COLOR_COUNT = 8;
export const TRAFFIC_MODEL_COUNT = 7;

export interface TrafficCarState {
  x: number;
  z: number;
  /** Unit travel tangent (for lighting/heading checks). */
  tx: number;
  tz: number;
  /** Yaw for a model whose front faces local +x. */
  heading: number;
  speed: number;
  color: number;
  model: number;
}

export interface TrafficSimOptions {
  bounds: WorldBounds;
  count?: number;
  seed?: number;
  /** Nominal centre used to bias some spawns near the player. */
  focus?: [number, number];
  minComponentLength?: number;
  laneOffset?: number;
}

interface TrafficAgent {
  pathIndex: number;
  path: NetworkPath;
  dir: 1 | -1;
  along: number;
  speed: number;
  cruise: number;
  color: number;
  model: number;
}

function edgeSpeed(edge: GraphEdge): number {
  const limit = typeof edge.maxspeed === "number" && edge.maxspeed > 0
    ? edge.maxspeed / 3.6
    : Infinity;
  const byClass: Record<string, number> = {
    living_street: 5.5,
    residential: 6.5,
    service: 5.0,
    unclassified: 6.5,
    tertiary: 8.0,
    secondary: 9.0,
    secondary_link: 7.0,
    primary: 9.5,
  };
  return Math.min(limit * 0.85, byClass[edge.class ?? ""] ?? 6.5);
}

export class TrafficSim {
  readonly network: Network;
  private readonly agents: TrafficAgent[] = [];
  private readonly rng: Rng;
  private readonly laneOffset: number;
  private readonly states: TrafficCarState[] = [];

  constructor(graph: RoadGraph, opts: TrafficSimOptions) {
    this.rng = mulberry32(opts.seed ?? 0x51a7c0de);
    this.laneOffset = opts.laneOffset ?? 1.15;
    this.network = buildNetwork(graph, opts.bounds, {
      filter: (e) =>
        e.car === true &&
        (e.layer ?? 0) === 0 &&
        e.elev !== "tunnel" &&
        e.elev !== "bridge" &&
        e.class !== "construction",
      minComponentLength: opts.minComponentLength ?? 30,
    });
    this.spawn(opts.count ?? 14, opts.focus);
    this.snapshot();
  }

  private spawn(count: number, focus?: [number, number]): void {
    const paths = this.network.paths;
    if (!paths.length) return;
    const weights = paths.map((p) => p.length);
    for (let i = 0; i < count; i++) {
      let placed = false;
      for (let attempt = 0; attempt < 80 && !placed; attempt++) {
        const path = pickWeighted(paths, weights, this.rng);
        if (!path) break;
        const pathIndex = paths.indexOf(path);
        const along = this.rng() * path.length;
        const dir: 1 | -1 = path.edge.oneway ? 1 : (this.rng() < 0.5 ? 1 : -1);
        const s = samplePath(path, along, dir);
        if (focus && attempt < 55) {
          const near = Math.hypot(s.x - focus[0], s.z - focus[1]) < 220;
          if (!near) continue;
        }
        let tooClose = false;
        for (const a of this.agents) {
          const as = samplePath(a.path, a.along, a.dir);
          if (Math.hypot(as.x - s.x, as.z - s.z) < 9) { tooClose = true; break; }
        }
        if (tooClose) continue;
        this.agents.push({
          pathIndex,
          path,
          dir,
          along,
          speed: edgeSpeed(path.edge) * 0.5,
          cruise: 0.82 + this.rng() * 0.16,
          color: Math.floor(this.rng() * TRAFFIC_COLOR_COUNT) % TRAFFIC_COLOR_COUNT,
          model: Math.floor(this.rng() * TRAFFIC_MODEL_COUNT) % TRAFFIC_MODEL_COUNT,
        });
        placed = true;
      }
    }
  }

  private lanePosition(agent: TrafficAgent) {
    const s = samplePath(agent.path, agent.along, agent.dir);
    // right = (-tz, tx)
    const x = s.x - s.tz * this.laneOffset;
    const z = s.z + s.tx * this.laneOffset;
    return { ...s, x, z };
  }

  /** Advance every car by dt seconds. Hazards (player / driven car) make
   * cars brake and stop when the hazard is ahead in their lane; hazards
   * outside the lane or behind the car have no effect. */
  update(dt: number, hazards: readonly LifeHazard[] = []): void {
    if (!(dt > 0)) return;
    const step = Math.min(dt, 0.1);
    const positions = this.agents.map((a) => this.lanePosition(a));

    for (let i = 0; i < this.agents.length; i++) {
      const a = this.agents[i]!;
      const pos = positions[i]!;
      let target = edgeSpeed(a.path.edge) * a.cruise;
      let hardBrake = false;

      // Keep distance from the car ahead (in the same heading).
      for (let j = 0; j < this.agents.length; j++) {
        if (i === j) continue;
        const o = positions[j]!;
        const dx = o.x - pos.x;
        const dz = o.z - pos.z;
        const ahead = dx * pos.tx + dz * pos.tz;
        const lateral = Math.abs(-dx * pos.tz + dz * pos.tx);
        if (ahead > 0.3 && ahead < 14 && lateral < 2.2) {
          const gap = Math.max(0, ahead - 5.0);
          target = Math.min(target, gap * 1.1);
        }
      }

      // Yield to player / driven vehicle in the lane ahead.
      for (const h of hazards) {
        const dx = h.x - pos.x;
        const dz = h.z - pos.z;
        const ahead = dx * pos.tx + dz * pos.tz;
        const lateral = Math.abs(-dx * pos.tz + dz * pos.tx);
        const reach = Math.max(0.2, h.radius) + 1.5;
        if (ahead < -0.6 || ahead > 13 || lateral > reach) continue;
        const clearance = Math.max(0, ahead - (Math.max(0.2, h.radius) + 2.0));
        const hazardTarget = clearance * 1.15;
        if (hazardTarget < target) {
          target = hazardTarget;
          if (ahead < Math.max(0.2, h.radius) + 2.6) hardBrake = true;
        }
      }

      if (a.speed < target) a.speed = Math.min(target, a.speed + 2.8 * step);
      else a.speed = Math.max(target, a.speed - (hardBrake ? 9.0 : 5.5) * step);

      const travel = a.speed * step;
      if (!(travel > 0)) continue;
      a.along += a.dir * travel;

      if (a.dir === 1 && a.along >= a.path.length) {
        const overshoot = a.along - a.path.length;
        this.crossNode(a, a.path.b, overshoot, pos.tx, pos.tz);
      } else if (a.dir === -1 && a.along <= 0) {
        const overshoot = -a.along;
        this.crossNode(a, a.path.a, overshoot, pos.tx, pos.tz);
      }
    }
    this.snapshot();
  }

  private crossNode(
    a: TrafficAgent,
    node: string,
    overshoot: number,
    tx: number,
    tz: number,
  ): void {
    const incident = this.network.incident.get(node) ?? [];
    const candidates = incident.filter((j) => j !== a.pathIndex);
    let chosen: { idx: number; dir: 1 | -1; tx: number; tz: number } | null = null;
    if (candidates.length) {
      const aligned: Array<{ idx: number; dir: 1 | -1; tx: number; tz: number; w: number }> = [];
      for (const j of candidates) {
        const p = this.network.paths[j]!;
        const go = outgoingDirection(p, node);
        if (p.edge.oneway && go.dir === -1) continue; // wrong way
        const dot = go.tx * tx + go.tz * tz;
        // Prefer continuing straight; never reverse straight back except at dead ends.
        const w = Math.max(0.05, dot + 0.55) + 0.05;
        aligned.push({ idx: j, dir: go.dir, tx: go.tx, tz: go.tz, w });
      }
      const picked = pickWeighted(aligned, aligned.map((x) => x.w), this.rng);
      if (picked) chosen = { idx: picked.idx, dir: picked.dir, tx: picked.tx, tz: picked.tz };
    }
    if (!chosen) {
      // Dead end: turn around on the same edge.
      const atB = a.dir === 1;
      a.dir = atB ? -1 : 1;
      a.along = atB
        ? Math.max(0, a.path.length - overshoot)
        : Math.max(0, Math.min(a.path.length, overshoot));
      a.speed = Math.min(a.speed, 2.0);
      return;
    }
    const next = this.network.paths[chosen.idx]!;
    a.pathIndex = chosen.idx;
    a.path = next;
    a.dir = chosen.dir;
    a.along = Math.max(0, Math.min(
      next.length,
      chosen.dir === 1 ? overshoot : next.length - overshoot,
    ));
    // Slow down when making a sharp turn.
    if (chosen.tx * tx + chosen.tz * tz < 0.45) {
      a.speed = Math.min(a.speed, 2.4);
    }
  }

  private snapshot(): void {
    for (let i = 0; i < this.agents.length; i++) {
      const a = this.agents[i]!;
      const s = this.lanePosition(a);
      const heading = Math.atan2(-s.tz, s.tx);
      const prev = this.states[i];
      if (prev) {
        prev.x = s.x; prev.z = s.z; prev.tx = s.tx; prev.tz = s.tz;
        prev.heading = heading; prev.speed = a.speed;
        prev.color = a.color; prev.model = a.model;
      } else {
        this.states.push({
          x: s.x, z: s.z, tx: s.tx, tz: s.tz,
          heading, speed: a.speed, color: a.color, model: a.model,
        });
      }
    }
    this.states.length = this.agents.length;
  }

  /** Read-only snapshot of the current cars. */
  get cars(): readonly TrafficCarState[] {
    return this.states;
  }

  snapshotCars(): TrafficCarState[] {
    return this.states.map((s) => ({ ...s }));
  }
}
