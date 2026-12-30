/** A2.4 facade atlas: one cell texture per (style, variant), painted on
 * a canvas at load. Transparent background = wall shows through (the
 * vertex tint); opaque pixels are window/frame/shutter/door paint.
 * Glass pixels get alpha exactly 1 so the shader can use them for the
 * night lit-window mask. */

import {
  FACADE_STYLES,
  FACADE_VARIANTS,
  FACADE_VARIANT_ROW,
} from "./facade-styles";
import { seeded } from "../core/helpers";

export const FACADE_CELL_PX = 128;

type Ctx = CanvasRenderingContext2D;

/** Cell uv origin: (style, variant) -> [col, row] in the atlas grid. */
export function facadeCellOrigin(styleIdx: number, variant: number): [number, number] {
  return [((styleIdx % 8) + 8) % 8, variant];
}

function rgba(ctx: Ctx, hex: string, alpha = 1): string {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return `rgba(${r},${g},${b},${alpha})`;
}

function windowCell(
  ctx: Ctx,
  ox: number,
  oy: number,
  s: number,
  styleIdx: number,
): void {
  const style = FACADE_STYLES[styleIdx] ?? FACADE_STYLES[0]!;
  const wx0 = ox + (s * (1 - style.windowW)) / 2;
  const wx1 = ox + (s * (1 + style.windowW)) / 2;
  const wy0 = oy + (s * (1 - style.windowH)) / 2;
  const wy1 = oy + (s * (1 + style.windowH)) / 2;

  if (style.shutters) {
    const sw = s * 0.14;
    for (const sx of [wx0 - sw * 1.15, wx1 + sw * 0.15]) {
      ctx.fillStyle = rgba(ctx, style.tint, 0.85);
      ctx.fillRect(sx, wy0, sw, wy1 - wy0);
      ctx.fillStyle = rgba(ctx, style.frame, 0.85);
      for (let y = wy0; y < wy1; y += s * 0.05) {
        ctx.fillRect(sx, y, sw, 1.5);
      }
    }
  }

  // frame
  ctx.fillStyle = rgba(ctx, style.frame, 0.85);
  ctx.fillRect(wx0, wy0, wx1 - wx0, wy1 - wy0);
  // glass (alpha exactly 1 -> night lit mask)
  const inset = s * 0.06;
  ctx.fillStyle = "#5b7d9a"; // glass alpha 1
  ctx.fillRect(wx0 + inset, wy0 + inset,
    (wx1 - wx0) - 2 * inset, (wy1 - wy0) - 2 * inset);
  // glazing bars
  ctx.fillStyle = rgba(ctx, style.frame, 0.85);
  ctx.fillRect((wx0 + wx1) / 2 - 1, wy0 + inset, 2, (wy1 - wy0) - 2 * inset);
  // sill
  ctx.fillStyle = rgba(ctx, style.frame, 0.85);
  ctx.fillRect(wx0 - inset, wy1, (wx1 - wx0) + 2 * inset, s * 0.05);
}

function shopfrontCell(
  ctx: Ctx,
  ox: number,
  oy: number,
  s: number,
  styleIdx: number,
): void {
  const style = FACADE_STYLES[styleIdx] ?? FACADE_STYLES[0]!;
  const wx0 = ox + s * 0.08;
  const wx1 = ox + s * 0.92;
  const wy0 = oy + s * 0.12;
  const wy1 = oy + s * 0.86;
  // glazing (alpha 1 -> can light up at night)
  ctx.fillStyle = "#4a6a86";
  ctx.fillRect(wx0, wy0, wx1 - wx0, wy1 - wy0);
  // mullions
  ctx.fillStyle = rgba(ctx, style.frame, 0.85);
  for (let i = 1; i < 3; i++) {
    ctx.fillRect(wx0 + ((wx1 - wx0) * i) / 3 - 1.5, wy0, 3, wy1 - wy0);
  }
  // door leaf on the right third
  const dx = wx0 + ((wx1 - wx0) * 2) / 3;
  ctx.fillStyle = rgba(ctx, style.frame, 0.85);
  ctx.fillRect(dx, wy0 + s * 0.05, (wx1 - dx) / 2, wy1 - wy0 - s * 0.05);
  // awning band
  ctx.fillStyle = rgba(ctx, style.frame, 0.85);
  ctx.fillRect(wx0 - s * 0.03, wy0 - s * 0.07, (wx1 - wx0) + s * 0.06, s * 0.05);
}

