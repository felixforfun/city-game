/** A2.4 facade style catalog: generic styles with the window-grid
 * parameters used by the facade material and atlas painter. */

export interface FacadeStyle {
  id: string;
  /** Floor-to-floor height, metres. */
  floorHeight: number;
  /** Bay (window axis) width, metres. */
  bayWidth: number;
  /** Window size as a fraction of the bay/floor cell. */
  windowW: number;
  windowH: number;
  /** Ground floor: shopfront when true, plain door otherwise. */
  shopfront: boolean;
  shutters: boolean;
  /** Frame / joinery colour. */
  frame: string;
  /** Typical wall tint hint (identity.json overrides later, B4). */
  tint: string;
}

export const FACADE_STYLES: FacadeStyle[] = [
  { id: "plaster_old_town",  floorHeight: 3.2, bayWidth: 2.2, windowW: 0.55, windowH: 0.6,  shopfront: true,  shutters: true,  frame: "#4a3826", tint: "#e8dcc8" },
  { id: "gruenderzeit_stone", floorHeight: 3.6, bayWidth: 2.6, windowW: 0.5,  windowH: 0.62, shopfront: true,  shutters: false, frame: "#3a3630", tint: "#d8cbb0" },
  { id: "timber_frame",      floorHeight: 3.0, bayWidth: 2.4, windowW: 0.5,  windowH: 0.55, shopfront: false, shutters: true,  frame: "#5a4326", tint: "#efe6d4" },
  { id: "modern_render",     floorHeight: 3.0, bayWidth: 3.0, windowW: 0.6,  windowH: 0.65, shopfront: false, shutters: false, frame: "#2e2e2e", tint: "#e4e4e0" },
  { id: "postwar_block",     floorHeight: 2.8, bayWidth: 2.8, windowW: 0.66, windowH: 0.6,  shopfront: false, shutters: false, frame: "#3a3a3a", tint: "#cfc9bd" },
  { id: "brick_industrial",  floorHeight: 4.2, bayWidth: 3.2, windowW: 0.45, windowH: 0.55, shopfront: true,  shutters: false, frame: "#2f2a24", tint: "#b0765a" },
  { id: "villa",             floorHeight: 3.4, bayWidth: 3.4, windowW: 0.42, windowH: 0.5,  shopfront: false, shutters: true,  frame: "#f2efe8", tint: "#f0e8d8" },
  { id: "glass_office",      floorHeight: 3.6, bayWidth: 3.0, windowW: 0.82, windowH: 0.78, shopfront: true,  shutters: false, frame: "#23282c", tint: "#c8d4dc" },
];

/** Atlas variant rows: window / shopfront / door / ER-009 shopfront
 * display variants (wide display, door+sidelight, transom). */
export const FACADE_VARIANTS = [
  "window", "shopfront", "door",
  "shop_wide", "shop_door_sidelight", "shop_transom",
] as const;
export const FACADE_VARIANT_ROW: Record<(typeof FACADE_VARIANTS)[number], number> =
  { window: 0, shopfront: 1, door: 2, shop_wide: 3, shop_door_sidelight: 4, shop_transom: 5 };
export const FACADE_VARIANT_ROWS = FACADE_VARIANTS.length;
/** Fractional _style encoding (style + 0.1/0.2/0.3) for shop POIs. */
export const SHOPFRONT_STYLE_FRACTIONS = [0.1, 0.2, 0.3] as const;
export const SHOPFRONT_VARIANT_ROW: Record<number, number> = { 0: 1, 1: 3, 2: 4, 3: 5 };
