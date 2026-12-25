/** A2.2 ChunkStreamer: LOD by distance + tier, velocity-lookahead
 * priority, ≤ 4 concurrent fetches, keep-old-LOD swaps, LRU(12) cache. */

import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";

import type { CityPack, ChunkEntry, Manifest } from "./city-pack";

export type Lod = "l0" | "l1" | "l2";

export interface StreamerOpts {
  l0Distance: number;
  l1Distance: number;
  /** Distance at which a chunk is dropped entirely (LRU-cached). */
  unloadBeyond?: number;
  maxConcurrent?: number;
  cacheSize?: number;
}

/** Desired LOD by distance; a chunk below hero tier never gets L0. */
export function desiredLod(
  dist: number,
  tier: ChunkEntry["tier"],
  opts: StreamerOpts,
): Lod {
  if (dist < opts.l0Distance && tier === "hero") return "l0";
  if (dist < opts.l1Distance) return "l1";
  return "l2";
}

/** Card formula: distance minus a 2 s velocity lookahead along the
 * direction to the chunk (moving towards it pulls it closer). */
export function priorityFor(
  chunkCentre: THREE.Vector2,
  pos: THREE.Vector2,
  vel: THREE.Vector2,
): number {
  const to = chunkCentre.clone().sub(pos);
  const dist = to.length();
  const dir = dist > 1e-6 ? to.clone().divideScalar(dist) : new THREE.Vector2();
  return dist - 0.5 * vel.dot(dir) * 2.0;
}

/** Simple LRU of chunk ids; evicts the least-recently-used first. */
export class LruCache {
  private order: string[] = [];

  constructor(private readonly capacity: number) {}

  has(id: string): boolean {
    return this.order.includes(id);
  }

  touch(id: string): void {
    this.order = this.order.filter((v) => v !== id);
    this.order.push(id);
  }

  add(id: string): string | null {
    if (this.has(id)) {
      this.touch(id);
      return null;
    }
    this.order.push(id);
    if (this.order.length <= this.capacity) return null;
    const evicted = this.order.shift() ?? null;
    if (evicted === id) this.order.pop();
    return evicted;
  }

  get size(): number {
    return this.order.length;
  }
}

export type StreamEvents = {
  /** Fired on first load and on every LOD swap of a visible chunk. */
  "chunk:loaded": { id: string; lod: Lod; object: THREE.Object3D };
  "chunk:unloaded": { id: string };
};

type Listener<K extends keyof StreamEvents> = (
  payload: StreamEvents[K],
) => void;

interface LoadResult {
  scene: THREE.Object3D;
  dispose: () => void;
}

export class ChunkStreamer {
  private readonly pack: CityPack;
  private readonly opts: Required<StreamerOpts>;
  private readonly group = new THREE.Group();
  private readonly loader: (url: string) => Promise<LoadResult>;
  private readonly listeners: {
    [K in keyof StreamEvents]: Set<Listener<K>>;
  } = { "chunk:loaded": new Set(), "chunk:unloaded": new Set() };

  /** chunk id -> currently visible entry (id + loaded object). */
  private readonly visible = new Map<
    string,
    { lod: Lod; entry: LoadResult }
  >();
  /** chunk id -> in-flight lod. */
  private readonly pending = new Map<string, Lod>();
  private readonly cache: LruCache;
  /** chunk id -> last entry + the lod it was loaded for. */
  private readonly cached = new Map<string, { lod: Lod; entry: LoadResult }>();
  private queued: Array<{ id: string; lod: Lod; priority: number }> = [];
  private lastPos = new THREE.Vector2();
  private centresNow = new Map<string, THREE.Vector2>();
  private tiersNow = new Map<string, ChunkEntry["tier"]>();
  /** Test seam: last compute of priorities/queues (for assertions). */
  lastQueueForTest: Array<{ id: string; lod: Lod; priority: number }> = [];

