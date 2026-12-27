/** Data-driven landmark decor (roofs, glow bands, embrasures, awnings,
 * balconies, flags, facade signs and oriels). Placements are matched from
 * landmark refs to chunk building metadata and rotated to the building
 * footprint; no city identifiers or asset textures live here. */

import * as THREE from "three";

import type { CityPack } from "../world/city-pack";
import {
  findLandmarkBuilding,
  findLandmarkPoiPosition,
  indexLandmarkBuildings,
  parseFootprintRing,
  type LandmarkEntryMeta,
  type VisualChunkMeta,
} from "./visuals";

export { parseFootprintRing };

const HEX = /^#[0-9a-fA-F]{6}$/;

export type DecorSpec =
  | {
      kind: "pyramid_roof";
      baseY: number;
      height: number;
      halfWidth: number;
      colors: string[];
      finial: string;
    }
  | {
      kind: "glow_band";
      y0: number;
      y1: number;
      halfWidth: number;
      color: string;
      trim: string;
      count: number;
    }
  | {
      kind: "embrasures";
      baseY: number;
      halfWidth: number;
      color: string;
      count: number;
    }
  | {
      kind: "awning";
      x: number;
      z: number;
      y: number;
      width: number;
      depth: number;
      color: string;
      trim: string;
      rotation: number;
    }
  | {
      kind: "balcony";
      x: number;
      z: number;
      y: number;
      width: number;
      depth: number;
      color: string;
      trim: string;
      rotation: number;
    }
  | {
      kind: "flag";
      x: number;
      z: number;
      baseY: number;
      height: number;
      color: string;
      band: string;
      rotation: number;
    }
  | {
      kind: "sign_band";
      x: number;
      z: number;
      y: number;
      width: number;
      height: number;
      color: string;
      trim: string;
      rotation: number;
    }
  | {
      kind: "oriel";
      x: number;
      z: number;
      y0: number;
      y1: number;
      width: number;
      depth: number;
      color: string;
      trim: string;
      rotation: number;
    }
  | {
      kind: "lion_statue";
      color: string;
      trim: string;
      rotation: number;
    };

export interface LandmarkDecorPlacement {
  id: string;
  name: string;
  x: number;
  z: number;
  /** Yaw (radians) aligning local +x with the building's longest edge. */
  rotation: number;
  decor: DecorSpec[];
}

function hex(v: unknown, fallback?: string): string | undefined {
  return typeof v === "string" && HEX.test(v) ? v : fallback;
}
function num(v: unknown, fallback: number, min = -1e6, max = 1e6): number {
  if (typeof v !== "number" || !Number.isFinite(v)) return fallback;
  return Math.max(min, Math.min(max, v));
}

