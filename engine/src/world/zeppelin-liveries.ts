/** Procedural Zeppelin NT liveries painted on a 1024x512 hull canvas.
 *
 * Hull UV mapping (see hullGeometry): u runs tail 0 -> nose 1; canvas y=256
 * is the hull top, y=128 / y=384 are the -X / +X sides, y=0/512 the bottom.
 * The researched upper-hull livery stays in place; a second set of sponsor
 * lettering is painted on the lower flanks (y~64 / y~448) so the branding is
 * readable from the ground looking up at the airships.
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

const TEXTURE_W = 1024;
const TEXTURE_H = 512;

/** Lower-flank canvas rows: +X side (mirrored) and -X side. */
const LOWER_FLANK: ReadonlyArray<readonly [cy: number, mirror: boolean]> = [
  [448, true],
  [64, false],
];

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
  // Lower-flank repeat for ground-level readability: blue lettering on the
  // white lower hull, badge before the nose cap, roundel on the blue nose.
  for (const [cy, mirror] of LOWER_FLANK) {
    mirroredText(g, registration, 160, cy, "700 26px system-ui, sans-serif",
      livery.primary, mirror);
    mirroredText(g, livery.slogan, 500, cy, "700 32px system-ui, sans-serif",
      livery.primary, mirror);
    g.save();
    g.translate(810, cy);
    if (mirror) g.scale(-1, 1);
    g.fillStyle = livery.badge;
    g.fillRect(-60, -21, 120, 42);
    g.font = "800 28px system-ui, sans-serif";
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillStyle = "#ffffff";
    g.fillText(livery.badgeText, 0, 2);
    g.restore();
    // Keep the lower roundel clear of the upper one (centres 83 px apart
    // would overlap at the equator); push it toward the belly.
    const roundelY = cy + (cy > 256 ? 14 : -14);
    g.save();
    g.translate(944, roundelY);
    if (mirror) g.scale(-1, 1);
    g.strokeStyle = "#ffffff";
    g.lineWidth = 7;
    g.beginPath();
    g.arc(0, 0, 30, 0, Math.PI * 2);
    g.stroke();
    g.font = "800 28px system-ui, sans-serif";
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillStyle = "#ffffff";
    g.fillText(livery.roundelText, 0, 2);
    g.restore();
  }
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
  // Lower-flank repeat for ground-level readability: a gold-trimmed blue
  // band with the gold Goodyear lettering and wing-foot emblem.
  for (const [cy, mirror] of LOWER_FLANK) {
    mirroredText(g, registration, 160, cy, "700 26px system-ui, sans-serif",
      livery.primary, mirror);
    g.fillStyle = livery.primary;
    g.fillRect(240, cy - 32, 640, 64);
    g.fillStyle = livery.accent;
    g.fillRect(240, cy - 32, 640, 4);
    g.fillRect(240, cy + 28, 640, 4);
    mirroredText(g, "GOOD", 420, cy, "italic 800 46px system-ui, sans-serif",
      livery.accent, mirror);
    mirroredText(g, "YEAR", 720, cy, "italic 800 46px system-ui, sans-serif",
      livery.accent, mirror);
    paintWingfoot(g, 565, cy - 2, livery.accent, mirror);
  }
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
