/** External GLB landmarks: content-driven landmark models stored under
 * engine/assets/models/landmarks. Placement comes from content (world x/z,
 * base y, yaw and scale) with chunk-metadata fallbacks to the matched
 * building centroid and footprint orientation. */

import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";

import type { CityPack } from "../world/city-pack";
import { footprintRotation } from "./decor";
import {
  findLandmarkBuilding,
  indexLandmarkBuildings,
  type LandmarkEntryMeta,
  type VisualChunkMeta,
} from "./visuals";

/** Vite-visible URLs for external landmark models. Keys match `model.glb`
 * in content/landmarks.json. */
export const LANDMARK_MODEL_URLS: Readonly<Record<string, string>> = {
  "models/landmarks/hall_copper_roof.glb": new URL(
    "../../assets/models/landmarks/hall_copper_roof.glb", import.meta.url,
  ).href,
  "models/landmarks/harbor_lighthouse.glb": new URL(
    "../../assets/models/landmarks/harbor_lighthouse.glb", import.meta.url,
  ).href,
  "models/landmarks/lion_monument.glb": new URL(
    "../../assets/models/landmarks/lion_monument.glb", import.meta.url,
  ).href,
  "models/landmarks/rail_station.glb": new URL(
    "../../assets/models/landmarks/rail_station.glb", import.meta.url,
  ).href,
};

const GLB_PATH = /^models\/landmarks\/[a-z0-9_]+\.glb$/;

export interface ParsedExternalModel {
  glb: string;
  position: [number, number] | null;
  offset: [number, number];
  y: number | null;
  yawDeg: number | null;
  scale: number;
}

export interface ExternalLandmarkSpec {
  id: string;
  name: string;
  glb: string;
  url: string;
  x: number;
  z: number;
  y: number | null;
  /** Rotation about +Y, radians (content yaw_deg converted). */
  yaw: number;
  scale: number;
}

export interface ExternalLandmarkObject {
  id: string;
  name: string;
  spec: ExternalLandmarkSpec;
  object: THREE.Group;
  /** Opaque meshes that should receive physics colliders. */
  colliderMeshes: THREE.Mesh[];
  dispose(): void;
}

function finite(v: unknown): v is number {
  return typeof v === "number" && Number.isFinite(v);
}

function pair(v: unknown): [number, number] | null {
  if (!Array.isArray(v) || v.length < 2) return null;
  const a = Number(v[0]);
  const b = Number(v[1]);
  return Number.isFinite(a) && Number.isFinite(b) ? [a, b] : null;
}

/** Validate one `model` block; null for other strategies or malformed data. */
export function parseExternalLandmarkModel(raw: unknown): ParsedExternalModel | null {
  if (!raw || typeof raw !== "object") return null;
  const model = raw as Record<string, unknown>;
  if (model.strategy !== "external_glb") return null;
  if (typeof model.glb !== "string" || !GLB_PATH.test(model.glb)) return null;
  const p = model.placement && typeof model.placement === "object"
    ? model.placement as Record<string, unknown>
    : {};
  const position = pair(p.position);
  const offset = pair(p.offset) ?? [0, 0];
  const y = finite(p.y) ? p.y : null;
  const yawDeg = finite(p.yaw_deg) ? p.yaw_deg : null;
  const scale = finite(p.scale) && p.scale > 0
    ? Math.max(0.05, Math.min(20, p.scale))
    : 1;
  return { glb: model.glb, position, offset, y, yawDeg, scale };
}

export interface ExternalLandmarkSource {
  id?: string;
  name?: string;
  ref?: { osm?: string; wikidata?: string };
  model?: unknown;
}

/** Resolve model entries to world placements, using chunk metadata only when
 * explicit position/yaw are absent. */
