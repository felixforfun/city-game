/** A2.4 facade material: MeshStandardMaterial + onBeforeCompile.
 * Walls (uv1.y > 0) draw window grids from the facade atlas using
 * uv (metres along/up), uv1 (wall length, height), _style and _bid;
 * floors/bays derive from style params so grids align on every wall
 * orientation and never cross wall edges. Night: glass cells with
 * hash(bid, floor, bay) < uLitRatio glow. Roofs get a simple pattern
 * shade (CC0 roof textures are a later card). */

import * as THREE from "three";

import { FACADE_STYLES, FACADE_VARIANT_ROWS } from "./facade-styles";

export interface FacadeOverride {
  /** Building id carried by the wall mesh `_bid` attribute. */
  bid: number;
  /** Landmark-specific wall colour (hex). */
  wall?: string;
  /** Facade style index override (0..7). */
  style?: number;
  /** Extra wall pattern: fresco frieze, ashlar stone courses, timber frame. */
  pattern?: "none" | "fresco" | "ashlar" | "timber";
  /** Base course / plinth and cornice colours. */
  plinth?: string;
  plinthHeight?: number;
  cornice?: string;
  /** Joinery / ornament accent used by the patterns. */
  trim?: string;
  /** Generic window grid; false suppresses windows (e.g. a stone tower
   * whose openings are supplied as landmark decor). */
  windows?: boolean;
}

export interface FacadeMaterialParams {
  atlas: THREE.Texture;
  /** 0 = day, ~0.35 = night. */
  litRatio: number;
  /** Data-driven landmark facade overrides (keyed by building id). */
  overrides?: FacadeOverride[];
}

export const MAX_FACADE_OVERRIDES = 12;

function colorVec(hex: string | undefined, fallback: string): THREE.Vector3 {
  const c = new THREE.Color(hex && /^#[0-9a-fA-F]{6}$/.test(hex) ? hex : fallback);
  return new THREE.Vector3(c.r, c.g, c.b);
}

function patternId(pattern: FacadeOverride["pattern"]): number {
  return pattern === "fresco" ? 1 : pattern === "ashlar" ? 2 : pattern === "timber" ? 3 : 0;
}

/** A2.4: swap the default GLB material for the facade material on
 * wall/roof meshes. GLTFLoader renames duplicate mesh names
 * (`walls_1`, `roofs_2`, …), so match by prefix. When a separate roof
 * material is supplied, roof meshes use it instead of the wall shader
 * (roofs carry planar uv1 extents, not wall (length, height)). */
export function assignFacadeMaterials(
  root: THREE.Object3D,
  mat: THREE.Material,
  roofMat?: THREE.Material,
): number {
  let n = 0;
  root.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (!mesh.isMesh) return;
    if (/^roofs/.test(mesh.name)) {
      mesh.material = roofMat ?? mat;
      n++;
    } else if (/^walls/.test(mesh.name)) {
      mesh.material = mat;
      n++;
    }
  });
  return n;
}

const PREFIX = /* glsl */ `
uniform sampler2D uFacadeAtlas;
uniform float uLitRatio;
uniform vec4 uStyleParams[8]; // floorH, bayW, winW, winH
uniform float uShopfront[8];  // 1.0 = ground floor shopfront
uniform int uOverrideCount;
uniform float uOverrideBid[${MAX_FACADE_OVERRIDES}];
uniform vec3 uOverrideWall[${MAX_FACADE_OVERRIDES}];
uniform vec3 uOverridePlinth[${MAX_FACADE_OVERRIDES}];
uniform vec3 uOverrideCornice[${MAX_FACADE_OVERRIDES}];
uniform vec3 uOverrideTrim[${MAX_FACADE_OVERRIDES}];
uniform float uOverrideStyle[${MAX_FACADE_OVERRIDES}];
uniform float uOverridePlinthH[${MAX_FACADE_OVERRIDES}];
uniform float uOverridePattern[${MAX_FACADE_OVERRIDES}];
uniform float uOverrideWindows[${MAX_FACADE_OVERRIDES}];
varying vec2 vUvM;   // metres along/up the wall
varying vec2 vWall;  // (wall length, wall height); roof when y == 0
varying float vStyle;
varying float vBid;
varying vec3 vWorldPos;
float gFacadeMask = 0.0;
vec3 gFacadeColor = vec3(0.0);
float gRoofShade = 1.0;
float gEmiss = 0.0;
int gOverride = -1;

float hash13(float p, float q, float r) {
  return fract(sin(dot(vec3(p, q, r), vec3(12.9898, 78.233, 37.719))) * 43758.5453);
}

int findOverride(float bid) {
  for (int i = 0; i < ${MAX_FACADE_OVERRIDES}; i++) {
    if (i >= uOverrideCount) break;
    if (abs(uOverrideBid[i] - bid) < 0.5) return i;
  }
  return -1;
}
`;

