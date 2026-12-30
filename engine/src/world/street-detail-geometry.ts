/** Facade-mounted and ground-detail streetscape geometries (ER-005, ER-011,
 * ER-021, ER-024, ER-025). Extends street-prop-geometry.ts. */

import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

import { colorGeometry } from "./prop-builders-legacy";
import {
  AWNING_HEIGHT,
  AWNING_PALETTE,
  AWNING_PROJECTION,
  FLOWER_COLOURS,
  LAMP_VARIANTS,
  MENU_CASE_HEIGHT,
  MENU_CASE_MOUNT_Y,
  MENU_CASE_WIDTH,
  TERRACE_BARRIER_VARIANTS,
  TREE_PIT_VARIANTS,
  WALL_LANTERN_MOUNT_Y,
  WALL_LANTERN_OUTWARD,
} from "./street-prop-geometry";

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

export function buildWallLanternGeometry(): THREE.BufferGeometry {
  const iron = 0x24272a;
  const parts: Part[] = [
    box(0.12, 0.2, 0.06, 0, WALL_LANTERN_MOUNT_Y, 0.03, iron),
    box(0.045, 0.045, WALL_LANTERN_OUTWARD, 0, WALL_LANTERN_MOUNT_Y + 0.18, WALL_LANTERN_OUTWARD / 2, iron),
    box(0.035, 0.035, 0.36, 0, WALL_LANTERN_MOUNT_Y - 0.16, WALL_LANTERN_OUTWARD * 0.72, iron),
    box(0.2, 0.05, 0.2, 0, WALL_LANTERN_MOUNT_Y - 0.2, WALL_LANTERN_OUTWARD, iron),
    box(0.17, 0.26, 0.17, 0, WALL_LANTERN_MOUNT_Y - 0.36, WALL_LANTERN_OUTWARD, 0xf1d489),
    box(0.21, 0.05, 0.21, 0, WALL_LANTERN_MOUNT_Y - 0.5, WALL_LANTERN_OUTWARD, iron),
  ];
  return merge(parts);
}

export function buildTerraceBarrierGeometry(variant = 0): THREE.BufferGeometry {
  const v = ((Math.trunc(variant) % TERRACE_BARRIER_VARIANTS) + TERRACE_BARRIER_VARIANTS) % TERRACE_BARRIER_VARIANTS;
  const parts: Part[] = [];
  if (v === 0) {
    for (const x of [-0.58, 0.58]) parts.push(box(0.06, 0.95, 0.06, x, 0.475, 0, 0x5b4a36));
    for (let i = 0; i < 7; i++) {
      parts.push(box(1.18, 0.09, 0.03, 0, 0.3 + i * 0.1, 0, 0x8a7254));
    }
  } else if (v === 1) {
    parts.push(box(1.2, 0.42, 0.4, 0, 0.21, 0, 0x7d6a4f));
    parts.push(box(1.1, 0.12, 0.3, 0, 0.48, 0, 0x3f6b39));
    for (let i = 0; i < 4; i++) {
      parts.push({
        geo: new THREE.SphereGeometry(0.07, 5, 4).translate(-0.42 + i * 0.28, 0.56, 0),
        color: FLOWER_COLOURS[i % FLOWER_COLOURS.length] ?? 0,
      });
    }
  } else {
    for (const x of [-0.58, 0.58]) parts.push(box(0.06, 0.95, 0.06, x, 0.475, 0, 0x34383c));
    parts.push(box(1.12, 0.78, 0.025, 0, 0.52, 0, 0x9fc3c4));
    parts.push(box(1.13, 0.05, 0.04, 0, 0.93, 0, 0x34383c));
  }
  return merge(parts);
}

export function buildTreePitGeometry(variant = 0): THREE.BufferGeometry {
  const v = ((Math.trunc(variant) % TREE_PIT_VARIANTS) + TREE_PIT_VARIANTS) % TREE_PIT_VARIANTS;
  const parts: Part[] = [];
  if (v === 1) {
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
      const cur = new THREE.TorusGeometry(0.62, 0.055, 6, 12, Math.PI / 2 - 0.15)
        .rotateX(Math.PI / 2).rotateY(a + Math.PI / 4).translate(0, 0.035, 0);
      parts.push({ geo: cur, color: 0x4a4d50 });
    }
  } else {
    // square metal grate frame / stone ring around trunk
    const s = 1.2;
    const t = 0.12;
    parts.push(box(s, 0.06, t, 0, 0.03, -s / 2 + t / 2, 0x4a4d50));
    parts.push(box(s, 0.06, t, 0, 0.03, s / 2 - t / 2, 0x4a4d50));
    parts.push(box(t, 0.06, s - 2 * t, -s / 2 + t / 2, 0.03, 0, 0x4a4d50));
    parts.push(box(t, 0.06, s - 2 * t, s / 2 - t / 2, 0.03, 0, 0x4a4d50));
    for (let i = -1; i <= 1; i++) {
      parts.push(box(s - 2 * t, 0.035, 0.025, 0, 0.03, i * 0.28, 0x33373a));
      parts.push(box(0.025, 0.035, s - 2 * t, i * 0.28, 0.03, 0, 0x33373a));
    }
    if (v === 2) {
      for (const [x, z] of [[-0.58, -0.58], [0.58, -0.58], [0.58, 0.58], [-0.58, 0.58]] as const) {
        parts.push(cyl(0.035, 0.04, 0.8, 6, x, 0.4, z, 0x3d4043));
      }
    }
  }
  return merge(parts);
}

