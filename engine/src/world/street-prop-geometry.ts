/** Procedural streetscape geometries for ER-002..ER-025. All builders are
 * deterministic and return concrete geometry; GLB models replace them when
 * the selected asset loads successfully (see prop-model-catalog.ts). */

import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

import { colorGeometry } from "./prop-builders-legacy";

export const UMBRELLA_COLOURS = [0xe6ddc8, 0x2f5a45, 0x6e2a35, 0xcdb68f];
export const UMBRELLA_VARIANTS = UMBRELLA_COLOURS.length * 2;
export const BOLLARD_VARIANTS = 5;
export const PLANTER_VARIANTS = 5;
export const DISPLAY_RACK_VARIANTS = 3;
export const TERRACE_BARRIER_VARIANTS = 3;
export const TREE_PIT_VARIANTS = 3;
export const TRAFFIC_SIGN_VARIANTS = 5;
export const LAMP_VARIANTS = 2;
export const TRAFFIC_SIGN_KINDS = [
  "pedestrian_zone", "no_entry", "parking", "arrow", "speed",
] as const;
export const PLANTER_KINDS = [
  "trough", "tree_box", "tub", "box", "potted",
] as const;
export const DISPLAY_RACK_KINDS = ["rail", "spinner", "bucket"] as const;
export const TERRACE_BARRIER_KINDS = ["wood", "trough", "glass"] as const;
export const TREE_PIT_KINDS = ["square", "round", "guard"] as const;

export const WALL_LANTERN_MOUNT_Y = 3.1;
export const WALL_LANTERN_OUTWARD = 0.55;
export const AWNING_HEIGHT = 2.9;
export const AWNING_PROJECTION = 1.1;
export const AWNING_PALETTE = [
  { name: "burgundy", base: 0x6e2833, stripe: 0x6e2833 },
  { name: "cream", base: 0xe3d7bc, stripe: 0xe3d7bc },
  { name: "striped_red", base: 0x9a2f32, stripe: 0xeee5d2 },
  { name: "striped_green", base: 0x2f5a45, stripe: 0xe8e0cc },
] as const;
export const FLOWER_COLOURS = [0xc23b4a, 0xe0a23c, 0xd96a8a, 0xf0e6d0, 0x8b5fb0];
export const MENU_CASE_WIDTH = 0.5;
export const MENU_CASE_HEIGHT = 0.8;
export const MENU_CASE_MOUNT_Y = 1.55;

type Part = { geo: THREE.BufferGeometry; color: number };

function merge(parts: Part[]): THREE.BufferGeometry {
  const geos = parts.map((p) => colorGeometry(p.geo, p.color));
  return mergeGeometries(geos)!;
}

function box(w: number, h: number, d: number, x: number, y: number, z: number, color: number): Part {
  return { geo: new THREE.BoxGeometry(w, h, d).translate(x, y, z), color };
}

function cyl(rt: number, rb: number, h: number, seg: number, x: number, y: number, z: number, color: number): Part {
  return { geo: new THREE.CylinderGeometry(rt, rb, h, seg).translate(x, y, z), color };
}

export function buildUmbrellaVariant(variant = 0): THREE.BufferGeometry {
  const v = ((Math.trunc(variant) % UMBRELLA_VARIANTS) + UMBRELLA_VARIANTS) % UMBRELLA_VARIANTS;
  const color = UMBRELLA_COLOURS[v % UMBRELLA_COLOURS.length]!;
  const closed = v >= UMBRELLA_COLOURS.length;
  const base = cyl(0.32, 0.36, 0.12, 10, 0, 0.06, 0, 0x4b4a47);
  const pole = cyl(0.035, 0.045, 2.35, 8, 0, 1.175, 0, 0x7a6952);
  if (closed) {
    // folded canopy: narrow bound cone with hanging folds
    const folds: Part[] = [base, pole];
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const fold = new THREE.ConeGeometry(0.09, 1.15, 5)
        .translate(0.13 * Math.cos(a), 1.82, 0.13 * Math.sin(a));
      folds.push({ geo: fold, color });
    }
    folds.push(cyl(0.045, 0.07, 0.08, 6, 0, 2.32, 0, 0x8a6a45));
    return merge(folds);
  }
  const canopy = new THREE.ConeGeometry(1.55, 0.55, 8, 1, true).translate(0, 2.35, 0);
  const cap = new THREE.SphereGeometry(0.07, 6, 4).translate(0, 2.66, 0);
  return merge([
    base, pole, { geo: canopy, color }, { geo: cap, color: 0x8a6a45 },
  ]);
}

