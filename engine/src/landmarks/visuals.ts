/** Data-driven landmark facade overrides. Landmark content carries optional
 * generic `visual` hints (wall tint, style, pattern, plinth, cornice); this
 * module matches each landmark's OSM ref to the build's building `bid`
 * through chunk metadata POIs. No city identifiers live in engine code. */

import type { CityPack } from "../world/city-pack";
import type { FacadeOverride } from "../world/facade-material";

export interface LandmarkVisualMeta {
  style?: number;
  wall?: string;
  pattern?: string;
  plinth?: string;
  plinth_height_m?: number;
  cornice?: string;
  trim?: string;
  windows?: boolean;
}

export interface LandmarkEntryMeta {
  id?: string;
  name?: string;
  ref?: { osm?: string; wikidata?: string };
  visual?: unknown;
}

export interface VisualMetaBuilding {
  id?: string;
  osm?: string;
  bid?: number;
  poi?: string;
  centroid?: [number, number];
  footprint?: string;
  height?: number;
}

export interface VisualMetaPoi {
  id?: string;
  osm?: string;
  pos?: number[];
}

export interface VisualChunkMeta {
  buildings?: VisualMetaBuilding[];
  pois?: VisualMetaPoi[];
}

const HEX = /^#[0-9a-fA-F]{6}$/;

function validHex(value: unknown): string | undefined {
  return typeof value === "string" && HEX.test(value) ? value : undefined;
}

/** Convert raw content visual hints to a strict shader override. */
export function parseLandmarkVisual(
  bid: number,
  raw: unknown,
): FacadeOverride | null {
  if (!Number.isFinite(bid) || !raw || typeof raw !== "object") return null;
  const v = raw as LandmarkVisualMeta;
  const wall = validHex(v.wall);
  if (!wall) return null;
  const style =
    typeof v.style === "number" && Number.isFinite(v.style)
      ? Math.max(0, Math.min(7, Math.round(v.style)))
      : undefined;
  const pattern =
    v.pattern === "fresco" || v.pattern === "ashlar" || v.pattern === "timber"
      ? v.pattern
      : undefined;
  const plinthHeight =
    typeof v.plinth_height_m === "number" && Number.isFinite(v.plinth_height_m)
      ? Math.max(0.2, Math.min(8, v.plinth_height_m))
      : undefined;
  return {
    bid,
    wall,
    style,
    pattern,
    plinth: validHex(v.plinth),
    plinthHeight,
    cornice: validHex(v.cornice),
    trim: validHex(v.trim),
    windows: v.windows === false ? false : undefined,
  };
}

/** Extract the exterior ring (x, z) pairs from a POLYGON WKT string. */
export function parseFootprintRing(
  wkt: string | undefined,
): Array<[number, number]> {
  if (!wkt || !wkt.startsWith("POLYGON")) return [];
  const start = wkt.indexOf("((");
  const end = wkt.indexOf("))", start + 2);
  if (start < 0 || end < 0) return [];
  const body = wkt.slice(start + 2, end);
  const out: Array<[number, number]> = [];
  for (const part of body.split(",")) {
    const m = part.trim().match(/^(-?[\d.]+)\s+(-?[\d.]+)$/);
    if (m) out.push([Number(m[1]), Number(m[2])]);
  }
  return out;
}

function pointInRing(x: number, z: number, ring: Array<[number, number]>): boolean {
  let inside = false;
  for (let i = 0; i < ring.length; i++) {
    const [ax, az] = ring[i]!;
    const [bx, bz] = ring[(i + 1) % ring.length]!;
    if ((az > z) !== (bz > z) &&
        x < ((bx - ax) * (z - az)) / (bz - az) + ax) inside = !inside;
  }
  return inside;
}

function ringDistance(x: number, z: number, ring: Array<[number, number]>): number {
  let best = Infinity;
  for (let i = 0; i < ring.length; i++) {
    const [ax, az] = ring[i]!;
    const [bx, bz] = ring[(i + 1) % ring.length]!;
    const dx = bx - ax;
    const dz = bz - az;
    const len = dx * dx + dz * dz;
    const t = len > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / len)) : 0;
    const d = Math.hypot(x - (ax + t * dx), z - (az + t * dz));
    if (d < best) best = d;
  }
  return best;
}

