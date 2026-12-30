/** Shop signs painted onto building facades from content/businesses.json and
 * chunk metadata. ER-003 fascia, ER-012 hanging bracket and ER-025 menu-case
 * styles share the same colour/wordmark pipeline; unknown styles fall back
 * to painted_board. Real-brand entries require explicit demo opt-in. */

import * as THREE from "three";

import { menuCaseTexture, signBoardTexture } from "./sign-paint";
import {
  HANGING_CLEARANCE_MIN,
  HANGING_PROJECTION_MAX,
  HANGING_PROJECTION_MIN,
  SIGN_STYLES,
  clampFasciaWidth,
  clampMenuCaseMountY,
  isSignStyle,
  type SignStyle,
} from "./sign-styles";

export interface BusinessEntry {
  poi: string;
  name: string;
  category: string;
  sign_style?: SignStyle;
  fictional: boolean;
  sign_bg?: string;
  sign_fg?: string;
  sign_accent?: string;
  sign_font?: "serif" | "sans";
}

interface MetaWall { mid?: number[]; dir?: number[]; length?: number; }
interface MetaBuilding {
  id?: string;
  poi?: string;
  centroid?: number[];
  walls?: MetaWall[];
}
interface MetaPoi { id?: string; pos?: number[]; }

export interface SignMeta {
  buildings?: MetaBuilding[];
  pois?: MetaPoi[];
}

export interface SignPlacement {
  id: string;
  name: string;
  category: string;
  style: SignStyle;
  /** Sign centre in world XZ (hanging boards offset from the wall). */
  x: number;
  z: number;
  /** Wall anchor at the facade plane. */
  anchorX: number;
  anchorZ: number;
  /** Yaw so local +Z is the board outward normal. Wall boards face out of
   * the wall; hanging boards face along the wall tangent. */
  yaw: number;
  wallYaw: number;
  width: number;
  height: number;
  /** Centre height above ground. */
  mountY: number;
  wallOffset: number;
  doubleSided: boolean;
  projection?: number;
  clearance?: number;
  sign_bg?: string;
  sign_fg?: string;
  sign_accent?: string;
  sign_font?: "serif" | "sans";
}

const HEX_RE = /^#[0-9a-fA-F]{6}$/;

function colour(value: unknown): string | undefined {
  return typeof value === "string" && HEX_RE.test(value) ? value : undefined;
}

/** Parse businesses.json. Unknown sign styles fall back to painted_board. */
export function parseBusinesses(raw: unknown): BusinessEntry[] {
  const root = raw as { businesses?: unknown; demo_real_branding?: unknown } | null;
  const demoReal = root?.demo_real_branding === true;
  const list = root?.businesses;
  if (!Array.isArray(list)) return [];
  const out: BusinessEntry[] = [];
  for (const item of list) {
    if (!item || typeof item !== "object") continue;
    const b = item as Record<string, unknown>;
    if (typeof b.poi !== "string" || typeof b.name !== "string") continue;
    if (b.name.trim().length < 2) continue;
    if (typeof b.fictional !== "boolean") continue;
    if (b.fictional !== true && !(b.fictional === false && demoReal)) continue;
    const style: SignStyle = isSignStyle(b.sign_style) ? b.sign_style : "painted_board";
    const font = b.sign_font === "serif" || b.sign_font === "sans" ? b.sign_font : undefined;
    out.push({
      poi: b.poi,
      name: b.name.trim().slice(0, 40),
      category: typeof b.category === "string" ? b.category.slice(0, 32) : "",
      sign_style: style,
      fictional: b.fictional,
      sign_bg: colour(b.sign_bg),
      sign_fg: colour(b.sign_fg),
      sign_accent: colour(b.sign_accent),
      sign_font: font,
    });
  }
  return out;
}

function wallNormal(b: MetaBuilding, mid: [number, number], tx: number, tz: number): [number, number] {
  const n1: [number, number] = [-tz, tx];
  const cx = Number(b.centroid?.[0] ?? mid[0]);
  const cz = Number(b.centroid?.[1] ?? mid[1]);
  const dot = (mid[0] - cx) * n1[0] + (mid[1] - cz) * n1[1];
  return dot >= 0 ? n1 : [-n1[0], -n1[1]];
}

