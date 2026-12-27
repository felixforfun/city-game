"""A1.6 terrain (final): carve water, apply flatten masks, write Uint16 bins.

Applies, in order: synthetic bathymetry under water bodies (level − depth),
slope-limited shore banks, road flatten specs (target = profile − 0.05 m,
2 m shoulder blend), and LoD2 ground caps (terrain = min(terrain, ground
height)). Per chunk output: build/chunks/c_<ix>_<iz>/terrain.bin (Uint16) +
meta.json.terrain.
"""

from __future__ import annotations

import json
from pathlib import Path

import numpy as np
from shapely import contains_xy, distance as shp_distance, points as shp_points
from shapely import prepare
from shapely import wkt as shp_wkt
from shapely.geometry import Polygon

from .water import LAKE_MAX_DEPTH, LAKE_SLOPE, RIVER_MAX_DEPTH, RIVER_SLOPE

# Largest vertical change per horizontal metre in the bank around water.
# The DEM shoreline cliff (land beside a carved bed) was 5–20 m in one cell;
# a 0.65 m/m slope stays below the 2 m QA spike threshold and reads as a
# natural bank while letting roads flatten on top afterwards.
SHORE_BANK_SLOPE = 0.65


def _prepared(poly):
    poly = poly.buffer(0)
    prepare(poly)
    return poly


def _poly_distance(poly, pts: np.ndarray) -> np.ndarray:
    """0 inside the polygon, boundary distance otherwise."""
    return shp_distance(poly, shp_points(pts))


def _covers_mask(poly, pts: np.ndarray) -> np.ndarray:
    return contains_xy(poly, pts[:, 0], pts[:, 1])


def _apply_water(heights: np.ndarray, xs: np.ndarray, zs: np.ndarray,
                 bodies: list[dict]) -> np.ndarray:
    """Synthetic bathymetry + slope-limited banks.

    Inside a water polygon terrain becomes level − depth(d_shore). Outside,
    heights ease toward the water level over a bank capped at SHORE_BANK_SLOPE
    so the carve connects to the surrounding DEM without a cliff (and low
    shoreline cells rise smoothly to the water level instead of leaving a
    hidden trough). Both sides are vectorised via shapely 2.
    """
    X, Z = np.meshgrid(xs, zs)
    flat = heights.ravel()
    for body in bodies:
        poly = _prepared(shp_wkt.loads(body["poly"]))
        if poly.is_empty:
            continue
        minx, miny, maxx, maxy = poly.bounds
        if (maxx < xs[0] - 160 or minx > xs[-1] + 160 or
                maxy < zs[0] - 160 or miny > zs[-1] + 160):
            continue
        d = shp_distance(poly.boundary, shp_points(
            np.column_stack([X.ravel(), Z.ravel()]))).reshape(X.shape)
        inside = contains_xy(poly, X, Z)
        if inside.any():
            slope, max_depth = ((RIVER_SLOPE, RIVER_MAX_DEPTH) if body["river"]
                                else (LAKE_SLOPE, LAKE_MAX_DEPTH))
            di = d[inside]
            depth = np.minimum(max_depth, slope * di)
            flat[inside.ravel()] = body["level"] - depth
        outside = ~inside
        if outside.any():
            # Continuous at the boundary (d = 0 -> level) and reaches the
            # DEM exactly once the slope budget covers the height delta.
            delta = flat[outside.ravel()] - body["level"]
            limit = SHORE_BANK_SLOPE * d[outside]
            flat[outside.ravel()] = body["level"] + np.clip(delta, -limit, limit)
    return heights


