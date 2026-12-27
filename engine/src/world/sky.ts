/** A2.8-thin environment: gradient sky dome, sun/ambient/fog presets for a
 * fixed time of day (?time=day|dusk|night). Full card adds the three.js
 * Sky addon, sun travel, weather, rain and lamp lights. */

import * as THREE from "three";

export type TimeOfDay = "day" | "dusk" | "night";

export interface PanoramaRidge {
  /** Compass azimuth of the ridge centre (0 = -Z north, 90 = +X east). */
  centerDeg: number;
  /** Angular span of the ridge across the horizon. */
  spanDeg: number;
  /** Peak elevation angle above the horizon in degrees. */
  heightDeg: number;
  seed: number;
  snow: boolean;
  color: number;
}

export interface SkyPanorama {
  ridges: PanoramaRidge[];
}

const MAX_RIDGES = 8;
const DEFAULT_RIDGE_COLORS = [0x7d93ab, 0x647b93, 0x4f665d, 0x3f564c];

function parseHexColor(v: unknown, fallback: number): number {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && /^#[0-9a-fA-F]{6}$/.test(v)) return parseInt(v.slice(1), 16);
  return fallback;
}

/** Parse `world.json.panorama.ridges`, dropping malformed entries. */
export function parseSkyPanorama(raw: unknown): SkyPanorama {
  const world = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const pano = (world.panorama && typeof world.panorama === "object"
    ? world.panorama : {}) as Record<string, unknown>;
  const ridges: PanoramaRidge[] = [];
  if (Array.isArray(pano.ridges)) {
    for (let i = 0; i < pano.ridges.length && ridges.length < MAX_RIDGES; i++) {
      const item = pano.ridges[i];
      if (!item || typeof item !== "object") continue;
      const r = item as Record<string, unknown>;
      const center = Number(r.center_deg);
      const span = Number(r.span_deg);
      const height = Number(r.height_deg);
      if (!Number.isFinite(center) || !Number.isFinite(span) || !Number.isFinite(height)) continue;
      if (span < 5 || span > 240 || height < 0.2 || height > 30) continue;
      ridges.push({
        centerDeg: ((center % 360) + 360) % 360,
        spanDeg: span,
        heightDeg: height,
        seed: Number.isFinite(Number(r.seed)) ? Number(r.seed) : i * 1.7 + 0.5,
        snow: r.snow === true,
        color: parseHexColor(r.color, DEFAULT_RIDGE_COLORS[i % DEFAULT_RIDGE_COLORS.length]!),
      });
    }
  }
  return { ridges };
}

/** Ridge silhouette elevation in degrees at compass azimuth (mirrors the
 * shader formula so content profiles can be checked in tests). */
export function ridgeElevationAt(ridge: PanoramaRidge, azimuthDeg: number): number {
  let d = Math.abs(azimuthDeg - ridge.centerDeg);
  d = Math.min(d, 360 - d);
  const t = d / (ridge.spanDeg * 0.5);
  if (t >= 1) return 0;
  const fall = Math.pow(Math.max(0, 1 - t * t), 0.65);
  const jag = 0.72
    + 0.16 * Math.sin(azimuthDeg * 0.19 + ridge.seed)
    + 0.08 * Math.sin(azimuthDeg * 0.47 + ridge.seed * 2.3)
    + 0.04 * Math.sin(azimuthDeg * 1.31 + ridge.seed * 4.1);
  return ridge.heightDeg * fall * jag;
}

export interface SkyPreset {
  zenith: number;
  horizon: number;
  hemiIntensity: number;
  sunIntensity: number;
  sunColor: number;
  sunCastShadow: boolean;
}

export const SKY_PRESETS: Record<TimeOfDay, SkyPreset> = {
  day: {
    zenith: 0x6f9ed6,
    horizon: 0xb7cbdd,
    hemiIntensity: 2.6,
    sunIntensity: 3.2,
    sunColor: 0xfff2dd,
    sunCastShadow: true,
  },
  dusk: {
    zenith: 0x3f4f7a,
    horizon: 0xd68f5e,
    hemiIntensity: 1.1,
    sunIntensity: 1.0,
    sunColor: 0xffb27a,
    sunCastShadow: true,
  },
  night: {
    zenith: 0x060b16,
    horizon: 0x14203a,
    hemiIntensity: 0.5,
    sunIntensity: 0.25,
    sunColor: 0xbfd0ff,
    sunCastShadow: false,
  },
};

