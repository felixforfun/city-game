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
import type { LivelinessHotspot, PerformerKind } from "./liveliness";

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
  /** Vertical hop above the ground while diving aside (metres). */
  yOffset?: number;
  /** Sideways body lean while diving aside (radians). */
  lean?: number;
  /** True while a dodge jump is in progress. */
  dodging?: boolean;
  /** "pedestrian" for network walkers, or a hotspot tourist/performer role. */
  role?: "pedestrian" | "tourist" | PerformerKind;
}

export interface PedestrianSimOptions {
  bounds: WorldBounds;
  count?: number;
  seed?: number;
  focus?: [number, number];
  minComponentLength?: number;
  /** Optional lively hotspots adding tourists and stationary performers. */
  hotspots?: readonly LivelinessHotspot[];
  /** Optional point-in-water predicate; walkers and crowds stay on land. */
  isWater?: (x: number, z: number) => boolean;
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
  dodgeTime: number;
  dodgeFrom: number;
  dodgeTo: number;
  dodgeCooldown: number;
  yOffset: number;
  lean: number;
  /** Post-overlap displacement that keeps a hazard from passing through. */
  pushX: number;
  pushZ: number;
}

interface CrowdAgent {
  role: "tourist" | PerformerKind;
  hotspot: LivelinessHotspot;
  x: number;
  z: number;
  heading: number;
  tx: number;
  tz: number;
  targetX: number;
  targetZ: number;
  speed: number;
  pace: number;
  phase: number;
  pause: number;
  scale: number;
  look: { shirt: number; pants: number; skin: number; hair: number };
  dodgeTime: number;
  dodgeCooldown: number;
  dodgeVX: number;
  dodgeVZ: number;
  yOffset: number;
  lean: number;
}

interface HazardThreat {
  /** Unit vector pointing away from the hazard / its travel path. */
  awayX: number;
  awayZ: number;
  /** Lateral dodge side along the walker's side axis (-1 or +1). */
  side: number;
  radius: number;
  urgency: number;
  overlapping: boolean;
}

/** Assess one hazard against a walker. Moving hazards use a
 * speed-scaled lookahead and relative-velocity closest approach; the dodge
 * side comes from the hazard's own travel direction so pedestrians step out
 * of the car's path rather than following their own path tangent. */
