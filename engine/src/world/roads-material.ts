/** A2.5-thin road materials: asphalt and cobble, procedural (world-space
 * XZ tiling, no UV dependency). Full card adds paving/gravel variants,
 * curbs and rail ballast; the mesh-name contract stays the same. */

import * as THREE from "three";

export type RoadSurface = "asphalt" | "cobble";

/** Sett size in metres (legacy build: ~15 cm setts read right). */
const SETT_M = 0.15;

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
if (uKind < 0.5) {
  // asphalt: dark grey with grain and patchy wear
  float grain = rNoise(vWorldPos.xz * 9.0) * 0.10;
  float wear  = rNoise(vWorldPos.xz * 0.55) * 0.08;
  gSurf = vec3(0.30, 0.30, 0.315) * (1.0 - grain - wear);
} else {
  // cobble: ~15 cm setts, per-stone brightness, dark mortar joints
  vec2 cell = vWorldPos.xz / ${SETT_M.toFixed(3)};
  vec2 id = floor(cell);
  vec2 f = fract(cell);
  float stone = rHash(id);
  float joint = step(0.14, f.x) * step(0.14, 1.0 - f.x) *
                step(0.14, f.y) * step(0.14, 1.0 - f.y);
  float edge = smoothstep(0.10, 0.18, f.x) * smoothstep(0.10, 0.18, 1.0 - f.x) *
               smoothstep(0.10, 0.18, f.y) * smoothstep(0.10, 0.18, 1.0 - f.y);
  vec3 stoneCol = mix(vec3(0.52, 0.48, 0.44), vec3(0.66, 0.62, 0.57), stone);
  gSurf = mix(vec3(0.22, 0.20, 0.18), stoneCol, max(joint, edge * 0.7));
}
`;

export function createRoadMaterial(kind: RoadSurface): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: kind === "asphalt" ? 0.95 : 0.85,
    metalness: 0.0,
  });
  mat.name = `road-${kind}`;
  mat.defines = { USE_UV: "" };
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uKind = { value: kind === "asphalt" ? 0.0 : 1.0 };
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
        `#include <common>\nuniform float uKind;\nvarying vec3 vWorldPos;\n${NOISE}`,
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
}

export function createRoadMaterials(): RoadMaterialSet {
  return { asphalt: createRoadMaterial("asphalt"), cobble: createRoadMaterial("cobble") };
}

/** GLTFLoader renames duplicate mesh names (`roads_1`, …): match by prefix.
 * Thin mapping: roads + bridges ride asphalt; sidewalks, plazas and piers
 * ride cobble (most old-town sidewalks and plazas here are paved). */
const ASPHALT_PREFIX = /^(roads|bridges)/;
const COBBLE_PREFIX = /^(sidewalks|plazas|piers|rail)/;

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
    }
  });
  return n;
}
