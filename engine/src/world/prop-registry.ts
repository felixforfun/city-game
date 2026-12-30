/** Procedural prop registry, materials and deterministic variant selection
 * for ER-002..ER-025. PropsLayer orchestrates instancing and GLB fallback. */

import * as THREE from "three";

import { fnv1a32 } from "../core/helpers";
import {
  buildBenchGeometry,
  buildFountainGeometry,
  buildLampGeometry,
  buildTreeGeometry,
  buildUmbrellaGeometry,
  buildWallGeometry,
} from "./prop-builders-legacy";
import {
  buildBeerTableSetGeometry,
  buildBollardGeometry,
  buildCafeCanopyStallGeometry,
  buildCafeChairGeometry,
  buildCafeTableGeometry,
  buildDirectoryPylonGeometry,
  buildDisplayRackGeometry,
  buildPlanterGeometry,
  buildSandwichBoardGeometry,
  buildTrafficSignGeometry,
  buildUmbrellaVariant,
  buildWasteBasketGeometry,
  UMBRELLA_VARIANTS,
} from "./street-prop-geometry";
import {
  buildAwningGeometry,
  buildFlowerBoxGeometry,
  buildHangingBasketGeometry,
  buildLampVariantGeometry,
  buildManholeGeometry,
  buildMenuCaseGeometry,
  buildStormDrainGeometry,
  buildTerraceBarrierGeometry,
  buildTreePitGeometry,
  buildWallLanternGeometry,
} from "./street-detail-geometry";

export const RENDERED_PROP_TYPES = Object.freeze([
  "tree", "lamp_street", "bench", "wall", "fountain", "cafe_umbrella",
  "cafe_table", "cafe_chair", "planter", "sandwich_board", "display_rack",
  "waste_basket", "bollard", "vending_machine", "post_box", "bicycle_parking",
  "bicycle", "beer_table_set", "cafe_canopy_stall", "traffic_sign",
  "directory_pylon", "wall_lantern", "terrace_barrier", "tree_grate",
  "tree_pit", "hanging_basket", "awning", "flower_box", "menu_case",
  "manhole_cover", "storm_drain", "advertising_column", "bar_stool",
  "newsstand_kiosk",
] as const);

export const RENDERED_PROP_SET = new Set<string>(RENDERED_PROP_TYPES);

type Part = { geo: THREE.BufferGeometry; color: number };

function box(w: number, h: number, d: number, y: number, color: number): Part {
  return { geo: new THREE.BoxGeometry(w, h, d).translate(0, y, 0), color };
}

function colored(parts: Part[]): THREE.BufferGeometry {
  // Local fallback builders avoid importing BufferGeometryUtils twice.
  const geos = parts.map((part) => {
    const g = part.geo;
    const c = new THREE.Color(part.color);
    const count = g.getAttribute("position").count;
    const arr = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      arr[i * 3] = c.r;
      arr[i * 3 + 1] = c.g;
      arr[i * 3 + 2] = c.b;
    }
    g.setAttribute("color", new THREE.BufferAttribute(arr, 3));
    return g;
  });
  // Keep dependency local; one merged mesh per fallback is not required for
  // tests and avoids growing this module's imports.
  const total = geos.reduce((n, g) => n + g.getAttribute("position").count, 0);
  const pos = new Float32Array(total * 3);
  const norm = new Float32Array(total * 3);
  const col = new Float32Array(total * 3);
  let off = 0;
  for (const g of geos) {
    const p = g.getAttribute("position");
    const n = g.getAttribute("normal");
    const c = g.getAttribute("color");
    pos.set(p.array as Float32Array, off * 3);
    norm.set(n.array as Float32Array, off * 3);
    col.set(c.array as Float32Array, off * 3);
    off += p.count;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  out.setAttribute("normal", new THREE.BufferAttribute(norm, 3));
  out.setAttribute("color", new THREE.BufferAttribute(col, 3));
  return out;
}

