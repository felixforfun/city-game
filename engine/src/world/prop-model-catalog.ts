/** Selected ER-002..ER-025 GLB props (CC0 / CC-BY 4.0, see
 * engine/assets/ledger.json). Models are normalized to metres, grounded at
 * y=0 and centred in XZ, then baked into one geometry per type/variant for
 * instancing. Missing/failed loads keep the procedural geometry. */

import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

export interface PropModelSpec {
  file: string;
  /** Source-unit to metre scale (most selected models are already metres). */
  scale: number;
  rotateY?: number;
}

export const PROP_MODEL_SPECS: Record<string, PropModelSpec> = {
  outdoor_table_chair_set_01: { file: "outdoor_table_chair_set_01.glb", scale: 1 },
  cafe_menu_chalkboard_blank: { file: "cafe-menu-chalkboard-blank.glb", scale: 1 },
  planter_box_02: { file: "planter_box_02.glb", scale: 1 },
  street_planter: { file: "street-planter.glb", scale: 1 },
  clothes_rack: { file: "clothes-rack.glb", scale: 1 },
  comic_book_spinner: { file: "comic-book-spinner.glb", scale: 1 },
  wooden_bucket_01: { file: "wooden_bucket_01.glb", scale: 1 },
  storm_drain: { file: "storm-drain.glb", scale: 1 },
  bicycle_stand_7456: { file: "bicycle_stand_7456.glb", scale: 1 },
  bicycle_lowpoly_3k: { file: "bicycle_lowpoly_3k.glb", scale: 0.01 },
  trash_can: { file: "trash-can.glb", scale: 1 },
  dock_bollard: { file: "dock-bollard.glb", scale: 1 },
  vending_machine: { file: "vending-machine.glb", scale: 1 },
  german_post_box: { file: "german_post_box.glb", scale: 0.03 },
  beer_set_8240: { file: "beer_set_8240.glb", scale: 1 },
  market_stall: { file: "market-stall.glb", scale: 1 },
  tavern_stool: { file: "tavern-stool.glb", scale: 1 },
  advertising_column: { file: "advertising-column.glb", scale: 1 },
  street_lantern_2780: { file: "street_lantern_2780.glb", scale: 1 },
  tree_grate: { file: "tree_grate.glb", scale: 0.1 },
  hanging_basket: { file: "hanging-basket.glb", scale: 1 },
  planter_box_01: { file: "planter_box_01.glb", scale: 1 },
  potted_plant_04: { file: "potted_plant_04.glb", scale: 2.2 },
  newsstand_kiosk: { file: "newsstand-kiosk.glb", scale: 1 },
};

/** Per-file Vite asset URLs. A directory URL loses its trailing slash under
 * Vite's `new URL(..., import.meta.url)` rewrite, which made every request hit
 * `/assets/models/props<file>` and silently fall back to procedural geometry. */
export const PROP_MODEL_URLS: Readonly<Record<string, string>> = {
  outdoor_table_chair_set_01: new URL("../../assets/models/props/outdoor_table_chair_set_01.glb", import.meta.url).href,
  cafe_menu_chalkboard_blank: new URL("../../assets/models/props/cafe-menu-chalkboard-blank.glb", import.meta.url).href,
  planter_box_02: new URL("../../assets/models/props/planter_box_02.glb", import.meta.url).href,
  street_planter: new URL("../../assets/models/props/street-planter.glb", import.meta.url).href,
  clothes_rack: new URL("../../assets/models/props/clothes-rack.glb", import.meta.url).href,
  comic_book_spinner: new URL("../../assets/models/props/comic-book-spinner.glb", import.meta.url).href,
  wooden_bucket_01: new URL("../../assets/models/props/wooden_bucket_01.glb", import.meta.url).href,
  storm_drain: new URL("../../assets/models/props/storm-drain.glb", import.meta.url).href,
  bicycle_stand_7456: new URL("../../assets/models/props/bicycle_stand_7456.glb", import.meta.url).href,
  bicycle_lowpoly_3k: new URL("../../assets/models/props/bicycle_lowpoly_3k.glb", import.meta.url).href,
  trash_can: new URL("../../assets/models/props/trash-can.glb", import.meta.url).href,
  dock_bollard: new URL("../../assets/models/props/dock-bollard.glb", import.meta.url).href,
  vending_machine: new URL("../../assets/models/props/vending-machine.glb", import.meta.url).href,
  german_post_box: new URL("../../assets/models/props/german_post_box.glb", import.meta.url).href,
  beer_set_8240: new URL("../../assets/models/props/beer_set_8240.glb", import.meta.url).href,
  market_stall: new URL("../../assets/models/props/market-stall.glb", import.meta.url).href,
  tavern_stool: new URL("../../assets/models/props/tavern-stool.glb", import.meta.url).href,
  advertising_column: new URL("../../assets/models/props/advertising-column.glb", import.meta.url).href,
  street_lantern_2780: new URL("../../assets/models/props/street_lantern_2780.glb", import.meta.url).href,
  tree_grate: new URL("../../assets/models/props/tree_grate.glb", import.meta.url).href,
  hanging_basket: new URL("../../assets/models/props/hanging-basket.glb", import.meta.url).href,
  planter_box_01: new URL("../../assets/models/props/planter_box_01.glb", import.meta.url).href,
  potted_plant_04: new URL("../../assets/models/props/potted_plant_04.glb", import.meta.url).href,
  newsstand_kiosk: new URL("../../assets/models/props/newsstand-kiosk.glb", import.meta.url).href,
};

