/** A2.3 ground material: MeshStandardMaterial + onBeforeCompile that
 * samples ground.png (nearest) and blends atlas tiles at class borders,
 * with a slope-based rock blend above 35°. */

import * as THREE from "three";

export interface GroundMaterialParams {
  /** ground.png for this chunk; NearestFilter, flipY = false. */
  groundTex: THREE.Texture;
  /** Texels per side of ground.png (= meta.ground.n). */
  groundN: number;
  /** Chunk origin (x0, z0) in world metres. */
  chunkOrigin: THREE.Vector2;
  chunkSize: number;
  /** Shared class atlas texture (flipY = false). */
  atlas: THREE.Texture;
  /** World metres covered by one atlas tile repeat. */
  tileSize?: number;
}

const COMMON = /* glsl */ `
uniform sampler2D uGround;
uniform sampler2D uAtlas;
uniform float uGroundN;
uniform vec2 uChunkOrigin;
uniform float uChunkSize;
uniform float uTileSize;
varying vec3 vWorldNormal;

const float ATLAS_INSET = 0.5 / 256.0;

float classAt(vec2 uv) {
  return floor(texture2D(uGround, uv).r * 255.0 + 0.5);
}

vec3 tileSample(float id, vec2 worldXZ) {
  vec2 t = clamp(fract(worldXZ / uTileSize), ATLAS_INSET, 1.0 - ATLAS_INSET);
  vec2 o = vec2(mod(id, 4.0), floor(id / 4.0)) / 4.0;
  return texture2D(uAtlas, o + t / 4.0).rgb;
}
`;

export function createGroundMaterial(
  params: GroundMaterialParams,
): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({ color: 0xffffff });
  material.defines = { USE_UV: "" };
  // roads/buildings drape at the same height: bias terrain back so the
  // draped meshes win the depth test
  material.polygonOffset = true;
  material.polygonOffsetFactor = 1;
  material.polygonOffsetUnits = 1;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uGround = { value: params.groundTex };
    shader.uniforms.uAtlas = { value: params.atlas };
    shader.uniforms.uGroundN = { value: params.groundN };
    shader.uniforms.uChunkOrigin = { value: params.chunkOrigin };
    shader.uniforms.uChunkSize = { value: params.chunkSize };
    shader.uniforms.uTileSize = { value: params.tileSize ?? 2.0 };

    shader.vertexShader =
      "varying vec3 vWorldNormal;\n" +
      shader.vertexShader.replace(
        "#include <beginnormal_vertex>",
        "#include <beginnormal_vertex>\n" +
          "vWorldNormal = normalize(mat3(modelMatrix) * objectNormal);",
      );

    shader.fragmentShader =
      COMMON +
      shader.fragmentShader.replace(
        "#include <map_fragment>",
        /* glsl */ `
        vec2 worldXZ = uChunkOrigin + vUv * uChunkSize;
        // gather the four nearest ground.png texels and blend their tiles
        vec2 g = vUv * uGroundN;
        vec2 base = floor(g - 0.5) + 0.5;
        vec2 f = clamp(g - base, 0.0, 1.0);
        float id00 = classAt(base / uGroundN);
        float id10 = classAt((base + vec2(1.0, 0.0)) / uGroundN);
        float id01 = classAt((base + vec2(0.0, 1.0)) / uGroundN);
        float id11 = classAt((base + vec2(1.0, 1.0)) / uGroundN);
        float w00 = (1.0 - f.x) * (1.0 - f.y);
        float w10 = f.x * (1.0 - f.y);
        float w01 = (1.0 - f.x) * f.y;
        float w11 = f.x * f.y;
        float wsum = max(w00 + w10 + w01 + w11, 1e-4);
        vec3 groundCol =
          (w00 * tileSample(id00, worldXZ) +
           w10 * tileSample(id10, worldXZ) +
           w01 * tileSample(id01, worldXZ) +
           w11 * tileSample(id11, worldXZ)) / wsum;
        // slope-based rock blend: ground fades to rock past ~35°
        float slopeUp = clamp(normalize(vWorldNormal).y, 0.0, 1.0);
        float rockW = 1.0 - smoothstep(0.72, 0.82, slopeUp);
        groundCol = mix(groundCol, tileSample(8.0, worldXZ), rockW);
        diffuseColor.rgb *= groundCol;
        `,
      );
  };
  return material;
}