function doorCell(
  ctx: Ctx,
  ox: number,
  oy: number,
  s: number,
  styleIdx: number,
): void {
  const style = FACADE_STYLES[styleIdx] ?? FACADE_STYLES[0]!;
  const dx0 = ox + s * 0.32;
  const dx1 = ox + s * 0.68;
  const dy0 = oy + s * 0.18;
  const dy1 = oy + s * 0.92;
  ctx.fillStyle = rgba(ctx, style.frame, 0.85);
  ctx.fillRect(dx0, dy0, dx1 - dx0, dy1 - dy0);
  // panel lines + handle
  ctx.strokeStyle = rgba(ctx, style.tint, 0.85);
  ctx.lineWidth = 2;
  for (let i = 1; i < 3; i++) {
    ctx.beginPath();
    ctx.moveTo(dx0 + ((dx1 - dx0) * i) / 3, dy0 + s * 0.04);
    ctx.lineTo(dx0 + ((dx1 - dx0) * i) / 3, dy1 - s * 0.04);
    ctx.stroke();
  }
  const r = seeded(3, `door${styleIdx}`);
  ctx.fillStyle = rgba(ctx, style.tint, 0.9);
  ctx.fillRect(dx0 + (dx1 - dx0) * (0.15 + r() * 0.1), (dy0 + dy1) / 2, 4, 4);
}

function shopDisplayCell(
  ctx: Ctx, ox: number, oy: number, s: number, styleIdx: number, variant: number,
): void {
  const style = FACADE_STYLES[styleIdx] ?? FACADE_STYLES[0]!;
  const frame = rgba(ctx, style.frame, 0.9);
  const wx0 = ox + s * 0.06;
  const wx1 = ox + s * 0.94;
  const wy0 = oy + s * 0.12;
  const wy1 = oy + s * 0.90;
  // warm lit interior display glazing (alpha 1 for night mask)
  ctx.fillStyle = variant === 1 ? "#7f6a45" : "#6d5f48";
  ctx.fillRect(wx0, wy0, wx1 - wx0, wy1 - wy0);
  // display poster blocks / mannequin silhouettes
  ctx.fillStyle = "#c7a064";
  ctx.fillRect(wx0 + s * 0.05, wy0 + s * 0.18, s * 0.10, s * 0.44);
  ctx.fillStyle = "#3e3a34";
  if (variant !== 1) {
    ctx.fillRect(wx0 + s * 0.26, wy0 + s * 0.30, s * 0.09, s * 0.42);
    ctx.fillStyle = "#57506b";
    ctx.fillRect(wx0 + s * 0.40, wy0 + s * 0.24, s * 0.08, s * 0.48);
  }
  // mullions
  ctx.fillStyle = frame;
  if (variant === 0) {
    // wide display: two framing mullions at the sides
    ctx.fillRect(wx0, wy0, s * 0.035, wy1 - wy0);
    ctx.fillRect(wx1 - s * 0.035, wy0, s * 0.035, wy1 - wy0);
    ctx.fillRect(wx0, wy0, wx1 - wx0, s * 0.04);
  } else if (variant === 1) {
    // door + sidelight: glazing left, panel door right
    ctx.fillRect(wx0 + (wx1 - wx0) * 0.64, wy0, s * 0.04, wy1 - wy0);
    ctx.fillStyle = rgba(ctx, style.frame, 0.95);
    ctx.fillRect(wx0 + (wx1 - wx0) * 0.68, wy0 + s * 0.05,
      (wx1 - wx0) * 0.30, wy1 - wy0 - s * 0.05);
    ctx.fillStyle = "#6a5b46";
    ctx.fillRect(wx0 + (wx1 - wx0) * 0.72, wy0 + s * 0.10,
      (wx1 - wx0) * 0.22, (wy1 - wy0) * 0.55);
  } else {
    // transom: upper glazing band above door/display row
    ctx.fillRect(wx0, wy0 + s * 0.16, wx1 - wx0, s * 0.035);
    ctx.fillRect(wx0 + (wx1 - wx0) * 0.5, wy0, s * 0.035, wy1 - wy0);
    ctx.fillRect(wx0, wy0, wx1 - wx0, s * 0.04);
  }
  // awning/fascia band at top
  ctx.fillStyle = rgba(ctx, style.frame, 0.9);
  ctx.fillRect(wx0 - s * 0.02, wy0 - s * 0.075, (wx1 - wx0) + s * 0.04, s * 0.055);
  // sill
  ctx.fillStyle = frame;
  ctx.fillRect(wx0 - s * 0.02, wy1, (wx1 - wx0) + s * 0.04, s * 0.05);
}

/** Paint the whole facade atlas (8 styles × 6 variants) onto ctx. */
export function paintFacadeAtlas(ctx: Ctx): void {
  const s = FACADE_CELL_PX;
  FACADE_STYLES.forEach((_style, styleIdx) => {
    FACADE_VARIANTS.forEach((variant) => {
      const [col, row] = facadeCellOrigin(styleIdx, FACADE_VARIANT_ROW[variant]);
      const ox = col * s;
      const oy = row * s;
      if (variant === "window") windowCell(ctx, ox, oy, s, styleIdx);
      else if (variant === "shopfront") shopfrontCell(ctx, ox, oy, s, styleIdx);
      else if (variant === "door") doorCell(ctx, ox, oy, s, styleIdx);
      else shopDisplayCell(ctx, ox, oy, s, styleIdx, FACADE_VARIANT_ROW[variant] - 3);
    });
  });
}
