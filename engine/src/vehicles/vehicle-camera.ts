/** A3.4 (deferred from A3.3): vehicle chase camera (distance 5.5→8 m and
 * FOV 70→82 with speed) and the driver's-seat camera. Pure math on
 * three.js vectors; a collision ray keeps the chase camera out of walls. */

import * as THREE from "three";
import RAPIER from "@dimforge/rapier3d-compat";

import type { Car } from "./car";

export type VehicleCameraMode = "chase" | "seat";

export class VehicleCamera {
  mode: VehicleCameraMode = "chase";
  private readonly pos = new THREE.Vector3();
  private readonly look = new THREE.Vector3();
  private smoothHeading = 0;
  private ready = false;

  constructor(
    private readonly cam: THREE.PerspectiveCamera,
    private readonly world: RAPIER.World,
  ) {}

  cycleMode(): VehicleCameraMode {
    this.mode = this.mode === "chase" ? "seat" : "chase";
    this.ready = false;
    return this.mode;
  }

  /** Reset smoothing (call when entering a vehicle). */
  reset(): void { this.ready = false; }

  update(dt: number, car: Car): void {
    const d = car.def.chaseCamera;
    const st = car.state();
    const ax = car.axes();
    const o = car.body.translation();
    const t = THREE.MathUtils.clamp(st.speedMs / car.def.engine.topSpeedCap, 0, 1);

    if (this.mode === "seat") {
      const s = car.seat();
      this.cam.position.set(s.x, s.y + 0.55, s.z);
      this.cam.lookAt(
        s.x + ax.forward[0] * 10, s.y + 0.55 + ax.forward[1] * 10, s.z + ax.forward[2] * 10,
      );
      this.cam.fov = THREE.MathUtils.lerp(d.fovMin, d.fovMax, t * 0.6);
      this.cam.updateProjectionMatrix();
      return;
    }

    // heading lags the car so the camera swings out in corners; flat (yaw only)
    const heading = Math.atan2(ax.forward[0], -ax.forward[2]);
    if (!this.ready) this.smoothHeading = heading;
    let dh = heading - this.smoothHeading;
    dh = Math.atan2(Math.sin(dh), Math.cos(dh));
    this.smoothHeading += dh * (1 - Math.exp(-5 * dt));
    const fx = Math.sin(this.smoothHeading), fz = -Math.cos(this.smoothHeading);

    const dist = THREE.MathUtils.lerp(d.distanceMin, d.distanceMax, t);
    const target = new THREE.Vector3(o.x, o.y + 1.2, o.z);
    const want = new THREE.Vector3(o.x - fx * dist, o.y + 1.2 + 1.6 + t * 0.4, o.z - fz * dist);

    // collision ray from the target toward the wanted position
    const dir = want.clone().sub(target);
    const len = dir.length();
    dir.divideScalar(len);
    const hit = this.world.castRay(
      new RAPIER.Ray(target, dir), len + 0.3, true,
      undefined, undefined, car.chassis, car.body,
    );
    if (hit) want.copy(target).addScaledVector(dir, Math.max(1.0, hit.timeOfImpact - 0.3));

    if (this.ready) this.pos.lerp(want, 1 - Math.exp(-12 * dt));
    else this.pos.copy(want);
    this.look.copy(target).addScaledVector(new THREE.Vector3(fx, 0, fz), 3);
    this.ready = true;

    this.cam.position.copy(this.pos);
    this.cam.lookAt(this.look);
    this.cam.fov = THREE.MathUtils.lerp(d.fovMin, d.fovMax, t);
    this.cam.updateProjectionMatrix();
  }
}
