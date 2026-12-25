"""A1.5 road meshes: densify, earcut triangulation, drape, bridges, piers, rail."""

from __future__ import annotations

import json
from pathlib import Path

import mapbox_earcut as earcut
import numpy as np
from shapely.geometry import LineString, MultiLineString, MultiPolygon, Polygon
from shapely import STRtree
from shapely.ops import unary_union

MAX_EDGE = 2.0            # densify edges to <= 2 m
DECK_THICKNESS = 0.4
RAILING_HEIGHT = 1.1
RAIL_GAUGE_HALF = 0.7175  # standard gauge 1435 mm / 2
RAIL_HEIGHT = 0.2
PIER_FREEBOARD = 1.0      # deck at water level + 1.0 unless tagged

FLAT_CAPS, ROUND_JOINS = 2, 1


def _densify(coords: list[tuple[float, float]], max_len: float = MAX_EDGE) -> list:
    out = [coords[0]]
    for a, b in zip(coords, coords[1:]):
        d = ((b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2) ** 0.5
        n = int(d // max_len)
        for i in range(1, n + 1):
            t = i / (n + 1)
            out.append((a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t))
        out.append(b)
    return out


def _triangulate(parts: list[Polygon]) -> tuple[np.ndarray, np.ndarray]:
    """One (verts, tris) pair for a list of polygons with holes.

    mapbox_earcut treats ring 0 as the outer ring and every later ring as a
    hole of that single polygon, so each polygon is triangulated in its own
    call and triangle indices are offset per polygon.
    """
    verts: list[tuple[float, float]] = []
    tris: list[np.ndarray] = []
    for poly in parts:
        if poly.is_empty:
            continue
        geoms = poly.geoms if isinstance(poly, MultiPolygon) else [poly]
        for g in geoms:
            base = len(verts)
            rings: list[int] = []
            for ring in (g.exterior, *g.interiors):
                pts = _densify(list(ring.coords)[:-1])
                verts.extend(pts)
                rings.append(len(verts))
            if not rings:
                continue
            v = np.asarray(verts[base:], dtype=np.float32)
            r = np.asarray(rings, dtype=np.uint32) - base
            t = earcut.triangulate_float32(v, r).reshape(-1, 3)
            if len(t):
                tris.append(t + base)
    if not tris:
        return np.zeros((0, 2), np.float32), np.zeros((0, 3), np.uint32)
    return np.asarray(verts, dtype=np.float32), np.concatenate(tris)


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
            ways: list[str], collider: bool = False) -> None:
        if len(verts) == 0 or len(tris) == 0:
            return
        self.meta.append({"key": key, "kind": kind, "i0": len(verts),
                          "tris": int(len(tris)), "ways": ways,
                          "collider": collider})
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


def _surface_tris(poly, drape, y_offset=0.0) -> tuple[np.ndarray, np.ndarray]:
    verts2, tris = _triangulate([poly])
    if not len(verts2):
        return np.zeros((0, 3), np.float32), tris
    ys = np.array([(drape(x, y) + y_offset) for x, y in verts2], dtype=float)
    # game axes (02-conventions): (x = east, y = height, z = south)
    verts = np.column_stack([verts2[:, :1], ys, verts2[:, 1:2]]) \
        .astype(np.float32)
    return verts, tris


def write_meshes(out_dir: Path, frame, ways, polygons: dict, sampler,
                 water_polys: list[tuple]) -> dict:
    sink = MeshSink()
    plazas = [w for w in ways if w.kind == "plaza"]
    piers = [w for w in ways if w.kind in ("pier", "quay")]
    rails = [w for w in ways if w.kind == "rail"]
    platforms = [w for w in ways if w.kind == "platform"]

    def terrain_at(x, z):
        h = sampler.sample(x, z)
        return 0.0 if not np.isfinite(h) else float(h)

    for key, group in polygons.items():
        members = group["ways"]
        if all(w.elev == "tunnel" for w in members):
            continue  # tunnels: no mesh (A1.5 item 5)
        road_poly = group["roads"]
        ids = [w.id for w in members]
        if key[2] == "bridge":
            _bridge_mesh(sink, key, members, road_poly, group.get("walks"), ids)
            continue
        drape = _group_drape(members, terrain_at)
        verts, tris = _surface_tris(road_poly, drape)
        sink.add(f"road/{key[0]}/{key[1]}", "road", verts, tris, ids)
        walks = group.get("walks")
        if walks is not None and not walks.is_empty:
            wverts, wtris = _surface_tris(walks, drape)
            sink.add(f"sidewalk/{key[0]}/{key[1]}", "sidewalk", wverts, wtris, ids)

    for way in plazas:
        poly = Polygon(way.points)
        if not poly.is_valid:
            poly = poly.buffer(0)
        verts, tris = _surface_tris(poly, terrain_at)
        sink.add(f"plaza/{way.id}", "plaza", verts, tris, [way.id])

    for way in platforms:
        poly = Polygon(way.points) if way.points and way.points[0] == way.points[-1] \
            else LineString(way.points).buffer(2.5, cap_style=FLAT_CAPS)
        if not poly.is_valid:
            poly = poly.buffer(0)
        verts, tris = _surface_tris(poly, terrain_at)
        sink.add(f"platform/{way.id}", "platform", verts, tris, [way.id])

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
    radii = [way.width / 2 + max(way.sw) + 1.5 for way in members]
    tree = STRtree(lines)
    max_radius = max(radii, default=0.0)

    def drape(x, z):
        p = _pt(x, z)
        best, best_d = None, 1e18
        for i in sorted(tree.query(p, predicate="dwithin", distance=max_radius)):
            d = lines[i].distance(p)
            if d < best_d and d <= radii[i]:
                way = members[i]
                f = lines[i].project(p) / max(lines[i].length, 1e-6)
                idx = min(int(round(f * (len(way.profile) - 1))),
                          len(way.profile) - 1)
                best = float(way.profile[idx])
                best_d = d
        if best is not None:
            return best
        return terrain_at(x, z) if terrain_at is not None else fallback

    return drape


def _bridge_mesh(sink, key, members, deck_poly, walks, ids) -> None:
    drape = _group_drape(members)

    top, tris = _surface_tris(deck_poly, drape)
    bottom = top.copy()
    if len(top):
        bottom[:, 1] -= DECK_THICKNESS
    sink.add(f"bridge_deck_top/{key[0]}/{key[1]}", "bridge_deck", top, tris, ids,
             collider=True)
    flipped = tris[:, ::-1] if len(tris) else tris
    sink.add(f"bridge_deck_bottom/{key[0]}/{key[1]}", "bridge_deck", bottom,
             flipped, ids, collider=True)
    _deck_walls(sink, key, deck_poly, drape, ids)
    for way in members:
        _railing(sink, key, way, drape, ids)
    if walks is not None and not walks.is_empty:
        wverts, wtris = _surface_tris(walks, drape)
        sink.add(f"bridge_sidewalk/{key[0]}/{key[1]}", "sidewalk", wverts,
                 wtris, ids)


def _deck_walls(sink, key, deck_poly, drape, ids) -> None:
    geoms = deck_poly.geoms if isinstance(deck_poly, MultiPolygon) else [deck_poly]
    verts, tris = [], []
    for g in geoms:
        ring = _densify(list(g.exterior.coords)[:-1])
        for a, b in zip(ring, ring[1:]):
            ha, hb = drape(*a), drape(*b)
            base = len(verts)
            verts.extend([[a[0], ha, a[1]], [b[0], hb, b[1]],
                          [b[0], hb - DECK_THICKNESS, b[1]],
                          [a[0], ha - DECK_THICKNESS, a[1]]])
            tris.extend([[base, base + 1, base + 2],
                         [base, base + 2, base + 3]])
    sink.add(f"bridge_deck_wall/{key[0]}/{key[1]}", "bridge_deck",
             np.asarray(verts, np.float32), np.asarray(tris, np.uint32), ids)


def _line_parts(geom) -> list[list[tuple[float, float]]]:
    """Coord sequences of a (Multi)LineString."""
    if geom.is_empty:
        return []
    if isinstance(geom, MultiLineString):
        return [list(g.coords) for g in geom.geoms]
    return [list(geom.coords)]


def _railing(sink, key, way, drape, ids) -> None:
    line = LineString(way.xy)
    for side in (-1, 1):
        off = line.offset_curve(side * way.width / 2)
        verts, tris = [], []
        for part in _line_parts(off):
            ring = _densify(part)
            for a, b in zip(ring, ring[1:]):
                ha, hb = drape(*a), drape(*b)
                base = len(verts)
                verts.extend([[a[0], ha, a[1]], [b[0], hb, b[1]],
                              [b[0], hb + RAILING_HEIGHT, b[1]],
                              [a[0], ha + RAILING_HEIGHT, a[1]]])
                tris.extend([[base, base + 1, base + 2],
                             [base, base + 2, base + 3]])
        sink.add(f"railing/{key[0]}/{key[1]}/{side}", "railing",
                 np.asarray(verts, np.float32), np.asarray(tris, np.uint32),
                 ids)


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
    sink.add(f"pier/{way.id}", "pier", verts, tris, [way.id], collider=True)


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
