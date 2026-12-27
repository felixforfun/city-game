"""A1.7 buildings from CityGML: triangulation, winding, skirts, UVs, L2.

Reads the configured LoD2 source folder (adapter `lod2_manual`), converts
surface polygons to frame coordinates, triangulates each planar polygon with
earcut (holes supported), fixes winding (roofs ny > 0, ground ny < 0, walls
outward via a 5 cm nudge against the ground footprint), extends wall bottoms
1.5 m as skirts, computes wall/roof UVs and per-vertex attributes (_BID,
_STYLE, COLOR_0). Joins OSM footprints by IoU to inherit tags. Emits L0/L1
(full mesh) and L2 (simplified prism) geometry.

Outputs under build/work/buildings/: buildings.npz (verts0/tris0 + attributes
for the full mesh, verts2/tris2 for the simplified prisms), index.json (per
building: offsets, footprint WKT, tags, matched OSM id, chunk), qa.json.
"""

from __future__ import annotations

import json
from dataclasses import dataclass, field
from pathlib import Path

import mapbox_earcut as earcut
import numpy as np
from shapely.geometry import LineString, MultiPolygon, Point, Polygon
from shapely.ops import unary_union
from shapely.prepared import prep
from shapely.strtree import STRtree

SKIRT = 1.5               # wall bottoms extend this far below their base
SIMPLIFY_M = 1.0          # Douglas-Peucker for L2 footprints
IOU_JOIN = 0.5            # minimum overlap to inherit OSM tags
NUDGE = 0.05              # outward-normal test distance
MAX_TRIS_WARN = 2000
BRIDGE_BUFFER_M = 6.0      # corridor half-width for OSM bridge ways
BRIDGE_OVERLAP = 0.5       # LoD2 footprint mostly on a bridge = bridge structure

KIND = {"GroundSurface": "ground", "FloorSurface": "ground",
        "WallSurface": "wall", "InteriorWallSurface": "wall",
        "RoofSurface": "roof"}
KIND_ID = {"ground": 0, "wall": 1, "roof": 2}


@dataclass
class Surface:
    kind: str
    verts: np.ndarray                  # (n, 3)
    tris: np.ndarray                   # (m, 3) local indices
    normal: np.ndarray                 # polygon Newell normal (oriented)
    base_y: float
    uv0: np.ndarray = field(default=None)
    uv1: np.ndarray = field(default=None)


def _newell(verts: np.ndarray) -> np.ndarray:
    e1 = np.roll(verts, -1, axis=0) - verts
    e2 = np.roll(verts, -2, axis=0) - np.roll(verts, -1, axis=0)
    n = np.cross(e1, e2).sum(axis=0)
    norm = np.linalg.norm(n)
    return n / norm if norm > 1e-12 else np.array([0.0, 1.0, 0.0])


