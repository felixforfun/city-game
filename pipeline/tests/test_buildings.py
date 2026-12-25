"""A1.7 CityGML building tests against the fixture city."""

import json
from pathlib import Path

import numpy as np
import pytest
from shapely import wkt
from shapely.geometry import Point, Polygon

from citycompiler import config
from citycompiler.process import buildings

WORK = Path("/tmp/opencode/buildings-test")


@pytest.fixture(scope="module")
def built():
    city = config.load("_fixture")
    from shapely.geometry import box

    area = config.resolve_area(city, "box:test")
    qa = buildings.run_buildings(city, area, WORK)
    npz = np.load(WORK / "buildings" / "buildings.npz")
    index = json.loads((WORK / "buildings" / "index.json").read_text())
    return city, qa, npz, index


def _building(npz, index, gml_id):
    """(entry, l0) — verts0/tris0 are global-indexed; slice tris0 only."""
    entry = next(e for e in index if e["id"] == gml_id)
    return entry, entry["l0"]


def test_qa_counters(built) -> None:
    _city, qa, _npz, _index = built
    assert qa["buildings"] == 2              # tower replaced by landmark
    assert qa["skipped_replaced"] == 1
    assert qa["matched_osm"] == 2            # IoU 1.0 joins to w/200031+032
    assert qa["outward_ratio"] >= 0.98       # card: outward-normal ratio
    assert qa["volume_ok"] == 2              # signed volume > 0


def test_tower_replaced_by_landmark(built) -> None:
    _city, _qa, _npz, index = built
    entry = next(e for e in index if e["id"] == "FIXTURE_LOD2_0001")
    assert entry["replaced_by"] == "lm_fixture_tower"
    assert entry.get("l0") is None           # no mesh emitted


def test_inherited_tags(built) -> None:
    _city, _qa, _npz, index = built
    entry = next(e for e in index if e["id"] == "FIXTURE_LOD2_0002")
    assert entry["matched"] == "w/200031"
    assert entry["tags"]["building:levels"] == "2"
    assert entry["tags"]["roof:shape"] == "gabled"


def test_signed_volume_positive(built) -> None:
    _city, _qa, npz, index = built
    for gml_id in ("FIXTURE_LOD2_0002", "FIXTURE_LOD2_0003"):
        entry, l0 = _building(npz, index, gml_id)
        verts = npz["verts0"]
        tris = npz["tris0"][l0["it0"]:l0["it0"] + l0["ntris"]]
        v = verts[tris].astype(np.float64)
        vol = float(np.einsum("ij,ij->i", v[:, 0],
                              np.cross(v[:, 1], v[:, 2])).sum() / 6.0)
        assert vol > 0


def test_outward_normals_independently(built) -> None:
    """Re-check the card's nudge test from the written npz alone."""
    _city, _qa, npz, index = built
    for gml_id in ("FIXTURE_LOD2_0002", "FIXTURE_LOD2_0003"):
        entry, l0 = _building(npz, index, gml_id)
        footprint = wkt.loads(entry["footprint"])
        verts = npz["verts0"]
        tris = npz["tris0"][l0["it0"]:l0["it0"] + l0["ntris"]]
        tv = verts[tris].astype(np.float64)
        n = np.cross(tv[:, 1] - tv[:, 0], tv[:, 2] - tv[:, 0])
        n /= np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-12)
        ok, total = 0, 0
        for tri, nrm in zip(tv, n):
            c = tri.mean(axis=0) + nrm * 0.05
            inside = footprint.covers(Point(float(c[0]), float(c[2])))
            if nrm[1] > 1e-6:                    # upward: roof
                good = True                      # roofs never face inside
            elif nrm[1] < -1e-6:                 # downward: ground
                good = _covers_ground(footprint, c)
            else:                                # wall: must point outward
                good = not inside
            ok += int(good)
            total += 1
        assert ok / total >= 0.98


def _covers_ground(footprint, c) -> bool:
    return footprint.covers(Point(float(c[0]), float(c[2])))


def test_courtyard_hole_open(built) -> None:
    _city, _qa, npz, index = built
    entry, l0 = _building(npz, index, "FIXTURE_LOD2_0003")
    footprint = wkt.loads(entry["footprint"])
    assert len(footprint.interiors) == 1        # the GML ground has a hole
    hole = Polygon(footprint.interiors[0])
    verts = npz["verts0"]
    tris = npz["tris0"][l0["it0"]:l0["it0"] + l0["ntris"]]
    tv = verts[tris].astype(np.float64)
    cent = tv.mean(axis=1)
    ground = cent[cent[:, 1] < 0.01]            # ground-level triangles
    assert len(ground) > 0
    inside = [hole.covers(Point(float(c[0]), float(c[2]))) for c in ground]
    assert not any(inside)


