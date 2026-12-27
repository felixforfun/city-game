/** Shoreline proximity from baked water meshes. Water geometry carries the
 * exact lake/basin outline, so boundary edges (edges used by a single
 * triangle) give a cheap point cloud for gating harbor ambience to places
 * where the player can actually hear the water. */

import type * as THREE from "three";

export interface ShoreProximityOptions {
  /** Full strength within this distance of the water edge (metres). */
  near?: number;
  /** Zero beyond this distance (metres). */
  far?: number;
  /** Spatial hash cell size (metres). */
  cell?: number;
  /** Spacing of sampled points along long shoreline edges (metres). */
  sample?: number;
}

const DEFAULT_NEAR = 8;
const DEFAULT_FAR = 60;
const DEFAULT_CELL = 20;
const DEFAULT_SAMPLE = 4;

export class ShoreProximity {
  private readonly near: number;
  private readonly far: number;
  private readonly cell: number;
  private readonly sample: number;
  private readonly cells = new Map<string, Array<[number, number]>>();
  private count = 0;

  constructor(opts: ShoreProximityOptions = {}) {
    this.near = Math.max(0, opts.near ?? DEFAULT_NEAR);
    this.far = Math.max(this.near + 0.1, opts.far ?? DEFAULT_FAR);
    this.cell = Math.max(1, opts.cell ?? DEFAULT_CELL);
    this.sample = Math.max(0.5, opts.sample ?? DEFAULT_SAMPLE);
  }

  get pointCount(): number {
    return this.count;
  }

  addPoint(x: number, z: number): void {
    if (!Number.isFinite(x) || !Number.isFinite(z)) return;
    const cx = Math.floor(x / this.cell);
    const cz = Math.floor(z / this.cell);
    const key = `${cx},${cz}`;
    let bucket = this.cells.get(key);
    if (!bucket) {
      bucket = [];
      this.cells.set(key, bucket);
    }
    bucket.push([x, z]);
    this.count++;
  }

  /** Extract boundary edges of a triangle mesh and register their vertices. */
  addGeometry(geometry: THREE.BufferGeometry): void {
    const pos = geometry.getAttribute("position");
    if (!pos) return;
    const index = geometry.index;
    const triCount = index ? Math.floor(index.count / 3) : Math.floor(pos.count / 3);
    const edges = new Map<string, number>();
    const vertexKey = (i: number): string => {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const z = pos.getZ(i);
      return `${Math.round(x * 1000)},${Math.round(y * 1000)},${Math.round(z * 1000)}`;
    };
    const addEdge = (a: number, b: number) => {
      const ka = vertexKey(a);
      const kb = vertexKey(b);
      const key = ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`;
      edges.set(key, (edges.get(key) ?? 0) + 1);
    };
    for (let t = 0; t < triCount; t++) {
      const ia = index ? index.getX(t * 3) : t * 3;
      const ib = index ? index.getX(t * 3 + 1) : t * 3 + 1;
      const ic = index ? index.getX(t * 3 + 2) : t * 3 + 2;
      addEdge(ia, ib);
      addEdge(ib, ic);
      addEdge(ic, ia);
    }
    for (const [key, uses] of edges) {
      if (uses !== 1) continue;
      const [ka, kb] = key.split("|");
      const [ax, , az] = ka!.split(",").map(Number);
      const [bx, , bz] = kb!.split(",").map(Number);
      const x0 = ax! / 1000, z0 = az! / 1000;
      const x1 = bx! / 1000, z1 = bz! / 1000;
      const len = Math.hypot(x1 - x0, z1 - z0);
      const steps = Math.max(1, Math.ceil(len / this.sample));
      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        this.addPoint(x0 + (x1 - x0) * t, z0 + (z1 - z0) * t);
      }
    }
  }

  /** 0..1 proximity to the nearest shoreline point (smooth falloff). */
  proximityAt(x: number, z: number): number {
    if (!this.count || !Number.isFinite(x) || !Number.isFinite(z)) return 0;
    const reach = Math.ceil(this.far / this.cell);
    const cx = Math.floor(x / this.cell);
    const cz = Math.floor(z / this.cell);
    let bestSq = this.far * this.far;
    for (let dz = -reach; dz <= reach; dz++) {
      for (let dx = -reach; dx <= reach; dx++) {
        const bucket = this.cells.get(`${cx + dx},${cz + dz}`);
        if (!bucket) continue;
        for (const [px, pz] of bucket) {
          const ddx = px - x;
          const ddz = pz - z;
          const d2 = ddx * ddx + ddz * ddz;
          if (d2 < bestSq) bestSq = d2;
        }
      }
    }
    const d = Math.sqrt(bestSq);
    if (d <= this.near) return 1;
    if (d >= this.far) return 0;
    const t = (d - this.near) / (this.far - this.near);
    return 1 - t * t * (3 - 2 * t);
  }
}
