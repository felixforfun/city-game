"""A1.4 terrain (raw): mosaic DEM tiles, reproject, sample chunks at tier steps.

rasterio is not installable on this platform (musl); mosaicking, reprojection
and sampling are implemented with numpy + pyproj (PLAYBOOK_FEEDBACK.md).
"""

from __future__ import annotations

import hashlib
import json
import math
from pathlib import Path

import numpy as np

from ..config import Area, City, resolve_area
from ..frame import Frame
from ..util import geotiff

NODATA = float("nan")
STAGE_VERSION = "a1.4-8"  # bump to invalidate work/terrain_raw/.done on code changes
                          # a1.4-8: fix inverted grow_w (grid now covers the
                          # full area; no per-chunk NaN fill at borders)


def mosaic(paths: list[Path]):
    """Merge DEM tiles (same CRS) into one grid: first tile wins inside overlap."""
    from ..util import geotiff as gt

    grids = [gt.read(p) for p in paths]
    if len(grids) == 1:
        return grids[0]
    step = min(g.step for g in grids)
    min_e = min(g.easting(0) for g in grids)
    max_e = max(g.easting(g.cols - 1) for g in grids)
    max_n = max(g.northing(0) for g in grids)
    min_n = min(g.northing(g.rows - 1) for g in grids)
    cols = int(round((max_e - min_e) / step)) + 1
    rows = int(round((max_n - min_n) / step)) + 1
    out = np.full((rows, cols), NODATA)
    epsg = grids[0].epsg
    for g in grids:
        assert g.epsg == epsg, f"mixed CRS in DEM tiles: {epsg} vs {g.epsg}"
        c0 = int(round((g.easting(0) - min_e) / step))
        r0 = int(round((max_n - g.northing(0)) / step))
        vals = np.asarray(g.values, dtype=float).reshape(g.rows, g.cols)
        block = out[r0:r0 + g.rows, c0:c0 + g.cols]
        take = np.isnan(block) & np.isfinite(vals)  # first tile wins in overlap
        block[take] = vals[take]
    return type(grids[0])(epsg, min_e, max_n, step, rows, cols, out.ravel().tolist())


def _bilinear_at(grid, e: float, n: float) -> float:
    """Scalar bilinear sample; NaN outside."""
    fc = (e - grid.west) / grid.step
    fr = (grid.north - n) / grid.step
    c0, r0 = int(math.floor(fc)), int(math.floor(fr))
    if c0 < 0 or r0 < 0 or c0 + 1 >= grid.cols or r0 + 1 >= grid.rows:
        return NODATA
    vals = np.asarray(grid.values, dtype=float).reshape(grid.rows, grid.cols)
    tc, tr = fc - c0, fr - r0
    top = vals[r0, c0] * (1 - tc) + vals[r0, c0 + 1] * tc
    bottom = vals[r0 + 1, c0] * (1 - tc) + vals[r0 + 1, c0 + 1] * tc
    return float(top * (1 - tr) + bottom * tr)


def fill_nodata(a: np.ndarray, nodata: float = NODATA) -> np.ndarray:
    """Fill nodata from the nearest valid sample (iterative neighbour dilation)."""
    a = a.copy()
    valid = np.isfinite(a) & (a != nodata)
    while not valid.all():
        todo = ~valid
        got = np.zeros_like(valid)
        vals = np.zeros_like(a)
        for dr in (-1, 0, 1):
            for dc in (-1, 0, 1):
                if (dr, dc) == (0, 0):
                    continue
                src = np.roll(valid, (dr, dc), (0, 1))
                take = todo & src & ~got
                vals[take] = np.roll(a, (dr, dc), (0, 1))[take]
                got |= take
        if not got.any():
            break  # unreachable cells stay nodata
        a[got] = vals[got]
        valid = np.isfinite(a) & (a != nodata)
    return a


