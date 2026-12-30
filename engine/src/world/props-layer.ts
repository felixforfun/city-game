/** A2.7/ER-002..ER-025 props: instanced street furniture and vegetation.
 * Types and transforms come from each chunk's props.json (instances: type ->
 * [x, y, z, rotDeg, scale, variant?, label?]); the same file feeds A3.1's
 * prop colliders. Selected GLB models replace procedural geometries when
 * available; failures keep the deterministic procedural fallback. */

import * as THREE from "three";

import type { CityPack } from "./city-pack";
import { loadTreeGeometries, TREE_MODEL_URLS } from "./tree-models";
import {
  buildBenchGeometry,
  buildFountainGeometry,
  buildLampGeometry,
  buildTreeGeometry,
  buildUmbrellaGeometry,
  buildWallGeometry,
} from "./prop-builders-legacy";
import {
  MENU_CASE_HEIGHT,
  MENU_CASE_MOUNT_Y,
  MENU_CASE_WIDTH,
} from "./street-prop-geometry";
import { menuCaseTexture } from "./sign-paint";
import { addStallLabel } from "./prop-label-mesh";
import {
  MODEL_BY_TYPE,
  loadPropModel,
  modelKeyFor,
  type PropModel,
} from "./prop-model-catalog";
import {
  buildPropGeometries,
  materialFor,
  PROCEDURAL,
  RENDERED_PROP_SET,
  sandwichBoardTexture,
  variantFor,
} from "./prop-registry";

export {
  buildTreeGeometry,
  buildLampGeometry,
  buildBenchGeometry,
  buildWallGeometry,
  buildFountainGeometry,
  buildUmbrellaGeometry,
};
export { UMBRELLA_VARIANTS, PLANTER_KINDS, BOLLARD_VARIANTS } from "./street-prop-geometry";
export { RENDERED_PROP_TYPES, buildPropGeometries } from "./prop-registry";
export const TREE_VARIANTS = TREE_MODEL_URLS.length;

type Geoms = Record<string, THREE.BufferGeometry>;

