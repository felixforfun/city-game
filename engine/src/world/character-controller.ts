/** A3.2: on-foot controller around Rapier's KinematicCharacterController.
 * Capsule (radius 0.35, half-height 0.55), autostep 0.35 m, snap-to-ground
 * 0.5 m, climb ≤45°, slide >50°. Speeds: walk 4.15 m/s, run 7.4 m/s;
 * jump apex ≈1.1 m (v0 = sqrt(2·g·1.1)). Gravity is integrated here —
 * the body is kinematic position based. */

import RAPIER from "@dimforge/rapier3d-compat";

export interface OnFootInput {
  /** World-space horizontal wish direction (not normalised). */
  moveX: number;
  moveZ: number;
  run: boolean;
  jump: boolean;
}

export interface OnFootState {
  x: number;
  y: number;
  z: number;
  grounded: boolean;
}

export const WALK_SPEED = 4.15;
export const RUN_SPEED = 7.4;
const GRAVITY = 9.81;
/** v0 for a 1.1 m apex. */
export const JUMP_VELOCITY = Math.sqrt(2 * GRAVITY * 1.1);
export const CAPSULE_RADIUS = 0.35;
export const CAPSULE_HALF_HEIGHT = 0.55;
/** Feet offset from the body origin (origin at capsule centre). */
export const FEET_OFFSET = CAPSULE_RADIUS + CAPSULE_HALF_HEIGHT;

export class OnFootController {
  readonly body: RAPIER.RigidBody;
  readonly collider: RAPIER.Collider;
  private readonly ctrl: RAPIER.KinematicCharacterController;
  private vy = 0;
  private grounded = false;
  private jumpHeld = false;

  constructor(
    private readonly world: RAPIER.World,
    groups: number,
  ) {
    this.body = world.createRigidBody(
      RAPIER.RigidBodyDesc.kinematicPositionBased(),
    );
    this.collider = world.createCollider(
      RAPIER.ColliderDesc.capsule(CAPSULE_HALF_HEIGHT, CAPSULE_RADIUS)
        .setCollisionGroups(groups),
      this.body,
    );
    this.ctrl = world.createCharacterController(0.01);
    this.ctrl.enableAutostep(0.35, 0.2, false);
    this.ctrl.enableSnapToGround(0.5);
    this.ctrl.setMaxSlopeClimbAngle(45 * Math.PI / 180);
    this.ctrl.setMinSlopeSlideAngle(50 * Math.PI / 180);
    this.ctrl.setSlideEnabled(true);
    this.ctrl.setUp({ x: 0, y: 1, z: 0 });
  }

  /** Place the capsule with its feet at (x, yFeet, z). */
  spawn(x: number, yFeet: number, z: number): void {
    this.body.setTranslation({ x, y: yFeet + FEET_OFFSET, z }, true);
    this.vy = 0;
  }

  /** Advance one fixed step. Returns the resulting state. */
  update(dt: number, input: OnFootInput): OnFootState {
    const t = this.body.translation();
    // horizontal wish velocity
    let vx = input.moveX;
    let vz = input.moveZ;
    const len = Math.hypot(vx, vz);
    if (len > 1) { vx /= len; vz /= len; }
    const speed = input.run ? RUN_SPEED : WALK_SPEED;

    if (this.grounded) {
      if (input.jump && !this.jumpHeld) {
        this.vy = JUMP_VELOCITY;
        this.grounded = false;
      } else {
        this.vy = 0;
      }
    }
    this.jumpHeld = input.jump;
    if (!this.grounded) this.vy -= GRAVITY * dt;

    this.ctrl.computeColliderMovement(this.collider, {
      x: vx * speed * dt, y: this.vy * dt, z: vz * speed * dt,
    });
    const mv = this.ctrl.computedMovement();
    this.body.setNextKinematicTranslation({
      x: t.x + mv.x, y: t.y + mv.y, z: t.z + mv.z,
    });
    this.grounded = this.ctrl.computedGrounded();
    if (this.grounded && this.vy < 0) this.vy = 0;
    const p = this.body.translation();
    return { x: p.x, y: p.y, z: p.z, grounded: this.grounded };
  }

  get isGrounded(): boolean {
    return this.grounded;
  }

  dispose(): void {
    this.world.removeRigidBody(this.body);
  }
}