function assessHazard(
  px: number,
  pz: number,
  ptx: number,
  ptz: number,
  pspeed: number,
  h: LifeHazard,
): HazardThreat | null {
  const radius = Math.max(0.2, h.radius);
  const dx = px - h.x;
  const dz = pz - h.z;
  const dist = Math.hypot(dx, dz);
  const hvx = h.vx ?? 0;
  const hvz = h.vz ?? 0;
  const hSpeed = Math.hypot(hvx, hvz);
  // Walker's side axis: positive sideShift moves along (-tz, tx).
  const sideX = -ptz;
  const sideZ = ptx;
  const sideDot = dx * sideX + dz * sideZ;
  if (hSpeed > 0.8) {
    const lookahead = radius + 2 + hSpeed * 2.2;
    if (dist > lookahead) return null;
    const pvx = ptx * pspeed;
    const pvz = ptz * pspeed;
    const rvx = pvx - hvx;
    const rvz = pvz - hvz;
    const denom = rvx * rvx + rvz * rvz;
    if (denom < 1e-5) return null;
    const horizon = Math.max(1.2, Math.min(3.6, (dist - radius) / Math.max(hSpeed, 1.5) + 0.8));
    const tca = Math.max(0, Math.min(horizon, -(dx * rvx + dz * rvz) / denom));
    const closest = Math.hypot(dx + rvx * tca, dz + rvz * tca);
    const clear = radius + 0.85;
    const overlapping = dist < radius + 0.35;
    if (closest > clear && !overlapping) return null;
    // Step perpendicular to the hazard's travel, to the side the walker is
    // already on (away from the oncoming path). On a dead-centre hit fall
    // back to the walker's own lateral offset.
    const hrX = -hvz / hSpeed;
    const hrZ = hvx / hSpeed;
    let hLat = dx * hrX + dz * hrZ;
    if (Math.abs(hLat) < 0.05) hLat = sideDot;
    let awayX: number;
    let awayZ: number;
    if (Math.abs(hLat) < 0.05) {
      const sgn = sideDot >= 0 ? 1 : -1;
      awayX = sideX * sgn;
      awayZ = sideZ * sgn;
    } else {
      const sgn = hLat >= 0 ? 1 : -1;
      awayX = hrX * sgn;
      awayZ = hrZ * sgn;
    }
    const proj = awayX * sideX + awayZ * sideZ;
    const side = Math.abs(proj) > 0.15
      ? (proj >= 0 ? 1 : -1)
      : (sideDot >= 0 ? 1 : -1);
    const urgency = 1 / (0.25 + tca) + (closest < radius + 0.4 ? 2 : 0) + (overlapping ? 4 : 0);
    return { awayX, awayZ, side, radius, urgency, overlapping };
  }
  const trigger = radius + 2.0;
  if (dist > trigger) return null;
  const overlapping = dist < radius + 0.35;
  const side = sideDot >= 0 ? 1 : -1;
  const awayX = dist > 0.01 ? dx / dist : sideX * side;
  const awayZ = dist > 0.01 ? dz / dist : sideZ * side;
  return {
    awayX, awayZ, side, radius,
    urgency: 1 / (0.2 + dist) + (overlapping ? 4 : 0),
    overlapping,
  };
}

const pickIndex = (rng: Rng, n: number) => Math.min(n - 1, Math.floor(rng() * n));

export class PedestrianSim {
  readonly network: Network;
  private readonly agents: PedAgent[] = [];
  private readonly rng: Rng;
  private readonly states: PedestrianState[] = [];
  private readonly crowd: CrowdAgent[] = [];
  private readonly hotspotSamples = new Map<string, Array<{ x: number; z: number }>>();
  private readonly isWater?: (x: number, z: number) => boolean;
  private readonly dryLanes = new Map<NetworkPath, number[]>();

  constructor(graph: RoadGraph, opts: PedestrianSimOptions) {
    this.rng = mulberry32(opts.seed ?? 0x0b0a71c5);
    this.isWater = opts.isWater;
    const isWater = opts.isWater;
    const edgeWet = (edge: RoadGraph["edges"][number]): boolean => {
      if (!isWater || !Array.isArray(edge.points) || edge.points.length < 2) {
        return false;
      }
      const pts = edge.points;
      if (isWater(pts[0]![0], pts[0]![1])) return true;
      for (let i = 1; i < pts.length; i++) {
        const [x0, z0] = pts[i - 1]!;
        const [x1, z1] = pts[i]!;
        const len = Math.hypot(x1 - x0, z1 - z0);
        const steps = Math.max(1, Math.ceil(len / 1.5));
        for (let j = 1; j <= steps; j++) {
          const t = j / steps;
          if (isWater(x0 + (x1 - x0) * t, z0 + (z1 - z0) * t)) return true;
        }
      }
      return false;
    };
    this.network = buildNetwork(graph, opts.bounds, {
      filter: (e) =>
        WALK_CLASSES.has(e.class ?? "") &&
        (e.layer ?? 0) === 0 &&
        e.elev !== "tunnel" &&
        e.elev !== "bridge" &&
        e.class !== "construction" &&
        e.length !== 0 &&
        !edgeWet(e),
      minComponentLength: opts.minComponentLength ?? 0,
    });
    this.filterDryLanes();
    this.spawn(opts.count ?? 34, opts.focus);
    const hotspots = opts.hotspots ?? [];
    this.buildHotspotSamples(hotspots);
    this.spawnCrowd(hotspots);
    this.snapshot();
  }