interface WallHit {
  x: number; z: number; yaw: number; length: number;
  nx: number; nz: number;
}

function nearestWallPoint(
  b: MetaBuilding, x: number, z: number, width: number,
): WallHit | null {
  let best: { d: number; out: WallHit } | null = null;
  for (const w of b.walls ?? []) {
    const mid = w.mid;
    const dir = w.dir;
    if (!Array.isArray(mid) || mid.length < 2 || !Array.isArray(dir) || dir.length < 2) continue;
    const len = Number(w.length ?? Math.hypot(dir[0]!, dir[1]!));
    if (!(len > 0.8) || !Number.isFinite(len)) continue;
    const mx = Number(mid[0]);
    const mz = Number(mid[1]);
    const tx = Number(dir[0]) / len;
    const tz = Number(dir[1]) / len;
    if (!Number.isFinite(tx) || !Number.isFinite(tz)) continue;
    const half = Math.max(0, (len - width) / 2);
    const along = Math.max(-half, Math.min(half, (x - mx) * tx + (z - mz) * tz));
    const px = mx + tx * along;
    const pz = mz + tz * along;
    const d = Math.hypot(x - px, z - pz);
    if (!best || d < best.d) {
      const [nx, nz] = wallNormal(b, [mx, mz], tx, tz);
      best = {
        d,
        out: { x: px, z: pz, yaw: Math.atan2(nx, nz), length: len, nx, nz },
      };
    }
  }
  return best?.out ?? null;
}

function requestedWidth(biz: BusinessEntry, style: SignStyle, wallLen: number): number {
  const spec = SIGN_STYLES[style];
  const textWidth = biz.name.length * 0.15 + 0.7;
  let width = Math.max(spec.minWidth, Math.min(spec.maxWidth, textWidth));
  if (style === "fascia") width = clampFasciaWidth(width, wallLen);
  else width = Math.min(width, Math.max(0.6, wallLen - 0.3));
  return Math.max(0.5, width);
}

/** Place signs for businesses whose POIs appear in one chunk's metadata. */
export function placeBusinessSigns(
  businesses: readonly BusinessEntry[],
  meta: SignMeta,
): SignPlacement[] {
  const pois = new Map<string, MetaPoi>();
  for (const p of meta.pois ?? []) if (p.id) pois.set(p.id, p);
  const buildings = meta.buildings ?? [];
  const out: SignPlacement[] = [];
  for (const biz of businesses) {
    const poi = pois.get(biz.poi);
    const pos = poi?.pos;
    if (!pos || pos.length < 2) continue;
    const x = Number(pos[0]);
    const z = Number(pos[pos.length > 2 ? 2 : 1]);
    if (!Number.isFinite(x) || !Number.isFinite(z)) continue;
    const style: SignStyle = isSignStyle(biz.sign_style) ? biz.sign_style : "painted_board";
    const spec = SIGN_STYLES[style];
    const linked = buildings.find((b) => b.poi === biz.poi);
    const candidates = linked ? [linked] : buildings;
    let best: { b: MetaBuilding; p: WallHit; d: number } | null = null;
    const probeWidth = Math.max(0.5, Math.min(3.6, biz.name.length * 0.15 + 0.7));
    for (const b of candidates) {
      const p = nearestWallPoint(b, x, z, probeWidth);
      if (!p) continue;
      const d = Math.hypot(x - p.x, z - p.z);
      if (!best || d < best.d) best = { b, p, d };
      if (linked) break;
    }
    if (!best || (!linked && best.d > 5)) continue;
    const { p } = best;
    const width = requestedWidth(biz, style, p.length);
    const height = spec.height;
    const mountY = style === "menu_case"
      ? clampMenuCaseMountY(spec.mountY)
      : spec.mountY;
    const wallOffset = spec.wallOffset;
    if (style === "hanging") {
      const projection = Math.max(HANGING_PROJECTION_MIN,
        Math.min(HANGING_PROJECTION_MAX, width));
      const clearance = mountY - height / 2;
      if (clearance < HANGING_CLEARANCE_MIN - 1e-6) continue;
      const dist = wallOffset + projection / 2;
      out.push({
        id: biz.poi, name: biz.name, category: biz.category, style,
        x: p.x + p.nx * dist, z: p.z + p.nz * dist,
        anchorX: p.x, anchorZ: p.z,
        yaw: p.yaw - Math.PI / 2, wallYaw: p.yaw,
        width: projection, height, mountY, wallOffset,
        doubleSided: true, projection, clearance,
        sign_bg: biz.sign_bg, sign_fg: biz.sign_fg,
        sign_accent: biz.sign_accent, sign_font: biz.sign_font,
      });
    } else {
      out.push({
        id: biz.poi, name: biz.name, category: biz.category, style,
        x: p.x + p.nx * wallOffset, z: p.z + p.nz * wallOffset,
        anchorX: p.x, anchorZ: p.z,
        yaw: p.yaw, wallYaw: p.yaw,
        width, height, mountY, wallOffset,
        doubleSided: false,
        sign_bg: biz.sign_bg, sign_fg: biz.sign_fg,
        sign_accent: biz.sign_accent, sign_font: biz.sign_font,
      });
    }
  }
  return out;
}