const DOME_VERT = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = normalize(position);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const DOME_FRAG = /* glsl */ `
uniform vec3 uZenith;
uniform vec3 uHorizon;
uniform vec3 uSnowColor;
uniform float uRidgeLight;
uniform int uRidgeCount;
uniform vec4 uRidgeParams[8]; // center, span, height, seed
uniform vec3 uRidgeColors[8];
uniform float uRidgeSnow[8];
varying vec3 vDir;
void main() {
  float t = clamp(vDir.y, 0.0, 1.0);
  // horizon band eases into the fog colour so buildings fade correctly
  vec3 col = mix(uHorizon, uZenith, pow(t, 0.55));
  float elev = degrees(asin(clamp(vDir.y, -1.0, 1.0)));
  float az = degrees(atan(vDir.x, -vDir.z));
  if (az < 0.0) az += 360.0;
  if (elev > 0.02) {
    for (int i = 0; i < 8; i++) {
      if (i >= uRidgeCount) break;
      vec4 p = uRidgeParams[i];
      float d = abs(az - p.x);
      d = min(d, 360.0 - d);
      float tt = d / (p.y * 0.5);
      if (tt < 1.0) {
        float fall = pow(max(0.0, 1.0 - tt * tt), 0.65);
        float jag = 0.72
          + 0.16 * sin(az * 0.19 + p.w)
          + 0.08 * sin(az * 0.47 + p.w * 2.3)
          + 0.04 * sin(az * 1.31 + p.w * 4.1);
        float top = p.z * fall * jag;
        if (elev < top) {
          float frac = clamp(elev / top, 0.0, 1.0);
          vec3 body = uRidgeColors[i] * uRidgeLight;
          if (uRidgeSnow[i] > 0.5 && frac > 0.55) {
            float sn = smoothstep(0.55, 0.8, frac + 0.08 * sin(az * 0.7 + p.w));
            body = mix(body, uSnowColor * uRidgeLight, sn);
          }
          float haze = 1.0 - smoothstep(0.0, 0.35, frac);
          body = mix(body, uHorizon, haze * 0.55);
          col = mix(col, body, 0.96);
        }
      }
    }
  }
  // below the horizon: fade to dark haze. The dome covers the whole sphere,
  // and a bright horizon colour down there reads as "calm blue ground" when
  // terrain fails to stream (live bug); dark makes the hole obvious.
  float below = clamp(-vDir.y, 0.0, 1.0);
  col = mix(col, uHorizon * 0.3, smoothstep(0.02, 0.3, below));
  gl_FragColor = vec4(col, 1.0);
}`;

export class SkyDome {
  readonly mesh: THREE.Mesh;
  private readonly material: THREE.ShaderMaterial;

  constructor(
    scene: THREE.Scene,
    radius: number,
    time: TimeOfDay = "day",
    panorama?: SkyPanorama,
  ) {
    const ridges = (panorama?.ridges ?? []).slice(0, MAX_RIDGES);
    const params = Array.from({ length: MAX_RIDGES }, (_, i) => {
      const r = ridges[i];
      return r
        ? new THREE.Vector4(r.centerDeg, r.spanDeg, r.heightDeg, r.seed)
        : new THREE.Vector4(0, 1, 0, 0);
    });
    const colors = Array.from({ length: MAX_RIDGES }, (_, i) =>
      new THREE.Color(ridges[i]?.color ?? 0));
    const snow = Array.from({ length: MAX_RIDGES }, (_, i) =>
      ridges[i]?.snow ? 1 : 0);
    this.material = new THREE.ShaderMaterial({
      uniforms: {
        uZenith: { value: new THREE.Color(SKY_PRESETS[time].zenith) },
        uHorizon: { value: new THREE.Color(SKY_PRESETS[time].horizon) },
        uSnowColor: { value: new THREE.Color(0xdbe4ec) },
        uRidgeLight: { value: 1 },
        uRidgeCount: { value: ridges.length },
        uRidgeParams: { value: params },
        uRidgeColors: { value: colors },
        uRidgeSnow: { value: snow },
      },
      vertexShader: DOME_VERT,
      fragmentShader: DOME_FRAG,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    });
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(radius, 24, 12), this.material);
    this.mesh.name = "skydome";
    scene.add(this.mesh);
  }

  /** Apply one fixed preset to the dome, fog, hemisphere and sun lights. */
  apply(
    time: TimeOfDay,
    opts: {
      fog: THREE.Fog;
      hemi: THREE.HemisphereLight;
      sun: THREE.DirectionalLight;
    },
  ): void {
    const p = SKY_PRESETS[time];
    if (!p) return;
    (this.material.uniforms.uZenith!.value as THREE.Color).set(p.zenith);
    (this.material.uniforms.uHorizon!.value as THREE.Color).set(p.horizon);
    this.material.uniforms.uRidgeLight!.value = time === "night" ? 0.2 : time === "dusk" ? 0.72 : 1;
    (this.material.uniforms.uSnowColor!.value as THREE.Color)
      .set(time === "night" ? 0x33415c : time === "dusk" ? 0xe8c4b0 : 0xdbe4ec);
    opts.fog.color.set(p.horizon);
    opts.hemi.intensity = p.hemiIntensity;
    opts.hemi.color.set(p.horizon);
    opts.hemi.groundColor.set(time === "night" ? 0x0a0f18 : 0x8a7a68);
    opts.sun.intensity = p.sunIntensity;
    opts.sun.color.set(p.sunColor);
    opts.sun.castShadow = p.sunCastShadow;
  }

  /** Keep the dome centred on the camera so it never clips. */
  follow(camera: THREE.Camera): void {
    this.mesh.position.copy(camera.position);
  }
}

export function parseTimeParam(v: string | undefined): TimeOfDay {
  return v === "dusk" || v === "night" ? v : "day";
}
