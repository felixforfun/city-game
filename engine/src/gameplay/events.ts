/** A5.1-thin typed event bus. Events are the shared language between
 * gameplay systems (zones, timers, activity runs, host and HUD). */

import type { Medal, Vec3 } from "./types";

export interface GameEvents {
  enterZone: { zoneId: string; bodyId: string };
  exitZone: { zoneId: string; bodyId: string };
  vehicleEnter: { vehicleId: string };
  vehicleExit: { vehicleId: string };
  interact: { targetId: string };
  itemPicked: { item: string; stopIndex?: number };
  itemDropped: { item: string; stopIndex?: number };
  photoTaken: { targetId: string };
  dialogueEnded: { dialogueId: string };
  activityEnded: {
    activityId: string;
    status: "success" | "fail";
    metric: number;
    medal: Medal | null;
  };
  timerExpired: { timerId: string };
  discovered: { landmarkId: string; position?: Vec3 };
}

export type EventType = keyof GameEvents;
export type EventHandler<K extends EventType> = (event: GameEvents[K]) => void;

export class GameEventBus {
  private readonly handlers = new Map<EventType, Set<EventHandler<never>>>();

  on<K extends EventType>(type: K, handler: EventHandler<K>): () => void {
    let set = this.handlers.get(type);
    if (!set) {
      set = new Set();
      this.handlers.set(type, set);
    }
    set.add(handler as EventHandler<never>);
    return () => this.off(type, handler);
  }

  once<K extends EventType>(type: K, handler: EventHandler<K>): () => void {
    const off = this.on(type, (event) => {
      off();
      handler(event);
    });
    return off;
  }

  off<K extends EventType>(type: K, handler: EventHandler<K>): void {
    const set = this.handlers.get(type);
    if (!set) return;
    set.delete(handler as EventHandler<never>);
    if (set.size === 0) this.handlers.delete(type);
  }

  /** Deliver to a snapshot of listeners so a listener may unsubscribe while
   * handling an event without skipping its neighbour. */
  emit<K extends EventType>(type: K, event: GameEvents[K]): void {
    const set = this.handlers.get(type);
    if (!set) return;
    for (const handler of [...set]) {
      (handler as EventHandler<K>)(event);
    }
  }

  listenerCount(type?: EventType): number {
    if (type) return this.handlers.get(type)?.size ?? 0;
    let total = 0;
    for (const set of this.handlers.values()) total += set.size;
    return total;
  }

  clear(): void {
    this.handlers.clear();
  }
}
