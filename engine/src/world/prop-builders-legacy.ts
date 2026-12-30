/** Procedural fallback geometries for the baseline A2.7 prop types. */

import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

export function colorGeometry(
  geo: THREE.BufferGeometry,
  color: number,
): THREE.BufferGeometry {
  const c = new THREE.Color(color);
  const pos = geo.getAttribute("position");
  const colors = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }
  geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  return geo;
}

/** Procedural fallback tree: brown trunk + leafy crown, y=0 at ground. */
export function buildTreeGeometry(): THREE.BufferGeometry {
  const trunk = colorGeometry(
    new THREE.CylinderGeometry(0.12, 0.18, 1.6, 6).translate(0, 0.8, 0),
    0x5a4130,
  );
  const crown = colorGeometry(
    new THREE.SphereGeometry(1.35, 8, 6)
      .scale(1, 1.25, 1)
      .translate(0, 2.6, 0),
    0x3f6b34,
  );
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

/** Unit wall segment: x length 1 (scaled per instance), y height 1, 0.3 m
 * thick, with a whitewashed plaster face and a terracotta tile coping. */
export function buildWallGeometry(): THREE.BufferGeometry {
  const body = colorGeometry(
    new THREE.BoxGeometry(1, 0.92, 0.3).translate(0, 0.46, 0),
    0xe5dfd2,
  );
  const coping = colorGeometry(
    new THREE.BoxGeometry(1, 0.08, 0.42).translate(0, 0.96, 0),
    0xb25b38,
  );
  return mergeGeometries([body, coping])!;
}

/** Wall-backed stone fountain: rectangular stele with projecting cornice,
 * recessed relief panel with putti, oval basin on a pedestal, base step and
 * two flanking stone benches with scrolled ends. Local +Z is the front
 * (basin side); the wall sits behind at -Z. */
export function buildFountainGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const stone = 0x9c968a;
  const stoneLight = 0xb2aa9a;
  const stoneDark = 0x827b6e;
  const add = (geo: THREE.BufferGeometry, color: number) => {
    parts.push(colorGeometry(geo, color));
  };
  const box = (w: number, h: number, d: number, x: number, y: number, z: number, color: number) => {
    add(new THREE.BoxGeometry(w, h, d).translate(x, y, z), color);
  };
  box(3.3, 0.14, 1.6, 0, 0.07, -0.02, stoneDark);
  box(1.25, 1.9, 0.68, 0, 1.09, -0.44, stone);
  box(1.5, 0.16, 0.86, 0, 2.12, -0.44, stoneLight);
  box(1.32, 0.1, 0.78, 0, 2.25, -0.44, stone);
  box(0.96, 0.74, 0.04, 0, 1.65, -0.085, stoneDark);
  for (const side of [-1, 1]) {
    const x = side * 0.19;
    add(new THREE.SphereGeometry(0.075, 8, 6).translate(x, 1.83, -0.02), stoneLight);
    const torso = new THREE.BoxGeometry(0.14, 0.3, 0.055).translate(0, 0, 0);
    torso.rotateZ(-side * 0.32).translate(x, 1.63, -0.03);
    add(torso, stoneLight);
    const arm = new THREE.BoxGeometry(0.045, 0.22, 0.045).translate(0, 0, 0);
    arm.rotateZ(side * 0.75).translate(side * 0.1, 1.7, -0.02);
    add(arm, stoneLight);
  }
  box(0.2, 0.24, 0.05, 0, 1.38, -0.04, stoneLight);
  box(0.84, 0.18, 0.52, 0, 0.23, 0.3, stoneDark);
  add(
    new THREE.CylinderGeometry(0.62, 0.5, 0.62, 16)
      .scale(1, 1, 0.68)
      .translate(0, 0.44, 0.32),
    stone,
  );
  add(
    new THREE.CylinderGeometry(0.67, 0.64, 0.1, 16)
      .scale(1, 1, 0.7)
      .translate(0, 0.75, 0.32),
    stoneLight,
  );
  add(
    new THREE.CylinderGeometry(0.55, 0.55, 0.035, 16)
      .scale(1, 1, 0.62)
      .translate(0, 0.805, 0.32),
    0x4f7f9b,
  );
  for (const side of [-1, 1]) {
    box(0.98, 0.14, 0.64, side * 1.12, 0.56, 0.04, stone);
    box(0.9, 0.35, 0.5, side * 1.12, 0.315, 0.04, stoneDark);
    box(0.98, 0.56, 0.12, side * 1.12, 0.91, -0.64, stone);
    add(
      new THREE.CylinderGeometry(0.23, 0.23, 0.18, 12)
        .rotateX(Math.PI / 2)
        .translate(side * 1.64, 0.66, 0.18),
      stoneLight,
    );
    add(
      new THREE.CylinderGeometry(0.1, 0.1, 0.05, 10)
        .rotateX(Math.PI / 2)
        .translate(side * 1.64, 0.66, 0.29),
      stoneDark,
    );
  }
  return mergeGeometries(parts)!;
}

/** Cafe patio parasol with pole, weighted base and canvas canopy. */
export function buildUmbrellaGeometry(): THREE.BufferGeometry {
  const base = colorGeometry(
    new THREE.CylinderGeometry(0.32, 0.36, 0.12, 10).translate(0, 0.06, 0),
    0x4b4a47,
  );
  const pole = colorGeometry(
    new THREE.CylinderGeometry(0.035, 0.045, 2.35, 8).translate(0, 1.175, 0),
    0x7a6952,
  );
  const canopy = colorGeometry(
    new THREE.ConeGeometry(1.55, 0.55, 8, 1, true).translate(0, 2.35, 0),
    0xe6ddc8,
  );
  const cap = colorGeometry(
    new THREE.SphereGeometry(0.07, 6, 4).translate(0, 2.66, 0),
    0x8a6a45,
  );
  return mergeGeometries([base, pole, canopy, cap])!;
}
