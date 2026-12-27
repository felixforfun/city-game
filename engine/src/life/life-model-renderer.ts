/** CC0 model renderer for ambient life: one InstancedMesh per car model and
 * one animated skinned character per pedestrian. Kept separate from
 * AmbientLifeLayer so the procedural fallback and model paths stay small. */

import * as THREE from "three";
import { clone as cloneSkeleton } from "three/examples/jsm/utils/SkeletonUtils.js";

import { mulberry32 } from "../core/helpers";
import type { CharacterTemplate } from "./models";
import { CHARACTER_SCALE } from "./models";
import type { PedestrianState } from "./pedestrian-sim";
import type { TrafficCarState } from "./traffic-sim";

const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _base = new THREE.Matrix4();

/** Compose yaw with roll/pitch in the vehicle's local frame (front = +X). */
function placement(
  out: THREE.Matrix4,
  x: number, y: number, z: number,
  heading: number,
  scale = 1,
  roll = 0,
  pitch = 0,
): THREE.Matrix4 {
  _p.set(x, y, z);
  _e.set(roll, heading, pitch, "YXZ");
  _q.setFromEuler(_e);
  _s.set(scale, scale, scale);
  return out.compose(_p, _q, _s);
}

export interface CarModelRenderer {
  readonly group: THREE.Group;
  update(cars: readonly TrafficCarState[], heightAt: (x: number, z: number) => number | null): number;
  dispose(): void;
}

export function createCarModelRenderer(
  cars: readonly TrafficCarState[],
  geometries: readonly THREE.BufferGeometry[],
): CarModelRenderer {
  const group = new THREE.Group();
  const modelCount = geometries.length;
  const perModel = Array.from({ length: modelCount }, () => 0);
  const assignment = cars.map((car) => {
    const model = ((car.model % modelCount) + modelCount) % modelCount;
    const slot = perModel[model]!;
    perModel[model] = slot + 1;
    return { model, slot };
  });
  const material = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.5,
    metalness: 0.12,
  });
  const meshes: Array<THREE.InstancedMesh | null> = [];
  for (let m = 0; m < modelCount; m++) {
    const count = perModel[m]!;
    if (!count) {
      meshes.push(null);
      continue;
    }
    const mesh = new THREE.InstancedMesh(geometries[m]!, material, count);
    mesh.castShadow = true;
    mesh.receiveShadow = false;
    mesh.frustumCulled = false;
    group.add(mesh);
    meshes.push(mesh);
  }
  const slots = assignment.map((a) => ({ mesh: meshes[a.model]!, slot: a.slot }));

  return {
    group,
    update(current, heightAt) {
      let visible = 0;
      for (let i = 0; i < current.length; i++) {
        const car = current[i]!;
        const gy = heightAt(car.x, car.z);
        if (gy !== null) visible++;
        const base = placement(
          _base, car.x, gy ?? 0, car.z, car.heading, 1,
          car.roll ?? 0, car.pitch ?? 0,
        );
        if (gy === null) base.makeScale(0, 0, 0);
        const dest = slots[i];
        if (dest) dest.mesh.setMatrixAt(dest.slot, base);
      }
      for (const mesh of meshes) {
        if (mesh) mesh.instanceMatrix.needsUpdate = true;
      }
      return visible;
    },
    dispose() {
      group.removeFromParent();
      for (const mesh of meshes) mesh?.dispose();
      material.dispose();
    },
  };
}

/** Deterministic template choice from a pedestrian's look palette; includes
 * pants so all six CC0 characters are used evenly across the crowd. */
export function characterVariantFor(
  look: { shirt: number; pants: number; skin: number; hair: number },
  count: number,
): number {
  if (!(count > 0)) return 0;
  const h = look.shirt + look.hair * 3 + look.skin * 5 + look.pants * 7;
  return ((h % count) + count) % count;
}

export interface PedCharacterRenderer {
  readonly group: THREE.Group;
  update(peds: readonly PedestrianState[], heightAt: (x: number, z: number) => number | null): number;
  advance(dt: number): void;
  dispose(): void;
}

/** Pick the one pedestrian that wears the special wandering character:
 * a moving network walker/tourist, never a stationary performer/statue.
 * With a session seed the chosen walker varies between sessions; without
 * one it stays the first candidate for deterministic tests/tools. */
