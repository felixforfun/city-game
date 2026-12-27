/** Handbrake tyre marks: flat ground quads dropped under the locked rear
 * wheels while the car slides. A ring buffer keeps the geometry bounded, so
 * long drifts leave a finite trail and never grow the scene graph. */

import * as THREE from "three";

import type { Car } from "./car";

export interface SkidContact {
  wheel: number;
  x: number;
  y: number;
  z: number;
}

/** World-space ground contact points of the car's rear tyres. */
export function rearWheelContacts(car: Car): SkidContact[] {
  const q = car.body.rotation();
  const t = car.body.translation();
  const rot = new THREE.Quaternion(q.x, q.y, q.z, q.w);
  const v = new THREE.Vector3();
  const front = car.def.wheels.front;
  const radius = car.def.wheels.radius;
  const out: SkidContact[] = [];
  car.wheels().forEach((w, i) => {
    if (front.includes(i) || !w.inContact) return;
    v.set(
      w.hardPoint[0],
      w.hardPoint[1] - w.suspensionLength - radius,
      w.hardPoint[2],
    ).applyQuaternion(rot);
    out.push({ wheel: i, x: t.x + v.x, y: t.y + v.y, z: t.z + v.z });
  });
  return out;
}

const MARK_Y_OFFSET = 0.025;
const MIN_SEGMENT = 0.07;
const MAX_SEGMENT = 2.0;

export interface SkidMarkOptions {
  maxSegments?: number;
  color?: number;
  opacity?: number;
  width?: number;
}

export class SkidMarkLayer {
  readonly mesh: THREE.Mesh;
  readonly group = new THREE.Group();
  private readonly positions: Float32Array;
  private readonly attribute: THREE.BufferAttribute;
  private readonly maxSegments: number;
  private readonly baseWidth: number;
  private readonly prev = new Map<number, THREE.Vector3>();
  private head = 0;
  private count = 0;
  private disposed = false;

  constructor(parent?: THREE.Object3D | null, opts: SkidMarkOptions = {}) {
    this.maxSegments = Math.max(1, Math.floor(opts.maxSegments ?? 900));
    this.baseWidth = opts.width ?? 0.19;
    this.positions = new Float32Array(this.maxSegments * 6 * 3);
    this.attribute = new THREE.BufferAttribute(this.positions, 3);
    this.attribute.setUsage(THREE.DynamicDrawUsage);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", this.attribute);
    geometry.setDrawRange(0, 0);
    const material = new THREE.MeshBasicMaterial({
      color: opts.color ?? 0x121212,
      transparent: true,
      opacity: opts.opacity ?? 0.58,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
      side: THREE.DoubleSide,
    });
    material.name = "skid-mark";
    this.mesh = new THREE.Mesh(geometry, material);
    this.mesh.name = "skid-marks";
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;
    this.group.name = "skid-marks";
    this.group.add(this.mesh);
    if (parent) parent.add(this.group);
  }

  /** Number of quads currently retained (up to maxSegments). */
  get segments(): number { return this.count; }

  /** Drop one quad between two tyre-contact points. */
  addSegment(
    a: { x: number; y: number; z: number },
    b: { x: number; y: number; z: number },
    width: number,
  ): boolean {
    if (this.disposed) return false;
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const len = Math.hypot(dx, dz);
    if (!Number.isFinite(len) || len < 1e-4) return false;
    const half = Math.max(0.04, width) * 0.5;
    const px = (-dz / len) * half;
    const pz = (dx / len) * half;
    const ay = a.y + MARK_Y_OFFSET;
    const by = b.y + MARK_Y_OFFSET;
    const o = this.head * 18;
    const p = this.positions;
    // a-left, a-right, b-right, a-left, b-right, b-left
    const write = (i: number, x: number, y: number, z: number) => {
      p[o + i] = x;
      p[o + i + 1] = y;
      p[o + i + 2] = z;
    };
    write(0, a.x + px, ay, a.z + pz);
    write(3, a.x - px, ay, a.z - pz);
    write(6, b.x - px, by, b.z - pz);
    write(9, a.x + px, ay, a.z + pz);
    write(12, b.x - px, by, b.z - pz);
    write(15, b.x + px, by, b.z + pz);
    this.head = (this.head + 1) % this.maxSegments;
    this.count = Math.min(this.maxSegments, this.count + 1);
    this.attribute.needsUpdate = true;
    this.mesh.geometry.setDrawRange(0, this.count * 6);
    return true;
  }

  /** Emit marks for a skidding car and return how many quads were added. */
  update(car: Car): number {
    if (this.disposed) return 0;
    const intensity = car.handbrakeSkidLevel();
    if (intensity <= 0.02) {
      this.prev.clear();
      return 0;
    }
    const contacts = rearWheelContacts(car);
    const seen = new Set<number>();
    const width = this.baseWidth + 0.07 * intensity;
    let emitted = 0;
    for (const c of contacts) {
      seen.add(c.wheel);
      const last = this.prev.get(c.wheel);
      if (!last) {
        this.prev.set(c.wheel, new THREE.Vector3(c.x, c.y, c.z));
        continue;
      }
      const d = Math.hypot(c.x - last.x, c.z - last.z);
      if (d < MIN_SEGMENT) continue;
      if (d > MAX_SEGMENT) {
        last.set(c.x, c.y, c.z);
        continue;
      }
      if (this.addSegment(last, c, width)) emitted++;
      last.set(c.x, c.y, c.z);
    }
    for (const wheel of [...this.prev.keys()]) {
      if (!seen.has(wheel)) this.prev.delete(wheel);
    }
    return emitted;
  }

  /** Break trails without removing existing marks (teleport / exit). */
  resetTrails(): void {
    this.prev.clear();
  }

  /** Remove every retained mark and start fresh. */
  clear(): void {
    this.prev.clear();
    this.head = 0;
    this.count = 0;
    this.mesh.geometry.setDrawRange(0, 0);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.prev.clear();
    this.group.removeFromParent();
    this.mesh.geometry.dispose();
    const mats = Array.isArray(this.mesh.material) ? this.mesh.material : [this.mesh.material];
    for (const m of mats) m.dispose();
  }
}
