/** A3.1: per-chunk static colliders. Terrain uses a decimated trimesh
 * (the compat build's heightfield narrow phase drops contacts — see
 * PLAYBOOK_FEEDBACK), buildings/bridges/piers use trimeshes from the
 * loaded chunk GLB meshes. Colliders live within the streamer's L0
 * radius (~300 m) and are removed on chunk:unloaded. */

import * as THREE from "three";
import RAPIER from "@dimforge/rapier3d-compat";

import type { CityPack } from "./city-pack";
import { decodeTerrain, sampleHeight, type TerrainMeta } from "./terrain";

/** Take every k-th heightfield point for the collider (251² → 63²). */
export const COLLIDER_DECIMATE = 4;

export interface TerrainColliderData {
  heights: Float32Array;
  meta: TerrainMeta;
  x0: number;
  z0: number;
  size: number;
  /** props.json instances: name → [x, y, z, rotDeg, scale]. */
  props?: Record<string, number[][]>;
}

/** Fetch + decode terrain.bin/meta.json (+ props.json) for one chunk. */
export async function chunkColliderData(
  pack: CityPack,
  chunkId: string,
): Promise<TerrainColliderData | null> {
  const chunk = pack.manifest.chunks.find((c) => c.id === chunkId);
  const files = chunk?.files;
  if (!chunk || !files?.terrain || !files.meta) return null;
  const [binResp, metaResp] = await Promise.all([
    fetch(pack.file(files.terrain)),
    fetch(pack.file(files.meta)),
  ]);
  if (!binResp.ok || !metaResp.ok) return null;
  const meta = await metaResp.json() as { terrain?: TerrainMeta };
  if (!meta.terrain) return null;
  const s = pack.manifest.chunkSize;
  const data: TerrainColliderData = {
    heights: decodeTerrain(await binResp.arrayBuffer(), meta.terrain),
    meta: meta.terrain,
    x0: chunk.ix * s,
    z0: chunk.iz * s,
    size: s,
  };
  if (files.props) {
    const resp = await fetch(pack.file(files.props));
    if (resp.ok) {
      const props = await resp.json() as { instances?: Record<string, number[][]> };
      data.props = props.instances ?? {};
    }
  }
  return data;
}

/** Prop collider shapes (card A3.1: cylinder for lamps/trees, cuboid
 * for benches; approximations until A2.7 places real prop meshes). */
const PROP_SHAPES: Record<string, { kind: "cylinder" | "cuboid"; a: number; b: number; h: number }> = {
  tree: { kind: "cylinder", a: 0.3, b: 0.3, h: 4 },
  lamp_street: { kind: "cylinder", a: 0.25, b: 0.25, h: 5 },
  bench: { kind: "cuboid", a: 0.9, b: 0.3, h: 0.45 },
  fountain: { kind: "cylinder", a: 3, b: 3, h: 0.8 },
};

/** Wall/roof/bridge/pier meshes from a loaded chunk GLB scene. */
export function collectColliderMeshes(root: THREE.Object3D): THREE.Mesh[] {
  const meshes: THREE.Mesh[] = [];
  root.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (mesh.isMesh && /^(walls|roofs|bridges|piers)/.test(mesh.name)) {
      meshes.push(mesh);
    }
  });
  return meshes;
}

interface ChunkColliderEntry {
  bodies: RAPIER.RigidBody[];
  terrain?: TerrainColliderData;
}

export class ChunkColliders {
  private readonly chunks = new Map<string, ChunkColliderEntry>();
  private readonly decimate: number;

  constructor(
    private readonly world: RAPIER.World,
    private readonly groups: number,
    opts: { decimate?: number } = {},
  ) {
    this.decimate = opts.decimate ?? COLLIDER_DECIMATE;
  }

