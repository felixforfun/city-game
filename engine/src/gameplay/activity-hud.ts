/** A5.6-thin activity HUD: objective text, distance, waypoint arrow, timer,
 * speed (km/h), damage hint and a compact result card. Pure formatters are
 * exported for tests; the DOM adapter stays out of the Node flow runner. */

import type { Vec3 } from "./types";
import type { ActivitySnapshot } from "./activity-host";

export interface HudView {
  snapshot: ActivitySnapshot;
  player: Vec3;
  /** Horizontal forward vector of the camera/player view. */
  forward: { x: number; z: number };
  speedKmh: number;
  translate: (key: string, fallback?: string) => string;
  title: string;
}

export function distanceM(
  a: { x: number; z: number },
  b: { x: number; z: number },
): number {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

/** Clockwise rotation of an up-pointing arrow (degrees) that points from
 * the viewer toward `target`, given the viewer's horizontal forward. */
export function waypointArrowDeg(
  forward: { x: number; z: number },
  from: { x: number; z: number },
  target: { x: number; z: number },
): number | null {
  const dx = target.x - from.x;
  const dz = target.z - from.z;
  const len = Math.hypot(dx, dz);
  const fLen = Math.hypot(forward.x, forward.z);
  if (len < 1e-6 || fLen < 1e-6) return null;
  const fx = forward.x / fLen;
  const fz = forward.z / fLen;
  const tx = dx / len;
  const tz = dz / len;
  // In game axes +x is east (screen right when facing -z), +z is south.
  const rightX = -fz;
  const rightZ = fx;
  const forwardComp = tx * fx + tz * fz;
  const rightComp = tx * rightX + tz * rightZ;
  const deg = (Math.atan2(rightComp, forwardComp) * 180) / Math.PI;
  return (deg + 360) % 360;
}

export function formatTimer(seconds: number | null): string {
  if (seconds === null || !Number.isFinite(seconds)) return "";
  const clamped = Math.max(0, seconds);
  const total = Math.ceil(clamped);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${secs.toString().padStart(2, "0")}`;
}

export function formatSpeed(speedKmh: number): string {
  if (!Number.isFinite(speedKmh)) return "0";
  return `${Math.round(Math.max(0, speedKmh))}`;
}

export function formatMetric(metric: number): string {
  return Number.isInteger(metric) ? String(metric) : metric.toFixed(1);
}

export interface ActivityHudHandle {
  update(view: HudView): void;
  dispose(): void;
}

export interface ActivityHudCallbacks {
  onRestart: () => void;
  onQuit: () => void;
}

/** Mount the activity HUD. Positioned below the top-centre street-name pill
 * and away from bottom-corner touch controls. */
export function installActivityHud(
  callbacks: ActivityHudCallbacks,
): ActivityHudHandle {
  const root = document.createElement("div");
  root.id = "activity-hud";
  root.style.cssText =
    "position:fixed;left:max(10px,env(safe-area-inset-left));" +
    "top:calc(max(10px,env(safe-area-inset-top)) + 44px);" +
    "width:min(230px,46vw);padding:9px 11px;border-radius:12px;" +
    "background:rgba(16,22,28,0.62);color:#fff;" +
    "font:500 13px/1.4 system-ui,sans-serif;backdrop-filter:blur(5px);" +
    "pointer-events:none;user-select:none;z-index:42;display:none;" +
    "box-shadow:0 2px 12px rgba(0,0,0,0.25);";

  const titleEl = document.createElement("div");
  titleEl.style.cssText =
    "font-size:11px;letter-spacing:0.06em;text-transform:uppercase;opacity:0.7;margin-bottom:2px;";
  const objectiveEl = document.createElement("div");
  objectiveEl.style.cssText = "font-weight:600;font-size:14px;line-height:1.3;";
  const stepEl = document.createElement("div");
  stepEl.style.cssText = "font-size:11px;opacity:0.72;margin-top:1px;";
  const targetRow = document.createElement("div");
  targetRow.style.cssText =
    "display:flex;align-items:center;gap:8px;margin-top:7px;";
  const arrowEl = document.createElement("div");
  arrowEl.textContent = "▲";
  arrowEl.style.cssText =
    "width:22px;height:22px;display:flex;align-items:center;justify-content:center;" +
    "border-radius:50%;background:rgba(255,255,255,0.14);font-size:13px;" +
    "transition:transform 0.08s linear;";
  const distEl = document.createElement("div");
  distEl.style.cssText = "font-variant-numeric:tabular-nums;font-weight:600;";
  targetRow.append(arrowEl, distEl);
  const statsRow = document.createElement("div");
  statsRow.style.cssText =
    "display:flex;gap:12px;margin-top:5px;font-variant-numeric:tabular-nums;opacity:0.92;";
  const timerEl = document.createElement("div");
  const speedEl = document.createElement("div");
  const damageEl = document.createElement("div");
  statsRow.append(timerEl, speedEl, damageEl);
  root.append(titleEl, objectiveEl, stepEl, targetRow, statsRow);
  document.body.appendChild(root);

  const resultEl = document.createElement("div");
  resultEl.id = "activity-result";
  resultEl.style.cssText =
    "position:fixed;inset:0;display:none;align-items:center;justify-content:center;" +
    "background:rgba(8,12,16,0.45);z-index:60;padding:16px;";
  const card = document.createElement("div");
  card.style.cssText =
    "width:min(340px,90vw);padding:20px;border-radius:16px;" +
    "background:rgba(20,27,34,0.94);color:#fff;" +
    "font:500 14px/1.5 system-ui,sans-serif;text-align:center;" +
    "box-shadow:0 10px 40px rgba(0,0,0,0.45);";
  resultEl.appendChild(card);
  document.body.appendChild(resultEl);

  let lastKey = "";
  let lastCountdown = 0;
  let lastPhase: ActivitySnapshot["phase"] = "idle";

  const renderResult = (view: HudView) => {
    const snap = view.snapshot;
    const t = view.translate;
    card.textContent = "";
    const heading = document.createElement("div");
    heading.style.cssText = "font-size:20px;font-weight:700;margin-bottom:4px;";
    const status = snap.status;
    heading.textContent = t(
      status === "success" ? "hud.activity.result.success" : "hud.activity.result.fail",
      status === "success" ? "Completed" : "Failed",
    );
    card.appendChild(heading);
    const title = document.createElement("div");
    title.style.cssText = "opacity:0.75;font-size:12px;margin-bottom:12px;";
    title.textContent = view.title;
    card.appendChild(title);
    if (snap.result) {
      const metric = document.createElement("div");
      metric.style.cssText = "font-size:24px;font-weight:700;margin-bottom:4px;";
      metric.textContent = snap.result.thresholds.metric === "time_s"
        ? `${formatMetric(snap.result.metric)} s`
        : formatMetric(snap.result.metric);
      card.appendChild(metric);
      const medal = document.createElement("div");
      medal.style.cssText = "margin-bottom:10px;";
      medal.textContent = t(
        `hud.activity.medal.${snap.result.medal ?? "none"}`,
        snap.result.medal ?? t("hud.activity.medal.none", "no medal"),
      );
      card.appendChild(medal);
      const thresholds = document.createElement("div");
      thresholds.style.cssText = "font-size:12px;opacity:0.7;margin-bottom:10px;";
      const m = snap.result.thresholds;
      thresholds.textContent =
        `★ ${formatMetric(m.gold)} · ★★ ${formatMetric(m.silver)} · ★★★ ${formatMetric(m.bronze)}`;
      card.appendChild(thresholds);
      if (snap.result.best) {
        const best = document.createElement("div");
        best.style.cssText = "font-size:12px;opacity:0.75;margin-bottom:12px;";
        best.textContent =
          `${t("hud.activity.result.best", "Best")}: ${formatMetric(snap.result.best.metric)}` +
          (m.metric === "time_s" ? " s" : "");
        card.appendChild(best);
      }
    }
    const buttons = document.createElement("div");
    buttons.style.cssText = "display:flex;gap:10px;justify-content:center;";
    const restart = document.createElement("button");
    restart.type = "button";
    restart.textContent = t("hud.activity.restart", "Restart");
    restart.style.cssText =
      "padding:9px 16px;border-radius:10px;border:0;background:#f0b23c;color:#20160a;" +
      "font:600 14px system-ui,sans-serif;cursor:pointer;";
    restart.addEventListener("click", callbacks.onRestart);
    const quit = document.createElement("button");
    quit.type = "button";
    quit.textContent = t("hud.activity.quit", "Quit");
    quit.style.cssText =
      "padding:9px 16px;border-radius:10px;border:1px solid rgba(255,255,255,0.3);" +
      "background:transparent;color:#fff;font:600 14px system-ui,sans-serif;cursor:pointer;";
    quit.addEventListener("click", callbacks.onQuit);
    buttons.append(restart, quit);
    card.appendChild(buttons);
  };

  const renderCountdown = (view: HudView) => {
    const t = view.translate;
    root.style.display = "block";
    titleEl.textContent = view.title;
    objectiveEl.textContent = t("hud.activity.countdown", "Get ready");
    stepEl.textContent = `${Math.ceil(view.snapshot.countdownS)}`;
    targetRow.style.display = "none";
    statsRow.style.display = "none";
  };

  return {
    update(view: HudView) {
      const snap = view.snapshot;
      if (snap.phase === "idle" || snap.phase === "countdown") {
        if (snap.phase === "idle") {
          root.style.display = "none";
          resultEl.style.display = "none";
          lastPhase = "idle";
          return;
        }
        if (snap.phase !== lastPhase || snap.countdownS !== lastCountdown) {
          renderCountdown(view);
          lastPhase = snap.phase;
          lastCountdown = snap.countdownS;
        }
        if (snap.phase === "countdown") {
          stepEl.textContent = `${Math.ceil(snap.countdownS)}`;
          lastCountdown = snap.countdownS;
        }
        resultEl.style.display = "none";
        return;
      }
      lastPhase = snap.phase;
      if (snap.phase === "result") {
        root.style.display = "none";
        const key = `${snap.activityId}:${snap.result?.metric}:${snap.result?.medal}:${snap.status}`;
        if (key !== lastKey) {
          renderResult(view);
          lastKey = key;
        }
        resultEl.style.display = "flex";
        return;
      }
      resultEl.style.display = "none";
      root.style.display = "block";
      targetRow.style.display = "flex";
      statsRow.style.display = "flex";
      const hud = snap.hud;
      if (!hud) return;
      const t = view.translate;
      titleEl.textContent = view.title;
      objectiveEl.textContent = t(hud.objectiveKey, hud.objectiveFallback);
      stepEl.textContent =
        `${Math.min(hud.stopIndex + 1, hud.stopCount)}/${hud.stopCount}`;
      if (hud.phase === "dropoff") {
        stepEl.textContent = `${t("hud.activity.deliver", "Deliver")} · ${stepEl.textContent}`;
      }
      if (hud.distanceM === null || !hud.target) {
        targetRow.style.display = "none";
      } else {
        distEl.textContent = `${Math.round(hud.distanceM)} m`;
        const deg = waypointArrowDeg(view.forward, view.player, hud.target);
        arrowEl.style.transform = `rotate(${deg ?? 0}deg)`;
      }
      const timer = formatTimer(hud.timerS);
      timerEl.textContent = timer ? `⏱ ${timer}` : "";
      speedEl.textContent =
        `🚗 ${formatSpeed(view.speedKmh)} ${t("hud.activity.kmh", "km/h")}`;
      if (hud.damage !== null && hud.damageLimit !== null) {
        damageEl.textContent = `⚠ ${Math.round(hud.damage)}/${Math.round(hud.damageLimit)}`;
      } else {
        damageEl.textContent = "";
      }
    },
    dispose() {
      root.remove();
      resultEl.remove();
    },
  };
}
