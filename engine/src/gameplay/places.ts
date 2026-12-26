/** A5.1-thin place resolver: turns content `place` objects into frame
 * coordinates using the build's chunk metadata and landmark content. */

import type { PlaceRef, ResolvedPlace, Vec3 } from "./types";

export interface PlaceMetaPoi {
  id?: string;
  osm?: string;
  pos?: number[];
  category?: string;
  name?: string;
}

export interface PlaceMetaEntrance {
  id?: string;
  osm?: string;
  pos?: number[];
}

export interface PlaceMetaBuilding {
  id?: string;
  centroid?: number[];
}

export interface PlaceChunkMeta {
  pois?: PlaceMetaPoi[];
  entrances?: PlaceMetaEntrance[];
  buildings?: PlaceMetaBuilding[];
}

export interface LandmarkContent {
  id?: string;
  ref?: { osm?: string; wikidata?: string };
  name?: string;
}

export interface PlaceIndexData {
  chunkMetas?: PlaceChunkMeta[];
  landmarks?: LandmarkContent[];
  /** Dynamic ground height used for `pos` places without an explicit y. */
  heightAt?: (x: number, z: number) => number | null;
}

interface IndexedPlace {
  pos: Vec3;
  source: ResolvedPlace["source"];
}

export class PlaceIndex {
  private readonly pois = new Map<string, Vec3>();
  private readonly entrances = new Map<string, Vec3>();
  private readonly landmarks = new Map<string, LandmarkContent>();
  private readonly byOsm = new Map<string, IndexedPlace>();
  private readonly byOsmKind = new Map<string, IndexedPlace>();

  constructor(private readonly heightAt?: (x: number, z: number) => number | null) {}

  addChunk(meta: PlaceChunkMeta): void {
    for (const poi of meta.pois ?? []) {
      const pos = toVec3(poi.pos);
      if (!pos) continue;
      if (poi.id) this.pois.set(poi.id, pos);
      if (poi.osm && !this.byOsm.has(poi.osm)) {
        this.byOsm.set(poi.osm, { pos, source: "poi" });
      }
      if (poi.osm) {
        // Prefer a POI when a node carries both POI and entrance semantics.
        if (!this.byOsmKind.has(poi.osm)) {
          this.byOsmKind.set(poi.osm, { pos, source: "poi" });
        }
      }
    }
    for (const entrance of meta.entrances ?? []) {
      const pos = toVec3(entrance.pos);
      if (!pos) continue;
      if (entrance.id) this.entrances.set(entrance.id, pos);
      if (entrance.osm) {
        if (!this.byOsm.has(entrance.osm)) {
          this.byOsm.set(entrance.osm, { pos, source: "entrance" });
        }
        if (!this.byOsmKind.has(entrance.osm)) {
          this.byOsmKind.set(entrance.osm, { pos, source: "entrance" });
        }
      }
    }
    for (const building of meta.buildings ?? []) {
      if (!building.id || !building.centroid) continue;
      const cx = building.centroid[0];
      const cz = building.centroid[1];
      if (typeof cx !== "number" || typeof cz !== "number") continue;
      const pos = toVec3([cx, this.heightAt?.(cx, cz) ?? 0, cz]);
      if (!pos) continue;
      if (!this.byOsm.has(building.id)) {
        this.byOsm.set(building.id, { pos, source: "osm" });
      }
    }
  }

  addLandmark(landmark: LandmarkContent): void {
    if (landmark.id) this.landmarks.set(landmark.id, landmark);
  }

  hasPoi(id: string): boolean {
    return this.pois.has(id);
  }

  hasEntrance(id: string): boolean {
    return this.entrances.has(id);
  }

