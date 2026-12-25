"""A1.9 ground classes: rasterise landuse/natural/leisure into ground.png.

Per chunk (matching the terrain bins), an n x n 8-bit greyscale PNG where
the value is the ground class id. Class ids come from the card A1.9 table;
painting goes lowest priority first so the card's priority (plaza > pitch >
water bed > park/lawn > forest > farmland > default) holds. Cell centres
inside a class polygon get that class; cells no polygon covers stay at the
default (0 soil). Water bed polygons come from the water stage (bodies.json),
plazas from the roads layers, everything else from the landuse layer.

ESA WorldCover fallback is not wired: no WorldCover source/adapter exists in
this pipeline yet (see PLAYBOOK_FEEDBACK); OSM-only for now.

Writes build/chunks/c_<ix>_<iz>/ground.png, merges {"ground": {step, n}}
into the chunk meta.json and writes work/ground/qa.json (class histogram).
"""

from __future__ import annotations

import json
from collections import Counter
from pathlib import Path

import numpy as np
from PIL import Image
from shapely import contains_xy
from shapely import wkt as shp_wkt
from shapely.geometry import Polygon

CLASS_DEFAULT = 0

# card A1.9: 0 soil, 1 lawn/grass, 2 meadow, 3 forest floor, 4 farmland,
# 5 sand/beach, 6 gravel, 7 paved plaza, 8 rock, 9 lakebed, 10 garden,
# 11 cemetery, 12 sports pitch
PAINT_ORDER = [0, 4, 3, 1, 2, 5, 6, 8, 10, 11, 9, 12, 7]


def classify(tags: dict) -> int | None:
    """Tag -> ground class id, or None for polygons that don't paint."""
    t = tags
    if t.get("leisure") == "pitch":
        return 12
    if t.get("leisure") in ("park", "common", "dog_park") or \
            t.get("landuse") in ("grass", "village_green"):
        return 1
    if t.get("landuse") == "meadow" or t.get("natural") == "meadow":
        return 2
    if t.get("landuse") == "forest" or t.get("natural") == "wood":
        return 3
    if t.get("landuse") == "farmland" or t.get("natural") == "farmland":
        return 4
    if t.get("natural") in ("sand", "beach"):
        return 5
    if t.get("surface") == "gravel" or t.get("landuse") == "quarry" or \
            t.get("natural") in ("scree", "shingle"):
        return 6
    if t.get("natural") in ("bare_rock", "rock"):
        return 8
    if t.get("leisure") == "garden":
        return 10
    if t.get("landuse") == "cemetery" or t.get("amenity") == "grave_yard":
        return 11
    if t.get("landuse") or t.get("leisure") or t.get("natural"):
        return CLASS_DEFAULT            # residential & friends -> soil
    return None


def _paint(polys: list[tuple[int, Polygon]], xs: np.ndarray, zs: np.ndarray
           ) -> np.ndarray:
    grid = np.full(len(xs), CLASS_DEFAULT, np.uint8)
    for class_id in PAINT_ORDER:
        for cid, poly in polys:
            if cid != class_id:
                continue
            hit = contains_xy(poly, xs, zs)
            grid[hit] = class_id
    return grid


def run_ground(city, area, work_dir: Path) -> dict:
    from ..frame import Frame
    from .inputs import load_layers

    frame = Frame(city["frame"])
    layers = load_layers(city, frame, clip=area.polygon)
    out_qa = work_dir / "ground"
    out_qa.mkdir(parents=True, exist_ok=True)
    chunk_root = work_dir.parent / "chunks"

    painted: list[tuple[int, Polygon]] = []
    for rec in layers.plazas:
        poly = Polygon(rec["points"]).buffer(0)
        if not poly.is_empty:
            painted.append((7, poly))
    bodies_path = work_dir / "water" / "bodies.json"
    if bodies_path.is_file():
        for body in json.loads(bodies_path.read_text()):
            poly = shp_wkt.loads(body["poly"])
            if not poly.is_empty:
                painted.append((9, poly))
    for rec in layers.landuse:
        cid = classify(rec["tags"])
        if cid is None:
            continue
        # real OSM has degenerate/malformed area ways (R-13: <3 points)
        if len(rec["points"]) < 3:
            continue
        try:
            poly = Polygon(rec["points"]).buffer(0)
        except (ValueError, IndexError):
            continue
        if not poly.is_empty:
            painted.append((cid, poly))
    painted.sort(key=lambda t: PAINT_ORDER.index(t[0]))

    hist: Counter = Counter()
    written = 0
    for chunk_dir in sorted(chunk_root.glob("c_*")):
        meta_p = chunk_dir / "meta.json"
        if not (meta_p.is_file() and (chunk_dir / "terrain.bin").is_file()):
            continue
        meta = json.loads(meta_p.read_text())
        tmeta = meta.get("terrain")
        if not tmeta:
            continue
        ix, iz = (int(v) for v in chunk_dir.name[2:].split("_"))
        step, n = tmeta["step"], tmeta["n"]
        x0, z0, _, _ = frame.chunk_bounds(ix, iz)
        xs = x0 + (np.arange(n) + 0.5) * step
        zs = z0 + (np.arange(n) + 0.5) * step
        gx, gz = np.meshgrid(xs, zs)
        grid = _paint(painted, gx.ravel(), gz.ravel()).reshape(n, n)
        Image.fromarray(grid, "L").save(chunk_dir / "ground.png")
        meta["ground"] = {"step": step, "n": n}
        meta_p.write_text(json.dumps(meta))
        hist.update(grid.ravel().tolist())
        written += 1
    qa = {"chunks": written, "polys": len(painted),
          "classes": {str(k): v for k, v in sorted(hist.items())}}
    (out_qa / "qa.json").write_text(json.dumps(qa, indent=1))
    return qa