  private dry(x: number, z: number): boolean {
    return !this.isWater || !this.isWater(x, z);
  }

  private laneChoices(path: NetworkPath): number[] {
    return this.dryLanes.get(path) ?? lanesFor(path.class);
  }

  /** Drop network paths whose every sidewalk lane dips into water, and record
   * the land-only lane offsets for the remaining paths. A promenade edge can
   * sit dry on the centreline while one lateral lane lands in the lake. */
  private filterDryLanes(): void {
    const isWater = this.isWater;
    if (!isWater) return;
    const kept: NetworkPath[] = [];
    for (const path of this.network.paths) {
      const lanes = lanesFor(path.class).filter((lane) => {
        const n = Math.max(2, Math.ceil(path.length / 2.0));
        for (let i = 0; i <= n; i++) {
          const s = samplePath(path, (i / n) * path.length, 1);
          const x = s.x - s.tz * lane;
          const z = s.z + s.tx * lane;
          if (isWater(x, z)) return false;
        }
        return true;
      });
      if (!lanes.length) continue;
      this.dryLanes.set(path, lanes);
      kept.push(path);
    }
    this.network.paths = kept;
    const incident = new Map<string, number[]>();
    kept.forEach((p, i) => {
      for (const node of [p.a, p.b]) {
        const list = incident.get(node);
        if (list) list.push(i);
        else incident.set(node, [i]);
      }
    });
    this.network.incident = incident;
  }

  /** Sample walkable network points inside each hotspot so tourists spread
   * along the promenade/streets instead of bunching around one point. */
  private buildHotspotSamples(hotspots: readonly LivelinessHotspot[]): void {
    for (const h of hotspots) {
      const seen = new Set<string>();
      const pts: Array<{ x: number; z: number }> = [];
      for (const path of this.network.paths) {
        let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
        for (const [px, pz] of path.points) {
          if (px < minX) minX = px;
          if (px > maxX) maxX = px;
          if (pz < minZ) minZ = pz;
          if (pz > maxZ) maxZ = pz;
        }
        if (maxX < h.x - h.radius || minX > h.x + h.radius ||
            maxZ < h.z - h.radius || minZ > h.z + h.radius) continue;
        const n = Math.max(1, Math.ceil(path.length / 3));
        for (let i = 0; i <= n; i++) {
          const s = samplePath(path, (i / n) * path.length, 1);
          if (Math.hypot(s.x - h.x, s.z - h.z) > h.radius) continue;
          if (!this.dry(s.x, s.z)) continue;
          const key = `${Math.round(s.x / 2)},${Math.round(s.z / 2)}`;
          if (seen.has(key)) continue;
          seen.add(key);
          pts.push({ x: s.x, z: s.z });
        }
      }
      if (pts.length) this.hotspotSamples.set(h.id, pts);
    }
  }