export class BusinessSignLayer {
  readonly group = new THREE.Group();
  private readonly entries: BusinessEntry[];
  private readonly byChunk = new Map<string, THREE.Group>();
  private readonly disposables: Array<{ geo: THREE.BufferGeometry; mat: THREE.Material; tex?: THREE.Texture }> = [];

  constructor(scene: THREE.Scene, rawBusinesses: unknown) {
    this.group.name = "business-signs";
    this.entries = parseBusinesses(rawBusinesses);
    if ((rawBusinesses as { demo_real_branding?: unknown } | null)?.demo_real_branding === true) {
      console.warn(
        "[business-signs] DEMO real names/branding active — replace with fictional names/colours before public release",
      );
    }
    scene.add(this.group);
  }

  count(): number {
    return this.group.children.length;
  }

  private materialFor(
    p: SignPlacement, tex: THREE.Texture | null, side: THREE.Side,
  ): THREE.MeshStandardMaterial {
    const lit = p.style === "lit_box";
    return new THREE.MeshStandardMaterial({
      color: tex ? "#ffffff" : "#efe2c8",
      map: tex,
      roughness: lit ? 0.45 : 0.8,
      metalness: 0.02,
      emissive: lit ? "#f0dfb8" : "#000000",
      emissiveIntensity: lit ? 0.35 : 0,
      side,
    });
  }

