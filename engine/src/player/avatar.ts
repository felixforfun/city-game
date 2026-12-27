/** Player avatar: animated CC0 character with a capsule fallback until the
 * GLB is ready (or if loading fails). Sits at the capsule centre in main,
 * but positions the model at the feet so walking/running clips stay on the
 * controller's capsule. */

import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";

import { CHARACTER_SCALE, PLAYER_CHARACTER_URL, loadCharacterTemplate } from "../life/models";

export type AvatarClip = "idle" | "walk" | "run" | "jump";

/** Ground speed at which the source Walk/Run clips plant their feet without
 * sliding (measured from foot stance velocity in the Grab3D character GLBs:
 * walk ~1.4 m/s, run ~4.4 m/s). */
export const NATURAL_WALK_SPEED = 1.42;
export const NATURAL_RUN_SPEED = 4.4;

/** Playback rate that keeps stride cadence matched to ground speed. */
export function avatarClipTimeScale(clip: AvatarClip, speedMs: number): number {
  const s = Number.isFinite(speedMs) ? Math.max(0, speedMs) : 0;
  if (clip === "walk") {
    return THREE.MathUtils.clamp(s / NATURAL_WALK_SPEED, 0.55, 1.9);
  }
  if (clip === "run") {
    return THREE.MathUtils.clamp(s / NATURAL_RUN_SPEED, 0.55, 1.9);
  }
  return 1;
}

export interface AvatarState {
  x: number;
  yFeet: number;
  z: number;
  /** Absolute ground speed in m/s. */
  speed: number;
  /** Last horizontal movement direction (unit-ish, either can be 0). */
  moveX: number;
  moveZ: number;
  grounded: boolean;
  running: boolean;
  visible: boolean;
}

/** Pure clip choice so the state machine is testable without WebGL. */
export function selectAvatarClip(state: {
  speed: number;
  grounded: boolean;
  running: boolean;
}): AvatarClip {
  if (!state.grounded) return "jump";
  const speed = Number.isFinite(state.speed) ? Math.max(0, state.speed) : 0;
  if (speed < 0.25) return "idle";
  if (state.running || speed > 5.6) return "run";
  return "walk";
}

function angleLerp(from: number, to: number, t: number): number {
  let diff = (to - from + Math.PI) % (Math.PI * 2) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return from + diff * t;
}

const CLIP_NAMES: Record<AvatarClip, string> = {
  idle: "Idle",
  walk: "Walk",
  run: "Run",
  jump: "Jump",
};

/** Feet offset matching OnFootController's capsule (radius 0.35 + half 0.55). */
const FALLBACK_CENTER_Y = 0.9;

export class PlayerAvatar {
  readonly root = new THREE.Group();
  private readonly holder = new THREE.Group();
  private readonly fallback: THREE.Mesh;
  private mixer: THREE.AnimationMixer | null = null;
  private readonly actions = new Map<AvatarClip, THREE.AnimationAction>();
  private current: AvatarClip | null = null;
  private heading = 0;
  private visible = false;
  loaded = false;