export function buildWasteBasketGeometry(variant = 0): THREE.BufferGeometry {
  const body = variant % 2 === 0 ? 0x3d4a45 : 0x5a5d61;
  return merge([
    cyl(0.26, 0.22, 0.86, 12, 0, 0.45, 0, body),
    cyl(0.28, 0.28, 0.06, 12, 0, 0.9, 0, 0x2c3133),
    cyl(0.05, 0.05, 0.06, 6, 0, 0.03, 0, 0x303436),
  ]);
}

export function buildBollardGeometry(variant = 0): THREE.BufferGeometry {
  const v = ((Math.trunc(variant) % BOLLARD_VARIANTS) + BOLLARD_VARIANTS) % BOLLARD_VARIANTS;
  const parts: Part[] = [];
  if (v === 1) {
    parts.push(box(0.26, 0.85, 0.26, 0, 0.425, 0, 0x9a958b));
    parts.push(box(0.32, 0.1, 0.32, 0, 0.9, 0, 0x858077));
  } else if (v === 2) {
    parts.push(cyl(0.11, 0.13, 0.95, 10, 0, 0.475, 0, 0x6b5135));
    parts.push(cyl(0.135, 0.135, 0.08, 10, 0, 0.97, 0, 0x4b3928));
  } else if (v === 3) {
    // red/white striped German bollard (procedural per owner note)
    for (let i = 0; i < 5; i++) {
      const c = i % 2 === 0 ? 0xc9312e : 0xf2efe8;
      parts.push(cyl(0.075, 0.08, 0.19, 10, 0, 0.095 + i * 0.19, 0, c));
    }
    parts.push(cyl(0.1, 0.1, 0.06, 10, 0, 0.03, 0, 0x3a3d40));
  } else if (v === 4) {
    parts.push(cyl(0.18, 0.2, 0.7, 10, 0, 0.35, 0, 0x4a4d50));
    parts.push(cyl(0.24, 0.2, 0.12, 10, 0, 0.74, 0, 0x3b3e41));
  } else {
    parts.push(cyl(0.075, 0.1, 0.95, 10, 0, 0.475, 0, 0x2e3235));
    parts.push({
      geo: new THREE.SphereGeometry(0.105, 8, 6).translate(0, 0.98, 0),
      color: 0x3a3f42,
    });
  }
  return merge(parts);
}

export function buildCafeTableGeometry(variant = 0): THREE.BufferGeometry {
  const parts: Part[] = [];
  if (variant % 2 === 0) {
    parts.push(cyl(0.34, 0.34, 0.04, 16, 0, 0.74, 0, 0xd8d1c2));
    parts.push(cyl(0.035, 0.045, 0.7, 8, 0, 0.37, 0, 0x3a3b3d));
    parts.push(cyl(0.24, 0.26, 0.04, 12, 0, 0.02, 0, 0x343638));
  } else {
    parts.push(box(0.68, 0.045, 0.68, 0, 0.74, 0, 0xc9b89c));
    for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
      parts.push(box(0.045, 0.7, 0.045, sx * 0.28, 0.37, sz * 0.28, 0x5a4b39));
    }
  }
  return merge(parts);
}

export function buildCafeChairGeometry(variant = 0): THREE.BufferGeometry {
  const wood = variant % 2 === 0 ? 0x7b5a3a : 0xc9b190;
  const parts: Part[] = [
    box(0.42, 0.04, 0.42, 0, 0.45, 0, wood),
    box(0.42, 0.35, 0.04, 0, 0.68, -0.19, wood),
  ];
  for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
    parts.push(box(0.035, 0.45, 0.035, sx * 0.18, 0.225, sz * 0.18, 0x3d352c));
  }
  return merge(parts);
}