export function specialCharacterPedIndex(
  peds: readonly PedestrianState[],
  seed?: number,
): number {
  const walkers: number[] = [];
  const fallback: number[] = [];
  for (let i = 0; i < peds.length; i++) {
    const role = peds[i]!.role;
    if (role !== undefined && role !== "pedestrian" && role !== "tourist") continue;
    fallback.push(i);
    if (peds[i]!.moving) walkers.push(i);
  }
  const pool = walkers.length ? walkers : fallback;
  if (!pool.length) return -1;
  if (seed === undefined) return pool[0]!;
  const rng = mulberry32((seed ^ 0x6b72616d) >>> 0);
  return pool[Math.min(pool.length - 1, Math.floor(rng() * pool.length))]!;
}

export function createPedCharacterRenderer(
  peds: readonly PedestrianState[],
  templates: readonly CharacterTemplate[],
  special?: CharacterTemplate | null,
  seed?: number,
): PedCharacterRenderer {
  const group = new THREE.Group();
  const instances: Array<{
    holder: THREE.Group;
    mixer: THREE.AnimationMixer;
    idle: THREE.AnimationAction | null;
    walk: THREE.AnimationAction | null;
    visible: boolean;
  } | undefined> = [];
  const specialIndex = special ? specialCharacterPedIndex(peds, seed) : -1;
  for (let pi = 0; pi < peds.length; pi++) {
    const p = peds[pi]!;
    let template: CharacterTemplate | undefined;
    if (pi === specialIndex && special) {
      template = special;
    } else if (templates.length > 0) {
      const variant = characterVariantFor(p.look, templates.length);
      template = templates[variant]!;
    }
    if (!template) continue;
    const clone = cloneSkeleton(template.scene) as THREE.Group;
    clone.scale.setScalar(CHARACTER_SCALE);
    clone.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (mesh.isMesh) {
        mesh.castShadow = true;
        mesh.frustumCulled = false;
      }
    });
    const holder = new THREE.Group();
    if (pi === specialIndex) holder.name = "ped-special";
    holder.add(clone);
    group.add(holder);
    const mixer = new THREE.AnimationMixer(clone);
    const idleClip = THREE.AnimationClip.findByName(template.animations, "Idle");
    const walkClip = THREE.AnimationClip.findByName(template.animations, "Walk");
    const idle = idleClip ? mixer.clipAction(idleClip) : null;
    const walk = walkClip ? mixer.clipAction(walkClip) : null;
    idle?.play();
    if (walk) {
      walk.play();
      walk.setEffectiveWeight(0);
    }
    instances[pi] = { holder, mixer, idle, walk, visible: true };
  }

  return {
    group,
    update(current, heightAt) {
      let visible = 0;
      for (let i = 0; i < current.length; i++) {
        const p = current[i]!;
        const inst = instances[i];
        if (!inst) continue;
        const gy = heightAt(p.x, p.z);
        const show = gy !== null;
        if (show) visible++;
        inst.holder.visible = show;
        inst.visible = show;
        if (!show) continue;
        inst.holder.position.set(p.x, (gy ?? 0) + (p.yOffset ?? 0), p.z);
        // Model front faces +Z, so sideways lean is local Z roll.
        inst.holder.rotation.set(0, p.heading, p.lean ?? 0, "YXZ");
        inst.holder.scale.setScalar(p.scale);
        if (inst.walk && inst.idle) {
          inst.walk.setEffectiveWeight(p.moving ? 1 : 0);
          inst.idle.setEffectiveWeight(p.moving ? 0 : 1);
          // Match the Walk clip's natural stride (about 1 m/s) so feet don't slide.
          inst.walk.timeScale = THREE.MathUtils.clamp(p.speed / 1.0, 0.5, 1.8);
        }
      }
      return visible;
    },
    advance(dt) {
      if (!(dt > 0)) return;
      for (const inst of instances) {
        if (inst?.visible) inst.mixer.update(dt);
      }
    },
    dispose() {
      group.removeFromParent();
      for (const inst of instances) {
        if (!inst) continue;
        inst.mixer.stopAllAction();
        inst.holder.removeFromParent();
      }
    },
  };
}