  constructor(opts?: {
    template?: { scene: THREE.Group; animations: THREE.AnimationClip[] };
  }) {
    this.root.name = "player-avatar";
    this.root.add(this.holder);
    this.fallback = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.35, 1.1, 4, 12),
      new THREE.MeshStandardMaterial({ color: 0xd06030, roughness: 0.6 }),
    );
    this.fallback.name = "player-avatar-fallback";
    this.fallback.castShadow = true;
    this.fallback.position.y = FALLBACK_CENTER_Y;
    this.holder.add(this.fallback);
    this.setVisible(false);

    // Test seam: a prebuilt template can bypass the network loader.
    if (opts?.template) this.installTemplate(opts.template);
  }

  /** Load the GLB player model; failures leave the capsule fallback. */
  async load(url = PLAYER_CHARACTER_URL): Promise<boolean> {
    try {
      const template = await loadCharacterTemplate(url, new GLTFLoader());
      this.installTemplate(template);
      return true;
    } catch (err) {
      console.warn("player avatar failed; using capsule fallback:", err);
      return false;
    }
  }

  private installTemplate(template: {
    scene: THREE.Group;
    animations: THREE.AnimationClip[];
  }): void {
    if (this.loaded) return;
    const scene = template.scene;
    scene.scale.setScalar(CHARACTER_SCALE);
    scene.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (mesh.isMesh) mesh.castShadow = true;
    });
    this.holder.add(scene);
    this.fallback.visible = false;
    this.loaded = true;
    const mixer = new THREE.AnimationMixer(scene);
    this.mixer = mixer;
    for (const [key, name] of Object.entries(CLIP_NAMES) as Array<[AvatarClip, string]>) {
      let clip = THREE.AnimationClip.findByName(template.animations, name);
      if (!clip && key === "jump") {
        // Rigged source assets ship Walk/Run only; reuse a run frame as a
        // distinct one-shot pose instead of dropping to the bind pose.
        const fallback = THREE.AnimationClip.findByName(template.animations, "Run")
          ?? THREE.AnimationClip.findByName(template.animations, "Walk")
          ?? THREE.AnimationClip.findByName(template.animations, "Idle");
        if (fallback) {
          clip = fallback.clone();
          clip.name = name;
        }
      }
      if (!clip) continue;
      const action = mixer.clipAction(clip);
      if (key === "jump") {
        action.setLoop(THREE.LoopOnce, 1);
        action.clampWhenFinished = true;
      }
      this.actions.set(key, action);
    }
    this.setClip("idle");
  }

  setVisible(visible: boolean): void {
    this.visible = visible;
    this.root.visible = visible;
  }

  /** Point the model along a horizontal world direction without moving. */
  face(dirX: number, dirZ: number): void {
    if (Math.hypot(dirX, dirZ) < 1e-4) return;
    this.heading = Math.atan2(dirX, dirZ);
    this.holder.rotation.y = this.heading;
  }

  get isVisible(): boolean {
    return this.visible;
  }

  /** Current clip name (debug/tests). */
  get clip(): AvatarClip | null {
    return this.current;
  }

  private setClip(next: AvatarClip): void {
    if (this.current === next) return;
    const prev = this.current ? this.actions.get(this.current) : null;
    const action = this.actions.get(next);
    if (prev && prev !== action) prev.fadeOut(0.16);
    if (action) {
      action.reset();
      action.setEffectiveWeight(1);
      action.fadeIn(0.16);
      action.play();
    }
    this.current = next;
  }

  update(dt: number, state: AvatarState): void {
    this.setVisible(state.visible);
    this.root.position.set(state.x, state.yFeet, state.z);
    const moving = Math.hypot(state.moveX, state.moveZ);
    if (moving > 1e-4) {
      const target = Math.atan2(state.moveX, state.moveZ);
      const blend = dt > 0 ? 1 - Math.exp(-12 * dt) : 1;
      this.heading = angleLerp(this.heading, target, blend);
      this.holder.rotation.y = this.heading;
    }
    if (!this.loaded || !this.mixer) return;
    const clip = selectAvatarClip(state);
    // While jumping, don't cut the one-shot animation on the next frame.
    if (!(this.current === "jump" && !state.grounded && clip === "jump")) {
      this.setClip(clip);
    }
    const walk = this.actions.get("walk");
    const run = this.actions.get("run");
    if (walk) walk.timeScale = avatarClipTimeScale("walk", state.speed);
    if (run) run.timeScale = avatarClipTimeScale("run", state.speed);
    if (dt > 0) this.mixer.update(dt);
  }

  dispose(): void {
    this.mixer?.stopAllAction();
    this.root.removeFromParent();
    this.root.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (mesh.isMesh) {
        mesh.geometry.dispose();
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const mat of mats) mat?.dispose();
      }
    });
  }
}

export function createPlayerAvatar(): PlayerAvatar {
  return new PlayerAvatar();
}
