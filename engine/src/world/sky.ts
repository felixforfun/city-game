/** A2.8-thin environment: gradient sky dome, sun/ambient/fog presets for a
 * fixed time of day (?time=day|dusk|night). Full card adds the three.js
 * Sky addon, sun travel, weather, rain and lamp lights. */

import * as THREE from "three";

export type TimeOfDay = "day" | "dusk" | "night";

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
varying vec3 vDir;
void main() {
  float t = clamp(vDir.y, 0.0, 1.0);
  // horizon band eases into the fog colour so buildings fade correctly
  vec3 col = mix(uHorizon, uZenith, pow(t, 0.55));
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

  constructor(scene: THREE.Scene, radius: number, time: TimeOfDay = "day") {
    this.material = new THREE.ShaderMaterial({
      uniforms: {
        uZenith: { value: new THREE.Color(SKY_PRESETS[time].zenith) },
        uHorizon: { value: new THREE.Color(SKY_PRESETS[time].horizon) },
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