/** Parse optional visual.decor records, dropping malformed entries. */
export function parseLandmarkDecor(raw: unknown): DecorSpec[] {
  if (!raw || typeof raw !== "object") return [];
  const list = (raw as { decor?: unknown }).decor;
  if (!Array.isArray(list)) return [];
  const out: DecorSpec[] = [];
  for (const item of list) {
    if (!item || typeof item !== "object") continue;
    const d = item as Record<string, unknown>;
    if (d.kind === "pyramid_roof") {
      const colors = Array.isArray(d.colors)
        ? d.colors.map((c) => hex(c)).filter((c): c is string => !!c)
        : [];
      if (!colors.length) continue;
      out.push({
        kind: "pyramid_roof",
        baseY: num(d.base_y, 20, 0, 200),
        height: num(d.height, 8, 0.5, 40),
        halfWidth: num(d.half_width, 4, 0.3, 30),
        colors,
        finial: hex(d.finial, "#d9b54a")!,
      });
    } else if (d.kind === "glow_band") {
      const y0 = num(d.y0, 14, 0, 200);
      const y1 = Math.max(y0 + 0.4, num(d.y1, y0 + 3, 0, 220));
      out.push({
        kind: "glow_band",
        y0,
        y1,
        halfWidth: num(d.half_width, 4, 0.3, 30),
        color: hex(d.color, "#f1c65b")!,
        trim: hex(d.trim, "#3a3025")!,
        count: Math.round(num(d.count, 4, 1, 16)),
      });
    } else if (d.kind === "embrasures") {
      out.push({
        kind: "embrasures",
        baseY: num(d.base_y, 11, 0, 200),
        halfWidth: num(d.half_width, 4, 0.3, 30),
        color: hex(d.color, "#2b2620")!,
        count: Math.round(num(d.count, 2, 1, 16)),
      });
    } else if (d.kind === "awning" || d.kind === "balcony") {
      out.push({
        kind: d.kind,
        x: num(d.x, 0, -60, 60),
        z: num(d.z, 0, -60, 60),
        y: num(d.y, 3.3, 0, 80),
        width: num(d.width, 4, 0.5, 60),
        depth: num(d.depth, 1.2, 0.2, 8),
        color: hex(d.color, d.kind === "awning" ? "#7a2b2b" : "#3b3833")!,
        trim: hex(d.trim, "#efe8da")!,
        rotation: num(d.rotation_deg, 0, -360, 360) * Math.PI / 180,
      });
    } else if (d.kind === "flag") {
      out.push({
        kind: "flag",
        x: num(d.x, 0, -60, 60),
        z: num(d.z, 0, -60, 60),
        baseY: num(d.base_y, 16, 0, 100),
        height: num(d.height, 4, 1, 12),
        color: hex(d.color, "#2b5fa8")!,
        band: hex(d.band, "#ffffff")!,
        rotation: num(d.rotation_deg, 0, -360, 360) * Math.PI / 180,
      });
    } else if (d.kind === "sign_band") {
      out.push({
        kind: "sign_band",
        x: num(d.x, 0, -60, 60),
        z: num(d.z, 0, -60, 60),
        y: num(d.y, 9, 0, 80),
        width: num(d.width, 6, 0.5, 40),
        height: num(d.height, 0.7, 0.15, 4),
        color: hex(d.color, "#c9a84c")!,
        trim: hex(d.trim, "#3a2f20")!,
        rotation: num(d.rotation_deg, 0, -360, 360) * Math.PI / 180,
      });
    } else if (d.kind === "lion_statue") {
      out.push({
        kind: "lion_statue",
        color: hex(d.color, "#c9b391")!,
        trim: hex(d.trim, "#8a8074")!,
        rotation: num(d.rotation_deg, 0, -360, 360) * Math.PI / 180,
      });
    } else if (d.kind === "oriel") {
      const y0 = num(d.y0, 4, 0, 80);
      const y1 = Math.max(y0 + 1.2, num(d.y1, y0 + 5, 0, 90));
      out.push({
        kind: "oriel",
        x: num(d.x, 0, -60, 60),
        z: num(d.z, 0, -60, 60),
        y0,
        y1,
        width: num(d.width, 2.4, 0.8, 12),
        depth: num(d.depth, 1.1, 0.4, 4),
        color: hex(d.color, "#e8dcc8")!,
        trim: hex(d.trim, "#4a3826")!,
        rotation: num(d.rotation_deg, 0, -360, 360) * Math.PI / 180,
      });
    }
  }
  return out;
}

interface Match {
  x: number;
  z: number;
  footprint?: string;
}

/** Yaw aligning local +x with the longest footprint edge (square decor is
 * then aligned with the building rather than the world axes). */
export function footprintRotation(wkt: string | undefined): number {
  const ring = parseFootprintRing(wkt);
  if (ring.length < 3) return 0;
  let best = 0;
  let bestLen = -1;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i]!;
    const b = ring[(i + 1) % ring.length]!;
    const dx = b[0] - a[0];
    const dz = b[1] - a[1];
    const len = dx * dx + dz * dz;
    if (len > bestLen) {
      bestLen = len;
      best = Math.atan2(-dz, dx);
    }
  }
  return best;
}

export function collectLandmarkDecor(
  landmarks: readonly LandmarkEntryMeta[],
  metas: readonly VisualChunkMeta[],
): LandmarkDecorPlacement[] {
  const index = indexLandmarkBuildings(metas);
  const out: LandmarkDecorPlacement[] = [];
  for (const lm of landmarks) {
    const osm = lm.ref?.osm;
    if (!osm) continue;
    const decor = parseLandmarkDecor(lm.visual);
    if (!decor.length) continue;
    const b = findLandmarkBuilding(lm, index);
    if (b && Array.isArray(b.centroid) && b.centroid.length >= 2) {
      out.push({
        id: lm.id ?? osm,
        name: lm.name ?? osm,
        x: b.centroid[0]!,
        z: b.centroid[1]!,
        rotation: footprintRotation(b.footprint),
        decor,
      });
      continue;
    }
    // Standalone landmark nodes (statues, memorials) anchor decor at the
    // metadata POI position instead of requiring a building footprint.
    const poi = findLandmarkPoiPosition(lm, index);
    if (!poi) continue;
    out.push({
      id: lm.id ?? osm,
      name: lm.name ?? osm,
      x: poi[0],
      z: poi[1],
      rotation: 0,
      decor,
    });
  }
  return out;
}