export interface LandmarkBuildingIndex {
  buildings: VisualMetaBuilding[];
  byOsm: Map<string, VisualMetaBuilding>;
  byId: Map<string, VisualMetaBuilding>;
  byPoiOsm: Map<string, VisualMetaBuilding>;
  poiByOsm: Map<string, VisualMetaPoi>;
}

/** Index chunk metadata buildings and POIs once for landmark matching. */
export function indexLandmarkBuildings(
  metas: readonly VisualChunkMeta[],
): LandmarkBuildingIndex {
  const index: LandmarkBuildingIndex = {
    buildings: [],
    byOsm: new Map(),
    byId: new Map(),
    byPoiOsm: new Map(),
    poiByOsm: new Map(),
  };
  for (const meta of metas) {
    const byPoi = new Map<string, VisualMetaBuilding>();
    for (const b of meta.buildings ?? []) {
      index.buildings.push(b);
      if (b.poi) byPoi.set(b.poi, b);
      if (b.id) index.byId.set(b.id, b);
      if (b.osm) index.byOsm.set(b.osm, b);
    }
    for (const p of meta.pois ?? []) {
      if (!p.id) continue;
      if (p.osm) index.poiByOsm.set(p.osm, p);
      const b = byPoi.get(p.id);
      if (b && p.osm) index.byPoiOsm.set(p.osm, b);
    }
  }
  return index;
}

/** Return the metadata POI position [x, z] for a standalone landmark node. */
export function findLandmarkPoiPosition(
  landmark: LandmarkEntryMeta,
  index: LandmarkBuildingIndex,
): [number, number] | null {
  const osm = landmark.ref?.osm;
  if (!osm) return null;
  const pos = index.poiByOsm.get(osm)?.pos;
  if (!Array.isArray(pos) || pos.length < 2) return null;
  const x = Number(pos[0]);
  const z = Number(pos[pos.length > 2 ? 2 : 1]);
  return Number.isFinite(x) && Number.isFinite(z) ? [x, z] : null;
}

/** Resolve a landmark to its building via direct OSM/id/POI link, then by
 * point-in-footprint for standalone POI nodes (e.g. entrance nodes). */
export function findLandmarkBuilding(
  landmark: LandmarkEntryMeta,
  index: LandmarkBuildingIndex,
): VisualMetaBuilding | undefined {
  const osm = landmark.ref?.osm;
  if (!osm) return undefined;
  const direct = index.byOsm.get(osm) ?? index.byId.get(osm) ??
    index.byPoiOsm.get(osm);
  if (direct) return direct;
  const pos = index.poiByOsm.get(osm)?.pos;
  if (!Array.isArray(pos) || pos.length < 2) return undefined;
  const x = Number(pos[0]);
  const z = Number(pos[pos.length > 2 ? 2 : 1]);
  if (!Number.isFinite(x) || !Number.isFinite(z)) return undefined;
  let nearest: VisualMetaBuilding | undefined;
  let best = 6;
  for (const b of index.buildings) {
    const ring = parseFootprintRing(b.footprint);
    if (!ring.length) continue;
    if (pointInRing(x, z, ring)) return b;
    const d = ringDistance(x, z, ring);
    if (d < best) {
      best = d;
      nearest = b;
    }
  }
  return nearest;
}

/** Match landmark OSM refs to building bids via chunk metadata. */
export function collectLandmarkOverrides(
  landmarks: readonly LandmarkEntryMeta[],
  metas: readonly VisualChunkMeta[],
): FacadeOverride[] {
  const index = indexLandmarkBuildings(metas);
  const out: FacadeOverride[] = [];
  const seen = new Set<number>();
  for (const landmark of landmarks) {
    if (!landmark.visual || !landmark.ref?.osm) continue;
    const b = findLandmarkBuilding(landmark, index);
    if (!b || typeof b.bid !== "number" || !Number.isFinite(b.bid)) continue;
    if (seen.has(b.bid)) continue;
    const parsed = parseLandmarkVisual(b.bid, landmark.visual);
    if (!parsed) continue;
    seen.add(b.bid);
    out.push(parsed);
  }
  return out;
}

export async function loadLandmarkOverrides(
  pack: CityPack,
): Promise<FacadeOverride[]> {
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
  return collectLandmarkOverrides(
    landmarks,
    metas.filter((m): m is VisualChunkMeta => m !== null),
  );
}