export function buildMenuCaseGeometry(): THREE.BufferGeometry {
  const w = MENU_CASE_WIDTH;
  const h = MENU_CASE_HEIGHT;
  // Centre the glass frame at the required 1.4-1.7 m mounting band.
  const y = MENU_CASE_MOUNT_Y;
  const parts: Part[] = [
    box(w, h, 0.06, 0, y, 0.05, 0x3d3328),
    box(w - 0.08, h - 0.08, 0.02, 0, y, 0.085, 0xe9dfc8),
    box(w - 0.14, h - 0.16, 0.01, 0, y, 0.098, 0x6b5a43),
  ];
  return merge(parts);
}

export function buildAwningGeometry(width = 3.2, variant = 0): THREE.BufferGeometry {
  const v = ((Math.trunc(variant) % AWNING_PALETTE.length) + AWNING_PALETTE.length) % AWNING_PALETTE.length;
  const pal = AWNING_PALETTE[v]!;
  const parts: Part[] = [];
  const stripes = pal.base === pal.stripe ? 1 : Math.max(3, Math.round(width / 0.45));
  for (let i = 0; i < stripes; i++) {
    const sw = width / stripes;
    const x = -width / 2 + sw * (i + 0.5);
    const c = i % 2 === 0 ? pal.base : pal.stripe;
    const roof = new THREE.BoxGeometry(sw * 0.99, 0.04, AWNING_PROJECTION + 0.12);
    roof.rotateX(0.32);
    roof.translate(x, AWNING_HEIGHT - 0.18, AWNING_PROJECTION / 2);
    parts.push({ geo: roof, color: c });
    parts.push(box(sw * 0.99, 0.2, 0.035, x, AWNING_HEIGHT - 0.36, AWNING_PROJECTION + 0.06, c));
  }
  parts.push(box(width, 0.06, 0.06, 0, AWNING_HEIGHT - 0.02, 0.03, 0x3c352d));
  return merge(parts);
}

export function buildFlowerBoxGeometry(width = 0.9, seed = 0): THREE.BufferGeometry {
  const parts: Part[] = [
    box(width, 0.18, 0.22, 0, 0, 0, 0x5b4834),
    box(width - 0.04, 0.06, 0.18, 0, 0.09, 0, 0x3f6038),
  ];
  const n = Math.max(3, Math.round(width / 0.2));
  const bloom = FLOWER_COLOURS[Math.abs(seed) % FLOWER_COLOURS.length]!;
  for (let i = 0; i < n; i++) {
    const x = -width / 2 + width * ((i + 0.5) / n);
    parts.push({
      geo: new THREE.SphereGeometry(0.065, 5, 4).translate(x, 0.14, ((i % 2) - 0.5) * 0.06),
      color: i % 3 === 0 ? bloom : 0x41693a,
    });
  }
  return merge(parts);
}

export function buildHangingBasketGeometry(): THREE.BufferGeometry {
  const parts: Part[] = [
    box(0.05, 0.05, 0.55, 0, 2.9, 0.275, 0x26292c),
    cyl(0.23, 0.17, 0.26, 12, 0, 2.42, 0.5, 0x6b5638),
    cyl(0.03, 0.03, 0.34, 6, 0, 2.7, 0.5, 0x34373a),
  ];
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2;
    parts.push({
      geo: new THREE.SphereGeometry(0.085, 5, 4).translate(
        Math.cos(a) * 0.15, 2.6 + (i % 2) * 0.05, 0.5 + Math.sin(a) * 0.15),
      color: i % 2 ? 0x3f6b39 : (FLOWER_COLOURS[i % FLOWER_COLOURS.length] ?? 0),
    });
  }
  return merge(parts);
}

export function buildManholeGeometry(variant = 0): THREE.BufferGeometry {
  const square = variant % 3 === 2;
  const color = [0x3c3c3a, 0x4a4743, 0x353638][variant % 3]!;
  const parts: Part[] = square
    ? [box(0.62, 0.025, 0.5, 0, 0.013, 0, color)]
    : [cyl(0.36, 0.36, 0.025, 16, 0, 0.013, 0, color)];
  for (let i = 0; i < 3; i++) {
    const off = (i - 1) * 0.17;
    parts.push(square
      ? box(0.5, 0.012, 0.035, 0, 0.03, off, 0x252626)
      : box(0.52 * Math.cos(i * 0.5), 0.012, 0.03, 0, 0.03, off, 0x252626));
  }
  return merge(parts);
}

export function buildStormDrainGeometry(): THREE.BufferGeometry {
  const parts: Part[] = [box(0.5, 0.04, 0.38, 0, 0.02, 0, 0x3a3d40)];
  for (let i = 0; i < 5; i++) parts.push(box(0.06, 0.015, 0.32, -0.18 + i * 0.09, 0.043, 0, 0x1d1f20));
  return merge(parts);
}

export function buildLampVariantGeometry(variant = 0): THREE.BufferGeometry {
  if (variant % LAMP_VARIANTS === 0) {
    const pole = new THREE.CylinderGeometry(0.06, 0.08, 4.6, 6).translate(0, 2.3, 0);
    const head = new THREE.BoxGeometry(0.5, 0.18, 0.24).translate(0, 4.6, 0);
    return merge([{ geo: pole, color: 0x3d4246 }, { geo: head, color: 0x3d4246 }]);
  }
  // decorative old-town lantern head on a tapered pole
  const parts: Part[] = [
    cyl(0.055, 0.09, 4.2, 8, 0, 2.1, 0, 0x2c3034),
    cyl(0.12, 0.16, 0.12, 8, 0, 0.06, 0, 0x2c3034),
    cyl(0.2, 0.28, 0.42, 6, 0, 4.4, 0, 0xf1d489),
    cyl(0.3, 0.3, 0.08, 6, 0, 4.65, 0, 0x2c3034),
    cyl(0.04, 0.2, 0.22, 6, 0, 4.82, 0, 0x2c3034),
  ];
  return merge(parts);
}
