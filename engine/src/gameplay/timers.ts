/** A5.1-thin pausable timers. Expiry emits `timerExpired` on the bus.
 * Timers pause with the game (`setPaused(true)`) and with the hidden tab
 * because the shell stops calling fixed steps while hidden. */

import type { GameEventBus } from "./events";

export interface TimerEntry {
  id: string;
  seconds: number;
  remaining: number;
  repeat: boolean;
}

export class TimerSystem {
  private readonly entries = new Map<string, TimerEntry>();
  private pausedFlag = false;

  constructor(private readonly events?: GameEventBus) {}

  /** Add or replace a timer. Non-positive/non-finite seconds throw. */
  add(id: string, seconds: number, opts: { repeat?: boolean } = {}): TimerEntry {
    if (!id) throw new Error("timer id is required");
    if (!Number.isFinite(seconds) || seconds <= 0) {
      throw new Error(`timer ${id}: seconds must be a positive finite number`);
    }
    const entry: TimerEntry = {
      id,
      seconds,
      remaining: seconds,
      repeat: opts.repeat ?? false,
    };
    this.entries.set(id, entry);
    return entry;
  }

  remove(id: string): boolean {
    return this.entries.delete(id);
  }

  has(id: string): boolean {
    return this.entries.has(id);
  }

  remaining(id: string): number | null {
    const entry = this.entries.get(id);
    return entry ? entry.remaining : null;
  }

  list(): TimerEntry[] {
    return [...this.entries.values()].map((entry) => ({ ...entry }));
  }

  setPaused(paused: boolean): void {
    this.pausedFlag = paused;
  }

  get paused(): boolean {
    return this.pausedFlag;
  }

  /** Advance all timers by dt seconds. Pausing holds remaining values and
   * ignores dt entirely. */
  update(dt: number): void {
    if (this.pausedFlag) return;
    if (!Number.isFinite(dt) || dt <= 0) return;
    for (const entry of [...this.entries.values()]) {
      if (!this.entries.has(entry.id)) continue;
      entry.remaining -= dt;
      if (entry.remaining > 0) continue;
      this.events?.emit("timerExpired", { timerId: entry.id });
      // A listener may have removed or replaced the entry while handling
      // the event; only touch it if it is still the same object.
      if (this.entries.get(entry.id) !== entry) continue;
      if (entry.repeat) {
        entry.remaining = entry.seconds;
      } else {
        this.entries.delete(entry.id);
      }
    }
  }

  clear(): void {
    this.entries.clear();
  }
}
