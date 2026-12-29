/** Dedicated original-player NPC placed from city content (`world.json`
 * `player_npc`). It only idles and looks around: no dialogue, no collision,
 * no part in the ambient crowd pool. */

import * as THREE from "three";
import { clone as cloneSkeleton } from "three/examples/jsm/utils/SkeletonUtils.js";

import { CHARACTER_SCALE, type CharacterTemplate } from "./models";

export interface PlayerNpcSpec {
  id: string;
  x: number;
  z: number;
  /** Compass heading: 0 = north (-z), 90 = east (+x), degrees. */
  headingDeg: number;
}

interface RawPlace {
  pos?: unknown;
}

interface RawPlayerNpc {
  id?: unknown;
  place?: unknown;
  heading_deg?: unknown;
}

function isFiniteNumber(v: unknown): v is number {
  return typeof v === "number" && Number.isFinite(v);
}

/** Parse the optional `player_npc` block of content/world.json. */
export function parsePlayerNpc(world: unknown): PlayerNpcSpec | null {
  if (!world || typeof world !== "object") return null;
  const raw = (world as { player_npc?: unknown }).player_npc as RawPlayerNpc | undefined;
  if (!raw || typeof raw !== "object") return null;
  if (typeof raw.id !== "string" || !/^npc_[a-z0-9_]+$/.test(raw.id)) return null;
  const place = raw.place as RawPlace | undefined;
  if (!place || typeof place !== "object") return null;
  const pos = place.pos;
  if (!Array.isArray(pos) || pos.length !== 2) return null;
  const [x, z] = pos;
  if (!isFiniteNumber(x) || !isFiniteNumber(z)) return null;
  if (!isFiniteNumber(raw.heading_deg)) return null;
  const rawHeading = raw.heading_deg;
  const headingDeg = rawHeading >= 0 && rawHeading < 360
    ? rawHeading
    : ((rawHeading % 360) + 360) % 360;
  return { id: raw.id, x, z, headingDeg };
}

/** Compass heading to model rotation (models face +Z, north is -Z). */
export function playerNpcYaw(headingDeg: number): number {
  const r = (headingDeg * Math.PI) / 180;
  return Math.atan2(Math.sin(r), -Math.cos(r));
}

/** Look-around head yaw in radians at time t (deterministic, slow). */
export function playerNpcLookYaw(t: number): number {
  return 0.34 * Math.sin(t * 0.47) + 0.12 * Math.sin(t * 0.17 + 1.3);
}

export interface PlayerNpc {
  readonly root: THREE.Group;
  readonly spec: PlayerNpcSpec;
  /** Returns false while the terrain under the NPC is not loaded yet. */
  update(dt: number, heightAt: (x: number, z: number) => number | null): boolean;
  dispose(): void;
}

const Y_AXIS = new THREE.Vector3(0, 1, 0);
const _q = new THREE.Quaternion();

export function createPlayerNpc(
  template: CharacterTemplate,
  spec: PlayerNpcSpec,
): PlayerNpc {
  const root = new THREE.Group();
  root.name = `player-npc:${spec.id}`;
  const holder = new THREE.Group();
  holder.name = "player-npc-holder";
  holder.rotation.y = playerNpcYaw(spec.headingDeg);
  root.add(holder);
  root.visible = false;

  const clone = cloneSkeleton(template.scene) as THREE.Group;
  clone.scale.setScalar(CHARACTER_SCALE);
  clone.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.castShadow = true;
    mesh.receiveShadow = false;
    mesh.frustumCulled = false;
  });
  holder.add(clone);

  const mixer = new THREE.AnimationMixer(clone);
  const idleClip = THREE.AnimationClip.findByName(template.animations, "Idle");
  const idle = idleClip ? mixer.clipAction(idleClip) : null;
  idle?.play();

  const head = clone.getObjectByName("Head");
  const headRest = head ? head.quaternion.clone() : null;
  let time = 0;

  return {
    root,
    spec,
    update(dt, heightAt) {
      const y = heightAt(spec.x, spec.z);
      root.visible = y !== null;
      root.position.set(spec.x, y ?? 0, spec.z);
      if (y === null) return false;
      const step = dt > 0 && Number.isFinite(dt) ? dt : 0;
      time += step;
      if (head && headRest) head.quaternion.copy(headRest);
      if (step > 0) mixer.update(step);
      if (head) {
        head.quaternion.multiply(_q.setFromAxisAngle(Y_AXIS, playerNpcLookYaw(time)));
      }
      // Weight shift: the body follows the gaze just slightly.
      holder.rotation.y = playerNpcYaw(spec.headingDeg) + 0.07 * Math.sin(time * 0.23);
      return true;
    },
    dispose() {
      mixer.stopAllAction();
      root.removeFromParent();
    },
  };
}
