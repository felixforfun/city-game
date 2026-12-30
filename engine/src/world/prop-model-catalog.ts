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

export const PROP_MODEL_BASE_URL = new URL("../../assets/models/props/", import.meta.url).href;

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

function bakeModelGeometry(root: THREE.Object3D): THREE.BufferGeometry | null {
  root.updateMatrixWorld(true);
  const parts: THREE.BufferGeometry[] = [];
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    let geo = mesh.geometry.clone();
    if (geo.index) geo = geo.toNonIndexed();
    geo.applyMatrix4(mesh.matrixWorld);
    for (const name of ["uv1", "uv2", "tangent", "color"]) {
      if (geo.getAttribute(name)) geo.deleteAttribute(name);
    }
    const pos = geo.getAttribute("position");
    if (!pos || !pos.count) {
      geo.dispose();
      return;
    }
    if (!geo.getAttribute("normal")) geo.computeVertexNormals();
    if (!geo.getAttribute("uv")) {
      geo.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(pos.count * 2), 2));
    }
    parts.push(geo);
  });
  if (!parts.length) return null;
  const merged = mergeGeometries(parts, false);
  for (const part of parts) part.dispose();
  return merged;
}

/** Load, normalize and cache one selected model geometry. */
export async function loadPropModelGeometry(
  key: string,
  loader: Pick<GLTFLoader, "loadAsync"> = new GLTFLoader(),
): Promise<THREE.BufferGeometry | null> {
  const spec = PROP_MODEL_SPECS[key];
  if (!spec) return null;
  try {
    const gltf = await loader.loadAsync(PROP_MODEL_BASE_URL + spec.file);
    const geo = bakeModelGeometry(gltf.scene);
    if (!geo) return null;
    geo.scale(spec.scale, spec.scale, spec.scale);
    if (spec.rotateY) geo.rotateY(spec.rotateY);
    geo.computeBoundingBox();
    const bb = geo.boundingBox;
    if (bb) {
      const cx = (bb.min.x + bb.max.x) / 2;
      const cz = (bb.min.z + bb.max.z) / 2;
      geo.translate(-cx, -bb.min.y, -cz);
    }
    geo.computeBoundingBox();
    geo.computeBoundingSphere();
    return geo;
  } catch (err) {
    console.warn(`prop model ${key} failed; using procedural geometry:`, err);
    return null;
  }
}