export function collectExternalLandmarks(
  landmarks: readonly ExternalLandmarkSource[],
  metas: readonly VisualChunkMeta[],
  modelUrls: Readonly<Record<string, string>> = LANDMARK_MODEL_URLS,
): ExternalLandmarkSpec[] {
  const index = indexLandmarkBuildings(metas);
  const out: ExternalLandmarkSpec[] = [];
  for (const lm of landmarks) {
    const parsed = parseExternalLandmarkModel(lm.model);
    if (!parsed) continue;
    const url = modelUrls[parsed.glb];
    if (!url) continue;
    let position = parsed.position;
    const yawDeg = parsed.yawDeg;
    let building = undefined as ReturnType<typeof findLandmarkBuilding>;
    if (!position || yawDeg === null) {
      building = findLandmarkBuilding(lm as LandmarkEntryMeta, index);
    }
    if (!position && building?.centroid && building.centroid.length >= 2) {
      const cx = Number(building.centroid[0]);
      const cz = Number(building.centroid[1]);
      if (Number.isFinite(cx) && Number.isFinite(cz)) position = [cx, cz];
    }
    if (!position) continue;
    const x = position[0] + parsed.offset[0];
    const z = position[1] + parsed.offset[1];
    const yaw = yawDeg !== null
      ? (yawDeg * Math.PI) / 180
      : footprintRotation(building?.footprint);
    const id = lm.id ?? parsed.glb.replace(/^.*\//, "").replace(/\.glb$/, "");
    out.push({
      id,
      name: lm.name ?? id,
      glb: parsed.glb,
      url,
      x,
      z,
      y: parsed.y,
      yaw,
      scale: parsed.scale,
    });
  }
  return out;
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

export interface LoadExternalLandmarkOptions {
  loader?: Pick<GLTFLoader, "loadAsync">;
  modelUrls?: Readonly<Record<string, string>>;
}

async function loadMetaChunks(pack: CityPack): Promise<VisualChunkMeta[]> {
  const entries = pack.manifest.chunks.filter((c) => !!c.files.meta);
  const metas = await Promise.all(entries.map(async (chunk) => {
    try {
      const resp = await fetch(pack.file(chunk.files.meta!));
      if (!resp.ok) return null;
      return (await resp.json()) as VisualChunkMeta;
    } catch {
      return null;
    }
  }));
  return metas.filter((m): m is VisualChunkMeta => m !== null);
}

export async function loadExternalLandmarks(
  pack: CityPack,
  opts: LoadExternalLandmarkOptions = {},
): Promise<ExternalLandmarkObject[]> {
  const raw = pack.content.landmarks as { landmarks?: ExternalLandmarkSource[] } | undefined;
  const landmarks = raw?.landmarks ?? [];
  const modelUrls = opts.modelUrls ?? LANDMARK_MODEL_URLS;
  const external = landmarks
    .map((lm) => ({ lm, parsed: parseExternalLandmarkModel(lm.model) }))
    .filter((x): x is { lm: ExternalLandmarkSource; parsed: ParsedExternalModel } => !!x.parsed);
  if (!external.length) return [];
  const needsMeta = external.some(({ parsed }) =>
    !parsed.position || parsed.yawDeg === null);
  const metas = needsMeta ? await loadMetaChunks(pack) : [];
  const specs = collectExternalLandmarks(landmarks, metas, modelUrls);
  let loader = opts.loader;
  if (!loader) {
    const gltfLoader = new GLTFLoader();
    gltfLoader.setMeshoptDecoder(MeshoptDecoder);
    loader = gltfLoader;
  }
  const results = await Promise.all(specs.map(async (spec): Promise<ExternalLandmarkObject | null> => {
    try {
      const gltf = await loader!.loadAsync(spec.url);
      const sceneRoot = gltf.scene;
      const object = new THREE.Group();
      object.name = `landmark-model:${spec.id}`;
      object.position.set(spec.x, spec.y ?? 0, spec.z);
      object.rotation.y = spec.yaw;
      object.scale.setScalar(spec.scale);
      object.add(sceneRoot);
      const colliderMeshes: THREE.Mesh[] = [];
      sceneRoot.traverse((child) => {
        const mesh = child as THREE.Mesh;
        if (!mesh.isMesh) return;
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        const transparent = mats.some((m) => !!m && m.transparent);
        mesh.castShadow = !transparent;
        mesh.receiveShadow = true;
        if (!transparent) colliderMeshes.push(mesh);
      });
      return {
        id: spec.id,
        name: spec.name,
        spec,
        object,
        colliderMeshes,
        dispose: () => {
          object.removeFromParent();
          disposeObject(object);
        },
      };
    } catch {
      return null;
    }
  }));
  return results.filter((r): r is ExternalLandmarkObject => r !== null);
}

/** Scene owner for external landmark models. Static content stays loaded for
 * the session; omitted base y values follow the terrain via sync(). */
export class LandmarkModelLayer {
  readonly group = new THREE.Group();
  private readonly models = new Map<string, ExternalLandmarkObject>();

  constructor(private readonly scene: THREE.Scene) {
    this.group.name = "landmark-models";
    scene.add(this.group);
  }

  set(models: readonly ExternalLandmarkObject[]): void {
    this.clear();
    for (const model of models) {
      this.group.add(model.object);
      this.models.set(model.id, model);
    }
  }

  get count(): number { return this.models.size; }

  sync(heightAt: (x: number, z: number) => number | null): void {
    for (const model of this.models.values()) {
      if (model.spec.y !== null) continue;
      const y = heightAt(model.spec.x, model.spec.z);
      if (y !== null && Number.isFinite(y)) model.object.position.y = y;
    }
  }

  private clear(): void {
    for (const model of this.models.values()) model.dispose();
    this.models.clear();
  }

  dispose(): void {
    this.clear();
    this.scene.remove(this.group);
  }
}
