/** Browser adapter for the thin A5.4 activity host: fetches one activity
 * from the city content directory, mounts the A5.6 HUD and updates both
 * from the main loop. Core host logic stays DOM-free in activity-host.ts. */

import type { CityPack } from "../world/city-pack";
import { getArchetype } from "../activities/registry";
import {
  ActivityHost,
  LocalBestStore,
  type ActivitySnapshot,
  type BestResultStore,
  type StorageLike,
} from "./activity-host";
import { installActivityHud, type ActivityHudHandle } from "./activity-hud";
import type { GameEventBus } from "./events";
import type { PlaceResolver } from "./places";
import { ZoneSystem, sphereZone } from "./zones";
import type { TimerSystem } from "./timers";
import type { ActivityContent, ResolvedPlace, Vec3 } from "./types";

declare global {
  interface Window {
    __activity?: ActivityRuntime;
    __events?: GameEventBus;
  }
}

export interface ActivityRuntimeOptions {
  cityId: string;
  pack: CityPack;
  activityId: string;
  places: PlaceResolver;
  events: GameEventBus;
  timers: TimerSystem;
  getPlayerPosition: () => Vec3;
  getVehicle: () => { position: Vec3; speedMs: number; damage: number } | null;
  isInVehicle: () => boolean;
  teleport: (pos: Vec3) => void;
  translate: (key: string, fallback?: string) => string;
  storage?: StorageLike;
  bestStore?: BestResultStore;
  countdownSeconds?: number;
}

export interface ActivityApi {
  /** Current activity snapshot (phase, status, HUD, result), or null. */
  snapshot(): ActivitySnapshot | null;
  /** Resolved current target, or null. */
  target(): ResolvedPlace | null;
  start(): boolean;
  restart(): void;
  quit(): void;
}

export interface ActivityRuntime {
  readonly id: string;
  readonly host: ActivityHost;
  readonly zones: ZoneSystem;
  readonly api: ActivityApi;
  update(dt: number, playerPos: Vec3, forward: { x: number; z: number }, speedKmh: number): void;
  dispose(): void;
}

export async function fetchActivity(
  pack: CityPack,
  activityId: string,
): Promise<ActivityContent> {
  const url = pack.url(`content/activities/${activityId}.json`);
  const resp = await fetch(url);
  if (!resp.ok) {
    throw new Error(`activity '${activityId}' not found (${resp.status})`);
  }
  const data = (await resp.json()) as ActivityContent;
  if (!data || data.id !== activityId) {
    throw new Error(`activity '${activityId}' has mismatched id '${String(data?.id)}'`);
  }
  return data;
}

export function createActivityRuntime(
  activity: ActivityContent,
  opts: ActivityRuntimeOptions,
): ActivityRuntime {
  const archetype = getArchetype(activity.archetype);
  if (!archetype) {
    throw new Error(`unsupported archetype '${activity.archetype}'`);
  }
  const bestStore = opts.bestStore ??
    (opts.storage ? new LocalBestStore(opts.storage, opts.cityId) : undefined);
  const host = new ActivityHost({
    cityId: opts.cityId,
    activity,
    archetype,
    places: opts.places,
    events: opts.events,
    timers: opts.timers,
    getPlayerPosition: opts.getPlayerPosition,
    getVehicle: opts.getVehicle,
    isInVehicle: opts.isInVehicle,
    teleport: opts.teleport,
    translate: opts.translate,
    bestStore,
    countdownSeconds: opts.countdownSeconds,
  });
  const zones = new ZoneSystem(opts.events);
  const start = host.resolve(activity.start);
  const startZone = zones.add(sphereZone(`${activity.id}:start`, start, 25));
  void startZone;

  let hud: ActivityHudHandle | null = null;
  let disposed = false;

  const mountHud = () => {
    if (hud || disposed) return;
    hud = installActivityHud({
      onRestart: () => host.restart(),
      onQuit: () => {
        host.quit();
        if (hud) {
          hud.update({
            snapshot: host.snapshot(),
            player: opts.getPlayerPosition(),
            forward: { x: 0, z: -1 },
            speedKmh: 0,
            translate: opts.translate,
            title: opts.translate(activity.title_key, activity.id),
          });
        }
      },
    });
  };
  mountHud();

  const api: ActivityApi = {
    snapshot: () => host.snapshot(),
    target: () => host.target(),
    start: () => {
      host.start();
      return true;
    },
    restart: () => host.restart(),
    quit: () => host.quit(),
  };

  return {
    id: activity.id,
    host,
    zones,
    api,
    update(dt, playerPos, forward, speedKmh) {
      if (disposed) return;
      zones.update("player", playerPos);
      host.update(dt);
      const vehicle = opts.getVehicle();
      if (vehicle) zones.update("vehicle", vehicle.position);
      if (!hud) return;
      hud.update({
        snapshot: host.snapshot(),
        player: playerPos,
        forward,
        speedKmh,
        translate: opts.translate,
        title: opts.translate(activity.title_key, activity.id),
      });
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      hud?.dispose();
      hud = null;
      host.dispose();
      zones.clear();
    },
  };
}

