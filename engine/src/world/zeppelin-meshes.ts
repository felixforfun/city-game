/** Procedural Zeppelin NT meshes and researched sponsor liveries.
 *
 * Dimensions follow the Zeppelin NT N07 (~75 m long, 14.16 m diameter) with
 * a nose-forward +Z layout, gondola under the forward hull, two side engine
 * pods and a stern propeller. Livery artwork is painted on a 1024x512 hull
 * canvas texture from content/world.json (`zeppelins[].livery`); in headless
 * Node tests (no document/canvas) the hull falls back to flat livery colours.
 */

import * as THREE from "three";

export type ZeppelinLiveryId = "zf" | "goodyear";

export interface ZeppelinLiveryInfo {
  id: ZeppelinLiveryId;
  /** Light hull colour. */
  base: string;
  /** Main sponsor colour (blue). */
  primary: string;
  /** Secondary accent (white lettering on ZF, gold trim/lettering on Goodyear). */
  accent: string;
  /** Red campaign badge (ZF NOW.) or primary fallback. */
  badge: string;
  /** Text painted on the hull side. */
  slogan: string;
  badgeText: string;
  roundelText: string;
}

export const ZEPPELIN_LIVERIES: Readonly<Record<ZeppelinLiveryId, ZeppelinLiveryInfo>> = {
  zf: {
    id: "zf",
    base: "#eef1f5",
    primary: "#0b3d91",
    accent: "#ffffff",
    badge: "#b5121b",
    slogan: "Next Generation Mobility",
    badgeText: "NOW.",
    roundelText: "ZF",
  },
  goodyear: {
    id: "goodyear",
    base: "#eef0f2",
    primary: "#123f7a",
    accent: "#f1c232",
    badge: "#123f7a",
    slogan: "GOODYEAR",
    badgeText: "",
    roundelText: "",
  },
};

export interface ZeppelinVisualSpec {
  id: string;
  registration: string;
  livery: ZeppelinLiveryId;
}

export interface ZeppelinBuild {
  group: THREE.Group;
  propellers: Array<{ node: THREE.Object3D; speed: number }>;
  dispose(): void;
}

export const ZEPPELIN_LENGTH_M = 75.0;
export const ZEPPELIN_DIAMETER_M = 14.16;

const TEXTURE_W = 1024;
const TEXTURE_H = 512;

function mirroredText(
  g: CanvasRenderingContext2D,
  text: string,
  cx: number,
  cy: number,
  font: string,
  color: string,
  mirror: boolean,
): void {
  g.save();
  g.translate(cx, cy);
  if (mirror) g.scale(-1, 1);
  g.font = font;
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillStyle = color;
  g.fillText(text, 0, 0);
  g.restore();
}

function paintWingfoot(
  g: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  color: string,
  mirror: boolean,
): void {
  g.save();
  g.translate(cx, cy);
  if (mirror) g.scale(-1, 1);
  g.fillStyle = color;
  // Stylised wing-foot: three swept feathers over a small foot pad.
  for (let i = 0; i < 3; i++) {
    const y = -16 + i * 11;
    g.beginPath();
    g.moveTo(-16 + i * 3, y + 8);
    g.quadraticCurveTo(6, y - 8, 34 - i * 5, y - 2);
    g.quadraticCurveTo(10, y + 7, -12 + i * 3, y + 14);
    g.closePath();
    g.fill();
  }
  g.beginPath();
  g.ellipse(-10, 21, 12, 6, 0.3, 0, Math.PI * 2);
  g.fill();
  g.restore();
}

