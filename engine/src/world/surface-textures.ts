/** CC0 surface textures (Poly Haven, resized for mobile). Every loader
 * resolves independently: missing files keep the procedural shaders in
 * ground-atlas/ground-material/roads-material. */

import * as THREE from "three";

export interface SurfaceTextures {
  groundAtlas?: THREE.Texture;
  asphalt?: THREE.Texture;
  cobble?: THREE.Texture;
}

export const SURFACE_TEXTURE_URLS = {
  groundAtlas: new URL("../../assets/textures/ground-atlas.jpg", import.meta.url).href,
  asphalt: new URL("../../assets/textures/asphalt.jpg", import.meta.url).href,
  cobble: new URL("../../assets/textures/cobble.jpg", import.meta.url).href,
} as const;

function configureMap(tex: THREE.Texture, repeat = true): THREE.Texture {
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

export async function loadSurfaceTextures(
  loader = new THREE.TextureLoader(),
): Promise<SurfaceTextures> {
  const out: SurfaceTextures = {};
  const [atlas, asphalt, cobble] = await Promise.allSettled([
    loader.loadAsync(SURFACE_TEXTURE_URLS.groundAtlas),
    loader.loadAsync(SURFACE_TEXTURE_URLS.asphalt),
    loader.loadAsync(SURFACE_TEXTURE_URLS.cobble),
  ]);
  if (atlas.status === "fulfilled") {
    const tex = atlas.value;
    tex.flipY = false;
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.minFilter = THREE.LinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.generateMipmaps = false;
    tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.needsUpdate = true;
    out.groundAtlas = tex;
  } else {
    console.warn("ground atlas texture failed; using procedural tiles:", atlas.reason);
  }
  if (asphalt.status === "fulfilled") out.asphalt = configureMap(asphalt.value);
  else console.warn("asphalt texture failed; using procedural shader:", asphalt.reason);
  if (cobble.status === "fulfilled") out.cobble = configureMap(cobble.value);
  else console.warn("cobble texture failed; using procedural shader:", cobble.reason);
  return out;
}
