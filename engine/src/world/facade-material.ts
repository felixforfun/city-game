/** A2.4 facade material: MeshStandardMaterial + onBeforeCompile.
 * Walls (uv1.y > 0) draw window grids from the facade atlas using
 * uv (metres along/up), uv1 (wall length, height), _style and _bid;
 * floors/bays derive from style params so grids align on every wall
 * orientation and never cross wall edges. Night: glass cells with
 * hash(bid, floor, bay) < uLitRatio glow. Roofs get a simple pattern
 * shade (CC0 roof textures are a later card). */

import * as THREE from "three";

import { FACADE_STYLES } from "./facade-styles";

export interface FacadeMaterialParams {
  atlas: THREE.Texture;
  /** 0 = day, ~0.35 = night. */
  litRatio: number;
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
varying vec2 vUvM;   // metres along/up the wall
varying vec2 vWall;  // (wall length, wall height); roof when y == 0
varying float vStyle;
varying float vBid;
varying vec3 vWorldPos;
float gFacadeMask = 0.0;
vec3 gFacadeColor = vec3(0.0);
float gRoofShade = 1.0;
float gEmiss = 0.0;

float hash13(float p, float q, float r) {
  return fract(sin(dot(vec3(p, q, r), vec3(12.9898, 78.233, 37.719))) * 43758.5453);
}
`;

const FACADE = /* glsl */ `
if (vWall.y > 0.01) {
  float style = clamp(floor(vStyle + 0.5), 0.0, 7.0);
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
    ? mix(2.0, 1.0, uShopfront[si])   // door or shopfront
    : 0.0;                            // window
  if (inField) {
    float inset = 0.5 / 128.0;
    vec2 cell = vec2(
      (style + clamp(fu, inset, 1.0 - inset)) / 8.0,
      (row + (1.0 - clamp(fv, inset, 1.0 - inset))) / 3.0
    );
    vec4 a = texture2D(uFacadeAtlas, cell);
    gFacadeMask = a.a;
    gFacadeColor = a.rgb;
    // night: glass pixels (alpha == 1) light up per building/floor/bay
    float lit = step(hash13(vBid, floorIdx, bay), uLitRatio);
    gEmiss = lit * step(0.97, a.a) * 1.4;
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
  const material = new THREE.MeshStandardMaterial({ color: 0xffffff });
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
            "diffuseColor.rgb = mix(diffuseColor.rgb, gFacadeColor, gFacadeMask);\n",
        )
        .replace(
          "#include <emissivemap_fragment>",
          "#include <emissivemap_fragment>\n" +
            "totalEmissiveRadiance += vec3(1.0, 0.72, 0.38) * gEmiss;\n",
        );
  };
  return material;
}