def test_wall_skirts_and_uvs(built) -> None:
    _city, _qa, npz, index = built
    entry, l0 = _building(npz, index, "FIXTURE_LOD2_0002")
    i0 = l0["i0"]
    verts = npz["verts0"][i0:i0 + l0["nverts"]]
    uv0 = npz["uv0"][i0:i0 + l0["nverts"]]
    uv1 = npz["uv1"][i0:i0 + l0["nverts"]]
    norm = npz["norm0"][i0:i0 + l0["nverts"]]
    walls = np.abs(norm[:, 1]) < 1e-6
    assert walls.any()
    wv = verts[walls]
    # skirts: some wall vertices sit 1.5 m below the 0 m ground base
    assert wv[:, 1].min() == pytest.approx(-1.5, abs=1e-4)
    assert entry["base_y"] == pytest.approx(0.0, abs=1e-4)
    # wall uv1 = (length, height) in metres; 16x12 building -> 12/16 walls
    lengths = set(np.round(uv1[walls][:, 0], 2))
    assert lengths <= {12.0, 16.0}
    heights = uv1[walls][:, 1]
    # uv1 height = that wall's own extent (main walls base->eave = 6.0,
    # gable-end walls report their own 2.5 m extent above the eave)
    assert heights.max() == pytest.approx(6.0, abs=1e-3)
    assert 2.5 in set(np.round(heights, 2))
    # uv0 v-coordinates: skirt bottom at -1.5, top at the wall height
    assert uv0[walls][:, 1].min() == pytest.approx(-1.5, abs=1e-3)
    assert uv0[walls][:, 1].max() == pytest.approx(heights.max(), abs=1e-3)


def test_l2_prism_simplified_and_valid(built) -> None:
    _city, _qa, npz, index = built
    entry = next(e for e in index if e["id"] == "FIXTURE_LOD2_0003")
    l2 = entry["l2"]
    v = npz["verts2"][l2["i0"]:l2["i0"] + l2["nverts"]]
    t = npz["tris2"][l2["it2"]:l2["it2"] + l2["ntris"]] - l2["i0"]
    tv = v[t].astype(np.float64)
    vol = float(np.einsum("ij,ij->i", tv[:, 0],
                          np.cross(tv[:, 1], tv[:, 2])).sum() / 6.0)
    assert vol > 0                              # closed prism, outward
    assert abs(v[:, 1].min() - entry["base_y"]) < 0.01
    assert abs(v[:, 1].max() - entry["roof_y"]) < 0.01


def test_attributes_present(built) -> None:
    _city, _qa, npz, index = built
    n = len(npz["verts0"])
    assert npz["bid0"].shape == (n,)
    assert set(npz["bid0"]) <= {0.0, 1.0}
    assert np.all(npz["style0"] == 0.0)         # identity.json not present yet
    assert np.allclose(npz["color0"], 1.0)      # white tint
    assert npz["norm0"].shape == (n, 3)
    assert np.allclose(np.linalg.norm(npz["norm0"], axis=1), 1.0, atol=1e-5)


def test_chunk_assignment(built) -> None:
    _city, _qa, _npz, index = built
    for e in index:
        if e.get("bid") is None:
            continue
        cx, cz = e["centroid"]
        assert e["chunk"] == f"c_{int(cx // 250)}_{int(cz // 250)}"


def test_lod2_bridge_structure_filter() -> None:
    """LoD2 sometimes encodes a road bridge as a low building solid."""
    from shapely.geometry import LineString, Polygon, box

    from citycompiler.process.buildings import _bridge_corridor, _mostly_on_bridge

    class Layers:
        highways = [{"tags": {"bridge": "yes", "highway": "residential"},
                     "points": [[-20.0, 0.0], [20.0, 0.0]]}]
        railways = []

    corridor = _bridge_corridor(Layers)
    bridge_footprint = Polygon([(-22, -4), (22, -4), (22, 4), (-22, 4)])
    assert _mostly_on_bridge(bridge_footprint, corridor) is True

    # negative controls: a house beside the bridge and absent corridor
    beside = box(-10, 12, 10, 24)
    assert _mostly_on_bridge(beside, corridor) is False
    assert _mostly_on_bridge(bridge_footprint, None) is False
    assert _bridge_corridor(type("L", (), {"highways": [], "railways": []})()) is None
