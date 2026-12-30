/** A3.1: per-chunk static colliders. Terrain uses a trimesh (the compat
 * build's heightfield narrow phase drops contacts — see
 * PLAYBOOK_FEEDBACK), buildings/bridges/piers use trimeshes from the
 * loaded chunk GLB meshes. Colliders live within the streamer's L0
 * radius (~300 m) and are removed on chunk:unloaded. */

import * as THREE from "three";
import RAPIER from "@dimforge/rapier3d-compat";

import type { Car } from "../vehicles/car";
import type { CityPack } from "./city-pack";
import { GROUP_BITS } from "./physics-world";
import { decodeTerrain, sampleHeight, type TerrainMeta } from "./terrain";

/** Take every k-th heightfield point for the collider. Full resolution is
 * required: decimating to 125² or 63² deviates up to 0.47 m / 1.74 m from
 * the rendered terrain on steep cells (caught by A7.3 probes). */
export const COLLIDER_DECIMATE = 1;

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
export const PROP_SHAPES: Record<string, { kind: "cylinder" | "cuboid"; a: number; b: number; h: number }> = {
  tree: { kind: "cylinder", a: 0.3, b: 0.3, h: 4.3 },
  lamp_street: { kind: "cylinder", a: 0.25, b: 0.25, h: 4.7 },
  bench: { kind: "cuboid", a: 0.9, b: 0.3, h: 0.52 },
  fountain: { kind: "cylinder", a: 1.45, b: 1.45, h: 0.6 },
  cafe_umbrella: { kind: "cylinder", a: 0.36, b: 0.36, h: 2.3 },
  cafe_table: { kind: "cuboid", a: 0.38, b: 0.8, h: 0.82 },
  cafe_chair: { kind: "cuboid", a: 0.22, b: 0.22, h: 0.86 },
  planter: { kind: "cuboid", a: 0.45, b: 0.32, h: 0.75 },
  sandwich_board: { kind: "cuboid", a: 0.3, b: 0.3, h: 0.96 },
  display_rack: { kind: "cuboid", a: 0.6, b: 0.3, h: 1.7 },
  waste_basket: { kind: "cylinder", a: 0.28, b: 0.28, h: 0.95 },
  bollard: { kind: "cylinder", a: 0.12, b: 0.12, h: 0.95 },
  vending_machine: { kind: "cuboid", a: 0.46, b: 0.41, h: 1.86 },
  post_box: { kind: "cuboid", a: 0.29, b: 0.24, h: 1.4 },
  bicycle_parking: { kind: "cuboid", a: 0.66, b: 0.2, h: 0.8 },
  bicycle: { kind: "cuboid", a: 0.25, b: 0.85, h: 1.05 },
  beer_table_set: { kind: "cuboid", a: 1.1, b: 0.72, h: 0.82 },
  cafe_canopy_stall: { kind: "cuboid", a: 1.6, b: 1.2, h: 2.55 },
  bar_stool: { kind: "cylinder", a: 0.2, b: 0.2, h: 0.86 },
  traffic_sign: { kind: "cylinder", a: 0.09, b: 0.09, h: 2.5 },
  directory_pylon: { kind: "cuboid", a: 0.45, b: 0.25, h: 2.65 },
  terrace_barrier: { kind: "cuboid", a: 0.62, b: 0.2, h: 0.96 },
  advertising_column: { kind: "cylinder", a: 0.78, b: 0.78, h: 3.65 },
  newsstand_kiosk: { kind: "cuboid", a: 1.95, b: 2.17, h: 3.85 },
};

/** Wall/roof/road/sidewalk/plaza/bridge/pier meshes from a loaded chunk GLB
 * scene. Road surfaces sit ~5 cm above the terrain collider, so vehicles and
 * the player must stand on the visible mesh instead of the terrain below it. */
export function collectColliderMeshes(root: THREE.Object3D): THREE.Mesh[] {
  const meshes: THREE.Mesh[] = [];
  root.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (mesh.isMesh && /^(walls|roofs|roads|sidewalks|plazas|bridges|piers)/.test(mesh.name)) {
      meshes.push(mesh);
    }
  });
  return meshes;
}

/** Street-lamp knockdown tuning. Upright lamp colliders exclude vehicles so
 * a car is not stopped dead by a thin pole; a moving car footprint knocks
 * the lamp into a dynamic body that tips over and settles on the ground. */