export function buildPlanterGeometry(variant = 0, seed = 0): THREE.BufferGeometry {
  const v = ((Math.trunc(variant) % PLANTER_VARIANTS) + PLANTER_VARIANTS) % PLANTER_VARIANTS;
  const parts: Part[] = [];
  if (v === 1) {
    parts.push(box(0.8, 0.65, 0.8, 0, 0.325, 0, 0xb8b1a4));
    parts.push(box(0.86, 0.12, 0.86, 0, 0.68, 0, 0x9d968a));
    parts.push(cyl(0.055, 0.07, 1.35, 6, 0, 1.35, 0, 0x5a4130));
    parts.push({
      geo: new THREE.SphereGeometry(0.43, 8, 6).translate(0, 2.05, 0),
      color: 0x355f33,
    });
  } else if (v === 2) {
    parts.push(cyl(0.5, 0.42, 0.62, 16, 0, 0.31, 0, 0xa7a197));
    parts.push(cyl(0.45, 0.45, 0.06, 16, 0, 0.62, 0, 0x51483b));
    parts.push(cyl(0.06, 0.075, 1.65, 6, 0, 1.4, 0, 0x5a4130));
    parts.push({ geo: new THREE.SphereGeometry(0.46, 8, 6).translate(0, 2.3, 0), color: 0x3d6b37 });
  } else if (v === 3) {
    parts.push(box(0.91, 0.38, 0.41, 0, 0.19, 0, 0x8d7a5d));
    parts.push(box(0.83, 0.05, 0.33, 0, 0.4, 0, 0x3c3124));
    parts.push(box(0.78, 0.2, 0.28, 0, 0.51, 0, 0x3f6b39));
  } else if (v === 4) {
    parts.push(cyl(0.16, 0.12, 0.26, 12, 0, 0.13, 0, 0xb06a4d));
    parts.push({ geo: new THREE.SphereGeometry(0.26, 8, 6).translate(0, 0.46, 0), color: 0x3f6b39 });
  } else {
    parts.push(box(1.2, 0.4, 0.45, 0, 0.2, 0, 0x7d6a4f));
    parts.push(box(1.1, 0.05, 0.35, 0, 0.42, 0, 0x3c3124));
    parts.push(box(1.05, 0.18, 0.3, 0, 0.52, 0, 0x3f6b39));
  }
  const bloom = FLOWER_COLOURS[Math.abs(seed + variant) % FLOWER_COLOURS.length]!;
  const n = v === 1 || v === 2 ? 5 : 4;
  for (let i = 0; i < n; i++) {
    const x = (i - (n - 1) / 2) * (v === 2 ? 0.14 : 0.18);
    const y = v === 1 ? 2.36 : v === 2 ? 2.42 : 0.62;
    parts.push({
      geo: new THREE.SphereGeometry(0.065, 5, 4).translate(x, y, 0), color: bloom,
    });
  }
  return merge(parts);
}

export function buildSandwichBoardGeometry(): THREE.BufferGeometry {
  const parts: Part[] = [];
  for (const sign of [-1, 1]) {
    const board = new THREE.BoxGeometry(0.55, 0.9, 0.04);
    board.rotateX(sign * 0.2);
    board.translate(0, 0.48, sign * 0.12);
    parts.push({ geo: board, color: 0x3b3630 });
    const panel = new THREE.BoxGeometry(0.46, 0.7, 0.01);
    panel.rotateX(sign * 0.2);
    panel.translate(0, 0.5, sign * 0.145);
    parts.push({ geo: panel, color: 0x2a2b2e });
  }
  parts.push(box(0.58, 0.04, 0.04, 0, 0.94, 0, 0x6b5638));
  return merge(parts);
}

