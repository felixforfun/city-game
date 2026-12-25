/** A2.6-thin water layer: loads the build's baked water meshes (one GLB
 * per body, vertices already at the body level) and gives them a simple
 * water shader: deep-blue base, fresnel towards the sky colour, gentle
 * roughness. Full card adds scrolling normal maps, depth tint and foam. */

import * as THREE from "three";

import type { CityPack, WaterEntry } from "./city-pack";

export interface WaterLayerParams {
  skyColor?: number;
  /** 1 = opaque lake, ~0.9 lets shallow lakebed hints through. */
  opacity?: number;
}

export function createWaterMaterial(
  params: WaterLayerParams = {},
): THREE.MeshStandardMaterial {
  const sky = new THREE.Color(params.skyColor ?? 0x9db8d2);
  const mat = new THREE.MeshStandardMaterial({
    color: 0x1d4f6e,
    transparent: (params.opacity ?? 0.94) < 1,
    opacity: params.opacity ?? 0.94,
    roughness: 0.12,
    metalness: 0.0,
  });
  mat.name = "water";
  mat.defines = { USE_UV: "" };
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uSky = { value: sky };
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        "#include <common>\nvarying vec3 vWorldPos;\nvarying vec3 vViewDir;",
      )
      .replace(
        "#include <worldpos_vertex>",
        `#include <worldpos_vertex>
vWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
vViewDir = cameraPosition - vWorldPos;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
uniform vec3 uSky;
varying vec3 vWorldPos;
varying vec3 vViewDir;`,
      )
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
// fresnel: steep view = deep blue, grazing = sky colour
vec3 viewDir = normalize(vViewDir);
float fres = pow(1.0 - clamp(dot(viewDir, vec3(0.0, 1.0, 0.0)), 0.0, 1.0), 3.0);
diffuseColor.rgb = mix(diffuseColor.rgb, uSky, fres * 0.7);`,
      );
  };
  return mat;
}

export class WaterLayer {
  private readonly material: THREE.MeshStandardMaterial;
  private loaded = false;

  constructor(
    private readonly pack: CityPack,
    private readonly scene: THREE.Scene,
    params: WaterLayerParams = {},
  ) {
    this.material = createWaterMaterial(params);
  }

  /** Load every body's baked GLB once (entries are few and global). */
  async loadAll(): Promise<number> {
    if (this.loaded) return 0;
    this.loaded = true;
    const entries = this.pack.manifest.water ?? [];
    if (!entries.length) return 0;
    const { GLTFLoader } = await import(
      "three/examples/jsm/loaders/GLTFLoader.js"
    );
    const loader = new GLTFLoader();
    let n = 0;
    await Promise.all(
      entries.map(async (entry: WaterEntry) => {
        try {
          const gltf = await loader.loadAsync(this.pack.file(entry.mesh));
          gltf.scene.traverse((child) => {
            const mesh = child as THREE.Mesh;
            if (mesh.isMesh) {
              mesh.material = this.material;
              mesh.receiveShadow = false;
              mesh.castShadow = false;
              n++;
            }
          });
          this.scene.add(gltf.scene);
        } catch (err) {
          console.warn(`water ${entry.id}:`, err);
        }
      }),
    );
    return n;
  }

  get meshCount(): number {
    let n = 0;
    this.scene.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (mesh.isMesh && (mesh.material as THREE.Material) === this.material) n++;
    });
    return n;
  }
}