def gaussian_smooth(a: np.ndarray, sigma: float) -> np.ndarray:
    """Separable Gaussian smooth (edge-replicate), no scipy needed."""
    radius = max(1, int(math.ceil(3 * sigma)))
    xs = np.arange(-radius, radius + 1, dtype=float)
    kernel = np.exp(-(xs ** 2) / (2 * sigma ** 2))
    kernel /= kernel.sum()
    out = np.apply_along_axis(
        lambda col: np.convolve(np.pad(col, radius, mode="edge"), kernel, "valid"), 0, a)
    return np.apply_along_axis(
        lambda row: np.convolve(np.pad(row, radius, mode="edge"), kernel, "valid"), 1, out)


def mask_buildings(heights: np.ndarray, min_e: float, min_n: float, step: float,
                   footprints: list, buffer_m: float = 2.0) -> np.ndarray:
    """True where a (buffered) building footprint covers the sample."""
    from shapely.ops import unary_union

    rows, cols = heights.shape
    xs = min_e + np.arange(cols) * step
    ys = min_n + (rows - 1 - np.arange(rows)) * step
    X, Y = np.meshgrid(xs, ys)
    mask = np.zeros((rows, cols), dtype=bool)
    if not footprints:
        return mask
    union = unary_union([fp.buffer(buffer_m) for fp in footprints])
    from shapely.vectorized import contains  # shapely 2: shapely.contains_xy
    try:
        from shapely import contains_xy

        mask = contains_xy(union, X, Y)
    except ImportError:
        from shapely.geometry import Point

        for r in range(rows):
            for c in range(cols):
                mask[r, c] = union.covers(Point(X[r, c], Y[r, c]))
    return mask


TIER_STEP = {"hero": 1.0, "surrounding": 2.0, "background": 10.0}


def chunk_tier(area: Area, cell) -> str:
    from shapely.geometry import box

    hero = area.hero
    if hero.intersects(cell):
        return "hero"
    if area.surrounding.intersects(cell):
        return "surrounding"
    return "background"


def sample_chunk(frame: Frame, grid, ix: int, iz: int, step: float,
                 transform_needed: bool, target_epsg: str,
                 building_union=None) -> np.ndarray:
    """(n+1)² terrain heights (y above h0) for one chunk, shared borders included.

    Samples a 1-cell apron around the chunk and fills nodata on the padded
    array before cropping, so neighbouring chunks fill a shared border cell
    from the same true samples and stay bit-identical.
    """
    n = int(round(frame.chunk_size / step))
    x0, z0, x1, z1 = frame.chunk_bounds(ix, iz)
    xs = np.linspace(x0, x1, n + 1)
    zs = np.linspace(z0, z1, n + 1)
    sx = (xs[1] - xs[0]) if n else step
    sz = (zs[1] - zs[0]) if n else step
    xs = np.concatenate(([xs[0] - sx], xs, [xs[-1] + sx]))
    zs = np.concatenate(([zs[0] - sz], zs, [zs[-1] + sz]))
    X, Z = np.meshgrid(xs, zs)  # rows along +z, columns along +x
    east = frame.origin_e + X
    north = frame.origin_n - Z
    if transform_needed:
        from pyproj import Transformer

        es, ns = Transformer.from_crs(target_epsg, f"EPSG:{grid.epsg}",
                                      always_xy=True).transform(east, north)
    else:
        es, ns = east, north
    heights = _bilinear(grid, es, ns)
    if building_union is not None:
        try:
            from shapely import contains_xy

            mask = contains_xy(building_union, es, ns)
            heights = np.where(mask, NODATA, heights)
        except ImportError:
            pass
    if np.isfinite(heights).any():
        heights = fill_nodata(heights)   # only the copernicus building holes
    return (heights[1:-1, 1:-1] - frame.h0)


def _bilinear(grid, es: np.ndarray, ns: np.ndarray) -> np.ndarray:
    """Vectorised bilinear sample; NaN outside the grid."""
    vals = np.asarray(grid.values, dtype=float).reshape(grid.rows, grid.cols)
    cc = (es - grid.west) / grid.step
    rr = (grid.north - ns) / grid.step
    out = np.full(cc.shape, NODATA)
    inside = (cc >= 0) & (cc <= grid.cols - 1) & (rr >= 0) & (rr <= grid.rows - 1)
    if not inside.any():
        return out
    c0 = np.floor(np.clip(cc[inside], 0, grid.cols - 1.000001)).astype(int)
    r0 = np.floor(np.clip(rr[inside], 0, grid.rows - 1.000001)).astype(int)
    tc = cc[inside] - c0
    tr = rr[inside] - r0
    top = vals[r0, c0] * (1 - tc) + vals[r0, c0 + 1] * tc
    bottom = vals[r0 + 1, c0] * (1 - tc) + vals[r0 + 1, c0 + 1] * tc
    out[inside] = top * (1 - tr) + bottom * tr
    return out


