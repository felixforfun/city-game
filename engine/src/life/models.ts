/** CC0 model loader for ambient cars, pedestrians and the player avatar.
 * Car files are optimised single-primitive vertex-coloured GLBs; character
 * files are simplified rigged realistic humans with embedded textures and
 * Walk/Run/Idle clips. Failures resolve to an empty set so callers keep
 * their procedural fallbacks. */

import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";

export interface CharacterTemplate {
  scene: THREE.Group;
  animations: THREE.AnimationClip[];
}

export interface LifeModels {
  carGeometries: THREE.BufferGeometry[];
  characters: CharacterTemplate[];
}

export const CAR_MODEL_URLS = [
  new URL("../../assets/models/cars/cop.glb", import.meta.url).href,
  new URL("../../assets/models/cars/normalcar1.glb", import.meta.url).href,
  new URL("../../assets/models/cars/normalcar2.glb", import.meta.url).href,
  new URL("../../assets/models/cars/suv.glb", import.meta.url).href,
  new URL("../../assets/models/cars/sportscar.glb", import.meta.url).href,
  new URL("../../assets/models/cars/sportscar2.glb", import.meta.url).href,
  new URL("../../assets/models/cars/taxi.glb", import.meta.url).href,
];

export const CHARACTER_URLS = [
  new URL("../../assets/models/characters/man_tshirt.glb", import.meta.url).href,
  new URL("../../assets/models/characters/woman_sweater.glb", import.meta.url).href,
  new URL("../../assets/models/characters/teacher.glb", import.meta.url).href,
];

export const PLAYER_CHARACTER_URL = CHARACTER_URLS[0]!;
/** Source models are authored at real-world height (1.65-1.78 m). */
export const CHARACTER_SCALE = 1;

const CANONICAL_CLIPS: Record<string, string> = {
  idle: "Idle",
  walk: "Walk",
  run: "Run",
  jump: "Jump",
};

/** Source clips use mixed case (`walk`, `run`, `Idle`); normalise to the
 * canonical names shared by the avatar and pedestrian renderer. */
export function normalizeCharacterClips(
  clips: readonly THREE.AnimationClip[],
): THREE.AnimationClip[] {
  return clips.map((clip) => {
    const canonical = CANONICAL_CLIPS[clip.name.toLowerCase()];
    if (canonical) clip.name = canonical;
    return clip;
  });
}

export async function loadCharacterTemplate(
  url: string,
  loader = new GLTFLoader(),
): Promise<CharacterTemplate> {
  const gltf = await loader.loadAsync(url);
  return {
    scene: gltf.scene,
    animations: normalizeCharacterClips(gltf.animations),
  };
}

export async function loadCharacterTemplates(
  urls: readonly string[] = CHARACTER_URLS,
  loader = new GLTFLoader(),
): Promise<CharacterTemplate[]> {
  const results = await Promise.allSettled(
    urls.map((url) => loadCharacterTemplate(url, loader)),
  );
  const out: CharacterTemplate[] = [];
  for (const result of results) {
    if (result.status === "fulfilled") out.push(result.value);
    else console.warn("character model failed:", result.reason);
  }
  return out;
}

export async function loadCarGeometries(
  urls: readonly string[] = CAR_MODEL_URLS,
  loader = new GLTFLoader(),
): Promise<THREE.BufferGeometry[]> {
  const results = await Promise.allSettled(
    urls.map(async (url) => {
      const gltf = await loader.loadAsync(url);
      let geometry: THREE.BufferGeometry | null = null;
      gltf.scene.traverse((child) => {
        const mesh = child as THREE.Mesh;
        if (!geometry && mesh.isMesh) geometry = mesh.geometry;
      });
      if (!geometry) throw new Error(`no mesh in ${url}`);
      return geometry;
    }),
  );
  const out: THREE.BufferGeometry[] = [];
  for (const result of results) {
    if (result.status === "fulfilled") out.push(result.value);
    else console.warn("car model failed:", result.reason);
  }
  return out;
}

export async function loadLifeModels(): Promise<LifeModels> {
  const [carGeometries, characters] = await Promise.all([
    loadCarGeometries(),
    loadCharacterTemplates(),
  ]);
  return { carGeometries, characters };
}
