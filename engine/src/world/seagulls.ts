/** Seagulls: small procedural flocks circling above the harbour and lake.
 * Flock centres come from content/harbor.json (`seagulls`), so the module
 * stays generic; birds flap, bank and glide deterministically from time. */

import * as THREE from "three";

export interface SeagullFlockSpec {
  center: [number, number];
  radius: number;
  height: number;
  count: number;
  speed: number;
  seed: number;
}

const MAX_FLOCKS = 8;
const MAX_COUNT = 24;

function num(v: unknown, fallback: number, min: number, max: number): number {
  if (typeof v !== "number" || !Number.isFinite(v)) return fallback;
  return Math.max(min, Math.min(max, v));
}

/** Parse the optional `seagulls` content array, dropping malformed ones. */
export function parseSeagullFlocks(raw: unknown): SeagullFlockSpec[] {
  const src = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const list = src.seagulls;
  if (!Array.isArray(list)) return [];
  const out: SeagullFlockSpec[] = [];
  for (const item of list) {
    if (out.length >= MAX_FLOCKS) break;
    if (!item || typeof item !== "object") continue;
    const s = item as Record<string, unknown>;
    const c = s.center;
    if (!Array.isArray(c) || c.length < 2) continue;
    const x = Number(c[0]);
    const z = Number(c[1]);
    if (!Number.isFinite(x) || !Number.isFinite(z)) continue;
    out.push({
      center: [x, z],
      radius: num(s.radius, 35, 8, 240),
      height: num(s.height, 12, 3, 90),
      count: Math.round(num(s.count, 9, 1, MAX_COUNT)),
      speed: num(s.speed, 0.16, 0.03, 0.8),
      seed: num(s.seed, 1, 0, 100000),
    });
  }
  return out;
}

export interface SeagullPose {
  x: number;
  y: number;
  z: number;
  heading: number;
  bank: number;
  flap: number;
  glide: number;
}

function hash01(seed: number, i: number, salt: number): number {
  const v = Math.sin((seed + 1) * 12.9898 + (i + 1) * 78.233 + salt * 37.719) * 43758.5453;
  return v - Math.floor(v);
}

/** Deterministic bird pose at time t (seconds); altitude is relative to the
 * flock base height. Every bird has its own phase, orbit offset and wobble. */
export function seagullPoseAt(
  flock: SeagullFlockSpec,
  index: number,
  t: number,
  baseY = 0,
): SeagullPose {
  const p1 = hash01(flock.seed, index, 1);
  const p2 = hash01(flock.seed, index, 2);
  const p3 = hash01(flock.seed, index, 3);
  const dir = index % 2 === 0 ? 1 : -1;
  const radius = flock.radius * (0.62 + p1 * 0.55);
  const angular = flock.speed * (0.8 + p2 * 0.45) * dir;
  const phase = p3 * Math.PI * 2 + t * angular;
  // Gentle ellipse + radial drift keeps the flock loose instead of a ring.
  const rx = radius * (1 + 0.12 * Math.sin(p1 * 9 + t * 0.11));
  const rz = radius * (0.72 + p2 * 0.35) * (1 + 0.1 * Math.cos(p2 * 7 + t * 0.09));
  const cx = flock.center[0] + Math.cos(p1 * 6.28) * flock.radius * 0.35;
  const cz = flock.center[1] + Math.sin(p2 * 6.28) * flock.radius * 0.35;
  const x = cx + Math.cos(phase) * rx;
  const z = cz + Math.sin(phase) * rz;
  // Derivative of the orbit gives heading; ellipses make birds bank in turns.
  const dx = -Math.sin(phase) * rx * angular;
  const dz = Math.cos(phase) * rz * angular;
  const heading = Math.atan2(dx, dz);
  const bank = -dir * (0.18 + 0.08 * Math.sin(t * 0.7 + p1 * 6));
  const y = baseY + flock.height
    + Math.sin(t * (0.23 + p2 * 0.12) + p1 * 6.28) * 1.6
    + Math.sin(phase * 2) * 0.4;
  // Flap in bursts with short glides.
  const burst = Math.sin(t * 0.17 + p1 * 8);
  const glide = burst > 0.45 ? 1 : 0;
  const flap = Math.sin(t * (5.2 + p2 * 1.6) + p3 * 6.28);
  return { x, y, z, heading, bank, flap, glide };
}