  private buildPlacement(root: THREE.Group, p: SignPlacement): void {
    const colours = {
      bg: p.sign_bg, fg: p.sign_fg, accent: p.sign_accent, font: p.sign_font,
    };
    const group = new THREE.Group();
    group.name = `sign:${p.id}`;
    group.position.set(p.x, p.mountY, p.z);
    group.rotation.y = p.yaw;
    group.userData.mountY = p.mountY;
    group.userData.style = p.style;

    if (p.style === "menu_case") {
      const tex = menuCaseTexture(p.name, colours);
      const frameGeo = new THREE.BoxGeometry(p.width, p.height, 0.06);
      const frameMat = new THREE.MeshStandardMaterial({ color: 0x3d3328, roughness: 0.65 });
      const frame = new THREE.Mesh(frameGeo, frameMat);
      frame.name = `sign:${p.id}:case`;
      group.add(frame);
      this.disposables.push({ geo: frameGeo, mat: frameMat });
      const paperGeo = new THREE.PlaneGeometry(p.width - 0.08, p.height - 0.08);
      const paperMat = this.materialFor(p, tex, THREE.FrontSide);
      const paper = new THREE.Mesh(paperGeo, paperMat);
      paper.position.z = 0.032;
      paper.name = `sign:${p.id}:menu`;
      group.add(paper);
      this.disposables.push({ geo: paperGeo, mat: paperMat, tex: tex ?? undefined });
    } else if (p.style === "hanging") {
      const tex = signBoardTexture(p.name, p.category, p.style, colours);
      const boxGeo = new THREE.BoxGeometry(p.width, p.height, 0.04);
      const frameMat = new THREE.MeshStandardMaterial({ color: 0x3b3329, roughness: 0.7 });
      const board = new THREE.Mesh(boxGeo, frameMat);
      board.name = `sign:${p.id}:board`;
      group.add(board);
      this.disposables.push({ geo: boxGeo, mat: frameMat });
      // Two textured faces (double-sided perpendicular board).
      for (const side of [1, -1]) {
        const faceGeo = new THREE.PlaneGeometry(p.width - 0.06, p.height - 0.06);
        const faceMat = this.materialFor(p, tex, THREE.DoubleSide);
        const face = new THREE.Mesh(faceGeo, faceMat);
        face.position.z = side * 0.022;
        if (side < 0) face.rotation.y = Math.PI;
        face.name = `sign:${p.id}:face${side > 0 ? "A" : "B"}`;
        group.add(face);
        this.disposables.push({ geo: faceGeo, mat: faceMat, tex: tex ?? undefined });
      }
      // Wrought-iron bracket arm from the wall anchor to the board.
      // For yaw = wallYaw - PI/2, group local +X is the outward wall normal
      // and local +Z is the wall tangent. The group origin is the board
      // centre, so the wall sits at local x = -(wallOffset + projection/2).
      const projection = p.projection ?? p.width;
      const dist = p.wallOffset + projection / 2;
      const armGeo = new THREE.BoxGeometry(0.045, 0.045, dist);
      const armMat = new THREE.MeshStandardMaterial({ color: 0x222528, roughness: 0.6 });
      const arm = new THREE.Mesh(armGeo, armMat);
      arm.position.set(-dist / 2, p.height / 2 + 0.09, 0);
      arm.name = `sign:${p.id}:bracket`;
      arm.rotation.y = Math.PI / 2;
      group.add(arm);
      this.disposables.push({ geo: armGeo, mat: armMat });
    } else {
      const tex = signBoardTexture(p.name, p.category, p.style, colours);
      const depth = p.style === "fascia" ? 0.05 : 0.04;
      const geo = new THREE.BoxGeometry(p.width, p.height, depth);
      const mat = this.materialFor(p, tex, THREE.DoubleSide);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.name = `sign:${p.id}`;
      group.add(mesh);
      this.disposables.push({ geo, mat, tex: tex ?? undefined });
    }
    root.add(group);
  }

  /** Build signs for businesses present in this chunk's metadata. */
  setChunk(chunkId: string, meta: SignMeta): number {
    this.removeChunk(chunkId);
    const placements = placeBusinessSigns(this.entries, meta);
    if (!placements.length) return 0;
    const root = new THREE.Group();
    root.name = `business-signs:${chunkId}`;
    for (const p of placements) this.buildPlacement(root, p);
    this.group.add(root);
    this.byChunk.set(chunkId, root);
    return placements.length;
  }

  removeChunk(chunkId: string): void {
    const root = this.byChunk.get(chunkId);
    if (!root) return;
    this.group.remove(root);
    this.byChunk.delete(chunkId);
  }

  /** Snap signs to terrain using each style's mounting height. */
  sync(heightAt: (x: number, z: number) => number | null): void {
    for (const root of this.group.children as THREE.Group[]) {
      for (const child of root.children) {
        const h = heightAt(child.position.x, child.position.z);
        const mountY = Number(child.userData.mountY ?? 3.35);
        if (h !== null && Number.isFinite(h)) {
          child.position.y = h + (Number.isFinite(mountY) ? mountY : 3.35);
        }
      }
    }
  }

  dispose(): void {
    for (const d of this.disposables) {
      d.geo.dispose();
      d.mat.dispose();
      d.tex?.dispose();
    }
    this.disposables.length = 0;
    this.group.clear();
    this.byChunk.clear();
    this.group.removeFromParent();
  }
}