export function buildDisplayRackGeometry(variant = 0): THREE.BufferGeometry {
  const v = ((Math.trunc(variant) % DISPLAY_RACK_VARIANTS) + DISPLAY_RACK_VARIANTS) % DISPLAY_RACK_VARIANTS;
  const parts: Part[] = [];
  if (v === 0) {
    parts.push(cyl(0.025, 0.025, 1.55, 8, 0, 0.84, 0, 0x8b8e91));
    parts.push(box(1.15, 0.04, 0.04, 0, 1.6, 0, 0x8b8e91));
    parts.push(box(1.15, 0.04, 0.4, 0, 0.05, 0, 0x4c4f52));
    for (let i = 0; i < 6; i++) {
      const c = [0x8c3a44, 0x3f5d78, 0xd2c7a8, 0x4b6b4e, 0x7a5a86, 0x9a7143][i]!;
      parts.push(box(0.14, 0.72, 0.3, -0.42 + i * 0.17, 1.05, 0, c));
    }
  } else if (v === 1) {
    parts.push(cyl(0.035, 0.05, 1.9, 8, 0, 0.95, 0, 0x53575b));
    for (let tier = 0; tier < 4; tier++) {
      const r = 0.22 + tier * 0.015;
      parts.push(cyl(r, r, 0.04, 12, 0, 0.45 + tier * 0.34, 0, 0x4a4e52));
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        parts.push(box(0.16, 0.24, 0.05,
          Math.cos(a) * (r + 0.02), 0.62 + tier * 0.34, Math.sin(a) * (r + 0.02),
          [0xd9b34a, 0x4f7fa6, 0xc65a56][i % 3]!));
      }
    }
  } else {
    parts.push(cyl(0.32, 0.3, 0.12, 12, 0, 0.06, 0, 0x6b5638));
    parts.push(cyl(0.03, 0.03, 0.7, 8, 0, 0.4, 0, 0x74604a));
    parts.push(box(0.56, 0.04, 0.36, 0, 0.72, 0, 0x8a7254));
    for (let i = 0; i < 4; i++) {
      const c = [0x4f7f9b, 0xc45a49, 0xd7b654, 0x5c7c52][i]!;
      parts.push(cyl(0.15, 0.12, 0.22, 10, -0.21 + i * 0.14, 0.86, 0, c));
    }
  }
  return merge(parts);
}

export function buildBeerTableSetGeometry(): THREE.BufferGeometry {
  const wood = 0x8b6b45;
  const dark = 0x6a5034;
  const parts: Part[] = [
    box(2.2, 0.08, 0.6, 0, 0.76, 0, wood),
    box(2.15, 0.04, 0.54, 0, 0.56, 0, dark),
    box(2.2, 0.07, 0.28, 0, 0.47, 0.68, wood),
    box(2.2, 0.07, 0.28, 0, 0.47, -0.68, wood),
  ];
  for (const x of [-0.85, 0, 0.85]) {
    parts.push(box(0.08, 0.72, 0.08, x, 0.36, 0, dark));
    parts.push(box(0.08, 0.43, 0.3, x, 0.215, 0.68, dark));
    parts.push(box(0.08, 0.43, 0.3, x, 0.215, -0.68, dark));
  }
  return merge(parts);
}

export function buildCafeCanopyStallGeometry(): THREE.BufferGeometry {
  const wood = 0x7f5d3d;
  const parts: Part[] = [
    box(3.0, 0.08, 0.65, 0, 1.05, 0.85, wood),
    box(3.0, 0.9, 0.06, 0, 0.6, 1.15, 0x6c4d32),
    box(1.05, 0.06, 0.55, 0, 1.55, 0.85, 0xd9d0bb),
  ];
  for (const x of [-1.35, 1.35]) {
    for (const z of [-0.8, 0.85]) {
      parts.push(box(0.1, 2.25, 0.1, x, 1.125, z, wood));
    }
  }
  // striped pitched fabric roof
  for (let i = 0; i < 8; i++) {
    const c = i % 2 === 0 ? 0x9a2f32 : 0xeee5d2;
    const strip = box(0.42, 0.05, 2.35, -1.47 + i * 0.42, 2.42, 0.15, c);
    const roof = strip.geo;
    roof.rotateX(0.12);
    parts.push({ geo: roof, color: c });
  }
  // Bar stools are emitted as separate `bar_stool` rows by the pipeline.
  return merge(parts);
}

