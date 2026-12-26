/** Ambient pedestrians: walk along footways/pedestrian zones/paths and
 * road-side sidewalk lanes of the road graph. Pure simulation, rendered by
 * AmbientLifeLayer with a simple articulated walk cycle. */

import {
  buildNetwork,
  mulberry32,
  outgoingDirection,
  pickWeighted,
  samplePath,
  type Network,
  type NetworkPath,
  type RoadGraph,
  type Rng,
  type WorldBounds,
} from "./road-network";
import type { LifeHazard } from "./avoidance";

export const PED_SHIRT_COUNT = 9;
export const PED_PANTS_COUNT = 6;
export const PED_SKIN_COUNT = 5;
export const PED_HAIR_COUNT = 5;

export interface PedestrianState {
  x: number;
  z: number;
  tx: number;
  tz: number;
  /** Yaw for a model whose front faces local +z. */
  heading: number;
  /** Walk-cycle phase in radians. */
  phase: number;
  speed: number;
  moving: boolean;
  scale: number;
  look: { shirt: number; pants: number; skin: number; hair: number };
}

export interface PedestrianSimOptions {
  bounds: WorldBounds;
  count?: number;
  seed?: number;
  focus?: [number, number];
  minComponentLength?: number;
}

const WALK_CLASSES = new Set([
  "footway", "pedestrian", "path", "steps", "cycleway",
  "living_street", "residential", "service", "unclassified",
  "tertiary", "secondary", "secondary_link",
]);

const SIDEWALK_OFFSET: Record<string, number> = {
  living_street: 2.5,
  residential: 2.9,
  service: 2.3,
  unclassified: 2.9,
  tertiary: 3.7,
  secondary: 4.2,
  secondary_link: 3.8,
};

function lanesFor(cls: string): number[] {
  if (cls in SIDEWALK_OFFSET) {
    const off = SIDEWALK_OFFSET[cls]!;
    return [-off, off];
  }
  if (cls === "pedestrian") return [-1.2, 0, 1.2];
  if (cls === "steps") return [0];
  if (cls === "path" || cls === "footway" || cls === "cycleway") return [-0.35, 0.35];
  return [-1.5, 1.5];
}

function paceFor(cls: string, rng: Rng): number {
  if (cls === "steps") return 0.8;
  if (cls === "pedestrian") return 1.05 + rng() * 0.4;
  return 1.15;
}

interface PedAgent {
  pathIndex: number;
  path: NetworkPath;
  dir: 1 | -1;
  along: number;
  lane: number;
  speed: number;
  pace: number;
  phase: number;
  pause: number;
  sideShift: number;
  scale: number;
  look: { shirt: number; pants: number; skin: number; hair: number };
}

const pickIndex = (rng: Rng, n: number) => Math.min(n - 1, Math.floor(rng() * n));

export class PedestrianSim {
  readonly network: Network;
  private readonly agents: PedAgent[] = [];
  private readonly rng: Rng;
  private readonly states: PedestrianState[] = [];

  constructor(graph: RoadGraph, opts: PedestrianSimOptions) {
    this.rng = mulberry32(opts.seed ?? 0x0b0a71c5);
    this.network = buildNetwork(graph, opts.bounds, {
      filter: (e) =>
        WALK_CLASSES.has(e.class ?? "") &&
        (e.layer ?? 0) === 0 &&
        e.elev !== "tunnel" &&
        e.elev !== "bridge" &&
        e.class !== "construction" &&
        e.length !== 0,
      minComponentLength: opts.minComponentLength ?? 0,
    });
    this.spawn(opts.count ?? 34, opts.focus);
    this.snapshot();
  }

  private spawn(count: number, focus?: [number, number]): void {
    const paths = this.network.paths.filter((p) => p.length >= 3);
    if (!paths.length) return;
    const weights = paths.map((p) => p.length);
    for (let i = 0; i < count; i++) {
      let placed = false;
      for (let attempt = 0; attempt < 80 && !placed; attempt++) {
        const path = pickWeighted(paths, weights, this.rng);
        if (!path) break;
        const pathIndex = this.network.paths.indexOf(path);
        const along = this.rng() * path.length;
        const dir: 1 | -1 = this.rng() < 0.5 ? 1 : -1;
        const lanes = lanesFor(path.class);
        const lane = lanes[Math.floor(this.rng() * lanes.length)]!;
        const s = samplePath(path, along, dir);
        const x = s.x - s.tz * lane;
        const z = s.z + s.tx * lane;
        if (focus && attempt < 60) {
          const d = Math.hypot(x - focus[0], z - focus[1]);
          if (d > 190) continue;
        }
        let tooClose = false;
        for (const a of this.agents) {
          const as = samplePath(a.path, a.along, a.dir);
          const ax = as.x - as.tz * a.lane;
          const az = as.z + as.tx * a.lane;
          if (Math.hypot(ax - x, az - z) < 2.2) { tooClose = true; break; }
        }
        if (tooClose) continue;
        this.agents.push({
          pathIndex,
          path,
          dir,
          along,
          lane,
          speed: 0,
          pace: paceFor(path.class, this.rng) * (0.9 + this.rng() * 0.2),
          phase: this.rng() * Math.PI * 2,
          pause: this.rng() < 0.15 ? this.rng() * 3 : 0,
          sideShift: 0,
          scale: 0.92 + this.rng() * 0.16,
          look: {
            shirt: pickIndex(this.rng, PED_SHIRT_COUNT),
            pants: pickIndex(this.rng, PED_PANTS_COUNT),
            skin: pickIndex(this.rng, PED_SKIN_COUNT),
            hair: pickIndex(this.rng, PED_HAIR_COUNT),
          },
        });
        placed = true;
      }
    }
  }

