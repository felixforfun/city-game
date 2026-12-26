/** A5.4-thin activity host: loads an activity file, runs the countdown,
 * drives its archetype, computes the medal, stores the best result and
 * offers start/restart/quit. DOM-free so the flow runner can drive it in
 * Node; the browser HUD is a separate adapter (activity-hud.ts). */

import type { GameEventBus } from "./events";
import type { TimerSystem } from "./timers";
import type {
  ActivityContent,
  ActivityContext,
  ActivityRun,
  ArchetypeModule,
  HudState,
  Medal,
  MedalSpec,
  PlaceRef,
  ResolvedPlace,
  Vec3,
} from "./types";

export type ActivityPhase = "idle" | "countdown" | "running" | "result";

export interface BestResult {
  metric: number;
  medal: Medal | null;
  activityId: string;
}

export interface BestResultStore {
  get(activityId: string): BestResult | null;
  set(activityId: string, result: BestResult): void;
}

export class MemoryBestStore implements BestResultStore {
  private readonly data = new Map<string, BestResult>();

  get(activityId: string): BestResult | null {
    const entry = this.data.get(activityId);
    return entry ? { ...entry } : null;
  }

  set(activityId: string, result: BestResult): void {
    this.data.set(activityId, { ...result });
  }
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/** localStorage-backed best results under `citygame:<city>:v1:activities`. */
export class LocalBestStore implements BestResultStore {
  private readonly key: string;

  constructor(private readonly storage: StorageLike, cityId: string) {
    this.key = `citygame:${cityId}:v1:activities`;
  }

  private read(): Record<string, BestResult> {
    try {
      const raw = this.storage.getItem(this.key);
      const parsed = raw ? (JSON.parse(raw) as unknown) : null;
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        return parsed as Record<string, BestResult>;
      }
    } catch {
      /* corrupted or unavailable storage behaves as empty */
    }
    return {};
  }

  get(activityId: string): BestResult | null {
    const result = this.read()[activityId];
    if (!result || typeof result.metric !== "number") return null;
    return {
      metric: result.metric,
      medal: result.medal ?? null,
      activityId: result.activityId ?? activityId,
    };
  }

  set(activityId: string, result: BestResult): void {
    const data = this.read();
    data[activityId] = { ...result, activityId };
    try {
      this.storage.setItem(this.key, JSON.stringify(data));
    } catch {
      /* quota/privacy mode: keep the in-memory result for this session */
    }
  }
}

export interface ActivityHostOptions {
  cityId: string;
  activity: ActivityContent;
  archetype: ArchetypeModule<unknown>;
  places: ActivityContext["places"];
  events: GameEventBus;
  timers: TimerSystem;
  getPlayerPosition: () => Vec3;
  getVehicle: () => { position: Vec3; speedMs: number; damage: number } | null;
  isInVehicle: () => boolean;
  teleport?: (pos: Vec3) => void;
  translate: (key: string, fallback?: string) => string;
  bestStore?: BestResultStore;
  countdownSeconds?: number;
}

export interface ActivitySnapshot {
  activityId: string;
  phase: ActivityPhase;
  countdownS: number;
  status: "running" | "success" | "fail";
  hud: HudState | null;
  result: {
    metric: number;
    medal: Medal | null;
    best: BestResult | null;
    thresholds: MedalSpec;
  } | null;
}

export function medalFor(
  spec: MedalSpec,
  metric: number,
): Medal | null {
  if (!Number.isFinite(metric)) return null;
  if (spec.better === "lower") {
    if (metric <= spec.gold) return "gold";
    if (metric <= spec.silver) return "silver";
    if (metric <= spec.bronze) return "bronze";
  } else {
    if (metric >= spec.gold) return "gold";
    if (metric >= spec.silver) return "silver";
    if (metric >= spec.bronze) return "bronze";
  }
  return null;
}

export function isBetter(
  spec: Pick<MedalSpec, "better">,
  candidate: number,
  current: number,
): boolean {
  return spec.better === "lower" ? candidate < current : candidate > current;
}

export class ActivityHost {
  private phase: ActivityPhase = "idle";
  private countdown = 0;
  private readonly countdownSeconds: number;
  private run: ActivityRun | null = null;
  private result: ActivitySnapshot["result"] = null;
  private finalStatus: "success" | "fail" | null = null;
  private startedOnce = false;
  private disposed = false;
  private readonly bestStore: BestResultStore;
  private readonly ctx: ActivityContext;