export function buildTrafficSignGeometry(variant = 0): THREE.BufferGeometry {
  const v = ((Math.trunc(variant) % TRAFFIC_SIGN_VARIANTS) + TRAFFIC_SIGN_VARIANTS) % TRAFFIC_SIGN_VARIANTS;
  const parts: Part[] = [
    cyl(0.035, 0.04, 2.45, 8, 0, 1.225, 0, 0x8d9195),
    cyl(0.18, 0.2, 0.05, 10, 0, 0.025, 0, 0x55585b),
  ];
  if (v === 0) {
    // pedestrian zone: blue square plate with white walking figure blocks
    parts.push(box(0.5, 0.5, 0.03, 0, 2.25, 0.02, 0x2d5f9e));
    parts.push(box(0.09, 0.25, 0.02, 0, 2.25, 0.045, 0xf1f1ec));
    parts.push(box(0.06, 0.13, 0.02, 0.06, 2.1, 0.045, 0xf1f1ec));
  } else if (v === 1) {
    // no entry: red disc with white bar
    const disc = new THREE.CylinderGeometry(0.3, 0.3, 0.03, 16).rotateX(Math.PI / 2).translate(0, 2.25, 0.02);
    parts.push({ geo: disc, color: 0xbb2f2b });
    parts.push(box(0.38, 0.1, 0.02, 0, 2.25, 0.048, 0xf4f1ea));
  } else if (v === 2) {
    // parking: blue plate with white P block
    parts.push(box(0.46, 0.46, 0.03, 0, 2.25, 0.02, 0x2d5f9e));
    parts.push(box(0.1, 0.28, 0.02, -0.02, 2.25, 0.045, 0xf1f1ec));
    parts.push(box(0.2, 0.09, 0.02, 0.04, 2.32, 0.045, 0xf1f1ec));
  } else if (v === 3) {
    // arrow plate
    parts.push(box(0.5, 0.24, 0.03, 0, 2.25, 0.02, 0x2d5f9e));
    parts.push(box(0.34, 0.07, 0.02, -0.02, 2.25, 0.045, 0xf1f1ec));
    const tip = new THREE.ConeGeometry(0.13, 0.22, 3).rotateZ(-Math.PI / 2).translate(0.22, 2.25, 0.045);
    parts.push({ geo: tip, color: 0xf1f1ec });
  } else {
    // speed limit: white disc red rim with dark centre
    const rim = new THREE.CylinderGeometry(0.3, 0.3, 0.03, 16).rotateX(Math.PI / 2).translate(0, 2.25, 0.02);
    parts.push({ geo: rim, color: 0xbb2f2b });
    const inner = new THREE.CylinderGeometry(0.23, 0.23, 0.035, 16).rotateX(Math.PI / 2).translate(0, 2.25, 0.025);
    parts.push({ geo: inner, color: 0xf4f1ea });
    parts.push(box(0.06, 0.18, 0.03, -0.07, 2.25, 0.045, 0x2a2c2f));
    parts.push(box(0.18, 0.06, 0.03, 0.02, 2.3, 0.045, 0x2a2c2f));
  }
  return merge(parts);
}

export function buildDirectoryPylonGeometry(panels = 4): THREE.BufferGeometry {
  const n = Math.max(3, Math.min(5, Math.trunc(panels)));
  const parts: Part[] = [
    box(0.42, 2.6, 0.22, 0, 1.3, 0, 0x3d4145),
    box(0.9, 0.08, 0.5, 0, 0.04, 0, 0x55585b),
  ];
  const colours = [0x8c3a44, 0x3f6b8a, 0x3f7a4e, 0xc08a32, 0x6b4d86];
  for (let i = 0; i < n; i++) {
    const y = 0.7 + i * ((2.25 - 0.7) / Math.max(1, n - 1));
    parts.push(box(0.72, 0.34, 0.06, 0, y, 0.14, colours[i % colours.length]!));
    parts.push(box(0.22, 0.05, 0.02, 0.18, y, 0.175, 0xf1efe8));
  }
  return merge(parts);
}
