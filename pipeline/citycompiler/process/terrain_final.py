"""A1.6 terrain (final): carve water, apply flatten masks, write Uint16 bins.

Applies, in order: synthetic bathymetry under water bodies (level − depth),
road flatten specs (target = profile − 0.05 m, 2 m shoulder blend), and LoD2
ground caps (terrain = min(terrain, ground height)). Per chunk output:
build/chunks/c_<ix>_<iz>/terrain.bin (Uint16) + meta.json.terrain.
"""

from __future__ import annotations

import json
from pathlib import Path

import numpy as np
from shapely import wkt as shp_wkt
from shapely.geometry import Point, Polygon

from .water import depth_at


def _poly_distance(poly, pts: np.ndarray) -> np.ndarray:
    """0 inside the polygon, boundary distance otherwise (flatten weights)."""
    prepared = poly.buffer(0)
    return np.array([prepared.distance(Point(x, y)) for x, y in pts])


def _boundary_distance(poly, pts: np.ndarray) -> np.ndarray:
    """Distance to the polygon boundary (works inside and outside)."""
    ring = poly.exterior if len(poly.interiors) == 0 else poly.boundary
    return np.array([ring.distance(Point(x, y)) for x, y in pts])


def _covers_mask(poly, pts: np.ndarray) -> np.ndarray:
    return np.array([poly.covers(Point(x, y)) for x, y in pts])


def _apply_water(heights: np.ndarray, xs: np.ndarray, zs: np.ndarray,
                 bodies: list[dict]) -> np.ndarray:
    """Synthetic bathymetry: terrain = level − min(max_depth, slope·d_shore).

    Replaces the DEM heights inside water polygons (DEMs store flat water
    surfaces or, for rivers, a carved valley deeper than the game needs).
    """
    X, Z = np.meshgrid(xs, zs)
    flat_pts = np.column_stack([X.ravel(), Z.ravel()])
    for body in bodies:
        poly = shp_wkt.loads(body["poly"])
        minx, miny, maxx, maxy = poly.bounds
        region = (X >= minx) & (X <= maxx) & (Z >= miny) & (Z <= maxy)
        if not region.any():
            continue
        mask = region.ravel()
        pts = flat_pts[mask]
        inside = _covers_mask(poly, pts)
        if not inside.any():
            continue
        d = _boundary_distance(poly, pts)
        depth = np.array([depth_at(v, body["river"]) for v in d])
        carved = body["level"] - depth
        heights.ravel()[mask] = np.where(inside, carved, heights.ravel()[mask])
    return heights


def _apply_flatten(heights: np.ndarray, xs: np.ndarray, zs: np.ndarray,
                   specs: list[dict], arrays: dict) -> np.ndarray:
    """Blend flatten targets into the chunk heights (metres above h0).

    Inside a spec polygon the target is the way profile − offset; outside it
    blends back to the terrain over the shoulder width (2 m per card).
    """
    X, Z = np.meshgrid(xs, zs)
    flat_pts = np.column_stack([X.ravel(), Z.ravel()])
    flat = np.full(heights.size, np.nan)
    wgt = np.zeros(heights.size)   # blend weight of the winning spec
    for spec in specs:
        poly = shp_wkt.loads(spec["poly"])
        minx, miny, maxx, maxy = poly.bounds
        blend = spec["blend"]
        region = (X >= minx - blend) & (X <= maxx + blend) & \
                 (Z >= miny - blend) & (Z <= maxy + blend)
        if not region.any():
            continue
        mask = region.ravel()
        pts = flat_pts[mask]
        i0, n = spec["i0"], spec["n"]
        sx, sz = arrays["xs"][i0:i0 + n], arrays["zs"][i0:i0 + n]
        sy = arrays["ys"][i0:i0 + n]
        dist = np.hypot(pts[:, 0, None] - sx[None, :], pts[:, 1, None] - sz[None, :])
        prof = sy[dist.argmin(axis=1)] + spec["offset"]
        d_poly = _poly_distance(poly, pts)
        if (d_poly > blend).all():
            continue
        terrain = heights.ravel()[mask]
        weight = np.clip(1.0 - d_poly / blend, 0.0, 1.0)
        mixed = terrain + (prof - terrain) * weight
        cur = flat[mask]
        # strongest flatten wins: a spec with higher blend weight replaces
        # one that only weakly blends (its target is closer to raw terrain)
        take = np.isnan(cur) | (weight > wgt[mask])
        flat[mask] = np.where(take, mixed, cur)
        wgt[mask] = np.where(take, weight, wgt[mask])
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
                inside = _poly_distance(poly, pts) == 0.0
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
    for (ix, iz), raw in sampler.chunks.items():
        step = sampler.steps.get((ix, iz), frame.chunk_size)
        n = raw.shape[0] - 1
        x0, z0, x1, z1 = frame.chunk_bounds(ix, iz)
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
        written += 1
    qa = {"chunks": written, "water_bodies": len(bodies), "flatten_specs": len(specs)}
    qa_dir = work_dir / "terrain_final"
    qa_dir.mkdir(parents=True, exist_ok=True)
    (qa_dir / "qa.json").write_text(json.dumps(qa, indent=1))
    return qa
