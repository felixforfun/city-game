/** A3.1: the single Rapier world (card: one world, gravity −9.81) with
 * the collision-group vocabulary used across gameplay systems. */

import RAPIER from "@dimforge/rapier3d-compat";

export type PhysicsGroup = "world" | "player" | "vehicles" | "cargo" | "triggers";

/** Bit values for the 5 group slots (card A3.1). */
export const GROUP_BITS: Record<PhysicsGroup, number> = {
  world: 1 << 0,
  player: 1 << 1,
  vehicles: 1 << 2,
  cargo: 1 << 3,
  triggers: 1 << 4,
};

/** Rapier InteractionGroups: membership in the high 16 bits, filter
 * (collidable-with mask) in the low 16. */
export function interactionGroups(
  memberships: PhysicsGroup[],
  filters: PhysicsGroup[],
): number {
  let m = 0;
  for (const g of memberships) m |= GROUP_BITS[g];
  let f = 0;
  for (const g of filters) f |= GROUP_BITS[g];
  return (m << 16) | f;
}

export interface PhysicsWorld {
  world: RAPIER.World;
  /** Groups for static world geometry (terrain, buildings, props). */
  worldGroups: number;
  /** Groups for the player capsule (collides with world + triggers). */
  playerGroups: number;
  /** Groups for vehicles. */
  vehicleGroups: number;
}

export async function createPhysicsWorld(): Promise<PhysicsWorld> {
  await RAPIER.init();
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  // world collides with everything physical; player/vehicles see world
  // and triggers but not each other's internals via separate filters.
  return {
    world,
    worldGroups: interactionGroups(["world"], ["world", "player", "vehicles", "cargo"]),
    playerGroups: interactionGroups(["player"], ["world", "triggers"]),
    vehicleGroups: interactionGroups(["vehicles"], ["world", "cargo"]),
  };
}