/** Fallback geometry when a selected GLB is missing or fails to load. */
export const PROCEDURAL: Record<string, (variant: number) => THREE.BufferGeometry> = {
  tree: () => buildTreeGeometry(),
  lamp_street: (v) => (v % 2 === 0 ? buildLampGeometry() : buildLampVariantGeometry(v)),
  bench: () => buildBenchGeometry(),
  wall: () => buildWallGeometry(),
  fountain: () => buildFountainGeometry(),
  cafe_umbrella: (v) => buildUmbrellaVariant(v),
  cafe_table: (v) => buildCafeTableGeometry(v),
  cafe_chair: (v) => buildCafeChairGeometry(v),
  planter: (v) => buildPlanterGeometry(v % 5, Math.floor(v / 5)),
  sandwich_board: () => buildSandwichBoardGeometry(),
  display_rack: (v) => buildDisplayRackGeometry(v),
  waste_basket: (v) => buildWasteBasketGeometry(v),
  bollard: (v) => buildBollardGeometry(v),
  vending_machine: () => colored([
    box(0.9, 0.28, 0.8, 1.58, 0x6b2f2c),
    box(0.9, 1.28, 0.8, 0.64, 0x53383a),
    { geo: new THREE.PlaneGeometry(0.64, 0.95).translate(0, 1.02, 0.405), color: 0xd9d3c3 },
  ]),
  post_box: () => colored([
    box(0.55, 1.25, 0.45, 0.625, 0xd7a514),
    box(0.6, 0.08, 0.5, 1.28, 0x8d6c10),
    box(0.4, 0.06, 0.03, 1.02, 0x3a3428),
  ]),
  bicycle_parking: () => colored([
    box(1.3, 0.08, 0.08, 0.04, 0x5b6165),
    box(0.07, 0.82, 0.07, 0.45, 0x4c5256),
    box(0.07, 0.82, 0.07, 0.45, 0x4c5256),
  ].map((p, i) => i === 0
    ? { geo: new THREE.BoxGeometry(1.3, 0.08, 0.08).translate(0, 0.04, -0.32), color: p.color }
    : i === 1
      ? { geo: new THREE.BoxGeometry(0.07, 0.82, 0.07).translate(-0.5, 0.45, -0.32), color: p.color }
      : { geo: new THREE.BoxGeometry(0.07, 0.82, 0.07).translate(0.5, 0.45, -0.32), color: p.color })),
  bicycle: () => colored([
    { geo: new THREE.TorusGeometry(0.32, 0.035, 6, 12).rotateY(Math.PI / 2).translate(0, 0.34, -0.52), color: 0x2e3134 },
    { geo: new THREE.TorusGeometry(0.32, 0.035, 6, 12).rotateY(Math.PI / 2).translate(0, 0.34, 0.52), color: 0x2e3134 },
    box(0.04, 0.04, 0.95, 0.55, 0x3f5d78),
    box(0.04, 0.6, 0.04, 0.82, 0x3f5d78),
    box(0.45, 0.04, 0.04, 0.38, 0x222426),
  ]),
  beer_table_set: () => buildBeerTableSetGeometry(),
  cafe_canopy_stall: () => buildCafeCanopyStallGeometry(),
  traffic_sign: (v) => buildTrafficSignGeometry(v),
  directory_pylon: (v) => buildDirectoryPylonGeometry(3 + (v % 3)),
  wall_lantern: () => buildWallLanternGeometry(),
  terrace_barrier: (v) => buildTerraceBarrierGeometry(v),
  tree_grate: (v) => buildTreePitGeometry(v),
  tree_pit: (v) => buildTreePitGeometry(v),
  hanging_basket: () => buildHangingBasketGeometry(),
  awning: (v) => buildAwningGeometry(1, v),
  flower_box: (v) => buildFlowerBoxGeometry(1, v),
  menu_case: () => buildMenuCaseGeometry(),
  manhole_cover: (v) => buildManholeGeometry(v),
  storm_drain: () => buildStormDrainGeometry(),
  advertising_column: () => colored([
    { geo: new THREE.CylinderGeometry(0.72, 0.72, 3.1, 12).translate(0, 1.75, 0), color: 0x31533f },
    { geo: new THREE.CylinderGeometry(0.82, 0.82, 0.18, 12).translate(0, 3.4, 0), color: 0x2a2d30 },
    { geo: new THREE.CylinderGeometry(0.85, 0.85, 0.3, 12).translate(0, 0.15, 0), color: 0x55585b },
  ]),
  bar_stool: () => colored([
    { geo: new THREE.CylinderGeometry(0.18, 0.18, 0.07, 10).translate(0, 0.78, 0), color: 0x7b5a3a },
    { geo: new THREE.CylinderGeometry(0.03, 0.04, 0.74, 8).translate(0, 0.37, 0), color: 0x3d4145 },
    { geo: new THREE.CylinderGeometry(0.2, 0.22, 0.05, 10).translate(0, 0.025, 0), color: 0x3d4145 },
  ]),
  newsstand_kiosk: () => colored([
    box(1.8, 2.3, 1.9, 1.15, 0x40503f),
    box(2.1, 0.18, 2.2, 2.4, 0x2e3a2f),
    box(1.5, 0.7, 0.06, 1.75, 0xd9d0bb),
    box(1.4, 0.9, 0.05, 1.1, 0x2b2d2f),
  ]),
};

