import { describe, expect, it, vi } from "vitest";
import * as THREE from "three";

import type { ChunkEntry, Manifest } from "../src/world/city-pack";
import {
  ChunkStreamer,
  desiredLod,
  LruCache,
  priorityFor,
  type StreamerOpts,
} from "../src/world/chunk-streamer";

const opts: StreamerOpts = { l0Distance: 300, l1Distance: 1000 };

function chunk(
  id: string,
  tier: ChunkEntry["tier"],
  ix = 0,
  iz = 0,
): ChunkEntry {
  return {
    id,
    ix,
    iz,
    tier,
    district: "",
    files: { l0: `chunks/${id}/l0.glb`, l1: `chunks/${id}/l1.glb`,
             l2: `chunks/${id}/l2.glb` },
  };
}

function manifestWith(chunks: ChunkEntry[]): Manifest {
  return {
    city: "_fixture",
    version: "test",
    frame: { crs: "EPSG:25832", origin: [500000, 5300000], h0: 100 },
    chunkSize: 250,
    chunks,
  };
}

function packWith(chunks: ChunkEntry[]) {
  const manifest = manifestWith(chunks);
  return {
    manifest,
    content: {},
    i18n: {},
    url: (rel: string) => `http://test/${rel}`,
    file: (rel: string) => `http://test/build/${rel}`,
  };
}

describe("desiredLod (A2.2 rule 1)", () => {
  it("L0 within l0 distance, L1 within l1, L2 beyond", () => {
    expect(desiredLod(100, "hero", opts)).toBe("l0");
    expect(desiredLod(500, "hero", opts)).toBe("l1");
    expect(desiredLod(1500, "hero", opts)).toBe("l2");
  });

  it("a background chunk never loads L0", () => {
    expect(desiredLod(50, "background", opts)).toBe("l1");
    expect(desiredLod(50, "surrounding", opts)).toBe("l1");
  });
});

describe("priorityFor (A2.2 rule 2)", () => {
  it("moving towards a chunk lowers its priority", () => {
    const centre = new THREE.Vector2(1000, 0);
    const pos = new THREE.Vector2(0, 0);
    const still = priorityFor(centre, pos, new THREE.Vector2());
    const towards = priorityFor(
      centre,
      pos,
      new THREE.Vector2(30, 0), // 30 m/s straight at the chunk
    );
    const away = priorityFor(centre, pos, new THREE.Vector2(-30, 0));
    expect(towards).toBeLessThan(still);
    expect(away).toBeGreaterThan(still);
    // 2 s lookahead: towards = dist - 0.5*30*2 = dist - 30
    expect(still - towards).toBeCloseTo(30);
  });
});

describe("LruCache", () => {
  it("evicts least recently used", () => {
    const lru = new LruCache(2);
    expect(lru.add("a")).toBeNull();
    expect(lru.add("b")).toBeNull();
    lru.touch("a");
    expect(lru.add("c")).toBe("b");
    expect(lru.add("d")).toBe("a");
  });
});

function fakeEntry() {
  return {
    scene: new THREE.Group(),
    dispose: vi.fn(),
  };
}

