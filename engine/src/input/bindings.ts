/** A3.2 input layer: keyboard + touch joystick map to one action set
 * (move, look handled by OrbitControls, run, jump). Screen-relative move
 * values are converted to camera-relative world space by the caller.
 * Gamepad standard mapping is a remaining A3.2 slice. */

export interface ActionState {
  /** Screen-space move: x right, y forward (−1..1). */
  moveX: number;
  moveY: number;
  run: boolean;
  jump: boolean;
  /** Edge-triggered actions: true for one poll after the press. */
  actions: Record<"interact" | "enter" | "camera" | "map" | "pause", boolean>;
}

/** Keyboard/button → edge action mapping. */
const KEY_ACTIONS: Record<string, keyof ActionState["actions"]> = {
  e: "interact",
  f: "enter",
  c: "camera",
  m: "map",
  escape: "pause",
};
const PAD_BUTTON_ACTIONS: Record<number, keyof ActionState["actions"]> = {
  2: "interact", // X (standard mapping)
  3: "enter",    // Y
  8: "camera",   // Select/Back
  9: "map",      // Start
};

export interface InputBindings {
  state: ActionState;
  /** Returns the actions fired since the last call and clears them. */
  takeActions: () => (keyof ActionState["actions"])[];
  dispose: () => void;
}

function createJoystick(): { el: HTMLElement; knob: HTMLElement } {
  const el = document.createElement("div");
  el.style.cssText =
    "position:fixed;left:18px;bottom:18px;width:132px;height:132px;" +
    "border-radius:50%;background:rgba(255,255,255,0.14);" +
    "border:1px solid rgba(255,255,255,0.25);touch-action:none;z-index:50;";
  const knob = document.createElement("div");
  knob.style.cssText =
    "position:absolute;left:41px;top:41px;width:50px;height:50px;" +
    "border-radius:50%;background:rgba(255,255,255,0.45);pointer-events:none;";
  el.appendChild(knob);
  return { el, knob };
}

function createButton(label: string): HTMLElement {
  const el = document.createElement("div");
  el.textContent = label;
  el.style.cssText =
    "position:fixed;right:18px;bottom:26px;width:84px;height:84px;" +
    "border-radius:50%;background:rgba(255,255,255,0.18);" +
    "border:1px solid rgba(255,255,255,0.3);color:#fff;display:flex;" +
    "align-items:center;justify-content:center;font:600 15px system-ui;" +
    "touch-action:none;user-select:none;z-index:50;";
  return el;
}

