/** A2.7-thin props: instanced simple meshes for OSM-mapped vegetation and
 * street furniture — trees (8 species variants when CC0 GLBs are present,
 * procedural fallback otherwise), a simple lamp and a bench. Types and
 * transforms come from each chunk's props.json (instances: type ->
 * [x, y, z, rotDeg, scale, variant?]); the same file feeds A3.1's prop
 * colliders. */

import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";

import type { CityPack } from "./city-pack";
import { loadTreeGeometries, TREE_MODEL_URLS } from "./tree-models";

export const TREE_VARIANTS = TREE_MODEL_URLS.length;

function colorGeometry(
  geo: THREE.BufferGeometry,
  color: number,
): THREE.BufferGeometry {
  const c = new THREE.Color(color);
  const pos = geo.getAttribute("position");
  const colors = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }
  geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  return geo;
}

/** Procedural fallback tree: brown trunk + leafy crown, y=0 at ground. */
export function buildTreeGeometry(): THREE.BufferGeometry {
  const trunk = colorGeometry(
    new THREE.CylinderGeometry(0.12, 0.18, 1.6, 6).translate(0, 0.8, 0),
    0x5a4130,
  );
  const crown = colorGeometry(
    new THREE.SphereGeometry(1.35, 8, 6)
      .scale(1, 1.25, 1)
      .translate(0, 2.6, 0),
    0x3f6b34,
  );
  return mergeGeometries([trunk, crown])!;
}

export function buildLampGeometry(): THREE.BufferGeometry {
  const pole = new THREE.CylinderGeometry(0.06, 0.08, 4.6, 6);
  pole.translate(0, 2.3, 0);
  const head = new THREE.BoxGeometry(0.5, 0.18, 0.24);
  head.translate(0, 4.6, 0);
  return mergeGeometries([pole, head])!;
}

export function buildBenchGeometry(): THREE.BufferGeometry {
  const seat = new THREE.BoxGeometry(1.6, 0.08, 0.45);
  seat.translate(0, 0.48, 0);
  const legs = new THREE.BoxGeometry(1.4, 0.4, 0.36);
  legs.translate(0, 0.2, 0);
  return mergeGeometries([seat, legs])!;
}

/** Unit wall segment: x length 1 (scaled per instance), y height 1, 0.3 m
 * thick, with a whitewashed plaster face and a terracotta tile coping. */
export function buildWallGeometry(): THREE.BufferGeometry {
  const body = colorGeometry(
    new THREE.BoxGeometry(1, 0.92, 0.3).translate(0, 0.46, 0),
    0xe5dfd2,
  );
  const coping = colorGeometry(
    new THREE.BoxGeometry(1, 0.08, 0.42).translate(0, 0.96, 0),
    0xb25b38,
  );
  return mergeGeometries([body, coping])!;
}

/** Wall-backed stone fountain: rectangular stele with projecting cornice,
 * recessed relief panel with putti, oval basin on a pedestal, base step and
 * two flanking stone benches with scrolled ends. Local +Z is the front
 * (basin side); the wall sits behind at -Z. Modelled on regional
 * wall fountains (white plaster wall with orange tile coping behind). */