export const VARIANT_COUNTS: Record<string, number> = {
  cafe_umbrella: UMBRELLA_VARIANTS,
  bollard: 5,
  planter: 35,
  display_rack: 3,
  terrace_barrier: 3,
  tree_grate: 3,
  tree_pit: 3,
  traffic_sign: 5,
  lamp_street: 2,
  awning: 4,
  manhole_cover: 3,
  flower_box: 5,
  directory_pylon: 3,
};

/** Explicit row variant if supplied, otherwise deterministic per type/row.
 * Legacy rows without variants keep lamp_street=0 and open umbrellas. */
export function variantFor(type: string, row: number[]): number {
  const explicit = row[5];
  const count = VARIANT_COUNTS[type];
  if (typeof explicit === "number" && Number.isFinite(explicit)) {
    const n = Math.round(explicit);
    if (count) return ((n % count) + count) % count;
    if (type === "planter") return Math.abs(n);
    return n;
  }
  if (!count) return 0;
  if (type === "lamp_street") return 0;
  const hash = fnv1a32(`${type}|${row[0] ?? 0}|${row[2] ?? 0}`);
  if (type === "cafe_umbrella") return hash % 4;
  return hash % count;
}

const ROUGHNESS: Record<string, number> = {
  tree: 0.9,
  lamp_street: 0.6,
  bench: 0.85,
  wall: 0.92,
  fountain: 0.75,
  cafe_umbrella: 0.8,
};

export function materialFor(type: string, hasColors: boolean): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: ROUGHNESS[type] ?? 0.85,
    metalness: type in ROUGHNESS ? 0 : 0.02,
    vertexColors: hasColors,
  });
}

export function buildPropGeometries(): Record<string, THREE.BufferGeometry> {
  const out: Record<string, THREE.BufferGeometry> = {};
  for (const [type, builder] of Object.entries(PROCEDURAL)) {
    out[type] = builder(0);
  }
  out.cafe_umbrella = buildUmbrellaGeometry();
  return out;
}

/** Named canvas texture for a sandwich board label (null without DOM). */
export function sandwichBoardTexture(label: string): THREE.CanvasTexture | null {
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 256;
  const g = canvas.getContext("2d");
  if (!g) return null;
  g.fillStyle = "#2a2b2e";
  g.fillRect(0, 0, 256, 256);
  g.strokeStyle = "#8a7254";
  g.lineWidth = 10;
  g.strokeRect(8, 8, 240, 240);
  g.fillStyle = "#ede6d4";
  g.textAlign = "center";
  g.font = "700 30px Georgia, serif";
  const text = label.slice(0, 40);
  const words = text.split(/\s+/);
  let line = "";
  let y = 86;
  for (const word of words) {
    const test = line ? `${line} ${word}` : word;
    if (g.measureText(test).width > 210 && line) {
      g.fillText(line, 128, y);
      line = word;
      y += 38;
    } else {
      line = test;
    }
  }
  if (line) g.fillText(line, 128, y);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
