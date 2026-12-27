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
  /** Physical groups for the player capsule. Vehicles are deliberately
   * excluded: a kinematic capsule pushing dynamic cars sent them flying;
   * the character controller still queries vehicles as obstacles. */
  playerGroups: number;
  /** Groups for vehicles (world, cargo and other vehicles). */
  vehicleGroups: number;
  /** Query groups used by the character controller so the player still
   * cannot walk through vehicles without physically shoving them. */
  playerQueryGroups: number;
}

export async function createPhysicsWorld(): Promise<PhysicsWorld> {
  await RAPIER.init();
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  // Solid interactions: world geometry collides with the player and cars,
  // cars collide with each other (crashed ambient cars carry kinematic
  // colliders in the "vehicles" group), while triggers stay query-only. The
  // player capsule itself only collides with the world; the character
  // controller queries vehicles as obstacles but never pushes them.
  return {
    world,
    worldGroups: interactionGroups(["world"], ["world", "player", "vehicles", "cargo"]),
    playerGroups: interactionGroups(["player"], ["world", "triggers"]),
    // The player bit in the vehicle filter is only matched by the character
    // controller's query groups (the capsule's physical filter prevents any
    // solver contact with vehicles, so cars are never pushed).
    vehicleGroups: interactionGroups(["vehicles"], ["world", "cargo", "vehicles", "player"]),
    playerQueryGroups: interactionGroups(["player"], ["world", "triggers", "vehicles"]),
  };
}