def _basis(normal: np.ndarray, verts: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    for i in range(len(verts) - 1):
        e = verts[i + 1] - verts[i]
        e = e - normal * e.dot(normal)
        if np.linalg.norm(e) > 1e-9:
            u = e / np.linalg.norm(e)
            return u, np.cross(normal, u)
    ref = np.array([1.0, 0.0, 0.0])
    if abs(normal.dot(ref)) > 0.9:
        ref = np.array([0.0, 0.0, 1.0])
    u = np.cross(normal, ref)
    return u / np.linalg.norm(u), np.cross(normal, u)


def _triangulate(outer: np.ndarray, inners: list[np.ndarray],
                 normal: np.ndarray) -> np.ndarray:
    """Triangulate one planar polygon with holes; local triangle indices."""
    u, w = _basis(normal, outer)
    verts2: list[list[float]] = []
    rings: list[int] = []
    for ring in (outer, *inners):
        verts2.extend([float(p.dot(u)), float(p.dot(w))] for p in ring)
        rings.append(len(verts2))
    if len(verts2) < 3:
        return np.zeros((0, 3), np.uint32)
    v2 = np.asarray(verts2, dtype=np.float32)
    r = np.asarray(rings, dtype=np.uint32)
    return earcut.triangulate_float32(v2, r).reshape(-1, 3).astype(np.uint32)


def _frame_ring(frame, ring: list[tuple[float, ...]]) -> np.ndarray:
    pts = [frame.to_frame(p[0], p[1], p[2] if len(p) > 2 else frame.h0)
           for p in ring]
    return np.asarray(pts, dtype=np.float64)


def _footprint_union(rings: list[tuple[np.ndarray, list]]) -> Polygon:
    """2D footprint (x, z) from frame-converted ground rings."""
    parts = []
    for outer, inners in rings:
        poly = Polygon([(q[0], q[2]) for q in outer],
                       [[(q[0], q[2]) for q in ring] for ring in inners])
        if not poly.is_empty:
            parts.append(poly if poly.is_valid else poly.buffer(0))
    if not parts:
        return Polygon()
    return unary_union(parts)


def _orient(surface: Surface, footprint: Polygon) -> None:
    """Flip polygons + triangles so the normal satisfies the kind's rule.

    Planar sources (CityGML with semantic surfaces) have one winding per
    surface; the whole-surface flip is enough. Real products also contain
    non-planar polygons (e.g. a whole multi-plane roof in one ring), where
    per-triangle normals disagree with the Newell normal — orient those
    triangle by triangle so every triangle matches the rule the QA checks.
    """
    if surface.kind == "roof":
        flip = surface.normal[1] < 0
    elif surface.kind == "ground":
        flip = surface.normal[1] > 0
    else:  # wall / other: outward via the nudged-centroid test
        c = surface.verts.mean(axis=0)
        nudged = c + surface.normal * NUDGE
        flip = footprint.covers(Point(float(nudged[0]), float(nudged[2])))
    if flip:
        surface.normal = -surface.normal
        surface.tris = surface.tris[:, ::-1] if len(surface.tris) else surface.tris
    _orient_triangles(surface, footprint)


def _orient_triangles(surface: Surface, footprint: Polygon) -> None:
    """Per-triangle winding fix for non-planar surfaces (real-data QA gate)."""
    if not len(surface.tris):
        return
    tv = surface.verts[surface.tris].astype(np.float64)
    n = np.cross(tv[:, 1] - tv[:, 0], tv[:, 2] - tv[:, 0])
    n /= np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-12)
    if surface.kind == "roof":
        bad = n[:, 1] < -1e-9
    elif surface.kind == "ground":
        bad = n[:, 1] > 1e-9
    else:
        from shapely.prepared import prep
        pp = prep(footprint)
        cent = tv.mean(axis=1)
        in_pos = np.array([pp.covers(Point(float(p[0]), float(p[2])))
                           for p in cent + n * NUDGE])
        in_neg = np.array([pp.covers(Point(float(p[0]), float(p[2])))
                           for p in cent - n * NUDGE])
        # flip only provably inward walls; both-sides-inside (dormer cheeks,
        # bay walls) are unclassifiable by the nudge test — leave them
        bad = in_pos & ~in_neg
    if bad.any():
        tris = surface.tris.copy()
        tris[bad] = tris[bad][:, ::-1]
        surface.tris = tris


def _skirt(surface: Surface) -> None:
    drop = np.abs(surface.verts[:, 1] - surface.base_y) < 1e-6
    surface.verts[drop, 1] -= SKIRT


def _uv_wall(surface: Surface) -> None:
    """u = horizontal distance along the wall, v = height above the base."""
    verts = surface.verts
    base_mask = np.abs(verts[:, 1] - (surface.base_y - SKIRT)) < 1e-6
    base_pts = verts[base_mask]
    if len(base_pts) < 2:                       # degenerate wall: horizontal
        base_pts = verts[:2]
    direction = base_pts[-1][[0, 2]] - base_pts[0][[0, 2]]
    length = float(np.linalg.norm(direction))
    if length < 1e-9:
        direction = np.array([1.0, 0.0])
    else:
        direction /= length
    u = (verts[:, [0, 2]] - base_pts[0][[0, 2]]).dot(direction)
    v = verts[:, 1] - surface.base_y
    surface.uv0 = np.column_stack([u, v]).astype(np.float32)
    height = float(surface.verts[:, 1].max() - surface.base_y)
    surface.uv1 = np.tile([length, height], (len(verts), 1)).astype(np.float32)