export function createInputBindings(): InputBindings {
  const state: ActionState = {
    moveX: 0, moveY: 0, run: false, jump: false,
    actions: { interact: false, enter: false, camera: false, map: false, pause: false },
  };
  const keys = new Set<string>();

  const applyKeys = () => {
    const x = (keys.has("d") || keys.has("arrowright") ? 1 : 0) -
      (keys.has("a") || keys.has("arrowleft") ? 1 : 0);
    const y = (keys.has("w") || keys.has("arrowup") ? 1 : 0) -
      (keys.has("s") || keys.has("arrowdown") ? 1 : 0);
    state.moveX = x;
    state.moveY = y;
    state.run = keys.has("shift");
    state.jump = keys.has(" ");
  };

  const fireAction = (name: keyof ActionState["actions"]) => {
    state.actions[name] = true;
  };

  const onKeyDown = (e: KeyboardEvent) => {
    const k = e.key.toLowerCase();
    keys.add(k);
    applyKeys();
    const action = KEY_ACTIONS[k];
    if (action) fireAction(action);
  };
  const onKeyUp = (e: KeyboardEvent) => {
    keys.delete(e.key.toLowerCase());
    applyKeys();
  };
  window.addEventListener("keydown", onKeyDown);
  window.addEventListener("keyup", onKeyUp);

  // Gamepad (standard mapping), polled so consumers get fresh values.
  // Left stick = move, A = jump, B = run, X/Y/Select/Start = actions.
  const pollGamepad = () => {
    for (const pad of navigator.getGamepads?.() ?? []) {
      if (!pad) continue;
      const dz = (v: number) => (Math.abs(v) < 0.16 ? 0 : v);
      state.moveX = dz(pad.axes[0] ?? 0);
      state.moveY = -dz(pad.axes[1] ?? 0);
      state.jump = state.jump || (pad.buttons[0]?.pressed ?? false);
      state.run = state.run || (pad.buttons[1]?.pressed ?? false);
      for (const [b, name] of Object.entries(PAD_BUTTON_ACTIONS)) {
        if (pad.buttons[Number(b)]?.pressed) fireAction(name);
      }
      break; // first connected pad wins
    }
  };
  const pollFrame = () => {
    pollGamepad();
    requestAnimationFrame(pollFrame);
  };
  requestAnimationFrame(pollFrame);

  // touch joystick (bottom-left) + jump/act buttons (bottom-right)
  const { el: stick, knob } = createJoystick();
  const jumpBtn = createButton("JUMP");
  jumpBtn.style.bottom = "26px";
  const actBtn = createButton("ACT");
  actBtn.style.right = "112px";
  actBtn.style.bottom = "60px";
  let stickId: number | null = null;
  let jumpId: number | null = null;
  let actId: number | null = null;
  const stickR = 41;

  const stickMove = (e: PointerEvent) => {
    const r = stick.getBoundingClientRect();
    let dx = e.clientX - (r.left + r.width / 2);
    let dy = e.clientY - (r.top + r.height / 2);
    const len = Math.hypot(dx, dy);
    if (len > stickR) { dx = dx / len * stickR; dy = dy / len * stickR; }
    knob.style.left = `${41 + dx}px`;
    knob.style.top = `${41 + dy}px`;
    state.moveX = dx / stickR;
    state.moveY = -dy / stickR; // up on screen = forward
    // pushing the stick to the rim runs, like holding Shift on desktop
    // (recompute each move so pulling back to the centre stops running)
    state.run = keys.has("shift") || len > stickR * 0.85;
  };
  const stickDown = (e: PointerEvent) => {
    if (stickId !== null) return;
    stickId = e.pointerId;
    stick.setPointerCapture(e.pointerId);
    stickMove(e);
  };
  const stickUp = (e: PointerEvent) => {
    if (e.pointerId !== stickId) return;
    stickId = null;
    state.moveX = 0;
    state.moveY = 0;
    state.run = keys.has("shift");
    knob.style.left = "41px";
    knob.style.top = "41px";
  };
  // Touch browsers can drop pointer capture (e.g. when a swipe leaves the
  // element or the tablet loses focus), leaving the stick latched at its
  // last position and the car driving without a finger on the glass.
  const resetTouch = () => {
    stickId = null;
    jumpId = null;
    actId = null;
    state.moveX = 0;
    state.moveY = 0;
    state.jump = false;
    state.run = keys.has("shift");
    knob.style.left = "41px";
    knob.style.top = "41px";
  };
  const onVisibility = () => { if (document.hidden) resetTouch(); };
  const onWindowBlur = () => resetTouch();
  const jumpDown = (e: PointerEvent) => {
    if (jumpId !== null) return;
    jumpId = e.pointerId;
    jumpBtn.setPointerCapture(e.pointerId);
    state.jump = true;
  };
  const jumpUp = (e: PointerEvent) => {
    if (e.pointerId !== jumpId) return;
    jumpId = null;
    state.jump = false;
  };
  const actDown = (e: PointerEvent) => {
    if (actId !== null) return;
    actId = e.pointerId;
    actBtn.setPointerCapture(e.pointerId);
    fireAction("interact");
  };
  const actUp = (e: PointerEvent) => {
    if (e.pointerId !== actId) return;
    actId = null;
  };
  stick.addEventListener("pointerdown", stickDown);
  stick.addEventListener("pointermove", stickMove);
  stick.addEventListener("pointerup", stickUp);
  stick.addEventListener("pointercancel", stickUp);
  stick.addEventListener("lostpointercapture", stickUp);
  // window-level fallbacks: pointerup fires on the captured element only
  // if capture is still held
  window.addEventListener("pointerup", stickUp);
  window.addEventListener("pointercancel", stickUp);
  jumpBtn.addEventListener("pointerdown", jumpDown);
  jumpBtn.addEventListener("pointerup", jumpUp);
  jumpBtn.addEventListener("pointercancel", jumpUp);
  jumpBtn.addEventListener("lostpointercapture", jumpUp);
  window.addEventListener("pointerup", jumpUp);
  window.addEventListener("pointercancel", jumpUp);
  actBtn.addEventListener("pointerdown", actDown);
  actBtn.addEventListener("pointerup", actUp);
  actBtn.addEventListener("pointercancel", actUp);
  actBtn.addEventListener("lostpointercapture", actUp);
  window.addEventListener("pointerup", actUp);
  window.addEventListener("pointercancel", actUp);
  window.addEventListener("blur", onWindowBlur);
  document.addEventListener("visibilitychange", onVisibility);
  for (const el of [stick, jumpBtn, actBtn]) {
    el.addEventListener("touchstart", (e) => e.preventDefault(), { passive: false });
  }
  document.body.appendChild(stick);
  document.body.appendChild(jumpBtn);
  document.body.appendChild(actBtn);

  return {
    state,
    takeActions: () => {
      const fired: (keyof ActionState["actions"])[] = [];
      for (const name of Object.keys(state.actions) as (keyof ActionState["actions"])[]) {
        if (state.actions[name]) {
          fired.push(name);
          state.actions[name] = false;
        }
      }
      return fired;
    },
    dispose: () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("pointerup", stickUp);
      window.removeEventListener("pointercancel", stickUp);
      window.removeEventListener("pointerup", jumpUp);
      window.removeEventListener("pointercancel", jumpUp);
      window.removeEventListener("pointerup", actUp);
      window.removeEventListener("pointercancel", actUp);
      window.removeEventListener("blur", onWindowBlur);
      document.removeEventListener("visibilitychange", onVisibility);
      stick.remove();
      jumpBtn.remove();
      actBtn.remove();
    },
  };
}