  constructor(
    pack: CityPack,
    loader?: (url: string) => Promise<LoadResult>,
    opts?: Partial<StreamerOpts>,
  ) {
    this.pack = pack;
    this.opts = {
      l0Distance: opts?.l0Distance ?? 300,
      l1Distance: opts?.l1Distance ?? 1000,
      unloadBeyond: opts?.unloadBeyond ?? (opts?.l1Distance ?? 1000) * 2,
      maxConcurrent: opts?.maxConcurrent ?? 4,
      cacheSize: opts?.cacheSize ?? 12,
    };
    this.cache = new LruCache(this.opts.cacheSize);
    this.loader =
      loader ??
      (async (url: string) => {
        const gltf = new GLTFLoader();
        gltf.setMeshoptDecoder(MeshoptDecoder);
        const data = await gltf.loadAsync(url);
        const obj = data.scene;
        return {
          scene: obj,
          dispose: () => {
            obj.traverse((child) => {
              const mesh = child as THREE.Mesh;
              if (mesh.isMesh) {
                mesh.geometry?.dispose();
                const mats = Array.isArray(mesh.material)
                  ? mesh.material
                  : [mesh.material];
                for (const m of mats) {
                  if (!m) continue;
                  for (const value of Object.values(
                    m as unknown as Record<string, unknown>,
                  )) {
                    if (value && (value as THREE.Texture).isTexture) {
                      (value as THREE.Texture).dispose();
                    }
                  }
                  m.dispose();
                }
              }
            });
          },
        };
      });
  }

  get object(): THREE.Object3D {
    return this.group;
  }

  on<K extends keyof StreamEvents>(event: K, fn: Listener<K>): () => void {
    this.listeners[event].add(fn);
    return () => this.listeners[event].delete(fn);
  }

  private emit<K extends keyof StreamEvents>(event: K, payload: StreamEvents[K]) {
    for (const fn of this.listeners[event]) fn(payload);
  }

  private chunkCentre(manifest: Manifest, chunk: ChunkEntry): THREE.Vector2 {
    const s = manifest.chunkSize;
    return new THREE.Vector2((chunk.ix + 0.5) * s, (chunk.iz + 0.5) * s);
  }

  /** Large entries behave like chunks by bbox distance (A2.2 rule 1).
   * Missing bboxes used to collapse every entry to (0, 0), giving them
   * priority 0 at the origin and starving chunk loads; those now sort
   * last instead. */
  private largeCentres(manifest: Manifest): Array<{
    id: string;
    centre: THREE.Vector2;
    tier: ChunkEntry["tier"];
    file: Lod;
    hasBbox: boolean;
  }> {
    return (manifest.large ?? []).map((e) => {
      const b = e.bbox ?? [0, 0, 0, 0];
      return {
        id: e.id,
        centre: new THREE.Vector2((b[0] + b[2]) / 2, (b[1] + b[3]) / 2),
        tier: "hero" as const,
        file: "l0" as Lod,
        hasBbox: e.bbox !== undefined,
      };
    });
  }

  update(pos: THREE.Vector2, vel: THREE.Vector2 = new THREE.Vector2()): void {
    this.lastPos.copy(pos);
    const manifest = this.pack.manifest;
    const centres = new Map<string, THREE.Vector2>();
    const tiers = new Map<string, ChunkEntry["tier"]>();
    const wanted = new Map<string, { lod: Lod; priority: number }>();
    for (const chunk of manifest.chunks) {
      const centre = this.chunkCentre(manifest, chunk);
      centres.set(chunk.id, centre);
      tiers.set(chunk.id, chunk.tier);
      const dist = pos.distanceTo(centre);
      if (dist > this.opts.unloadBeyond) continue;   // out of interest
      const lod = desiredLod(dist, chunk.tier, this.opts);
      const priority = priorityFor(centre, pos, vel);
      if (chunk.files[lod]) wanted.set(chunk.id, { lod, priority });
    }
    for (const big of this.largeCentres(manifest)) {
      centres.set(big.id, big.centre);
      tiers.set(big.id, "hero");
      if (pos.distanceTo(big.centre) < this.opts.l1Distance) {
        wanted.set(big.id, {
          lod: big.file,
          priority: priorityFor(big.centre, pos, vel)
            + (big.hasBbox ? 0 : 1e6),
        });
      }
    }

    // drop what is fully out of interest (LRU keeps it for the return trip)
    for (const [id] of [...this.visible]) {
      const centre = centres.get(id);
      if (!centre || pos.distanceTo(centre) > this.opts.unloadBeyond) {
        this.unload(id);
      }
    }

    // queue what is missing (or needs another lod), nearest first;
    // at most one in-flight load per chunk
    this.queued = [];
    for (const [id, want] of wanted) {
      const current = this.visible.get(id);
      if (current && current.lod === want.lod) continue;
      if (this.pending.has(id)) continue;
      this.queued.push({ id, lod: want.lod, priority: want.priority });
    }
    this.queued.sort((a, b) => a.priority - b.priority);
    this.lastQueueForTest = [...this.queued];
    this.centresNow = centres;
    this.tiersNow = tiers;

    this.pump();
  }

