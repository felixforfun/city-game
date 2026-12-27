/** Roof material: separate from the wall facade shader so roofs never
 * sample the facade atlas (the old shared shader treated any uv1.y > 0 as a
 * wall; roof uv1 is its planar extent, so every roof was draped with a
 * facade). Per-building roof colour comes from the city pack's
 * identity.json roof palette; pitched roofs get staggered tile rows, flat
 * roofs get a muted bitumen/gravel surface. */

import * as THREE from "three";

export const DEFAULT_ROOF_PALETTE = [
  "#7a4a3a",
  "#6a5148",
  "#8a5a44",
  "#55504c",
  "#a06a50",
];

const MAX_PALETTE = 12;

export interface RoofMaterialParams {
  /** Hex colours from content/identity.json palettes.roofs.colors. */
  palette?: string[];
}

function paletteUniform(colors: string[]): THREE.Vector3[] {
  const rgb: THREE.Color[] = [];
  for (const c of colors.slice(0, MAX_PALETTE)) {
    if (typeof c !== "string" || !/^#[0-9a-fA-F]{3,8}$/.test(c)) continue;
    rgb.push(new THREE.Color(c));
  }
  const fallback = DEFAULT_ROOF_PALETTE.map((c) => new THREE.Color(c));
  const out: THREE.Vector3[] = [];
  for (let i = 0; i < MAX_PALETTE; i++) {
    const c = i < rgb.length ? rgb[i]! : fallback[i % fallback.length]!;
    out.push(new THREE.Vector3(c.r, c.g, c.b));
  }
  return out;
}

const NOISE = /* glsl */ `
float rHash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}
float rNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(rHash(i), rHash(i + vec2(1.0, 0.0)), f.x),
             mix(rHash(i + vec2(0.0, 1.0)), rHash(i + vec2(1.0, 1.0)), f.x), f.y);
}
float gHash13(float p, float q, float r) {
  return fract(sin(dot(vec3(p, q, r), vec3(12.9898, 78.233, 37.719))) * 43758.5453);
}
`;

const ROOF = /* glsl */ `
int ri = clamp(int(floor(gHash13(vRoofBid, 7.0, 3.0) * float(uRoofPaletteN))),
               0, uRoofPaletteN - 1);
vec3 base = uRoofPalette[ri];
float slope = clamp(abs(vRoofNormal.y), 0.0, 1.0);
vec3 roof;
if (slope < 0.86) {
  // Pitched roofs: staggered clay / slate tiles in roof-plane metres.
  float rowH = 0.30;
  float tileW = 0.24;
  float ry = vRoofUv.y / rowH;
  float row = floor(ry);
  float fx = vRoofUv.x / tileW + mod(row, 2.0) * 0.5;
  float tile = floor(fx);
  float fu = fract(fx);
  float fv = fract(ry);
  float jitter = gHash13(tile, row, vRoofBid);
  float joint = smoothstep(0.0, 0.06, fu) * smoothstep(0.0, 0.06, 1.0 - fu);
  float overlap = smoothstep(0.0, 0.08, fv) * (0.84 + 0.16 * smoothstep(0.5, 1.0, fv));
  vec3 tileBase = base * (0.84 + 0.30 * jitter);
  roof = tileBase * mix(0.48, 1.0, joint * overlap);
  float weather = rNoise(vRoofUv * vec2(1.7, 0.9) + vec2(vRoofBid * 3.1));
  roof *= 0.87 + 0.18 * weather;
} else {
  // Flat roofs: desaturated bitumen / gravel with seams and grain.
  vec3 flatBase = mix(vec3(0.24, 0.23, 0.22), base, 0.22);
  vec2 p = vRoofWorld.xz;
  float grain = rNoise(p * 16.0) * 0.16 + rNoise(p * 3.3) * 0.12;
  vec2 seamF = abs(fract(p / 1.2) - 0.5);
  float seam = 1.0 - smoothstep(0.47, 0.5, max(seamF.x, seamF.y));
  roof = flatBase * (0.80 + 0.20 * grain) * mix(0.86, 1.0, seam);
}
diffuseColor.rgb *= roof;
`;

/** Roof-only material paired with createFacadeMaterial(). */
export function createRoofMaterial(
  params: RoofMaterialParams = {},
): THREE.MeshStandardMaterial {
  const palette = paletteUniform(params.palette ?? DEFAULT_ROOF_PALETTE);
  const material = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.88,
    metalness: 0.0,
    side: THREE.DoubleSide,
  });
  material.name = "roof";
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uRoofPalette = { value: palette };
    // Actual number of configured colours (0 -> default length).
    const n = Math.max(1, Math.min(MAX_PALETTE, params.palette?.length || DEFAULT_ROOF_PALETTE.length));
    shader.uniforms.uRoofPaletteN = { value: n };
    shader.vertexShader =
      "attribute float _bid;\n" +
      "varying vec2 vRoofUv;\n" +
      "varying float vRoofBid;\n" +
      "varying vec3 vRoofNormal;\n" +
      "varying vec3 vRoofWorld;\n" +
      shader.vertexShader.replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\n" +
          "vRoofUv = uv;\n" +
          "vRoofBid = _bid;\n" +
          "vRoofNormal = normalize(mat3(modelMatrix) * normal);\n" +
          "vRoofWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;\n",
      );
    shader.fragmentShader =
      "uniform vec3 uRoofPalette[12];\nuniform int uRoofPaletteN;\n" +
      "varying vec2 vRoofUv;\nvarying float vRoofBid;\nvarying vec3 vRoofNormal;\nvarying vec3 vRoofWorld;\n" +
      NOISE +
      shader.fragmentShader
        .replace("#include <color_fragment>", "#include <color_fragment>\n" + ROOF);
  };
  return material;
}
