/** Unobtrusive top-left mini map rendered from the build's raster tiles
 * (manifest.minimap). North-up, player-centred with a heading arrow and a
 * fixed cardinal badge. Pure helpers are exported for headless tests. */

import type { CityPack, Manifest } from "./city-pack";

export interface MinimapTarget {
  x: number;
  z: number;
  /** Heading direction in world XZ (does not need to be normalised). */
  dirX: number;
  dirZ: number;
  /** Current ground speed in m/s (chooses zoom). */
  speed: number;
}

export interface MinimapTile {
  zoom: number;
  tx: number;
  ty: number;
  /** Canvas pixel position of the tile's top-left corner. */
  px: number;
  py: number;
}

export interface MinimapHandle {
  update(): void;
  dispose(): void;
}

export const MINIMAP_SIZE = 256; // canvas pixels; tile images are 256 px too
const TILE_PX = 256;

/** Pick the tile zoom/mpp pair closest to a desired view scale. On foot
 * show a tight 128 m window; at driving speed zoom out to a wider view. */
export function selectMinimapZoom(
  speed: number,
  zooms: readonly number[],
  mpp: readonly number[],
): { zoom: number; mpp: number } {
  if (!zooms.length || zooms.length !== mpp.length) return { zoom: 0, mpp: 1 };
  const s = Number.isFinite(speed) ? Math.max(0, speed) : 0;
  const desired = s > 9 ? 2.0 : 0.5;
  let best = 0;
  let bestDiff = Infinity;
  for (let i = 0; i < mpp.length; i++) {
    const diff = Math.abs(mpp[i]! - desired);
    if (diff < bestDiff) {
      bestDiff = diff;
      best = i;
    }
  }
  return { zoom: zooms[best]!, mpp: mpp[best]! };
}

/** Visible tiles around a centre point at the given metres-per-pixel. */
export function minimapVisibleTiles(
  centerX: number,
  centerZ: number,
  mpp: number,
  size = MINIMAP_SIZE,
): MinimapTile[] {
  if (!(mpp > 0) || !Number.isFinite(centerX) || !Number.isFinite(centerZ)) {
    return [];
  }
  const tileWorld = TILE_PX * mpp;
  const half = size / 2;
  const minWx = centerX - half * mpp;
  const maxWx = centerX + half * mpp;
  const minWz = centerZ - half * mpp;
  const maxWz = centerZ + half * mpp;
  const tx0 = Math.floor(minWx / tileWorld);
  const tx1 = Math.floor(maxWx / tileWorld);
  const ty0 = Math.floor(minWz / tileWorld);
  const ty1 = Math.floor(maxWz / tileWorld);
  const out: MinimapTile[] = [];
  for (let ty = ty0; ty <= ty1; ty++) {
    for (let tx = tx0; tx <= tx1; tx++) {
      out.push({
        zoom: -1,
        tx,
        ty,
        px: tx * TILE_PX - centerX / mpp + half,
        py: ty * TILE_PX - centerZ / mpp + half,
      });
    }
  }
  return out;
}

/** Clockwise rotation (radians) that points a north-up arrow along dir. */
export function minimapArrowAngle(dirX: number, dirZ: number): number {
  if (!Number.isFinite(dirX) || !Number.isFinite(dirZ)) return 0;
  if (dirX === 0 && dirZ === 0) return 0;
  return Math.atan2(dirX, -dirZ);
}

export function installMinimap(opts: {
  pack: CityPack;
  target: () => MinimapTarget | null;
  /** Optional visibility gate (e.g. hide during shot mode). */
  visible?: () => boolean;
  /** Current street/location label drawn inside the map. */
  streetName?: () => string | null;
}): MinimapHandle {
  const block = opts.pack.manifest.minimap;
  if (!block || !block.zooms?.length || !block.metersPerPixel?.length) {
    return { update() {}, dispose() {} };
  }
  return buildMinimap(opts, block);
}