export async function loadLandmarkDecor(
  pack: CityPack,
): Promise<LandmarkDecorPlacement[]> {
  const landmarks =
    (pack.content.landmarks as { landmarks?: LandmarkEntryMeta[] } | undefined)
      ?.landmarks ?? [];
  if (!landmarks.some((l) => l.visual && l.ref?.osm)) return [];
  const metaEntries = pack.manifest.chunks.filter((c) => !!c.files.meta);
  const metas = await Promise.all(
    metaEntries.map(async (chunk) => {
      try {
        const resp = await fetch(pack.file(chunk.files.meta!));
        if (!resp.ok) return null;
        return (await resp.json()) as VisualChunkMeta;
      } catch {
        return null;
      }
    }),
  );
  return collectLandmarkDecor(
    landmarks,
    metas.filter((m): m is VisualChunkMeta => m !== null),
  );
}

function faceColors(geometry: THREE.BufferGeometry, colors: readonly string[]): void {
  const pos = geometry.getAttribute("position");
  const count = geometry.index ? geometry.index.count : pos.count;
  const arr = new Float32Array(count * 3);
  const palette = colors.map((c) => new THREE.Color(c));
  for (let i = 0; i < count; i += 3) {
    const face = Math.floor(i / 3);
    // Top/side faces of ConeGeometry: each radial segment is one triangle.
    const c = palette[face % palette.length]!;
    for (let k = 0; k < 3; k++) {
      arr[(i + k) * 3] = c.r;
      arr[(i + k) * 3 + 1] = c.g;
      arr[(i + k) * 3 + 2] = c.b;
    }
  }
  geometry.setAttribute("color", new THREE.BufferAttribute(arr, 3));
}

function stdMat(color: string, roughness = 0.78, emissive = 0): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color,
    roughness,
    metalness: 0.08,
    emissive: emissive > 0 ? color : "#000000",
    emissiveIntensity: emissive,
  });
}

export class LandmarkDecorLayer {
  readonly group = new THREE.Group();
  private readonly yState = new Map<THREE.Group, number>();

  constructor(private readonly scene: THREE.Scene) {
    this.group.name = "landmark-decor";
    scene.add(this.group);
  }

  set(placements: readonly LandmarkDecorPlacement[]): void {
    this.clear();
    for (const p of placements) {
      const root = new THREE.Group();
      root.name = `landmark-decor:${p.id}`;
      root.position.set(p.x, 0, p.z);
      root.rotation.y = p.rotation ?? 0;
      for (const spec of p.decor) root.add(buildSpec(spec));
      this.group.add(root);
      this.yState.set(root, p.z);
    }
  }

  /** Snap decor roots to terrain once the collider for that chunk exists. */
  sync(heightAt: (x: number, z: number) => number | null): void {
    for (const root of this.group.children as THREE.Group[]) {
      const y = heightAt(root.position.x, root.position.z);
      if (y !== null && Number.isFinite(y)) root.position.y = y;
    }
  }

  private clear(): void {
    for (const child of [...this.group.children]) {
      this.group.remove(child);
      child.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (mesh.isMesh) {
          mesh.geometry.dispose();
          const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
          for (const m of mats) m.dispose();
        }
      });
    }
    this.yState.clear();
  }

  dispose(): void {
    this.clear();
    this.scene.remove(this.group);
  }
}

