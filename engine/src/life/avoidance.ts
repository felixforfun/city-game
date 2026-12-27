/** Shared hazard body for ambient life avoidance (player capsule or the
 * player's driven car). Coordinates are frame x/z metres; optional velocity
 * lets agents predict a passing car and dive aside / crash instead of only
 * reacting to the current centre point. */
export interface LifeHazard {
  x: number;
  z: number;
  radius: number;
  /** World-space velocity in m/s (0 when omitted / stationary). */
  vx?: number;
  vz?: number;
  /** "vehicle" hazards can crash ambient traffic on contact. */
  kind?: "player" | "vehicle";
}
