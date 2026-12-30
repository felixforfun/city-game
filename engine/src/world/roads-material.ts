/** A2.5-thin road materials: asphalt and cobble with CC0 photo textures
 * sampled in world space XZ (no UV dependency), falling back to the original
 * procedural shaders when a texture is missing. */

import * as THREE from "three";

import type { SurfaceTextures } from "./surface-textures";

export type RoadSurface =
  | "asphalt" | "cobble" | "fan_cobble" | "small_setts" | "slabs";

const KIND_VALUE: Record<RoadSurface, number> = {
  asphalt: 0, cobble: 1, fan_cobble: 2, small_setts: 3, slabs: 4,
};
const TILE_SIZE: Record<RoadSurface, number> = {
  asphalt: 4.0, cobble: 2.4, fan_cobble: 2.2, small_setts: 1.6, slabs: 3.0,
};

const FALLBACK_TEX = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
FALLBACK_TEX.needsUpdate = true;

const NOISE = /* glsl */ `
float rHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float rNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(rHash(i), rHash(i + vec2(1.0, 0.0)), f.x),
             mix(rHash(i + vec2(0.0, 1.0)), rHash(i + vec2(1.0, 1.0)), f.x), f.y);
}
vec3 settPaving(vec2 p, float rowH, float colW, vec3 cLo, vec3 cHi, vec3 jointCol) {
  float ry = p.y / rowH;
  float row = floor(ry);
  float cx = p.x / colW + mod(row, 2.0) * 0.5;
  vec2 id = vec2(floor(cx), row);
  vec2 f = vec2(fract(cx), fract(ry));
  float stone = rHash(id);
  float joint = smoothstep(0.0, 0.09, f.x) * smoothstep(0.0, 0.09, 1.0 - f.x) *
                smoothstep(0.0, 0.11, f.y) * smoothstep(0.0, 0.11, 1.0 - f.y);
  float bevel = smoothstep(0.04, 0.22, f.x) * smoothstep(0.04, 0.22, 1.0 - f.x) *
                smoothstep(0.05, 0.24, f.y) * smoothstep(0.05, 0.24, 1.0 - f.y);
  float mottle = rNoise(p * 11.0);
  vec3 stoneCol = mix(cLo, cHi, stone) * (0.86 + 0.24 * mottle);
  return mix(jointCol, stoneCol * mix(0.76, 1.0, bevel), joint);
}
`;

/** GLSL body producing an albedo multiplier `gSurf` from world XZ. */
const SURF = /* glsl */ `
vec3 gSurf = vec3(1.0);
vec2 p = vWorldPos.xz;
if (uKind < 0.5) {
  if (uHasMap > 0.5) {
    // CC0 asphalt photo tiled in world metres: neutral grey aggregate
    // (the source scan carries a warm brown cast, so desaturate + lift it).
    vec3 photo = texture2D(uAlbedoMap, p / uMapTile).rgb;
    float lum = dot(photo, vec3(0.299, 0.587, 0.114));
    vec3 grey = mix(vec3(lum), photo, 0.18) * vec3(1.30, 1.32, 1.36);
    float wearPatch = rNoise(p * 0.13) * 0.55 + rNoise(p * 0.41) * 0.45;
    gSurf = grey * (0.9 + 0.2 * wearPatch);
  } else {
    float wearPatch = rNoise(p * 0.13) * 0.55 + rNoise(p * 0.41) * 0.45;
    float grain = rNoise(p * 48.0) * 0.55 + rNoise(p * 20.0) * 0.45;
    float fine = rNoise(p * 130.0);
    vec3 base = vec3(0.40, 0.41, 0.43) * (0.86 + 0.26 * wearPatch);
    base += vec3(0.065, 0.065, 0.07) * (grain - 0.5);
    base *= 0.94 + 0.12 * fine;
    float wear = rNoise(p * vec2(0.35, 0.8)) * 0.10;
    gSurf = base * (1.0 + wear);
  }
} else {
  if (uHasMap > 0.5) {
    // CC0 paving photos: fan cobble / small setts / slabs / cobble.
    vec3 photo = texture2D(uAlbedoMap, p / uMapTile).rgb;
    float cl = dot(photo, vec3(0.299, 0.587, 0.114));
    vec3 tint = uKind < 1.5 ? vec3(0.98, 0.98, 1.0)
              : uKind < 2.5 ? vec3(1.0, 0.98, 0.94)
              : uKind < 3.5 ? vec3(0.98, 0.96, 0.92)
              : vec3(1.02, 1.01, 0.99);
    photo = mix(vec3(cl), photo, 0.28) * tint;
    float mottle = rNoise(p * 2.3);
    gSurf = photo * (0.88 + 0.22 * mottle);
  } else if (uKind < 1.5) {
    // legacy cobble fallback
    gSurf = settPaving(p, 0.14, 0.20,
      vec3(0.42, 0.41, 0.40), vec3(0.64, 0.63, 0.61), vec3(0.11, 0.105, 0.10));
  } else if (uKind < 2.5) {
    // fan cobble fallback: small warm blocks, dark mortar
    gSurf = settPaving(p, 0.11, 0.13,
      vec3(0.47, 0.43, 0.37), vec3(0.68, 0.63, 0.55), vec3(0.15, 0.135, 0.12));
  } else if (uKind < 3.5) {
    // small sett fallback: narrow bricks
    gSurf = settPaving(p, 0.085, 0.15,
      vec3(0.40, 0.33, 0.27), vec3(0.58, 0.49, 0.40), vec3(0.13, 0.11, 0.09));
  } else {
    // slabs fallback: large pale stone flags
    gSurf = settPaving(p, 0.32, 0.46,
      vec3(0.57, 0.56, 0.53), vec3(0.73, 0.72, 0.68), vec3(0.24, 0.23, 0.21));
  }
}
`;

