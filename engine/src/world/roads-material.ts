/** A2.5-thin road materials: asphalt and cobble with CC0 photo textures
 * sampled in world space XZ (no UV dependency), falling back to the original
 * procedural shaders when a texture is missing. */

import * as THREE from "three";

import type { SurfaceTextures } from "./surface-textures";

export type RoadSurface = "asphalt" | "cobble";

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
  // Asphalt: dark charcoal aggregate, tar patch variation, fine grain.
  float wearPatch = rNoise(p * 0.13) * 0.55 + rNoise(p * 0.41) * 0.45;
  float grain = rNoise(p * 48.0) * 0.55 + rNoise(p * 20.0) * 0.45;
  float fine = rNoise(p * 130.0);
  vec3 base = vec3(0.40, 0.41, 0.43) * (0.86 + 0.26 * wearPatch);
  base += vec3(0.065, 0.065, 0.07) * (grain - 0.5);
  base *= 0.94 + 0.12 * fine;
  // faint lighter wheel wear along the road surface
  float wear = rNoise(p * vec2(0.35, 0.8)) * 0.10;
  gSurf = base * (1.0 + wear);
  }
} else {
  if (uHasMap > 0.5) {
    // CC0 cobble/sett photo; keep the procedural bevel shade for depth.
    vec3 photo = texture2D(uAlbedoMap, p / uMapTile).rgb;
    float cl = dot(photo, vec3(0.299, 0.587, 0.114));
    photo = mix(vec3(cl), photo, 0.28) * vec3(0.98, 0.98, 1.0);
    float mottle = rNoise(p * 2.3);
    gSurf = photo * (0.88 + 0.22 * mottle);
  } else {
  // Cobble / sett paving: staggered 20 x 14 cm setts, per-stone tint,
  // rounded bevels and dark mortar joints.
  float rowH = 0.14;
  float colW = 0.20;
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
  vec3 stoneCol = mix(vec3(0.42, 0.41, 0.40), vec3(0.64, 0.63, 0.61), stone);
  stoneCol *= 0.86 + 0.24 * mottle;
  gSurf = mix(vec3(0.11, 0.105, 0.10), stoneCol * mix(0.76, 1.0, bevel),
              joint);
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
  mat.name = `road-${kind}`;
  mat.defines = { USE_UV: "" };
  mat.userData.hasSurfaceTexture = !!texture;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uKind = { value: kind === "asphalt" ? 0.0 : 1.0 };
    shader.uniforms.uAlbedoMap = { value: texture ?? FALLBACK_TEX };
    shader.uniforms.uHasMap = { value: texture ? 1.0 : 0.0 };
    shader.uniforms.uMapTile = { value: kind === "asphalt" ? 4.0 : 2.4 };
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
    paint,
  };
}

/** GLTFLoader renames duplicate mesh names (`roads_1`, …): match by prefix.
 * Thin mapping: roads + bridges ride asphalt; sidewalks, plazas and piers
 * ride cobble (most old-town sidewalks and plazas here are paved). */
const ASPHALT_PREFIX = /^(roads|bridges)/;
const COBBLE_PREFIX = /^(sidewalks|plazas|piers|rail)/;
const PAINT_PREFIX = /^road_markings/;

export function assignRoadMaterials(
  root: THREE.Object3D,
  mats: RoadMaterialSet,
): number {
  let n = 0;
  root.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (!mesh.isMesh) return;
    if (ASPHALT_PREFIX.test(mesh.name)) {
      mesh.material = mats.asphalt;
      n++;
    } else if (COBBLE_PREFIX.test(mesh.name)) {
      mesh.material = mats.cobble;
      n++;
    } else if (PAINT_PREFIX.test(mesh.name)) {
      mesh.material = mats.paint;
      n++;
    }
  });
  return n;
}
