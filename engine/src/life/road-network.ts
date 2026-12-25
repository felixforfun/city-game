/** Lightweight road-network view over build/roads.graph.json for ambient
 * traffic and pedestrians. Pure TypeScript (no three/Rapier) so the
 * simulation can be unit-tested headlessly. */

export type Vec2 = [number, number];

export interface GraphEdge {
  a: number | string;
  b: number | string;
  way?: string;
  length?: number;
  class?: string;
  oneway?: boolean;
  maxspeed?: number | null;
  car?: boolean;
  layer?: number;
  elev?: string;
  name?: string;
  points: Vec2[];
}

export interface RoadGraph {
  nodes?: Record<string, Vec2>;
  edges: GraphEdge[];
  names?: unknown;
}

export interface WorldBounds {
  minX: number;
  minZ: number;
  maxX: number;
  maxZ: number;
}

export interface NetworkPath {
  edge: GraphEdge;
  a: string;
  b: string;
  points: Vec2[];
  cum: number[];
  length: number;
  class: string;
}

export interface Network {
  paths: NetworkPath[];
  /** Undirected adjacency: node id -> path indices touching the node. */
  incident: Map<string, number[]>;
}

export interface Sample {
  x: number;
  z: number;
  /** Unit tangent in the direction of travel. */
  tx: number;
  tz: number;
}

export type Rng = () => number;

export function mulberry32(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function pointsInside(points: Vec2[], bounds: WorldBounds): boolean {
  for (const [x, z] of points) {
    if (!(x >= bounds.minX && x <= bounds.maxX &&
          z >= bounds.minZ && z <= bounds.maxZ)) return false;
  }
  return true;
}

function makePath(edge: GraphEdge, bounds: WorldBounds): NetworkPath | null {
  if (!Array.isArray(edge.points) || edge.points.length < 2) return null;
  if (!pointsInside(edge.points, bounds)) return null;
  const points: Vec2[] = edge.points.map(([x, z]) => [x, z]);
  const cum = [0];
  for (let i = 1; i < points.length; i++) {
    const [x0, z0] = points[i - 1]!;
    const [x1, z1] = points[i]!;
    cum.push(cum[i - 1]! + Math.hypot(x1 - x0, z1 - z0));
  }
  const length = cum[cum.length - 1]!;
  if (!(length > 0.5) || !Number.isFinite(length)) return null;
  return {
    edge,
    a: String(edge.a),
    b: String(edge.b),
    points,
    cum,
    length,
    class: edge.class ?? "unclassified",
  };
}

/** Keep whole connected components whose total length reaches the minimum.
 * Isolated one-edge stubs (parking aisles, clipped dead ends) are dropped
 * so ambient cars spend their time on real streets. */
function filterComponents(paths: NetworkPath[], minLength: number): NetworkPath[] {
  if (minLength <= 0) return paths;
  const adj = new Map<string, number[]>();
  const touch = (node: string, i: number) => {
    const list = adj.get(node);
    if (list) list.push(i);
    else adj.set(node, [i]);
  };
  paths.forEach((p, i) => { touch(p.a, i); touch(p.b, i); });
  const seen = new Set<number>();
  const keep = new Set<number>();
  for (let i = 0; i < paths.length; i++) {
    if (seen.has(i)) continue;
    const stack = [i];
    const comp: number[] = [];
    seen.add(i);
    while (stack.length) {
      const cur = stack.pop()!;
      comp.push(cur);
      const p = paths[cur]!;
      for (const node of [p.a, p.b]) {
        for (const j of adj.get(node) ?? []) {
          if (!seen.has(j)) { seen.add(j); stack.push(j); }
        }
      }
    }
    const total = comp.reduce((s, j) => s + paths[j]!.length, 0);
    if (total >= minLength) for (const j of comp) keep.add(j);
  }
  return paths.filter((_, i) => keep.has(i));
}

export interface NetworkOptions {
  /** Extra edge filter; default accepts any edge passing the bounds test. */
  filter?: (edge: GraphEdge) => boolean;
  /** Drop connected components shorter than this many metres (0 keeps all). */
  minComponentLength?: number;
}

export function buildNetwork(
  graph: RoadGraph,
  bounds: WorldBounds,
  opts: NetworkOptions = {},
): Network {
  const paths: NetworkPath[] = [];
  for (const edge of graph.edges ?? []) {
    if (opts.filter && !opts.filter(edge)) continue;
    const path = makePath(edge, bounds);
    if (path) paths.push(path);
  }
  const kept = filterComponents(paths, opts.minComponentLength ?? 0);
  const incident = new Map<string, number[]>();
  kept.forEach((p, i) => {
    for (const node of [p.a, p.b]) {
      const list = incident.get(node);
      if (list) list.push(i);
      else incident.set(node, [i]);
    }
  });
  return { paths: kept, incident };
}

/** Sample a path at arc length `s` (metres from a) in the direction `dir`. */
export function samplePath(path: NetworkPath, s: number, dir: 1 | -1 = 1): Sample {
  const clamped = Math.max(0, Math.min(path.length, s));
  let lo = 0;
  let hi = path.cum.length - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (path.cum[mid]! <= clamped) lo = mid;
    else hi = mid;
  }
  const i = Math.min(lo, path.points.length - 2);
  const p0 = path.points[i]!;
  const p1 = path.points[i + 1]!;
  const segLen = path.cum[i + 1]! - path.cum[i]!;
  const t = segLen > 1e-9 ? (clamped - path.cum[i]!) / segLen : 0;
  const x = p0[0] + (p1[0] - p0[0]) * t;
  const z = p0[1] + (p1[1] - p0[1]) * t;
  let tx = p1[0] - p0[0];
  let tz = p1[1] - p0[1];
  const norm = Math.hypot(tx, tz);
  if (norm > 1e-9) { tx /= norm; tz /= norm; } else { tx = 1; tz = 0; }
  // Reverse tangent when walking the path from b to a.
  return dir === 1 ? { x, z, tx, tz } : { x, z, tx: -tx, tz: -tz };
}

/** Direction of a path leaving `node` (tangent at the node). */
export function outgoingDirection(path: NetworkPath, node: string): { dir: 1 | -1; tx: number; tz: number } {
  if (path.a === node) {
    const s = samplePath(path, 0, 1);
    return { dir: 1, tx: s.tx, tz: s.tz };
  }
  const s = samplePath(path, path.length, -1);
  return { dir: -1, tx: s.tx, tz: s.tz };
}

export function pickWeighted<T>(items: T[], weights: number[], rng: Rng): T | null {
  if (!items.length) return null;
  let total = 0;
  for (const w of weights) total += Math.max(0, w);
  if (!(total > 0)) return items[Math.floor(rng() * items.length) % items.length] ?? null;
  let r = rng() * total;
  for (let i = 0; i < items.length; i++) {
    r -= Math.max(0, weights[i] ?? 0);
    if (r <= 0) return items[i] ?? null;
  }
  return items[items.length - 1] ?? null;
}
