/** A2.1 renderer + loop shell: profile-driven settings, fixed-step
 * accumulator (60 Hz, max 5 steps per frame), pause on hidden tab,
 * resize handling and a WebGL failure panel. */

import * as THREE from "three";

import type { Profile } from "./profiles";

export interface Shell {
  renderer: THREE.WebGLRenderer;
  /** Canvas the renderer draws into (for input handlers). */
  domElement: HTMLCanvasElement;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  sun: THREE.DirectionalLight;
  hemi: THREE.HemisphereLight;
  /** Register a per-step callback (60 Hz fixed step). */
  onStep: (fn: (dt: number) => void) => void;
  /** Register a per-render-frame callback. */
  onFrame: (fn: (dt: number) => void) => void;
  /** Temporary dark rig for `?time=night` until A2.8 time of day. */
  setNight: () => void;
  start: () => void;
  dispose: () => void;
}

export const FIXED_STEP_HZ = 60;
const MAX_STEPS_PER_FRAME = 5;

export function createRenderer(profile: Profile): THREE.WebGLRenderer {
  const renderer = new THREE.WebGLRenderer({
    antialias: profile.antialias,
    powerPreference: "high-performance",
  });
  renderer.setPixelRatio(
    Math.min(window.devicePixelRatio || 1, profile.pixelRatioCap),
  );
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap; // PCFSoft removed in r188
  return renderer;
}

export function createFailurePanel(message: string): HTMLElement {
  const panel = document.createElement("div");
  panel.id = "webglFailure";
  panel.style.cssText =
    "position:fixed;inset:0;display:flex;align-items:center;justify-content:center;" +
    "background:#12171b;color:#dfe7ea;font:600 14px/1.6 system-ui,sans-serif;" +
    "text-align:center;padding:24px;z-index:100";
  panel.textContent = message;
  document.body.appendChild(panel);
  return panel;
}

export function createShell(
  profile: Profile,
  opts: { attach?: (renderer: THREE.WebGLRenderer) => void } = {},
): Shell {
  let renderer: THREE.WebGLRenderer;
  try {
    renderer = createRenderer(profile);
  } catch {
    createFailurePanel(
      "WebGL is not available in this browser — the city cannot be rendered.",
    );
    throw new Error("webgl-unavailable");
  }
  (opts.attach ?? ((r) => {
    const container = document.getElementById("app");
    if (!container) throw new Error("missing #app container");
    container.appendChild(r.domElement);
  }))(renderer);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x9db8d2);
  scene.fog = new THREE.Fog(0x9db8d2, profile.fogEnd * 0.55, profile.fogEnd);

  const camera = new THREE.PerspectiveCamera(
    60,
    window.innerWidth / window.innerHeight,
    0.3,
    profile.farPlane,
  );

  const hemi = new THREE.HemisphereLight(0xcfe0f0, 0x8a7a68, 2.6);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xfff2dd, 3.2);
  sun.castShadow = true;
  sun.shadow.mapSize.set(profile.shadowMapSize, profile.shadowMapSize);
  sun.shadow.camera.far = profile.farPlane;
  scene.add(sun);

  const stepFns: Array<(dt: number) => void> = [];
  const frameFns: Array<(dt: number) => void> = [];
  let running = false;
  let lastTime = 0;
  let accumulator = 0;
  let lastErrorAt = 0;

  function invoke(fn: (dt: number) => void, dt: number): void {
    try {
      fn(dt);
    } catch (err) {
      // One throwing callback must not kill the whole animation loop (the
      // old tick skipped requestAnimationFrame and froze the last frame).
      const now = performance.now();
      if (now - lastErrorAt > 1000) {
        lastErrorAt = now;
        console.error("frame callback failed:", err);
      }
    }
  }

  function tick(now: number): void {
    if (!running) return;
    const dt = Math.min(0.1, (now - lastTime) / 1000);
    lastTime = now;

    accumulator += dt;
    let steps = 0;
    while (accumulator >= 1 / FIXED_STEP_HZ && steps < MAX_STEPS_PER_FRAME) {
      for (const fn of stepFns) invoke(fn, 1 / FIXED_STEP_HZ);
      accumulator -= 1 / FIXED_STEP_HZ;
      steps++;
    }
    if (steps === MAX_STEPS_PER_FRAME) accumulator = 0; // shed backlog

    for (const fn of frameFns) invoke(fn, dt);
    try {
      renderer.render(scene, camera);
    } catch (err) {
      const nowMs = performance.now();
      if (nowMs - lastErrorAt > 1000) {
        lastErrorAt = nowMs;
        console.error("render failed:", err);
      }
    }
    requestAnimationFrame(tick);
  }

  function start(): void {
    if (running) return;
    running = true;
    lastTime = performance.now();
    requestAnimationFrame(tick);
  }

  // A2.1: pause on hidden tab (rAF already throttles; drain the accumulator).
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      running = false;
      accumulator = 0;
    } else {
      start();
    }
  });

  window.addEventListener("resize", () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  });

  return {
    renderer,
    domElement: renderer.domElement,
    scene,
    camera,
    sun,
    hemi,
    onStep: (fn) => stepFns.push(fn),
    onFrame: (fn) => frameFns.push(fn),
    setNight: () => {
      scene.fog!.color.set(0x0c1320);
      hemi.intensity = 0.5;
      sun.intensity = 0.25;
      sun.castShadow = false;
    },
    start,
    dispose: () => {
      running = false;
      renderer.dispose();
    },
  };
}