  private pump(): void {
    while (
      this.pending.size < this.opts.maxConcurrent &&
      this.queued.length > 0
    ) {
      const next = this.queued.shift();
      if (!next) break;
      this.startLoad(next.id, next.lod);
    }
  }

  private startLoad(id: string, lod: Lod): void {
    this.pending.set(id, lod);
    const file = this.fileFor(id, lod);
    if (!file) {
      this.pending.delete(id);
      this.pump();
      return;
    }
    const hit = this.cached.get(id);
    const promise =
      hit && hit.lod === lod
        ? Promise.resolve(hit.entry)
        : this.loader(this.pack.file(file));
    void promise
      .then((entry) => {
        this.pending.delete(id);
        this.cached.set(id, { lod, entry });
        // the player may have moved while loading: skip stale swaps
        const centre = this.centresNow.get(id);
        const tier = this.tiersNow.get(id) ?? "hero";
        const dist = centre ? this.lastPos.distanceTo(centre) : 0;
        const stale = dist > this.opts.unloadBeyond ||
          desiredLod(dist, tier, this.opts) !== lod;
        if (!stale) this.swapIn(id, lod, entry);
        this.pump();
      })
      .catch(() => {
        this.pending.delete(id); // keep streaming; retries on next update
        this.pump();
      });
  }

  private fileFor(id: string, lod: Lod): string | undefined {
    const manifest = this.pack.manifest;
    const chunk = manifest.chunks.find((c) => c.id === id);
    if (chunk) return chunk.files[lod];
    const big = (manifest.large ?? []).find((e) => e.id === id);
    if (big) return big.files[lod] ?? big.files.l0;
    return undefined;
  }

  private swapIn(id: string, lod: Lod, entry: LoadResult): void {
    const old = this.visible.get(id);
    this.group.add(entry.scene);
    // keep the old LOD until the new one is in the scene, then drop it
    if (old && old.entry !== entry) {
      this.group.remove(old.entry.scene);
      // free the old lod unless it is the cached copy for the return trip
      if (this.cached.get(id)?.entry !== old.entry) old.entry.dispose();
    }
    this.visible.set(id, { lod, entry });
    this.emit("chunk:loaded", { id, lod, object: entry.scene });
  }

  private unload(id: string): void {
    const current = this.visible.get(id);
    if (!current) return;
    this.visible.delete(id);
    this.group.remove(current.entry.scene);
    this.emit("chunk:unloaded", { id });
    // park in the LRU; evicting the oldest parked entry disposes it
    this.cached.set(id, { lod: current.lod, entry: current.entry });
    const evicted = this.cache.add(id);
    if (evicted && evicted !== id) {
      const ev = this.cached.get(evicted);
      if (ev && !this.visible.has(evicted)) {
        ev.entry.dispose();
        this.cached.delete(evicted);
      }
    }
  }

  /** Visible chunk count / cache stats for the debug overlay. */
  stats(): { visible: number; pending: number; cached: number } {
    return {
      visible: this.visible.size,
      pending: this.pending.size,
      cached: this.cached.size,
    };
  }
}
