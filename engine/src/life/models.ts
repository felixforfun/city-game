/** Model loader for ambient cars, pedestrians and the player avatar.
 * Car files are optimised single-primitive vertex-coloured GLBs (both
 * sports-car traffic slots use the baked ambient Porsche 911); character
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
  /** Single special wandering character kept outside the crowd pool. */
  krampus?: CharacterTemplate | null;
  /** Dedicated original-player NPC near spawn, loaded outside the crowd pool. */
  playerNpc?: CharacterTemplate | null;
}

const AMBIENT_PORSCHE_911_URL = new URL(
  "../../assets/models/cars/porsche_911_ambient.glb", import.meta.url,
).href;
const AMBIENT_CYBERTRUCK_URL = new URL(
  "../../assets/models/cars/cybertruck_ambient.glb", import.meta.url,
).href;
const AMBIENT_GOLF_GTI_URL = new URL(
  "../../assets/models/cars/vw_golf_gti_ambient.glb", import.meta.url,
).href;

export const CAR_MODEL_URLS = [
  new URL("../../assets/models/cars/cop.glb", import.meta.url).href,
  new URL("../../assets/models/cars/normalcar1.glb", import.meta.url).href,
  new URL("../../assets/models/cars/normalcar2.glb", import.meta.url).href,
  new URL("../../assets/models/cars/suv.glb", import.meta.url).href,
  AMBIENT_PORSCHE_911_URL,
  AMBIENT_PORSCHE_911_URL,
  new URL("../../assets/models/cars/taxi.glb", import.meta.url).href,
  AMBIENT_CYBERTRUCK_URL,
  AMBIENT_GOLF_GTI_URL,
];

export const CHARACTER_URLS = [
  new URL("../../assets/models/characters/man_tshirt.glb", import.meta.url).href,
  new URL("../../assets/models/characters/woman_sweater.glb", import.meta.url).href,
  new URL("../../assets/models/characters/teacher.glb", import.meta.url).href,
  new URL("../../assets/models/characters/bizwoman.glb", import.meta.url).href,
  new URL("../../assets/models/characters/elderlywoman.glb", import.meta.url).href,
  new URL("../../assets/models/characters/man_jacket.glb", import.meta.url).href,
];

export const KRAMPUS_URL = new URL(
  "../../assets/models/characters/krampus.glb", import.meta.url,
).href;

export const PLAYER_ME_URL = new URL(
  "../../assets/models/characters/player_me.glb", import.meta.url,
).href;
export const ORIGINAL_PLAYER_URL = CHARACTER_URLS[0]!;
export const PLAYER_CHARACTER_URL = PLAYER_ME_URL;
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

function keyAt(track: THREE.KeyframeTrack, time: number): number {
  const times = track.times;
  if (!times.length) return 0;
  let best = 0;
  let bestD = Infinity;
  for (let i = 0; i < times.length; i++) {
    const d = Math.abs(times[i]! - time);
    if (d < bestD) { bestD = d; best = i; }
  }
  return best;
}

/** Some rigged sources ship a zero-length Idle clip that is just Walk frame 0
 * (a frozen mid-stride pose). Replace it with a standing pose built from two
 * opposite walk phases (quaternion midpoint cancels the stride) plus a subtle
 * breathing key so the avatar has a real stand mode. */
export function synthesizeIdleClip(walk: THREE.AnimationClip): THREE.AnimationClip {
  const duration = walk.duration > 0 ? walk.duration : 1;
  const times = [0, 1.8, 3.6];
  const tracks: THREE.KeyframeTrack[] = [];
  const qa = new THREE.Quaternion();
  const qb = new THREE.Quaternion();
  const breath = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.012, 0, 0.006));
  for (const track of walk.tracks) {
    const size = track.getValueSize();
    if (!track.times.length) continue;
    const ia = keyAt(track, 0);
    const ib = keyAt(track, duration * 0.5);
    const va = Array.from(track.values.slice(ia * size, (ia + 1) * size));
    const vb = Array.from(track.values.slice(ib * size, (ib + 1) * size));
    let neutral: number[];
    if (track.name.endsWith(".quaternion")) {
      qa.fromArray(va as unknown as number[]);
      qb.fromArray(vb as unknown as number[]);
      qa.slerp(qb, 0.5).normalize();
      neutral = qa.toArray();
    } else {
      neutral = va.map((v, i) => (v + (vb[i] ?? v)) * 0.5);
    }
    const b1 = neutral.slice();
    const breathe = /(Spine|Head|neck)/i.test(track.name);
    if (breathe && track.name.endsWith(".quaternion")) {
      qa.fromArray(neutral as unknown as number[]).multiply(breath).normalize();
      b1.splice(0, 4, ...qa.toArray());
    } else if (track.name.includes("Hips.position") && size >= 3) {
      b1[1] = (b1[1] ?? 0) + 0.35; // source units are centimetres
    }
    const values = [...neutral, ...b1, ...neutral];
    const Ctor = track.constructor as new (
      name: string, times: number[], values: number[],
    ) => THREE.KeyframeTrack;
    tracks.push(new Ctor(track.name, times, values));
  }
  return new THREE.AnimationClip("Idle", 3.6, tracks);
}

export async function loadCharacterTemplate(
  url: string,
  loader = new GLTFLoader(),
): Promise<CharacterTemplate> {
  const gltf = await loader.loadAsync(url);
  const animations = normalizeCharacterClips(gltf.animations);
  const walk = THREE.AnimationClip.findByName(animations, "Walk");
  const idleIndex = animations.findIndex((clip) => clip.name === "Idle");
  if (walk && (idleIndex < 0 || animations[idleIndex]!.duration < 0.05)) {
    const idle = synthesizeIdleClip(walk);
    if (idleIndex >= 0) animations[idleIndex] = idle;
    else animations.push(idle);
  }
  return { scene: gltf.scene, animations };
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
  const [carGeometries, characters, krampus, playerNpc] = await Promise.all([
    loadCarGeometries(),
    loadCharacterTemplates(),
    loadCharacterTemplate(KRAMPUS_URL).catch((err) => {
      console.warn("special character model failed:", err);
      return null;
    }),
    loadCharacterTemplate(ORIGINAL_PLAYER_URL).catch((err) => {
      console.warn("player NPC model failed:", err);
      return null;
    }),
  ]);
  return { carGeometries, characters, krampus, playerNpc };
}
