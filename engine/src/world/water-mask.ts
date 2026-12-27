/** Point-in-water test built from the baked water meshes.

 * Water bodies are flat triangulated polygons at their water level; a 2D XZ
 * point-in-triangle test is enough to keep pedestrians/crowd targets off the
 * lake and harbor basins. Triangles are indexed in a bounding-volume
 * hierarchy: the lake mesh contains thousands of huge shoreline triangles,
 * so scanning a global "large" list per query froze the main thread for
 * minutes while pedestrians were spawned. */

import type * as THREE from "three";

interface Tri {
  ax: number; az: number;
  bx: number; bz: number;
  cx: number; cz: number;
  minX: number; maxX: number;
  minZ: number; maxZ: number;
  centroidX: number; centroidZ: number;
}

interface BvhNode {
  minX: number; maxX: number;
  minZ: number; maxZ: number;
  /** Triangle range in `order` for leaves; -1 for internal nodes. */
  start: number;
  count: number;
  left: number;
  right: number;
}

const LEAF_SIZE = 8;

function pointInTri(x: number, z: number, t: Tri): boolean {
  const d1 = (x - t.bx) * (t.az - t.bz) - (t.ax - t.bx) * (z - t.bz);
  const d2 = (x - t.cx) * (t.bz - t.cz) - (t.bx - t.cx) * (z - t.cz);
  const d3 = (x - t.ax) * (t.cz - t.az) - (t.cx - t.ax) * (z - t.az);
  const hasNeg = d1 < 0 || d2 < 0 || d3 < 0;
  const hasPos = d1 > 0 || d2 > 0 || d3 > 0;
  // boundary counts as water as well
  return !(hasNeg && hasPos);
}

export class WaterMask {
  private readonly tris: Tri[] = [];
  private order: number[] = [];
  private readonly nodes: BvhNode[] = [];
  private builtCount = -1;
  private count = 0;

  addGeometry(geometry: THREE.BufferGeometry): void {
    const pos = geometry.getAttribute("position");
    if (!pos) return;
    const index = geometry.index;
    const triCount = index ? Math.floor(index.count / 3) : Math.floor(pos.count / 3);
    for (let t = 0; t < triCount; t++) {
      const ia = index ? index.getX(t * 3) : t * 3;
      const ib = index ? index.getX(t * 3 + 1) : t * 3 + 1;
      const ic = index ? index.getX(t * 3 + 2) : t * 3 + 2;
      const ax = pos.getX(ia), az = pos.getZ(ia);
      const bx = pos.getX(ib), bz = pos.getZ(ib);
      const cx = pos.getX(ic), cz = pos.getZ(ic);
      if (![ax, az, bx, bz, cx, cz].every(Number.isFinite)) continue;
      this.tris.push({
        ax, az, bx, bz, cx, cz,
        minX: Math.min(ax, bx, cx), maxX: Math.max(ax, bx, cx),
        minZ: Math.min(az, bz, cz), maxZ: Math.max(az, bz, cz),
        centroidX: (ax + bx + cx) / 3,
        centroidZ: (az + bz + cz) / 3,
      });
      this.count++;
    }
    // New geometry invalidates an existing hierarchy.
    this.builtCount = -1;
  }

  get triangleCount(): number {
    return this.count;
  }

  private ensureBuilt(): void {
    if (this.builtCount === this.count) return;
    this.builtCount = this.count;
    this.nodes.length = 0;
    this.order = Array.from({ length: this.tris.length }, (_, i) => i);
    if (!this.tris.length) return;
    this.buildNode(0, this.order.length);
  }

  private buildNode(start: number, end: number): number {
    const tris = this.tris;
    const order = this.order;
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    let cMinX = Infinity, cMaxX = -Infinity, cMinZ = Infinity, cMaxZ = -Infinity;
    for (let i = start; i < end; i++) {
      const t = tris[order[i]!]!;
      if (t.minX < minX) minX = t.minX;
      if (t.maxX > maxX) maxX = t.maxX;
      if (t.minZ < minZ) minZ = t.minZ;
      if (t.maxZ > maxZ) maxZ = t.maxZ;
      if (t.centroidX < cMinX) cMinX = t.centroidX;
      if (t.centroidX > cMaxX) cMaxX = t.centroidX;
      if (t.centroidZ < cMinZ) cMinZ = t.centroidZ;
      if (t.centroidZ > cMaxZ) cMaxZ = t.centroidZ;
    }
    const nodeIndex = this.nodes.length;
    const node: BvhNode = {
      minX, maxX, minZ, maxZ,
      start, count: end - start,
      left: -1, right: -1,
    };
    this.nodes.push(node);
    const span = end - start;
    if (span <= LEAF_SIZE) return nodeIndex;
    const splitX = (cMaxX - cMinX) >= (cMaxZ - cMinZ);
    const mid = start + (span >> 1);
    const slice = order.slice(start, end);
    slice.sort((a, b) => {
      const ta = tris[a]!, tb = tris[b]!;
      return splitX
        ? ta.centroidX - tb.centroidX
        : ta.centroidZ - tb.centroidZ;
    });
    for (let i = 0; i < slice.length; i++) order[start + i] = slice[i]!;
    node.left = this.buildNode(start, mid);
    node.right = this.buildNode(mid, end);
    node.start = -1;
    node.count = 0;
    return nodeIndex;
  }

  /** True when (x, z) lies inside any water body. */
  contains(x: number, z: number): boolean {
    if (!this.count || !Number.isFinite(x) || !Number.isFinite(z)) return false;
    this.ensureBuilt();
    if (!this.nodes.length) return false;
    const root = this.nodes[0]!;
    if (x < root.minX || x > root.maxX || z < root.minZ || z > root.maxZ) {
      return false;
    }
    const stack: number[] = [0];
    while (stack.length) {
      const node = this.nodes[stack.pop()!]!;
      if (x < node.minX || x > node.maxX || z < node.minZ || z > node.maxZ) {
        continue;
      }
      if (node.left < 0) {
        const end = node.start + node.count;
        for (let i = node.start; i < end; i++) {
          const tri = this.tris[this.order[i]!]!;
          if (x >= tri.minX && x <= tri.maxX && z >= tri.minZ && z <= tri.maxZ
              && pointInTri(x, z, tri)) return true;
        }
      } else {
        stack.push(node.left, node.right);
      }
    }
    return false;
  }

  /** True when (x, z) or a point within `pad` metres of it is water. */
  containsNear(x: number, z: number, pad = 0.35): boolean {
    if (this.contains(x, z)) return true;
    if (!(pad > 0) || !this.count) return false;
    const diag = pad * 0.70710678;
    return this.contains(x + pad, z) || this.contains(x - pad, z)
      || this.contains(x, z + pad) || this.contains(x, z - pad)
      || this.contains(x + diag, z + diag) || this.contains(x - diag, z + diag)
      || this.contains(x + diag, z - diag) || this.contains(x - diag, z - diag);
  }
}
