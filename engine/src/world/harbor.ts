/** Data-driven harbor vessels and jetties. All placement, sizes and colours
 * come from content/harbor.json, so this stays generic across city packs.
 * Meshes are low-poly procedural primitives with no external textures. */


export type VesselKind =
  | "ferry"
  | "steamboat"
  | "police"
  | "sailboat"
  | "motorboat";

export interface VesselColors {
  hull: string;
  deck: string;
  cabin: string;
  trim: string;
  windows: string;
  funnel: string;
  funnelBand: string;
  sail: string;
  accent: string;
}

export interface VesselMotion {
  kind: "static" | "loop";
  path?: [number, number][];
  speedMps: number;
  bobM: number;
  periodS: number;
  heelDeg: number;
  phase: number;
}

export interface VesselSpec {
  id: string;
  name?: string;
  label?: string;
  kind: VesselKind;
  pos: [number, number];
  headingDeg: number;
  lengthM: number;
  beamM: number;
  rig?: "mast" | "sail";
  /** Optional GLB model under engine/assets/models/vessels (metres, bow +Z,
   * origin at design waterline). Falls back to the procedural mesh on load
   * failure. */
  model?: string;
  colors: VesselColors;
  motion: VesselMotion;
}

export interface JettySpec {
  id: string;
  name?: string;
  from: [number, number];
  to: [number, number];
  widthM: number;
  piles: boolean;
  lamps: boolean;
}

export interface HarborSpec {
  waterBody?: string;
  vessels: VesselSpec[];
  jetties: JettySpec[];
}

const KINDS = new Set<VesselKind>([
  "ferry", "steamboat", "police", "sailboat", "motorboat",
]);
const HEX = /^#[0-9a-fA-F]{6}$/;
const ID_RE = /^vessel_[a-z0-9_]+$/;
const JETTY_ID_RE = /^jetty_[a-z0-9_]+$/;
const MODEL_RE = /^models\/vessels\/[a-z0-9_]+\.glb$/;

const DEFAULTS: Record<VesselKind, VesselColors> = {
  ferry: {
    hull: "#f4f6f4", deck: "#7a5a3a", cabin: "#f6f7f5", trim: "#24558c",
    windows: "#203342", funnel: "#f0efe9", funnelBand: "#c33a2f",
    sail: "#ece8da", accent: "#d9b23c",
  },
  steamboat: {
    hull: "#f1eee2", deck: "#8a6541", cabin: "#f4f1e6", trim: "#355444",
    windows: "#22313a", funnel: "#1f1f1f", funnelBand: "#e8e3d2",
    sail: "#ece8da", accent: "#b13c2e",
  },
  police: {
    hull: "#1e3f73", deck: "#8f969d", cabin: "#f2f4f6", trim: "#1e3f73",
    windows: "#17222c", funnel: "#e9ecef", funnelBand: "#1e3f73",
    sail: "#ece8da", accent: "#2f7fe0",
  },
  sailboat: {
    hull: "#f1f1ed", deck: "#8a6a48", cabin: "#f1f1ed", trim: "#234b78",
    windows: "#1e2c38", funnel: "#e9ecef", funnelBand: "#234b78",
    sail: "#ece8da", accent: "#f1f1ed",
  },
  motorboat: {
    hull: "#e9ecef", deck: "#8a6a48", cabin: "#e9ecef", trim: "#2d6a9f",
    windows: "#1e2c38", funnel: "#e9ecef", funnelBand: "#2d6a9f",
    sail: "#ece8da", accent: "#2d6a9f",
  },
};

function num(v: unknown, fallback: number, min: number, max: number): number {
  if (typeof v !== "number" || !Number.isFinite(v)) return fallback;
  return Math.max(min, Math.min(max, v));
}
function point(v: unknown): [number, number] | null {
  if (!Array.isArray(v) || v.length < 2) return null;
  const x = Number(v[0]);
  const z = Number(v[1]);
  if (!Number.isFinite(x) || !Number.isFinite(z)) return null;
  return [x, z];
}
function color(v: unknown, fallback: string): string {
  return typeof v === "string" && HEX.test(v) ? v : fallback;
}

function parseColors(raw: unknown, kind: VesselKind): VesselColors {
  const d = DEFAULTS[kind];
  const c = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  return {
    hull: color(c.hull, d.hull),
    deck: color(c.deck, d.deck),
    cabin: color(c.cabin, d.cabin),
    trim: color(c.trim, d.trim),
    windows: color(c.windows, d.windows),
    funnel: color(c.funnel, d.funnel),
    funnelBand: color(c.funnelBand, d.funnelBand),
    sail: color(c.sail, d.sail),
    accent: color(c.accent, d.accent),
  };
}

