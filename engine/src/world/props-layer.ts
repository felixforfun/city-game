/** A2.7-thin props: instanced simple meshes for OSM-mapped vegetation and
 * street furniture — one tree model, a simple lamp and a bench. Types and
 * transforms come from each chunk's props.json (instances: type ->
 * [x, y, z, rotDeg, scale]); the same file feeds A3.1's prop colliders.
 * Full card swaps in the asset catalog (CC0 models, parked cars, LODs). */

import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

import type { CityPack } from "./city-pack";

/** Simple geometries, centred so y=0 sits at the prop's ground point. */
export function buildTreeGeometry(): THREE.BufferGeometry {
  const trunk = new THREE.CylinderGeometry(0.12, 0.18, 1.6, 6);
  trunk.translate(0, 0.8, 0);
  const crown = new THREE.SphereGeometry(1.35, 8, 6);
  crown.scale(1, 1.25, 1);
  crown.translate(0, 2.6, 0);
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

const MATERIALS: Record<string, { color: number; roughness: number }> = {
  tree: { color: 0x3f6b34, roughness: 0.9 },
  lamp_street: { color: 0x3d4246, roughness: 0.6 },
  bench: { color: 0x6b5638, roughness: 0.85 },
};

/** Which props.json types render in the thin slice (parked cars wait for
 * the A2.7 full card — they reuse the vehicle models there). */
const RENDERED = new Set(["tree", "lamp_street", "bench"]);

type Geoms = Record<string, THREE.BufferGeometry>;

export function buildPropGeometries(): Geoms {
  return {
    tree: buildTreeGeometry(),
    lamp_street: buildLampGeometry(),
    bench: buildBenchGeometry(),
  };
}

export class PropsLayer {
  private readonly geoms: Geoms;
  private readonly meshes = new Map<string, THREE.InstancedMesh[]>();
  private readonly materials = new Map<string, THREE.MeshStandardMaterial>();

  constructor(
    private readonly pack: CityPack,
    private readonly scene: THREE.Scene,
  ) {
    this.geoms = buildPropGeometries();
    for (const [type, spec] of Object.entries(MATERIALS)) {
      this.materials.set(type, new THREE.MeshStandardMaterial(spec));
    }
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
    const out: THREE.InstancedMesh[] = [];
    const m = new THREE.Matrix4();
    const pos = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    const scale = new THREE.Vector3();
    const up = new THREE.Vector3(0, 1, 0);
    for (const [type, rows] of Object.entries(instances)) {
      if (!RENDERED.has(type) || !this.geoms[type]) continue;
      const mat = this.materials.get(type)!;
      const inst = new THREE.InstancedMesh(this.geoms[type], mat, rows.length);
      inst.castShadow = true;
      inst.receiveShadow = false;
      let i = 0;
      for (const row of rows) {
        const x = row[0] ?? 0, y = row[1] ?? 0, z = row[2] ?? 0;
        const rotDeg = row[3] ?? 0;
        const s = row[4] ?? 1;
        pos.set(x, y, z);
        quat.setFromAxisAngle(up, (rotDeg * Math.PI) / 180);
        scale.setScalar(s);
        m.compose(pos, quat, scale);
        inst.setMatrixAt(i++, m);
      }
      inst.instanceMatrix.needsUpdate = true;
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
  }

  get meshCount(): number {
    let n = 0;
    for (const list of this.meshes.values()) n += list.length;
    return n;
  }
}