  constructor(private readonly opts: ActivityHostOptions) {
    this.countdownSeconds = opts.countdownSeconds ?? 3;
    this.bestStore = opts.bestStore ?? new MemoryBestStore();
    this.ctx = {
      activityId: opts.activity.id,
      metricName: opts.activity.medals.metric,
      places: opts.places,
      events: opts.events,
      timers: opts.timers,
      getPlayerPosition: opts.getPlayerPosition,
      getVehicle: opts.getVehicle,
      isInVehicle: opts.isInVehicle,
      teleport: opts.teleport,
      translate: opts.translate,
    };
  }

  get activity(): ActivityContent {
    return this.opts.activity;
  }

  get currentPhase(): ActivityPhase {
    return this.phase;
  }

  /** Resolve a place from the activity content through the shared resolver. */
  resolve(place: PlaceRef): ResolvedPlace {
    return this.ctx.places.resolve(place);
  }

  start(): void {
    if (this.disposed) return;
    this.opts.timers.setPaused(false);
    this.disposeRun();
    this.phase = "countdown";
    this.countdown = this.countdownSeconds;
    this.result = null;
    this.finalStatus = null;
    this.startedOnce = true;
    this.opts.timers.clear();
    const start = this.resolve(this.opts.activity.start);
    this.ctx.teleport?.({ x: start.x, y: start.y, z: start.z });
    this.run = this.opts.archetype.create(this.ctx, this.opts.activity.params);
    if (this.countdownSeconds <= 0) this.beginRunning();
  }

  restart(): void {
    this.start();
  }

  quit(): void {
    this.disposeRun();
    this.opts.timers.clear();
    this.phase = "idle";
    this.countdown = 0;
    this.result = null;
    this.finalStatus = null;
  }

  /** True while an activity is active (countdown, running or result screen). */
  get active(): boolean {
    return this.phase !== "idle";
  }

  get hasStarted(): boolean {
    return this.startedOnce;
  }

  update(dt: number): void {
    if (this.disposed) return;
    if (!Number.isFinite(dt) || dt <= 0) return;
    if (this.phase === "countdown") {
      this.countdown -= dt;
      if (this.countdown <= 0) {
        this.countdown = 0;
        this.beginRunning();
      }
      return;
    }
    if (this.phase !== "running" || !this.run) return;
    this.opts.timers.update(dt);
    this.run.update(dt);
    const status = this.run.status();
    if (status === "running") return;
    this.finish(status);
  }

  private beginRunning(): void {
    if (!this.run) return;
    this.phase = "running";
    this.run.start();
    const status = this.run.status();
    if (status !== "running") this.finish(status);
  }

  private finish(status: "success" | "fail"): void {
    if (!this.run) return;
    const metric = this.run.metric();
    const medal = status === "success"
      ? medalFor(this.opts.activity.medals, metric)
      : null;
    let best = this.bestStore.get(this.opts.activity.id);
    if (
      status === "success" &&
      (!best || isBetter(this.opts.activity.medals, metric, best.metric))
    ) {
      best = { metric, medal, activityId: this.opts.activity.id };
      this.bestStore.set(this.opts.activity.id, best);
    }
    this.result = {
      metric,
      medal,
      best,
      thresholds: this.opts.activity.medals,
    };
    this.phase = "result";
    this.finalStatus = status;
    this.opts.timers.setPaused(true);
    this.opts.events.emit("activityEnded", {
      activityId: this.opts.activity.id,
      status,
      metric,
      medal,
    });
  }

  private disposeRun(): void {
    if (this.run) {
      this.run.dispose();
      this.run = null;
    }
  }

  snapshot(): ActivitySnapshot {
    const status: ActivitySnapshot["status"] = this.phase === "result"
      ? this.finalStatus ?? "fail"
      : this.run
        ? this.run.status()
        : "running";
    return {
      activityId: this.opts.activity.id,
      phase: this.phase,
      countdownS: this.countdown,
      status,
      hud: this.run && this.phase !== "idle" ? this.run.hud() : null,
      result: this.result,
    };
  }

  /** Current HUD state, or null when idle. */
  hud(): HudState | null {
    return this.run && this.phase !== "idle" ? this.run.hud() : null;
  }

  /** Resolved current objective target place, if the run exposes one. */
  target(): ResolvedPlace | null {
    const hud = this.hud();
    if (!hud?.target) return null;
    return {
      x: hud.target.x,
      y: hud.target.y,
      z: hud.target.z,
      source: "pos",
      refId: "hud.target",
    };
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.disposeRun();
    this.opts.timers.clear();
    this.phase = "idle";
  }
}