function buildMinimap(
  opts: {
    pack: CityPack;
    target: () => MinimapTarget | null;
    visible?: () => boolean;
    streetName?: () => string | null;
  },
  block: NonNullable<Manifest["minimap"]>,
): MinimapHandle {
  const wrap = document.createElement("div");
  wrap.id = "minimap";
  wrap.style.cssText =
    "position:fixed;left:max(10px,env(safe-area-inset-left));" +
    "top:max(10px,env(safe-area-inset-top));" +
    "width:clamp(108px,23vw,140px);aspect-ratio:1;border-radius:12px;" +
    "overflow:hidden;border:1px solid rgba(255,255,255,0.34);" +
    "box-shadow:0 2px 9px rgba(0,0,0,0.14);" +
    "background:rgba(233,228,216,0.10);backdrop-filter:blur(1.5px);" +
    "z-index:38;pointer-events:none;user-select:none;";
  wrap.setAttribute("aria-label", "Mini map");
  const canvas = document.createElement("canvas");
  canvas.width = MINIMAP_SIZE;
  canvas.height = MINIMAP_SIZE;
  canvas.style.cssText = "width:100%;height:100%;display:block;";
  wrap.appendChild(canvas);
  document.body.appendChild(wrap);

  const ctx = canvas.getContext("2d");
  const base = document.createElement("canvas");
  base.width = MINIMAP_SIZE;
  base.height = MINIMAP_SIZE;
  const bctx = base.getContext("2d");
  const images = new Map<string, HTMLImageElement>();

  const tileUrl = (zoom: number, tx: number, ty: number): string =>
    opts.pack.file(
      block.tiles
        .replace("{z}", String(zoom))
        .replace("{x}", String(tx))
        .replace("{y}", String(ty)),
    );

  const getTile = (
    zoom: number, tx: number, ty: number,
    onLoad: () => void,
  ): HTMLImageElement | null => {
    const key = `${zoom}/${tx}_${ty}`;
    let img = images.get(key);
    if (!img) {
      img = new Image();
      img.decoding = "async";
      img.onload = () => { img!.dataset.loaded = "1"; onLoad(); };
      img.src = tileUrl(zoom, tx, ty);
      images.set(key, img);
    }
    return img.dataset.loaded === "1" ? img : null;
  };

  let lastZoom = -1;
  let lastCx = Number.NaN;
  let lastCz = Number.NaN;
  let lastDraw = 0;
  let baseDirty = true;
  let disposed = false;

  const renderBase = (x: number, z: number, zoom: number, mpp: number) => {
    if (!bctx) return;
    bctx.clearRect(0, 0, MINIMAP_SIZE, MINIMAP_SIZE);
    bctx.fillStyle = "rgba(233,228,216,0.12)";
    bctx.fillRect(0, 0, MINIMAP_SIZE, MINIMAP_SIZE);
    const tiles = minimapVisibleTiles(x, z, mpp);
    let missing = false;
    bctx.globalAlpha = 0.60;
    for (const tile of tiles) {
      const img = getTile(zoom, tile.tx, tile.ty, () => { baseDirty = true; });
      if (img) bctx.drawImage(img, tile.px, tile.py, TILE_PX, TILE_PX);
      else missing = true;
    }
    bctx.globalAlpha = 1;
    lastZoom = zoom;
    lastCx = x;
    lastCz = z;
    baseDirty = missing;
  };

  const drawArrow = (dirXNow: number, dirZNow: number) => {
    if (!ctx) return;
    // Current location marker, drawn directly into the map canvas.
    const angle = minimapArrowAngle(dirXNow, dirZNow);
    ctx.save();
    ctx.translate(MINIMAP_SIZE / 2, MINIMAP_SIZE / 2);
    ctx.beginPath();
    ctx.arc(0, 0, 13, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(255,255,255,0.72)";
    ctx.fill();
    ctx.rotate(angle);
    ctx.beginPath();
    ctx.moveTo(0, -17);
    ctx.lineTo(11, 13);
    ctx.lineTo(0, 7);
    ctx.lineTo(-11, 13);
    ctx.closePath();
    ctx.fillStyle = "#d13b32";
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 2.5;
    ctx.lineJoin = "round";
    ctx.fill();
    ctx.stroke();
    ctx.restore();
    const label = opts.streetName?.()?.trim() ?? "";
    if (label) {
      ctx.save();
      ctx.font = "600 19px system-ui, sans-serif";
      const maxW = MINIMAP_SIZE - 28;
      let text = label;
      if (ctx.measureText(text).width > maxW) {
        while (text.length > 2 && ctx.measureText(text + "…").width > maxW) {
          text = text.slice(0, -1);
        }
        text += "…";
      }
      const tw = Math.min(maxW, ctx.measureText(text).width);
      const bw = tw + 20;
      const bx = (MINIMAP_SIZE - bw) / 2;
      const by = MINIMAP_SIZE - 42;
      ctx.fillStyle = "rgba(16,22,28,0.55)";
      ctx.beginPath();
      if (typeof ctx.roundRect === "function") {
        ctx.roundRect(bx, by, bw, 30, 15);
        ctx.fill();
      } else {
        ctx.fillRect(bx, by, bw, 30);
      }
      ctx.fillStyle = "rgba(255,255,255,0.96)";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(text, MINIMAP_SIZE / 2, by + 16);
      ctx.restore();
    }
    // Cardinal north badge, also part of the map itself.
    ctx.save();
    ctx.translate(MINIMAP_SIZE - 28, 28);
    ctx.beginPath();
    ctx.arc(0, 0, 20, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(255,255,255,0.82)";
    ctx.fill();
    ctx.strokeStyle = "rgba(198,55,47,0.85)";
    ctx.lineWidth = 2.5;
    ctx.stroke();
    ctx.fillStyle = "#c6372f";
    ctx.font = "800 24px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("N", 0, 1);
    ctx.restore();
  };

  return {
    update() {
      if (disposed || !ctx) return;
      const on = opts.visible ? opts.visible() : true;
      wrap.style.display = on ? "block" : "none";
      if (!on) return;
      const target = opts.target();
      if (!target) return;
      const now = performance.now();
      const { zoom, mpp } = selectMinimapZoom(
        target.speed, block.zooms, block.metersPerPixel,
      );
      const moved = Math.abs(target.x - lastCx) + Math.abs(target.z - lastCz) > 0.5;
      const zoomChanged = zoom !== lastZoom;
      if (zoomChanged || moved || (baseDirty && now - lastDraw >= 100)) {
        renderBase(target.x, target.z, zoom, mpp);
        lastDraw = now;
      }
      if (!ctx) return;
      ctx.clearRect(0, 0, MINIMAP_SIZE, MINIMAP_SIZE);
      ctx.drawImage(base, 0, 0);
      drawArrow(target.dirX, target.dirZ);
    },
    dispose() {
      disposed = true;
      wrap.remove();
      images.clear();
    },
  };
}