function parseMotion(raw: unknown): VesselMotion {
  const m = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const kind = m.kind === "loop" ? "loop" : "static";
  const path: [number, number][] = [];
  if (Array.isArray(m.path)) {
    for (const p of m.path) {
      const pt = point(p);
      if (!pt) return { kind: "static", speedMps: 0, bobM: 0.03, periodS: 4, heelDeg: 0, phase: 0 };
      path.push(pt);
    }
  }
  if (kind === "loop" && path.length < 3) {
    return { kind: "static", speedMps: 0, bobM: 0.03, periodS: 4, heelDeg: 0, phase: 0 };
  }
  return {
    kind,
    path: kind === "loop" ? path : undefined,
    speedMps: num(m.speed_mps, 2, 0.1, 12),
    bobM: num(m.bob_m, 0.03, 0, 0.5),
    periodS: num(m.period_s, 4, 0.5, 20),
    heelDeg: num(m.heel_deg, 0, 0, 25),
    phase: num(m.phase, 0, -1000, 1000),
  };
}

/** Parse content/harbor.json, dropping malformed records instead of failing. */
export function parseHarbor(raw: unknown): HarborSpec {
  const src = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const vessels: VesselSpec[] = [];
  if (Array.isArray(src.vessels)) {
    for (const item of src.vessels) {
      if (!item || typeof item !== "object") continue;
      const v = item as Record<string, unknown>;
      const id = typeof v.id === "string" && ID_RE.test(v.id) ? v.id : null;
      const kind = typeof v.kind === "string" && KINDS.has(v.kind as VesselKind)
        ? (v.kind as VesselKind)
        : null;
      const pos = point(v.pos);
      if (!id || !kind || !pos) continue;
      const lengthM = num(v.length_m, 6, 2.5, 60);
      const beamM = num(v.beam_m, Math.min(3, lengthM * 0.4), 1.1, 14);
      const headingDeg = ((num(v.heading_deg, 0, -3600, 3600) % 360) + 360) % 360;
      const model = typeof v.model === "string" && MODEL_RE.test(v.model)
        ? v.model
        : undefined;
      vessels.push({
        id,
        name: typeof v.name === "string" ? v.name.slice(0, 64) : undefined,
        label: typeof v.label === "string" ? v.label.slice(0, 28) : undefined,
        kind,
        pos,
        headingDeg,
        lengthM,
        beamM,
        rig: v.rig === "sail" || v.rig === "mast" ? v.rig : undefined,
        model,
        colors: parseColors(v.colors, kind),
        motion: parseMotion(v.motion),
      });
    }
  }
  const jetties: JettySpec[] = [];
  if (Array.isArray(src.jetties)) {
    for (const item of src.jetties) {
      if (!item || typeof item !== "object") continue;
      const j = item as Record<string, unknown>;
      const id = typeof j.id === "string" && JETTY_ID_RE.test(j.id) ? j.id : null;
      const from = point(j.from);
      const to = point(j.to);
      if (!id || !from || !to) continue;
      if (Math.hypot(to[0] - from[0], to[1] - from[1]) < 1.5) continue;
      jetties.push({
        id,
        name: typeof j.name === "string" ? j.name.slice(0, 64) : undefined,
        from,
        to,
        widthM: num(j.width_m, 2, 1, 8),
        piles: j.piles !== false,
        lamps: j.lamps === true,
      });
    }
  }
  return {
    waterBody: typeof src.water_body === "string" ? src.water_body : undefined,
    vessels,
    jetties,
  };
}

export interface VesselPose {
  x: number;
  z: number;
  headingRad: number;
}

/** Position and heading of a vessel at time `t` (seconds). */
export function vesselPoseAt(v: VesselSpec, t: number): VesselPose {
  const motion = v.motion;
  if (motion.kind === "loop" && motion.path && motion.path.length >= 3) {
    const pts = motion.path;
    const segLen: number[] = [];
    let total = 0;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i]!;
      const b = pts[(i + 1) % pts.length]!;
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      segLen.push(len);
      total += len;
    }
    if (total > 1e-3) {
      let s = (motion.speedMps * Math.max(0, t) + motion.phase * 10) % total;
      if (s < 0) s += total;
      for (let i = 0; i < pts.length; i++) {
        const len = segLen[i]!;
        if (s <= len || i === pts.length - 1) {
          const a = pts[i]!;
          const b = pts[(i + 1) % pts.length]!;
          const u = len > 1e-6 ? Math.min(1, s / len) : 0;
          return {
            x: a[0] + (b[0] - a[0]) * u,
            z: a[1] + (b[1] - a[1]) * u,
            headingRad: Math.atan2(b[0] - a[0], b[1] - a[1]),
          };
        }
        s -= len;
      }
    }
  }
  return {
    x: v.pos[0],
    z: v.pos[1],
    headingRad: (v.headingDeg * Math.PI) / 180,
  };
}
