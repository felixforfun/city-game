/** Start-up spawn selection from content/world.json.
 *
 * The engine resolves the default (or `?spawn=<id>`) spawn before any chunk
 * metadata is loaded, so start-up places must use the explicit `pos` form.
 * Cities without a usable `pos` placement keep the legacy city-centre spawn.
 */

export interface SpawnTarget {
  x: number;
  z: number;
  /** Compass heading: 0 = north (-z), 90 = east (+x), degrees. */
  headingDeg: number;
}

export interface WorldSpawnPlan {
  spawnId: string | null;
  player: SpawnTarget | null;
  /** Default vehicle spot placed beside the player, when defined. */
  vehicle: SpawnTarget | null;
  /** Vehicle definition id chosen by the spot (defaults to car_compact). */
  vehicleType: string;
}

interface RawPlace {
  pos?: unknown;
  offset?: unknown;
}

interface RawSpawn {
  id?: unknown;
  place?: unknown;
  heading_deg?: unknown;
}

interface RawVehicleSpot extends RawSpawn {
  vehicle?: unknown;
}

interface RawWorld {
  default_spawn?: unknown;
  default_vehicle_spot?: unknown;
  spawns?: unknown;
  vehicle_spots?: unknown;
}

function headingOf(raw: unknown): number {
  const value = typeof raw === "number" && Number.isFinite(raw) ? raw : 0;
  return ((value % 360) + 360) % 360;
}

function placeTarget(place: unknown, headingDeg: number): SpawnTarget | null {
  if (!place || typeof place !== "object") return null;
  const raw = place as RawPlace;
  if (!Array.isArray(raw.pos) || raw.pos.length !== 2) return null;
  const [x, z] = raw.pos;
  if (typeof x !== "number" || typeof z !== "number") return null;
  if (!Number.isFinite(x) || !Number.isFinite(z)) return null;
  let dx = 0;
  let dz = 0;
  if (Array.isArray(raw.offset) && raw.offset.length === 2) {
    const [ox, oz] = raw.offset;
    if (
      typeof ox !== "number" || typeof oz !== "number" ||
      !Number.isFinite(ox) || !Number.isFinite(oz)
    ) {
      return null;
    }
    dx = ox;
    dz = oz;
  } else if (raw.offset !== undefined) {
    return null;
  }
  return { x: x + dx, z: z + dz, headingDeg };
}

export function resolveWorldSpawn(
  world: unknown,
  desiredSpawnId = "",
): WorldSpawnPlan {
  const doc = (world && typeof world === "object" ? world : null) as RawWorld | null;
  const empty: WorldSpawnPlan = {
    spawnId: null, player: null, vehicle: null, vehicleType: "car_compact",
  };
  if (!doc) return empty;
  const spawns = Array.isArray(doc.spawns) ? (doc.spawns as RawSpawn[]) : [];
  const defaultSpawnId = typeof doc.default_spawn === "string" ? doc.default_spawn : "";
  const spawnId = desiredSpawnId || defaultSpawnId;
  if (!spawnId) return empty;
  const spawn = spawns.find((s) => s && s.id === spawnId);
  if (!spawn) return empty;
  const player = placeTarget(spawn.place, headingOf(spawn.heading_deg));

  let vehicle: SpawnTarget | null = null;
  let vehicleType = "car_compact";
  // Only the default spawn gets the authored default vehicle; `?spawn=other`
  // falls back to the engine's beside-player placement in main.ts.
  if (spawnId === defaultSpawnId && typeof doc.default_vehicle_spot === "string") {
    const spots = Array.isArray(doc.vehicle_spots)
      ? (doc.vehicle_spots as RawVehicleSpot[])
      : [];
    const spot = spots.find((s) => s && s.id === doc.default_vehicle_spot);
    if (spot && typeof spot.vehicle === "string" && spot.vehicle.length > 0) {
      vehicle = placeTarget(spot.place, headingOf(spot.heading_deg));
      vehicleType = spot.vehicle;
    }
  }
  return { spawnId: player ? spawnId : null, player, vehicle, vehicleType };
}
