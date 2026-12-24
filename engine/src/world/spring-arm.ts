/** A3.3: follow cameras — third-person spring arm with collision ray and
 * smoothing, first-person, and a free orbit fallback. Look is drag/pinch
 * (pointer or right-half touch); C cycles follow → first-person → orbit. */

import * as THREE from "three";
import RAPIER from "@dimforge/rapier3d-compat";

export type CameraMode = "follow" | "first" | "orbit";

export interface FollowCameraOpts {
  /** Desired boom length in third-person, metres (card: 4.5). */
  distance?: number;
  /** Height of the look/head point above the player origin, metres. */
  headHeight?: number;
}

export class FollowCamera {
  mode: CameraMode = "follow";
  yaw = 0;
  pitch = 0.25;
  distance: number;
  readonly headHeight: number;
  private readonly cam: THREE.PerspectiveCamera;
  private readonly world: RAPIER.World;
  private readonly exclude: RAPIER.Collider;
  /** smoothed target (player head) and boom length for the spring arm */
  private smoothTarget = new THREE.Vector3();
  private smoothDistance: number;
  private initialised = false;

  constructor(
    cam: THREE.PerspectiveCamera,
    world: RAPIER.World,
    playerCollider: RAPIER.Collider,
    opts: FollowCameraOpts = {},
  ) {
    this.cam = cam;
    this.world = world;
    this.exclude = playerCollider;
    this.distance = opts.distance ?? 4.5;
    this.smoothDistance = this.distance;
    this.headHeight = opts.headHeight ?? 1.5;
  }

  /** Look delta from a drag: yaw around +y, pitch clamped. */
  look(dx: number, dy: number, sensitivity = 0.005): void {
    this.yaw -= dx * sensitivity;
    this.pitch = THREE.MathUtils.clamp(
      this.pitch + dy * sensitivity, -0.35, Math.PI / 2 - 0.05,
    );
  }

  zoom(factor: number): void {
    this.distance = THREE.MathUtils.clamp(this.distance * factor, 1.2, 400);
  }

  cycleMode(): CameraMode {
    this.mode = this.mode === "follow" ? "first" : this.mode === "first" ? "orbit" : "follow";
    this.initialised = false;
    return this.mode;
  }

  /** Direction the player is facing (horizontal, from yaw). */
  forward(out = new THREE.Vector3()): THREE.Vector3 {
    return out.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
  }

  /**
   * Advance the camera. Player position is the body origin (capsule
   * centre); `dt` smooths the spring arm.
   */
  update(dt: number, player: THREE.Vector3): void {
    const head = player.clone();
    head.y += this.headHeight;

    if (this.mode === "first") {
      this.cam.position.copy(head);
      const dir = new THREE.Vector3(
        -Math.sin(this.yaw) * Math.cos(this.pitch),
        -Math.sin(this.pitch),
        -Math.cos(this.yaw) * Math.cos(this.pitch),
      );
      this.cam.lookAt(head.clone().add(dir));
      return;
    }
    if (this.mode === "orbit") return; // OrbitControls owns the camera

    // third-person spring arm: boom from head, back along the look dir
    const dir = new THREE.Vector3(
      Math.sin(this.yaw) * Math.cos(this.pitch),
      Math.sin(this.pitch),
      Math.cos(this.yaw) * Math.cos(this.pitch),
    );
    let boom = this.distance;
    // collision ray head → camera; clamp so the camera never enters walls
    const ray = new RAPIER.Ray(
      { x: head.x, y: head.y, z: head.z },
      { x: dir.x, y: dir.y, z: dir.z },
    );
    const hit = this.world.castRay(
      ray, this.distance, true, undefined, undefined, this.exclude,
    );
    if (hit) boom = Math.max(0.4, Math.min(boom, hit.timeOfImpact - 0.15));

    if (!this.initialised) {
      this.smoothTarget.copy(head);
      this.smoothDistance = boom;
      this.initialised = true;
    }
    const k = 1 - Math.exp(-dt * 10);
    this.smoothTarget.lerp(head, k);
    this.smoothDistance += (boom - this.smoothDistance) * k;
    this.cam.position.copy(
      this.smoothTarget.clone().addScaledVector(dir, this.smoothDistance),
    );
    this.cam.lookAt(this.smoothTarget);
  }
}