function paintZfHull(
  g: CanvasRenderingContext2D,
  livery: ZeppelinLiveryInfo,
  registration: string,
): void {
  const w = TEXTURE_W;
  const h = TEXTURE_H;
  g.fillStyle = livery.base;
  g.fillRect(0, 0, w, h);
  // Blue upper hull band and blue nose cap (canvas y=256 is the hull top;
  // y=128 / y=384 are the -X / +X sides).
  g.fillStyle = livery.primary;
  g.fillRect(110, 168, w - 110, 176);
  g.beginPath();
  g.moveTo(w, 0);
  g.lineTo(w, h);
  g.lineTo(858, h);
  g.quadraticCurveTo(930, 256, 858, 0);
  g.closePath();
  g.fill();
  // Nose-top sweep joining the band and the nose cap.
  g.beginPath();
  g.moveTo(820, 168);
  g.lineTo(w, 168);
  g.lineTo(w, 344);
  g.lineTo(820, 344);
  g.closePath();
  g.fill();
  // Subtle panel seams.
  g.strokeStyle = "rgba(20,30,45,0.10)";
  g.lineWidth = 2;
  for (const x of [180, 320, 470, 620, 760]) {
    g.beginPath();
    g.moveTo(x, 18);
    g.lineTo(x, h - 18);
    g.stroke();
  }
  // Slogan on both upper sides.
  mirroredText(g, livery.slogan, 560, 204, "700 30px system-ui, sans-serif",
    livery.accent, false);
  mirroredText(g, livery.slogan, 560, 308, "700 30px system-ui, sans-serif",
    livery.accent, true);
  // Red NOW. badge on the white flank near the front.
  for (const [cy, mirror] of [[374, true], [138, false]] as const) {
    g.save();
    g.translate(690, cy);
    if (mirror) g.scale(-1, 1);
    g.fillStyle = livery.badge;
    g.fillRect(-64, -24, 128, 48);
    g.font = "800 30px system-ui, sans-serif";
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillStyle = "#ffffff";
    g.fillText(livery.badgeText, 0, 2);
    g.restore();
  }
  // White ZF roundel on the blue nose sides.
  for (const [cy, mirror] of [[384, true], [128, false]] as const) {
    g.save();
    g.translate(944, cy);
    if (mirror) g.scale(-1, 1);
    g.strokeStyle = "#ffffff";
    g.lineWidth = 9;
    g.beginPath();
    g.arc(0, 0, 45, 0, Math.PI * 2);
    g.stroke();
    g.font = "800 42px system-ui, sans-serif";
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillStyle = "#ffffff";
    g.fillText(livery.roundelText, 0, 3);
    g.restore();
  }
  // Registration near the tail.
  mirroredText(g, registration, 205, 344, "700 26px system-ui, sans-serif",
    livery.primary, true);
  mirroredText(g, registration, 205, 168, "700 26px system-ui, sans-serif",
    livery.primary, false);
}

function paintGoodyearHull(
  g: CanvasRenderingContext2D,
  livery: ZeppelinLiveryInfo,
  registration: string,
): void {
  const w = TEXTURE_W;
  const h = TEXTURE_H;
  g.fillStyle = livery.base;
  g.fillRect(0, 0, w, h);
  // Blue upper hull: broad band over the top, sweeping down to the flanks.
  g.fillStyle = livery.primary;
  g.fillRect(0, 142, w, 228);
  // Nose cap.
  g.beginPath();
  g.moveTo(w, 0);
  g.lineTo(w, h);
  g.lineTo(898, h);
  g.quadraticCurveTo(962, 256, 898, 0);
  g.closePath();
  g.fill();
  g.beginPath();
  g.moveTo(860, 142);
  g.lineTo(w, 142);
  g.lineTo(w, 370);
  g.lineTo(860, 370);
  g.closePath();
  g.fill();
  // Gold trim along the blue/white boundary and around the nose.
  g.fillStyle = livery.accent;
  g.fillRect(0, 366, 898, 9);
  g.fillRect(0, 137, 898, 7);
  g.strokeStyle = livery.accent;
  g.lineWidth = 12;
  g.beginPath();
  g.moveTo(898, 0);
  g.quadraticCurveTo(962, 256, 898, h);
  g.stroke();
  // Subtle panel seams.
  g.strokeStyle = "rgba(10,20,35,0.12)";
  g.lineWidth = 2;
  for (const x of [170, 330, 500, 680, 820]) {
    g.beginPath();
    g.moveTo(x, 18);
    g.lineTo(x, h - 18);
    g.stroke();
  }
  // GOODYEAR lettering with the wing-foot emblem on both sides.
  for (const [cy, mirror] of [[306, true], [206, false]] as const) {
    mirroredText(g, "GOOD", 468, cy, "italic 800 66px system-ui, sans-serif",
      livery.accent, mirror);
    mirroredText(g, "YEAR", 742, cy, "italic 800 66px system-ui, sans-serif",
      livery.accent, mirror);
    paintWingfoot(g, 605, cy - 2, livery.accent, mirror);
  }
  // Registration near the tail.
  mirroredText(g, registration, 185, 342, "700 26px system-ui, sans-serif",
    livery.accent, true);
  mirroredText(g, registration, 185, 170, "700 26px system-ui, sans-serif",
    livery.accent, false);
  // Small fleet name on the blue upper tail.
  mirroredText(g, "ZEPPELIN", 760, 250, "700 22px system-ui, sans-serif",
    livery.accent, false);
}

