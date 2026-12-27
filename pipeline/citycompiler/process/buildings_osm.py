"""A1.8 buildings from OSM: fallback extrusion for footprints without LoD2.

Builds meshes for OSM building footprints that no LoD2 building covered and
for `building:part` ways (which replace their parent outline). A footprint
counts as covered when its IoU with a LoD2 footprint is >= 0.3 or at least
half of the OSM footprint lies inside a LoD2 footprint — the second rule
prevents small OSM footprints inside a large LoD2 building (e.g. station
rooms inside the station hall) from being extruded as duplicates. Height =
`height` tag > `building:levels` x 3.0 > default by building type. Roofs
from `roof:shape` (gabled/hipped/pyramidal/skillion/dome/onion, gambrel ->
gabled) with `roof:height` / `roof:angle` or the city `defaults.roof`;
geometry from the oriented bounding box when rectangularity >= 0.85,
otherwise flat (pyramidal for near-squares). Same surface conventions as
A1.7: outward winding, -1.5 m wall skirts, wall UVs (u along wall, v
height; TEXCOORD_1 = length/height), _BID/_STYLE/COLOR_0.

Base heights are sampled from the final terrain bins (build/chunks), so
buildings sit on the compiled ground. Writes buildings_osm.npz +
index_osm.json next to the A1.7 outputs; QA counters are returned to the
caller for the shared qa.json.
"""

from __future__ import annotations

import json
import math
from pathlib import Path

import numpy as np
from shapely.geometry import Point, Polygon
from shapely.prepared import prep

from .buildings import (KIND_ID, MAX_TRIS_WARN, NUDGE, SKIRT, Surface,
                        _newell, _orient, _prism, _signed_volume, _skirt,
                        _triangulate, _uv_planar, _uv_wall)

RECT_T = 0.85             # rectangularity above which the OBB drives geometry
NEAR_SQUARE = 1.15        # aspect ratio under which a shape counts as square
COVERED_IOU = 0.30        # LoD2 footprint overlap matching the old IoU rule
COVERED_AREA_FRAC = 0.50  # share of an OSM footprint inside LoD2 => duplicate
TYPE_HEIGHT = {"house": 7.0, "apartments": 14.0, "retail": 10.0,
               "commercial": 10.0, "office": 10.0, "garage": 3.0,
               "garages": 3.0, "shed": 2.5, "hut": 2.5, "church": 18.0,
               "cathedral": 18.0}
SHAPES = {"flat", "gabled", "hipped", "pyramidal", "skillion", "dome",
          "onion", "gambrel"}


def _f(tags: dict, key: str) -> float | None:
    try:
        return float(tags[key])
    except (KeyError, ValueError, TypeError):
        # TypeError: callers may pass tags.get(key) as an explicit None
        # (real OSM data has no roof:height on most buildings; R-13)
        return None


def resolve_height(tags: dict, kind: str) -> float:
    """Wall height (eave) from height tag > levels x 3 > default by type."""
    h = _f(tags, "height")
    if h is not None:
        return h
    levels = _f(tags, "building:levels")
    if levels is not None:
        return levels * 3.0
    return TYPE_HEIGHT.get(kind, TYPE_HEIGHT["house"])


def resolve_roof(tags: dict, defaults: dict, half_span: float) -> tuple[str, float]:
    """(shape, roof height) from tags, falling back to city defaults."""
    shape = tags.get("roof:shape", defaults.get("shape", "gabled")).lower()
    if shape == "gambrel":
        shape = "gabled"
    if shape not in SHAPES:
        shape = "gabled"
    if shape == "flat":
        return shape, 0.0
    rh = _f(tags, "roof:height")
    if rh is None:
        angle = _f(tags, "roof:angle")
        if angle is None:
            angle = float(defaults.get("angle_deg", 40.0))
        rh = math.tan(math.radians(angle)) * half_span
    return shape, max(rh, 0.5)