/** type/variant -> model spec key. Variant arrays are indexed by variant. */
export const MODEL_BY_TYPE: Record<string, Record<number, string>> = {
  cafe_table: { 0: "outdoor_table_chair_set_01" },
  sandwich_board: { 0: "cafe_menu_chalkboard_blank" },
  planter: { 0: "planter_box_02", 1: "street_planter", 3: "planter_box_01", 4: "potted_plant_04" },
  display_rack: { 0: "clothes_rack", 1: "comic_book_spinner", 2: "wooden_bucket_01" },
  waste_basket: { 0: "trash_can" },
  bollard: { 4: "dock_bollard" },
  vending_machine: { 0: "vending_machine" },
  post_box: { 0: "german_post_box" },
  bicycle: { 0: "bicycle_lowpoly_3k" },
  bicycle_parking: { 0: "bicycle_stand_7456" },
  beer_table_set: { 0: "beer_set_8240" },
  cafe_canopy_stall: { 0: "market_stall" },
  bar_stool: { 0: "tavern_stool" },
  advertising_column: { 0: "advertising_column" },
  tree_grate: { 0: "tree_grate" },
  hanging_basket: { 0: "hanging_basket" },
  storm_drain: { 0: "storm_drain" },
  newsstand_kiosk: { 0: "newsstand_kiosk" },
};

export function modelKeyFor(type: string, variant: number): string | undefined {
  const table = MODEL_BY_TYPE[type];
  if (!table) return undefined;
  const cycle = Math.max(...Object.keys(table).map(Number)) + 1;
  const idx = ((Math.trunc(variant) % cycle) + cycle) % cycle;
  return table[idx];
}

export interface PropModel {
  geometry: THREE.BufferGeometry;
  materials: THREE.Material[];
}

function bakeModel(root: THREE.Object3D): PropModel | null {
  root.updateMatrixWorld(true);
  const byMaterial = new Map<THREE.Material, THREE.BufferGeometry[]>();
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    const rawMaterial = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
    if (!rawMaterial) return;
    let geo = mesh.geometry.clone();
    if (geo.index) geo = geo.toNonIndexed();
    geo.applyMatrix4(mesh.matrixWorld);
    const pos = geo.getAttribute("position");
    if (!pos || !pos.count) {
      geo.dispose();
      return;
    }
    if (!geo.getAttribute("normal")) geo.computeVertexNormals();
    if (!geo.getAttribute("uv")) {
      geo.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(pos.count * 2), 2));
    }
    for (const name of Object.keys(geo.attributes)) {
      if (name !== "position" && name !== "normal" && name !== "uv") {
        geo.deleteAttribute(name);
      }
    }
    // We keep only position/normal/uv, so a COLOR_0-driven material flag would
    // reference a missing vertex attribute.
    if (rawMaterial.vertexColors) rawMaterial.vertexColors = false;
    let list = byMaterial.get(rawMaterial);
    if (!list) {
      list = [];
      byMaterial.set(rawMaterial, list);
    }
    list.push(geo);
  });
  if (!byMaterial.size) return null;
  const parts: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  for (const [material, geos] of byMaterial) {
    const part = geos.length === 1 ? geos[0] : mergeGeometries(geos, false);
    if (geos.length > 1) for (const geo of geos) geo.dispose();
    if (!part) return null;
    material.userData.propModelShared = true;
    if (material.vertexColors) material.vertexColors = false;
    parts.push(part);
    materials.push(material);
  }
  const geometry = parts.length === 1 ? parts[0] : mergeGeometries(parts, true);
  if (parts.length > 1) for (const part of parts) part.dispose();
  if (!geometry) return null;
  geometry.userData.propModelShared = true;
  return { geometry, materials };
}

/** Load, normalize and cache one selected model (geometry + source materials). */
export async function loadPropModel(
  key: string,
  loader: Pick<GLTFLoader, "loadAsync"> = new GLTFLoader(),
): Promise<PropModel | null> {
  const spec = PROP_MODEL_SPECS[key];
  const url = PROP_MODEL_URLS[key];
  if (!spec || !url) return null;
  try {
    const gltf = await loader.loadAsync(url);
    const model = bakeModel(gltf.scene);
    if (!model) return null;
    const { geometry } = model;
    geometry.scale(spec.scale, spec.scale, spec.scale);
    if (spec.rotateY) geometry.rotateY(spec.rotateY);
    geometry.computeBoundingBox();
    const bb = geometry.boundingBox;
    if (bb) {
      const cx = (bb.min.x + bb.max.x) / 2;
      const cz = (bb.min.z + bb.max.z) / 2;
      geometry.translate(-cx, -bb.min.y, -cz);
    }
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    return model;
  } catch (err) {
    console.warn(`prop model ${key} failed; using procedural geometry:`, err);
    return null;
  }
}