/** Paint and wrap the hull livery texture; null without a DOM canvas. */
export function createLiveryTexture(
  liveryId: ZeppelinLiveryId,
  registration: string,
): THREE.CanvasTexture | null {
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = TEXTURE_W;
  canvas.height = TEXTURE_H;
  const g = canvas.getContext("2d");
  if (!g) return null;
  const livery = ZEPPELIN_LIVERIES[liveryId];
  if (liveryId === "zf") paintZfHull(g, livery, registration);
  else paintGoodyearHull(g, livery, registration);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}

/** Hull ellipsoid with u along the length (tail 0 -> nose 1) and v around
 * the circumference (0 bottom, 0.25 +X, 0.5 top, 0.75 -X). */
function hullGeometry(length: number, diameter: number): THREE.BufferGeometry {
  const rings = 30;
  const radial = 32;
  const radius = diameter / 2;
  const cols = radial + 1;
  const positions = new Float32Array((rings + 1) * cols * 3);
  const uvs = new Float32Array((rings + 1) * cols * 2);
  const indices: number[] = [];
  for (let i = 0; i <= rings; i++) {
    const u = i / rings;
    const s = u * 2 - 1;
    const r = radius * Math.sqrt(Math.max(0, 1 - Math.pow(Math.abs(s), 2.2)));
    const z = (u - 0.5) * length;
    for (let j = 0; j <= radial; j++) {
      const phi = (j / radial) * Math.PI * 2;
      const k = i * cols + j;
      positions[k * 3] = r * Math.sin(phi);
      positions[k * 3 + 1] = -r * Math.cos(phi);
      positions[k * 3 + 2] = z;
      uvs[k * 2] = u;
      uvs[k * 2 + 1] = phi / (Math.PI * 2);
    }
  }
  for (let i = 0; i < rings; i++) {
    for (let j = 0; j < radial; j++) {
      const a = i * cols + j;
      const b = (i + 1) * cols + j;
      const c = i * cols + j + 1;
      const d = (i + 1) * cols + j + 1;
      // Outward-facing winding (verified at +X side: +Y x +Z = +X).
      indices.push(a, c, b, b, c, d);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function finGeometry(): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  // Shape X = world Z (sweep toward the tail), shape Y = fin span.
  shape.moveTo(-24.0, 0);
  shape.lineTo(-31.0, 6.8);
  shape.lineTo(-37.3, 6.8);
  shape.lineTo(-36.4, 0);
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.34,
    bevelEnabled: false,
    curveSegments: 1,
  });
  geo.translate(0, 0, -0.17);
  // Shape X -> world Z, extrusion depth -> world X (fin thickness).
  geo.rotateY(-Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

function propellerGeometry(): THREE.BufferGeometry[] {
  const blade = new THREE.BoxGeometry(0.13, 1.7, 0.06);
  blade.translate(0, 0.85, 0);
  return [blade];
}

export function buildZeppelinModel(spec: ZeppelinVisualSpec): ZeppelinBuild {
  const livery = ZEPPELIN_LIVERIES[spec.livery];
  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];
  const textures: THREE.Texture[] = [];
  const propellers: Array<{ node: THREE.Object3D; speed: number }> = [];
  const group = new THREE.Group();
  group.name = spec.id;
  group.userData.registration = spec.registration;
  group.userData.livery = spec.livery;

  const mat = (
    color: string,
    opts: { map?: THREE.Texture; roughness?: number; metalness?: number; side?: THREE.Side } = {},
  ): THREE.MeshStandardMaterial => {
    const m = new THREE.MeshStandardMaterial({
      color,
      map: opts.map ?? null,
      roughness: opts.roughness ?? 0.55,
      metalness: opts.metalness ?? 0.08,
      side: opts.side ?? THREE.FrontSide,
    });
    mats.push(m);
    return m;
  };

  const texture = createLiveryTexture(spec.livery, spec.registration);
  if (texture) textures.push(texture);
  const hullMat = mat(texture ? "#ffffff" : livery.base, {
    map: texture ?? undefined,
    roughness: 0.48,
    metalness: 0.1,
  });
  const primaryMat = mat(livery.primary, { roughness: 0.5 });
  const accentMat = mat(livery.accent, { roughness: 0.5 });
  const baseMat = mat(livery.base, { roughness: 0.58 });
  const darkMat = mat("#1d2833", { roughness: 0.35, metalness: 0.2 });
  const metalMat = mat("#9aa4ad", { roughness: 0.45, metalness: 0.35 });
  const propMat = mat("#2a3036", { roughness: 0.6, side: THREE.DoubleSide });

  // Hull.
  const hullGeo = hullGeometry(ZEPPELIN_LENGTH_M, ZEPPELIN_DIAMETER_M);
  geos.push(hullGeo);
  const hull = new THREE.Mesh(hullGeo, hullMat);
  hull.name = "hull";
  group.add(hull);

  // Cruciform tail fins with livery-coloured tips.
  const finGeo = finGeometry();
  geos.push(finGeo);
  const finMat = mat(livery.base, { roughness: 0.6 });
  const tipGeo = new THREE.BoxGeometry(0.42, 1.2, 5.6);
  geos.push(tipGeo);
  const tipMat = livery.id === "zf" ? primaryMat : accentMat;
  for (const angle of [0, Math.PI, Math.PI / 2, -Math.PI / 2]) {
    const fin = new THREE.Mesh(finGeo, finMat);
    fin.rotation.z = angle;
    fin.name = "fin";
    group.add(fin);
    const tip = new THREE.Mesh(tipGeo, tipMat);
    tip.rotation.z = angle;
    const dir = new THREE.Vector3(0, 6.35, -34.2).applyAxisAngle(
      new THREE.Vector3(0, 0, 1), angle,
    );
    tip.position.copy(dir);
    tip.name = "fin-tip";
    group.add(tip);
  }

  // Gondola under the forward hull.
  const gondola = new THREE.Group();
  gondola.name = "gondola";
  gondola.position.set(0, -7.35, 14.0);
  const cabinGeo = new THREE.BoxGeometry(2.25, 1.85, 9.4);
  geos.push(cabinGeo);
  const cabin = new THREE.Mesh(cabinGeo, baseMat);
  gondola.add(cabin);
  const windowGeo = new THREE.BoxGeometry(2.31, 0.62, 7.3);
  geos.push(windowGeo);
  const windows = new THREE.Mesh(windowGeo, darkMat);
  windows.position.set(0, 0.24, 0.25);
  gondola.add(windows);
  const strutGeo = new THREE.BoxGeometry(0.28, 1.0, 0.55);
  geos.push(strutGeo);
  for (const z of [-2.8, 2.8]) {
    const strut = new THREE.Mesh(strutGeo, metalMat);
    strut.position.set(0, 1.35, z);
    gondola.add(strut);
  }
  group.add(gondola);

  // Engine pods and propellers: two vectoring side engines + stern engine.
  const podGeo = new THREE.CylinderGeometry(0.42, 0.42, 2.5, 10);
  podGeo.rotateX(Math.PI / 2);
  geos.push(podGeo);
  const mountGeo = new THREE.BoxGeometry(1.1, 0.26, 0.42);
  geos.push(mountGeo);
  const spinnerGeo = new THREE.ConeGeometry(0.18, 0.55, 8);
  spinnerGeo.rotateX(Math.PI / 2);
  geos.push(spinnerGeo);
  const bladeGeo = propellerGeometry()[0]!;
  geos.push(bladeGeo);

  const addPropeller = (
    name: string,
    parent: THREE.Object3D,
    x: number,
    y: number,
    z: number,
    speed: number,
  ): void => {
    const prop = new THREE.Group();
    prop.name = name;
    prop.position.set(x, y, z);
    for (let i = 0; i < 3; i++) {
      const blade = new THREE.Mesh(bladeGeo, propMat);
      blade.rotation.z = (i / 3) * Math.PI * 2;
      prop.add(blade);
    }
    const spinner = new THREE.Mesh(spinnerGeo, metalMat);
    spinner.position.z = 0.2;
    prop.add(spinner);
    parent.add(prop);
    propellers.push({ node: prop, speed });
  };

  for (const [side, x] of [["port", 7.55], ["starboard", -7.55]] as const) {
    const pod = new THREE.Mesh(podGeo, metalMat);
    pod.position.set(x, -2.3, 4.5);
    group.add(pod);
    const mount = new THREE.Mesh(mountGeo, metalMat);
    mount.position.set(x * 0.93, -1.65, 4.5);
    group.add(mount);
    addPropeller(`prop:${spec.id}:${side}`, group, x, -2.3, 6.0, side === "port" ? 16 : -16);
  }
  const sternPod = new THREE.Mesh(podGeo, metalMat);
  sternPod.scale.set(0.8, 0.8, 0.85);
  sternPod.position.set(0, 0.55, -38.0);
  group.add(sternPod);
  addPropeller(`prop:${spec.id}:stern`, group, 0, 0.55, -39.45, 18);

  return {
    group,
    propellers,
    dispose(): void {
      for (const g of geos) g.dispose();
      for (const m of mats) m.dispose();
      for (const t of textures) t.dispose();
    },
  };
}
