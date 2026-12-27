import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import * as THREE from "three";

import {
  ZEPPELIN_LIVERIES,
  buildZeppelinModel,
  createLiveryTexture,
} from "../src/world/zeppelin-meshes";
import {
  parseZeppelins,
  zeppelinPoseAt,
  ZeppelinLayer,
  type ZeppelinSpec,
} from "../src/world/zeppelins";

const zf: ZeppelinSpec = {
  id: "zeppelin_zf",
  registration: "D-LZNT",
  livery: "zf",
  center: [-60, 120],
  rx: 360,
  rz: 260,
  rotationDeg: 20,
  altitudeM: 140,
  speedMps: 22,
  direction: 1,
  phase: 0.3,
  bobM: 2.5,
  bobPeriodS: 38,
  seed: 3,
};

const goodyear: ZeppelinSpec = {
  ...zf,
  id: "zeppelin_goodyear",
  registration: "D-LZFN",
  livery: "goodyear",
  center: [120, -30],
  rx: 440,
  rz: 310,
  rotationDeg: -25,
  altitudeM: 175,
  speedMps: 19,
  phase: 3.6,
  seed: 11,
};

describe("zeppelin content and parser", () => {
  it("parses valid airships and drops malformed entries", () => {
    const parsed = parseZeppelins({
      zeppelins: [
        {
          id: "zeppelin_zf", registration: "D-LZNT", livery: "zf",
          center: [-60, 120], rx: 360, rz: 260, altitude_m: 140,
          speed_mps: 22, rotation_deg: 20, phase: 0.3, bob_m: 2.5,
          bob_period_s: 38, seed: 3,
        },
        { id: "zeppelin_bad", registration: "N123", livery: "zf", center: [0, 0] },
        { id: "zeppelin_bad2", registration: "D-LZXX", livery: "unknown", center: [0, 0] },
        { id: "zeppelin_bad3", registration: "D-LZXX", livery: "goodyear", center: [0] },
        null,
      ],
    });
    expect(parsed).toHaveLength(1);
    expect(parsed[0]!.registration).toBe("D-LZNT");
    expect(parsed[0]!.livery).toBe("zf");
    expect(parsed[0]!.direction).toBe(1);
    expect(parseZeppelins(null)).toEqual([]);
    expect(parseZeppelins({ zeppelins: "bad" })).toEqual([]);
  });

  it("Lindau content ships both researched airships and verified facts", () => {
    const world = JSON.parse(readFileSync(
      fileURLToPath(new URL("../../cities/lindau/content/world.json", import.meta.url)),
      "utf8",
    ));
    const specs = parseZeppelins(world);
    expect(specs.map((s) => s.registration)).toEqual(["D-LZNT", "D-LZFN"]);
    expect(specs.map((s) => s.livery)).toEqual(["zf", "goodyear"]);
    expect(specs.every((s) => s.altitudeM > 100)).toBe(true);
    const facts = JSON.parse(readFileSync(
      fileURLToPath(new URL("../../cities/lindau/content/facts.json", import.meta.url)),
      "utf8",
    )).facts as Array<{ id: string; verified: boolean; sources: Array<{ url: string }> }>;
    for (const id of [
      "fact_zeppelin_nt", "fact_zeppelin_zf_dlznt", "fact_zeppelin_goodyear_dlzfn",
    ]) {
      const fact = facts.find((f) => f.id === id);
      expect(fact, id).toBeTruthy();
      expect(fact!.verified).toBe(true);
      expect(fact!.sources.length).toBeGreaterThan(0);
      expect(fact!.sources[0]!.url.startsWith("https://")).toBe(true);
    }
  });
});