export function createRoadMaterial(
  kind: RoadSurface,
  texture?: THREE.Texture,
): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: kind === "asphalt" ? 0.95 : 0.85,
    metalness: 0.0,
  });
  mat.name = `road-${kind.replace(/_/g, "-")}`;
  mat.defines = { USE_UV: "" };
  mat.userData.hasSurfaceTexture = !!texture;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uKind = { value: KIND_VALUE[kind] };
    shader.uniforms.uAlbedoMap = { value: texture ?? FALLBACK_TEX };
    shader.uniforms.uHasMap = { value: texture ? 1.0 : 0.0 };
    shader.uniforms.uMapTile = { value: TILE_SIZE[kind] };
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        "#include <common>\nvarying vec3 vWorldPos;",
      )
      .replace(
        "#include <worldpos_vertex>",
        "#include <worldpos_vertex>\nvWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;",
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>\nuniform float uKind;\nuniform sampler2D uAlbedoMap;\nuniform float uHasMap;\nuniform float uMapTile;\nvarying vec3 vWorldPos;\n${NOISE}`,
      )
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>\n${SURF}\ndiffuseColor.rgb *= gSurf;`,
      );
  };
  return mat;
}

export interface RoadMaterialSet {
  asphalt: THREE.MeshStandardMaterial;
  cobble: THREE.MeshStandardMaterial;
  fanCobble: THREE.MeshStandardMaterial;
  smallSetts: THREE.MeshStandardMaterial;
  slabs: THREE.MeshStandardMaterial;
  paint: THREE.MeshStandardMaterial;
}

export function createRoadMaterials(textures?: SurfaceTextures): RoadMaterialSet {
  const paint = new THREE.MeshStandardMaterial({
    color: 0xe9e7df,
    roughness: 0.78,
    metalness: 0.0,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  paint.name = "road-marking";
  return {
    asphalt: createRoadMaterial("asphalt", textures?.asphalt),
    cobble: createRoadMaterial("cobble", textures?.cobble),
    fanCobble: createRoadMaterial("fan_cobble", textures?.fanCobble),
    smallSetts: createRoadMaterial("small_setts", textures?.smallSetts),
    slabs: createRoadMaterial("slabs", textures?.slabs),
    paint,
  };
}

/** GLTFLoader renames duplicate mesh names (`roads_1`, …): match by prefix.
 * Thin mapping: roads + bridges ride asphalt; sidewalks, plazas and piers
 * ride cobble (most old-town sidewalks and plazas here are paved). */
const ASPHALT_PREFIX = /^(roads|bridges)/;
const COBBLE_PREFIX = /^(sidewalks|plazas|piers|rail)/;
const PAINT_PREFIX = /^road_markings/;

const SURFACE_MATS: Record<string, keyof RoadMaterialSet> = {
  asphalt: "asphalt", cobble: "cobble", fan_cobble: "fanCobble",
  small_setts: "smallSetts", slabs: "slabs",
};

export function assignRoadMaterials(
  root: THREE.Object3D,
  mats: RoadMaterialSet,
): number {
  let n = 0;
  root.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (!mesh.isMesh) return;
    const surface = (mesh.geometry?.userData as { surface?: string } | undefined)
      ?.surface ?? (mesh.userData as { surface?: string }).surface;
    if (PAINT_PREFIX.test(mesh.name)) {
      mesh.material = mats.paint;
      n++;
    } else if (surface && SURFACE_MATS[surface]) {
      mesh.material = mats[SURFACE_MATS[surface]!];
      n++;
    } else if (ASPHALT_PREFIX.test(mesh.name)) {
      mesh.material = mats.asphalt;
      n++;
    } else if (COBBLE_PREFIX.test(mesh.name)) {
      mesh.material = mats.cobble;
      n++;
    }
  });
  return n;
}
