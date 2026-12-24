/** Shared deterministic helpers; mirrored by pipeline/citycompiler/util (A0.5). */

export type Rng = () => number;

const FNV_OFFSET = 0x811c9dc5;
const FNV_PRIME = 0x01000193;

export function fnv1a32(text: string): number {
  const bytes = new TextEncoder().encode(text);
  let hash = FNV_OFFSET;
  for (const byte of bytes) {
    hash ^= byte;
    hash = Math.imul(hash, FNV_PRIME) >>> 0;
  }
  return hash >>> 0;
}

export function mulberry32(seed: number): Rng {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function seeded(seed: number, elementId: string): Rng {
  return mulberry32(fnv1a32(`${seed}|${elementId}`));
}

/** Compass heading (degrees, 0 = north) to three.js yaw (radians). */
export function headingToYaw(deg: number): number {
  return (-deg * Math.PI) / 180;
}

export interface Frame {
  origin_e: number;
  origin_n: number;
  h0: number;
}

/** Source CRS metres + height to game axes: x = E-E0, y = H-h0, z = -(N-N0). */
export function frameFromUTM(
  e: number,
  n: number,
  h: number,
  frame: Frame,
): [number, number, number] {
  return [e - frame.origin_e, h - frame.h0, -(n - frame.origin_n)];
}

/** Inverse of frameFromUTM. */
export function utmFromFrame(
  x: number,
  y: number,
  z: number,
  frame: Frame,
): [number, number, number] {
  return [x + frame.origin_e, frame.origin_n - z, y + frame.h0];
}

/** Chunk id on the S-metre grid: floor(x / S), floor(z / S). */
export function chunkOf(x: number, z: number, size: number): string {
  return `c_${Math.floor(x / size)}_${Math.floor(z / size)}`;
}
