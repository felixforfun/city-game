/** A2.3 ground atlas: one procedural tile per A1.9 class, painted on a
 * canvas at load. Upgrade path: replace with CC0 photo sets (ambientCG)
 * and a ledger entry; tile layout stays the same. */

import { seeded } from "../core/helpers";
import { GROUND_CLASSES } from "./terrain";

export const ATLAS_COLS = 4;
export const ATLAS_TILE_PX = 256;

/** Tile origin (col, row) for a class id. */
export function tileOrigin(id: number): [number, number] {
  return [id % ATLAS_COLS, Math.floor(id / ATLAS_COLS)];
}

type Ctx = {
  fillStyle: string;
  fillRect: (x: number, y: number, w: number, h: number) => void;
  strokeStyle: string;
  lineWidth: number;
  beginPath: () => void;
  moveTo: (x: number, y: number) => void;
  lineTo: (x: number, y: number) => void;
  stroke: () => void;
};

function speckle(
  ctx: Ctx,
  id: number,
  ox: number,
  oy: number,
  size: number,
  colors: string[],
  count: number,
  dot: number,
): void {
  for (let i = 0; i < count; i++) {
    const r = seeded(7, `ground${id}-${i}`);
    ctx.fillStyle = colors[Math.floor(r() * colors.length)] ?? colors[0]!;
    const x = ox + r() * size;
    const y = oy + r() * size;
    const d = dot * (0.5 + r());
    ctx.fillRect(x, y, d, d);
  }
}

/** Paint class id `id` into the tile at (ox, oy). */
export function paintTile(
  ctx: Ctx,
  id: number,
  ox: number,
  oy: number,
  size: number,
): void {
  const base = [
    "#7a6a52", // 0 soil
    "#6f9e4a", // 1 lawn
    "#8fae4c", // 2 meadow
    "#3f5e33", // 3 forest floor
    "#b0975a", // 4 farmland
    "#d8c69a", // 5 sand
    "#8d8d8a", // 6 gravel
    "#a8a8a4", // 7 paved plaza
    "#77726c", // 8 rock
    "#5d5142", // 9 lakebed
    "#4f7d3a", // 10 garden
    "#7d9464", // 11 cemetery
    "#5c9e46", // 12 sports pitch
  ][id] ?? "#7a6a52";
  ctx.fillStyle = base;
  ctx.fillRect(ox, oy, size, size);

  switch (id) {
    case 1: // lawn: fine grass speckle
      speckle(ctx, id, ox, oy, size, ["#638f42", "#7fae55", "#5b8a3f"], 900, 2);
      break;
    case 2: // meadow: coarser, dry patches
      speckle(ctx, id, ox, oy, size, ["#87a84a", "#a3b45a", "#7a9a45"], 500, 4);
      break;
    case 3: // forest floor: dark litter
      speckle(ctx, id, ox, oy, size, ["#374f2c", "#4a3c2a", "#2f4527"], 700, 3);
      break;
    case 4: { // farmland: plough rows
      for (let y = 0; y < size; y += 12) {
        ctx.fillStyle = y % 24 === 0 ? "#a3864e" : "#bda26a";
        ctx.fillRect(ox, oy + y, size, 6);
      }
      break;
    }
    case 5: // sand
      speckle(ctx, id, ox, oy, size, ["#cdbc92", "#e2d2a8"], 800, 2);
      break;
    case 6: // gravel: angular speckle
      speckle(ctx, id, ox, oy, size, ["#9c9c98", "#7d7d7a", "#aeaeaa"], 600, 3);
      break;
    case 7: { // paved plaza: slab grid
      speckle(ctx, id, ox, oy, size, ["#b2b2ae", "#a0a09c"], 300, 3);
      ctx.strokeStyle = "#8e8e8a";
      ctx.lineWidth = 2;
      for (let k = 0; k <= size; k += size / 4) {
        ctx.beginPath();
        ctx.moveTo(ox + k, oy);
        ctx.lineTo(ox + k, oy + size);
        ctx.moveTo(ox, oy + k);
        ctx.lineTo(ox + size, oy + k);
        ctx.stroke();
      }
      break;
    }
    case 8: { // rock: cracks
      speckle(ctx, id, ox, oy, size, ["#6e6a64", "#827d76"], 400, 3);
      ctx.strokeStyle = "#5c5852";
      ctx.lineWidth = 2;
      for (let i = 0; i < 7; i++) {
        const r = seeded(11, `rock${i}`);
        ctx.beginPath();
        const x = ox + r() * size;
        const y = oy + r() * size;
        ctx.moveTo(x, y);
        ctx.lineTo(x + (r() - 0.5) * size * 0.5, y + (r() - 0.5) * size * 0.5);
        ctx.stroke();
      }
      break;
    }
    case 9: // lakebed: mud
      speckle(ctx, id, ox, oy, size, ["#4e4436", "#6a5c48"], 500, 3);
      break;
    case 12: { // sports pitch: mow stripes
      for (let y = 0; y < size; y += size / 6) {
        ctx.fillStyle = (y / (size / 6)) % 2 === 0 ? "#579a40" : "#65ab4d";
        ctx.fillRect(ox, oy + y, size, size / 6);
      }
      break;
    }
    default:
      speckle(ctx, id, ox, oy, size, ["#6d5d47", "#83735b"], 400, 3);
  }
}

/** Paint the full atlas onto a canvas context (size = cols × tile px). */
export function paintAtlas(ctx: Ctx): void {
  const px = ATLAS_TILE_PX;
  GROUND_CLASSES.forEach((_name, id) => {
    const [col, row] = tileOrigin(id);
    paintTile(ctx, id, col * px, row * px, px);
  });
}