export class PropsLayer {
  private readonly geoms: Geoms;
  private readonly treeModelsPromise: Promise<THREE.BufferGeometry[]>;
  private readonly modelPromises = new Map<string, Promise<PropModel | null>>();
  private readonly meshes = new Map<string, THREE.Object3D[]>();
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
    private readonly loadModel: (key: string) => Promise<PropModel | null> = loadPropModel,
  ) {
    this.geoms = buildPropGeometries();
    this.treeModelsPromise = loadTreeGeometries().catch(() => []);
  }

  private modelFor(type: string, variant: number): Promise<PropModel | null> {
    const key = modelKeyFor(type, variant);
    if (!key || !MODEL_BY_TYPE[type]) return Promise.resolve(null);
    let pending = this.modelPromises.get(key);
    if (!pending) {
      pending = this.loadModel(key);
      this.modelPromises.set(key, pending);
    }
    return pending;
  }

  private buildGeometry(
    type: string, variant: number, model: THREE.BufferGeometry | null,
  ): THREE.BufferGeometry {
    if (model) return model;
    const builder = PROCEDURAL[type];
    if (builder) return builder(variant);
    return this.geoms[type] ?? new THREE.BoxGeometry(1, 1, 1);
  }

  /** Add instanced props for one chunk (idempotent). */
  async add(chunkId: string): Promise<number> {
    if (this.meshes.has(chunkId)) return 0;
    const chunk = this.pack.manifest.chunks.find((c) => c.id === chunkId);
    const propsFile = chunk?.files.props;
    if (!propsFile) return 0;
    const resp = await fetch(this.pack.file(propsFile));
    if (!resp.ok) return 0;
    const data = (await resp.json()) as { instances?: Record<string, number[][]> };
    const instances = data.instances ?? {};
    const treeModels = await this.treeModelsPromise;
    const variantGeoms = treeModels.length
      ? treeModels
      : Array.from({ length: TREE_VARIANTS }, () => this.geoms.tree!);
    const out: THREE.Object3D[] = [];
    const m = new THREE.Matrix4();
    const pos = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    const scale = new THREE.Vector3();
    const up = new THREE.Vector3(0, 1, 0);
    const pending = Object.entries(instances).flatMap(([type, rows]) =>
      RENDERED_PROP_SET.has(type) && Array.isArray(rows) && rows.length
        ? this.groupByVariant(type, rows).map(([v]) => this.modelFor(type, v)) : []);
    await Promise.all(pending);
    for (const [type, rows] of Object.entries(instances)) {
      if (!RENDERED_PROP_SET.has(type) || !Array.isArray(rows) || !rows.length) continue;
      if (type === "tree") {
        for (const [variant, group] of this.groupByVariant(type, rows)) {
          const geom = variantGeoms[variant] ?? variantGeoms[0]!;
          this.addInstanced(out, geom, materialFor("tree", true), group, chunkId,
            `props:tree:${variant}`, { cast: true, receive: false }, "tree", pos, quat, scale, up, m);
        }
        continue;
      }
      if (type === "wall") {
        this.addWalls(out, rows, pos, quat, scale, up, m);
        continue;
      }
      if (type === "sandwich_board"
          && rows.some((r) => typeof (r as unknown[])[6] === "string")) {
        for (const row of rows) {
          await this.addLabeledBoard(out, row);
        }
        continue;
      }
      if (type === "menu_case"
          && rows.some((r) => typeof (r as unknown[])[6] === "string")) {
        for (const row of rows) this.addLabeledMenuCase(out, row);
        continue;
      }
      const grouped = this.groupByVariant(type, rows);
      for (const [variant, group] of grouped) {
        const model = await this.modelFor(type, variant);
        const geom = this.buildGeometry(type, variant, model?.geometry ?? null);
        const mat = model
          ? (model.materials.length === 1 ? model.materials[0]! : model.materials)
          : materialFor(type, !!geom.getAttribute("color"));
        const inst = this.addInstanced(
          out, geom, mat, group, chunkId,
          grouped.length > 1 ? `props:${type}:${variant}` : `props:${type}`,
          {
            cast: type !== "manhole_cover" && type !== "storm_drain",
            receive: type === "wall" || type === "manhole_cover" || type === "storm_drain",
          },
          type, pos, quat, scale, up, m,
        );
        if (type === "lamp_street") {
          inst.frustumCulled = false;
          if (variant === 0) {
            this.lampChunks.set(chunkId, { mesh: inst, rows: group.rows });
            this.applyLampOverrides(chunkId);
          }
        }
      }
      if (type === "cafe_canopy_stall") {
        for (const row of rows) addStallLabel(out, row, this.scene);
      }
    }
    this.meshes.set(chunkId, out);
    return out.length;
  }

  private groupByVariant(type: string, rows: number[][]): Array<[number, { rows: number[][]; count: number }]> {
    const groups = new Map<number, number[][]>();
    for (const row of rows) {
      const v = variantFor(type, row);
      const list = groups.get(v);
      if (list) list.push(row);
      else groups.set(v, [row]);
    }
    return [...groups.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([v, group]) => [v, { rows: group, count: group.length }]);
  }

  private addInstanced(
    out: THREE.Object3D[],
    geom: THREE.BufferGeometry,
    mat: THREE.Material | THREE.Material[],
    group: { rows: number[][]; count: number },
    chunkId: string,
    name: string,
    shadow: { cast: boolean; receive: boolean },
    type: string,
    pos: THREE.Vector3,
    quat: THREE.Quaternion,
    scale: THREE.Vector3,
    up: THREE.Vector3,
    m: THREE.Matrix4,
  ): THREE.InstancedMesh {
    const inst = new THREE.InstancedMesh(geom, mat, group.count);
    inst.name = name;
    inst.castShadow = shadow.cast;
    inst.receiveShadow = shadow.receive;
    group.rows.forEach((row, i) => {
      pos.set(row[0] ?? 0, row[1] ?? 0, row[2] ?? 0);
      quat.setFromAxisAngle(up, ((row[3] ?? 0) * Math.PI) / 180);
      if (type === "awning" || type === "flower_box") {
        scale.set(row[4] ?? 1, 1, 1);
      } else {
        scale.setScalar(row[4] ?? 1);
      }
      m.compose(pos, quat, scale);
      inst.setMatrixAt(i, m);
    });
    inst.instanceMatrix.needsUpdate = true;
    this.scene.add(inst);
    out.push(inst);
    return inst;
  }

  private addWalls(
    out: THREE.Object3D[], rows: number[][],
    pos: THREE.Vector3, quat: THREE.Quaternion, scale: THREE.Vector3,
    up: THREE.Vector3, m: THREE.Matrix4,
  ): void {
    const mat = materialFor("wall", true);
    const inst = new THREE.InstancedMesh(this.geoms.wall!, mat, rows.length);
    inst.name = "props:wall";
    inst.castShadow = true;
    inst.receiveShadow = true;
    rows.forEach((row, i) => {
      pos.set(row[0] ?? 0, row[1] ?? 0, row[2] ?? 0);
      quat.setFromAxisAngle(up, ((row[3] ?? 0) * Math.PI) / 180);
      const length = row[4] ?? 1;
      const height = typeof row[5] === "number" && row[5] > 0 ? row[5] : 2.4;
      scale.set(length, height, 1);
      m.compose(pos, quat, scale);
      inst.setMatrixAt(i, m);
    });
    inst.instanceMatrix.needsUpdate = true;
    this.scene.add(inst);
    out.push(inst);
  }

  private async addLabeledBoard(out: THREE.Object3D[], row: number[]): Promise<void> {
    const model = await this.modelFor("sandwich_board", 0);
    const geom = this.buildGeometry("sandwich_board", 0, model?.geometry ?? null);
    const label = (row as unknown[])[6];
    const tex = typeof label === "string" ? sandwichBoardTexture(label) : null;
    const mat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.85,
      map: tex,
      vertexColors: !tex && !!geom.getAttribute("color"),
    });
    const mesh = new THREE.Mesh(geom, mat);
    mesh.name = "props:sandwich_board";
    mesh.position.set(row[0] ?? 0, row[1] ?? 0, row[2] ?? 0);
    mesh.rotation.y = ((row[3] ?? 0) * Math.PI) / 180;
    mesh.scale.setScalar(row[4] ?? 1);
    mesh.castShadow = true;
    this.scene.add(mesh);
    out.push(mesh);
  }

  private addLabeledMenuCase(out: THREE.Object3D[], row: number[]): void {
    const group = new THREE.Group();
    group.name = "props:menu_case";
    group.position.set(row[0] ?? 0, row[1] ?? 0, row[2] ?? 0);
    group.rotation.y = ((row[3] ?? 0) * Math.PI) / 180;
    group.scale.setScalar(row[4] ?? 1);
    const baseGeo = this.buildGeometry("menu_case", 0, null);
    const base = new THREE.Mesh(baseGeo, materialFor("menu_case", !!baseGeo.getAttribute("color")));
    base.name = "props:menu_case:frame";
    base.castShadow = true;
    group.add(base);
    const label = (row as unknown[])[6];
    const tex = typeof label === "string" ? menuCaseTexture(label) : null;
    const paperGeo = new THREE.PlaneGeometry(MENU_CASE_WIDTH - 0.08, MENU_CASE_HEIGHT - 0.08);
    const paperMat = new THREE.MeshStandardMaterial({
      color: tex ? 0xffffff : 0xefe6d2,
      map: tex,
      roughness: 0.8,
    });
    const paper = new THREE.Mesh(paperGeo, paperMat);
    paper.name = "props:menu_case:paper";
    paper.position.set(0, MENU_CASE_MOUNT_Y, 0.105);
    group.add(paper);
    this.scene.add(group);
    out.push(group);
  }

  remove(chunkId: string): void {
    const disposeMaterial = (
      mat: THREE.Material | THREE.Material[] | undefined,
    ): void => {
      if (!mat) return;
      if (Array.isArray(mat)) {
        for (const item of mat) disposeMaterial(item);
        return;
      }
      if (mat.userData?.propModelShared) return;
      const map = (mat as THREE.MeshStandardMaterial).map;
      if (map && !map.userData?.propModelShared) map.dispose();
      mat.dispose?.();
    };
    const disposeObject = (node: THREE.Object3D): void => {
      const inst = node as THREE.InstancedMesh;
      if (inst.isInstancedMesh) {
        inst.dispose();
        disposeMaterial(inst.material);
        return;
      }
      const m = node as THREE.Mesh;
      if (m.isMesh) {
        if (!m.geometry?.userData?.propModelShared) m.geometry?.dispose?.();
        disposeMaterial(m.material);
      }
      for (const child of node.children) disposeObject(child);
    };
    for (const mesh of this.meshes.get(chunkId) ?? []) {
      this.scene.remove(mesh);
      disposeObject(mesh);
    }
    this.meshes.delete(chunkId);
    this.lampChunks.delete(chunkId);
    this.lampOverrides.delete(chunkId);
  }

  /** Update one lamp instance to a knocked/tilted pose. */
  updateLamp(
    chunkId: string, index: number,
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
