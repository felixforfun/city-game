/** Shared hazard body for ambient life avoidance (player capsule or the
 * player's driven car). Coordinates are frame x/z metres. */
export interface LifeHazard {
  x: number;
  z: number;
  radius: number;
}
