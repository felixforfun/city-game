/** Compact driving HUD: speedometer and damage-o-meter, visible only while
 * the player sits in a vehicle. DOM-only and mobile-safe (safe-area insets). */

export interface DrivingHudState {
  speedKmh: number;
  health: number;
  damageLevel: string;
}

export interface DrivingHudHandle {
  update(): void;
  dispose(): void;
}

/** Damage in whole percent (0 = pristine, 100 = wrecked). */
export function hudDamagePercent(health: number): number {
  if (!Number.isFinite(health)) return 0;
  return Math.round(Math.max(0, Math.min(100, 100 - health)));
}

/** Short tier label for the damage meter. */
export function hudDamageLabel(level: string): string {
  switch (level) {
    case "dead": return "WRECKED";
    case "heavy_smoke": return "CRITICAL";
    case "light_smoke": return "DAMAGED";
    default: return "OK";
  }
}

export function hudSpeedKmh(speedKmh: number): number {
  if (!Number.isFinite(speedKmh)) return 0;
  return Math.round(Math.max(0, speedKmh));
}

function damageColor(percent: number): string {
  if (percent >= 75) return "#e0503a";
  if (percent >= 40) return "#e2a33b";
  return "#5fc26b";
}

export function installDrivingHud(
  getState: () => DrivingHudState | null,
): DrivingHudHandle {
  const el = document.createElement("div");
  el.id = "driving-hud";
  el.style.cssText =
    "position:fixed;right:max(12px,env(safe-area-inset-right));" +
    "top:calc(max(10px,env(safe-area-inset-top)) + 8px);" +
    "min-width:148px;padding:9px 12px 10px;border-radius:14px;" +
    "background:rgba(14,20,26,0.68);color:#fff;" +
    "font:600 13px/1.2 system-ui,sans-serif;z-index:45;" +
    "pointer-events:none;user-select:none;opacity:0;" +
    "transition:opacity 0.2s ease;backdrop-filter:blur(5px);" +
    "box-shadow:0 4px 18px rgba(0,0,0,0.28);";
  const speedRow = document.createElement("div");
  speedRow.style.cssText =
    "display:flex;align-items:baseline;gap:5px;margin-bottom:7px;";
  const speed = document.createElement("span");
  speed.style.cssText =
    "font:700 30px/1 system-ui,sans-serif;letter-spacing:-0.02em;" +
    "font-variant-numeric:tabular-nums;min-width:54px;";
  speed.textContent = "0";
  const unit = document.createElement("span");
  unit.textContent = "km/h";
  unit.style.cssText = "font:600 11px system-ui,sans-serif;opacity:0.68;";
  speedRow.append(speed, unit);

  const damageRow = document.createElement("div");
  damageRow.style.cssText =
    "display:flex;justify-content:space-between;align-items:center;" +
    "font:600 10px system-ui,sans-serif;letter-spacing:0.04em;" +
    "opacity:0.88;margin-bottom:4px;";
  const damageLabel = document.createElement("span");
  damageLabel.textContent = "DAMAGE";
  const damageValue = document.createElement("span");
  damageValue.textContent = "0%";
  damageValue.style.cssText = "font-variant-numeric:tabular-nums;";
  damageRow.append(damageLabel, damageValue);

  const track = document.createElement("div");
  track.style.cssText =
    "height:6px;border-radius:999px;background:rgba(255,255,255,0.16);" +
    "overflow:hidden;";
  const fill = document.createElement("div");
  fill.style.cssText =
    "height:100%;width:0%;border-radius:999px;background:#5fc26b;" +
    "transition:width 0.15s linear,background 0.2s linear;";
  track.append(fill);
  el.append(speedRow, damageRow, track);
  document.body.appendChild(el);

  let visible = false;
  let lastLabel = "";
  let lastColor = "";
  return {
    update() {
      const state = getState();
      const on = state !== null;
      if (on !== visible) {
        visible = on;
        el.style.opacity = on ? "1" : "0";
      }
      if (!state) return;
      speed.textContent = String(hudSpeedKmh(state.speedKmh));
      const pct = hudDamagePercent(state.health);
      const label = hudDamageLabel(state.damageLevel);
      const text = `${pct}% ${label}`;
      if (text !== lastLabel) {
        lastLabel = text;
        damageValue.textContent = text;
      }
      const color = damageColor(pct);
      if (color !== lastColor) {
        lastColor = color;
        fill.style.background = color;
      }
      fill.style.width = `${pct}%`;
    },
    dispose() {
      el.remove();
    },
  };
}
