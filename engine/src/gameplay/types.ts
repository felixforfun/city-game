/** A5.1/A6-thin shared gameplay contracts: place refs, requirements,
 * archetype module/run interfaces, HUD state and activity content. */

import type { GameEventBus } from "./events";
import type { PlaceResolver } from "./places";
import type { TimerSystem } from "./timers";

export type Vec3 = { x: number; y: number; z: number };

/** A content `place` object (foundations/02-conventions.md). */
export interface PlaceRef {
  poi?: string;
  osm?: string;
  landmark?: string;
  entrance?: string;
  pos?: [number, number];
  offset?: [number, number];
  y?: number | null;
  src?: string;
}

export interface ResolvedPlace {
  x: number;
  y: number;
  z: number;
  /** Where the coordinates came from, useful in errors and QA reports. */
  source: "poi" | "entrance" | "osm" | "landmark" | "pos";
  refId: string;
}

export type RequirementMode =
  | "on_foot"
  | "car"
  | "bicycle"
  | "boat"
  | "plane"
  | "soapbox"
  | "parachute";

export type Requirement =
  | { type: "on_road"; class_min?: string; place: PlaceRef }
  | { type: "on_footway"; place: PlaceRef }
  | { type: "on_water"; min_depth?: number; place: PlaceRef }
  | {
      type: "water_path";
      min_depth?: number;
      step_m?: number;
      from?: PlaceRef;
      to?: PlaceRef;
    }
  | {
      type: "open_ground";
      radius?: number;
      max_slope?: number;
      place: PlaceRef;
    }
  | {
      type: "descent";
      min_avg_grade?: number;
      min_len?: number;
      from?: PlaceRef;
      to?: PlaceRef;
    }
  | { type: "air"; min_alt?: number; place?: PlaceRef }
  | { type: "in_district"; id: string; place?: PlaceRef }
  | { type: "near"; category: string; max_dist: number; place: PlaceRef }
  | {
      type: "route";
      mode: RequirementMode | string;
      min_len?: number;
      max_len?: number;
      from: PlaceRef;
      to: PlaceRef;
    }
  | { type: "clear"; radius?: number; place: PlaceRef };

export type Medal = "bronze" | "silver" | "gold";

export interface MedalSpec {
  metric: "time_s" | "score" | "percent" | "moves" | "strokes" | "count";
  better: "lower" | "higher";
  bronze: number;
  silver: number;
  gold: number;
}

export interface ActivityContent {
  id: string;
  archetype: string;
  title_key: string;
  desc_key: string;
  district: string;
  start: PlaceRef;
  heading_deg?: number;
  vehicle?: string;
  params: Record<string, unknown>;
  medals: MedalSpec;
  requires?: string[];
  tags?: string[];
  facts?: string[];
  est_minutes?: number;
  notes?: string;
  daily?: { eligible?: boolean; exclude_modifiers?: string[] };
}

export interface HudState {
  /** i18n key for the current objective. */
  objectiveKey: string;
  /** Fallback text when the key is missing from the locale. */
  objectiveFallback: string;
  distanceM: number | null;
  target: Vec3 | null;
  timerS: number | null;
  status: "running" | "success" | "fail";
  stopIndex: number;
  stopCount: number;
  phase: string;
  carrying: string | null;
  metric: number;
  damage: number | null;
  damageLimit: number | null;
}

export interface ActivityRun {
  start(): void;
  update(dt: number): void;
  status(): "running" | "success" | "fail";
  metric(): number;
  hud(): HudState;
  dispose(): void;
}

export interface ActivityContext {
  activityId: string;
  /** Medal metric from the activity file; used by archetype metric(). */
  metricName: MedalSpec["metric"];
  places: PlaceResolver;
  events: GameEventBus;
  timers: TimerSystem;
  getPlayerPosition(): Vec3;
  /** Null when the player is on foot. */
  getVehicle(): { position: Vec3; speedMs: number; damage: number } | null;
  isInVehicle(): boolean;
  /** Optional teleport used by the host to move the player to `start`. */
  teleport?(pos: Vec3): void;
  translate(key: string, fallback?: string): string;
}

export interface ArchetypeModule<P = unknown> {
  id: string;
  version: number;
  paramsSchemaPath: string;
  requirements(params: P): Requirement[];
  create(ctx: ActivityContext, params: P): ActivityRun;
}
