import { describe, expect, it } from "vitest";
import * as THREE from "three";

import {
  parseSeagullFlocks,
  seagullPoseAt,
  SeagullLayer,
} from "../src/world/seagulls";

const flock = {
  center: [10, 20] as [number, number],
  radius: 40,
  height: 12,
  count: 8,
  speed: 0.2,
  seed: 4,
};

describe("seagulls", () => {
  it("parses valid flocks and drops malformed entries", () => {
    const parsed = parseSeagullFlocks({
      seagulls: [
        { center: [1, 2], radius: 30, height: 10, count: 5, speed: 0.2, seed: 1 },
        { center: [3], radius: 30 }, // negative: bad center
        { center: ["x", 2] }, // negative: NaN
        null,
      ],
    });
    expect(parsed).toHaveLength(1);
    expect(parsed[0]!.count).toBe(5);
    expect(parseSeagullFlocks(null)).toEqual([]);
    expect(parseSeagullFlocks({ seagulls: "bad" })).toEqual([]);
  });

  it("keeps birds orbiting their flock and deterministic over time", () => {
    const a = seagullPoseAt(flock, 0, 5.5, 2);
    const b = seagullPoseAt(flock, 0, 5.5, 2);
    expect(a).toEqual(b);
    expect(a.y).toBeGreaterThan(2 + flock.height - 3);
    const dist = Math.hypot(a.x - flock.center[0], a.z - flock.center[1]);
    // loose ellipse: inside a generous multiple of the flock radius
    expect(dist).toBeGreaterThan(flock.radius * 0.1);
    expect(dist).toBeLessThan(flock.radius * 2.2);
    const prev = seagullPoseAt(flock, 0, 5.4, 2);
    expect(Math.hypot(a.x - prev.x, a.z - prev.z)).toBeLessThan(4);
  });

  it("builds instanced bodies and wings and advances matrices", () => {
    const scene = new THREE.Scene();
    const layer = new SeagullLayer(scene, [flock], 1);
    expect(layer.count).toBe(8);
    const bodies = layer.group.getObjectByName("seagull-bodies") as THREE.InstancedMesh;
    const wings = layer.group.getObjectByName("seagull-wings") as THREE.InstancedMesh;
    expect(bodies.count).toBe(8);
    expect(wings.count).toBe(16);
    const m0 = new THREE.Matrix4();
    bodies.getMatrixAt(0, m0);
    layer.update(0.5);
    const m1 = new THREE.Matrix4();
    bodies.getMatrixAt(0, m1);
    expect(m0.equals(m1)).toBe(false);
    layer.dispose();
    expect(scene.children).toHaveLength(0);
  });

  it("negative control: no flocks creates no meshes", () => {
    const scene = new THREE.Scene();
    const layer = new SeagullLayer(scene, [], 0);
    expect(layer.count).toBe(0);
    expect(layer.group.children).toHaveLength(0);
    layer.update(1);
    layer.dispose();
  });
});