def _uv_planar(surface: Surface) -> None:
    u, w = _basis(surface.normal, surface.verts)
    rel = surface.verts - surface.verts[0]
    uv = np.column_stack([rel.dot(u), rel.dot(w)])
    surface.uv0 = uv.astype(np.float32)
    ext = uv.max(axis=0) - uv.min(axis=0)
    surface.uv1 = np.tile(ext, (len(uv), 1)).astype(np.float32)


def _build_surface(frame, poly, footprint: Polygon, kind: str) -> Surface | None:
    outer = _frame_ring(frame, poly.outer)
    inners = [_frame_ring(frame, ring) for ring in poly.inner]
    allv = np.vstack([outer, *inners]) if inners else outer
    normal = _newell(outer)
    tris = _triangulate(outer, inners, normal)
    if not len(tris):
        return None
    used = np.unique(tris)                      # earcut drops collinear points
    remap = np.full(len(allv), -1, dtype=np.int64)
    remap[used] = np.arange(len(used))
    verts, tris = allv[used], remap[tris]
    surface = Surface(kind, verts, tris, normal, float(verts[:, 1].min()))
    _orient(surface, footprint)
    if kind == "wall":
        _skirt(surface)
        _uv_wall(surface)
    else:
        _uv_planar(surface)
    return surface


ROOF_MIN_COVER = 0.70     # projected roof area / footprint area needed to keep
ROOF_MIN_NY = 0.08        # roof triangles flatter than this are vertical dupes
ROOF_BASE_TOL = 0.5       # flat roof dupes sit on the ground cap height
WALL_MAX_NY = 0.15        # non-vertical "wall" triangles are mislabelled roofs
BOUNDARY_TOL = 0.20       # vertical RoofSurface this close to footprint edge = wall
WALL_DUP_TOL = 0.05       # ... and this close to an existing wall = duplicate
ROOF_SHAPE_ALIAS = {"gambrel": "gabled", "double_saltbox": "gabled",
                    "saltbox": "gabled", "mansard": "hipped",
                    "gable": "gabled", "hip": "hipped"}
ROOF_SHAPES = {"flat", "gabled", "hipped", "pyramidal", "skillion"}


def _tri_frames(verts: np.ndarray, tris: np.ndarray):
    tv = verts[tris].astype(np.float64)
    n = np.cross(tv[:, 1] - tv[:, 0], tv[:, 2] - tv[:, 0])
    area = np.linalg.norm(n, axis=1) / 2
    nn = n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-12)
    return tv, nn, area


def _roof_surface(rings: list[np.ndarray], footprint: Polygon,
                  base_y: float) -> Surface | None:
    outer = rings[0]
    inners = rings[1:]
    normal = _newell(outer)
    tris = _triangulate(outer, inners, normal)
    if not len(tris):
        return None
    allv = np.vstack([outer, *inners]) if inners else outer
    used = np.unique(tris)
    remap = np.full(len(allv), -1, dtype=np.int64)
    remap[used] = np.arange(len(used))
    verts, tris = allv[used], remap[tris]
    s = Surface("roof", verts, tris, normal, base_y)
    _orient(s, footprint)
    _uv_planar(s)
    return s


