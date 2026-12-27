/** Data-driven lively hotspots: extra crowd density, street performers and
 * ambience proximity. Generic over city content; no city identifiers. */

export type PerformerKind = "living_statue" | "musician" | "painter";
export type PerformerProp = "none" | "plinth" | "guitar" | "easel" | "violin";

export interface PerformerSpec {
  id: string;
  kind: PerformerKind;
  x: number;
  z: number;
  heading: number;
  prop: PerformerProp;
}

export interface LivelinessHotspot {
  id: string;
  label?: string;
  x: number;
  z: number;
  radius: number;
  crowd: number;
  ambience?: "harbor" | "square" | "park";
  performers: PerformerSpec[];
}

const KINDS = new Set<PerformerKind>(["living_statue", "musician", "painter"]);
const PROPS = new Set<PerformerProp>(["none", "plinth", "guitar", "easel", "violin"]);

function finite(v: unknown): v is number {
  return typeof v === "number" && Number.isFinite(v);
}

/** Parse raw content/liveliness.json into validated hotspots. Invalid
 * records are dropped rather than throwing so a partial file still works. */
export function parseLiveliness(raw: unknown): LivelinessHotspot[] {
  const doc = raw as { hotspots?: unknown } | null | undefined;
  if (!doc || !Array.isArray(doc.hotspots)) return [];
  const out: LivelinessHotspot[] = [];
  for (const item of doc.hotspots) {
    if (!item || typeof item !== "object") continue;
    const h = item as Record<string, unknown>;
    if (typeof h.id !== "string") continue;
    if (!Array.isArray(h.pos) || !finite(h.pos[0]) || !finite(h.pos[1])) continue;
    if (!finite(h.radius_m) || h.radius_m <= 0) continue;
    const crowd = finite(h.crowd) ? Math.max(0, Math.round(h.crowd)) : 0;
    const performers: PerformerSpec[] = [];
    if (Array.isArray(h.performers)) {
      for (const pitem of h.performers) {
        if (!pitem || typeof pitem !== "object") continue;
        const p = pitem as Record<string, unknown>;
        if (typeof p.id !== "string" || !KINDS.has(p.kind as PerformerKind)) continue;
        if (!Array.isArray(p.pos) || !finite(p.pos[0]) || !finite(p.pos[1])) continue;
        const headingDeg = finite(p.heading_deg) ? p.heading_deg : 0;
        const prop = PROPS.has(p.prop as PerformerProp)
          ? (p.prop as PerformerProp)
          : "none";
        performers.push({
          id: p.id,
          kind: p.kind as PerformerKind,
          x: p.pos[0],
          z: p.pos[1],
          heading: (headingDeg * Math.PI) / 180,
          prop,
        });
      }
    }
    out.push({
      id: h.id,
      label: typeof h.label === "string" ? h.label : undefined,
      x: h.pos[0],
      z: h.pos[1],
      radius: h.radius_m,
      crowd,
      ambience:
        h.ambience === "harbor" || h.ambience === "square" || h.ambience === "park"
          ? h.ambience
          : undefined,
      performers,
    });
  }
  return out;
}

/** 0..1 proximity to the nearest hotspot's lively core; drives ambience fade. */
export function livelinessAt(
  hotspots: readonly LivelinessHotspot[],
  x: number,
  z: number,
): number {
  let best = 0;
  for (const h of hotspots) {
    const d = Math.hypot(x - h.x, z - h.z);
    const edge = h.radius * 1.35;
    if (d >= edge) continue;
    const inside = 1 - Math.max(0, d - h.radius * 0.35) / edge;
    const factor = Math.max(0, Math.min(1, inside));
    if (factor > best) best = factor;
  }
  return best;
}