def inputs_hash(paths: list[Path], area_kind: str, params: dict) -> str:
    h = hashlib.sha256()
    h.update(area_kind.encode())
    h.update(json.dumps(params, sort_keys=True).encode())
    for p in sorted(paths):
        h.update(p.name.encode())
        h.update(hashlib.sha256(p.read_bytes()).digest())
    return h.hexdigest()[:16]


def run_terrain_raw(city: City, area: Area, work_dir: Path,
                    skip_done: bool = True) -> list[Path]:
    """Stage runner: writes work/terrain_raw/<chunk>.npy + .done."""
    out_dir = work_dir / "terrain_raw"
    out_dir.mkdir(parents=True, exist_ok=True)
    terrain_cfg = city["sources"].get("terrain", {})
    folder = (terrain_cfg.get("params") or {}).get("folder")
    dem_paths = sorted((city.dir / folder).glob("*.tif")) if folder else []
    if not dem_paths:
        raise RuntimeError("terrain_raw: no DEM tiles found")
    params = {"adapter": terrain_cfg.get("adapter"), "ring_l1": city["pilot"]["ring_l1_m"],
              "ring_l2": city["pilot"]["ring_l2_m"], "version": STAGE_VERSION}
    done_hash = inputs_hash(dem_paths, area.kind, params)
    done_file = out_dir / ".done"
    if skip_done and done_file.is_file() and done_file.read_text().strip() == done_hash:
        return sorted(out_dir.glob("c_*.npy"))

    frame = Frame(city["frame"])
    grid = mosaic(dem_paths)
    # Fill DEM nodata ONCE on a globally padded grid: per-chunk filling
    # diverges at shared borders (each chunk's apron sees a different
    # neighbourhood), so neighbouring chunks would not agree at their seam
    # (A1.14 seam check). The pad covers every chunk of the area plus an
    # apron, so no sample ever falls outside the filled grid.
    # Real DEM sentinels: Bavarian DGM1 stores nodata as -9999, not NaN —
    # left as-is it becomes "terrain" at -10 km and poisons water levels,
    # seams and the water carve (R-13, first real slice build). Anything
    # below -1000 m cannot be land elevation here.
    pad = int(frame.chunk_size / grid.step) + 2
    vals = np.asarray(grid.values, dtype=float).reshape(grid.rows, grid.cols)
    vals[vals < -1000.0] = NODATA
    padded = np.pad(vals, pad, "constant", constant_values=NODATA)
    filled = fill_nodata(padded)
    west = grid.west - pad * grid.step
    north = grid.north + pad * grid.step
    # extend by edge replication until the area polygon (+ 1 chunk apron)
    # is fully inside the grid; keeps out-of-DEM terrain deterministic
    # NOTE: array row 0 = geo-north = MINIMUM frame z (z = origin_n − north)
    minx, minz, maxx, maxz = area.polygon.bounds
    x_first = west - frame.origin_e              # frame x of column 0 (min x)
    x_last = x_first + (filled.shape[1] - 1) * grid.step
    z_top = frame.origin_n - north               # min frame z (row 0)
    z_bottom = z_top + (filled.shape[0] - 1) * grid.step
    # deficit = cells missing between the grid edge and the area bounds
    # (+ 1 chunk apron); edge-replicate the filled grid to cover the rest.
    # grow_w deficit is x_first − (minx − chunk): positive when the grid's
    # west edge is not far enough west (sign was inverted once — R-13).
    grow_w = max(0, math.ceil((x_first - (minx - frame.chunk_size)) / grid.step))
    grow_e = max(0, math.ceil(((maxx + frame.chunk_size) - x_last) / grid.step))
    grow_top = max(0, math.ceil((z_top - (minz - frame.chunk_size)) / grid.step))
    grow_bottom = max(0, math.ceil(((maxz + frame.chunk_size) - z_bottom) / grid.step))
    if max(grow_w, grow_e, grow_top, grow_bottom):
        filled = np.pad(filled, ((grow_top, grow_bottom), (grow_w, grow_e)), "edge")
        west -= grow_w * grid.step
        north += grow_top * grid.step
    grid = type(grid)(grid.epsg, west, north, grid.step,
                      filled.shape[0], filled.shape[1],
                      filled.ravel().tolist())
    target_epsg = frame.crs.replace("EPSG:", "")
    transform_needed = grid.epsg != int(target_epsg)
    dem_poly = _dem_extent_poly(grid, frame, transform_needed, target_epsg)
    copernicus = terrain_cfg.get("adapter") == "copernicus_glo30"
    building_union = None
    if copernicus:
        from ..sources import osm_parse
        from shapely.geometry import Polygon
        from shapely.ops import unary_union

        osm_folder = city.dir / "cache" / "osm_overpass"
        polys = []
        for osm_path in sorted(osm_folder.glob("*.osm")):
            layers = osm_parse.to_layers(osm_parse.parse_osm(osm_path), frame)
            for b in layers.buildings:
                polys.append(Polygon(b["points"]))
        building_union = unary_union(polys) if polys else None

    from shapely.geometry import box as shp_box

    written: list[Path] = []
    meta: dict[str, float] = {}
    skipped = 0
    for chunk_id in frame.chunks_for(area.polygon):
        _c, ix, iz = chunk_id.split("_")
        ix, iz = int(ix), int(iz)
        cell = shp_box(*frame.chunk_bounds(ix, iz))
        if not cell.intersects(dem_poly):
            skipped += 1  # outside DEM coverage (background chunks come from
            continue      # copernicus_glo30 or terrain_background in later phases)
        step = TIER_STEP[chunk_tier(area, cell)]
        heights = sample_chunk(frame, grid, ix, iz, step, transform_needed,
                               target_epsg, building_union)
        if np.isnan(heights).all():
            skipped += 1  # only a corner touch: no sample inside the DEM
            continue
        if copernicus:
            heights = gaussian_smooth(heights, 1.0)
        out = out_dir / f"{chunk_id}.npy"
        np.save(out, heights.astype(np.float32))
        meta[chunk_id] = step   # step divides chunk_size exactly (1/2/10 m)
        written.append(out)
    (out_dir / "steps.json").write_text(json.dumps(meta))
    done_file.write_text(done_hash)
    print(f"terrain_raw: wrote {len(written)} chunks, skipped {skipped} without DEM coverage")
    return written