  resolve(place: PlaceRef): ResolvedPlace {
    if (!place || typeof place !== "object") {
      throw new Error("place must be an object");
    }
    const kinds = ["poi", "osm", "landmark", "entrance", "pos"].filter(
      (key) => place[key as keyof PlaceRef] !== undefined,
    );
    if (kinds.length !== 1) {
      throw new Error(
        `place must have exactly one of poi/osm/landmark/entrance/pos (got ${kinds.join(",") || "none"})`,
      );
    }
    let base: ResolvedPlace;
    if (place.poi !== undefined) {
      const pos = this.pois.get(place.poi);
      if (!pos) throw new Error(`unknown POI '${place.poi}'`);
      base = { ...pos, source: "poi", refId: place.poi };
    } else if (place.entrance !== undefined) {
      const pos = this.entrances.get(place.entrance);
      if (!pos) throw new Error(`unknown entrance '${place.entrance}'`);
      base = { ...pos, source: "entrance", refId: place.entrance };
    } else if (place.osm !== undefined) {
      const hit = this.byOsm.get(place.osm);
      if (!hit) throw new Error(`unknown OSM place '${place.osm}'`);
      base = { ...hit.pos, source: hit.source, refId: place.osm };
    } else if (place.landmark !== undefined) {
      const landmark = this.landmarks.get(place.landmark);
      if (!landmark) throw new Error(`unknown landmark '${place.landmark}'`);
      const osm = landmark.ref?.osm;
      if (!osm) {
        throw new Error(`landmark '${place.landmark}' has no place reference`);
      }
      const hit = this.byOsm.get(osm);
      if (!hit) {
        throw new Error(
          `landmark '${place.landmark}' reference '${osm}' is not in the build`,
        );
      }
      base = { ...hit.pos, source: "landmark", refId: place.landmark };
    } else {
      const pos = place.pos;
      if (!pos || pos.length !== 2 || !pos.every(Number.isFinite)) {
        throw new Error("place.pos must be [x, z]");
      }
      const y = place.y;
      if (typeof y === "number") {
        base = { x: pos[0], y, z: pos[1], source: "pos", refId: "pos" };
      } else {
        const h = this.heightAt?.(pos[0], pos[1]);
        if (h === null || h === undefined || !Number.isFinite(h)) {
          throw new Error(
            `place at [${pos[0]}, ${pos[1]}] has no y and no ground height`,
          );
        }
        base = { x: pos[0], y: h, z: pos[1], source: "pos", refId: "pos" };
      }
    }
    const dx = place.offset?.[0] ?? 0;
    const dz = place.offset?.[1] ?? 0;
    if (!Number.isFinite(dx) || !Number.isFinite(dz)) {
      throw new Error("place.offset must contain finite numbers");
    }
    const resolved: ResolvedPlace = {
      x: base.x + dx,
      y: typeof place.y === "number" ? place.y : base.y,
      z: base.z + dz,
      source: base.source,
      refId: base.refId,
    };
    if (place.y === null) {
      const h = this.heightAt?.(resolved.x, resolved.z);
      if (h === null || h === undefined || !Number.isFinite(h)) {
        throw new Error(
          `place at [${resolved.x}, ${resolved.z}] has y=null and no ground height`,
        );
      }
      resolved.y = h;
    }
    return resolved;
  }

  tryResolve(place: PlaceRef): ResolvedPlace | null {
    try {
      return this.resolve(place);
    } catch {
      return null;
    }
  }
}

function toVec3(raw: number[] | undefined): Vec3 | null {
  if (!raw || raw.length < 3) return null;
  const [x, y, z] = raw;
  if (![x, y, z].every((v) => typeof v === "number" && Number.isFinite(v))) {
    return null;
  }
  return { x: x!, y: y!, z: z! };
}

export function createPlaceIndex(data: PlaceIndexData = {}): PlaceIndex {
  const index = new PlaceIndex(data.heightAt);
  for (const meta of data.chunkMetas ?? []) index.addChunk(meta);
  for (const landmark of data.landmarks ?? []) index.addLandmark(landmark);
  return index;
}

export class PlaceResolver {
  constructor(private readonly index: PlaceIndex) {}

  resolve(place: PlaceRef): ResolvedPlace {
    return this.index.resolve(place);
  }

  tryResolve(place: PlaceRef): ResolvedPlace | null {
    return this.index.tryResolve(place);
  }
}