const FACADE = /* glsl */ `
gOverride = vWall.y > 0.01 ? findOverride(vBid) : -1;
if (vWall.y > 0.01) {
  float style = clamp(floor(vStyle + 0.001), 0.0, 7.0);
  float shopFrac = fract(vStyle + 0.001);
  float shopRow = 0.0;
  if (shopFrac > 0.05 && shopFrac < 0.15) shopRow = 3.0;
  else if (shopFrac >= 0.15 && shopFrac < 0.25) shopRow = 4.0;
  else if (shopFrac >= 0.25 && shopFrac < 0.35) shopRow = 5.0;
  if (gOverride >= 0 && uOverrideStyle[gOverride] >= -0.5) {
    style = clamp(uOverrideStyle[gOverride], 0.0, 7.0);
  }
  int si = int(style);
  vec4 sp = uStyleParams[si];
  float bays = max(floor((vWall.x - 0.5) / sp.y), 1.0);
  float start = (vWall.x - bays * sp.y) * 0.5;
  float u2 = vUvM.x - start;
  float bay = floor(u2 / sp.y);
  bool inField = u2 >= 0.0 && bay < bays;
  float fu = fract(u2 / max(sp.y, 1e-3));
  float cellV = vUvM.y / sp.x;
  float floorIdx = floor(cellV);
  float fv = fract(cellV);
  float row = floorIdx < 0.5
    ? (shopRow > 0.5 ? shopRow : mix(2.0, 1.0, uShopfront[si]))
    : 0.0;                            // window
  bool windowsOn = !(gOverride >= 0 && uOverrideWindows[gOverride] < 0.5);
  if (inField && windowsOn) {
    float inset = 0.5 / 128.0;
    vec2 cell = vec2(
      (style + clamp(fu, inset, 1.0 - inset)) / 8.0,
      (row + (1.0 - clamp(fv, inset, 1.0 - inset))) / float(${FACADE_VARIANT_ROWS})
    );
    vec4 a = texture2D(uFacadeAtlas, cell);
    gFacadeMask = a.a;
    gFacadeColor = a.rgb;
    // night: glass pixels (alpha == 1) light up per building/floor/bay
    float lit = step(hash13(vBid, floorIdx, bay), uLitRatio);
    gEmiss = lit * step(0.97, a.a) * 1.4;
    // ER-009: warm shop display glow at dusk/night (subtle by day)
    if (shopRow > 0.5) gEmiss += step(0.97, a.a) * (0.12 + lit * 0.55);
  }
} else {
  // roof shade: slate/tile striping from world metres
  vec2 ruv = vWorldPos.xz * 0.35;
  float stripe = mod(floor(ruv.x) + floor(ruv.y), 2.0);
  gRoofShade = 0.78 + 0.10 * stripe +
    0.06 * hash13(floor(ruv.x), floor(ruv.y), vBid);
}
diffuseColor.rgb *= gRoofShade;
`;