  private spawnCrowd(hotspots: readonly LivelinessHotspot[]): void {
    for (const h of hotspots) {
      for (const perf of h.performers) {
        if (!this.dry(perf.x, perf.z)) continue;
        const statue = perf.kind === "living_statue";
        this.crowd.push({
          role: perf.kind,
          hotspot: h,
          x: perf.x,
          z: perf.z,
          heading: perf.heading,
          tx: Math.sin(perf.heading),
          tz: Math.cos(perf.heading),
          targetX: perf.x,
          targetZ: perf.z,
          speed: 0,
          pace: 0,
          phase: this.rng() * Math.PI * 2,
          pause: 0,
          scale: statue ? 1.02 : 0.94 + this.rng() * 0.12,
          dodgeTime: -1,
          dodgeCooldown: 0,
          dodgeVX: 0,
          dodgeVZ: 0,
          yOffset: 0,
          lean: 0,
          look: statue
            ? { shirt: 2, pants: 4, skin: 3, hair: 4 }
            : {
                shirt: pickIndex(this.rng, PED_SHIRT_COUNT),
                pants: pickIndex(this.rng, PED_PANTS_COUNT),
                skin: pickIndex(this.rng, PED_SKIN_COUNT),
                hair: pickIndex(this.rng, PED_HAIR_COUNT),
              },
        });
      }
      const spread = Math.min(h.radius * 0.55, 20);
      const samples = this.hotspotSamples.get(h.id);
      for (let i = 0; i < h.crowd; i++) {
        let x = NaN;
        let z = NaN;
        for (let attempt = 0; attempt < 24; attempt++) {
          if (samples && samples.length) {
            // Stride through the sampled path points so the group fans out
            // along the whole hotspot instead of piling up at its centre.
            const idx = Math.floor(((i + this.rng() * 0.8) / Math.max(1, h.crowd)) * samples.length) % samples.length;
            const s = samples[idx]!;
            const jitter = attempt < 8 ? 1.4 : 0;
            const cx = s.x + (this.rng() - 0.5) * jitter;
            const cz = s.z + (this.rng() - 0.5) * jitter;
            if (this.dry(cx, cz)) { x = cx; z = cz; break; }
          } else {
            const ang = this.rng() * Math.PI * 2;
            const r = Math.sqrt(this.rng()) * spread;
            const cx = h.x + Math.cos(ang) * r;
            const cz = h.z + Math.sin(ang) * r;
            if (this.dry(cx, cz)) { x = cx; z = cz; break; }
          }
        }
        if (!Number.isFinite(x) || !Number.isFinite(z)) continue;
        const heading = this.rng() * Math.PI * 2;
        this.crowd.push({
          role: "tourist",
          hotspot: h,
          x,
          z,
          heading,
          tx: Math.sin(heading),
          tz: Math.cos(heading),
          targetX: x,
          targetZ: z,
          speed: 0,
          pace: 0.55 + this.rng() * 0.5,
          phase: this.rng() * Math.PI * 2,
          pause: this.rng() < 0.55 ? this.rng() * 6 : 0,
          scale: 0.92 + this.rng() * 0.16,
          dodgeTime: -1,
          dodgeCooldown: 0,
          dodgeVX: 0,
          dodgeVZ: 0,
          yOffset: 0,
          lean: 0,
          look: {
            shirt: pickIndex(this.rng, PED_SHIRT_COUNT),
            pants: pickIndex(this.rng, PED_PANTS_COUNT),
            skin: pickIndex(this.rng, PED_SKIN_COUNT),
            hair: pickIndex(this.rng, PED_HAIR_COUNT),
          },
        });
      }
    }
  }

  private pickCrowdTarget(a: CrowdAgent): void {
    const samples = this.hotspotSamples.get(a.hotspot.id);
    if (samples && samples.length) {
      for (let attempt = 0; attempt < 12; attempt++) {
        const s = samples[pickIndex(this.rng, samples.length)]!;
        if (this.dry(s.x, s.z)) {
          a.targetX = s.x;
          a.targetZ = s.z;
          return;
        }
      }
      a.targetX = a.x;
      a.targetZ = a.z;
      return;
    }
    const r = Math.min(a.hotspot.radius * 0.5, 16);
    for (let attempt = 0; attempt < 20; attempt++) {
      const ang = this.rng() * Math.PI * 2;
      const dist = Math.sqrt(this.rng()) * r;
      const tx = a.hotspot.x + Math.cos(ang) * dist;
      const tz = a.hotspot.z + Math.sin(ang) * dist;
      if (this.dry(tx, tz)) {
        a.targetX = tx;
        a.targetZ = tz;
        return;
      }
    }
    a.targetX = a.x;
    a.targetZ = a.z;
  }

