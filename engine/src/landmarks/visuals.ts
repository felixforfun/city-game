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
}

export interface LandmarkEntryMeta {
  id?: string;
  ref?: { osm?: string; wikidata?: string };
  visual?: unknown;
}

export interface VisualMetaBuilding {
  id?: string;
  bid?: number;
  poi?: string;
}

export interface VisualMetaPoi {
  id?: string;
  osm?: string;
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
  };
}

/** Match landmark OSM refs to building bids via chunk metadata. */
export function collectLandmarkOverrides(
  landmarks: readonly LandmarkEntryMeta[],
  metas: readonly VisualChunkMeta[],
): FacadeOverride[] {
  const poiOsmToBid = new Map<string, number>();
  const buildingIdToBid = new Map<string, number>();
  const poiToBid = new Map<string, number>();
  for (const meta of metas) {
    const buildingByPoi = new Map<string, number>();
    for (const b of meta.buildings ?? []) {
      if (typeof b.bid !== "number" || !Number.isFinite(b.bid)) continue;
      if (b.poi) buildingByPoi.set(b.poi, b.bid);
      if (b.id) buildingIdToBid.set(b.id, b.bid);
    }
    for (const p of meta.pois ?? []) {
      if (!p.id) continue;
      const bid = buildingByPoi.get(p.id);
      if (bid !== undefined) {
        poiToBid.set(p.id, bid);
        if (p.osm) poiOsmToBid.set(p.osm, bid);
      }
    }
  }
  const out: FacadeOverride[] = [];
  const seen = new Set<number>();
  for (const landmark of landmarks) {
    if (!landmark.visual || !landmark.ref?.osm) continue;
    const osm = landmark.ref.osm;
    let bid = poiOsmToBid.get(osm);
    if (bid === undefined) bid = buildingIdToBid.get(osm);
    if (bid === undefined || seen.has(bid)) continue;
    const parsed = parseLandmarkVisual(bid, landmark.visual);
    if (!parsed) continue;
    seen.add(bid);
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
