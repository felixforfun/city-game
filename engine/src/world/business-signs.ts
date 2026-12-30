/** Shop signs painted onto building facades from content/businesses.json and
 * chunk metadata. All names, colours and styles are content-driven; nothing
 * here knows city names or real brands. Real-brand entries are accepted only
 * when the content explicitly opts into demo_real_branding (demo use only;
 * must be replaced before public release). */

import * as THREE from "three";


export interface BusinessEntry {
  poi: string;
  name: string;
  category: string;
  sign_style?: string;
  fictional: boolean;
  sign_bg?: string;
  sign_fg?: string;
  sign_font?: "serif" | "sans";
}

interface MetaWall {
  mid?: number[];
  dir?: number[];
  length?: number;
}

interface MetaBuilding {
  id?: string;
  poi?: string;
  centroid?: number[];
  walls?: MetaWall[];
}

interface MetaPoi {
  id?: string;
  pos?: number[];
}

export interface SignMeta {
  buildings?: MetaBuilding[];
  pois?: MetaPoi[];
}

export interface SignPlacement {
  id: string;
  name: string;
  category: string;
  style: string;
  x: number;
  z: number;
  /** Yaw so local +Z faces out of the wall and local +X runs along it. */
  yaw: number;
  width: number;
  height: number;
  sign_bg?: string;
  sign_fg?: string;
  sign_font?: "serif" | "sans";
}

const STYLE_IDS = new Set(["painted_board", "hanging_shingle", "lit_box"]);
const HEX_RE = /^#[0-9a-fA-F]{6}$/;

function colour(value: unknown): string | undefined {
  return typeof value === "string" && HEX_RE.test(value) ? value : undefined;
}

/** Parse businesses.json. Fictional entries are always accepted; entries with
 * fictional=false need the top-level demo_real_branding opt-in. */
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
    const style = typeof b.sign_style === "string" && STYLE_IDS.has(b.sign_style)
      ? b.sign_style
      : "painted_board";
    const font = b.sign_font === "serif" || b.sign_font === "sans" ? b.sign_font : undefined;
    out.push({
      poi: b.poi,
      name: b.name.trim().slice(0, 40),
      category: typeof b.category === "string" ? b.category.slice(0, 32) : "",
      sign_style: style,
      fictional: b.fictional,
      sign_bg: colour(b.sign_bg),
      sign_fg: colour(b.sign_fg),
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

function nearestWallPoint(
  b: MetaBuilding, x: number, z: number, width: number,
): { x: number; z: number; yaw: number; length: number } | null {
  let best: { d: number; out: { x: number; z: number; yaw: number; length: number } } | null = null;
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
    const along = Math.max(
      -(len - width) / 2,
      Math.min((len - width) / 2, (x - mx) * tx + (z - mz) * tz),
    );
    const px = mx + tx * along;
    const pz = mz + tz * along;
    const d = Math.hypot(x - px, z - pz);
    if (!best || d < best.d) {
      const [nx, nz] = wallNormal(b, [mx, mz], tx, tz);
      best = {
        d,
        out: {
          x: px + nx * 0.2,
          z: pz + nz * 0.2,
          yaw: Math.atan2(nx, nz),
          length: len,
        },
      };
    }
  }
  return best?.out ?? null;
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
    const linked = buildings.find((b) => b.poi === biz.poi);
    const candidates = linked ? [linked] : buildings;
    let best: { b: MetaBuilding; p: { x: number; z: number; yaw: number; length: number }; d: number } | null = null;
    const minWidth = Math.min(3.6, Math.max(1.2, biz.name.length * 0.15 + 0.7));
    for (const b of candidates) {
      const p = nearestWallPoint(b, x, z, minWidth);
      if (!p) continue;
      const d = Math.hypot(x - p.x, z - p.z);
      if (!best || d < best.d) best = { b, p, d };
      if (linked) break;
    }
    // Unlinked POIs only snap to a building when the shop node is right at
    // its facade; distant nodes are dropped instead of landing on a wrong wall.
    if (!best || (!linked && best.d > 5)) continue;
    const { p } = best;
    const width = Math.min(minWidth, Math.max(1.1, p.length - 0.3));
    out.push({
      id: biz.poi,
      name: biz.name,
      category: biz.category,
      style: biz.sign_style ?? "painted_board",
      x: p.x,
      z: p.z,
      yaw: p.yaw,
      width,
      height: 0.58,
      sign_bg: biz.sign_bg,
      sign_fg: biz.sign_fg,
      sign_font: biz.sign_font,
    });
  }
  return out;
}