function buildSpec(spec: DecorSpec): THREE.Object3D {
  const holder = new THREE.Group();
  if (spec.kind === "pyramid_roof") {
    const geo = new THREE.ConeGeometry(
      spec.halfWidth * Math.SQRT2,
      spec.height,
      4,
      1,
      false,
    );
    geo.rotateY(Math.PI / 4);
    faceColors(geo, spec.colors);
    const mat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.52,
      metalness: 0.18,
    });
    const roof = new THREE.Mesh(geo, mat);
    roof.position.y = spec.baseY + spec.height / 2;
    roof.castShadow = true;
    holder.add(roof);
    const finial = new THREE.Mesh(
      new THREE.SphereGeometry(0.38, 10, 8),
      stdMat(spec.finial, 0.32),
    );
    finial.position.y = spec.baseY + spec.height + 0.25;
    holder.add(finial);
    return holder;
  }
  if (spec.kind === "glow_band") {
    const w = spec.halfWidth * 2;
    const h = spec.y1 - spec.y0;
    const glow = new THREE.Mesh(
      new THREE.BoxGeometry(w, h, w),
      stdMat(spec.color, 0.6, 0.55),
    );
    glow.position.y = (spec.y0 + spec.y1) / 2;
    glow.castShadow = true;
    holder.add(glow);
    const trimMat = stdMat(spec.trim, 0.7);
    for (const y of [spec.y0, spec.y1]) {
      const band = new THREE.Mesh(
        new THREE.BoxGeometry(w + 0.25, 0.32, w + 0.25),
        trimMat,
      );
      band.position.y = y;
      holder.add(band);
    }
    const count = Math.max(1, spec.count);
    for (let side = 0; side < 4; side++) {
      for (let i = 0; i < count; i++) {
        const mullion = new THREE.Mesh(
          new THREE.BoxGeometry(0.34, h, 0.2),
          trimMat,
        );
        const along = -spec.halfWidth + ((i + 0.5) / count) * w;
        const dist = spec.halfWidth + 0.06;
        if (side === 0) mullion.position.set(along, glow.position.y, dist);
        else if (side === 1) mullion.position.set(along, glow.position.y, -dist);
        else if (side === 2) {
          mullion.rotation.y = Math.PI / 2;
          mullion.position.set(dist, glow.position.y, along);
        } else {
          mullion.rotation.y = Math.PI / 2;
          mullion.position.set(-dist, glow.position.y, along);
        }
        holder.add(mullion);
      }
    }
    return holder;
  }
  if (spec.kind === "embrasures") {
    const mat = stdMat(spec.color, 0.9);
    const count = Math.max(1, spec.count);
    const w = spec.halfWidth * 2;
    for (let side = 0; side < 4; side++) {
      for (let i = 0; i < count; i++) {
        const slot = new THREE.Mesh(new THREE.BoxGeometry(0.5, 1.25, 0.16), mat);
        const along = -spec.halfWidth * 0.6 + ((i + 0.5) / count) * w * 0.6;
        const dist = spec.halfWidth + 0.04;
        if (side === 0) slot.position.set(along, spec.baseY, dist);
        else if (side === 1) slot.position.set(along, spec.baseY, -dist);
        else if (side === 2) {
          slot.rotation.y = Math.PI / 2;
          slot.position.set(dist, spec.baseY, along);
        } else {
          slot.rotation.y = Math.PI / 2;
          slot.position.set(-dist, spec.baseY, along);
        }
        holder.add(slot);
      }
    }
    return holder;
  }
  // Positioned/rotatable decor: build around the local origin, then place
  // the anchor at (x, z) rotated to face the facade normal.
  const anchored = (): THREE.Group => {
    const g = new THREE.Group();
    const placed = spec as { x?: number; z?: number; rotation?: number };
    g.position.set(placed.x ?? 0, 0, placed.z ?? 0);
    g.rotation.y = placed.rotation ?? 0;
    holder.add(g);
    return g;
  };
  if (spec.kind === "awning") {
    const g = anchored();
    const mat = stdMat(spec.color, 0.82);
    const trim = stdMat(spec.trim, 0.78);
    const canopy = new THREE.Mesh(
      new THREE.BoxGeometry(spec.width, 0.18, spec.depth),
      mat,
    );
    canopy.position.set(0, spec.y, 0);
    canopy.castShadow = true;
    g.add(canopy);
    const valance = new THREE.Mesh(
      new THREE.BoxGeometry(spec.width + 0.05, 0.42, 0.08),
      trim,
    );
    valance.position.set(0, spec.y - 0.28, spec.depth / 2);
    g.add(valance);
    return holder;
  }
  if (spec.kind === "balcony") {
    const g = anchored();
    const slab = new THREE.Mesh(
      new THREE.BoxGeometry(spec.width, 0.22, spec.depth),
      stdMat(spec.trim, 0.8),
    );
    slab.position.set(0, spec.y, 0);
    slab.castShadow = true;
    g.add(slab);
    const railMat = stdMat(spec.color, 0.45);
    const front = new THREE.Mesh(
      new THREE.BoxGeometry(spec.width, 0.09, 0.09),
      railMat,
    );
    front.position.set(0, spec.y + 1.02, spec.depth / 2);
    g.add(front);
    const bars = Math.max(2, Math.round(spec.width / 0.42));
    for (let i = 0; i <= bars; i++) {
      const t = -spec.width / 2 + (i / bars) * spec.width;
      const bar = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.95, 0.06), railMat);
      bar.position.set(t, spec.y + 0.55, spec.depth / 2);
      g.add(bar);
    }
    for (const side of [-1, 1]) {
      const end = new THREE.Mesh(
        new THREE.BoxGeometry(0.09, 0.09, spec.depth),
        railMat,
      );
      end.position.set(side * spec.width / 2, spec.y + 1.02, 0);
      g.add(end);
    }
    return holder;
  }
  if (spec.kind === "flag") {
    const g = anchored();
    const pole = new THREE.Mesh(
      new THREE.CylinderGeometry(0.06, 0.08, spec.height, 8),
      stdMat("#d7d7d2", 0.5),
    );
    pole.position.set(0, spec.baseY + spec.height / 2, 0);
    g.add(pole);
    const flag = new THREE.Mesh(
      new THREE.BoxGeometry(1.5, 0.85, 0.04),
      stdMat(spec.color, 0.75),
    );
    flag.position.set(0.82, spec.baseY + spec.height - 0.55, 0);
    g.add(flag);
    const band = new THREE.Mesh(
      new THREE.BoxGeometry(0.5, 0.85, 0.046),
      stdMat(spec.band, 0.75),
    );
    band.position.set(0.82, spec.baseY + spec.height - 0.55, 0);
    g.add(band);
    return holder;
  }
  if (spec.kind === "sign_band") {
    const g = anchored();
    const board = new THREE.Mesh(
      new THREE.BoxGeometry(spec.width, spec.height, 0.12),
      stdMat(spec.trim, 0.7),
    );
    board.position.set(0, spec.y, 0);
    g.add(board);
    const face = new THREE.Mesh(
      new THREE.BoxGeometry(spec.width * 0.92, spec.height * 0.55, 0.16),
      stdMat(spec.color, 0.35, 0.18),
    );
    face.position.set(0, spec.y, 0.02);
    g.add(face);
    return holder;
  }
  if (spec.kind === "lion_statue") {
    const g = new THREE.Group();
    g.rotation.y = spec.rotation;
    holder.add(g);
    const stone = stdMat(spec.color, 0.86);
    const pedestal = stdMat(spec.trim, 0.9);
    const add = (
      geo: THREE.BufferGeometry, mat: THREE.Material,
      x: number, y: number, z: number,
      sx = 1, sy = 1, sz = 1, rx = 0,
    ): void => {
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(x, y, z);
      mesh.scale.set(sx, sy, sz);
      mesh.rotation.x = rx;
      mesh.castShadow = true;
      g.add(mesh);
    };
    const box = new THREE.BoxGeometry(1, 1, 1);
    const sphere = new THREE.SphereGeometry(1, 12, 9);
    const cyl = new THREE.CylinderGeometry(1, 1, 1, 10);
    // Three-step Nagelfluh podest with a tall plinth and cornice cap.
    add(box, pedestal, 0, 0.18, 0, 5.2, 0.36, 6.4);
    add(box, pedestal, 0, 0.53, 0, 4.4, 0.36, 5.6);
    add(box, pedestal, 0, 0.88, 0, 3.7, 0.36, 4.8);
    add(box, pedestal, 0, 2.15, 0, 3.1, 2.2, 4.1);
    add(box, pedestal, 0, 3.33, 0, 3.55, 0.26, 4.55);
    // Inscription/crest panel on the lake-facing side of the plinth.
    add(box, stdMat("#6f665c", 0.95), 0, 2.15, 2.08, 1.55, 1.05, 0.08);
    // Seated lion: haunches, torso, chest, forelegs, paws and tail.
    const top = 3.46;
    add(sphere, stone, 0, top + 0.82, -0.75, 1.0, 0.98, 1.12);
    add(sphere, stone, 0, top + 1.35, -0.02, 0.84, 1.12, 1.5);
    add(sphere, stone, 0, top + 1.62, 0.78, 0.86, 0.98, 0.84);
    for (const side of [-1, 1]) {
      add(cyl, stone, side * 0.46, top + 0.86, 1.08, 0.19, 1.55, 0.2, 0.12);
      add(sphere, stone, side * 0.47, top + 0.18, 1.48, 0.32, 0.2, 0.48);
      add(sphere, stone, side * 0.5, top + 2.45, 0.42, 0.62, 0.82, 0.6);
      add(sphere, stone, side * 0.64, top + 2.13, 1.08, 0.3, 0.3, 0.32);
    }
    // Tail curls along the right haunch and ends in a tuft.
    add(cyl, stone, 0.98, top + 0.58, -0.55, 0.13, 1.3, 0.13, 0.35);
    add(sphere, stone, 1.14, top + 0.82, 0.02, 0.22, 0.3, 0.26);
    // Head, muzzle, nose, ears and mane.
    add(sphere, stone, 0, top + 3.0, 1.02, 0.7, 0.68, 0.74);
    add(sphere, stone, 0, top + 2.83, 1.55, 0.43, 0.34, 0.42);
    add(sphere, stdMat("#5b5045", 0.85), 0, top + 2.86, 1.95, 0.15, 0.12, 0.1);
    for (const side of [-1, 1]) {
      add(sphere, stone, side * 0.42, top + 3.55, 0.86, 0.2, 0.24, 0.14);
      add(sphere, stdMat("#4a3e33", 0.6), side * 0.25, top + 3.11, 1.62, 0.08, 0.07, 0.06);
    }
    for (let i = 0; i < 9; i++) {
      const a = -Math.PI + (i / 8) * Math.PI;
      add(
        sphere, stdMat(spec.trim === "#8a8074" ? "#b39d7a" : spec.color, 0.92),
        Math.cos(a) * 0.68, top + 2.55 + Math.sin(a) * 0.35,
        0.72 - Math.abs(Math.cos(a)) * 0.12,
        0.36, 0.42, 0.4,
      );
    }
    return holder;
  }
  // oriel: projecting bay window with dark panes, trim mullions and a cap
  const g = anchored();
  const h = spec.y1 - spec.y0;
  const body = new THREE.Mesh(
    new THREE.BoxGeometry(spec.width, h, spec.depth),
    stdMat(spec.color, 0.8),
  );
  body.position.set(0, spec.y0 + h / 2, 0);
  body.castShadow = true;
  g.add(body);
  const trim = stdMat(spec.trim, 0.65);
  const pane = stdMat("#263642", 0.22);
  const paneW = spec.width * 0.62;
  const paneH = h * 0.72;
  const frontPane = new THREE.Mesh(
    new THREE.BoxGeometry(paneW, paneH, 0.06),
    pane,
  );
  frontPane.position.set(0, spec.y0 + h * 0.52, spec.depth / 2 + 0.035);
  g.add(frontPane);
  for (let i = 0; i < 3; i++) {
    const mullion = new THREE.Mesh(
      new THREE.BoxGeometry(0.1, h, 0.08),
      trim,
    );
    const t = -spec.width / 2 + ((i + 0.5) / 3) * spec.width;
    mullion.position.set(t, spec.y0 + h / 2, spec.depth / 2 + 0.05);
    g.add(mullion);
  }
  const sill = new THREE.Mesh(
    new THREE.BoxGeometry(spec.width + 0.2, 0.22, spec.depth + 0.2),
    trim,
  );
  sill.position.set(0, spec.y0 + 0.1, 0);
  g.add(sill);
  const cap = new THREE.Mesh(
    new THREE.ConeGeometry(spec.width * 0.72, 0.95, 4),
    stdMat(spec.trim, 0.6),
  );
  cap.rotation.y = Math.PI / 4;
  cap.scale.z = 0.7;
  cap.position.set(0, spec.y1 + 0.48, 0);
  g.add(cap);
  return holder;
}
