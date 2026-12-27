/** CC0 low-poly tree models loaded from GLB and baked into vertex-coloured
 * geometries suitable for InstancedMesh. Sources carry their palette as
 * material base-colour factors (no COLOR_0), so each primitive's colour is
 * written into a `color` attribute before primitives are merged. Failures
 * resolve to an empty list and callers keep the procedural fallback. */

import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

/** Variant order matches the pipeline's tree_variant() mapping. */
export const TREE_MODEL_FILES = [
  "CommonTree_1.glb", // 0 round broadleaf
  "BirchTree_1.glb", // 1 birch
  "PineTree_1.glb", // 2 fir/spruce
  "PineTree_2.glb", // 3 pine
  "CommonTree_2.glb", // 4 broad crown
  "CommonTree_5.glb", // 5 compact broadleaf
  "CommonTree_3.glb", // 6 tall broadleaf
  "Willow_1.glb", // 7 willow
];

export const TREE_MODEL_URLS = TREE_MODEL_FILES.map(
  (file) =>
    new URL(`../../assets/models/trees/${file}`, import.meta.url).href,
);

/** Source models are ~2.5-3.5 m tall; scale up to read as mature park trees. */
export const TREE_MODEL_SCALE = 1.65;

function bakeGeometry(mesh: THREE.Mesh): THREE.BufferGeometry | null {
  let geo = mesh.geometry.clone();
  if (geo.index) geo = geo.toNonIndexed();
  const matrix = mesh.matrixWorld;
  geo.applyMatrix4(matrix);
  if (!geo.getAttribute("normal")) geo.computeVertexNormals();
  geo.deleteAttribute("uv");
  geo.deleteAttribute("uv1");
  geo.deleteAttribute("uv2");
  geo.deleteAttribute("tangent");
  const pos = geo.getAttribute("position");
  if (!pos || !pos.count) {
    geo.dispose();
    return null;
  }
  const mat = mesh.material as THREE.MeshStandardMaterial | undefined;
  const color = mat?.color ?? new THREE.Color(0x4b623e);
  const colors = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    colors[i * 3] = color.r;
    colors[i * 3 + 1] = color.g;
    colors[i * 3 + 2] = color.b;
  }
  geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  return geo;
}

export function bakeTreeGeometry(root: THREE.Object3D): THREE.BufferGeometry | null {
  root.updateMatrixWorld(true);
  const parts: THREE.BufferGeometry[] = [];
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    const baked = bakeGeometry(mesh);
    if (baked) parts.push(baked);
  });
  if (!parts.length) return null;
  const merged = mergeGeometries(parts, false);
  for (const part of parts) part.dispose();
  if (!merged) return null;
  merged.scale(TREE_MODEL_SCALE, TREE_MODEL_SCALE, TREE_MODEL_SCALE);
  merged.computeBoundingBox();
  const minY = merged.boundingBox?.min.y ?? 0;
  if (Math.abs(minY) > 1e-3) merged.translate(0, -minY, 0);
  merged.computeBoundingSphere();
  return merged;
}

export async function loadTreeGeometries(
  urls: readonly string[] = TREE_MODEL_URLS,
  loader: Pick<GLTFLoader, "loadAsync"> = new GLTFLoader(),
): Promise<THREE.BufferGeometry[]> {
  const results = await Promise.allSettled(
    urls.map(async (url) => {
      const gltf = await loader.loadAsync(url);
      const geometry = bakeTreeGeometry(gltf.scene);
      if (!geometry) throw new Error(`no tree mesh in ${url}`);
      return geometry;
    }),
  );
  const out: THREE.BufferGeometry[] = [];
  for (const result of results) {
    if (result.status === "fulfilled") out.push(result.value);
    else console.warn("tree model failed:", result.reason);
  }
  return out;
}
