import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import * as THREE from "three";

import {
  CHARACTER_URLS,
  ORIGINAL_PLAYER_URL,
  PLAYER_CHARACTER_URL,
} from "../src/life/models";
import {
  createPlayerNpc,
  parsePlayerNpc,
  playerNpcLookYaw,
  playerNpcYaw,
} from "../src/life/player-npc";

function readGlb(path: URL): { json: Record<string, unknown>; bin: Uint8Array } {
  const buf = readFileSync(path);
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  expect(view.getUint32(0, true)).toBe(0x46546c67); // "glTF"
  expect(view.getUint32(4, true)).toBe(2);
  let off = 12;
  let json: Record<string, unknown> | null = null;
  let bin: Uint8Array | null = null;
  while (off < buf.byteLength) {
    const len = view.getUint32(off, true);
    const type = view.getUint32(off + 4, true);
    const data = buf.subarray(off + 8, off + 8 + len);
    if (type === 0x4e4f534a) json = JSON.parse(new TextDecoder().decode(data));
    else if (type === 0x004e4942) bin = new Uint8Array(data);
    off += 8 + len;
  }
  expect(json).not.toBeNull();
  expect(bin).not.toBeNull();
  return { json: json!, bin: bin! };
}

describe("player avatar model and NPC placement", () => {
  it("uses player_me.glb for the player while keeping the original for the NPC/crowd", () => {
    expect(PLAYER_CHARACTER_URL).toMatch(/player_me\.glb$/);
    expect(ORIGINAL_PLAYER_URL).toMatch(/man_tshirt\.glb$/);
    expect(CHARACTER_URLS).toHaveLength(6);
    expect(CHARACTER_URLS).toContain(ORIGINAL_PLAYER_URL);
    expect(CHARACTER_URLS).not.toContain(PLAYER_CHARACTER_URL);
  });

  it("ships a valid derived GLB with rig, clips and a baked 1024 atlas", () => {
    const { json, bin } = readGlb(
      new URL("../assets/models/characters/player_me.glb", import.meta.url),
    );
    const animations = json.animations as Array<{ name: string }>;
    expect(animations.map((a) => a.name).sort()).toEqual(["Idle", "run", "walk"]);
    const skins = json.skins as Array<{ joints: number[] }>;
    expect(skins).toHaveLength(1);
    expect(skins[0]!.joints).toHaveLength(24);
    const meshes = json.meshes as Array<{ primitives: Array<{ attributes: Record<string, number>; indices: number }> }>;
    expect(meshes[0]!.primitives[0]!.attributes).toHaveProperty("JOINTS_0");
    expect(meshes[0]!.primitives[0]!.attributes).toHaveProperty("WEIGHTS_0");
    const accessors = json.accessors as Array<{ count: number; type: string; min?: number[]; max?: number[] }>;
    const pos = accessors[meshes[0]!.primitives[0]!.attributes.POSITION!]!;
    expect(pos.count).toBe(9572);
    expect(pos.max![1]).toBeLessThan(1.85);
    expect(pos.min![1]).toBeCloseTo(0, 2);
    const idx = accessors[meshes[0]!.primitives[0]!.indices]!;
    expect(idx.count).toBe(36000);
    const images = json.images as Array<{ bufferView: number; mimeType?: string }>;
    const views = json.bufferViews as Array<{ byteOffset?: number; byteLength: number }>;
    const baseColorView = views[images[1]!.bufferView]!;
    expect(images[1]!.mimeType).toBe("image/jpeg");
    expect(baseColorView.byteLength).toBeGreaterThan(100_000);
    expect((baseColorView.byteOffset ?? 0) + baseColorView.byteLength)
      .toBeLessThanOrEqual(bin.byteLength);
    const buffers = json.buffers as Array<{ byteLength: number }>;
    expect(buffers[0]!.byteLength).toBeLessThanOrEqual(bin.byteLength);
  });

  it("parses world.json player_npc and converts compass heading to model yaw", () => {
    const valid = {
      player_npc: {
        id: "npc_original_player",
        place: { pos: [-191.19, 230.48], src: "tool:spawn-clear-offset" },
        heading_deg: 127.4,
      },
    };
    const spec = parsePlayerNpc(valid);
    expect(spec).toEqual({
      id: "npc_original_player", x: -191.19, z: 230.48, headingDeg: 127.4,
    });
    const lindau = JSON.parse(
      readFileSync(new URL("../../cities/lindau/content/world.json", import.meta.url), "utf8"),
    ) as unknown;
    const placed = parsePlayerNpc(lindau);
    expect(placed).not.toBeNull();
    // Near the default spawn (-189.2, 232): visible within a few metres.
    expect(Math.hypot(placed!.x + 189.2, placed!.z - 232)).toBeLessThan(5);
    // Negative controls: malformed or missing blocks are ignored safely.
    expect(parsePlayerNpc(null)).toBeNull();
    expect(parsePlayerNpc({})).toBeNull();
    expect(parsePlayerNpc({ player_npc: { ...valid.player_npc, id: "bad" } })).toBeNull();
    expect(parsePlayerNpc({ player_npc: { ...valid.player_npc, place: { pos: [1] } } })).toBeNull();
    expect(parsePlayerNpc({ player_npc: { ...valid.player_npc, heading_deg: "east" } })).toBeNull();
    // Compass: 0 = north (-Z), 90 = east (+X), 180 = south (+Z).
    const forward = (deg: number) => {
      const yaw = playerNpcYaw(deg);
      return [Math.sin(yaw), Math.cos(yaw)];
    };
    expect(forward(0)[0]).toBeCloseTo(0, 5);
    expect(forward(0)[1]).toBeCloseTo(-1, 5);
    expect(forward(90)[0]).toBeCloseTo(1, 5);
    expect(forward(90)[1]).toBeCloseTo(0, 5);
    expect(forward(180)[1]).toBeCloseTo(1, 5);
    expect(playerNpcYaw(-90)).toBeCloseTo(playerNpcYaw(270), 5);
  });

  it("idles and looks around in place; hidden until terrain exists", () => {
    const scene = new THREE.Group();
    const head = new THREE.Group();
    head.name = "Head";
    scene.add(head);
    // A small real quaternion track proves the mixer drives the head too.
    const idle = new THREE.AnimationClip("Idle", 1, [
      new THREE.QuaternionKeyframeTrack(
        "Head.quaternion",
        [0, 1],
        [0, 0, 0, 1, 0, 0.05, 0, 0.99875],
      ),
    ]);
    const template = { scene, animations: [idle] };
    const spec = { id: "npc_original_player", x: 3, z: -4, headingDeg: 90 };
    const npc = createPlayerNpc(template, spec);
    const holder = npc.root.children[0]!;
    const clonedHead = npc.root.getObjectByName("Head")!;
    expect(npc.root.name).toBe("player-npc:npc_original_player");
    expect(holder.rotation.y).toBeCloseTo(playerNpcYaw(90), 5);

    // Terrain not ready yet: stays hidden and never floats at y=0.
    expect(npc.update(0.5, () => null)).toBe(false);
    expect(npc.root.visible).toBe(false);

    expect(npc.update(0.1, () => 3.5)).toBe(true);
    expect(npc.root.visible).toBe(true);
    expect(npc.root.position.toArray()).toEqual([3, 3.5, -4]);
    const first = clonedHead.quaternion.clone();
    expect(npc.update(0.4, () => 3.5)).toBe(true);
    const second = clonedHead.quaternion.clone();
    expect(second.angleTo(first)).toBeGreaterThan(0.01);
    // In place: no walking/spawning movement; only the small body sway.
    expect(npc.root.position.x).toBe(3);
    expect(npc.root.position.z).toBe(-4);
    expect(Math.abs(holder.rotation.y - playerNpcYaw(90))).toBeLessThan(0.08);

    // Look-around is a gentle deterministic oscillation around forward.
    for (const t of [0, 1.3, 4.7, 12.9, 100]) {
      expect(Math.abs(playerNpcLookYaw(t))).toBeLessThan(0.6);
    }
    expect(playerNpcLookYaw(3.3)).not.toBeCloseTo(playerNpcLookYaw(0), 2);
    // Negative control: bad dt cannot introduce NaN or move the NPC.
    npc.update(Number.NaN, () => 3.5);
    npc.update(-2, () => 3.5);
    expect(Number.isFinite(npc.root.position.x)).toBe(true);
    expect(Number.isFinite(clonedHead.quaternion.x)).toBe(true);
    expect(npc.update(0, () => null)).toBe(false);
    expect(npc.root.visible).toBe(false);
    npc.dispose();
    expect(npc.root.parent).toBeNull();
  });
});
