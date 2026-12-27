/** Low-poly vessel and jetty mesh builders for the data-driven harbor
 * layer. Every builder receives a shared BuildCtx so the layer can dispose
 * geometries, materials and label textures in one place. */

import * as THREE from "three";

import type { JettySpec, VesselSpec } from "./harbor";

function hullGeometry(
  length: number, beam: number, height: number,
): THREE.BufferGeometry {
  const b = beam / 2;
  const l = length / 2;
  const shape = new THREE.Shape();
  shape.moveTo(-b, -l);
  shape.lineTo(b, -l);
  shape.lineTo(b, l * 0.05);
  shape.lineTo(b * 0.32, l * 0.38);
  shape.lineTo(0, l);
  shape.lineTo(-b * 0.32, l * 0.38);
  shape.lineTo(-b, l * 0.05);
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: height,
    bevelEnabled: false,
    curveSegments: 1,
  });
  geo.rotateX(Math.PI / 2);
  geo.translate(0, height, 0);
  geo.computeVertexNormals();
  return geo;
}

export interface BuildCtx {
  mats: Map<string, THREE.MeshStandardMaterial>;
  geos: THREE.BufferGeometry[];
  textures: THREE.Texture[];
  basicMats: THREE.Material[];
}

function stdMat(ctx: BuildCtx, hex: string, opts?: {
  emissive?: boolean;
  roughness?: number;
  metalness?: number;
}): THREE.MeshStandardMaterial {
  const key = `${hex}|${opts?.emissive ? 1 : 0}|${opts?.roughness ?? 0.65}`;
  let mat = ctx.mats.get(key);
  if (!mat) {
    mat = new THREE.MeshStandardMaterial({
      color: hex,
      roughness: opts?.roughness ?? 0.65,
      metalness: opts?.metalness ?? 0.08,
      emissive: opts?.emissive ? hex : 0x000000,
      emissiveIntensity: opts?.emissive ? 0.5 : 0,
    });
    ctx.mats.set(key, mat);
  }
  return mat;
}

function addBox(
  parent: THREE.Object3D,
  ctx: BuildCtx,
  w: number, h: number, d: number,
  hex: string,
  x: number, y: number, z: number,
): THREE.Mesh {
  const geo = new THREE.BoxGeometry(w, h, d);
  ctx.geos.push(geo);
  const mesh = new THREE.Mesh(geo, stdMat(ctx, hex));
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  parent.add(mesh);
  return mesh;
}

function addCylinder(
  parent: THREE.Object3D,
  ctx: BuildCtx,
  rTop: number, rBot: number, h: number, seg: number,
  hex: string,
  x: number, y: number, z: number,
): THREE.Mesh {
  const geo = new THREE.CylinderGeometry(rTop, rBot, h, seg);
  ctx.geos.push(geo);
  const mesh = new THREE.Mesh(geo, stdMat(ctx, hex));
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  parent.add(mesh);
  return mesh;
}

function textTexture(text: string, fg: string): THREE.CanvasTexture | null {
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 96;
  const g = canvas.getContext("2d");
  if (!g) return null;
  g.clearRect(0, 0, canvas.width, canvas.height);
  g.font = "700 46px system-ui, sans-serif";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.lineWidth = 8;
  g.strokeStyle = "rgba(0,0,0,0.35)";
  g.strokeText(text, 256, 50);
  g.fillStyle = fg;
  g.fillText(text, 256, 50);
  const tex = new THREE.CanvasTexture(canvas);
  tex.anisotropy = 2;
  return tex;
}