def final_height(chunk_root: Path, x: float, z: float, chunk_size: float) -> float:
    """Terrain height at (x, z) from the compiled chunk bins (0.0 if absent)."""
    ix, iz = int(x // chunk_size), int(z // chunk_size)
    d = chunk_root / f"c_{ix}_{iz}"
    meta_p, bin_p = d / "meta.json", d / "terrain.bin"
    if not (meta_p.is_file() and bin_p.is_file()):
        return 0.0
    meta = json.loads(meta_p.read_text())["terrain"]
    n, step = meta["n"], meta["step"]
    grid = np.frombuffer(bin_p.read_bytes(), "<u2").reshape(n + 1, n + 1)
    j = int(np.clip(round((x - ix * chunk_size) / step), 0, n))
    k = int(np.clip(round((z - iz * chunk_size) / step), 0, n))
    return meta["min"] + float(grid[k, j]) * meta["scale"]


def _surface(outer: np.ndarray, inners: list[np.ndarray], kind: str,
             footprint: Polygon) -> Surface | None:
    """Surface from 3D frame-coordinate rings using the A1.7 conventions."""
    normal = _newell(outer)
    tris = _triangulate(outer, inners, normal)
    if not len(tris):
        return None
    allv = np.vstack([outer, *inners]) if inners else outer
    used = np.unique(tris)
    remap = np.full(len(allv), -1, dtype=np.int64)
    remap[used] = np.arange(len(used))
    verts, tris = allv[used], remap[tris]
    s = Surface(kind, verts, tris, normal, float(verts[:, 1].min()))
    _orient(s, footprint)
    if kind == "wall":
        _skirt(s)
        _uv_wall(s)
    else:
        _uv_planar(s)
    return s


def _walls(rings: list[np.ndarray], base_y: float, top_y: float,
           footprint: Polygon) -> list[Surface]:
    out = []
    for ring in rings:
        n = len(ring)
        for k in range(n):
            p, q = ring[k], ring[(k + 1) % n]
            quad = np.array([[p[0], base_y, p[1]], [q[0], base_y, q[1]],
                             [q[0], top_y, q[1]], [p[0], top_y, p[1]]])
            s = _surface(quad, [], "wall", footprint)
            if s is not None:
                out.append(s)
    return out


def _cap(rings: list[np.ndarray], y: float, kind: str,
         footprint: Polygon) -> Surface | None:
    rings3 = [np.column_stack([r[:, 0], np.full(len(r), y), r[:, 1]])
              for r in rings]
    if not rings3:
        return None
    return _surface(rings3[0], rings3[1:], kind, footprint)


def _obb(poly: Polygon) -> tuple[np.ndarray, float, float]:
    """OBB corners (ring order) + (length, width) of its axes."""
    rect = poly.minimum_rotated_rectangle
    if isinstance(rect, Polygon):
        corners = np.asarray(rect.exterior.coords)[:-1]
    else:                                    # degenerate: line or point
        corners = np.asarray(poly.exterior.coords)[:-1][:4]
        if len(corners) < 4:
            corners = np.tile(corners[0], (4, 1))
    d01 = np.linalg.norm(corners[1] - corners[0])
    d12 = np.linalg.norm(corners[2] - corners[1])
    long_side, short_side = (d01, d12) if d01 >= d12 else (d12, d01)
    if d12 > d01:                            # rotate ring so p0->p1 is long
        corners = np.roll(corners, -1, axis=0)
    return corners, float(long_side), float(max(short_side, 1e-6))


def _roof_surfaces(shape: str, corners: np.ndarray, eave_y: float,
                   ridge_y: float, footprint: Polygon) -> list[Surface]:
    """Roof faces over the OBB corners (p0->p1 is the long axis)."""
    def P(x: float, z: float, y: float) -> np.ndarray:
        return np.array([x, y, z])

    p0 = P(corners[0][0], corners[0][1], eave_y)
    p1 = P(corners[1][0], corners[1][1], eave_y)
    p2 = P(corners[2][0], corners[2][1], eave_y)
    p3 = P(corners[3][0], corners[3][1], eave_y)
    m03 = P((p0[0] + p3[0]) / 2, (p0[2] + p3[2]) / 2, ridge_y)
    m12 = P((p1[0] + p2[0]) / 2, (p1[2] + p2[2]) / 2, ridge_y)
    out: list[Surface] = []
    faces: list[np.ndarray] = []
    if shape == "gabled":
        faces = [np.array([p0, p1, m12, m03]), np.array([p2, p3, m03, m12])]
    elif shape == "hipped":
        u = m12 - m03
        u = u / np.linalg.norm(u)
        inset = float(np.linalg.norm(p1 - p0)) / 2 * u
        rs, re = m03 + inset, m12 - inset
        faces = [np.array([p0, p1, re, rs]), np.array([p2, p3, rs, re]),
                 np.array([p1, p2, re]), np.array([p3, p0, rs])]
    elif shape == "pyramidal":
        apex = P((p0[0] + p2[0]) / 2, (p0[2] + p2[2]) / 2, ridge_y)
        faces = [np.array([p0, p1, apex]), np.array([p1, p2, apex]),
                 np.array([p2, p3, apex]), np.array([p3, p0, apex])]
    elif shape == "skillion":
        faces = [np.array([p0, p1, P(p2[0], p2[2], ridge_y),
                           P(p3[0], p3[2], ridge_y)])]
    else:                                            # dome / onion: lathe
        c = np.array([(p0[0] + p2[0]) / 2, (p0[2] + p2[2]) / 2])
        a = float(np.linalg.norm(p1 - p0)) / 2       # half length
        b = float(np.linalg.norm(p2 - p1)) / 2       # half width
        if shape == "dome":
            fh = np.linspace(0.0, 1.0, 7) ** 0.5
            fr = np.sqrt(np.maximum(1.0 - fh**2, 0.0))
            fr[0] = 1.0
        else:                                        # onion profile
            fh = np.array([0.0, 0.15, 0.5, 0.8, 0.95, 1.0])
            fr = np.array([1.0, 0.85, 1.0, 0.55, 0.18, 0.0])
        prev = None
        for fh_v, fr_v in zip(fh, fr):
            y = eave_y + (ridge_y - eave_y) * float(fh_v)
            ring = np.column_stack([
                c[0] + fr_v * a * np.cos(np.linspace(0, 2 * np.pi, 17)),
                c[1] + fr_v * b * np.sin(np.linspace(0, 2 * np.pi, 17))])
            if prev is not None:
                for k in range(len(ring) - 1):
                    faces.append(np.array([prev[k], prev[k + 1],
                                           P(ring[k + 1][0], ring[k + 1][1], y),
                                           P(ring[k][0], ring[k][1], y)]))
            prev = ring
    for f in faces:
        s = _surface(f, [], "roof", footprint)
        if s is not None:
            out.append(s)
    return out


def _prism_surfaces(mesh_poly: Polygon, base_y: float, wall_y: float,
                    roof: str, ridge_y: float, corners: np.ndarray | None
                    ) -> list[Surface]:
    """Ground cap + walls (+ flat top, or shaped roof over the OBB)."""
    rings = [np.asarray(mesh_poly.exterior.coords)[:-1]]
    rings += [np.asarray(r.coords)[:-1] for r in mesh_poly.interiors]
    surfaces = [_cap(rings, base_y, "ground", mesh_poly)]
    surfaces += _walls(rings, base_y, wall_y, mesh_poly)
    if roof == "flat":
        surfaces.append(_cap(rings, wall_y, "roof", mesh_poly))
    elif corners is not None:
        surfaces += _roof_surfaces(roof, corners, wall_y, ridge_y, mesh_poly)
    return [s for s in surfaces if s is not None]


def build_osm_building(rec: dict, defaults: dict, base_y: float
                       ) -> tuple[list[Surface], Polygon, dict] | None:
    """(surfaces, mesh footprint, meta) for one OSM footprint in frame coords."""
    poly = Polygon(rec["points"]).buffer(0)
    if poly.is_empty or poly.area < 0.5:
        return None
    tags = rec["tags"]
    kind = tags.get("building", "yes")
    corners, length, width = _obb(poly)
    rectangularity = poly.area / (length * width)
    use_obb = rectangularity >= RECT_T and len(poly.interiors) == 0
    mesh_poly = Polygon(corners) if use_obb else poly
    wall_y = resolve_height(tags, kind)
    shape = tags.get("roof:shape", defaults.get("shape", "gabled")).lower()
    shape = {"gambrel": "gabled"}.get(shape, shape)
    if shape not in SHAPES:
        shape = "gabled"
    if shape != "flat" and not use_obb:
        shape = "pyramidal" if length / width <= NEAR_SQUARE else "flat"
    if shape == "flat":
        ridge_y = wall_y
    else:
        _, rh = resolve_roof({"roof:height": tags.get("roof:height"),
                              "roof:angle": tags.get("roof:angle")},
                             defaults, width / 2)
        ridge_y = wall_y + rh
    surfaces = _prism_surfaces(mesh_poly, base_y, wall_y, shape, ridge_y,
                               corners if use_obb and shape != "flat" else None)
    meta = {"wall_y": round(wall_y, 2), "roof_y": round(ridge_y, 2),
            "shape": shape, "rect": round(rectangularity, 3)}
    return surfaces, mesh_poly, meta


def _qa_surfaces(surfaces: list, footprint: Polygon) -> tuple[int, int, float]:
    """(outward_tris, total_tris, signed_volume) for one building's surfaces.

    Winding rules: roof +ny, ground -ny, walls outward (5 cm nudge must land
    outside the footprint). Volume uses the concatenated, offset meshes.

    Wall rule (R-13, real LoD2): a wall ABOVE the ground floor (dormer cheek,
    bay window) can nudge inside the 2D footprint in BOTH directions — the
    card's 5 cm test cannot classify it. Those count as neither good nor bad
    (excluded from the ratio); only provably inward triangles are bad.
    """
    foot_p = prep(footprint)
    ok = total = 0
    vol_v, vol_t = [], []
    off = 0
    for s in surfaces:
        tv = s.verts[s.tris].astype(np.float64)
        if len(tv):
            n = np.cross(tv[:, 1] - tv[:, 0], tv[:, 2] - tv[:, 0])
            n /= np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-12)
            if s.kind == "roof":
                good = n[:, 1] > 0
                total += len(good)
                ok += int(good.sum())
            elif s.kind == "ground":
                good = n[:, 1] < 0
                total += len(good)
                ok += int(good.sum())
            else:
                cent = tv.mean(axis=1)
                in_pos = np.array([foot_p.covers(Point(float(p[0]), float(p[2])))
                                   for p in cent + n * NUDGE])
                in_neg = np.array([foot_p.covers(Point(float(p[0]), float(p[2])))
                                   for p in cent - n * NUDGE])
                bad = in_pos & ~in_neg          # provably inward
                ok += int((~in_pos & ~bad).sum())
                total += int((~(in_pos & in_neg)).sum())
        vol_v.append(s.verts)
        vol_t.append(s.tris + off)
        off += len(s.verts)
    v = np.concatenate(vol_v) if vol_v else np.zeros((0, 3), np.float64)
    t = np.concatenate(vol_t) if vol_t else np.zeros((0, 3), np.int64)
    return ok, total, _signed_volume(v, t)