def _dem_extent_poly(grid, frame: Frame, transform_needed: bool, target_epsg: str):
    """DEM coverage as a frame-coordinate polygon (sample-area bbox)."""
    from shapely.geometry import box

    if not transform_needed:
        x0 = grid.easting(0) - grid.step / 2 - frame.origin_e
        x1 = grid.easting(grid.cols - 1) + grid.step / 2 - frame.origin_e
        z0 = frame.origin_n - (grid.northing(0) + grid.step / 2)
        z1 = frame.origin_n - (grid.northing(grid.rows - 1) - grid.step / 2)
        return box(min(x0, x1), min(z0, z1), max(x0, x1), max(z0, z1))
    from pyproj import Transformer

    tf = Transformer.from_crs(f"EPSG:{grid.epsg}", target_epsg, always_xy=True)
    corners = [(grid.easting(0), grid.northing(0)),
               (grid.easting(grid.cols - 1), grid.northing(0)),
               (grid.easting(0), grid.northing(grid.rows - 1)),
               (grid.easting(grid.cols - 1), grid.northing(grid.rows - 1))]
    pts = [frame.to_frame(*tf.transform(e, n), frame.h0)[:2] for e, n in corners]
    xs, zs = zip(*pts)
    return box(min(xs), min(zs), max(xs), max(zs))
