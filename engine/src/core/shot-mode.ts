/** A2.13-thin shot mode: `?shot=<id>` loads `qa/shots.json`, puts the
 * camera at the shot's pose, waits for streaming to go idle and two
 * rendered frames, then sets `document.title = "SHOT_READY"` so the
 * capture tool can screenshot deterministically. Bench mode waits. */

import * as THREE from "three";

import type { CityPack } from "../world/city-pack";

export interface ShotSpec {
  id: string;
  pos: [number, number, number];
  target: [number, number, number];
  fov?: number;
  time?: string;
  weather?: string;
}

export interface ShotModeContext {
  streamerIdle: () => boolean;
  onRendered: (fn: () => void) => void;
}

export async function installShotMode(
  pack: CityPack,
  camera: THREE.PerspectiveCamera,
  ctx: ShotModeContext,
): Promise<boolean> {
  const shotId = new URLSearchParams(window.location.search).get("shot");
  if (!shotId) return false;
  const resp = await fetch(pack.url("qa/shots.json"));
  if (!resp.ok) {
    document.title = "SHOT_MISSING";
    return true;
  }
  const shots = (await resp.json()) as { shots?: ShotSpec[] } | ShotSpec[];
  const list = Array.isArray(shots) ? shots : shots.shots ?? [];
  const shot = list.find((s) => s.id === shotId);
  if (!shot) {
    document.title = "SHOT_MISSING";
    return true;
  }
  camera.position.set(...shot.pos);
  camera.lookAt(...shot.target);
  if (shot.fov) {
    camera.fov = shot.fov;
    camera.updateProjectionMatrix();
  }
  // wait for streaming idle, then two rendered frames
  const waitIdle = (): Promise<void> => new Promise((resolve) => {
    const check = () => (ctx.streamerIdle() ? resolve() : setTimeout(check, 100));
    check();
  });
  await waitIdle();
  let frames = 0;
  await new Promise<void>((resolve) => {
    ctx.onRendered(() => {
      if (++frames >= 2) resolve();
    });
  });
  document.title = "SHOT_READY";
  return true;
}