  private updateCrowd(
    a: CrowdAgent,
    step: number,
    hazards: readonly LifeHazard[],
  ): void {
    a.dodgeCooldown = Math.max(0, a.dodgeCooldown - step);
    // Hazard assessment applies to everyone, including stationary performers.
    let danger: HazardThreat | null = null;
    const ptx = a.tx;
    const ptz = a.tz;
    const pspeed = a.role === "tourist" ? a.speed : 0;
    for (const h of hazards) {
      const threat = assessHazard(a.x, a.z, ptx, ptz, pspeed, h);
      if (!threat) continue;
      if (threat.overlapping) {
        const overlap = threat.radius + 0.35 - Math.hypot(a.x - h.x, a.z - h.z);
        if (overlap > 0) {
          const nx = a.x + threat.awayX * overlap * 0.75;
          const nz = a.z + threat.awayZ * overlap * 0.75;
          if (this.dry(nx, nz)) { a.x = nx; a.z = nz; }
          a.yOffset = Math.max(a.yOffset, 0.22);
        }
      }
      if (!danger || threat.urgency > danger.urgency) danger = threat;
    }
    if (danger && a.dodgeTime < 0 && a.dodgeCooldown <= 0) {
      const rightDot = danger.awayX * -ptz + danger.awayZ * ptx;
      const dirSign = rightDot >= 0 ? 1 : -1;
      const speed = a.role === "tourist" ? 4.2 : 3.0;
      a.dodgeTime = 0;
      a.dodgeCooldown = 0.55;
      a.dodgeVX = danger.awayX * speed;
      a.dodgeVZ = danger.awayZ * speed;
      a.lean = dirSign * 0.42;
    }
    if (a.dodgeTime >= 0) {
      const DODGE_DURATION = 0.52;
      a.dodgeTime += step;
      const t = Math.min(1, a.dodgeTime / DODGE_DURATION);
      a.yOffset = Math.max(a.yOffset * (1 - t), 4 * 0.52 * t * (1 - t));
      if (t >= 1) {
        a.dodgeTime = -1;
        a.yOffset = 0;
        a.lean = 0;
      }
    }
    if (Math.abs(a.dodgeVX) + Math.abs(a.dodgeVZ) > 0.02) {
      const nx = a.x + a.dodgeVX * step;
      const nz = a.z + a.dodgeVZ * step;
      if (this.dry(nx, nz)) { a.x = nx; a.z = nz; }
      else { a.dodgeVX = 0; a.dodgeVZ = 0; }
      const decay = Math.exp(-5.5 * step);
      a.dodgeVX *= decay;
      a.dodgeVZ *= decay;
    }
    const dodging = a.dodgeTime >= 0;
    if (a.role !== "tourist") {
      // Performers hold their pose, but step back to their spot after being
      // shoved; tiny breathing sway via phase.
      a.phase += step * 1.2;
      const hx = a.targetX - a.x;
      const hz = a.targetZ - a.z;
      const hd = Math.hypot(hx, hz);
      if (!dodging && !danger && hd > 0.05) {
        const move = Math.min(hd, 1.4 * step);
        const nx = a.x + (hx / hd) * move;
        const nz = a.z + (hz / hd) * move;
        if (this.dry(nx, nz)) { a.x = nx; a.z = nz; }
      }
      return;
    }
    if (a.pause > 0) {
      a.pause = Math.max(0, a.pause - step);
    } else if (this.rng() < step * 0.04) {
      a.pause = 1.5 + this.rng() * 5;
    }
    const dx = a.targetX - a.x;
    const dz = a.targetZ - a.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 0.5) {
      if (a.pause <= 0 && this.rng() < step * 0.9) this.pickCrowdTarget(a);
    }
    const target = a.pause > 0 ? 0 : dodging ? a.pace * 0.35 : a.pace;
    if (a.speed < target) a.speed = Math.min(target, a.speed + 2.5 * step);
    else a.speed = Math.max(target, a.speed - (dodging ? 12 : 4.5) * step);
    if (a.speed > 0.02 && dist > 0.15) {
      const ux = dx / dist, uz = dz / dist;
      a.tx = ux; a.tz = uz;
      const targetHeading = Math.atan2(ux, uz);
      let delta = targetHeading - a.heading;
      while (delta > Math.PI) delta -= Math.PI * 2;
      while (delta < -Math.PI) delta += Math.PI * 2;
      a.heading += delta * Math.min(1, step * 5);
      const nx = a.x + ux * a.speed * step;
      const nz = a.z + uz * a.speed * step;
      if (this.dry(nx, nz)) {
        a.x = nx;
        a.z = nz;
        a.phase += a.speed * step * 4.6;
      } else {
        a.targetX = a.x;
        a.targetZ = a.z;
      }
    }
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
        const lanes = this.laneChoices(path);
        if (!lanes.length) continue;
        const lane = lanes[Math.floor(this.rng() * lanes.length)]!;
        const s = samplePath(path, along, dir);
        const f = samplePath(path, along, 1);
        const x = f.x - f.tz * lane;
        const z = f.z + f.tx * lane;
        if (!this.dry(x, z)) continue;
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
          dodgeTime: -1,
          dodgeFrom: 0,
          dodgeTo: 0,
          dodgeCooldown: 0,
          yOffset: 0,
          lean: 0,
          pushX: 0,
          pushZ: 0,
        });
        placed = true;
      }
    }
  }

  private worldPos(agent: PedAgent) {
    const s = samplePath(agent.path, agent.along, agent.dir);
    // Lane offsets are physical (relative to the path's forward tangent) so
    // reversing direction never teleports a walker to the opposite bank.
    const f = samplePath(agent.path, agent.along, 1);
    return {
      ...s,
      x: f.x - f.tz * (agent.lane + agent.sideShift) + agent.pushX,
      z: f.z + f.tx * (agent.lane + agent.sideShift) + agent.pushZ,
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
      a.dodgeCooldown = Math.max(0, a.dodgeCooldown - step);
      const here = this.worldPos(a);
      if (a.dodgeTime >= 0) {
        // Ballistic side-hop: fast lateral dash + arc, no forward stall.
        const DODGE_DURATION = 0.52;
        a.dodgeTime += step;
        const t = Math.min(1, a.dodgeTime / DODGE_DURATION);
        const ease = 1 - (1 - t) * (1 - t) * (1 - t);
        a.sideShift = a.dodgeFrom + (a.dodgeTo - a.dodgeFrom) * ease;
        const peak = 0.52;
        a.yOffset = 4 * peak * t * (1 - t);
        const dir = Math.sign(a.dodgeTo - a.dodgeFrom) || 1;
        a.lean = dir * 0.42 * Math.sin(Math.PI * t);
        if (t >= 1) {
          a.dodgeTime = -1;
          a.dodgeCooldown = 0.45;
          a.yOffset = 0;
          a.lean = 0;
        }
      } else {
        let danger: HazardThreat | null = null;
        // Use the actual travel tangent (including direction sign) for the
        // relative-velocity prediction and lateral side.
        const ptx = here.tx * a.dir;
        const ptz = here.tz * a.dir;
        for (const h of hazards) {
          const threat = assessHazard(here.x, here.z, ptx, ptz, a.speed, h);
          if (!threat) continue;
          // Overlap push-out works even during dodge cooldown so a car can
          // never drive straight through a pedestrian.
          if (threat.overlapping) {
            const overlap = threat.radius + 0.35
              - Math.hypot(here.x - h.x, here.z - h.z);
            if (overlap > 0) {
              a.pushX += threat.awayX * overlap * 0.65;
              a.pushZ += threat.awayZ * overlap * 0.65;
              a.yOffset = Math.max(a.yOffset, 0.22);
            }
          }
          if (!danger || threat.urgency > danger.urgency) danger = threat;
        }
        if (danger && a.dodgeCooldown <= 0) {
          a.dodgeTime = 0;
          a.dodgeFrom = a.sideShift;
          const width = Math.max(1.25, danger.radius + 1.15);
          a.dodgeTo = danger.side * width;
        } else {
          // Drift back to the lane once the hazard is gone.
          const back = 1.35 * step;
          a.sideShift -= Math.sign(a.sideShift) * Math.min(Math.abs(a.sideShift), back);
          if (a.dodgeTime < 0) a.yOffset = 0;
        }
      }
      // Never let a dodge/shove carry a walker off the bank into water:
      // reset lateral offsets to the pre-validated dry lane.
      const check = this.worldPos(a);
      if (!this.dry(check.x, check.z)) {
        a.sideShift = 0;
        a.pushX = 0;
        a.pushZ = 0;
        a.dodgeTime = -1;
        a.yOffset = 0;
        a.lean = 0;
        a.dodgeCooldown = Math.max(a.dodgeCooldown, 0.25);
      }
      // Recover the overlap push smoothly once the hazard has passed.
      if (Math.abs(a.pushX) + Math.abs(a.pushZ) > 1e-4) {
        const decay = Math.exp(-3.5 * step);
        a.pushX *= decay;
        a.pushZ *= decay;
      }
      const dodging = a.dodgeTime >= 0;
      const target = a.pause > 0 ? 0 : dodging ? a.pace * 0.35 : a.pace;
      if (a.speed < target) a.speed = Math.min(target, a.speed + 3.0 * step);
      else a.speed = Math.max(target, a.speed - (dodging ? 12.0 : 6.0) * step);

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
    for (const a of this.crowd) this.updateCrowd(a, step, hazards);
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
    const lanes = this.laneChoices(next);
    a.lane = lanes[Math.floor(this.rng() * lanes.length)] ?? 0;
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
        prev.yOffset = a.yOffset; prev.lean = a.lean;
        prev.dodging = a.dodgeTime >= 0;
      } else {
        this.states.push({
          x: s.x, z: s.z, tx: s.tx, tz: s.tz,
          heading, phase: a.phase, speed: a.speed,
          moving: a.speed > 0.15, scale: a.scale, look: a.look,
          yOffset: a.yOffset, lean: a.lean, dodging: a.dodgeTime >= 0,
        });
      }
    }
    const offset = this.agents.length;
    for (let i = 0; i < this.crowd.length; i++) {
      const a = this.crowd[i]!;
      const idx = offset + i;
      const heading = a.role === "tourist" ? a.heading : a.heading;
      const moving = a.role === "tourist" && a.speed > 0.15;
      const prev = this.states[idx];
      if (prev) {
        prev.x = a.x; prev.z = a.z; prev.tx = a.tx; prev.tz = a.tz;
        prev.heading = heading; prev.phase = a.phase;
        prev.speed = a.speed; prev.moving = moving;
        prev.scale = a.scale; prev.look = a.look;
        prev.yOffset = (a.role === "living_statue" ? 0.3 : 0) + a.yOffset;
        prev.lean = a.lean; prev.dodging = a.dodgeTime >= 0;
        prev.role = a.role;
      } else {
        this.states.push({
          x: a.x, z: a.z, tx: a.tx, tz: a.tz,
          heading, phase: a.phase, speed: a.speed,
          moving, scale: a.scale, look: a.look,
          yOffset: (a.role === "living_statue" ? 0.3 : 0) + a.yOffset,
          lean: a.lean, dodging: a.dodgeTime >= 0, role: a.role,
        });
      }
    }
    this.states.length = offset + this.crowd.length;
  }

  get pedestrians(): readonly PedestrianState[] {
    return this.states;
  }

  snapshotPedestrians(): PedestrianState[] {
    return this.states.map((s) => ({ ...s, look: { ...s.look } }));
  }
}
