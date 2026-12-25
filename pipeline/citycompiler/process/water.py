"""A1.6 water stage: levels, synthetic bathymetry, one water mesh per body.

Outputs (under build/):
  water/<id>.glb           water surface mesh per body
  work/water/bodies.json   body metadata: polygon, level type, per-segment levels
  work/water/meta.json     QA counters
"""

from __future__ import annotations

import json
import math
from pathlib import Path

import numpy as np
from shapely.geometry import LineString, MultiLineString, MultiPolygon, Polygon
from shapely.ops import unary_union

from .inputs import load_layers
from .terrain import TerrainSampler

LAKE_SLOPE, LAKE_MAX_DEPTH = 0.12, 12.0
RIVER_SLOPE, RIVER_MAX_DEPTH = 0.2, 3.0
SEGMENT_M = 10.0          # river level segments
RIVER_SAMPLE_OFFSET = 1.0  # bank minima sampled this far outside the polygon


def _poly(rec) -> Polygon | None:
    if rec.get("area"):
        if len(rec["points"]) < 3:
            return None
        poly = Polygon(rec["points"])
        return None if poly.is_empty else poly
    # relation recs (clipped multipolygon/boundary) carry rings, not points;
    # use the largest outer ring — real example: Lake Constance (R-13)
    rings = (rec.get("rings") or {}).get("outer") or []
    best = None
    for ring in rings:
        if len(ring) < 3:
            continue
        poly = Polygon(ring)
        if poly.is_empty or not poly.is_valid:
            poly = poly.buffer(0)
        if poly.is_empty:
            continue
        if best is None or poly.area > best.area:
            best = poly
    return best


def _configured_level(city, rec, frame) -> tuple[float, str] | None:
    """Lake level from city.yaml water_bodies, matched by the schema's
    `match` tags (e.g. {natural: water, name: Bodensee}).

    Schema key is `level_m` = absolute metres in the frame vertical datum
    (e.g. metres above NHN); stages work in frame y, so h0 comes off here.
    `level_source: gauge:<fact_id>` points at the sourced fact; the value
    itself stays hand-copied from content/facts.json (single source of truth
    is the fact, the yaml records where it came from).
    """
    for body in city.data.get("water_bodies", []) or []:
        match = body.get("match") or {}
        if not match or not all(rec["tags"].get(k) == v
                                for k, v in match.items()):
            continue
        raw = body.get("level_m", body.get("level"))
        if raw is None:
            return None
        return float(raw) - frame.h0, "configured:" + body.get(
            "level_source", "manual")
    return None


