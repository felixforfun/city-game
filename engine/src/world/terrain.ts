/** A2.3 terrain: decode terrain.bin, build skirted heightfield geometry. */

import * as THREE from "three";

/** A1.9 class table (id → name). Index = the byte value in ground.png. */
export const GROUND_CLASSES = [
  "soil", "lawn", "meadow", "forest", "farmland", "sand", "gravel",
  "plaza", "rock", "lakebed", "garden", "cemetery", "pitch",
] as const;

export interface TerrainMeta {
  step: number;
  n: number;
  min: number;
  scale: number;
}

/** terrain.bin: little-endian Uint16, (n+1)² row-major, rows along +z. */
export function decodeTerrain(bin: ArrayBuffer, meta: TerrainMeta): Float32Array {
  const count = (meta.n + 1) * (meta.n + 1);
  if (bin.byteLength < count * 2) {
    throw new Error(
      `terrain.bin too small: ${bin.byteLength} < ${count * 2}`,
    );
  }
  const view = new DataView(bin);
  const out = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    out[i] = meta.min + view.getUint16(i * 2, true) * meta.scale;
  }
  return out;
}

export interface TerrainGeometryOpts {
  /** Skirt drop below the edge vertices, metres (card: 2 m). */
  skirt?: number;
}

/**
 * Grid geometry for one chunk. Heights are sampled every `meta.step`
 * metres starting at (x0, z0); rows advance +z, columns +x (the
 * terrain.bin layout). `uv` is local (0..1) across the chunk; the
 * ground material derives world XZ from the chunk origin uniform.
 */
export function buildTerrainGeometry(
  heights: Float32Array,
  meta: TerrainMeta,
  chunkSize: number,
  x0: number,
  z0: number,
  opts: TerrainGeometryOpts = {},
): THREE.BufferGeometry {
  const n = meta.n;
  const skirt = opts.skirt ?? 2;
  const grid = n + 1;
  const geometry = new THREE.BufferGeometry();

  // Grid vertices: row-major, index = i * grid + j.
  const positions = new Float32Array(grid * grid * 3);
  const uvs = new Float32Array(grid * grid * 2);
  for (let i = 0; i < grid; i++) {
    for (let j = 0; j < grid; j++) {
      const v = i * grid + j;
      positions[v * 3] = x0 + j * meta.step;
      positions[v * 3 + 1] = heights[v] ?? 0;
      positions[v * 3 + 2] = z0 + i * meta.step;
      uvs[v * 2] = j / n;
      uvs[v * 2 + 1] = i / n;
    }
  }

  const indices: number[] = [];
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      const a = i * grid + j;
      indices.push(a, a + grid, a + 1, a + 1, a + grid, a + grid + 1);
    }
  }

  // Skirts: duplicate each edge ring dropped by `skirt` metres and
  // close the wall between edge and skirt. Winding points outwards so
  // the skirt is visible from outside the chunk and hidden under the
  // neighbour's terrain.
  const edgeOf: Array<(k: number) => number> = [
    (k) => k,                       // north edge (z = z0, i = 0)
    (k) => n * grid + k,            // south edge (i = n)
    (k) => k * grid,                // west edge (x = x0, j = 0)
    (k) => k * grid + n,            // east edge (j = n)
  ];
  // true when the edge's outward normal needs flipped winding
  const edgeFlip = [false, true, true, false];
  const posList: number[] = Array.from(positions);
  const uvList: number[] = Array.from(uvs);
  for (let e = 0; e < edgeOf.length; e++) {
    const edge = edgeOf[e]!;
    const base = posList.length / 3;
    for (let k = 0; k < grid; k++) {
      const src = edge(k);
      const px = positions[src * 3] ?? 0;
      const py = positions[src * 3 + 1] ?? 0;
      const pz = positions[src * 3 + 2] ?? 0;
      posList.push(px, py - skirt, pz);
      uvList.push(uvs[src * 2] ?? 0, uvs[src * 2 + 1] ?? 0);
    }
    for (let k = 0; k < n; k++) {
      const m0 = edge(k);
      const m1 = edge(k + 1);
      const s0 = base + k;
      const s1 = base + k + 1;
      if (edgeFlip[e]!) {
        indices.push(m0, s1, m1, m0, s0, s1);
      } else {
        indices.push(m0, m1, s1, m0, s1, s0);
      }
    }
  }

  geometry.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(posList, 3),
  );
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvList, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();

  // Border verts would average with skirt normals and shade seams;
  // overwrite grid-vertex normals with analytic heightfield normals so
  // neighbouring chunks shade continuously across their shared edge.
  const normals = new Float32Array(grid * grid * 3);
  for (let i = 0; i < grid; i++) {
    for (let j = 0; j < grid; j++) {
      const v = i * grid + j;
      const hL = heights[i * grid + Math.max(0, j - 1)] ?? 0;
      const hR = heights[i * grid + Math.min(n, j + 1)] ?? 0;
      const hU = heights[Math.max(0, i - 1) * grid + j] ?? 0;
      const hD = heights[Math.min(n, i + 1) * grid + j] ?? 0;
      const spanL = (j > 0 ? 1 : 0) + (j < n ? 1 : 0) || 1;
      const spanU = (i > 0 ? 1 : 0) + (i < n ? 1 : 0) || 1;
      const dhdx = (hR - hL) / (meta.step * spanL);
      const dhdz = (hD - hU) / (meta.step * spanU);
      const len = Math.hypot(dhdx, 1, dhdz);
      normals[v * 3] = -dhdx / len;
      normals[v * 3 + 1] = 1 / len;
      normals[v * 3 + 2] = -dhdz / len;
    }
  }
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  return geometry;
}

/** Cell-centre class lookup mirroring the ground.png rasterisation. */
export function groundUvFor(
  worldX: number,
  worldZ: number,
  x0: number,
  z0: number,
  chunkSize: number,
): [number, number] {
  return [(worldX - x0) / chunkSize, (worldZ - z0) / chunkSize];
}