def _replacement_roof(footprint: Polygon, eave_y: float, ridge_y: float,
                      shape: str) -> list[Surface]:
    """Clean procedural roof over the footprint OBB when LoD2 roof data is
    missing, vertical, base-level or covers too little of the footprint."""
    if footprint.is_empty or footprint.area <= 0:
        return []
    rect = footprint.minimum_rotated_rectangle
    if not isinstance(rect, Polygon) or rect.is_empty:
        return []
    corners = np.asarray(rect.exterior.coords)[:-1][:4]
    if len(corners) < 4:
        return []
    if footprint.area / max(rect.area, 1e-6) < 0.6 or shape == "flat" \
            or ridge_y - eave_y < 0.3:
        ring = np.asarray(footprint.exterior.coords)[:-1]
        rings = [np.column_stack([ring[:, 0],
                                  np.full(len(ring), ridge_y), ring[:, 1]])]
        out = _roof_surface(rings, footprint, eave_y)
        return [out] if out is not None else []
    d01 = float(np.linalg.norm(corners[1] - corners[0]))
    d12 = float(np.linalg.norm(corners[2] - corners[1]))
    if d12 > d01:
        corners = np.roll(corners, -1, axis=0)

    def P(i: int, y: float) -> np.ndarray:
        return np.array([corners[i][0], y, corners[i][1]])

    p0, p1, p2, p3 = (P(i, eave_y) for i in range(4))
    m03 = np.array([(p0[0] + p3[0]) / 2, ridge_y, (p0[2] + p3[2]) / 2])
    m12 = np.array([(p1[0] + p2[0]) / 2, ridge_y, (p1[2] + p2[2]) / 2])
    faces: list[np.ndarray] = []
    if shape == "pyramidal":
        apex = np.array([(p0[0] + p2[0]) / 2, ridge_y,
                         (p0[2] + p2[2]) / 2])
        faces = [np.array([p0, p1, apex]), np.array([p1, p2, apex]),
                 np.array([p2, p3, apex]), np.array([p3, p0, apex])]
    elif shape == "hipped":
        u = m12 - m03
        u = u / max(float(np.linalg.norm(u)), 1e-9)
        inset = float(np.linalg.norm(p1 - p0)) / 2 * u
        rs, re = m03 + inset, m12 - inset
        faces = [np.array([p0, p1, re, rs]), np.array([p2, p3, rs, re]),
                 np.array([p1, p2, re]), np.array([p3, p0, rs])]
    elif shape == "skillion":
        faces = [np.array([p0, p1, P(2, ridge_y), P(3, ridge_y)])]
    else:                                              # gabled
        faces = [np.array([p0, p1, m12, m03]),
                 np.array([p2, p3, m03, m12])]
    return [s for f in faces
            if (s := _roof_surface([f], footprint, eave_y)) is not None]


def _vertical_roof_is_wall(surface: Surface, footprint: Polygon,
                           wall_edges) -> bool:
    """True for a fully vertical RoofSurface that is really an exterior wall.

    Bavarian LoD2 mislabels some exterior walls as RoofSurface (for example
    the Mangturm west wall). Keep them only when they lie on the footprint
    boundary and existing walls do not already cover the same edge
    (duplicate RoofSurface artifacts stay dropped).
    """
    _tv, nn, area = _tri_frames(surface.verts, surface.tris)
    if not len(area) or np.any(np.abs(nn[:, 1]) > WALL_MAX_NY):
        return False
    if np.all(area <= 1e-4):
        return False
    boundary = footprint.boundary
    pts = surface.verts[:, [0, 2]]
    if any(boundary.distance(Point(float(x), float(z))) > BOUNDARY_TOL
           for x, z in pts):
        return False
    if wall_edges is not None:
        if all(wall_edges.distance(Point(float(x), float(z))) <= WALL_DUP_TOL
               for x, z in pts):
            return False
    return True


