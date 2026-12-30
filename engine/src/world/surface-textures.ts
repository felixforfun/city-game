/** CC0 surface textures (Poly Haven, resized for mobile). Every loader
 * resolves independently: missing files keep the procedural shaders in
 * ground-atlas/ground-material/roads-material. */

import * as THREE from "three";

export interface SurfaceTextures {
  groundAtlas?: THREE.Texture;
  asphalt?: THREE.Texture;
  cobble?: THREE.Texture;
  /** ER-010 paving classes (ambientCG CC0, see ledger). */
  fanCobble?: THREE.Texture;
  smallSetts?: THREE.Texture;
  slabs?: THREE.Texture;
}

export const SURFACE_TEXTURE_URLS = {
  groundAtlas: new URL("../../assets/textures/ground-atlas.jpg", import.meta.url).href,
  asphalt: new URL("../../assets/textures/asphalt.jpg", import.meta.url).href,
  cobble: new URL("../../assets/textures/cobble.jpg", import.meta.url).href,
  fanCobble: new URL("../../assets/textures/PavingStones151_color.jpg", import.meta.url).href,
  smallSetts: new URL("../../assets/textures/PavingStones119_color.jpg", import.meta.url).href,
  slabs: new URL("../../assets/textures/PavingStones042_color.jpg", import.meta.url).href,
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
  const [atlas, asphalt, cobble, fanCobble, smallSetts, slabs] =
    await Promise.allSettled([
      loader.loadAsync(SURFACE_TEXTURE_URLS.groundAtlas),
      loader.loadAsync(SURFACE_TEXTURE_URLS.asphalt),
      loader.loadAsync(SURFACE_TEXTURE_URLS.cobble),
      loader.loadAsync(SURFACE_TEXTURE_URLS.fanCobble),
      loader.loadAsync(SURFACE_TEXTURE_URLS.smallSetts),
      loader.loadAsync(SURFACE_TEXTURE_URLS.slabs),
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
  for (const [key, res, label] of [
    ["fanCobble", fanCobble, "fan cobble"],
    ["smallSetts", smallSetts, "small setts"],
    ["slabs", slabs, "slabs"],
  ] as const) {
    if (res.status === "fulfilled") out[key] = configureMap(res.value);
    else console.warn(`${label} texture failed; using procedural shader:`, res.reason);
  }
  return out;
}