export function createFacadeMaterial(
  params: FacadeMaterialParams,
): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({ color: 0xffffff, side: THREE.DoubleSide });
  material.vertexColors = true; // GLB COLOR_0 wall tints
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uFacadeAtlas = { value: params.atlas };
    shader.uniforms.uLitRatio = { value: params.litRatio };
    shader.uniforms.uStyleParams = {
      value: FACADE_STYLES.map((s) => new THREE.Vector4(
        s.floorHeight, s.bayWidth, s.windowW, s.windowH,
      )),
    };
    shader.uniforms.uShopfront = {
      value: FACADE_STYLES.map((s) => (s.shopfront ? 1 : 0)),
    };
    const ov = (params.overrides ?? [])
      .filter((o) => Number.isFinite(o.bid))
      .slice(0, MAX_FACADE_OVERRIDES);
    const pad = <T>(arr: T[], fill: T): T[] =>
      Array.from({ length: MAX_FACADE_OVERRIDES }, (_, i) => arr[i] ?? fill);
    shader.uniforms.uOverrideCount = { value: ov.length };
    shader.uniforms.uOverrideBid = {
      value: pad(ov.map((o) => o.bid), 0),
    };
    shader.uniforms.uOverrideWall = {
      value: pad(ov.map((o) => colorVec(o.wall, "#d8d0c0")), new THREE.Vector3(0.8, 0.78, 0.72)),
    };
    shader.uniforms.uOverridePlinth = {
      value: pad(ov.map((o) => colorVec(o.plinth, "#77716a")), new THREE.Vector3(0.4, 0.38, 0.35)),
    };
    shader.uniforms.uOverrideCornice = {
      value: pad(ov.map((o) => colorVec(o.cornice, "#c9bea8")), new THREE.Vector3(0.75, 0.72, 0.65)),
    };
    shader.uniforms.uOverrideTrim = {
      value: pad(ov.map((o) => colorVec(o.trim, "#4a3826")), new THREE.Vector3(0.25, 0.2, 0.15)),
    };
    shader.uniforms.uOverrideStyle = {
      value: pad(ov.map((o) => (typeof o.style === "number" ? o.style : -1)), -1),
    };
    shader.uniforms.uOverridePlinthH = {
      value: pad(ov.map((o) => (Number.isFinite(o.plinthHeight) ? Math.max(0.2, Math.min(8, o.plinthHeight!)) : 0.9)), 0.9),
    };
    shader.uniforms.uOverridePattern = {
      value: pad(ov.map((o) => patternId(o.pattern)), 0),
    };
    shader.uniforms.uOverrideWindows = {
      value: pad(ov.map((o) => (o.windows === false ? 0 : 1)), 1),
    };

    shader.vertexShader =
      "attribute vec2 uv1;\n" +
      "attribute float _style;\n" +
      "attribute float _bid;\n" +
      "varying vec2 vUvM;\n" +
      "varying vec2 vWall;\n" +
      "varying float vStyle;\n" +
      "varying float vBid;\n" +
      "varying vec3 vWorldPos;\n" +
      shader.vertexShader.replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\n" +
          "vUvM = uv;\n" +
          "vWall = uv1;\n" +
          "vStyle = _style;\n" +
          "vBid = _bid;\n" +
          "vWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;\n",
      );

    shader.fragmentShader =
      PREFIX +
      shader.fragmentShader
        .replace("#include <map_fragment>", FACADE)
        .replace(
          "#include <color_fragment>",
          "#include <color_fragment>\n" +
            // Per-building landmark wall tint, pattern, plinth and cornice.
            "if (gOverride >= 0 && vWall.y > 0.01) {\n" +
            "  vec3 wall = mix(diffuseColor.rgb, uOverrideWall[gOverride], 0.72);\n" +
            "  float pat = uOverridePattern[gOverride];\n" +
            "  if (pat > 0.5 && pat < 1.5) {\n" +
            "    // fresco: painted frieze bands between floors\n" +
            "    float floorH = max(uStyleParams[int(clamp(floor(uOverrideStyle[gOverride] > -0.5 ? uOverrideStyle[gOverride] : vStyle + 0.001), 0.0, 7.0))].x, 0.1);\n" +
            "    float fy = fract(vUvM.y / floorH);\n" +
            "    float band = smoothstep(0.80, 0.84, fy) * (1.0 - smoothstep(0.95, 0.98, fy));\n" +
            "    float ornament = 0.5 + 0.5 * sin(vUvM.x * 7.0 + floor(vUvM.y / floorH) * 2.1);\n" +
            "    vec3 frieze = mix(uOverrideTrim[gOverride], uOverrideCornice[gOverride], 0.45 + 0.35 * ornament);\n" +
            "    wall = mix(wall, frieze, band * 0.55);\n" +
            "  } else if (pat > 1.5 && pat < 2.5) {\n" +
            "    // ashlar: staggered stone courses with recessed joints\n" +
            "    float ch = vUvM.y / 0.55; float row = floor(ch);\n" +
            "    float fx = vUvM.x / 1.15 + mod(row, 2.0) * 0.5;\n" +
            "    float jy = smoothstep(0.0, 0.07, fract(ch)) * smoothstep(0.0, 0.07, 1.0 - fract(ch));\n" +
            "    float jx = smoothstep(0.0, 0.05, fract(fx)) * smoothstep(0.0, 0.05, 1.0 - fract(fx));\n" +
            "    float block = hash13(floor(fx), row, vBid);\n" +
            "    wall *= (0.90 + 0.16 * block) * mix(0.72, 1.0, min(jx, jy));\n" +
            "  } else if (pat > 2.5) {\n" +
            "    // timber frame: posts and floor beams over plaster\n" +
            "    float floorH = max(uStyleParams[int(clamp(floor(uOverrideStyle[gOverride] > -0.5 ? uOverrideStyle[gOverride] : vStyle + 0.001), 0.0, 7.0))].x, 0.1);\n" +
            "    float fy = fract(vUvM.y / floorH);\n" +
            "    float hbeam = 1.0 - smoothstep(0.0, 0.055, min(fy, 1.0 - fy));\n" +
            "    float vx = fract(vUvM.x / 2.2);\n" +
            "    float vpost = 1.0 - smoothstep(0.0, 0.03, min(vx, 1.0 - vx));\n" +
            "    wall = mix(wall, uOverrideTrim[gOverride], max(hbeam, vpost) * 0.85);\n" +
            "  }\n" +
            "  float plinthH = uOverridePlinthH[gOverride];\n" +
            "  if (vUvM.y < plinthH) {\n" +
            "    float course = 0.88 + 0.12 * step(0.5, fract(vUvM.y / 0.30));\n" +
            "    wall = uOverridePlinth[gOverride] * course;\n" +
            "  }\n" +
            "  if (vUvM.y > vWall.y - 0.55) {\n" +
            "    wall = uOverrideCornice[gOverride];\n" +
            "  }\n" +
            "  diffuseColor.rgb = mix(wall, gFacadeColor, gFacadeMask);\n" +
            "} else if (vWall.y > 0.01) {\n" +
            "  vec3 wall = diffuseColor.rgb;\n" +
            "  int si = int(clamp(floor(vStyle + 0.001), 0.0, 7.0));\n" +
            "  float floorH = max(uStyleParams[si].x, 0.1);\n" +
            "  float fy = fract(vUvM.y / floorH);\n" +
            "  // subtle plaster/render mottling at building scale\n" +
            "  float mott = hash13(floor(vWorldPos.x * 1.7), floor(vWorldPos.z * 1.7), vBid);\n" +
            "  wall *= 0.94 + 0.12 * mott;\n" +
            "  // stone plinth course at the base\n" +
            "  if (vUvM.y < 0.85) {\n" +
            "    float course = 0.9 + 0.1 * step(0.5, fract(vUvM.y / 0.28));\n" +
            "    vec3 plinth = wall * 0.78 + vec3(0.22, 0.21, 0.19) * 0.22;\n" +
            "    wall = mix(plinth, wall, 0.25) * course;\n" +
            "  }\n" +
            "  // thin string course at each floor line\n" +
            "  float band = smoothstep(0.0, 0.035, fy) * (1.0 - smoothstep(0.035, 0.07, fy));\n" +
            "  wall = mix(wall, wall * 0.84 + vec3(0.16, 0.15, 0.13) * 0.16, band * 0.7);\n" +
            "  // half-timber posts and beams on the timber-frame style\n" +
            "  if (si == 2) {\n" +
            "    float hbeam = 1.0 - smoothstep(0.0, 0.05, min(fy, 1.0 - fy));\n" +
            "    float vx = fract(vUvM.x / 2.4);\n" +
            "    float vpost = 1.0 - smoothstep(0.0, 0.035, min(vx, 1.0 - vx));\n" +
            "    wall = mix(wall, vec3(0.20, 0.13, 0.08), max(hbeam, vpost) * 0.75);\n" +
            "  }\n" +
            "  if (vUvM.y > vWall.y - 0.5) {\n" +
            "    wall = wall * 1.05 + vec3(0.04, 0.035, 0.025);\n" +
            "  }\n" +
            "  diffuseColor.rgb = mix(wall, gFacadeColor, gFacadeMask);\n" +
            "} else {\n" +
            "  diffuseColor.rgb = mix(diffuseColor.rgb, gFacadeColor, gFacadeMask);\n" +
            "}\n",
        )
        .replace(
          "#include <emissivemap_fragment>",
          "#include <emissivemap_fragment>\n" +
            "totalEmissiveRadiance += vec3(1.0, 0.72, 0.38) * gEmiss;\n",
        );
  };
  return material;
}
