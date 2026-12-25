/** A2.1 quality profiles (desktop / tablet) from the A2 card table. */

export interface Profile {
  id: "desktop" | "tablet";
  pixelRatioCap: number;
  shadowMapSize: number;
  /** L0 / L1 load distances in metres. */
  l0Distance: number;
  l1Distance: number;
  farPlane: number;
  fogEnd: number;
  propDensity: number;
  antialias: boolean;
  /** Pedestrians per 100 m of footway / max animated within 60 m. */
  crowdDensity: number;
  crowdAnimatedMax: number;
}

export const DESKTOP: Profile = {
  id: "desktop",
  pixelRatioCap: 1.8,
  shadowMapSize: 2048,
  l0Distance: 300,
  l1Distance: 1000,
  farPlane: 4000,
  fogEnd: 4000,
  propDensity: 1.0,
  antialias: true,
  crowdDensity: 1.5,
  crowdAnimatedMax: 120,
};

export const TABLET: Profile = {
  id: "tablet",
  pixelRatioCap: 1.5,
  shadowMapSize: 1024,
  l0Distance: 220,
  l1Distance: 700,
  farPlane: 2500,
  fogEnd: 2500,
  propDensity: 0.6,
  antialias: false, // rely on pixel ratio
  crowdDensity: 1.0,
  crowdAnimatedMax: 60,
};

const PROFILES: Record<Profile["id"], Profile> = {
  desktop: DESKTOP,
  tablet: TABLET,
};

/** Resolve a profile id, defaulting to desktop (with UA hint for tablet). */
export function resolveProfile(id: string): Profile {
  // "mobile" is accepted as an alias for the lighter tablet profile
  // (phones have no profile of their own in the A2 table).
  if (id === "tablet" || id === "desktop") return PROFILES[id];
  if (id === "mobile") return TABLET;
  if (id === "auto") {
    return isTabletLike() ? TABLET : DESKTOP;
  }
  return DESKTOP;
}

export function isTabletLike(): boolean {
  if (typeof navigator === "undefined") return false;
  return /iPad|Android(?!.*Mobile)|Tablet/i.test(navigator.userAgent);
}

/** One-line summary for the debug overlay. */
export function describeProfile(p: Profile): string {
  return (
    `profile ${p.id} · px≤${p.pixelRatioCap} · shadows ${p.shadowMapSize} · ` +
    `L0≤${p.l0Distance} L1≤${p.l1Distance} · far ${p.farPlane} · ` +
    `props ${p.propDensity} · aa ${p.antialias ? "on" : "off"}`
  );
}
