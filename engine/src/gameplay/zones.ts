/** A5.1-thin zone triggers: sphere, box and polygon-prism zones resolved
 * from place objects. Enter/exit transitions are emitted on the event bus. */

import type { GameEventBus } from "./events";
import type { PlaceRef, ResolvedPlace, Vec3 } from "./types";
import type { PlaceResolver } from "./places";

export type Zone =
  | { id: string; kind: "sphere"; center: Vec3; radius: number }
  | { id: string; kind: "box"; min: Vec3; max: Vec3 }
  | {
      id: string;
      kind: "prism";
      points: Array<[number, number]>;
      minY: number;
      maxY: number;
    };

export interface ZoneBody {
  id: string;
  pos: Vec3;
}

function pointInPolygon(
  x: number,
  z: number,
  points: Array<[number, number]>,
): boolean {
  if (points.length < 3) return false;
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const a = points[i]!;
    const b = points[j]!;
    const cross = (x - a[0]) * (b[1] - a[1]) - (z - a[1]) * (b[0] - a[0]);
    const onSegment =
      Math.abs(cross) < 1e-9 &&
      x >= Math.min(a[0], b[0]) - 1e-9 &&
      x <= Math.max(a[0], b[0]) + 1e-9 &&
      z >= Math.min(a[1], b[1]) - 1e-9 &&
      z <= Math.max(a[1], b[1]) + 1e-9;
    if (onSegment) return true;
    const intersects =
      a[1] > z !== b[1] > z &&
      x < ((b[0] - a[0]) * (z - a[1])) / (b[1] - a[1]) + a[0];
    if (intersects) inside = !inside;
  }
  return inside;
}

export function zoneContains(zone: Zone, pos: Vec3): boolean {
  switch (zone.kind) {
    case "sphere": {
      const dx = pos.x - zone.center.x;
      const dy = pos.y - zone.center.y;
      const dz = pos.z - zone.center.z;
      return dx * dx + dy * dy + dz * dz <= zone.radius * zone.radius;
    }
    case "box":
      return (
        pos.x >= zone.min.x &&
        pos.x <= zone.max.x &&
        pos.y >= zone.min.y &&
        pos.y <= zone.max.y &&
        pos.z >= zone.min.z &&
        pos.z <= zone.max.z
      );
    case "prism":
      return (
        pos.y >= zone.minY &&
        pos.y <= zone.maxY &&
        pointInPolygon(pos.x, pos.z, zone.points)
      );
  }
}

export function sphereZone(id: string, center: Vec3, radius: number): Zone {
  if (!id) throw new Error("zone id is required");
  if (!Number.isFinite(radius) || radius <= 0) {
    throw new Error(`zone ${id}: radius must be positive`);
  }
  return { id, kind: "sphere", center: { ...center }, radius };
}

export function boxZone(
  id: string,
  center: Vec3,
  halfExtents: Vec3,
): Zone {
  if (!id) throw new Error("zone id is required");
  if (
    !Number.isFinite(halfExtents.x) ||
    !Number.isFinite(halfExtents.y) ||
    !Number.isFinite(halfExtents.z) ||
    halfExtents.x < 0 ||
    halfExtents.y < 0 ||
    halfExtents.z < 0
  ) {
    throw new Error(`zone ${id}: half extents must be non-negative`);
  }
  return {
    id,
    kind: "box",
    min: {
      x: center.x - halfExtents.x,
      y: center.y - halfExtents.y,
      z: center.z - halfExtents.z,
    },
    max: {
      x: center.x + halfExtents.x,
      y: center.y + halfExtents.y,
      z: center.z + halfExtents.z,
    },
  };
}

export function prismZone(
  id: string,
  points: Array<[number, number]>,
  minY: number,
  maxY: number,
): Zone {
  if (!id) throw new Error("zone id is required");
  if (points.length < 3) {
    throw new Error(`zone ${id}: prism needs at least 3 points`);
  }
  if (!Number.isFinite(minY) || !Number.isFinite(maxY) || maxY <= minY) {
    throw new Error(`zone ${id}: prism needs minY < maxY`);
  }
  return {
    id,
    kind: "prism",
    points: points.map(([x, z]) => [x, z] as [number, number]),
    minY,
    maxY,
  };
}

export type PlaceZoneShape =
  | { kind: "sphere"; radius: number }
  | { kind: "box"; halfExtents: Vec3 }
  | {
      kind: "prism";
      /** Ring relative to the resolved place (frame x/z offsets). */
      points: Array<[number, number]>;
      height: number;
      baseOffset?: number;
    };

/** Resolve a content place object into a zone around it. */
export function zoneFromPlace(
  id: string,
  place: PlaceRef | ResolvedPlace,
  shape: PlaceZoneShape,
  resolver?: PlaceResolver,
): Zone {
  const resolved: ResolvedPlace = "source" in place
    ? place
    : (() => {
        if (!resolver) {
          throw new Error(`zone ${id}: resolver required for place refs`);
        }
        return resolver.resolve(place);
      })();
  const center: Vec3 = { x: resolved.x, y: resolved.y, z: resolved.z };
  if (shape.kind === "sphere") {
    return sphereZone(id, center, shape.radius);
  }
  if (shape.kind === "box") {
    return boxZone(id, center, shape.halfExtents);
  }
  const base = center.y + (shape.baseOffset ?? 0);
  const points = shape.points.map(
    ([dx, dz]) => [resolved.x + dx, resolved.z + dz] as [number, number],
  );
  return prismZone(id, points, base, base + shape.height);
}

export class ZoneSystem {
  private readonly zones = new Map<string, Zone>();
  private readonly inside = new Map<string, Set<string>>();

  constructor(private readonly events?: GameEventBus) {}

  add(zone: Zone): Zone {
    if (this.zones.has(zone.id)) {
      throw new Error(`zone ${zone.id} already exists`);
    }
    this.zones.set(zone.id, zone);
    this.inside.set(zone.id, new Set());
    return zone;
  }

  remove(id: string): boolean {
    return this.zones.delete(id) && this.inside.delete(id);
  }

  get(id: string): Zone | undefined {
    return this.zones.get(id);
  }

  list(): Zone[] {
    return [...this.zones.values()];
  }

  isInside(zoneId: string, bodyId: string): boolean {
    return this.inside.get(zoneId)?.has(bodyId) ?? false;
  }

  insideBodies(zoneId: string): string[] {
    return [...(this.inside.get(zoneId) ?? [])];
  }

  /** Update a body's position and emit enterZone/exitZone transitions for
   * every zone whose membership changed. */
  update(bodyId: string, pos: Vec3): void {
    for (const zone of this.zones.values()) {
      const now = zoneContains(zone, pos);
      const set = this.inside.get(zone.id)!;
      const before = set.has(bodyId);
      if (now && !before) {
        set.add(bodyId);
        this.events?.emit("enterZone", { zoneId: zone.id, bodyId });
      } else if (!now && before) {
        set.delete(bodyId);
        this.events?.emit("exitZone", { zoneId: zone.id, bodyId });
      }
    }
  }

  updateAll(bodies: ZoneBody[]): void {
    for (const body of bodies) this.update(body.id, body.pos);
  }

  /** Remove a body from all zones, emitting exits where it was inside. */
  removeBody(bodyId: string): void {
    for (const zone of this.zones.values()) {
      const set = this.inside.get(zone.id)!;
      if (set.delete(bodyId)) {
        this.events?.emit("exitZone", { zoneId: zone.id, bodyId });
      }
    }
  }

  clear(): void {
    this.zones.clear();
    this.inside.clear();
  }
}
