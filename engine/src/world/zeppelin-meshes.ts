/** Procedural Zeppelin NT meshes.
 *
 * Dimensions follow the Zeppelin NT N07 (~75 m long, 14.16 m diameter) with
 * a nose-forward +Z layout, gondola under the forward hull, two side engine
 * pods and a stern propeller. Livery artwork is painted on a 1024x512 hull
 * canvas texture from content/world.json (`zeppelins[].livery`); in headless
 * Node tests (no document/canvas) the hull falls back to flat livery colours.
 */

import * as THREE from "three";

import {
  ZEPPELIN_LIVERIES,
  createLiveryTexture,
  type ZeppelinLiveryId,
  type ZeppelinLiveryInfo,
} from "./zeppelin-liveries";

export { ZEPPELIN_LIVERIES, createLiveryTexture };
export type { ZeppelinLiveryId, ZeppelinLiveryInfo };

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