def _dem_median(poly: Polygon, sampler: TerrainSampler) -> float:
    samples = [sampler.sample(*poly.centroid.coords[0])]
    ring = list(poly.exterior.coords)
    for i in (len(ring) // 4, len(ring) // 2, 3 * len(ring) // 4):
        samples.append(sampler.sample(*ring[i][:2]))
    good = [s for s in samples if math.isfinite(s)]
    return float(np.median(good)) if good else float("nan")


def _is_river(rec) -> bool:
    tags = rec["tags"]
    return tags.get("waterway") in ("river", "riverbank", "stream", "canal")


def river_levels(poly: Polygon, sampler: TerrainSampler) -> list[dict]:
    """Per-segment level from smoothed bank minima, monotonic downstream."""
    segments: list[dict] = []
    line = _long_axis(poly)
    n = max(2, int(math.ceil(line.length / SEGMENT_M)))
    half_w = max(1.0, _mean_half_width(poly))
    raw: list[float] = []
    for i in range(n + 1):
        p = line.interpolate(i / n, normalized=True)
        normal = _normal(line, i / n)
        left = _offset_point(p, normal, half_w + RIVER_SAMPLE_OFFSET)
        right = _offset_point(p, normal, -(half_w + RIVER_SAMPLE_OFFSET))
        banks = [sampler.sample(*pt) for pt in (left, right)]
        banks = [b for b in banks if math.isfinite(b)]
        raw.append(min(banks) if banks else float("nan"))
    good = [v for v in raw if math.isfinite(v)]
    if not good:
        return []
    base = float(np.median(good))
    levels = np.array([v if math.isfinite(v) else base for v in raw])
    levels = sampler.moving_average(levels, line.length / n, 20.0)
    if levels[0] < levels[-1]:      # orient so levels decrease downstream
        levels = levels[::-1]
        segments_reversed = True
    else:
        segments_reversed = False
    levels = np.minimum.accumulate(levels)   # monotonic downstream
    for i in range(n + 1):
        j = n - i if segments_reversed else i
        p = line.interpolate(j / n, normalized=True)
        segments.append({"x": p.x, "z": p.y, "level": float(levels[i]),
                         "t": j / n})
    return segments


def _long_axis(poly: Polygon) -> LineString:
    """Longer centre line of the polygon's bounding box, clipped to the poly."""
    minx, miny, maxx, maxy = poly.bounds
    if (maxx - minx) >= (maxy - miny):
        line = LineString([(minx, (miny + maxy) / 2), (maxx, (miny + maxy) / 2)])
    else:
        line = LineString([((minx + maxx) / 2, miny), ((minx + maxx) / 2, maxy)])
    inter = line.intersection(poly)
    if inter.is_empty or inter.length < 1.0:
        return line
    parts = inter.geoms if isinstance(inter, MultiLineString) else [inter]
    return max(parts, key=lambda g: g.length)


def _mean_half_width(poly: Polygon) -> float:
    return poly.length / 4.0 if poly.area == 0 else max(poly.area / poly.length * 2, 1.0)


def _normal(line: LineString, t: float) -> tuple[float, float]:
    d = 1e-6
    p0 = line.interpolate(max(0.0, t - d), normalized=True)
    p1 = line.interpolate(min(1.0, t + d), normalized=True)
    dx, dy = p1.x - p0.x, p1.y - p0.y
    norm = math.hypot(dx, dy) or 1.0
    return (-dy / norm, dx / norm)


def _offset_point(p, normal: tuple[float, float], dist: float) -> tuple[float, float]:
    return (p.x + normal[0] * dist, p.y + normal[1] * dist)


def depth_at(dist_to_shore: float, river: bool) -> float:
    slope, max_depth = (RIVER_SLOPE, RIVER_MAX_DEPTH) if river else (LAKE_SLOPE, LAKE_MAX_DEPTH)
    return min(max_depth, slope * max(0.0, dist_to_shore))


def _water_surface_mesh(poly: Polygon, level_at) -> tuple[np.ndarray, np.ndarray]:
    from .roads_mesh import _triangulate

    verts2, tris = _triangulate([poly])
    if not len(verts2):
        return np.zeros((0, 3), np.float32), tris
    ys = np.array([level_at(x, z) for x, z in verts2], dtype=float)
    # game axes (02-conventions): (x = east, y = height, z = south)
    verts = np.column_stack([verts2[:, :1], ys, verts2[:, 1:2]]) \
        .astype(np.float32)
    return verts, tris


def run_water(city, area, work_dir: Path) -> dict:
    import trimesh

    from .roads import city_frame

    frame = city_frame(city)
    out_dir = work_dir / "water"
    out_dir.mkdir(parents=True, exist_ok=True)
    glb_dir = city.build_dir / "water"
    glb_dir.mkdir(parents=True, exist_ok=True)
    layers = load_layers(city, frame, clip=area.polygon)
    sampler = TerrainSampler(frame, work_dir)
    if not sampler:
        raise RuntimeError("water: terrain_raw has no chunks; run that stage first")

    bodies: list[dict] = []
    warnings: list[str] = []
    for rec in layers.water:
        poly = _poly(rec)
        if poly is None:
            continue
        river = _is_river(rec)
        body = {"id": rec["id"], "river": river, "tags": rec["tags"],
                "poly": poly.wkt, "area_m2": round(poly.area, 1)}
        configured = _configured_level(city, rec, frame)
        if configured and not river:
            body["level"], body["level_src"] = configured
        elif river:
            segs = river_levels(poly, sampler)
            if not segs:
                continue
            body["segments"] = segs
            body["level"] = float(np.mean([s["level"] for s in segs]))
            body["level_src"] = "bank_minima"
        else:
            level = _dem_median(poly, sampler)
            if not math.isfinite(level):
                continue
            body["level"], body["level_src"] = level, "dem_median"
            warnings.append(f"{rec['id']}: lake level from DEM median "
                            f"{level:.2f} m (QA warning per card)")
        if river:
            segs = body["segments"]

            def level_at(x, z, segs=segs):
                line = _long_axis(poly)
                t = line.project(_pt(x, z)) / max(line.length, 1e-6)
                best = min(segs, key=lambda s: abs(s["t"] - t))
                return best["level"]
        else:
            lvl = body["level"]

            def level_at(x, z, lvl=lvl):
                return lvl
        verts, tris = _water_surface_mesh(poly, level_at)
        if len(verts):
            mesh = trimesh.Trimesh(vertices=verts, faces=tris, process=False)
            (glb_dir / f"{rec['id'].replace('/', '_')}.glb").write_bytes(
                trimesh.exchange.gltf.export_glb(mesh))
        body["level"] = round(body["level"], 3)
        bodies.append(body)
    (out_dir / "bodies.json").write_text(json.dumps(bodies, indent=1))
    meta = {"bodies": len(bodies), "warnings": warnings,
            "depth": {"lake": [LAKE_SLOPE, LAKE_MAX_DEPTH],
                      "river": [RIVER_SLOPE, RIVER_MAX_DEPTH]}}
    (out_dir / "qa.json").write_text(json.dumps(meta, indent=1))
    return meta


def _pt(x, z):
    from shapely.geometry import Point

    return Point(x, z)
