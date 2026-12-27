/** Scene layer that places data-driven harbor vessels and jetties at the
 * resolved water level and animates bobbing / looping boats. Vessels may
 * reference an external GLB under engine/assets/models/vessels; named
 * paddle-wheel nodes are rotated about their local X axle. */

import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";

import {
  vesselPoseAt,
  type HarborSpec,
  type VesselSpec,
} from "./harbor";
import {
  buildJetty,
  buildVessel,
  createBuildCtx,
  disposeBuildCtx,
} from "./harbor-meshes";

/** Vite-visible URLs for external vessel models (`model` in
 * content/harbor.json). */
export const HARBOR_MODEL_URLS: Readonly<Record<string, string>> = {
  "models/vessels/paddle_steamer.glb": new URL(
    "../../assets/models/vessels/paddle_steamer.glb", import.meta.url,
  ).href,
};

const PADDLE_WHEEL_RAD_PER_S = 0.8;
const PADDLE_WHEEL_NODE_NAMES = [
  "paddle-wheel:port",
  "paddle-wheel:starboard",
] as const;

/** GLTFLoader sanitizes node names via PropertyBinding.sanitizeNodeName,
 * stripping reserved characters such as ':'. Match both the authored name
 * and its loaded form so real GLBs animate like synthetic test scenes. */
function findNodeByName(root: THREE.Object3D, name: string): THREE.Object3D | undefined {
  return root.getObjectByName(name) ??
    root.getObjectByName(THREE.PropertyBinding.sanitizeNodeName(name));
}

export interface HarborLayerOptions {
  spec: HarborSpec;
  waterLevel: number;
  scene: THREE.Scene;
  modelUrls?: Readonly<Record<string, string>>;
  loader?: Pick<GLTFLoader, "loadAsync">;
}

function disposeObject(root: THREE.Object3D): void {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  const textures = new Set<THREE.Texture>();
  root.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (!mesh.isMesh) return;
    if (mesh.geometry) geometries.add(mesh.geometry);
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const m of mats) {
      if (!m) continue;
      materials.add(m);
      for (const value of Object.values(m as unknown as Record<string, unknown>)) {
        if (value && (value as THREE.Texture).isTexture) {
          textures.add(value as THREE.Texture);
        }
      }
    }
  });
  for (const g of geometries) g.dispose();
  for (const m of materials) m.dispose();
  for (const t of textures) t.dispose();
}

export class HarborLayer {
  readonly group = new THREE.Group();
  /** Resolves once every referenced GLB has loaded or fallen back. */
  readonly ready: Promise<void>;
  private readonly movers: VesselSpec[] = [];
  private readonly ctx = createBuildCtx();
  private readonly scene: THREE.Scene;
  private readonly modelUrls: Readonly<Record<string, string>>;
  private readonly loader: Pick<GLTFLoader, "loadAsync">;
  private readonly loaded: THREE.Object3D[] = [];
  private readonly wheels: Array<{ node: THREE.Object3D; baseX: number }> = [];
  private time = 0;
  private disposed = false;

  constructor(opts: HarborLayerOptions) {
    this.scene = opts.scene;
    this.modelUrls = opts.modelUrls ?? HARBOR_MODEL_URLS;
    this.loader = opts.loader ?? (() => {
      const gltf = new GLTFLoader();
      gltf.setMeshoptDecoder(MeshoptDecoder);
      return gltf;
    })();
    this.group.name = "harbor";
    const root = new THREE.Group();
    this.group.add(root);
    for (const j of opts.spec.jetties) {
      root.add(buildJetty(j, this.ctx, opts.waterLevel));
    }
    const pending: Promise<void>[] = [];
    for (const v of opts.spec.vessels) {
      const vesselRoot = new THREE.Group();
      vesselRoot.name = v.id;
      if (v.model) {
        pending.push(this.loadModel(v, vesselRoot));
      } else {
        buildVessel(vesselRoot, v, this.ctx);
      }
      this.group.add(vesselRoot);
      const pose = vesselPoseAt(v, 0);
      vesselRoot.position.set(pose.x, opts.waterLevel, pose.z);
      vesselRoot.rotation.y = pose.headingRad;
      if (v.motion.kind === "loop" || v.motion.bobM > 0) {
        this.movers.push(v);
        vesselRoot.userData.baseY = opts.waterLevel;
        vesselRoot.userData.spec = v;
      }
    }
    this.ready = Promise.all(pending).then(() => undefined);
    opts.scene.add(this.group);
  }

  private async loadModel(v: VesselSpec, vesselRoot: THREE.Group): Promise<void> {
    const model = v.model;
    if (!model) return;
    const url = this.modelUrls[model];
    if (!url) {
      buildVessel(vesselRoot, v, this.ctx);
      return;
    }
    try {
      const gltf = await this.loader.loadAsync(url);
      if (this.disposed) {
        disposeObject(gltf.scene);
        return;
      }
      const sceneRoot = gltf.scene;
      sceneRoot.traverse((child) => {
        const mesh = child as THREE.Mesh;
        if (!mesh.isMesh) return;
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        const transparent = mats.some((m) => !!m && m.transparent);
        mesh.castShadow = !transparent;
        mesh.receiveShadow = true;
      });
      vesselRoot.add(sceneRoot);
      this.loaded.push(sceneRoot);
      for (const name of PADDLE_WHEEL_NODE_NAMES) {
        const node = findNodeByName(sceneRoot, name);
        if (node) this.wheels.push({ node, baseX: node.rotation.x });
      }
    } catch {
      if (this.disposed) return;
      buildVessel(vesselRoot, v, this.ctx);
    }
  }

  update(dt: number): void {
    this.time += Math.max(0, Number.isFinite(dt) ? dt : 0);
    for (const wheel of this.wheels) {
      wheel.node.rotation.x = wheel.baseX + this.time * PADDLE_WHEEL_RAD_PER_S;
    }
    for (const v of this.movers) {
      const child = this.group.getObjectByName(v.id);
      if (!(child instanceof THREE.Group)) continue;
      const m = v.motion;
      const pose = vesselPoseAt(v, this.time);
      child.position.x = pose.x;
      child.position.z = pose.z;
      child.position.y = (child.userData.baseY as number) +
        Math.sin((this.time / m.periodS) * Math.PI * 2 + m.phase) * m.bobM;
      child.rotation.y = pose.headingRad;
      const heel = (m.heelDeg * Math.PI) / 180;
      child.rotation.z = heel === 0
        ? Math.sin((this.time / (m.periodS * 1.3)) * Math.PI * 2 + m.phase) * 0.025
        : Math.sin((this.time / (m.periodS * 1.3)) * Math.PI * 2 + m.phase) * heel;
      child.rotation.x = Math.sin((this.time / (m.periodS * 0.8)) * Math.PI * 2 + m.phase) * 0.012;
    }
  }

  dispose(): void {
    this.disposed = true;
    this.scene.remove(this.group);
    for (const obj of this.loaded) disposeObject(obj);
    this.loaded.length = 0;
    this.wheels.length = 0;
    disposeBuildCtx(this.ctx);
  }
}
