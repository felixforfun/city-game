/** Kinematic Rapier colliders for crashed ambient traffic. Ambient cars are
 * visual agents until they crash; the wreck then gets a solid body that
 * follows its slide/rotation so the driven car and player cannot pass
 * through it. The body is removed when the car recovers to its lane. */

import RAPIER from "@dimforge/rapier3d-compat";

import type { TrafficCarState } from "./traffic-sim";

/** Front (+X) length, height and width of each ambient car model, measured
 * from the GLBs in `assets/models/cars/` (index order matches
 * `models.CAR_MODEL_URLS`). */
export const CAR_COLLIDER_DIMS = [
  { length: 3.73, height: 1.24, width: 1.78 }, // cop
  { length: 4.22, height: 1.18, width: 1.81 }, // normalcar1
  { length: 3.31, height: 1.15, width: 1.64 }, // normalcar2
  { length: 4.21, height: 1.53, width: 2.11 }, // suv
  { length: 4.01, height: 1.15, width: 1.80 }, // porsche 911 ambient
  { length: 4.01, height: 1.15, width: 1.80 }, // porsche 911 ambient
  { length: 4.22, height: 1.31, width: 1.81 }, // taxi
  { length: 5.68, height: 1.79, width: 2.39 }, // cybertruck ambient
  { length: 3.98, height: 1.40, width: 1.75 }, // vw golf gti ambient
] as const;

interface CarBody {
  body: RAPIER.RigidBody;
  collider: RAPIER.Collider;
}

export class AmbientCarColliders {
  private readonly bodies = new Map<number, CarBody>();

  constructor(
    private readonly world: RAPIER.World,
    private readonly groups: number,
  ) {}

  get count(): number {
    return this.bodies.size;
  }

  has(index: number): boolean {
    return this.bodies.has(index);
  }

  body(index: number): RAPIER.RigidBody | undefined {
    return this.bodies.get(index)?.body;
  }

  /** Create/update/remove wreck bodies from the current traffic snapshot. */
  sync(
    cars: readonly TrafficCarState[],
    heightAt: (x: number, z: number) => number | null,
  ): void {
    for (let i = 0; i < cars.length; i++) {
      const car = cars[i]!;
      const existing = this.bodies.get(i);
      if (!car.crashed) {
        if (existing) this.remove(i);
        continue;
      }
      const gy = heightAt(car.x, car.z);
      if (gy === null) {
        if (existing) this.remove(i);
        continue;
      }
      const dims = CAR_COLLIDER_DIMS[
        ((car.model % CAR_COLLIDER_DIMS.length) + CAR_COLLIDER_DIMS.length)
        % CAR_COLLIDER_DIMS.length
      ]!;
      const y = gy + dims.height / 2;
      // Car front faces +X; Rapier/Three yaw about +Y maps +X to
      // (cos h, 0, -sin h), matching TrafficSim's heading convention.
      const rotation = {
        x: 0,
        y: Math.sin(car.heading / 2),
        z: 0,
        w: Math.cos(car.heading / 2),
      };
      if (!existing) {
        const body = this.world.createRigidBody(
          RAPIER.RigidBodyDesc.kinematicPositionBased()
            .setTranslation(car.x, y, car.z)
            .setRotation(rotation),
        );
        const collider = this.world.createCollider(
          RAPIER.ColliderDesc.cuboid(
            dims.length / 2, dims.height / 2, dims.width / 2,
          ).setCollisionGroups(this.groups),
          body,
        );
        this.bodies.set(i, { body, collider });
      } else {
        existing.body.setNextKinematicTranslation({ x: car.x, y, z: car.z });
        existing.body.setNextKinematicRotation(rotation);
      }
    }
  }

  private remove(index: number): void {
    const entry = this.bodies.get(index);
    if (!entry) return;
    this.world.removeRigidBody(entry.body);
    this.bodies.delete(index);
  }

  clear(): void {
    for (const index of [...this.bodies.keys()]) this.remove(index);
  }
}
