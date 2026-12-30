"""A1.5 road meshes: densify, constrained Delaunay triangulation, drape,
bridges, piers, rail."""

from __future__ import annotations

import json
import math
from pathlib import Path

import mapbox_earcut as earcut
import numpy as np
from shapely.geometry import LineString, MultiLineString, MultiPolygon, Polygon
from shapely import STRtree, constrained_delaunay_triangles
from shapely.errors import GEOSException
from shapely.ops import unary_union

MAX_EDGE = 5.0            # drape mesh max edge (longest-edge bisection)
WALL_STEP = 2.0           # densify vertical wall/railing strips
BRIDGE_EDGE = 2.0         # bridge decks keep a tight 2 m edge bound
BRIDGE_FILL = 1.6         # close gaps between parallel bridge ribbons
WALK_CLASSES = {"footway", "path", "pedestrian", "cycleway", "steps", "bridleway"}
DECK_THICKNESS = 0.4
RAILING_HEIGHT = 1.1
RAIL_GAUGE_HALF = 0.7175  # standard gauge 1435 mm / 2
RAIL_HEIGHT = 0.2
PIER_FREEBOARD = 1.0      # deck at water level + 1.0 unless tagged

FLAT_CAPS, ROUND_JOINS = 2, 1


def _densify(coords: list[tuple[float, float]], max_len: float = WALL_STEP) -> list:
    out = [coords[0]]
    for a, b in zip(coords, coords[1:]):
        d = ((b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2) ** 0.5
        n = int(d // max_len)
        for i in range(1, n + 1):
            t = i / (n + 1)
            out.append((a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t))
        out.append(b)
    return out


def _earcut_one(g: Polygon) -> tuple[list[tuple[float, float]], np.ndarray]:
    """Fallback triangulation for a single polygon (earcut)."""
    pts: list[tuple[float, float]] = []
    rings: list[int] = []
    for ring in (g.exterior, *g.interiors):
        pts.extend(list(ring.coords)[:-1])
        rings.append(len(pts))
    if not rings:
        return [], np.zeros((0, 3), np.uint32)
    v = np.asarray(pts, dtype=np.float32)
    r = np.asarray(rings, dtype=np.uint32)
    t = earcut.triangulate_float32(v, r).reshape(-1, 3)
    return pts, t.astype(np.uint32)


def _densify_ring(ring, step: float) -> list[tuple[float, float]]:
    """Resample a closed ring to edges <= step (exact on straight segments)."""
    c = np.asarray(ring.coords, dtype=np.float64)
    out: list[tuple[float, float]] = []
    for a, b in zip(c[:-1], c[1:]):
        d = float(np.hypot(*(b - a)))
        if d < 1e-9:
            continue
        n = max(1, int(math.ceil(d / step)))
        for i in range(n):
            t = i / n
            out.append((float(a[0] + (b[0] - a[0]) * t),
                        float(a[1] + (b[1] - a[1]) * t)))
    if not out:
        out = [(float(x), float(y)) for x, y in c[:-1]]
    return out


def _triangulate(parts: list[Polygon],
                 max_edge: float = MAX_EDGE) -> tuple[np.ndarray, np.ndarray]:
    """Constrained Delaunay triangulation of polygons (holes supported).

    Boundary rings are resampled to <= max_edge before GEOS CDT. That keeps
    triangles across narrow ribbons well shaped: plain earcut on a 300 m x
    4 m strip emitted needle fans (~0.003 rad) that made the later
    longest-edge refinement explode. Vertices are deduplicated by rounded
    coordinate so shared edges stay shared for conforming midpoint splits.
    Falls back to earcut if GEOS rejects a malformed polygon.
    """
    verts: list[tuple[float, float]] = []
    vmap: dict[tuple[float, float], int] = {}
    tris: list[np.ndarray] = []

    def vid(x: float, y: float) -> int:
        key = (round(x, 6), round(y, 6))
        i = vmap.get(key)
        if i is None:
            i = len(verts)
            vmap[key] = i
            verts.append((float(x), float(y)))
        return i

    for poly in parts:
        if poly is None or poly.is_empty:
            continue
        geoms = poly.geoms if isinstance(poly, MultiPolygon) else [poly]
        for g in geoms:
            if g.geom_type != "Polygon" or g.is_empty or g.area <= 0:
                continue
            rings = [_densify_ring(g.exterior, max_edge)]
            rings += [_densify_ring(r, max_edge) for r in g.interiors]
            try:
                refined = Polygon(rings[0], rings[1:])
                if not refined.is_valid:
                    refined = refined.buffer(0)
                    if refined.geom_type != "Polygon":
                        refined = g
                cdt = constrained_delaunay_triangles(refined)
            except GEOSException:
                pts, t = _earcut_one(g)
                base = len(verts)
                verts.extend(pts)
                if len(t):
                    tris.append(t.astype(np.int64) + base)
                continue
            for tri in cdt.geoms:
                if tri.geom_type != "Polygon" or tri.is_empty:
                    continue
                coords = list(tri.exterior.coords)[:3]
                if len(coords) != 3:
                    continue
                tris.append(np.asarray([vid(x, y) for x, y in coords],
                                       dtype=np.int64))
    if not tris:
        return np.zeros((0, 2), np.float32), np.zeros((0, 3), np.uint32)
    return (np.asarray(verts, dtype=np.float32),
            np.concatenate(tris).astype(np.uint32).reshape(-1, 3))


def _pt(x, z):
    from shapely.geometry import Point

    return Point(x, z)


class MeshSink:
    """Collects named meshes; y is height above h0; indices offset on save."""

    def __init__(self) -> None:
        self.verts: list[np.ndarray] = []
        self.tris: list[np.ndarray] = []
        self.meta: list[dict] = []

    def add(self, key: str, kind: str, verts: np.ndarray, tris: np.ndarray,
            ways: list[str], collider: bool = False,
            surface: str | None = None) -> None:
        if len(verts) == 0 or len(tris) == 0:
            return
        meta = {"key": key, "kind": kind, "i0": len(verts),
                "tris": int(len(tris)), "ways": ways,
                "collider": collider}
        if surface:
            meta["surface"] = surface
        self.meta.append(meta)
        self.verts.append(verts.astype(np.float32))
        self.tris.append(np.asarray(tris, dtype=np.uint32))

    def save(self, out_dir: Path) -> list[dict]:
        verts: list[np.ndarray] = []
        tris: list[np.ndarray] = []
        for meta, v, t in zip(self.meta, self.verts, self.tris):
            # earcut drops collinear/duplicate ring points; keep only
            # referenced vertices so meshes.npz carries no orphans
            used = np.unique(t)
            remap = np.full(len(v), -1, dtype=np.int64)
            remap[used] = np.arange(len(used))
            v = v[used]
            t = remap[t]
            meta["i0"] = sum(len(a) for a in verts)  # final vertex offset
            meta["it0"] = sum(len(a) for a in tris)  # final triangle offset
            meta["nverts"] = int(len(v))
            verts.append(v)
            tris.append(t + meta["i0"])
        if verts:
            np.savez_compressed(out_dir / "meshes.npz",
                                verts=np.concatenate(verts),
                                tris=np.concatenate(tris))
        (out_dir / "index.json").write_text(json.dumps(self.meta, indent=1))
        return self.meta


def _refine_drape_mesh(verts2: np.ndarray, tris: np.ndarray,
                       max_edge: float = MAX_EDGE,
                       ) -> tuple[np.ndarray, np.ndarray]:
    """Longest-edge bisection until every edge is <= max_edge.

    Earcut only triangulates using polygon boundary vertices, so a merged
    carriageway group gets huge diagonals (100 m+) across junctions, curves
    and hills. The terrain under a road follows the 2 m profile, while a long
    triangle interpolates linearly between its corners and buries under the
    terrain between vertices. Splitting only each triangle's longest edge,
    with shared midpoints, keeps the mesh conforming (no T-junction cracks)
    and bounded: the old all-edges red-green recursion exploded on 2 m
    boundary slivers.
    """
    if not len(tris):
        return np.asarray(verts2, np.float32), np.asarray(tris, np.uint32)
    V = np.asarray(verts2, np.float64)
    T = np.asarray(tris, np.int64)
    for _round in range(32):
        nold = len(V)
        if not len(T):
            break
        p0, p1, p2 = V[T[:, 0]], V[T[:, 1]], V[T[:, 2]]
        L = np.stack([np.hypot(*(p1 - p0).T),
                      np.hypot(*(p2 - p1).T),
                      np.hypot(*(p0 - p2).T)], axis=1)
        mx = L.max(axis=1)
        sel = mx > (max_edge + 1e-3)
        if not sel.any():
            break
        choice = np.argmax(L, axis=1)
        ea = np.stack([T[:, 0], T[:, 1], T[:, 2]], axis=1)
        eb = np.stack([T[:, 1], T[:, 2], T[:, 0]], axis=1)
        lo = np.minimum(ea, eb)
        hi = np.maximum(ea, eb)
        base = np.int64(nold + 1)
        keys = lo * base + hi
        chosen = keys[np.flatnonzero(sel), choice[sel]]
        uniq = np.unique(chosen)
        pos = np.searchsorted(uniq, keys)
        posc = np.clip(pos, 0, len(uniq) - 1)
        inu = uniq[posc] == keys
        mid_lookup = np.full(len(uniq), -1, dtype=np.int64)
        mid_lookup[:] = nold + np.arange(len(uniq))
        mids_arr = np.where(inu, mid_lookup[posc], -1)
        m0, m1, m2 = mids_arr[:, 0], mids_arr[:, 1], mids_arr[:, 2]
        u_lo = uniq // base
        u_hi = uniq % base
        V = np.vstack([V, (V[u_lo] + V[u_hi]) * 0.5])
        bits = ((m0 >= 0).astype(np.int8)
                + (m1 >= 0).astype(np.int8) * 2
                + (m2 >= 0).astype(np.int8) * 4)
        parts: list[np.ndarray] = []

        def tri(x, y, z):
            return np.stack([x, y, z], axis=1)

        for code in range(1, 8):
            sel_c = bits == code
            if not sel_c.any():
                continue
            a, b, c = T[sel_c, 0], T[sel_c, 1], T[sel_c, 2]
            e0, e1, e2 = m0[sel_c], m1[sel_c], m2[sel_c]
            if code == 1:      # AB
                parts += [tri(a, e0, c), tri(e0, b, c)]
            elif code == 2:    # BC
                parts += [tri(b, e1, a), tri(e1, c, a)]
            elif code == 4:    # CA
                parts += [tri(c, e2, b), tri(e2, a, b)]
            elif code == 3:    # AB, BC (shared B)
                parts += [tri(b, e1, e0), tri(e1, c, a), tri(e1, a, e0)]
            elif code == 6:    # BC, CA (shared C)
                parts += [tri(c, e2, e1), tri(e2, a, b), tri(e2, b, e1)]
            elif code == 5:    # CA, AB (shared A)
                parts += [tri(a, e0, e2), tri(e0, b, c), tri(e0, c, e2)]
            else:              # all three
                parts += [tri(a, e0, e2), tri(e0, b, e1),
                          tri(e2, e1, c), tri(e0, e1, e2)]
        kept = T[bits == 0]
        T = np.concatenate([kept, *parts]) if parts else kept
    return V.astype(np.float32), T.astype(np.uint32)


def _orient_up(verts2: np.ndarray, tris: np.ndarray) -> np.ndarray:
    """Flip any triangle whose 3D (x, height, z) normal points downward."""
    if not len(tris):
        return np.asarray(tris, np.uint32)
    a = verts2[tris[:, 0]]
    b = verts2[tris[:, 1]]
    c = verts2[tris[:, 2]]
    ny = (b[:, 1] - a[:, 1]) * (c[:, 0] - a[:, 0]) \
        - (b[:, 0] - a[:, 0]) * (c[:, 1] - a[:, 1])
    out = tris.copy()
    flip = ny < 0
    out[flip] = out[flip][:, ::-1]
    return out.astype(np.uint32)


def _surface_tris(poly, drape, y_offset=0.0,
                  max_edge: float = MAX_EDGE) -> tuple[np.ndarray, np.ndarray]:
    verts2, tris = _triangulate([poly], max_edge=max_edge)
    if not len(verts2):
        return np.zeros((0, 3), np.float32), tris
    verts2, tris = _refine_drape_mesh(verts2, tris, max_edge=max_edge)
    tris = _orient_up(verts2, tris)
    ys = np.array([(drape(float(x), float(z)) + y_offset)
                   for x, z in verts2], dtype=float)
    # game axes (02-conventions): (x = east, y = height, z = south)
    verts = np.column_stack([verts2[:, :1], ys, verts2[:, 1:2]]) \
        .astype(np.float32)
    return verts, tris


MARKING_CLASSES = {"motorway", "trunk", "primary", "secondary", "tertiary",
                   "unclassified", "residential"}
MARKING_MIN_WIDTH = 4.2
MARKING_CENTRE_MIN_WIDTH = 5.0
MARKING_OFFSET = 0.035          # metres above the draped carriageway
MARKING_EDGE_INSET = 0.30
MARKING_EDGE_HALF = 0.055
MARKING_CENTRE_HALF = 0.075
MARKING_DASH = 3.0
MARKING_GAP = 6.0
MARKING_END_TRIM = 4.0


def _strip_tris(center: list[tuple[float, float]], half: float, drape,
                offset: float = MARKING_OFFSET):
    """Ribbon quads around a 2D polyline; returns (verts, tris) or None."""
    if len(center) < 2:
        return None
    left, right = [], []
    n = len(center)
    for i, (x, z) in enumerate(center):
        if i == 0:
            tx, tz = center[1][0] - x, center[1][1] - z
        elif i == n - 1:
            tx, tz = x - center[i - 1][0], z - center[i - 1][1]
        else:
            tx = center[i + 1][0] - center[i - 1][0]
            tz = center[i + 1][1] - center[i - 1][1]
        ln = math.hypot(tx, tz)
        if ln < 1e-6:
            nx, nz = 0.0, 1.0
        else:
            nx, nz = -tz / ln, tx / ln
        left.append((x + nx * half, z + nz * half))
        right.append((x - nx * half, z - nz * half))
    verts, tris = [], []
    for side in (left, right):
        for (x, z) in side:
            y = drape(x, z) + offset
            verts.append([x, float(y), z])
    for i in range(n - 1):
        a, b = i, i + 1
        c, d = n + i, n + i + 1
        tris.extend([[a, b, c], [b, d, c]])
    V = np.asarray(verts, np.float32)
    T = np.asarray(tris, np.uint32)
    A, B, C = V[T[:, 0]], V[T[:, 1]], V[T[:, 2]]
    ny = (B[:, 2] - A[:, 2]) * (C[:, 0] - A[:, 0]) \
        - (B[:, 0] - A[:, 0]) * (C[:, 2] - A[:, 2])
    flip = ny < 0
    T[flip] = T[flip][:, ::-1]
    return V, T


def _offset_polyline(center: list[tuple[float, float]], dist: float
                     ) -> list[tuple[float, float]]:
    """Polyline offset to one side with per-vertex averaged normals."""
    n = len(center)
    out = []
    for i, (x, z) in enumerate(center):
        if i == 0:
            tx, tz = center[1][0] - x, center[1][1] - z
        elif i == n - 1:
            tx, tz = x - center[i - 1][0], z - center[i - 1][1]
        else:
            tx = center[i + 1][0] - center[i - 1][0]
            tz = center[i + 1][1] - center[i - 1][1]
        ln = math.hypot(tx, tz)
        if ln < 1e-6:
            nx, nz = 0.0, 1.0
        else:
            nx, nz = -tz / ln, tx / ln
        out.append((x + nx * dist, z + nz * dist))
    return out


def _trim_line(points: list[tuple[float, float]], trim: float
               ) -> list[tuple[float, float]]:
    """Trim both ends of a polyline by `trim` metres (clamped)."""
    line = LineString(points)
    total = line.length
    if total <= trim * 2 + 1.0:
        return []
    a = line.interpolate(trim)
    b = line.interpolate(total - trim)
    seg = line.segmentize(1.5)
    # walk the dense line and keep vertices between the trim fractions
    coords = list(seg.coords)
    keep = []
    for x, z in coords:
        d = line.project(_pt(x, z))
        if trim <= d <= total - trim:
            keep.append((x, z))
    if len(keep) < 2:
        keep = [(a.x, a.y), (b.x, b.y)]
    return keep


def _marking_mesh(sink: MeshSink, key, members, drape, ids: list[str]) -> None:
    """White lane paint on asphalt carriageways: solid edge lines on both
    sides and a dashed centre line on wider streets. Cobble/sett streets,
    footways, living streets and plazas stay unmarked."""
    if key[0] != "asphalt" or key[2] != "ground":
        return
    verts_all: list[np.ndarray] = []
    tris_all: list[np.ndarray] = []
    base = 0
    for way in members:
        if getattr(way, "kind", "road") != "road":
            continue
        if way.cls not in MARKING_CLASSES or way.width < MARKING_MIN_WIDTH:
            continue
        if len(way.xy) < 2:
            continue
        center = _trim_line(list(way.xy), MARKING_END_TRIM)
        if len(center) < 2:
            continue
        stripes: list[tuple[list[tuple[float, float]], float]] = []
        inset = way.width / 2 - MARKING_EDGE_INSET
        if inset > 0.3:
            stripes.append((_offset_polyline(center, inset), MARKING_EDGE_HALF))
            stripes.append((_offset_polyline(center, -inset), MARKING_EDGE_HALF))
        if way.width >= MARKING_CENTRE_MIN_WIDTH:
            line = LineString(center)
            s = MARKING_END_TRIM * 0 + 1.5
            step = MARKING_DASH + MARKING_GAP
            while s + MARKING_DASH <= line.length - 1.0:
                pts = [line.interpolate(s), line.interpolate(s + MARKING_DASH)]
                stripes.append(([(p.x, p.y) for p in pts], MARKING_CENTRE_HALF))
                s += step
        for pts, half in stripes:
            part = _strip_tris(pts, half, drape)
            if part is None:
                continue
            v, t = part
            verts_all.append(v)
            tris_all.append(t + base)
            base += len(v)
    if verts_all:
        sink.add(f"road_marking/{key[0]}/{key[1]}", "road_marking",
                 np.concatenate(verts_all), np.concatenate(tris_all), ids)


def _flatten_drape(flatten: dict | None, terrain_at):
    """Point drape matching terrain_final._apply_flatten's final terrain.

    Plazas are emitted before terrain_final runs, so draping them on the raw
    DEM left them floating/cut where the road flatten shoulder had already
    changed the final terrain. This evaluates the same specs and ownership
    rule (carriageway > sidewalk, nearest centreline) at one point.
    """
    if not flatten or not flatten.get("specs"):
        return terrain_at
    from shapely import STRtree, distance as shp_distance, prepare
    from shapely import points as shp_points, wkt as shp_wkt
    from shapely.geometry import Point
    from .terrain_final import _profile_sample

    xs, zs, ys = flatten["xs"], flatten["zs"], flatten["ys"]
    polys, specs, arrays, max_blend = [], [], [], 0.0
    for spec in flatten["specs"]:
        poly = shp_wkt.loads(spec["poly"]).buffer(0)
        if poly.is_empty:
            continue
        prepare(poly)
        polys.append(poly)
        i0, n = spec["i0"], spec["n"]
        arrays.append((xs[i0:i0 + n], zs[i0:i0 + n], ys[i0:i0 + n]))
        specs.append(spec)
        max_blend = max(max_blend, float(spec["blend"]))
    if not polys:
        return terrain_at
    tree = STRtree(polys)

    def drape(x, z):
        base = terrain_at(x, z)
        p = Point(x, z)
        pt = np.array([[x, z]], dtype=np.float64)
        best_key, best = None, base
        for i in tree.query(p, predicate="dwithin", distance=max_blend + 1e-6):
            spec = specs[i]
            blend = float(spec["blend"])
            d_poly = float(shp_distance(polys[i], shp_points(pt))[0])
            if d_poly > blend:
                continue
            sx, sz, sy = arrays[i]
            prof_at, line_d = _profile_sample(pt, sx, sz, sy)
            prof = float(prof_at[0]) + float(spec["offset"])
            weight = float(np.clip(1.0 - d_poly / blend, 0.0, 1.0))
            mixed = base + (prof - base) * weight
            cover = 2 if weight >= 1.0 - 1e-9 else 1
            is_road = spec.get("part", "carriageway") == "carriageway"
            prio = (1.0 if is_road else 0.0) if cover == 2 else weight
            near = -float(line_d[0])
            key = (cover, prio, near)
            if best_key is None or key > best_key:
                best_key, best = key, mixed
        return best

    return drape


def _plaza_cover(polygons: dict):
    """Ground-level carriageway + sidewalk surfaces plazas must not cover."""
    parts = []
    for key, group in polygons.items():
        if key[2] != "ground":
            continue
        road = group.get("roads")
        if road is not None and not road.is_empty:
            parts.append(road)
        walks = group.get("walks")
        if walks is not None and not walks.is_empty:
            parts.append(walks)
    return unary_union(parts) if parts else None


def _group_paving(members) -> str:
    """Representative ER-010 paving class of a same-surface group."""
    from .widths import paving_class
    way = members[0]
    cls = getattr(way, "cls", "")
    kind = getattr(way, "kind", "road")
    pave = getattr(way, "paving", None)
    if pave:
        return pave
    return paving_class(getattr(way, "tags", {}) or {}, kind, cls)


def write_meshes(out_dir: Path, frame, ways, polygons: dict, sampler,
                 water_polys: list[tuple], flatten: dict | None = None) -> dict:
    sink = MeshSink()
    plazas = [w for w in ways if w.kind == "plaza"]
    piers = [w for w in ways if w.kind in ("pier", "quay")]
    rails = [w for w in ways if w.kind == "rail"]
    platforms = [w for w in ways if w.kind == "platform"]

    def terrain_at(x, z):
        h = sampler.sample(x, z)
        return 0.0 if not np.isfinite(h) else float(h)

    plaza_drape = _flatten_drape(flatten, terrain_at)
    plaza_cover = _plaza_cover(polygons)
    # Ground road/sidewalk ribbons must share one global ownership rule
    # (carriageway beats sidewalk, then nearest centreline), matching
    # terrain_final._apply_flatten. Using each surface group's own ways left
    # a junction cap or parallel street of another surface group at its own
    # profile, a 0.1-0.4 m collider step in the neighbouring carriageway.
    ground_members = [w for k, g in polygons.items() if k[2] == "ground"
                      for w in g["ways"]]
    ground_drape = (_group_drape(ground_members, terrain_at)
                    if ground_members else None)

    for key, group in polygons.items():
        members = group["ways"]
        if all(w.elev == "tunnel" for w in members):
            continue  # tunnels: no mesh (A1.5 item 5)
        road_poly = group["roads"]
        ids = [w.id for w in members]
        if key[2] == "bridge":
            _bridge_mesh(sink, key, members, road_poly, group.get("walks"), ids, sampler=sampler)
            continue
        drape = (ground_drape if key[2] == "ground" and ground_drape is not None
                 else _group_drape(members, terrain_at))
        verts, tris = _surface_tris(road_poly, drape)
        from .widths import sidewalk_paving
        road_pave = ("gravel" if key[0] == "gravel" else
                     "asphalt" if key[0] == "asphalt" else
                     _group_paving(members))
        sink.add(f"road/{key[0]}/{key[1]}", "road", verts, tris, ids,
                 surface=road_pave)
        _marking_mesh(sink, key, members, drape, ids)
        walks = group.get("walks")
        if walks is not None and not walks.is_empty:
            wverts, wtris = _surface_tris(walks, drape)
            base = _group_paving(members)
            side_pave = sidewalk_paving(members[0].tags, base)
            sink.add(f"sidewalk/{key[0]}/{key[1]}", "sidewalk", wverts, wtris,
                     ids, surface=side_pave)

    for way in plazas:
        poly = Polygon(way.points)
        if not poly.is_valid:
            poly = poly.buffer(0)
        if plaza_cover is not None and not plaza_cover.is_empty:
            poly = poly.difference(plaza_cover)
        if poly.is_empty:
            continue
        verts, tris = _surface_tris(poly, plaza_drape)
        sink.add(f"plaza/{way.id}", "plaza", verts, tris, [way.id],
                 surface=getattr(way, "paving", "fan_cobble"))

    for way in platforms:
        poly = Polygon(way.points) if way.points and way.points[0] == way.points[-1] \
            else LineString(way.points).buffer(2.5, cap_style=FLAT_CAPS)
        if not poly.is_valid:
            poly = poly.buffer(0)
        verts, tris = _surface_tris(poly, terrain_at)
        sink.add(f"platform/{way.id}", "platform", verts, tris, [way.id],
                 surface="slabs")

    for way in piers:
        _pier_mesh(sink, way, water_polys)

    rail_meta = []
    for way in rails:
        _rail_mesh(sink, way, terrain_at)
        rail_meta.append({"id": way.id, "class": way.cls,
                          "points": way.points})

    (out_dir / "rail.json").write_text(json.dumps(rail_meta))
    saved = sink.save(out_dir)
    return {"groups": saved}


def _group_drape(members, terrain_at=None, fallback: float = 0.0):
    # prepared once per group: the old code rebuilt a LineString per way per
    # VERTEX on real data (O(verts x members) — the roads stage took 30 min
    # on the first real slice; STRtree + prepared lines fix the blowup)
    lines = [LineString(way.xy) for way in members]
    half_widths = [max(float(way.width), 0.0) / 2.0 for way in members]
    outers = [half + max(way.sw, default=0.0)
              for half, way in zip(half_widths, members)]
    tree = STRtree(lines)
    max_outer = max(outers, default=0.0)
    margin = 1.5
    eps = 1e-4

    def _height(way, line, p):
        n = len(way.profile) - 1
        if n <= 0:
            return float(way.profile[0]) if len(way.profile) else 0.0
        f = line.project(p) / max(line.length, 1e-6)
        # Match terrain_final._apply_flatten: linearly interpolate between
        # the two nearest profile samples. Rounding to the nearest sample
        # made the road ribbon jump in 2 m steps against the flattened
        # terrain between them.
        u = max(0.0, min(1.0, f)) * n
        idx = min(int(u), n - 1)
        frac = u - idx
        return float(way.profile[idx] * (1.0 - frac)
                     + way.profile[idx + 1] * frac)

    def drape(x, z):
        p = _pt(x, z)
        # Ownership: a vertex inside a member's own carriageway/sidewalk
        # envelope takes that way's profile. A carriageway beats a sidewalk
        # envelope, then the nearest centreline wins — the same rule as
        # terrain_final._apply_flatten. Choosing the bare nearest centreline
        # let a parallel sidepath 3 m away lift the edge of a carriageway by
        # 1.7 m and twist the whole ribbon.
        best_key, best = None, None
        for i in sorted(tree.query(p, predicate="dwithin",
                                   distance=max_outer + eps)):
            d = lines[i].distance(p)
            if d > outers[i] + eps:
                continue
            key = (1 if d <= half_widths[i] + eps else 0, -d)
            if best_key is None or key > best_key:
                best_key = key
                best = _height(members[i], lines[i], p)
        if best is not None:
            return best
        # Fallback for a corner vertex sitting a hair outside its buffer:
        # keep the old +1.5 m nearest-way margin before snapping to terrain.
        best_d, best_i = 1e18, None
        for i in sorted(tree.query(p, predicate="dwithin",
                                   distance=max_outer + margin)):
            d = lines[i].distance(p)
            if d < best_d and d <= outers[i] + margin:
                best_d, best_i = d, i
        if best_i is not None:
            return _height(members[best_i], lines[best_i], p)
        return terrain_at(x, z) if terrain_at is not None else fallback

    return drape


def _geo_parts(geom) -> list:
    if geom.is_empty:
        return []
    return list(geom.geoms) if hasattr(geom, "geoms") else [geom]


def _way_surfaces(way) -> tuple[object, object, list]:
    """(carriageway buffer, outer envelope parts, sidewalk buffers) for a way.

    Walking ways (mapped footways on a bridge) are sidewalk bands, not
    carriageway; carriageway ways add their sidewalk:left/right bands.
    """
    from shapely.geometry import LineString as _LS

    line = _LS(way.xy if getattr(way, "xy", None) and len(way.xy) >= 2
               else way.points)
    half = max(way.width, 0.5) / 2.0
    road = line.buffer(half, cap_style=FLAT_CAPS, join_style=ROUND_JOINS)
    outer = [road]
    walk = []
    is_walk = getattr(way, "cls", "") in WALK_CLASSES
    for sw in way.sw:
        if sw > 0:
            band = line.buffer(half + sw, cap_style=FLAT_CAPS,
                               join_style=ROUND_JOINS)
            outer.append(band)
            walk.append(band)
    if is_walk:
        walk.append(road)
    return road, outer, walk, is_walk


def _bridge_clusters(members) -> list[list]:
    """Group parallel OSM bridge ways (two carriageways + footways of one
    bridge) whose outer envelopes come within 2 * BRIDGE_FILL of each other."""
    n = len(members)
    if n <= 1:
        return [list(members)]
    outers = [unary_union(_way_surfaces(w)[1]) for w in members]
    expanded = [o.buffer(BRIDGE_FILL, join_style=ROUND_JOINS) for o in outers]
    parent = list(range(n))

    def find(i):
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i

    for i in range(n):
        for j in range(i + 1, n):
            if expanded[i].intersects(expanded[j]):
                a, b = find(i), find(j)
                if a != b:
                    parent[a] = b
    groups: dict[int, list] = {}
    for i, w in enumerate(members):
        groups.setdefault(find(i), []).append(w)
    return list(groups.values())


def _bridge_mesh(sink, key, members, deck_poly, walks, ids,
                 sampler=None) -> None:
    """One continuous deck per bridge, built from its parallel OSM ways.

    The lake bridge is mapped as four separate narrow ways (two one-way
    carriageways + two asphalt footways). Building each way separately left
    floating ribbons with railings in the gaps; instead the cluster gets one
    structural deck (morphological close fills the gaps), outer-only railings,
    a sidewalk overlay on the mapped footways/sidewalk bands, and piers down
    to the lake bed.
    """
    clusters = _bridge_clusters(members)
    multi = len(clusters) > 1
    for ci, cways in enumerate(clusters):
        suffix = (f"{key[0]}/{key[1]}/{ci}" if multi
                  else f"{key[0]}/{key[1]}")
        outer_parts: list = []
        car_roads: list = []
        walk_parts: list = []
        car_ways = []
        for w in cways:
            road, outer, walk, is_walk = _way_surfaces(w)
            outer_parts.extend(outer)
            if not is_walk:
                car_ways.append(w)
                car_roads.append(road)
            walk_parts.extend(walk)
        raw_outer = unary_union(outer_parts)
        envelope = (raw_outer.buffer(BRIDGE_FILL, join_style=ROUND_JOINS)
                    .buffer(-BRIDGE_FILL, join_style=ROUND_JOINS))
        if not envelope.is_valid:
            envelope = envelope.buffer(0)
        if envelope.is_empty:
            envelope = raw_outer
        # Deck height follows the longest carriageway (constant across the
        # bridge width) so parallel ways never kink the shared deck surface.
        height_way = max(car_ways or cways,
                         key=lambda w: LineString(
                             w.xy if getattr(w, "xy", None) and len(w.xy) >= 2
                             else w.points).length)
        axis_line = LineString(
            height_way.xy
            if getattr(height_way, "xy", None) and len(height_way.xy) >= 2
            else height_way.points)
        profile = np.asarray(
            height_way.profile if len(getattr(height_way, "profile", []))
            else np.zeros(1), dtype=float)

        def drape(x, z, _line=axis_line, _profile=profile):
            # Constant deck height across the whole width of the bridge:
            # follow the carriageway's longitudinal profile, not the lateral
            # falloff of _group_drape (which fell back to 0 beyond one way).
            f = _line.project(_pt(x, z)) / max(_line.length, 1e-6)
            n = len(_profile) - 1
            if n <= 0:
                return float(_profile[0]) if len(_profile) else 0.0
            u = max(0.0, min(1.0, f)) * n
            k = min(int(u), n - 1)
            frac = u - k
            return float(_profile[k] * (1.0 - frac)
                         + _profile[k + 1] * frac)

        top, tris = _surface_tris(envelope, drape, max_edge=BRIDGE_EDGE)
        sink.add(f"bridge_deck_top/{suffix}", "bridge_deck", top, tris, ids,
                 collider=True)
        if len(top):
            bottom = top.copy()
            bottom[:, 1] -= DECK_THICKNESS
            flipped = tris[:, ::-1] if len(tris) else tris
            sink.add(f"bridge_deck_bottom/{suffix}", "bridge_deck", bottom,
                     flipped, ids, collider=True)
        _deck_walls(sink, f"{key[0]}/{key[1]}", envelope, drape, ids,
                    ci if multi else None)

        if walk_parts:
            if car_roads:
                cwalk = unary_union(walk_parts).difference(
                    unary_union(car_roads))
            else:
                cwalk = envelope
            cwalk = cwalk.intersection(envelope)
            if not cwalk.is_empty:
                wverts, wtris = _surface_tris(cwalk, drape, y_offset=0.012,
                                              max_edge=BRIDGE_EDGE)
                sink.add(f"bridge_sidewalk/{suffix}", "sidewalk", wverts,
                         wtris, ids)

        axis = LineString(height_way.xy
                          if getattr(height_way, "xy", None)
                          and len(height_way.xy) >= 2 else height_way.points)
        _envelope_railings(sink, key, envelope, drape, ids, axis,
                           ci if multi else None)
        if sampler is not None:
            _bridge_supports(sink, key, cways, envelope, drape, sampler, ids,
                             ci if multi else None, height_way=height_way)


def _deck_walls(sink, base, deck_poly, drape, ids, ci=None) -> None:
    verts, tris = [], []
    for g in _geo_parts(deck_poly):
        if g.geom_type != "Polygon" or g.is_empty:
            continue
        for ring in [g.exterior, *g.interiors]:
            pts = _densify(list(ring.coords), WALL_STEP)
            for a, b in zip(pts, pts[1:]):
                ha, hb = drape(*a), drape(*b)
                base_i = len(verts)
                verts.extend([[a[0], ha, a[1]], [b[0], hb, b[1]],
                              [b[0], hb - DECK_THICKNESS, b[1]],
                              [a[0], ha - DECK_THICKNESS, a[1]]])
                tris.extend([[base_i, base_i + 1, base_i + 2],
                             [base_i, base_i + 2, base_i + 3],
                             [base_i, base_i + 2, base_i + 1],
                             [base_i, base_i + 3, base_i + 2]])
    suffix = base if ci is None else f"{base}/{ci}"
    sink.add(f"bridge_deck_wall/{suffix}", "bridge_deck",
             np.asarray(verts, np.float32), np.asarray(tris, np.uint32), ids)


def _line_parts(geom) -> list[list[tuple[float, float]]]:
    """Coord sequences of a (Multi)LineString."""
    if geom.is_empty:
        return []
    if isinstance(geom, MultiLineString):
        return [list(g.coords) for g in geom.geoms]
    if geom.geom_type == "GeometryCollection":
        out = []
        for g in geom.geoms:
            out.extend(_line_parts(g))
        return out
    return [list(geom.coords)]


def _envelope_railings(sink, key, envelope, drape, ids, axis, ci=None) -> None:
    """Railings along the outer deck envelope only, not across its ends."""
    total = axis.length
    rings = []
    for g in _geo_parts(envelope):
        if g.geom_type != "Polygon" or g.is_empty:
            continue
        rings.append(_densify(list(g.exterior.coords), WALL_STEP))
    for ri, pts in enumerate(rings):
        verts, tris = [], []
        for a, b in zip(pts, pts[1:]):
            mx, mz = (a[0] + b[0]) * 0.5, (a[1] + b[1]) * 0.5
            if total > 4.0:
                along = axis.project(_pt(mx, mz))
                if along < 1.5 or along > total - 1.5:
                    continue  # leave bridge ends open for the approaches
            ha, hb = drape(*a), drape(*b)
            base = len(verts)
            verts.extend([[a[0], ha, a[1]], [b[0], hb, b[1]],
                          [b[0], hb + RAILING_HEIGHT, b[1]],
                          [a[0], ha + RAILING_HEIGHT, a[1]]])
            tris.extend([[base, base + 1, base + 2],
                         [base, base + 2, base + 3],
                         [base, base + 2, base + 1],
                         [base, base + 3, base + 2]])
        if not tris:
            continue
        suffix = f"{key[0]}/{key[1]}" if ci is None else f"{key[0]}/{key[1]}/{ci}"
        sink.add(f"railing/{suffix}/{ri}", "railing",
                 np.asarray(verts, np.float32), np.asarray(tris, np.uint32),
                 ids)


def _add_quad_box(verts, tris, corners, y_top, y_bot):
    """Closed box side faces from 4 XZ corners (both windings)."""
    for i in range(4):
        a, b = corners[i], corners[(i + 1) % 4]
        base = len(verts)
        verts.extend([[a[0], y_bot, a[1]], [b[0], y_bot, b[1]],
                      [b[0], y_top, b[1]], [a[0], y_top, a[1]]])
        tris.extend([[base, base + 1, base + 2],
                     [base, base + 2, base + 3],
                     [base, base + 2, base + 1],
                     [base, base + 3, base + 2]])


def _bridge_supports(sink, key, cways, envelope, drape, sampler, ids,
                     ci=None, height_way=None) -> None:
    """Vertical support columns from the bridge deck down to the bed/ground.

    Placed every ~22 m along the longest bridge way where the deck clears the
    terrain by more than 1.2 m (e.g. the long lake bridge)."""
    longest = height_way or max(
        cways, key=lambda w: LineString(
            w.xy if getattr(w, "xy", None) and len(w.xy) >= 2
            else w.points).length)
    line = LineString(longest.xy
                      if getattr(longest, "xy", None) and len(longest.xy) >= 2
                      else longest.points)
    length = line.length
    if length < 16.0:
        return
    step = 22.0
    verts_all, tris_all = [], []
    s = 10.0
    while s < length - 6.0:
        p = line.interpolate(s)
        p0 = line.interpolate(max(0.0, s - 2.0))
        p1 = line.interpolate(min(length, s + 2.0))
        tx, tz = p1.x - p0.x, p1.y - p0.y
        tl = math.hypot(tx, tz)
        if tl >= 1e-6:
            tx, tz = tx / tl, tz / tl
            nx, nz = -tz, tx
            cross = LineString([(p.x - nx * 80.0, p.y - nz * 80.0),
                                (p.x + nx * 80.0, p.y + nz * 80.0)])
            inter = envelope.intersection(cross)
            offs = []
            for part in _line_parts(inter):
                for x, z in part:
                    offs.append((x - p.x) * nx + (z - p.y) * nz)
            if offs:
                lo, hi = min(offs), max(offs)
                span = hi - lo
                if span >= 2.0:
                    y_top = drape(p.x, p.y) - DECK_THICKNESS
                    fracs = ([0.5] if span < 7.0
                             else [0.25, 0.75] if span < 12.0
                             else [0.2, 0.5, 0.8])
                    for frac in fracs:
                        off = lo + span * frac
                        cx = p.x + nx * off
                        cz = p.y + nz * off
                        corners = []
                        for du, dv in ((-0.55, -0.8), (0.55, -0.8),
                                       (0.55, 0.8), (-0.55, 0.8)):
                            corners.append((cx + tx * du + nx * dv,
                                            cz + tz * du + nz * dv))
                        beds = [sampler.sample(x, z) for x, z in corners]
                        beds = [b for b in beds if np.isfinite(b)]
                        if not beds:
                            continue
                        y_bot = float(min(beds)) - 0.5
                        if y_top - y_bot < 1.2:
                            continue
                        _add_quad_box(verts_all, tris_all, corners,
                                      y_top + 0.02, y_bot)
        s += step
    if verts_all:
        suffix = f"{key[0]}/{key[1]}" if ci is None else f"{key[0]}/{key[1]}/{ci}"
        sink.add(f"bridge_support/{suffix}", "pier",
                 np.asarray(verts_all, np.float32),
                 np.asarray(tris_all, np.uint32), ids, collider=True)


def _pier_mesh(sink, way, water_polys: list[tuple]) -> None:
    """Pier deck: constant height = adjacent water level + 1.0 (or `level` tag)."""
    line = LineString(way.xy)
    level = None
    try:
        level = float(way.tags.get("level", ""))
    except ValueError:
        pass
    if level is None:
        mid = line.interpolate(0.5, normalized=True)
        level = 0.0
        best_d = 1e18
        for poly, water_level, _wid in water_polys:
            d = poly.distance(mid)
            if d < best_d:
                best_d, level = d, water_level
        level += PIER_FREEBOARD
    poly = line.buffer(way.width / 2, cap_style=FLAT_CAPS, join_style=ROUND_JOINS)
    verts2, tris = _triangulate([poly])
    if not len(verts2):
        return
    verts = np.column_stack([verts2[:, :1],
                             np.full(len(verts2), level),
                             verts2[:, 1:2]]).astype(np.float32)
    A, B, C = verts[tris[:, 0]], verts[tris[:, 1]], verts[tris[:, 2]]
    ny = (B[:, 2] - A[:, 2]) * (C[:, 0] - A[:, 0]) \
        - (B[:, 0] - A[:, 0]) * (C[:, 2] - A[:, 2])
    tris = tris.copy()
    flip = ny < 0
    tris[flip] = tris[flip][:, ::-1]
    sink.add(f"pier/{way.id}", "pier", verts, tris, [way.id], collider=True,
             surface="slabs")


def _rail_mesh(sink, way, terrain_at) -> None:
    line = LineString(way.xy)
    drape_pts = [(x, z, y) for (x, z), y in zip(way.xy, way.profile)]
    ballast = line.buffer(2.0, cap_style=FLAT_CAPS, join_style=ROUND_JOINS)

    def drape(x, z):
        h = _profile_nearest(drape_pts, x, z)
        return terrain_at(x, z) if h is None else h

    verts, tris = _surface_tris(ballast, drape)
    sink.add(f"rail_bed/{way.id}", "rail", verts, tris, [way.id])
    for side in (-1, 1):
        off = line.offset_curve(side * RAIL_GAUGE_HALF)
        verts, tris = [], []
        for part in _line_parts(off):
            ring = _densify(part)
            for a, b in zip(ring, ring[1:]):
                ha, hb = drape(*a), drape(*b)
                base = len(verts)
                verts.extend([[a[0] - 0.075, ha, a[1]],
                              [b[0] - 0.075, hb, b[1]],
                              [b[0] + 0.075, hb, b[1]],
                              [a[0] + 0.075, ha, a[1]],
                              [a[0] - 0.075, ha + RAIL_HEIGHT, a[1]],
                              [b[0] - 0.075, hb + RAIL_HEIGHT, b[1]],
                              [b[0] + 0.075, hb + RAIL_HEIGHT, b[1]],
                              [a[0] + 0.075, ha + RAIL_HEIGHT, a[1]]])
                tris.extend([[base + 4, base + 5, base + 6], [base + 4, base + 6, base + 7],
                             [base + 0, base + 5, base + 4], [base + 0, base + 1, base + 5],
                             [base + 1, base + 6, base + 5], [base + 1, base + 2, base + 6],
                             [base + 2, base + 7, base + 6], [base + 2, base + 3, base + 7],
                             [base + 3, base + 4, base + 7], [base + 3, base + 0, base + 4]])
        sink.add(f"rail/{way.id}/{side}", "rail",
                 np.asarray(verts, np.float32), np.asarray(tris, np.uint32),
                 [way.id])


def _profile_nearest(samples: list[tuple], x: float, z: float) -> float | None:
    best, best_d = None, 1e18
    for sx, sz, sy in samples:
        d = (sx - x) ** 2 + (sz - z) ** 2
        if d < best_d:
            best_d, best = d, sy
    return best if best_d <= 9.0 else None