def _profile_sample(pts: np.ndarray, sx: np.ndarray, sz: np.ndarray,
                    sy: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """Interpolated profile height and distance to the centreline polyline.

    Each point projects onto the nearest profile segment and the two sample
    heights are interpolated by the segment parameter. Snapping to the
    nearest sample instead turned short ways with few samples (OSM steps,
    2 m spacing) into piecewise-constant heights — a 0.75 m vertical step
    across the Voronoi boundary that the player controller cannot climb.
    """
    if len(sx) == 1:
        height = np.full(len(pts), float(sy[0]))
        dist = np.hypot(pts[:, 0] - sx[0], pts[:, 1] - sz[0])
        return height, dist
    ax, az = sx[:-1], sz[:-1]
    dx, dz = sx[1:] - ax, sz[1:] - az
    len2 = dx * dx + dz * dz
    safe = np.where(len2 > 1e-12, len2, 1.0)
    px = pts[:, 0, None] - ax[None, :]
    pz = pts[:, 1, None] - az[None, :]
    t = np.clip((px * dx[None, :] + pz * dz[None, :]) / safe[None, :],
                0.0, 1.0)
    d2 = (px - t * dx[None, :]) ** 2 + (pz - t * dz[None, :]) ** 2
    d2[:, len2 <= 1e-12] = np.inf
    seg = d2.argmin(axis=1)
    rows = np.arange(len(pts))
    tt = t[rows, seg]
    y0 = sy[seg]
    height = y0 + (sy[seg + 1] - y0) * tt
    dist = np.sqrt(np.maximum(d2[rows, seg], 0.0))
    return height, dist


def _profile_at(pts: np.ndarray, sx: np.ndarray, sz: np.ndarray,
                sy: np.ndarray) -> np.ndarray:
    """Linearly interpolated profile height for points beside a polyline."""
    return _profile_sample(pts, sx, sz, sy)[0]


def _apply_flatten(heights: np.ndarray, xs: np.ndarray, zs: np.ndarray,
                   specs: list[dict], arrays: dict) -> np.ndarray:
    """Blend flatten targets into the chunk heights (metres above h0).

    Inside a spec polygon the target is the way profile − offset; outside it
    blends back to the terrain over the shoulder width (2 m per card).

    Overlapping specs are resolved with the same ownership rule as
    ``roads_mesh._group_drape``: a carriageway polygon beats a sidewalk
    polygon, then the way whose centreline is nearest wins (ties keep the
    earlier spec). Without this the first overlap spec won the terrain while
    the road ribbon followed the nearest way, leaving the terrain 0.1–0.8 m
    above the carriageway at junctions and side-by-side paths (bumpy
    driving). Shoulders still defer to any full-strength spec and compare by
    blend weight before centreline distance.
    """
    X, Z = np.meshgrid(xs, zs)
    flat_pts = np.column_stack([X.ravel(), Z.ravel()])
    flat = np.full(heights.size, np.nan)
    cover = np.zeros(heights.size, dtype=np.int8)  # 2 inside, 1 shoulder
    prio = np.zeros(heights.size)                  # road flag or blend weight
    near = np.full(heights.size, -np.inf)           # -distance to centreline
    for spec in specs:
        poly = shp_wkt.loads(spec["poly"])
        minx, miny, maxx, maxy = poly.bounds
        blend = spec["blend"]
        region = (X >= minx - blend) & (X <= maxx + blend) & \
                 (Z >= miny - blend) & (Z <= maxy + blend)
        if not region.any():
            continue
        idx = np.flatnonzero(region.ravel())
        pts = flat_pts[idx]
        d_poly = shp_distance(_prepared(poly), shp_points(pts))
        keep = d_poly <= blend
        if not keep.any():
            continue
        idx = idx[keep]
        terrain = heights.ravel()[idx]
        i0, n = spec["i0"], spec["n"]
        sx, sz = arrays["xs"][i0:i0 + n], arrays["zs"][i0:i0 + n]
        sy = arrays["ys"][i0:i0 + n]
        prof_at, line_d = _profile_sample(pts[keep], sx, sz, sy)
        prof = prof_at + spec["offset"]
        weight = np.clip(1.0 - d_poly[keep] / blend, 0.0, 1.0)
        mixed = terrain + (prof - terrain) * weight

        cand_cover = np.where(weight >= 1.0 - 1e-9, 2, 1).astype(np.int8)
        is_road = spec.get("part", "carriageway") == "carriageway"
        cand_prio = np.where(cand_cover == 2, 1.0 if is_road else 0.0, weight)
        cand_near = -line_d
        cur_cover, cur_prio, cur_near = cover[idx], prio[idx], near[idx]
        take = (cand_cover > cur_cover) | (
            (cand_cover == cur_cover) & (
                (cand_prio > cur_prio + 1e-9) |
                ((np.abs(cand_prio - cur_prio) <= 1e-9) &
                 (cand_near > cur_near + 1e-9))
            )
        )
        flat[idx] = np.where(take, mixed, flat[idx])
        cover[idx] = np.where(take, cand_cover, cur_cover)
        prio[idx] = np.where(take, cand_prio, cur_prio)
        near[idx] = np.where(take, cand_near, cur_near)
    todo = np.isfinite(flat)
    heights.ravel()[todo] = flat[todo]
    return heights


def _lod2_ground_caps(heights: np.ndarray, xs: np.ndarray, zs: np.ndarray,
                      city) -> np.ndarray:
    """Under LoD2 ground surfaces: terrain = min(terrain, ground height)."""
    cfg = city["sources"].get("buildings", {})
    folder = (cfg.get("params") or {}).get("folder")
    if not folder or cfg.get("adapter") != "lod2_manual":
        return heights
    from ..sources.lod2_citygml import read_lod2

    X, Z = np.meshgrid(xs, zs)
    pts = np.column_stack([X.ravel(), Z.ravel()])
    h0 = float(city["frame"]["h0"])
    ground = np.full(len(pts), np.inf)
    for gml in sorted((city.dir / folder).glob("*.gml")):
        for b in read_lod2(gml):
            for p in b.polygons:
                if p.kind != "GroundSurface" or len(p.outer) < 3:
                    continue
                coords = np.asarray(p.outer, dtype=float)
                poly = Polygon(coords[:, :2]).buffer(0)
                if poly.is_empty:
                    continue
                height = float(np.mean(coords[:, 2])) - h0
                inside = shp_distance(_prepared(poly), shp_points(pts)) == 0.0
                ground = np.where(inside, np.minimum(ground, height), ground)
    cap = ground.reshape(heights.shape)
    finite = np.isfinite(cap)
    heights[finite] = np.minimum(heights[finite], cap[finite])
    return heights


def encode_uint16(heights: np.ndarray, step: float) -> tuple[bytes, dict]:
    """Uint16 terrain.bin + meta (y = min + value·scale)."""
    finite = heights[np.isfinite(heights)]
    if not len(finite):
        raise ValueError("terrain chunk has no finite heights")
    vmin = float(finite.min())
    scale = 0.01
    filled = np.where(np.isfinite(heights), heights, vmin)
    values = np.round((filled - vmin) / scale).astype(np.uint16)
    meta = {"step": step, "n": int(heights.shape[0] - 1),
            "min": round(vmin, 2), "scale": scale}
    return values.astype("<u2").tobytes(), meta


def run_terrain_final(city, area, work_dir: Path) -> dict:
    from .roads import city_frame
    from .terrain import TerrainSampler

    frame = city_frame(city)
    out_root = city.build_dir / "chunks"
    bodies_path = work_dir / "water" / "bodies.json"
    bodies = json.loads(bodies_path.read_text()) if bodies_path.is_file() else []
    sampler = TerrainSampler(frame, work_dir)
    if not sampler:
        raise RuntimeError("terrain_final: terrain_raw has no chunks")

    specs, arrays = [], None
    flatten_json = work_dir / "roads" / "flatten.json"
    if flatten_json.is_file():
        specs = json.loads(flatten_json.read_text())
        npz = np.load(work_dir / "roads" / "flatten.npz")
        arrays = {k: npz[k] for k in ("xs", "zs", "ys")}

    written = 0
    keep: set[str] = set()
    for (ix, iz), raw in sampler.chunks.items():
        x0, z0, x1, z1 = frame.chunk_bounds(ix, iz)
        # A slice build only ships chunks in the hero area; skip stale raw
        # chunks from earlier larger builds instead of rewriting them. The
        # tiny buffer includes chunks touching the hero edge (fixture Voronoi
        # district edges carry millimetre noise below z=0).
        if not area.hero.buffer(0.01).intersects(
                Polygon([(x0, z0), (x1, z0), (x1, z1), (x0, z1)])):
            continue
        step = sampler.steps.get((ix, iz), frame.chunk_size)
        n = raw.shape[0] - 1
        xs = np.linspace(x0, x1, n + 1)
        zs = np.linspace(z0, z1, n + 1)
        heights = np.array(raw, dtype=float)
        heights = _apply_water(heights, xs, zs, bodies)
        if specs and arrays is not None:
            heights = _apply_flatten(heights, xs, zs, specs, arrays)
        heights = _lod2_ground_caps(heights, xs, zs, city)
        blob, meta = encode_uint16(heights, step)
        out_dir = out_root / f"c_{ix}_{iz}"
        out_dir.mkdir(parents=True, exist_ok=True)
        (out_dir / "terrain.bin").write_bytes(blob)
        meta_p = out_dir / "meta.json"
        merged = json.loads(meta_p.read_text()) if meta_p.is_file() else {}
        merged["terrain"] = meta            # stages own their key, merge the rest
        meta_p.write_text(json.dumps(merged))
        keep.add(out_dir.name)
        written += 1
    from .chunks import _prune_stale_chunks
    _prune_stale_chunks(out_root, keep)
    qa = {"chunks": written, "water_bodies": len(bodies), "flatten_specs": len(specs)}
    qa_dir = work_dir / "terrain_final"
    qa_dir.mkdir(parents=True, exist_ok=True)
    (qa_dir / "qa.json").write_text(json.dumps(qa, indent=1))
    return qa