describe("ChunkStreamer behaviour", () => {
  function streamerWithLoader(
    chunks: ChunkEntry[],
    extra: Partial<StreamerOpts> = {},
  ) {
    const loads: string[] = [];
    const entry = fakeEntry();
    const loader = vi.fn(async (url: string) => {
      loads.push(url);
      await new Promise((r) => setTimeout(r, 1));
      return { scene: new THREE.Group(), dispose: entry.dispose };
    });
    const streamer = new ChunkStreamer(packWith(chunks), loader, {
      l0Distance: 300,
      l1Distance: 1000,
      ...extra,
    });
    return { streamer, loads, entry, loader };
  }

  it("respects the 4-concurrent-fetch limit", async () => {
    const chunks = Array.from({ length: 10 }, (_, i) =>
      chunk(`c_${i}_0`, "hero", i, 0));
    const { streamer, loader } = streamerWithLoader(chunks, {
      unloadBeyond: 1e9, // keep every chunk in interest for this test
    });
    const pos = new THREE.Vector2(0, 0);
    streamer.update(pos);
    expect(streamer.stats().pending).toBeLessThanOrEqual(4);
    await vi.waitFor(() => expect(loader).toHaveBeenCalledTimes(10));
    expect(streamer.stats().visible).toBe(10);
  });

  it("keeps the old LOD until the new one is loaded", async () => {
    const chunks = [chunk("c_0_0", "hero")];
    const { streamer, loader } = streamerWithLoader(chunks);
    streamer.update(new THREE.Vector2(0, 0));       // L0
    await vi.waitFor(() => expect(streamer.stats().visible).toBe(1));
    // move to L1 range: old L0 stays visible while L1 loads
    streamer.update(new THREE.Vector2(500, 0));
    expect(streamer.stats().visible).toBe(1);       // no hole
    await vi.waitFor(() => expect(loader).toHaveBeenCalledTimes(2));
    expect(streamer.stats().visible).toBe(1);       // swapped, not doubled
  });

  it("loads a chunk at most once across LOD changes", async () => {
    const chunks = [chunk("c_0_0", "hero")];
    const { streamer, loader } = streamerWithLoader(chunks);
    streamer.update(new THREE.Vector2(0, 0));       // L0 load starts
    streamer.update(new THREE.Vector2(500, 0));     // L1 wanted, still loading
    streamer.update(new THREE.Vector2(0, 0));       // back in L0 range
    await vi.waitFor(() => expect(streamer.stats().pending).toBe(0));
    expect(loader).toHaveBeenCalledTimes(1);        // no duplicate fetch
    expect(streamer.object.children.length).toBe(1);
  });

  it("emits chunk:loaded / chunk:unloaded", async () => {
    const chunks = [chunk("c_0_0", "hero", 0, 0), chunk("c_1_0", "hero", 1, 0)];
    const { streamer } = streamerWithLoader(chunks);
    const loaded: string[] = [];
    const unloaded: string[] = [];
    streamer.on("chunk:loaded", (e) => loaded.push(e.id));
    streamer.on("chunk:unloaded", (e) => unloaded.push(e.id));
    streamer.update(new THREE.Vector2(0, 0));
    await vi.waitFor(() => expect(loaded.length).toBe(2));
    streamer.update(new THREE.Vector2(9000, 0));    // beyond unload radius
    await vi.waitFor(() => expect(unloaded.length).toBe(2));
  });

  it("serves repeated loads from the LRU cache (no refetch)", async () => {
    const chunks = [chunk("c_0_0", "hero")];
    const { streamer, loader } = streamerWithLoader(chunks);
    streamer.update(new THREE.Vector2(0, 0));
    await vi.waitFor(() => expect(loader).toHaveBeenCalledTimes(1));
    streamer.update(new THREE.Vector2(9000, 0));    // unload -> cache
    await vi.waitFor(() => expect(streamer.stats().visible).toBe(0));
    streamer.update(new THREE.Vector2(0, 0));       // back in range
    await vi.waitFor(() => expect(streamer.stats().visible).toBe(1));
    expect(loader).toHaveBeenCalledTimes(1);        // cached, not refetched
  });

  it("prioritises located large entries by bbox and sorts bbox-less ones last", () => {
    const pack = packWith([chunk("c_0_0", "hero", 0, 0)]);
    pack.manifest.large = [
      { id: "b_nobbox", files: { l0: "large/b_nobbox_l0.glb" } },
      { id: "b_at_origin", bbox: [0, 0, 10, 10],
        files: { l0: "large/b_at_origin_l0.glb" } },
    ];
    const streamer = new ChunkStreamer(pack, async () => fakeEntry(), opts);
    streamer.update(new THREE.Vector2(0, 0));
    const ids = streamer.lastQueueForTest.map((q) => q.id);
    expect(ids[0]).toBe("b_at_origin");   // bbox near focus: priority ~0
    expect(ids[1]).toBe("c_0_0");         // chunk next (~176 m)
    expect(ids[2]).toBe("b_nobbox");      // missing bbox: penalised last
  });

  it("disposes evicted cache entries", async () => {
    const chunks = Array.from({ length: 14 }, (_, i) =>
      chunk(`c_${i}_0`, "hero", i, 0));
    const { streamer, entry } = streamerWithLoader(chunks, {
      unloadBeyond: 10000, // all 14 load; the fly-away then unloads all
    });
    const pos = new THREE.Vector2(0, 0);
    streamer.update(pos);
    await vi.waitFor(() => expect(streamer.stats().visible).toBe(14));
    // fly beyond the unload radius: all unload, 12 stay cached, 2 disposed
    streamer.update(new THREE.Vector2(90000, 0));
    await vi.waitFor(() => expect(entry.dispose).toHaveBeenCalledTimes(2));
  });
});