export function buildFountainGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const stone = 0x9c968a;
  const stoneLight = 0xb2aa9a;
  const stoneDark = 0x827b6e;
  const add = (geo: THREE.BufferGeometry, color: number) => {
    parts.push(colorGeometry(geo, color));
  };
  const box = (w: number, h: number, d: number, x: number, y: number, z: number, color: number) => {
    add(new THREE.BoxGeometry(w, h, d).translate(x, y, z), color);
  };
  // Base step slab spanning stele and benches.
  box(3.3, 0.14, 1.6, 0, 0.07, -0.02, stoneDark);
  // Deep rectangular stele whose back reaches the wall plane, plus cornice.
  box(1.25, 1.9, 0.68, 0, 1.09, -0.44, stone);
  box(1.5, 0.16, 0.86, 0, 2.12, -0.44, stoneLight);
  box(1.32, 0.1, 0.78, 0, 2.25, -0.44, stone);
  // Recessed relief panel on the front face (around y = 1.3..2.0).
  box(0.96, 0.74, 0.04, 0, 1.65, -0.085, stoneDark);
  // Two putti in the panel: heads, tilted torsos and reaching arms.
  for (const side of [-1, 1]) {
    const x = side * 0.19;
    add(new THREE.SphereGeometry(0.075, 8, 6).translate(x, 1.83, -0.02), stoneLight);
    const torso = new THREE.BoxGeometry(0.14, 0.3, 0.055).translate(0, 0, 0);
    torso.rotateZ(-side * 0.32).translate(x, 1.63, -0.03);
    add(torso, stoneLight);
    const arm = new THREE.BoxGeometry(0.045, 0.22, 0.045).translate(0, 0, 0);
    arm.rotateZ(side * 0.75).translate(side * 0.1, 1.7, -0.02);
    add(arm, stoneLight);
  }
  // Shield at the bottom centre of the panel.
  box(0.2, 0.24, 0.05, 0, 1.38, -0.04, stoneLight);
  // Basin pedestal and rounded stone trough projecting forward.
  box(0.84, 0.18, 0.52, 0, 0.23, 0.3, stoneDark);
  add(
    new THREE.CylinderGeometry(0.62, 0.5, 0.62, 16)
      .scale(1, 1, 0.68)
      .translate(0, 0.44, 0.32),
    stone,
  );
  add(
    new THREE.CylinderGeometry(0.67, 0.64, 0.1, 16)
      .scale(1, 1, 0.7)
      .translate(0, 0.75, 0.32),
    stoneLight,
  );
  add(
    new THREE.CylinderGeometry(0.55, 0.55, 0.035, 16)
      .scale(1, 1, 0.62)
      .translate(0, 0.805, 0.32),
    0x4f7f9b,
  );
  // Flanking stone benches built against the wall, with scrolled ends.
  for (const side of [-1, 1]) {
    box(0.98, 0.14, 0.64, side * 1.12, 0.56, 0.04, stone);
    box(0.9, 0.35, 0.5, side * 1.12, 0.315, 0.04, stoneDark);
    box(0.98, 0.56, 0.12, side * 1.12, 0.91, -0.64, stone);
    add(
      new THREE.CylinderGeometry(0.23, 0.23, 0.18, 12)
        .rotateX(Math.PI / 2)
        .translate(side * 1.64, 0.66, 0.18),
      stoneLight,
    );
    add(
      new THREE.CylinderGeometry(0.1, 0.1, 0.05, 10)
        .rotateX(Math.PI / 2)
        .translate(side * 1.64, 0.66, 0.29),
      stoneDark,
    );
  }
  return mergeGeometries(parts)!;
}

/** Cafe patio parasol with pole, weighted base and canvas canopy. */
export function buildUmbrellaGeometry(): THREE.BufferGeometry {
  const base = colorGeometry(
    new THREE.CylinderGeometry(0.32, 0.36, 0.12, 10).translate(0, 0.06, 0),
    0x4b4a47,
  );
  const pole = colorGeometry(
    new THREE.CylinderGeometry(0.035, 0.045, 2.35, 8).translate(0, 1.175, 0),
    0x7a6952,
  );
  const canopy = colorGeometry(
    new THREE.ConeGeometry(1.55, 0.55, 8, 1, true).translate(0, 2.35, 0),
    0xe6ddc8,
  );
  const cap = colorGeometry(
    new THREE.SphereGeometry(0.07, 6, 4).translate(0, 2.66, 0),
    0x8a6a45,
  );
  return mergeGeometries([base, pole, canopy, cap])!;
}

const MATERIALS: Record<
  string,
  { color: number; roughness: number; vertexColors?: boolean }
> = {
  tree: { color: 0xffffff, roughness: 0.9, vertexColors: true },
  lamp_street: { color: 0x3d4246, roughness: 0.6 },
  bench: { color: 0x6b5638, roughness: 0.85 },
  wall: { color: 0xffffff, roughness: 0.92, vertexColors: true },
  fountain: { color: 0xffffff, roughness: 0.75, vertexColors: true },
  cafe_umbrella: { color: 0xffffff, roughness: 0.8, vertexColors: true },
};