def sanitize_building_surfaces(surfaces: list[Surface], footprint: Polygon,
                               top_y: float, tags: dict,
                               defaults: dict) -> list[Surface]:
    """Remove LoD2 roof artifacts and replace under-covering roofs.

    Real Bavarian LoD2 contains RoofSurface duplicates of the ground cap and
    of wall faces, plus non-planar roof rings whose triangulation covers only
    a fraction of the footprint. Ground caps stay (kind 0; chunks drops
    them from render output) but malformed roofs become clean procedural
    gable/hip/pyramid roofs so no building renders roofless or with thin
    diagonal sheets. Vertical RoofSurfaces on the footprint boundary are
    mislabelled walls, not roof artifacts: convert them back to walls.
    """
    if not surfaces:
        return surfaces
    walls = [s for s in surfaces if s.kind == "wall"]
    wall_segments = []
    for s in walls:
        tv, nn, area = _tri_frames(s.verts, s.tris)
        for tri, nrm, a in zip(tv, nn, area):
            # only real vertical walls count; sloped mislabelled wall
            # surfaces (pyramid roof faces) must not mask missing walls
            if abs(float(nrm[1])) > WALL_MAX_NY or a <= 1e-4:
                continue
            ring = tri[:, [0, 2]]
            wall_segments.append(LineString(np.vstack([ring, ring[:1]])))
    wall_edges = unary_union(wall_segments) if wall_segments else None
    for s in surfaces:
        if s.kind == "roof" and _vertical_roof_is_wall(s, footprint, wall_edges):
            s.kind = "wall"
            _orient(s, footprint)
            _skirt(s)
            _uv_wall(s)
    grounds = [s for s in surfaces if s.kind == "ground"]
    base_y = min((float(s.verts[:, 1].min()) for s in grounds),
                 default=min(float(s.verts[:, 1].min()) for s in surfaces))
    clean: list[Surface] = []
    proj_area = 0.0
    roof_min: float | None = None
    roof_max: float | None = None
    for s in surfaces:
        if s.kind == "wall":
            tv, nn, area = _tri_frames(s.verts, s.tris)
            bad = (np.abs(nn[:, 1]) > WALL_MAX_NY) & (area > 1.0)
            if bad.any():
                keep = ~bad
                if not keep.any():
                    continue
                s.tris = s.tris[keep]
            clean.append(s)
        elif s.kind == "roof":
            tv, nn, area = _tri_frames(s.verts, s.tris)
            keep = ((nn[:, 1] > ROOF_MIN_NY)
                    & (tv[:, :, 1].max(axis=1) > base_y + ROOF_BASE_TOL)
                    & (area > 1e-4))
            if not keep.any():
                continue
            s.tris = s.tris[keep]
            tvk = tv[keep]
            e1 = tvk[:, 1][:, [0, 2]] - tvk[:, 0][:, [0, 2]]
            e2 = tvk[:, 2][:, [0, 2]] - tvk[:, 0][:, [0, 2]]
            proj_area += float(np.abs(e1[:, 0] * e2[:, 1]
                                      - e1[:, 1] * e2[:, 0]).sum() / 2)
            ymin = float(tvk[:, :, 1].min())
            ymax = float(tvk[:, :, 1].max())
            roof_min = ymin if roof_min is None else min(roof_min, ymin)
            roof_max = ymax if roof_max is None else max(roof_max, ymax)
            clean.append(s)
        else:
            clean.append(s)
    fp_area = float(footprint.area)
    if fp_area > 0 and proj_area >= ROOF_MIN_COVER * fp_area:
        return clean
    clean = [s for s in clean if s.kind != "roof"]
    shape = str(tags.get("roof:shape")
                or defaults.get("shape") or "gabled").lower()
    shape = ROOF_SHAPE_ALIAS.get(shape, shape)
    if shape not in ROOF_SHAPES:
        shape = "gabled"
    if roof_min is not None and roof_max is not None \
            and roof_max - roof_min > 0.4:
        eave = max(base_y + 0.5, min(roof_min, top_y - 0.3))
    else:
        eave = base_y + 0.62 * (top_y - base_y)
    if top_y - eave < 0.4:
        shape, eave = "flat", top_y
    clean.extend(_replacement_roof(footprint, eave, top_y, shape))
    return clean


