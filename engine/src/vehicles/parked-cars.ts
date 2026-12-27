/** Usable parked cars: promotes a small set of OSM-derived `car_parked`
 * spots from chunk props.json into real drivable cars around the player.
 * Only designated parking rows are used; no cars are spawned elsewhere.
 * A deterministic type mix picks compact/sedan/minivan/sports/camper vans. */

import type { Car } from "./car";
import type { Driving } from "./driving";
import { getVehicleDef, pickParkedCarType } from "./vehicle-catalog";

export interface ParkedSpot {
  key: string;
  chunkId: string;
  x: number;
  y: number;
  z: number;
  headingDeg: number;
  typeId: string;
}

export interface ParkedExclusion {
  x: number;
  z: number;
  radius: number;
}

export interface ParkedCarManagerOptions {
  driving: Driving;
  maxCars?: number;
  nearRadius?: number;
  farRadius?: number;
  exclude?: readonly ParkedExclusion[];
  /** Session seed: varies occupancy and body types between visits. */
  seed?: number;
}

export interface ParkedCarStats {
  spots: number;
  active: number;
}

/** Share of OSM parking spots that actually get a drivable car. Leaving the
 * rest empty keeps streets and lots from looking packed wall-to-wall. */
export const PARKED_ACTIVE_FRACTION = 0.45;
/** Extra clearance above the resting suspension height at spawn, m. */
export const PARKED_SPAWN_CLEARANCE = 0.12;

/** Body-origin drop above ground that seats a parked car on its wheels. */
export function parkedSpawnDrop(typeId: string): number {
  const w = getVehicleDef(typeId).wheels;
  return w.suspensionRestLength + w.radius + PARKED_SPAWN_CLEARANCE;
}

export function parkedSpotHash(
  x: number, z: number, index: number, seed = 0, salt = 0,
): number {
  const xi = Math.round(x * 100) | 0;
  const zi = Math.round(z * 100) | 0;
  const s = seed >>> 0;
  return (
    Math.imul(xi ^ 0x45d9f3b, 0x119de1f3) ^
    Math.imul(zi, 0x27d4eb2f) ^
    Math.imul(index, 0x9e3779b1) ^
    Math.imul(s, 0x85ebca6b) ^
    Math.imul(salt, 0xc2b2ae35)
  ) >>> 0;
}

export class ParkedCarManager {
  readonly spots = new Map<string, ParkedSpot>();
  private readonly byChunk = new Map<string, Set<string>>();
  private readonly active = new Map<string, { spot: ParkedSpot; car: Car }>();
  private readonly maxCars: number;
  private readonly nearRadius: number;
  private readonly farRadius: number;
  private readonly exclude: readonly ParkedExclusion[];
  private readonly driving: Driving;
  private readonly seed: number;
  private timer = 0;

  constructor(opts: ParkedCarManagerOptions) {
    this.driving = opts.driving;
    this.maxCars = Math.max(1, opts.maxCars ?? 8);
    this.nearRadius = Math.max(20, opts.nearRadius ?? 120);
    this.farRadius = Math.max(this.nearRadius + 20, opts.farRadius ?? 185);
    this.exclude = opts.exclude ?? [];
    this.seed = opts.seed ?? 0;
  }

  /** Register car_parked rows from a loaded chunk's props.json. Rows are
   * `[x, y, z, headingDeg, scale?]`. */
  addChunk(chunkId: string, rows: readonly number[][] | undefined): number {
    this.removeChunk(chunkId);
    if (!rows?.length) return 0;
    const keys = new Set<string>();
    rows.forEach((row, index) => {
      if (!Array.isArray(row) || row.length < 4) return;
      const [x, y, z, headingDeg] = row;
      if (![x, y, z, headingDeg].every((v) => typeof v === "number" && Number.isFinite(v))) return;
      if (this.excluded(x!, z!)) return;
      const key = `${chunkId}:${index}`;
      this.spots.set(key, {
        key,
        chunkId,
        x: x!,
        y: y!,
        z: z!,
        headingDeg: ((headingDeg! % 360) + 360) % 360,
        typeId: pickParkedCarType(parkedSpotHash(x!, z!, index, this.seed, 1)),
      });
      keys.add(key);
    });
    this.byChunk.set(chunkId, keys);
    return keys.size;
  }

  removeChunk(chunkId: string): void {
    const keys = this.byChunk.get(chunkId);
    if (!keys) return;
    for (const key of keys) {
      this.spots.delete(key);
      const entry = this.active.get(key);
      if (entry && entry.car !== this.driving.system.driven) {
        this.driving.removeCar(entry.car);
        this.active.delete(key);
      }
    }
    this.byChunk.delete(chunkId);
  }

  private excluded(x: number, z: number): boolean {
    for (const e of this.exclude) {
      if (Math.hypot(x - e.x, z - e.z) <= e.radius) return true;
    }
    for (const entry of this.active.values()) {
      const p = entry.car.body.translation();
      if (Math.hypot(x - p.x, z - p.z) <= 2.2) return true;
    }
    return false;
  }

  /** Refresh the nearby drivable set. Spawns only spots inside nearRadius,
   * removes parked cars beyond farRadius, and never removes the driven car. */
  update(dt: number, focus: { x: number; z: number }, enabled = true): void {
    if (!enabled) return;
    this.timer += dt;
    if (this.timer < 0.35) return;
    this.timer = 0;

    for (const [key, entry] of this.active) {
      const car = entry.car;
      if (car === this.driving.system.driven) continue;
      const p = car.body.translation();
      if (Math.hypot(p.x - focus.x, p.z - focus.z) > this.farRadius) {
        this.driving.removeCar(car);
        this.active.delete(key);
      }
    }

    if (this.active.size >= this.maxCars) return;
    const candidates: Array<{ spot: ParkedSpot; dist: number }> = [];
    for (const spot of this.spots.values()) {
      if (this.active.has(spot.key)) continue;
      if (this.excluded(spot.x, spot.z)) continue;
      const dist = Math.hypot(spot.x - focus.x, spot.z - focus.z);
      if (dist > this.nearRadius) continue;
      // Deterministic occupancy: leave gaps between parked cars instead of
      // filling every mapped space.
      const roll = parkedSpotHash(spot.x, spot.z, 0, this.seed, 2) % 1000;
      if (roll >= Math.round(PARKED_ACTIVE_FRACTION * 1000)) continue;
      candidates.push({ spot, dist });
    }
    candidates.sort((a, b) => a.dist - b.dist || a.spot.key.localeCompare(b.spot.key));
    for (const { spot } of candidates) {
      if (this.active.size >= this.maxCars) break;
      const car = this.driving.spawnCar(
        spot.x, spot.y, spot.z, spot.headingDeg, spot.typeId,
        parkedSpawnDrop(spot.typeId),
      );
      // Parked cars keep the handbrake on so they do not roll downhill.
      car.setInput({ throttle: 0, brake: 0, steer: 0, handbrake: true });
      this.active.set(spot.key, { spot, car });
    }
  }

  stats(): ParkedCarStats {
    return { spots: this.spots.size, active: this.active.size };
  }
}