export const LAMP_KNOCK_MIN_SPEED = 1.2;
export const LAMP_KNOCK_MASS = 55;
const LAMP_KNOCK_RADIUS = 0.16;
const LAMP_HIT_MARGIN = 0.25;

export interface LampKnockFootprint {
  /** Chassis centre (world frame). */
  x: number;
  y: number;
  z: number;
  forwardX: number;
  forwardZ: number;
  rightX: number;
  rightZ: number;
  halfWidth: number;
  halfLength: number;
  vx: number;
  vz: number;
  speed: number;
}

interface LampRecord {
  chunkId: string;
  /** Index within the chunk's props.json `lamp_street` array. */
  index: number;
  x: number;
  y: number;
  z: number;
  height: number;
  yawDeg: number;
  body: RAPIER.RigidBody;
  /** Position of `body` in the chunk entry's cleanup list. */
  bodyIndex: number;
  knocked: boolean;
}

interface ChunkColliderEntry {
  bodies: RAPIER.RigidBody[];
  terrain?: TerrainColliderData;
  lamps: LampRecord[];
}

interface StaticColliderEntry {
  bodies: RAPIER.RigidBody[];
}

export class ChunkColliders {
  private readonly chunks = new Map<string, ChunkColliderEntry>();
  private readonly statics = new Map<string, StaticColliderEntry>();
  private readonly knockedLamps = new Set<LampRecord>();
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
    const entry: ChunkColliderEntry = { bodies, lamps: [] };
    if (terrain) {
      const body = this.terrainBody(terrain);
      if (body) {
        body.userData = { kind: "terrain", chunk: id };
        bodies.push(body);
      }
      entry.terrain = terrain;
    }
    for (const mesh of meshes ?? []) {
      const tri = trimeshFromMesh(mesh);
      if (!tri) continue;
      const body = this.world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
      body.userData = { kind: "mesh", chunk: id, name: mesh.name };
      this.world.createCollider(
        RAPIER.ColliderDesc.trimesh(tri.verts, tri.idx, RAPIER.TriMeshFlags.FIX_INTERNAL_EDGES)
          .setCollisionGroups(this.groups),
        body,
      );
      bodies.push(body);
    }
    for (const [name, instances] of Object.entries(terrain?.props ?? {})) {
      const shape = PROP_SHAPES[name];
      const isWall = name === "wall";
      if (!shape && !isWall) continue;
      for (let index = 0; index < instances.length; index++) {
        const inst = instances[index]!;
        const [px = 0, py = 0, pz = 0, rotDeg = 0] = inst;
        const yaw = (rotDeg * Math.PI) / 180;
        const quat = { x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) };
        if (isWall) {
          // props.json wall row: [x, y, z, rotDeg, length, height?]
          const length = Math.max(0.3, inst[4] ?? 1);
          const height = Math.max(0.8, typeof inst[5] === "number" ? inst[5] : 2.4);
          const body = this.world.createRigidBody(
            RAPIER.RigidBodyDesc.fixed()
              .setTranslation(px, py + height / 2, pz)
              .setRotation(quat),
          );
          body.userData = { kind: "prop", chunk: id, name };
          this.world.createCollider(
            RAPIER.ColliderDesc.cuboid(length / 2, height / 2, 0.17)
              .setCollisionGroups(this.groups),
            body,
          );
          bodies.push(body);
          continue;
        }
        const sh = shape!;
        // props.json stores the visual ground point at py; the collider
        // shapes are centred, so lift them by half their height.
        const body = this.world.createRigidBody(
          RAPIER.RigidBodyDesc.fixed()
            .setTranslation(px, py + sh.h / 2, pz)
            .setRotation(quat),
        );
        body.userData = { kind: "prop", chunk: id, name };
        const desc = sh.kind === "cylinder"
          ? RAPIER.ColliderDesc.cylinder(sh.h / 2, sh.a)
          : RAPIER.ColliderDesc.cuboid(sh.a, sh.h / 2, sh.b);
        const propGroups = name === "lamp_street"
          ? this.lampFixedGroups()
          : this.groups;
        this.world.createCollider(desc.setCollisionGroups(propGroups), body);
        if (name === "lamp_street") {
          entry.lamps.push({
            chunkId: id,
            index,
            x: px,
            y: py,
            z: pz,
            height: sh.h,
            yawDeg: rotDeg,
            body,
            bodyIndex: bodies.length,
            knocked: false,
          });
        }
        bodies.push(body);
      }
    }
    if (bodies.length) this.chunks.set(id, entry);
    return bodies.length;
  }

  /** Add world-space static meshes that stay loaded independently of
   * streamed chunks (external landmark models). Idempotent per key. */
  addStatic(id: string, meshes: THREE.Mesh[]): number {
    if (this.statics.has(id)) return 0;
    for (const mesh of meshes) mesh.updateWorldMatrix(true, true);
    const bodies: RAPIER.RigidBody[] = [];
    for (const mesh of meshes) {
      const tri = trimeshFromMesh(mesh);
      if (!tri) continue;
      const body = this.world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
      body.userData = { kind: "mesh", chunk: id, name: mesh.name };
      this.world.createCollider(
        RAPIER.ColliderDesc.trimesh(tri.verts, tri.idx, RAPIER.TriMeshFlags.FIX_INTERNAL_EDGES)
          .setCollisionGroups(this.groups),
        body,
      );
      bodies.push(body);
    }
    if (bodies.length) this.statics.set(id, { bodies });
    return bodies.length;
  }

  removeStatic(id: string): void {
    const entry = this.statics.get(id);
    if (!entry) return;
    for (const body of entry.bodies) this.world.removeRigidBody(body);
    this.statics.delete(id);
  }

  remove(id: string): void {
    const entry = this.chunks.get(id);
    if (!entry) return;
    for (const lamp of entry.lamps) this.knockedLamps.delete(lamp);
    for (const body of entry.bodies) this.world.removeRigidBody(body);
    this.chunks.delete(id);
  }

  /** Upright lamp colliders keep world/player/cargo contacts but exclude
   * vehicles: the knock sweep topples them instead of stopping the car. */
  private lampFixedGroups(): number {
    const memberships = this.groups & 0xffff0000;
    const filter = (this.groups & 0xffff) & ~GROUP_BITS.vehicles;
    return memberships | filter;
  }

  /** Knock over every upright lamp within a moving vehicle footprint.
   * Returns how many lamps were toppled this call. */
  knockLampsInFootprint(fp: LampKnockFootprint): number {
    if (!Number.isFinite(fp.speed) || fp.speed < LAMP_KNOCK_MIN_SPEED) return 0;
    const vlen = Math.hypot(fp.vx, fp.vz);
    let dirX = fp.forwardX;
    let dirZ = fp.forwardZ;
    if (vlen > 0.05) { dirX = fp.vx / vlen; dirZ = fp.vz / vlen; }
    const dlen = Math.hypot(dirX, dirZ) || 1;
    dirX /= dlen;
    dirZ /= dlen;
    let count = 0;
    for (const entry of this.chunks.values()) {
      for (const lamp of entry.lamps) {
        if (lamp.knocked) continue;
        const dx = lamp.x - fp.x;
        const dz = lamp.z - fp.z;
        if (Math.abs(dx * fp.rightX + dz * fp.rightZ) >
            fp.halfWidth + LAMP_HIT_MARGIN) continue;
        if (Math.abs(dx * fp.forwardX + dz * fp.forwardZ) >
            fp.halfLength + LAMP_HIT_MARGIN) continue;
        const dy = lamp.y - fp.y;
        if (dy > 2.5 || dy < -3.5) continue;
        if (this.knockLamp(lamp, dirX, dirZ, fp.speed)) count++;
      }
    }
    return count;
  }

  /** Convenience hook for the fixed step: test every physical car. */
  knockLampsForCars(cars: readonly Car[]): number {
    let count = 0;
    for (const car of cars) {
      const lv = car.body.linvel();
      const speed = Math.hypot(lv.x, lv.z);
      if (speed < LAMP_KNOCK_MIN_SPEED) continue;
      const t = car.body.translation();
      const a = car.axes();
      const [hx, , hz] = car.def.chassis.halfExtents;
      const [ox, , oz] = car.def.chassis.offset;
      const cx = t.x + a.right[0] * ox - a.forward[0] * oz;
      const cz = t.z + a.right[2] * ox - a.forward[2] * oz;
      const fl = Math.hypot(a.forward[0], a.forward[2]) || 1;
      const rl = Math.hypot(a.right[0], a.right[2]) || 1;
      count += this.knockLampsInFootprint({
        x: cx, y: t.y, z: cz,
        forwardX: a.forward[0] / fl, forwardZ: a.forward[2] / fl,
        rightX: a.right[0] / rl, rightZ: a.right[2] / rl,
        halfWidth: hx, halfLength: hz,
        vx: lv.x, vz: lv.z, speed,
      });
    }
    return count;
  }

  private knockLamp(
    lamp: LampRecord, dirX: number, dirZ: number, speed: number,
  ): boolean {
    if (lamp.knocked) return false;
    const entry = this.chunks.get(lamp.chunkId);
    if (!entry) return false;
    this.world.removeRigidBody(lamp.body);
    const yaw = (lamp.yawDeg * Math.PI) / 180;
    const quat = { x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) };
    const centerY = lamp.y + lamp.height / 2;
    const body = this.world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(lamp.x, centerY, lamp.z)
        .setRotation(quat)
        .setLinearDamping(0.1)
        .setAngularDamping(0.3)
        .setCanSleep(true)
        .setCcdEnabled(true),
    );
    body.userData = {
      kind: "prop", chunk: lamp.chunkId, name: "lamp_street", knocked: true,
    };
    this.world.createCollider(
      RAPIER.ColliderDesc.cylinder(lamp.height / 2, LAMP_KNOCK_RADIUS)
        .setMass(LAMP_KNOCK_MASS)
        .setFriction(0.7)
        .setRestitution(0.05)
        .setCollisionGroups(this.groups),
      body,
    );
    entry.bodies[lamp.bodyIndex] = body;
    lamp.body = body;
    lamp.knocked = true;
    this.knockedLamps.add(lamp);
    const impulse = Math.min(650, Math.max(90, LAMP_KNOCK_MASS * 0.5 * speed));
    body.applyImpulseAtPoint(
      { x: dirX * impulse, y: 0, z: dirZ * impulse },
      { x: lamp.x, y: lamp.y + lamp.height * 0.9, z: lamp.z },
      true,
    );
    return true;
  }

  /** Per-frame visual sync for toppled lamps. The callback receives the
   * geometric ground origin (matching the original instance transform) and
   * the body orientation. */
  syncKnockedLamps(
    cb: (
      chunkId: string,
      index: number,
      pos: { x: number; y: number; z: number },
      quat: { x: number; y: number; z: number; w: number },
    ) => void,
  ): void {
    for (const lamp of this.knockedLamps) {
      const t = lamp.body.translation();
      const q = lamp.body.rotation();
      const half = lamp.height / 2;
      const rx = 2 * half * (q.x * q.y - q.w * q.z);
      const ry = half * (1 - 2 * (q.x * q.x + q.z * q.z));
      const rz = 2 * half * (q.w * q.x + q.y * q.z);
      cb(
        lamp.chunkId,
        lamp.index,
        { x: t.x - rx, y: t.y - ry, z: t.z - rz },
        { x: q.x, y: q.y, z: q.z, w: q.w },
      );
    }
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
    const n = Math.floor(t.meta.n / this.decimate); // cells per axis
    if (n < 2) return null;
    // Exact chunk extent, same vertex spacing and anti-diagonal split as
    // the visual heightfield. An earlier ±1-cell overlap clamped heights
    // beyond the tile edge (flat extension up to 4 m into the neighbour),
    // which made the collider deviate from the rendered terrain along
    // every chunk border. Shared border vertices stay bit-identical.
    const step = t.size / n;
    const m = n + 1; // points per axis
    const verts = new Float32Array(m * m * 3);
    for (let i = 0; i < m; i++) {
      for (let j = 0; j < m; j++) {
        const v = (i * m + j) * 3;
        verts[v] = t.x0 + j * step;
        verts[v + 1] = sampleHeight(t.heights, t.meta, t.x0, t.z0,
          t.x0 + j * step, t.z0 + i * step);
        verts[v + 2] = t.z0 + i * step;
      }
    }
    const idx = new Uint32Array(n * n * 6);
    let w = 0;
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) {
        const a = i * m + j;
        const b = a + 1;
        const c = a + m + 1;
        const d = a + m;
        // Same anti-diagonal split (b–d) and upward winding as the visual
        // terrain mesh in buildTerrainGeometry; using the opposite diagonal
        // makes the collider surface differ from the rendered heightfield
        // on non-planar cells (caught by A7.3 probes).
        idx[w++] = a; idx[w++] = d; idx[w++] = b;
        idx[w++] = b; idx[w++] = d; idx[w++] = c;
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