def _prism(footprint: Polygon, base_y: float, top_y: float) -> tuple:
    """L2: simplified footprint extruded into a closed prism."""
    simple = footprint.simplify(SIMPLIFY_M)
    if not simple.is_valid or simple.is_empty:
        simple = footprint.buffer(0)
    geoms = simple.geoms if isinstance(simple, MultiPolygon) else [simple]
    verts: list[list[float]] = []
    tris: list[np.ndarray] = []
    for g in geoms:
        base = len(verts)
        n_r = 0
        for ring in (g.exterior, *g.interiors):
            pts = np.asarray(ring.coords)[:-1]
            n_r += len(pts)
            for x, z in pts:
                verts.append([float(x), base_y, float(z)])
                verts.append([float(x), top_y, float(z)])
        coords = np.array([[verts[base + 2 * k][0], verts[base + 2 * k][2]]
                           for k in range(n_r)], dtype=np.float32)
        cum = np.cumsum([len(np.asarray(r.coords)) - 1
                         for r in (g.exterior, *g.interiors)])
        t = earcut.triangulate_float32(coords, cum.astype(np.uint32)) \
            .reshape(-1, 3).astype(np.int64)
        bottom, top = t * 2 + base, t * 2 + base + 1
        for cap, want_up in ((bottom, False), (top, True)):
            if len(cap):
                p = np.array([verts[i] for i in cap[0]])
                ny = float(np.cross(p[1] - p[0], p[2] - p[0])[1])
                tris.append(cap[:, ::-1] if (ny > 0) == want_up else cap)
        start = base
        for ri, ring in enumerate((g.exterior, *g.interiors)):
            pts = np.asarray(ring.coords)[:-1]
            n = len(pts)
            # Outward from the solid: for a CCW ring the solid is to the
            # left of the edge, so outward is right (dz, -dx); for a CW
            # ring it is the opposite. Hole rings are the reverse of the
            # ring interior, so they flip the sign again. Using the
            # centroid instead misoriented concave walls and courtyard
            # holes (the see-through facade bug).
            area2 = float(np.sum(pts[:, 0] * np.roll(pts[:, 1], -1)
                                 - np.roll(pts[:, 0], -1) * pts[:, 1]))
            sign = (1.0 if area2 > 0 else -1.0) * (1.0 if ri == 0 else -1.0)
            for k in range(n):
                a = start + 2 * k
                b = start + 2 * ((k + 1) % n)
                p0, p1, p2 = (np.array(verts[a]), np.array(verts[b]),
                              np.array(verts[b + 1]))
                nrm = np.cross(p1 - p0, p2 - p0)
                out = np.array([sign * (p1[2] - p0[2]), 0.0,
                                -sign * (p1[0] - p0[0])])
                if float(np.dot(nrm, out)) < 0:
                    tris.append(np.array([[a, b + 1, b], [a, a + 1, b + 1]],
                                         dtype=np.int64))
                else:
                    tris.append(np.array([[a, b, b + 1], [a, b + 1, a + 1]],
                                         dtype=np.int64))
            start += 2 * n
    arr_v = np.asarray(verts, dtype=np.float32)
    arr_t = (np.concatenate(tris) if tris
             else np.zeros((0, 3), np.uint32)).astype(np.uint32)
    return arr_v, arr_t


def _signed_volume(verts: np.ndarray, tris: np.ndarray) -> float:
    if not len(tris):
        return 0.0
    v = verts[tris].astype(np.float64)
    return float(np.einsum("ij,ij->i", v[:, 0],
                           np.cross(v[:, 1], v[:, 2])).sum() / 6.0)


def _identity(city, tags: dict, bid: int) -> tuple[float, np.ndarray]:
    """_STYLE index + COLOR_0 tint from content/identity.json when present."""
    from .identity import assign_identity
    return assign_identity(city, tags, bid)


def _landmark_replace(city) -> tuple[dict[str, str], set[str]]:
    """(gml id -> landmark id, osm ids) for buildings landmark kits replace."""
    path = city.dir / "content" / "landmarks.json"
    out: dict[str, str] = {}
    osm_ids: set[str] = set()
    if not path.is_file():
        return out, osm_ids
    data = json.loads(path.read_text())
    for lm in data.get("landmarks", []):
        strategy = str((lm.get("model") or {}).get("strategy", ""))
        if "replace" in strategy or strategy == "external_glb":
            for gml_id in lm.get("lod2_ids", []) or []:
                out[gml_id] = lm["id"]
            ref = (lm.get("ref") or {}).get("osm")
            if ref:
                osm_ids.add(ref)
            for osm_id in lm.get("replaced_osm_ids", []) or []:
                if isinstance(osm_id, str):
                    osm_ids.add(osm_id)
    return out, osm_ids


def _bridge_corridor(layers):
    """Union of OSM road/rail bridge corridors (A1.7 data quirk).

    The Bavarian LoD2 dataset contains some bridges (for example a road
    bridge over rail) as low building solids with the bridge deck footprint.
    Rendering them as buildings puts facade windows over the bridge and a
    solid collider blocks the road, so these records are dropped in favour
    of the A1.5 bridge road mesh.
    """
    parts = []
    for rec in (*layers.highways, *layers.railways):
        tags = rec.get("tags") or {}
        if tags.get("bridge") in (None, "no"):
            continue
        pts = rec.get("points") or []
        if len(pts) >= 2:
            parts.append(LineString(pts).buffer(BRIDGE_BUFFER_M))
    return unary_union(parts) if parts else None


def _mostly_on_bridge(footprint, corridor) -> bool:
    if corridor is None or footprint.is_empty or footprint.area <= 0:
        return False
    if not corridor.intersects(footprint):
        return False
    return footprint.intersection(corridor).area / footprint.area >= BRIDGE_OVERLAP


