/** Unobtrusive street-name HUD: looks up the nearest named road edge in
 * the road graph (A3.2/A2.5 data) and shows a small fading label at the
 * top centre while the player or car is on a named street. */

export interface StreetGraph {
  edges: Array<{
    name?: string;
    points?: number[][];
  }>;
}

export interface NearestStreet {
  name: string;
  distance: number;
}

function segmentDistance(
  x: number, z: number,
  ax: number, az: number,
  bx: number, bz: number,
): number {
  const dx = bx - ax, dz = bz - az;
  const len2 = dx * dx + dz * dz;
  let t = len2 > 0 ? ((x - ax) * dx + (z - az) * dz) / len2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(x - (ax + dx * t), z - (az + dz * t));
}

/** Nearest named street within `maxDistance` metres (null if none). */
export function nearestNamedStreet(
  x: number,
  z: number,
  graph: StreetGraph,
  maxDistance = 25,
): NearestStreet | null {
  let best: NearestStreet | null = null;
  for (const edge of graph.edges) {
    const name = edge.name?.trim();
    const pts = edge.points;
    if (!name || !pts || pts.length < 2) continue;
    let d = Infinity;
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1]!, b = pts[i]!;
      if (a.length < 2 || b.length < 2) continue;
      d = Math.min(d, segmentDistance(x, z, a[0]!, a[1]!, b[0]!, b[1]!));
    }
    if (d <= maxDistance && (!best || d < best.distance)) {
      best = { name, distance: d };
    }
  }
  return best;
}

export interface StreetHudHandle {
  update(dt: number): void;
  dispose(): void;
}

export function installStreetHud(
  graph: StreetGraph,
  opts: {
    active: () => boolean;
    position: () => { x: number; z: number };
    maxDistance?: number;
  },
): StreetHudHandle {
  const el = document.createElement("div");
  el.id = "street-hud";
  el.textContent = "";
  el.style.cssText =
    "position:fixed;right:max(10px,env(safe-area-inset-right));" +
    "top:max(10px,env(safe-area-inset-top));" +
    "max-width:min(42vw,220px);padding:3px 11px;" +
    "border-radius:999px;background:rgba(16,22,28,0.55);color:#fff;" +
    "font:500 13px/1.35 system-ui,sans-serif;letter-spacing:0.01em;" +
    "white-space:nowrap;overflow:hidden;text-overflow:ellipsis;" +
    "pointer-events:none;user-select:none;z-index:40;opacity:0;" +
    "transition:opacity 0.25s ease;backdrop-filter:blur(4px);";
  document.body.appendChild(el);

  let timer = 0;
  let current = "";
  let visible = false;
  const maxDistance = opts.maxDistance ?? 25;
  const setVisible = (on: boolean) => {
    if (on === visible) return;
    visible = on;
    el.style.opacity = on ? "1" : "0";
  };

  return {
    update(dt: number) {
      timer += dt;
      if (timer < 0.2) return;
      timer = 0;
      if (!opts.active()) {
        setVisible(false);
        return;
      }
      const p = opts.position();
      const hit = nearestNamedStreet(p.x, p.z, graph, maxDistance);
      if (!hit) {
        setVisible(false);
        return;
      }
      if (hit.name !== current) {
        current = hit.name;
        el.textContent = hit.name;
      }
      setVisible(true);
    },
    dispose() {
      el.remove();
    },
  };
}