function addLabel(
  parent: THREE.Object3D,
  ctx: BuildCtx,
  text: string,
  length: number,
  beam: number,
  y: number,
  fg: string,
): void {
  if (!text) return;
  const tex = textTexture(text, fg);
  if (!tex) return;
  ctx.textures.push(tex);
  const w = Math.min(length * 0.52, text.length * 0.44 + 0.8);
  const h = Math.max(0.45, Math.min(1.1, beam * 0.24));
  for (const side of [-1, 1]) {
    const geo = new THREE.PlaneGeometry(w, h);
    ctx.geos.push(geo);
    const mat = new THREE.MeshBasicMaterial({
      map: tex,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    ctx.basicMats.push(mat);
    const plane = new THREE.Mesh(geo, mat);
    plane.position.set(side * (beam / 2 + 0.06), y, 0);
    plane.rotation.y = side * Math.PI / 2;
    parent.add(plane);
  }
}

export function buildVessel(root: THREE.Group, v: VesselSpec, ctx: BuildCtx): void {
  const { lengthM: L, beamM: B, colors: c, kind } = v;
  const hullTop = 0.55 + B * 0.12;
  const hullBottom = -0.35;
  const hullH = hullTop - hullBottom;
  const hullGeo = hullGeometry(L, B, hullH);
  ctx.geos.push(hullGeo);
  const hull = new THREE.Mesh(hullGeo, stdMat(ctx, c.hull, { roughness: 0.5 }));
  hull.position.y = hullBottom;
  hull.castShadow = true;
  root.add(hull);

  // Waterline / trim stripe wrapping the hull via a thin slightly wider band.
  const trimGeo = hullGeometry(L * 1.002, B * 1.035, Math.min(0.22, hullH * 0.3));
  ctx.geos.push(trimGeo);
  const trimMesh = new THREE.Mesh(trimGeo, stdMat(ctx, c.trim, { roughness: 0.45 }));
  trimMesh.position.y = hullTop - Math.min(0.28, hullH * 0.42);
  root.add(trimMesh);

  const deckY = hullTop + 0.04;
  addBox(root, ctx, B * 0.84, 0.1, L * 0.82, c.deck, 0, deckY, -L * 0.03);

  if (kind === "sailboat") {
    buildSailboat(root, v, ctx, deckY);
  } else if (kind === "motorboat") {
    buildMotorboat(root, v, ctx, deckY);
  } else {
    const isFerry = kind === "ferry";
    const isSteam = kind === "steamboat";
    const isPolice = kind === "police";
    const cabinL = L * (isPolice ? 0.46 : 0.64);
    const cabinW = B * (isPolice ? 0.68 : 0.76);
    const cabinH = isPolice ? Math.max(1.0, L * 0.11) : Math.max(1.25, L * 0.11);
    const cabinZ = isPolice ? L * 0.03 : -L * 0.06;
    addBox(root, ctx, cabinW, cabinH, cabinL, c.cabin, 0, deckY + cabinH / 2, cabinZ);
    const winH = Math.min(0.42, cabinH * 0.28);
    const winY = deckY + cabinH * 0.62;
    for (const side of [-1, 1]) {
      addBox(
        root, ctx, 0.06, winH, cabinL * 0.78, c.windows,
        side * (cabinW / 2 + 0.02), winY, cabinZ,
      );
      addBox(
        root, ctx, 0.06, winH * 0.7, cabinL * 0.72, c.windows,
        side * (cabinW / 2 + 0.02), deckY + cabinH * 0.3, cabinZ,
      );
    }
    addBox(root, ctx, cabinW * 0.9, winH, 0.06, c.windows,
      0, winY, cabinZ + cabinL / 2 + 0.02);
    if (isFerry) {
      const upH = Math.max(1.0, cabinH * 0.68);
      const upL = cabinL * 0.72;
      addBox(root, ctx, cabinW * 0.88, upH, upL, c.cabin,
        0, deckY + cabinH + upH / 2, cabinZ - cabinL * 0.08);
      addBox(root, ctx, cabinW * 0.95, 0.14, upL * 1.08, c.trim,
        0, deckY + cabinH + upH + 0.07, cabinZ - cabinL * 0.08);
      for (const side of [-1, 1]) {
        addBox(root, ctx, 0.06, winH * 0.85, upL * 0.78, c.windows,
          side * (cabinW * 0.88 / 2 + 0.02), deckY + cabinH + upH * 0.58,
          cabinZ - cabinL * 0.08);
      }
    }
    if (isSteam) {
      const upL = cabinL * 0.62;
      const upH = Math.max(0.85, cabinH * 0.62);
      addBox(root, ctx, cabinW * 0.82, upH, upL, c.cabin,
        0, deckY + cabinH + upH / 2, cabinZ - cabinL * 0.06);
      addBox(root, ctx, cabinW * 0.9, 0.12, upL * 1.08, c.trim,
        0, deckY + cabinH + upH + 0.06, cabinZ - cabinL * 0.06);
      // Skylight and engine room hatch forward of the funnel.
      addBox(root, ctx, B * 0.32, 0.24, L * 0.1, c.cabin,
        0, deckY + 0.12, L * 0.16);
      addBox(root, ctx, B * 0.25, 0.08, L * 0.06, c.windows,
        0, deckY + 0.27, L * 0.16);
      // Paddle wheel housings and bladed wheels on both sides aft.
      const wheelR = B * 0.24;
      for (const side of [-1, 1]) {
        const wx = side * (B * 0.42);
        const wy = deckY + 0.38;
        const wz = -L * 0.24;
        const wheel = addCylinder(
          root, ctx, wheelR, wheelR, 0.42, 14, c.accent, wx, wy, wz,
        );
        wheel.name = `paddle-wheel:${side > 0 ? "starboard" : "port"}`;
        wheel.rotation.z = Math.PI / 2;
        addBox(root, ctx, 0.12, 1.2, 1.3, c.trim,
          side * (B * 0.52), deckY + 0.48, wz);
        for (let k = 0; k < 8; k++) {
          const a = (k / 8) * Math.PI * 2;
          const blade = addBox(root, ctx, 0.4, 0.08, 0.5, c.trim,
            wx, wy + (wheelR + 0.06) * Math.cos(a),
            wz + (wheelR + 0.06) * Math.sin(a));
          blade.rotation.x = a;
        }
        const ringGeo = new THREE.TorusGeometry(0.22, 0.06, 6, 12);
        ctx.geos.push(ringGeo);
        const ring = new THREE.Mesh(ringGeo, stdMat(ctx, c.accent));
        ring.position.set(side * (cabinW / 2 + 0.08), deckY + cabinH * 0.45, cabinZ);
        ring.rotation.y = Math.PI / 2;
        root.add(ring);
      }
      // Promenade railing along both sides and an aft mast with ensign.
      for (const side of [-1, 1]) {
        const rail = addBox(root, ctx, 0.05, 0.05, L * 0.68, c.trim,
          side * (B * 0.4), deckY + 0.86, -L * 0.02);
        rail.name = side > 0 ? "steam-railing:starboard" : "steam-railing:port";
        for (let i = 0; i < 9; i++) {
          const z = -L * 0.36 + (i / 8) * L * 0.68;
          addBox(root, ctx, 0.045, 0.84, 0.045, c.trim,
            side * (B * 0.4), deckY + 0.44, z);
        }
      }
      const aftH = Math.max(1.8, L * 0.28);
      const aftMast = addCylinder(
        root, ctx, 0.03, 0.045, aftH, 8, c.trim,
        0, deckY + aftH / 2, -L * 0.34,
      );
      aftMast.name = "aft-mast";
      const ensign = addBox(root, ctx, 0.04, 0.42, 0.78, c.accent,
        0, deckY + aftH - 0.26, -L * 0.34 - 0.42);
      ensign.name = "aft-ensign";
    }
    if (isPolice) {
      // Roof light bar and accent stripe.
      addBox(root, ctx, cabinW * 0.5, 0.16, 0.3, c.accent,
        0, deckY + cabinH + 0.14, cabinZ - cabinL * 0.05);
      addBox(root, ctx, cabinW * 0.5, 0.16, 0.3, "#ffffff",
        0, deckY + cabinH + 0.14, cabinZ + cabinL * 0.1);
      addCylinder(root, ctx, 0.03, 0.03, 1.2, 6, c.windows,
        0, deckY + cabinH + 0.6, cabinZ - cabinL * 0.25);
    }
    if (isFerry || isSteam) {
      const funnelH = Math.max(1.6, L * 0.16);
      const funnelR = Math.max(0.28, B * 0.075);
      const fz = cabinZ - cabinL * 0.16;
      const baseY = deckY + cabinH + (isFerry ? 0.75 : 0.6);
      addCylinder(root, ctx, funnelR, funnelR * 1.05, funnelH, 14, c.funnel,
        0, baseY + funnelH / 2, fz);
      addCylinder(root, ctx, funnelR * 1.06, funnelR * 1.06, funnelH * 0.26, 14,
        c.funnelBand, 0, baseY + funnelH * 0.62, fz);
    }
    // Fore mast.
    addCylinder(root, ctx, 0.035, 0.045, Math.max(1.4, L * 0.22), 8, c.trim,
      0, deckY + Math.max(1.4, L * 0.22) / 2, L * 0.34);
    if (v.label) {
      addLabel(root, ctx, v.label, L, B, deckY + 0.38, "#ffffff");
    }
  }
}

function buildSailboat(
  root: THREE.Group, v: VesselSpec, ctx: BuildCtx, deckY: number,
): void {
  const { lengthM: L, beamM: B, colors: c } = v;
  const cabinH = Math.max(0.3, B * 0.14);
  addBox(root, ctx, B * 0.5, cabinH, L * 0.24, c.cabin, 0,
    deckY + cabinH / 2 + 0.08, -L * 0.04);
  addBox(root, ctx, B * 0.52, 0.12, L * 0.12, c.windows, 0,
    deckY + cabinH * 0.7 + 0.08, L * 0.01);
  const mastH = Math.max(3.2, L * 0.95);
  const mastZ = L * 0.08;
  addCylinder(root, ctx, 0.045, 0.065, mastH, 8, c.trim,
    0, deckY + mastH / 2, mastZ);
  const boomY = deckY + Math.max(0.9, mastH * 0.14);
  addCylinder(root, ctx, 0.035, 0.035, L * 0.5, 8, c.trim,
    0, boomY, mastZ - L * 0.27).rotation.x = Math.PI / 2;
  if (v.rig === "sail") {
    const sailMat = stdMat(ctx, c.sail, { roughness: 0.85 });
    const tri = new THREE.BufferGeometry();
    const top = deckY + mastH * 0.96;
    const main = [
      0, top, mastZ,
      0, boomY, mastZ - L * 0.5,
      0, boomY, mastZ - 0.15,
    ];
    tri.setAttribute("position", new THREE.Float32BufferAttribute(main, 3));
    tri.computeVertexNormals();
    ctx.geos.push(tri);
    const mainMat = sailMat.clone();
    mainMat.side = THREE.DoubleSide;
    ctx.mats.set(`sail|${c.sail}|${root.uuid}`, mainMat);
    root.add(new THREE.Mesh(tri, mainMat));
    const jib = new THREE.BufferGeometry();
    jib.setAttribute("position", new THREE.Float32BufferAttribute([
      0, deckY + mastH * 0.85, mastZ + 0.1,
      0, deckY + 0.55, L * 0.46,
      0, deckY + 0.55, mastZ + 0.15,
    ], 3));
    jib.computeVertexNormals();
    ctx.geos.push(jib);
    root.add(new THREE.Mesh(jib, mainMat));
    // Small pennant at the masthead.
    addBox(root, ctx, 0.04, 0.22, 0.5, c.accent, 0, top + 0.15, mastZ - 0.2);
  }
}

function buildMotorboat(
  root: THREE.Group, v: VesselSpec, ctx: BuildCtx, deckY: number,
): void {
  const { lengthM: L, beamM: B, colors: c } = v;
  const cabinH = Math.max(0.5, L * 0.11);
  addBox(root, ctx, B * 0.62, cabinH, L * 0.28, c.cabin, 0,
    deckY + cabinH / 2 + 0.06, L * 0.02);
  addBox(root, ctx, B * 0.64, cabinH * 0.42, L * 0.2, c.windows, 0,
    deckY + cabinH * 0.68 + 0.06, L * 0.02);
  addBox(root, ctx, B * 0.68, 0.08, L * 0.32, c.trim, 0,
    deckY + cabinH + 0.12, L * 0.02);
  addBox(root, ctx, 0.05, 0.55, 0.05, c.trim, 0,
    deckY + cabinH + 0.4, -L * 0.12);
  // Outboard engine block at the stern.
  addBox(root, ctx, B * 0.25, 0.5, 0.35, "#2a2d31", 0, deckY - 0.05, -L * 0.48);
  if (v.label) {
    addLabel(root, ctx, v.label, L, B, deckY + 0.34, "#ffffff");
  }
}

export function buildJetty(j: JettySpec, ctx: BuildCtx, waterLevel: number): THREE.Object3D {
  const root = new THREE.Group();
  root.name = j.id;
  const dx = j.to[0] - j.from[0];
  const dz = j.to[1] - j.from[1];
  const len = Math.hypot(dx, dz);
  const heading = Math.atan2(dx, dz);
  const mx = (j.from[0] + j.to[0]) / 2;
  const mz = (j.from[1] + j.to[1]) / 2;
  root.position.set(mx, 0, mz);
  root.rotation.y = heading;
  const deckTop = waterLevel + 0.58;
  const deck = addBox(root, ctx, j.widthM, 0.18, len, "#9b8663",
    0, deckTop - 0.09, 0);
  deck.receiveShadow = true;
  // Edge beams/trim.
  for (const side of [-1, 1]) {
    addBox(root, ctx, 0.14, 0.22, len, "#6f5c42",
      side * (j.widthM / 2 - 0.05), deckTop - 0.13, 0);
  }
  if (j.piles) {
    const spacing = 3.2;
    const count = Math.max(2, Math.round(len / spacing));
    for (let i = 0; i <= count; i++) {
      const z = -len / 2 + (i / count) * len;
      for (const side of [-1, 1]) {
        addCylinder(
          root, ctx, 0.12, 0.14, 2.2, 7, "#5d4b36",
          side * (j.widthM / 2 + 0.08), waterLevel - 0.05, z,
        );
      }
    }
  }
  if (j.lamps) {
    const spacing = 8.5;
    const count = Math.max(1, Math.round(len / spacing));
    for (let i = 0; i <= count; i++) {
      const z = -len / 2 + ((i + 0.5) / (count + 1)) * len;
      const side = i % 2 === 0 ? -1 : 1;
      const x = side * (j.widthM / 2 - 0.18);
      addCylinder(root, ctx, 0.035, 0.045, 1.6, 6, "#33373c",
        x, deckTop + 0.8, z);
      const lamp = addBox(root, ctx, 0.2, 0.24, 0.2, "#ffe6a8",
        x, deckTop + 1.66, z);
      const mat = lamp.material as THREE.MeshStandardMaterial;
      mat.emissive = new THREE.Color("#ffe6a8");
      mat.emissiveIntensity = 0.9;
    }
  }
  return root;
}

export function createBuildCtx(): BuildCtx {
  return { mats: new Map(), geos: [], textures: [], basicMats: [] };
}

export function disposeBuildCtx(ctx: BuildCtx): void {
  for (const g of ctx.geos) g.dispose();
  for (const m of ctx.mats.values()) m.dispose();
  for (const t of ctx.textures) t.dispose();
  for (const m of ctx.basicMats) m.dispose();
  ctx.geos.length = 0;
  ctx.mats.clear();
  ctx.textures.length = 0;
  ctx.basicMats.length = 0;
}