def run_buildings(city, area, work_dir: Path) -> dict:
    from ..frame import Frame
    from ..sources.lod2_citygml import read_lod2
    from .buildings_osm import _qa_surfaces, run_osm_pass
    from .inputs import load_layers

    frame = Frame(city["frame"])
    out_dir = work_dir / "buildings"
    out_dir.mkdir(parents=True, exist_ok=True)
    cfg = city["sources"].get("buildings", {})
    folder = city.dir / (cfg.get("params") or {}).get("folder", "")
    gml_files = sorted(folder.glob("*.gml")) if folder.is_dir() else []
    if not gml_files:
        raise RuntimeError(f"buildings: no LoD2 .gml files in {folder}")

    layers = load_layers(city, frame, clip=area.polygon)
    osm_polys, osm_metas = [], []
    for rec in layers.buildings:
        poly = Polygon(rec["points"]).buffer(0)
        if not poly.is_empty:
            osm_polys.append(poly)
            osm_metas.append(rec)
    tree = STRtree(osm_polys) if osm_polys else None
    replace, landmark_osm = _landmark_replace(city)
    bridge_corridor = _bridge_corridor(layers)
    lod2_polys: list[Polygon] = []
    roof_defaults = city.get("defaults", {}).get("roof", {})

    verts0, tris0, norm0, uv0a, uv1a = [], [], [], [], []
    vertsb, trisb = [], []
    color0, style0, bid0 = [], [], []
    kind0 = []
    colorb, styleb, bidb = [], [], []
    index: list[dict] = []
    bid = 0
    volume_ok = tri_total = tri_ok_total = matched = skipped = 0
    skipped_bridge = 0
    warnings: list[str] = []
    for gml in gml_files:
        for rec in read_lod2(gml):
            grounds = [p for p in rec.polygons if KIND.get(p.kind) == "ground"]
            footprint = _footprint_union(
                [(_frame_ring(frame, p.outer),
                  [_frame_ring(frame, r) for r in p.inner]) for p in grounds])
            if footprint.is_empty:
                continue
            if rec.gml_id in replace:
                skipped += 1
                index.append({"bid": None, "id": rec.gml_id,
                              "height_m": rec.height_m,
                              "replaced_by": replace[rec.gml_id]})
                continue
            if _mostly_on_bridge(footprint, bridge_corridor):
                skipped_bridge += 1
                index.append({"bid": None, "id": rec.gml_id,
                              "height_m": rec.height_m,
                              "skipped": "bridge_structure"})
                continue
            lod2_polys.append(footprint)
            osm_tags: dict = {}
            osm_id = None
            if tree is not None:
                for i in tree.query(footprint):
                    other = osm_polys[i]
                    inter = footprint.intersection(other).area
                    union = footprint.union(other).area
                    iou = inter / union if union > 0 else 0.0
                    if iou > IOU_JOIN:
                        osm_id = osm_metas[i]["id"]
                        osm_tags = dict(osm_metas[i]["tags"])
                        matched += 1
                        break
            surfaces: list[Surface] = []
            for p in rec.polygons:
                kind = KIND.get(p.kind)
                if kind is None:
                    continue  # ClosureSurface & friends
                s = _build_surface(frame, p, footprint, kind)
                if s is not None:
                    surfaces.append(s)
            if not surfaces:
                continue
            top_y = max(float(s.verts[:, 1].max()) for s in surfaces)
            surfaces = sanitize_building_surfaces(
                surfaces, footprint, top_y, osm_tags, roof_defaults)
            if not surfaces:
                continue
            style, tint = _identity(city, osm_tags, bid)
            i0 = sum(len(a) for a in verts0)
            it0 = sum(len(a) for a in tris0)
            nv = nt = 0
            offsets = []
            for s in surfaces:
                offsets.append(nv)
                nv_s = len(s.verts)
                verts0.append(s.verts.astype(np.float32))
                tris0.append(s.tris + i0 + nv)
                norm0.append(np.tile(s.normal, (nv_s, 1)).astype(np.float32))
                uv0a.append(s.uv0)
                uv1a.append(s.uv1)
                color0.append(np.tile(tint, (nv_s, 1)))
                style0.append(np.full(nv_s, style, np.float32))
                bid0.append(np.full(nv_s, float(bid), np.float32))
                kind0.append(np.full(nv_s, KIND_ID[s.kind], np.float32))
                nv += nv_s
                nt += len(s.tris)
            tri_ok, tri_n, volume = _qa_surfaces(surfaces, footprint)
            tri_total += tri_n
            tri_ok_total += tri_ok
            ground_ys = [float(s.verts[:, 1].min()) for s in surfaces
                         if s.kind != "wall"]
            base_y = min(ground_ys) if ground_ys else \
                min(float(s.verts[:, 1].min()) for s in surfaces)
            roof_ys = [float(s.verts[:, 1].mean()) for s in surfaces
                       if s.kind == "roof"]
            roof_y = float(np.mean(roof_ys)) if roof_ys else \
                base_y + (rec.height_m or 5.0)
            volume_ok += int(volume > 0)
            if nt > MAX_TRIS_WARN:
                warnings.append(f"{rec.gml_id}: {nt} triangles (> {MAX_TRIS_WARN})")
            lv, lt = _prism(footprint, base_y, roof_y)
            j0 = sum(len(a) for a in vertsb)
            jt2 = sum(len(a) for a in trisb)
            vertsb.append(lv)
            trisb.append(lt + j0)
            colorb.append(np.tile(tint, (len(lv), 1)))
            styleb.append(np.full(len(lv), style, np.float32))
            bidb.append(np.full(len(lv), float(bid), np.float32))
            index.append({
                "bid": bid, "id": rec.gml_id, "height_m": rec.height_m,
                "chunk": frame.chunk_of(footprint.centroid.x, footprint.centroid.y),
                "matched": osm_id, "tags": osm_tags,
                "footprint": footprint.wkt, "base_y": round(base_y, 3),
                "roof_y": round(roof_y, 3), "volume": round(volume, 2),
                "l0": {"i0": i0, "it0": it0, "nverts": nv, "ntris": nt},
                "l2": {"i0": j0, "it2": jt2, "nverts": len(lv), "ntris": int(len(lt))},
                "centroid": [round(footprint.centroid.x, 2),
                             round(footprint.centroid.y, 2)],
            })
            bid += 1
    np.savez_compressed(
        out_dir / "buildings.npz",
        verts0=np.concatenate(verts0) if verts0 else np.zeros((0, 3), np.float32),
        tris0=(np.concatenate(tris0) if tris0 else np.zeros((0, 3), np.uint32)),
        norm0=np.concatenate(norm0) if norm0 else np.zeros((0, 3), np.float32),
        uv0=np.concatenate(uv0a) if uv0a else np.zeros((0, 2), np.float32),
        uv1=np.concatenate(uv1a) if uv1a else np.zeros((0, 2), np.float32),
        color0=np.concatenate(color0) if color0 else np.zeros((0, 4), np.float32),
        style0=np.concatenate(style0) if style0 else np.zeros((0,), np.float32),
        bid0=np.concatenate(bid0) if bid0 else np.zeros((0,), np.float32),
        kind0=np.concatenate(kind0) if kind0 else np.zeros((0,), np.float32),
        verts2=np.concatenate(vertsb) if vertsb else np.zeros((0, 3), np.float32),
        tris2=(np.concatenate(trisb) if trisb else np.zeros((0, 3), np.uint32)),
        color2=np.concatenate(colorb) if colorb else np.zeros((0, 4), np.float32),
        style2=np.concatenate(styleb) if styleb else np.zeros((0,), np.float32),
        bid2=np.concatenate(bidb) if bidb else np.zeros((0,), np.float32))
    (out_dir / "index.json").write_text(json.dumps(index, indent=1))
    qa = {"buildings": bid, "skipped_replaced": skipped,
          "skipped_bridge": skipped_bridge, "matched_osm": matched,
          "outward_ratio": round(tri_ok_total / tri_total, 4)
          if tri_total else 1.0,
          "volume_ok": volume_ok, "tris": tri_total, "warnings": warnings}
    if layers.buildings or layers.building_parts:
        qa.update(run_osm_pass(city, frame, layers, work_dir,
                               set(landmark_osm), bid, roof_defaults,
                               lod2_polys))
    (out_dir / "qa.json").write_text(json.dumps(qa, indent=1))
    return qa