def covered_by_lod2(poly: Polygon, tree, polygons: list[Polygon]) -> bool:
    """True when LoD2 already represents this footprint.

    IoU >= 0.3 catches footprints matching a LoD2 building. A smaller
    footprint fully (or mostly) inside a large LoD2 footprint has low IoU
    (small area / huge union), so also test the share of the OSM footprint
    covered by LoD2; intersections are summed across LoD2 candidates.
    """
    if tree is None or poly.is_empty or poly.area <= 0:
        return False
    inter = 0.0
    for i in tree.query(poly):
        other = polygons[i]
        if other.is_empty or other.area <= 0 or not poly.intersects(other):
            continue
        ia = poly.intersection(other).area
        if ia <= 0:
            continue
        union = poly.area + other.area - ia
        if union > 0 and ia / union >= COVERED_IOU:
            return True
        inter += ia
    return min(1.0, inter / poly.area) >= COVERED_AREA_FRAC


def run_osm_pass(city, frame, layers, work_dir: Path,
                 skip_ids: set[str], bid0: int, defaults: dict,
                 lod2_polys: list[Polygon] | None = None) -> dict:
    """A1.8: extrude OSM buildings without a LoD2 match.

    building:part ways replace their parent outline, and both outlines and
    parts largely covered by LoD2 are skipped as duplicates. Writes
    buildings_osm.npz + index_osm.json; returns QA counters for qa.json.
    """
    from shapely.strtree import STRtree

    out_dir = work_dir / "buildings"
    out_dir.mkdir(parents=True, exist_ok=True)
    chunk_size = frame.chunk_size
    chunk_root = work_dir.parent / "chunks"

    parts = [Polygon(r["points"]).buffer(0) for r in layers.building_parts]
    tree = STRtree(parts) if parts else None
    lod2_polys = lod2_polys or []
    lod2_tree = STRtree(lod2_polys) if lod2_polys else None

    verts, tris, norms, uv0s, uv1s = [], [], [], [], []
    colors, styles, bids, kinds = [], [], [], []
    verts2, tris2, colors2, styles2, bids2 = [], [], [], [], []
    index: list[dict] = []
    bid = bid0
    ok_total = tri_total = volume_ok = 0
    warnings: list[str] = []

    def emit(rec_id: str, tags: dict, built, source: str) -> None:
        nonlocal bid, ok_total, tri_total, volume_ok
        surfaces, mesh_poly, meta = built
        cent = mesh_poly.centroid
        base_y = final_height(chunk_root, cent.x, cent.y, chunk_size)
        for s in surfaces:                       # shift onto the terrain
            s.verts[:, 1] += base_y
        from .identity import assign_identity
        style, tint = assign_identity(city, tags, bid)
        i0 = sum(len(a) for a in verts)
        it0 = sum(len(a) for a in tris)
        nv = nt = 0
        offsets = []
        for s in surfaces:
            offsets.append(nv)
            nv_s = len(s.verts)
            verts.append(s.verts.astype(np.float32))
            tris.append(s.tris + i0 + nv)
            norms.append(np.tile(s.normal, (nv_s, 1)).astype(np.float32))
            uv0s.append(s.uv0)
            uv1s.append(s.uv1)
            colors.append(np.tile(tint, (nv_s, 1)))
            styles.append(np.full(nv_s, style, np.float32))
            bids.append(np.full(nv_s, float(bid), np.float32))
            kinds.append(np.full(nv_s, KIND_ID[s.kind], np.float32))
            nv += nv_s
            nt += len(s.tris)
        ok, tris_qa, volume = _qa_surfaces(surfaces, mesh_poly)
        ok_total += ok
        tri_total += tris_qa
        volume_ok += int(volume > 0)
        if nt > MAX_TRIS_WARN:
            warnings.append(f"{rec_id}: {nt} triangles (> {MAX_TRIS_WARN})")
        lv, lt = _prism(mesh_poly, base_y, meta["roof_y"] + base_y)
        j0 = sum(len(a) for a in verts2)
        jt0 = sum(len(a) for a in tris2)
        verts2.append(lv)
        tris2.append(lt + j0)
        colors2.append(np.tile(tint, (len(lv), 1)))
        styles2.append(np.full(len(lv), style, np.float32))
        bids2.append(np.full(len(lv), float(bid), np.float32))
        index.append({
            "bid": bid, "id": rec_id, "source": source,
            "height_m": meta["wall_y"], "chunk": frame.chunk_of(cent.x, cent.y),
            "tags": dict(tags), "footprint": mesh_poly.wkt,
            "base_y": round(base_y, 3), "wall_y": meta["wall_y"],
            "roof_y": round(meta["roof_y"] + base_y, 3),
            "shape": meta["shape"], "rect": meta["rect"],
            "volume": round(volume, 2),
            "l0": {"i0": i0, "it0": it0, "nverts": nv, "ntris": nt},
            "l2": {"i0": j0, "it2": jt0, "nverts": len(lv), "ntris": int(len(lt))},
            "centroid": [round(cent.x, 2), round(cent.y, 2)],
        })
        bid += 1

    def empty(key_shape: tuple[int, ...]) -> np.ndarray:
        return np.zeros((0,) + key_shape, np.float32)

    for rec in layers.buildings:
        rid = rec["id"]
        poly = Polygon(rec["points"]).buffer(0)
        in_lod2 = covered_by_lod2(poly, lod2_tree, lod2_polys)
        if in_lod2 or rid in skip_ids:
            index.append({"bid": None, "id": rid, "source": "osm",
                          "skipped": "lod2" if in_lod2 else "landmark"})
            continue
        if tree is not None and any(
                poly.buffer(0.5).covers(parts[i]) for i in tree.query(poly)):
            index.append({"bid": None, "id": rid, "source": "osm",
                          "skipped": "part_outline"})
            continue
        built = build_osm_building(rec, defaults, 0.0)
        if built is not None:
            emit(rid, rec["tags"], built, "osm")

    for rec in layers.building_parts:
        rid = rec["id"]
        poly = Polygon(rec["points"]).buffer(0)
        in_lod2 = covered_by_lod2(poly, lod2_tree, lod2_polys)
        if in_lod2 or rid in skip_ids:
            index.append({"bid": None, "id": rid, "source": "osm_part",
                          "skipped": "lod2" if in_lod2 else "landmark"})
            continue
        built = build_osm_building(rec, defaults, 0.0)
        if built is not None:
            emit(rid, rec["tags"], built, "osm_part")

    np.savez_compressed(
        out_dir / "buildings_osm.npz",
        verts0=np.concatenate(verts) if verts else empty((3,)),
        tris0=np.concatenate(tris).astype(np.uint32) if tris else empty((3,)),
        norm0=np.concatenate(norms) if norms else empty((3,)),
        uv0=np.concatenate(uv0s) if uv0s else empty((2,)),
        uv1=np.concatenate(uv1s) if uv1s else empty((2,)),
        color0=np.concatenate(colors) if colors else empty((4,)),
        style0=np.concatenate(styles) if styles else empty(()),
        bid0=np.concatenate(bids) if bids else empty(()),
        kind0=np.concatenate(kinds) if kinds else empty(()),
        verts2=np.concatenate(verts2) if verts2 else empty((3,)),
        tris2=np.concatenate(tris2).astype(np.uint32) if tris2 else empty((3,)),
        color2=np.concatenate(colors2) if colors2 else empty((4,)),
        style2=np.concatenate(styles2) if styles2 else empty(()),
        bid2=np.concatenate(bids2) if bids2 else empty(()))
    (out_dir / "index_osm.json").write_text(json.dumps(index, indent=1))
    return {"osm_buildings": bid - bid0,
            "osm_outward_ratio": round(ok_total / tri_total, 4)
            if tri_total else 1.0,
            "osm_volume_ok": volume_ok, "osm_tris": tri_total,
            "osm_warnings": warnings}