const CATEGORY_TINT: Record<string, string> = {
  bakery: "#b06a2c",
  cafe: "#6b3f2a",
  restaurant: "#7a2f28",
  pub: "#5b3a21",
  fast_food: "#a14d1e",
  ice_cream: "#3d7f8c",
  books: "#3c5a73",
  clothes: "#5d4b7a",
  shoes: "#4c4a47",
  gift: "#8c4a63",
  supermarket: "#3c6b47",
  tea: "#4e6b45",
  jewelry: "#8a6a2d",
  photo: "#3f4a5a",
  bicycle: "#365e70",
  hairdresser: "#7a5664",
  antiques: "#6c5638",
  chemist: "#4d6e59",
};

interface BoardColours {
  bg?: string;
  fg?: string;
  font?: "serif" | "sans";
}

function boardTexture(
  name: string, category: string, style: string, colours: BoardColours = {},
): THREE.CanvasTexture | null {
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 128;
  const g = canvas.getContext("2d");
  if (!g) return null;
  const dark = colours.fg ?? (style === "lit_box" ? "#181512" : "#3b2b1d");
  const paper = colours.bg ?? (style === "lit_box" ? "#f3ead6" : "#efe2c8");
  // Per-brand colours (demo branding) use the foreground for the accent bar;
  // otherwise keep the category accent stripe.
  const accent = colours.bg || colours.fg ? dark : (CATEGORY_TINT[category] ?? "#7a5a3a");
  g.fillStyle = paper;
  g.fillRect(0, 0, canvas.width, canvas.height);
  g.strokeStyle = dark;
  g.lineWidth = 12;
  g.strokeRect(6, 6, canvas.width - 12, canvas.height - 12);
  g.fillStyle = accent;
  g.fillRect(16, 16, 14, canvas.height - 32);
  g.fillStyle = dark;
  g.textAlign = "center";
  g.textBaseline = "middle";
  const family = colours.font === "sans"
    ? 'Arial, Helvetica, sans-serif'
    : 'Georgia, "Times New Roman", serif';
  let size = 62;
  do {
    g.font = `700 ${size}px ${family}`;
    size -= 2;
  } while (size > 26 && g.measureText(name).width > canvas.width - 64);
  g.fillText(name, canvas.width / 2 + 6, canvas.height / 2 + 3);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 2;
  return tex;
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

  /** Build signs for businesses present in this chunk's metadata. */
  setChunk(chunkId: string, meta: SignMeta): number {
    this.removeChunk(chunkId);
    const placements = placeBusinessSigns(this.entries, meta);
    if (!placements.length) return 0;
    const root = new THREE.Group();
    root.name = `business-signs:${chunkId}`;
    for (const p of placements) {
      const tex = boardTexture(p.name, p.category, p.style, {
        bg: p.sign_bg,
        fg: p.sign_fg,
        font: p.sign_font,
      });
      const mat = new THREE.MeshStandardMaterial({
        color: tex ? "#ffffff" : "#efe2c8",
        map: tex ?? null,
        roughness: p.style === "lit_box" ? 0.45 : 0.8,
        metalness: 0.02,
        emissive: p.style === "lit_box" ? "#f0dfb8" : "#000000",
        emissiveIntensity: p.style === "lit_box" ? 0.35 : 0,
      });
      const geo = new THREE.PlaneGeometry(p.width, p.height);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.name = `sign:${p.id}`;
      mesh.position.set(p.x, 3.45, p.z);
      mesh.rotation.y = p.yaw;
      root.add(mesh);
      this.disposables.push({ geo, mat, tex: tex ?? undefined });
    }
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

  /** Snap signs to terrain once the chunk collider is available. */
  sync(heightAt: (x: number, z: number) => number | null): void {
    for (const root of this.group.children as THREE.Group[]) {
      for (const child of root.children) {
        const h = heightAt(child.position.x, child.position.z);
        if (h !== null && Number.isFinite(h)) child.position.y = h + 3.35;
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