  private worldPos(agent: PedAgent) {
    const s = samplePath(agent.path, agent.along, agent.dir);
    // right = (-tz, tx)
    return {
      ...s,
      x: s.x - s.tz * (agent.lane + agent.sideShift),
      z: s.z + s.tx * (agent.lane + agent.sideShift),
    };
  }

  update(dt: number, hazards: readonly LifeHazard[] = []): void {
    if (!(dt > 0)) return;
    const step = Math.min(dt, 0.1);
    for (const a of this.agents) {
      if (a.pause > 0) {
        a.pause = Math.max(0, a.pause - step);
      } else if (this.rng() < step * 0.02) {
        a.pause = 1.2 + this.rng() * 3.5;
      }
      const here = this.worldPos(a);
      let stopForHazard = false;
      let sideTarget = 0;
      for (const h of hazards) {
        const dx = h.x - here.x;
        const dz = h.z - here.z;
        const dist = Math.hypot(dx, dz);
        const radius = Math.max(0.2, h.radius);
        if (dist > radius + 3.6) continue;
        // right vector of travel = (-tz, tx); shift to the opposite side.
        const lateralRight = dx * -here.tz + dz * here.tx;
        if (dist < radius + 1.45) stopForHazard = true;
        if (dist < radius + 3.2) sideTarget = lateralRight >= 0 ? -0.78 : 0.78;
      }
      const maxShift = 1.55 * step;
      a.sideShift += Math.max(-maxShift, Math.min(maxShift, sideTarget - a.sideShift));
      const target = a.pause > 0 || stopForHazard ? 0 : a.pace;
      if (a.speed < target) a.speed = Math.min(target, a.speed + 3.0 * step);
      else a.speed = Math.max(target, a.speed - (stopForHazard ? 9.0 : 6.0) * step);

      if (a.speed > 0.02) {
        a.phase += a.speed * step * 4.6;
        a.along += a.dir * a.speed * step;
        if (a.dir === 1 && a.along >= a.path.length) {
          this.crossNode(a, a.path.b, a.along - a.path.length);
        } else if (a.dir === -1 && a.along <= 0) {
          this.crossNode(a, a.path.a, -a.along);
        }
      }
    }
    this.snapshot();
  }

  private crossNode(a: PedAgent, node: string, overshoot: number): void {
    const incident = this.network.incident.get(node) ?? [];
    const candidates = incident.filter((j) => j !== a.pathIndex);
    const exitSample = samplePath(a.path, a.dir === 1 ? a.path.length : 0, a.dir);
    const tx = exitSample.tx;
    const tz = exitSample.tz;
    let chosen: { idx: number; dir: 1 | -1 } | null = null;
    if (candidates.length) {
      const aligned = candidates.map((j) => {
        const p = this.network.paths[j]!;
        const go = outgoingDirection(p, node);
        return { idx: j, dir: go.dir, w: Math.max(0.05, go.tx * tx + go.tz * tz + 0.6) };
      });
      const picked = pickWeighted(aligned, aligned.map((x) => x.w), this.rng);
      if (picked) chosen = { idx: picked.idx, dir: picked.dir };
    }
    if (!chosen) {
      // Dead end: turn around along the same path.
      const oldDir = a.dir;
      a.dir = oldDir === 1 ? -1 : 1;
      a.along = node === a.path.b
        ? Math.max(0, a.path.length - overshoot)
        : Math.max(0, Math.min(a.path.length, overshoot));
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
    const lanes = lanesFor(next.class);
    a.lane = lanes[Math.floor(this.rng() * lanes.length)]!;
  }

  private snapshot(): void {
    for (let i = 0; i < this.agents.length; i++) {
      const a = this.agents[i]!;
      const s = this.worldPos(a);
      const heading = Math.atan2(s.tx, s.tz);
      const prev = this.states[i];
      if (prev) {
        prev.x = s.x; prev.z = s.z; prev.tx = s.tx; prev.tz = s.tz;
        prev.heading = heading; prev.phase = a.phase;
        prev.speed = a.speed; prev.moving = a.speed > 0.15;
        prev.scale = a.scale; prev.look = a.look;
      } else {
        this.states.push({
          x: s.x, z: s.z, tx: s.tx, tz: s.tz,
          heading, phase: a.phase, speed: a.speed,
          moving: a.speed > 0.15, scale: a.scale, look: a.look,
        });
      }
    }
    this.states.length = this.agents.length;
  }

  get pedestrians(): readonly PedestrianState[] {
    return this.states;
  }

  snapshotPedestrians(): PedestrianState[] {
    return this.states.map((s) => ({ ...s, look: { ...s.look } }));
  }
}