describe("zeppelin livery and motion", () => {
  it("uses the researched ZF and Goodyear liveries", () => {
    expect(ZEPPELIN_LIVERIES.zf.slogan).toBe("Next Generation Mobility");
    expect(ZEPPELIN_LIVERIES.zf.badgeText).toBe("NOW.");
    expect(ZEPPELIN_LIVERIES.zf.roundelText).toBe("ZF");
    expect(ZEPPELIN_LIVERIES.zf.primary.toLowerCase()).toBe("#0b3d91");
    expect(ZEPPELIN_LIVERIES.goodyear.slogan).toBe("GOODYEAR");
    expect(ZEPPELIN_LIVERIES.goodyear.accent.toLowerCase()).toBe("#f1c232");
  });

  it("keeps each airship on its deterministic orbit with tangent heading", () => {
    const a = zeppelinPoseAt(zf, 12.5);
    const b = zeppelinPoseAt(zf, 12.5);
    expect(a).toEqual(b);
    expect(Math.abs(a.y - zf.altitudeM)).toBeLessThanOrEqual(zf.bobM + 1e-9);
    const dt = 0.5;
    const next = zeppelinPoseAt(zf, 12.5 + dt);
    const vx = (next.x - a.x) / dt;
    const vz = (next.z - a.z) / dt;
    const speed = Math.hypot(vx, vz);
    // Ellipse tangent speed differs slightly from the nominal cruise speed.
    expect(speed).toBeGreaterThan(zf.speedMps * 0.6);
    expect(speed).toBeLessThan(zf.speedMps * 1.4);
    const expectedHeading = Math.atan2(vx, vz);
    const wrap = (x: number) => Math.atan2(Math.sin(x), Math.cos(x));
    expect(Math.abs(wrap(a.headingRad - expectedHeading))).toBeLessThan(0.05);
    // negative control: reversing direction visits the same ellipse point at
    // negative time with the opposite velocity
    const reverse = { ...zf, direction: -1 as const };
    const ra = zeppelinPoseAt(reverse, 12.5);
    const rn = zeppelinPoseAt(reverse, 12.5 + dt);
    const fa = zeppelinPoseAt(zf, -12.5);
    const fn = zeppelinPoseAt(zf, -12.5 + dt);
    expect(ra.x).toBeCloseTo(fa.x, 6);
    expect(ra.z).toBeCloseTo(fa.z, 6);
    expect((rn.x - ra.x) * (fn.x - fa.x) + (rn.z - ra.z) * (fn.z - fa.z))
      .toBeLessThan(0);
  });

  it("builds two procedural hulls with outward winding, props and livery metadata", () => {
    const scene = new THREE.Scene();
    const layer = new ZeppelinLayer(scene, [zf, goodyear]);
    expect(layer.count).toBe(2);
    expect(layer.group.name).toBe("zeppelins");
    const ship = layer.group.getObjectByName("zeppelin_zf")!;
    expect(ship.userData.registration).toBe("D-LZNT");
    expect(ship.userData.livery).toBe("zf");
    expect(ship.getObjectByName("hull")).toBeTruthy();
    expect(ship.getObjectByName("gondola")).toBeTruthy();
    expect(ship.getObjectByName("prop:zeppelin_zf:port")).toBeTruthy();
    expect(ship.getObjectByName("prop:zeppelin_zf:starboard")).toBeTruthy();
    expect(ship.getObjectByName("prop:zeppelin_zf:stern")).toBeTruthy();
    expect(ship.children.filter((c) => c.name === "fin")).toHaveLength(4);

    // Hull triangles must face outward; an inverted winding would make the
    // envelope invisible from outside (see-through building class of bug).
    const hull = ship.getObjectByName("hull") as THREE.Mesh;
    const geo = hull.geometry as THREE.BufferGeometry;
    const pos = geo.getAttribute("position");
    const idx = geo.getIndex()!;
    const a = new THREE.Vector3();
    const b = new THREE.Vector3();
    const c = new THREE.Vector3();
    const n = new THREE.Vector3();
    let checked = 0;
    for (let i = 0; i < idx.count; i += 3) {
      a.fromBufferAttribute(pos, idx.getX(i));
      b.fromBufferAttribute(pos, idx.getX(i + 1));
      c.fromBufferAttribute(pos, idx.getX(i + 2));
      n.subVectors(b, a).cross(c.clone().sub(a));
      if (n.lengthSq() < 1e-6) continue;
      const mid = a.clone().add(b).add(c).multiplyScalar(1 / 3);
      expect(n.dot(mid)).toBeGreaterThan(0);
      checked++;
    }
    expect(checked).toBeGreaterThan(500);

    // Layer animation moves the airships and spins the propellers.
    const before = layer.snapshot();
    const prop = ship.getObjectByName("prop:zeppelin_zf:port")!;
    const spin0 = prop.rotation.z;
    layer.update(0.5);
    const after = layer.snapshot();
    expect(after[0]!.x).not.toBe(before[0]!.x);
    expect(after[0]!.y).toBeGreaterThan(100);
    expect(prop.rotation.z).not.toBe(spin0);
    expect(scene.children).toContain(layer.group);

    layer.dispose();
    expect(scene.children).not.toContain(layer.group);
    expect(layer.count).toBe(0);
  });

  it("negative control: no specs builds no meshes", () => {
    const scene = new THREE.Scene();
    const layer = new ZeppelinLayer(scene, []);
    expect(layer.count).toBe(0);
    expect(layer.group.children).toHaveLength(0);
    layer.update(1);
    layer.dispose();
  });

  it("paints sponsor lettering on the lower flanks for ground readability", () => {
    const g = globalThis as unknown as Record<string, unknown>;
    const savedDoc = g.document;
    const calls: Array<{ text: string; x: number; y: number }> = [];
    let tx = 0, ty = 0, sx = 1, sy = 1;
    const stack: Array<[number, number, number, number]> = [];
    const ctx = {
      fillStyle: "", strokeStyle: "", lineWidth: 1, font: "",
      textAlign: "", textBaseline: "",
      save() { stack.push([tx, ty, sx, sy]); },
      restore() { [tx, ty, sx, sy] = stack.pop() ?? [0, 0, 1, 1]; },
      translate(x: number, y: number) { tx += sx * x; ty += sy * y; },
      scale(x: number, y: number) { sx *= x; sy *= y; },
      fillRect() {}, beginPath() {}, closePath() {}, fill() {}, stroke() {},
      moveTo() {}, lineTo() {}, quadraticCurveTo() {}, arc() {}, ellipse() {},
      fillText(text: string, x: number, y: number) {
        calls.push({ text, x: tx + sx * x, y: ty + sy * y });
      },
    };
    const canvas = { width: 0, height: 0, getContext: () => ctx };
    g.document = { createElement: () => canvas };
    try {
      createLiveryTexture("zf", "D-LZNT");
      createLiveryTexture("goodyear", "D-LZFN");
    } finally {
      g.document = savedDoc;
    }
    const atLower = (text: string, y: number) =>
      calls.some((c) => c.text === text && Math.abs(c.y - y) <= 3);
    for (const y of [448, 64]) {
      for (const text of ["Next Generation Mobility", "NOW.", "D-LZNT"]) {
        expect(atLower(text, y), `zf ${text} @${y}`).toBe(true);
      }
      for (const text of ["GOOD", "YEAR", "D-LZFN"]) {
        expect(atLower(text, y), `goodyear ${text} @${y}`).toBe(true);
      }
    }
    // Lower ZF roundels sit clear of the upper pair (no double-circle overlap).
    expect(atLower("ZF", 462)).toBe(true);
    expect(atLower("ZF", 50)).toBe(true);
    expect(calls.some((c) => c.text === "ZF" && Math.abs(c.y - 448) <= 3)).toBe(false);
    // negative control: upper-hull lettering is still painted too
    expect(calls.some((c) => c.text === "GOOD" && c.y < 320)).toBe(true);
  });

  it("headless model builder falls back to flat livery colours without a canvas", () => {
    const build = buildZeppelinModel({ id: "zeppelin_test", registration: "D-LZNT", livery: "zf" });
    const hull = build.group.getObjectByName("hull") as THREE.Mesh;
    const mat = hull.material as THREE.MeshStandardMaterial;
    expect(mat.map).toBeNull();
    expect(mat.color.getHexString()).toBe("eef1f5");
    expect(build.propellers).toHaveLength(3);
    build.dispose();
  });
});