const BODY_GEO = new THREE.SphereGeometry(0.5, 8, 6);
const WING_GEO = (() => {
  const g = new THREE.BufferGeometry();
  // Flat tapered wing spanning local +X with grey tips painted per vertex.
  const v = new Float32Array([
    0, 0, 0, 1.25, 0.05, 0.22, 0.72, 0.02, -0.28,
    0, 0, 0, 0.72, 0.02, -0.28, 1.25, 0.05, 0.22,
  ]);
  const c = new Float32Array([
    0.93, 0.92, 0.88, 0.5, 0.52, 0.56, 0.62, 0.63, 0.66,
    0.93, 0.92, 0.88, 0.62, 0.63, 0.66, 0.5, 0.52, 0.56,
  ]);
  g.setAttribute("position", new THREE.BufferAttribute(v, 3));
  g.setAttribute("color", new THREE.BufferAttribute(c, 3));
  g.computeVertexNormals();
  return g;
})();

const BODY_MAT = new THREE.MeshStandardMaterial({ color: 0xf4f3ee, roughness: 0.82 });
const WING_MAT = new THREE.MeshStandardMaterial({
  vertexColors: true, roughness: 0.85, side: THREE.DoubleSide,
});

const _p = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3();
const _e = new THREE.Euler();
const _m = new THREE.Matrix4();
const _local = new THREE.Matrix4();
const _wing = new THREE.Matrix4();
const _wingScale = new THREE.Matrix4();

export class SeagullLayer {
  readonly group = new THREE.Group();
  private readonly byFlock: Array<{ spec: SeagullFlockSpec; birds: SeagullPose[] }> = [];
  private readonly bodies: THREE.InstancedMesh | null = null;
  private readonly wings: THREE.InstancedMesh[] = [];
  private elapsed = 0;
  readonly baseY: number;

  constructor(scene: THREE.Scene, flocks: readonly SeagullFlockSpec[], baseY = 0) {
    this.group.name = "seagulls";
    this.baseY = baseY;
    const total = flocks.reduce((n, f) => n + f.count, 0);
    if (total > 0) {
      const body = new THREE.InstancedMesh(BODY_GEO, BODY_MAT, total);
      body.name = "seagull-bodies";
      body.frustumCulled = false;
      body.castShadow = false;
      this.group.add(body);
      this.bodies = body;
      const wing = new THREE.InstancedMesh(WING_GEO, WING_MAT, total * 2);
      wing.name = "seagull-wings";
      wing.frustumCulled = false;
      this.group.add(wing);
      this.wings.push(wing);
    }
    let k = 0;
    for (const spec of flocks) {
      const birds: SeagullPose[] = [];
      for (let i = 0; i < spec.count; i++, k++) {
        birds.push(seagullPoseAt(spec, i, 0, baseY));
      }
      this.byFlock.push({ spec, birds });
    }
    this.update(0);
    scene.add(this.group);
  }

  get count(): number {
    return this.byFlock.reduce((n, f) => n + f.spec.count, 0);
  }

  /** Advance the flock simulation and write instance transforms. */
  update(dt: number): void {
    if (dt > 0) this.elapsed += dt;
    const bodies = this.bodies;
    if (!bodies) return;
    let k = 0;
    for (const { spec, birds } of this.byFlock) {
      for (let i = 0; i < spec.count; i++) {
        const pose = seagullPoseAt(spec, i, this.elapsed, this.baseY);
        birds[i] = pose;
        const scale = 0.9 + 0.35 * hash01(spec.seed, i, 4);
        // Bird front is local +Z; bank rolls around Z after heading yaw.
        _e.set(0, pose.heading, pose.bank, "YXZ");
        _q.setFromEuler(_e);
        _p.set(pose.x, pose.y, pose.z);
        _s.set(0.55 * scale, 0.42 * scale, 1.35 * scale);
        _m.compose(_p, _q, _s);
        _m.multiply(_local.makeRotationX(Math.PI / 2));
        bodies.setMatrixAt(k, _m);
        const flapAngle = pose.glide ? 0.08 + 0.04 * pose.flap : 0.62 * pose.flap;
        for (let side = 0; side < 2; side++) {
          const sgn = side === 0 ? 1 : -1;
          _local.makeRotationZ(-sgn * flapAngle);
          _local.multiply(_wingScale.makeScale(sgn * scale, scale, scale));
          _wing.copy(_local).premultiply(_m);
          this.wings[0]!.setMatrixAt(k * 2 + side, _wing);
        }
        k++;
      }
    }
    bodies.instanceMatrix.needsUpdate = true;
    for (const w of this.wings) w.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    this.group.removeFromParent();
    this.bodies?.dispose();
    for (const w of this.wings) w.dispose();
  }
}
