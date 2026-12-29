/* Frame-cadence overlay ported from the legacy prototype (bench-stats.js). */

declare global {
  interface Window {
    __benchInfo?: () => string;
    __cam?: import("three").PerspectiveCamera;
    __scene?: import("three").Scene;
    __colliders?: () => number;
    __player?: import("../world/character-controller").OnFootController;
    __playerAvatar?: import("../player/avatar").PlayerAvatar;
    __playerNpc?: () => import("../life/player-npc").PlayerNpc | null;
    __input?: { moveX: number; moveY: number; run: boolean; jump: boolean };
    __followCam?: import("../world/spring-arm").FollowCamera;
    __driving?: import("../vehicles/driving").Driving;
    __audio?: import("../audio/driving-audio").DrivingAudio;
    __seagulls?: () => { count: number; baseY: number };
    __zeppelins?: () => {
      count: number;
      ships: Array<import("../world/zeppelins").ZeppelinSnapshot>;
    };
    __waterAt?: (x: number, z: number) => boolean;
    __pedestrians?: () => Array<{ x: number; z: number; role?: string; speed: number }>;
    __ambientCarColliders?: () => number;
    __v3?: (x: number, y: number, z: number) => import("three").Vector3;
    __world?: import("@dimforge/rapier3d-compat").World;
    __rapier?: unknown;
  }
}

export interface FrameStats {
  fps: number;
  p50: number;
  p95: number;
  max: number;
  samples: number;
}

export function summarizeFrameDeltas(deltas: readonly number[]): FrameStats | null {
  if (deltas.length < 40) return null;
  const sorted = [...deltas].sort((a, b) => a - b);
  const n = sorted.length;
  const avg = sorted.reduce((a, b) => a + b, 0) / n;
  const p50 = sorted[n >> 1];
  const p95 = sorted[Math.max(0, Math.floor(n * 0.95) - 1)];
  const max = sorted[n - 1];
  if (p50 === undefined || p95 === undefined || max === undefined) return null;
  return {
    fps: Math.round(1000 / avg),
    p50,
    p95,
    max,
    samples: n,
  };
}

export function installBenchOverlay(): HTMLElement {
  const el = document.createElement("div");
  el.id = "benchStats";
  el.style.cssText =
    "position:fixed;left:8px;bottom:8px;z-index:60;background:rgba(15,18,20,.74);color:#dfe7ea;font:600 11px/1.55 ui-monospace,SFMono-Regular,monospace;padding:6px 9px;border-radius:8px;pointer-events:none;white-space:pre";
  document.body.appendChild(el);

  const deltas: number[] = [];
  let last = performance.now();
  function loop(now: number): void {
    const dt = now - last;
    last = now;
    if (dt < 3000) {
      deltas.push(dt);
      if (deltas.length > 300) deltas.shift();
    }
    requestAnimationFrame(loop);
  }
  requestAnimationFrame(loop);

  const webgpu = navigator.gpu ? "WebGPU: available" : "WebGPU: not available";
  window.setInterval(() => {
    const stats = summarizeFrameDeltas(deltas);
    if (!stats) return;
    let info = "";
    try {
      info = window.__benchInfo ? String(window.__benchInfo()) : "";
    } catch {
      /* ignore info errors */
    }
    el.textContent = `${stats.fps} fps · p50 ${stats.p50.toFixed(1)} ms · p95 ${stats.p95.toFixed(1)} ms · max ${stats.max.toFixed(0)} ms\n${webgpu}${info ? " · " + info : ""}`;
  }, 500);

  return el;
}
