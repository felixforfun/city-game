/** Data-driven Zeppelin NT airships circling above the city.
 *
 * Placement, orbit size, altitude, livery and registration come from
 * `content/world.json` (`zeppelins`). Two real Lake Constance airships are
 * modelled: the ZF Zeppelin D-LZNT ("Next Generation Mobility"/"NOW.") and
 * the Goodyear Zeppelin D-LZFN. Motion is deterministic from time so tests
 * and screenshots reproduce the same positions. */

import * as THREE from "three";

import {
  buildZeppelinModel,
  type ZeppelinBuild,
  type ZeppelinLiveryId,
} from "./zeppelin-meshes";

export interface ZeppelinSpec {
  id: string;
  name?: string;
  registration: string;
  livery: ZeppelinLiveryId;
  center: [number, number];
  rx: number;
  rz: number;
  rotationDeg: number;
  altitudeM: number;
  speedMps: number;
  direction: 1 | -1;
  phase: number;
  bobM: number;
  bobPeriodS: number;
  seed: number;
}

export interface ZeppelinPose {
  x: number;
  y: number;
  z: number;
  headingRad: number;
  bankRad: number;
  pitchRad: number;
}

const MAX_ZEPPELINS = 4;
const ID_RE = /^zeppelin_[a-z0-9_]+$/;
const REG_RE = /^D-[A-Z]{4}$/;
const LIVERIES = new Set<ZeppelinLiveryId>(["zf", "goodyear"]);

function clamp(v: unknown, fallback: number, min: number, max: number): number {
  if (typeof v !== "number" || !Number.isFinite(v)) return fallback;
  return Math.max(min, Math.min(max, v));
}

function vec2(v: unknown): [number, number] | null {
  if (!Array.isArray(v) || v.length < 2) return null;
  const x = Number(v[0]);
  const z = Number(v[1]);
  if (!Number.isFinite(x) || !Number.isFinite(z)) return null;
  return [x, z];
}

/** Parse `world.json.zeppelins`, dropping malformed entries. */
export function parseZeppelins(raw: unknown): ZeppelinSpec[] {
  const world = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const list = world.zeppelins;
  if (!Array.isArray(list)) return [];
  const out: ZeppelinSpec[] = [];
  for (const item of list) {
    if (out.length >= MAX_ZEPPELINS) break;
    if (!item || typeof item !== "object") continue;
    const s = item as Record<string, unknown>;
    const id = typeof s.id === "string" ? s.id : "";
    const registration = typeof s.registration === "string" ? s.registration : "";
    const livery = typeof s.livery === "string" ? s.livery : "";
    const center = vec2(s.center);
    if (!ID_RE.test(id) || !REG_RE.test(registration)) continue;
    if (!LIVERIES.has(livery as ZeppelinLiveryId) || !center) continue;
    const direction = s.direction === -1 ? -1 : 1;
    out.push({
      id,
      name: typeof s.name === "string" ? s.name : undefined,
      registration,
      livery: livery as ZeppelinLiveryId,
      center,
      rx: clamp(s.rx, 360, 60, 2000),
      rz: clamp(s.rz, 260, 60, 2000),
      rotationDeg: clamp(s.rotation_deg, 0, -180, 180),
      altitudeM: clamp(s.altitude_m, 140, 40, 600),
      speedMps: clamp(s.speed_mps, 22, 3, 60),
      direction,
      phase: clamp(s.phase, 0, -1e6, 1e6),
      bobM: clamp(s.bob_m, 2.5, 0, 15),
      bobPeriodS: clamp(s.bob_period_s, 38, 5, 300),
      seed: clamp(s.seed, 1, -1e6, 1e6),
    });
  }
  return out;
}

/** Deterministic orbit pose at time t (seconds). Heading follows the
 * ellipse tangent so the nose (+Z) always points along the flight path. */
export function zeppelinPoseAt(spec: ZeppelinSpec, t: number): ZeppelinPose {
  const meanR = Math.max(1, (spec.rx + spec.rz) / 2);
  const angular = (spec.speedMps / meanR) * spec.direction;
  const theta = spec.phase + t * angular;
  const lx = Math.cos(theta) * spec.rx;
  const lz = Math.sin(theta) * spec.rz;
  const dlx = -Math.sin(theta) * spec.rx * angular;
  const dlz = Math.cos(theta) * spec.rz * angular;
  const rot = (spec.rotationDeg * Math.PI) / 180;
  const cos = Math.cos(rot);
  const sin = Math.sin(rot);
  const x = spec.center[0] + lx * cos - lz * sin;
  const z = spec.center[1] + lx * sin + lz * cos;
  const vx = dlx * cos - dlz * sin;
  const vz = dlx * sin + dlz * cos;
  const headingRad = Math.atan2(vx, vz);
  const wobble = (t / spec.bobPeriodS) * Math.PI * 2 + spec.seed;
  const y = spec.altitudeM + Math.sin(wobble) * spec.bobM;
  const bankRad = -spec.direction * 0.045
    + Math.sin(t * 0.11 + spec.seed) * 0.02;
  const pitchRad = Math.cos(wobble) * 0.014;
  return { x, y, z, headingRad, bankRad, pitchRad };
}

export interface ZeppelinSnapshot {
  id: string;
  registration: string;
  livery: ZeppelinLiveryId;
  x: number;
  y: number;
  z: number;
  headingDeg: number;
}

export class ZeppelinLayer {
  readonly group = new THREE.Group();
  private readonly scene: THREE.Scene;
  private readonly entries: Array<{
    spec: ZeppelinSpec;
    node: THREE.Group;
    build: ZeppelinBuild;
  }> = [];
  private time = 0;

  constructor(scene: THREE.Scene, specs: readonly ZeppelinSpec[]) {
    this.scene = scene;
    this.group.name = "zeppelins";
    for (const spec of specs) {
      const build = buildZeppelinModel(spec);
      build.group.name = spec.id;
      build.group.rotation.order = "YXZ";
      this.group.add(build.group);
      this.entries.push({ spec, node: build.group, build });
    }
    this.update(0);
    scene.add(this.group);
  }

  get count(): number {
    return this.entries.length;
  }

  update(dt: number): void {
    this.time += Math.max(0, Number.isFinite(dt) ? dt : 0);
    for (const entry of this.entries) {
      const pose = zeppelinPoseAt(entry.spec, this.time);
      entry.node.position.set(pose.x, pose.y, pose.z);
      entry.node.rotation.set(pose.pitchRad, pose.headingRad, pose.bankRad, "YXZ");
      for (const prop of entry.build.propellers) {
        prop.node.rotation.z += prop.speed * dt;
      }
    }
  }

  snapshot(): ZeppelinSnapshot[] {
    return this.entries.map(({ spec, node }) => ({
      id: spec.id,
      registration: spec.registration,
      livery: spec.livery,
      x: node.position.x,
      y: node.position.y,
      z: node.position.z,
      headingDeg: ((THREE.MathUtils.radToDeg(node.rotation.y) % 360) + 360) % 360,
    }));
  }

  dispose(): void {
    this.scene.remove(this.group);
    for (const entry of this.entries) entry.build.dispose();
    this.entries.length = 0;
    this.group.clear();
  }
}
