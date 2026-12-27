/** Drivable car definitions available to the player and parked-car spawning.
 * Every JSON lives in assets/vehicles/ and is validated by the headless
 * variant table; this module only exposes lookup and deterministic type mix. */

import busDef from "../../assets/vehicles/bus.json";
import camperVanDef from "../../assets/vehicles/camper_van.json";
import carCompactDef from "../../assets/vehicles/car_compact.json";
import classicCarDef from "../../assets/vehicles/classic_car.json";
import cybertruckDef from "../../assets/vehicles/cybertruck.json";
import minivanDef from "../../assets/vehicles/minivan.json";
import porsche911Def from "../../assets/vehicles/porsche_911.json";
import sedanDef from "../../assets/vehicles/sedan.json";
import sportsCarDef from "../../assets/vehicles/sports_car.json";
import taxiDef from "../../assets/vehicles/taxi.json";
import tractorDef from "../../assets/vehicles/tractor.json";
import vanDef from "../../assets/vehicles/van.json";
import type { VehicleDef } from "./vehicle-def";

export const DEFAULT_VEHICLE_ID = "car_compact";

const RAW_DEFS: Record<string, VehicleDef> = {
  bus: busDef as unknown as VehicleDef,
  camper_van: camperVanDef as unknown as VehicleDef,
  car_compact: carCompactDef as unknown as VehicleDef,
  classic_car: classicCarDef as unknown as VehicleDef,
  cybertruck: cybertruckDef as unknown as VehicleDef,
  minivan: minivanDef as unknown as VehicleDef,
  porsche_911: porsche911Def as unknown as VehicleDef,
  sedan: sedanDef as unknown as VehicleDef,
  sports_car: sportsCarDef as unknown as VehicleDef,
  taxi: taxiDef as unknown as VehicleDef,
  tractor: tractorDef as unknown as VehicleDef,
  van: vanDef as unknown as VehicleDef,
};

export const VEHICLE_DEFS: Readonly<Record<string, VehicleDef>> = RAW_DEFS;

export function getVehicleDef(id?: string | null): VehicleDef {
  if (id && RAW_DEFS[id]) return RAW_DEFS[id]!;
  return RAW_DEFS[DEFAULT_VEHICLE_ID]!;
}

/** Car types that can be parked at kerbs, weighted for a natural mix. */
export const PARKED_CAR_MIX: ReadonlyArray<{ id: string; weight: number }> = [
  { id: "car_compact", weight: 24 },
  { id: "sedan", weight: 24 },
  { id: "minivan", weight: 14 },
  { id: "porsche_911", weight: 12 },
  { id: "camper_van", weight: 13 },
  { id: "classic_car", weight: 9 },
  { id: "cybertruck", weight: 4 },
];

export function pickParkedCarType(seed: number): string {
  let total = 0;
  for (const entry of PARKED_CAR_MIX) total += entry.weight;
  let h = (Math.imul(seed >>> 0, 0x9e3779b1) ^ 0x85ebca6b) >>> 0;
  h ^= h >>> 15;
  h = Math.imul(h, 0x27d4eb2f) >>> 0;
  h ^= h >>> 13;
  let pick = (h >>> 0) % total;
  for (const entry of PARKED_CAR_MIX) {
    if (pick < entry.weight) return entry.id;
    pick -= entry.weight;
  }
  return PARKED_CAR_MIX[0]!.id;
}
