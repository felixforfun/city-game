/** Business sign style specifications (ER-003 fascia, ER-012 hanging,
 * ER-025 menu_case). Dimensions are metres in the wall frame: local +Z is
 * the outward wall normal, local +X runs along the wall. */

export type SignStyle = "painted_board" | "hanging_shingle" | "lit_box" | "fascia" | "hanging" | "menu_case";

export interface SignStyleSpec {
  style: SignStyle;
  /** Default board height (metres). */
  height: number;
  /** Mounting height above ground (centre for wall boards, centre for cases). */
  mountY: number;
  /** Outward offset from the wall plane. */
  wallOffset: number;
  minWidth: number;
  maxWidth: number;
  minMountY?: number;
  maxMountY?: number;
  doubleSided?: boolean;
}

export const SIGN_STYLE_IDS: readonly SignStyle[] = [
  "painted_board", "hanging_shingle", "lit_box", "fascia", "hanging", "menu_case",
];

export const SIGN_STYLES: Record<SignStyle, SignStyleSpec> = {
  painted_board: { style: "painted_board", height: 0.58, mountY: 3.35, wallOffset: 0.2, minWidth: 1.1, maxWidth: 3.6 },
  hanging_shingle: { style: "hanging_shingle", height: 0.58, mountY: 3.35, wallOffset: 0.2, minWidth: 1.1, maxWidth: 3.6 },
  lit_box: { style: "lit_box", height: 0.58, mountY: 3.35, wallOffset: 0.2, minWidth: 1.1, maxWidth: 3.6 },
  fascia: { style: "fascia", height: 0.65, mountY: 2.95, wallOffset: 0.06, minWidth: 1.1, maxWidth: 4.2 },
  hanging: {
    style: "hanging", height: 0.58, mountY: 3.2, wallOffset: 0.14,
    minWidth: 0.5, maxWidth: 0.8, doubleSided: true,
  },
  menu_case: { style: "menu_case", height: 0.8, mountY: 1.55, wallOffset: 0.05, minWidth: 0.5, maxWidth: 0.5, minMountY: 1.4, maxMountY: 1.7 },
};

export const HANGING_CLEARANCE_MIN = 2.4;
export const HANGING_PROJECTION_MIN = 0.5;
export const HANGING_PROJECTION_MAX = 0.8;

export function isSignStyle(value: unknown): value is SignStyle {
  return typeof value === "string" && (SIGN_STYLE_IDS as readonly string[]).includes(value);
}

/** Clamp a menu-case mounting height into the required 1.4-1.7 m band. */
export function clampMenuCaseMountY(y: number): number {
  return Math.max(1.4, Math.min(1.7, y));
}

/** Clamp a fascia board to the available bay width (leaving small margins). */
export function clampFasciaWidth(requested: number, wallLength: number): number {
  const maxBay = Math.max(0.6, wallLength - 0.3);
  return Math.max(0.6, Math.min(requested, maxBay));
}