/** Which props.json types render (parked cars wait for a future card). */
const RENDERED = new Set([
  "tree", "lamp_street", "bench", "wall", "fountain", "cafe_umbrella",
]);

type Geoms = Record<string, THREE.BufferGeometry>;

export function buildPropGeometries(): Geoms {
  return {
    tree: buildTreeGeometry(),
    lamp_street: buildLampGeometry(),
    bench: buildBenchGeometry(),
    wall: buildWallGeometry(),
    fountain: buildFountainGeometry(),
    cafe_umbrella: buildUmbrellaGeometry(),
  };
}

function treeVariantFor(row: number[]): number {
  const explicit = row[5];
  if (typeof explicit === "number" && Number.isFinite(explicit)) {
    return ((Math.round(explicit) % TREE_VARIANTS) + TREE_VARIANTS) % TREE_VARIANTS;
  }
  // Legacy props files lack the species column: hash the position so a
  // stand of trees still gets a natural mix of species.
  const x = Math.round((row[0] ?? 0) * 10);
  const z = Math.round((row[2] ?? 0) * 10);
  let h = Math.imul(x ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(z, 0xc2b2ae35);
  h ^= h >>> 13;
  h = Math.imul(h, 0x27d4eb2f);
  return ((h ^ (h >>> 15)) >>> 0) % TREE_VARIANTS;
}

export class PropsLayer {
  private readonly geoms: Geoms;
  private readonly treeModelsPromise: Promise<THREE.BufferGeometry[]>;
  private readonly meshes = new Map<string, THREE.InstancedMesh[]>();
  private readonly materials = new Map<string, THREE.MeshStandardMaterial>();
  private readonly lampChunks = new Map<
    string,
    { mesh: THREE.InstancedMesh; rows: number[][] }
  >();
  private readonly lampOverrides = new Map<
    string,
    Map<number, {
      pos: { x: number; y: number; z: number };
      quat: { x: number; y: number; z: number; w: number };
    }>
  >();

  constructor(
    private readonly pack: CityPack,
    private readonly scene: THREE.Scene,
  ) {
    this.geoms = buildPropGeometries();
    for (const [type, spec] of Object.entries(MATERIALS)) {
      this.materials.set(type, new THREE.MeshStandardMaterial(spec));
    }
    // Kick off async CC0 tree loading once; the procedural geometry covers
    // chunks rendered before the models resolve and any failed fetch.
    this.treeModelsPromise = loadTreeGeometries(undefined, new GLTFLoader()).catch(
      () => [],
    );
  }

  /** Add instanced props for one chunk (idempotent). */
  async add(chunkId: string): Promise<number> {
    if (this.meshes.has(chunkId)) return 0;
    const chunk = this.pack.manifest.chunks.find((c) => c.id === chunkId);
    const propsFile = chunk?.files.props;
    if (!propsFile) return 0;
    const resp = await fetch(this.pack.file(propsFile));
    if (!resp.ok) return 0;
    const data = (await resp.json()) as {
      instances?: Record<string, number[][]>;
    };
    const instances = data.instances ?? {};
    const treeModels = await this.treeModelsPromise;
    const variantGeoms = treeModels.length
      ? treeModels
      : Array.from({ length: TREE_VARIANTS }, () => this.geoms.tree!);
    const out: THREE.InstancedMesh[] = [];
    const m = new THREE.Matrix4();
    const pos = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    const scale = new THREE.Vector3();
    const up = new THREE.Vector3(0, 1, 0);
    for (const [type, rows] of Object.entries(instances)) {
      if (!RENDERED.has(type)) continue;
      const mat = this.materials.get(type)!;
      if (type === "tree") {
        const groups: number[][][] = Array.from({ length: TREE_VARIANTS }, () => []);
        for (const row of rows) groups[treeVariantFor(row)]!.push(row);
        groups.forEach((group, variant) => {
          if (!group.length) return;
          const geom = variantGeoms[variant] ?? variantGeoms[0]!;
          const inst = new THREE.InstancedMesh(geom, mat, group.length);
          inst.name = `props:tree:${variant}`;
          inst.castShadow = true;
          inst.receiveShadow = false;
          group.forEach((row, i) => {
            pos.set(row[0] ?? 0, row[1] ?? 0, row[2] ?? 0);
            quat.setFromAxisAngle(up, ((row[3] ?? 0) * Math.PI) / 180);
            scale.setScalar(row[4] ?? 1);
            m.compose(pos, quat, scale);
            inst.setMatrixAt(i, m);
          });
          inst.instanceMatrix.needsUpdate = true;
          this.scene.add(inst);
          out.push(inst);
        });
        continue;
      }
      if (!this.geoms[type]) continue;
      const isWall = type === "wall";
      const inst = new THREE.InstancedMesh(this.geoms[type], mat, rows.length);
      inst.name = `props:${type}`;
      inst.castShadow = true;
      inst.receiveShadow = isWall;
      rows.forEach((row, i) => {
        pos.set(row[0] ?? 0, row[1] ?? 0, row[2] ?? 0);
        quat.setFromAxisAngle(up, ((row[3] ?? 0) * Math.PI) / 180);
        if (isWall) {
          // Wall rows carry segment length as scale and height as variant.
          const length = row[4] ?? 1;
          const height = typeof row[5] === "number" && row[5] > 0 ? row[5] : 2.4;
          scale.set(length, height, 1);
        } else {
          scale.setScalar(row[4] ?? 1);
        }
        m.compose(pos, quat, scale);
        inst.setMatrixAt(i, m);
      });
      inst.instanceMatrix.needsUpdate = true;
      if (type === "lamp_street") {
        // Knocked lamps change their per-instance matrix; avoid a stale
        // frustum sphere and apply any transforms already reported.
        inst.frustumCulled = false;
        this.lampChunks.set(chunkId, { mesh: inst, rows });
        this.applyLampOverrides(chunkId);
      }
      this.scene.add(inst);
      out.push(inst);
    }
    this.meshes.set(chunkId, out);
    return out.length;
  }

  remove(chunkId: string): void {
    for (const mesh of this.meshes.get(chunkId) ?? []) {
      this.scene.remove(mesh);
      mesh.dispose();
    }
    this.meshes.delete(chunkId);
    this.lampChunks.delete(chunkId);
    this.lampOverrides.delete(chunkId);
  }

  /** Update one lamp instance to a knocked/tilted pose. The position is the
   * geometric ground origin so scale and yaw compose like the original row. */
  updateLamp(
    chunkId: string,
    index: number,
    pos: { x: number; y: number; z: number },
    quat: { x: number; y: number; z: number; w: number },
  ): void {
    const entry = this.lampChunks.get(chunkId);
    if (!entry || index < 0 || index >= entry.rows.length) {
      let map = this.lampOverrides.get(chunkId);
      if (!map) {
        map = new Map();
        this.lampOverrides.set(chunkId, map);
      }
      map.set(index, { pos, quat });
      return;
    }
    this.writeLampMatrix(entry, index, pos, quat);
  }

  private applyLampOverrides(chunkId: string): void {
    const entry = this.lampChunks.get(chunkId);
    const overrides = this.lampOverrides.get(chunkId);
    if (!entry || !overrides) return;
    for (const [index, pose] of overrides) {
      if (index >= 0 && index < entry.rows.length) {
        this.writeLampMatrix(entry, index, pose.pos, pose.quat);
      }
    }
  }

  private writeLampMatrix(
    entry: { mesh: THREE.InstancedMesh; rows: number[][] },
    index: number,
    pos: { x: number; y: number; z: number },
    quat: { x: number; y: number; z: number; w: number },
  ): void {
    const row = entry.rows[index] ?? [];
    const m = new THREE.Matrix4();
    m.compose(
      new THREE.Vector3(pos.x, pos.y, pos.z),
      new THREE.Quaternion(quat.x, quat.y, quat.z, quat.w),
      new THREE.Vector3().setScalar(row[4] ?? 1),
    );
    entry.mesh.setMatrixAt(index, m);
    entry.mesh.instanceMatrix.needsUpdate = true;
  }

  /** Variant geometry count (8 with CC0 models, 1 fallback). */
  async treeVariantCount(): Promise<number> {
    return (await this.treeModelsPromise).length || 1;
  }

  get meshCount(): number {
    let n = 0;
    for (const list of this.meshes.values()) n += list.length;
    return n;
  }
}
