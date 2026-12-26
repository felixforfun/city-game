/** A2.12-thin debug API: `window.__game` (ready / teleport / stats) plus
 * the click position picker. Full card adds lil-gui, POI pickers, free
 * camera, collider view, spawnVehicle, probe and mission helpers. */

declare global {
  var __game: GameApi | undefined;
}

export interface Place {
  /** Frame-space [x, z]; y comes from the terrain at teleport time. */
  pos: [number, number];
  src: string;
}

export interface LifeStats {
  cars: number;
  pedestrians: number;
  visibleCars: number;
  visiblePedestrians: number;
}

export interface GameStats {
  pos: { x: number; y: number; z: number };
  grounded: boolean;
  chunks: { visible: number; pending: number; cached: number };
  facades: number;
  roads: number;
  props: number;
  fps: number;
  life: LifeStats | null;
}

export interface GameApi {
  /** Resolves once the player is spawned on the terrain. */
  ready(): Promise<boolean>;
  /** Teleport the player to a place ({pos:[x,z]}); returns stats. */
  teleport(place: Place | { pos: [number, number] }): GameStats;
  /** Current stats snapshot. */
  stats(): GameStats;
  /** Activity host controls (null when no ?activity= is loaded). */
  activity: import("../gameplay/activity-runtime").ActivityApi | null;
}

export interface GameApiContext {
  playerSpawned: () => Promise<boolean>;
  terrainHeight: (x: number, z: number) => number | null;
  spawn: (x: number, yFeet: number, z: number) => void;
  playerPos: () => { x: number; y: number; z: number };
  grounded: () => boolean;
  streamerStats: () => { visible: number; pending: number; cached: number };
  facadeCount: () => number;
  roadCount: () => number;
  propCount: () => number;
  fps: () => number;
  lifeStats?: () => LifeStats | null;
  /** Ground meshes for the picker ray. */
  groundMeshes: () => THREE.Object3D[];
  /** Activity API when an activity is loaded. */
  activity?: () => import("../gameplay/activity-runtime").ActivityApi | null;
}

import * as THREE from "three";

export function installGameApi(
  ctx: GameApiContext,
  target: { __game?: GameApi } = globalThis,
): GameApi {
  let readyPromise: Promise<boolean> | null = null;
  const api: GameApi = {
    ready() {
      readyPromise ??= ctx.playerSpawned();
      return readyPromise;
    },
    teleport(place) {
      const [x, z] = place.pos;
      const h = ctx.terrainHeight(x, z);
      if (h === null) throw new Error(`teleport: no terrain at ${x},${z}`);
      ctx.spawn(x, h, z);
      return api.stats();
    },
    stats() {
      return {
        pos: ctx.playerPos(),
        grounded: ctx.grounded(),
        chunks: ctx.streamerStats(),
        facades: ctx.facadeCount(),
        roads: ctx.roadCount(),
        props: ctx.propCount(),
        fps: ctx.fps(),
        life: ctx.lifeStats?.() ?? null,
      };
    },
    get activity() {
      return ctx.activity?.() ?? null;
    },
  };
  target.__game = api;
  return api;
}

/** A2.12 position picker: a click without drag prints and copies a
 * `place` JSON snippet in the 02-conventions format. */
export function installPositionPicker(
  canvas: HTMLCanvasElement,
  camera: THREE.Camera,
  ctx: Pick<GameApiContext, "groundMeshes">,
): () => void {
  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  let downAt: { x: number; y: number } | null = null;

  const onDown = (e: PointerEvent) => {
    downAt = { x: e.clientX, y: e.clientY };
  };
  const onUp = (e: PointerEvent) => {
    if (!downAt) return;
    const moved = Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y);
    downAt = null;
    if (moved > 6) return; // a drag is the camera look, not a pick
    const rect = canvas.getBoundingClientRect();
    ndc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    ndc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(ndc, camera);
    const hits = raycaster.intersectObjects(ctx.groundMeshes(), false);
    const hit = hits[0];
    if (!hit) return;
    const place: Place = {
      pos: [Math.round(hit.point.x * 100) / 100,
            Math.round(hit.point.z * 100) / 100],
      src: `picker:${new Date().toISOString().slice(0, 10)}`,
    };
    const json = JSON.stringify(place);
    console.log("place:", json);
    const clip = typeof navigator !== "undefined" ? navigator.clipboard : undefined;
    void clip?.writeText(json).catch(() => {});
  };
  canvas.addEventListener("pointerdown", onDown);
  canvas.addEventListener("pointerup", onUp);
  return () => {
    canvas.removeEventListener("pointerdown", onDown);
    canvas.removeEventListener("pointerup", onUp);
  };
}