  /** Build the collider set for one chunk (idempotent). */
  add(
    id: string,
    terrain: TerrainColliderData | null,
    meshes?: THREE.Mesh[],
  ): number {
    if (this.chunks.has(id)) return 0;
    const bodies: RAPIER.RigidBody[] = [];
    const entry: ChunkColliderEntry = { bodies };
    if (terrain) {
      const body = this.terrainBody(terrain);
      if (body) bodies.push(body);
      entry.terrain = terrain;
    }
    for (const mesh of meshes ?? []) {
      const tri = trimeshFromMesh(mesh);
      if (!tri) continue;
      const body = this.world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
      this.world.createCollider(
        RAPIER.ColliderDesc.trimesh(tri.verts, tri.idx, RAPIER.TriMeshFlags.FIX_INTERNAL_EDGES)
          .setCollisionGroups(this.groups),
        body,
      );
      bodies.push(body);
    }
    for (const [name, instances] of Object.entries(terrain?.props ?? {})) {
      const shape = PROP_SHAPES[name];
      if (!shape) continue;
      for (const inst of instances) {
        const [px = 0, py = 0, pz = 0] = inst;
        const body = this.world.createRigidBody(
          RAPIER.RigidBodyDesc.fixed().setTranslation(px, py, pz),
        );
        const desc = shape.kind === "cylinder"
          ? RAPIER.ColliderDesc.cylinder(shape.h / 2, shape.a)
          : RAPIER.ColliderDesc.cuboid(shape.a, shape.h / 2, shape.b);
        this.world.createCollider(desc.setCollisionGroups(this.groups), body);
        bodies.push(body);
      }
    }
    if (bodies.length) this.chunks.set(id, entry);
    return bodies.length;
  }

  remove(id: string): void {
    const entry = this.chunks.get(id);
    if (!entry) return;
    for (const body of entry.bodies) this.world.removeRigidBody(body);
    this.chunks.delete(id);
  }

  /** Bilinear terrain height under (x, z) from the nearest loaded chunk. */
  terrainHeight(x: number, z: number): number | null {
    for (const entry of this.chunks.values()) {
      const t = entry.terrain;
      if (!t) continue;
      if (x >= t.x0 && x <= t.x0 + t.size && z >= t.z0 && z <= t.z0 + t.size) {
        return sampleHeight(t.heights, t.meta, t.x0, t.z0, x, z);
      }
    }
    return null;
  }

  get size(): number {
    return this.chunks.size;
  }

  private terrainBody(t: TerrainColliderData): RAPIER.RigidBody | null {
    const n = Math.floor(t.meta.n / this.decimate); // decimated point count
    if (n < 2) return null;
    // spacing covers the full chunk so the far edge lands exactly on the
    // chunk border, plus one cell of overlap on each side: adjacent chunk
    // trimeshes then share a patch of ground instead of meeting at a
    // vertical seam plane (ghost walls block the character controller)
    const step = t.size / n;
    const m = n + 3; // points per axis incl. the ±1 overlap cells
    const verts = new Float32Array(m * m * 3);
    for (let i = -1; i <= n + 1; i++) {
      for (let j = -1; j <= n + 1; j++) {
        const v = ((i + 1) * m + (j + 1)) * 3;
        verts[v] = t.x0 + j * step;
        verts[v + 1] = sampleHeight(t.heights, t.meta, t.x0, t.z0,
          t.x0 + j * step, t.z0 + i * step);
        verts[v + 2] = t.z0 + i * step;
      }
    }
    const idx = new Uint32Array((m - 1) * (m - 1) * 6);
    let w = 0;
    for (let i = 0; i < m - 1; i++) {
      for (let j = 0; j < m - 1; j++) {
        const a = i * m + j;
        const b = a + 1;
        const c = a + m + 1;
        const d = a + m;
        // CCW seen from +y so triangle normals point up
        idx[w++] = a; idx[w++] = d; idx[w++] = c;
        idx[w++] = a; idx[w++] = c; idx[w++] = b;
      }
    }
    const body = this.world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
    this.world.createCollider(
      RAPIER.ColliderDesc.trimesh(verts, idx, RAPIER.TriMeshFlags.FIX_INTERNAL_EDGES)
        .setCollisionGroups(this.groups),
      body,
    );
    return body;
  }
}

/** World-space trimesh data from a THREE.Mesh (applies matrixWorld). */
export function trimeshFromMesh(
  mesh: THREE.Mesh,
): { verts: Float32Array; idx: Uint32Array } | null {
  const geo = mesh.geometry;
  const pos = geo.getAttribute("position") as THREE.BufferAttribute | undefined;
  const index = geo.getIndex();
  if (!pos || !index) return null;
  mesh.updateWorldMatrix(true, false);
  const m = mesh.matrixWorld;
  const src = pos.array as ArrayLike<number>;
  const verts = new Float32Array(pos.count * 3);
  const p = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    p.set(src[i * 3] ?? 0, src[i * 3 + 1] ?? 0, src[i * 3 + 2] ?? 0).applyMatrix4(m);
    verts[i * 3] = p.x;
    verts[i * 3 + 1] = p.y;
    verts[i * 3 + 2] = p.z;
  }
  const idx = new Uint32Array(index.count);
  for (let i = 0; i < index.count; i++) idx[i] = index.getX(i) ?? 0;
  return { verts, idx };
}
