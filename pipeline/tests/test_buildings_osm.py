"""A1.8 OSM building fallback tests against the fixture city."""

import json
from pathlib import Path

import numpy as np
import pytest
from shapely import wkt

from citycompiler import config
from citycompiler.frame import Frame
from citycompiler.process import buildings
from citycompiler.process.buildings_osm import covered_by_lod2, run_osm_pass
from citycompiler.sources.osm_parse import Layers

WORK = Path("/tmp/opencode/buildings-osm-test")


@pytest.fixture(scope="module")
def built():
    city = config.load("_fixture")
    from shapely.geometry import box

    area = config.resolve_area(city, "box:test")
    qa = buildings.run_buildings(city, area, WORK)
    npz = np.load(WORK / "buildings" / "buildings_osm.npz")
    index = json.loads((WORK / "buildings" / "index_osm.json").read_text())
    return city, qa, npz, index


def _entry(index, rec_id):
    return next(e for e in index if e["id"] == rec_id)


def test_skips(built) -> None:
    _city, _qa, _npz, index = built
    assert _entry(index, "w/200030")["skipped"] == "landmark"
    assert _entry(index, "w/200031")["skipped"] == "lod2"
    assert _entry(index, "w/200032")["skipped"] == "lod2"
    assert _entry(index, "w/200081")["skipped"] == "part_outline"


def test_expected_heights_and_roofs(built) -> None:
    _city, _qa, _npz, index = built
    expected = {                     # id: (shape, wall_y, ridge_y)
        "w/200033": ("gabled", 9.0, 11.5),    # levels 3 + roof 2.5
        "w/200034": ("hipped", 6.0, 8.0),     # levels 2 + roof 2
        "w/200035": ("flat", 13.0, 13.0),     # height tag, flat
        "w/200036": ("flat", 6.0, 6.0),       # levels 2, flat
        "w/200037": ("gabled", 6.0, 8.5),
        "w/200038": ("hipped", 9.0, 11.0),    # levels 3 + roof 2
        "w/200039": ("gabled", 6.0, 8.5),
        "w/200080": ("flat", 9.0, 9.0),       # levels 3, flat
        "w/200082": ("flat", 18.0, 18.0),     # building:part, height tag
    }
    for rec_id, (shape, wall, ridge) in expected.items():
        e = _entry(index, rec_id)
        assert e["shape"] == shape, rec_id
        assert e["wall_y"] == pytest.approx(wall), rec_id
        assert e["roof_y"] == pytest.approx(ridge), rec_id
        assert e["source"] in ("osm", "osm_part")


def test_qa_counters(built) -> None:
    _city, qa, _npz, _index = built
    assert qa["osm_buildings"] == 9          # 8 outlines + 1 part
    assert qa["osm_outward_ratio"] >= 0.98
    assert qa["osm_volume_ok"] == 9
    assert qa["osm_warnings"] == []          # no building above 2000 tris


def test_volumes_positive(built) -> None:
    _city, _qa, npz, index = built
    for e in index:
        if e.get("bid") is None:
            continue
        l0 = e["l0"]
        tris = npz["tris0"][l0["it0"]:l0["it0"] + l0["ntris"]]
        v = npz["verts0"][tris].astype(np.float64)
        vol = float(np.einsum("ij,ij->i", v[:, 0],
                              np.cross(v[:, 1], v[:, 2])).sum() / 6.0)
        assert vol > 0, e["id"]
        assert e["volume"] == pytest.approx(vol, rel=0.01), e["id"]


def test_footprints_valid_and_obb(built) -> None:
    _city, _qa, _npz, index = built
    for e in index:
        if e.get("bid") is None:
            continue
        poly = wkt.loads(e["footprint"])
        assert poly.is_valid, e["id"]
        assert e["rect"] >= 0.85             # all fixture footprints are boxes
        # OBB geometry: footprint is the rotated rectangle itself
        obb = poly.minimum_rotated_rectangle
        assert obb.area == pytest.approx(poly.area, rel=1e-6), e["id"]


def test_base_on_terrain(built) -> None:
    _city, _qa, _npz, index = built
    for e in index:
        if e.get("bid") is None:
            continue
        assert e["base_y"] == pytest.approx(0.0, abs=0.1), e["id"]


def test_gable_geometry(built) -> None:
    """Gabled roof: two sloped faces meeting at the ridge along the long axis."""
    _city, _qa, npz, index = built
    e = _entry(index, "w/200033")
    l0 = e["l0"]
    verts = npz["verts0"][l0["i0"]:l0["i0"] + l0["nverts"]]
    norms = npz["norm0"][l0["i0"]:l0["i0"] + l0["nverts"]]
    roofs = norms[:, 1] > 0.5
    rv = verts[roofs]
    assert rv[:, 1].max() == pytest.approx(11.5, abs=1e-3)   # ridge
    assert rv[:, 1].min() == pytest.approx(9.0, abs=1e-3)    # eaves
    # ridge runs along x (the long axis), at the z centre
    ridge = rv[rv[:, 1] > 11.0]
    assert np.ptp(ridge[:, 0]) > 15                          # long in x
    assert np.ptp(ridge[:, 2]) < 0.1                         # fixed z


def test_wall_uvs_and_skirts(built) -> None:
    _city, _qa, npz, index = built
    e = _entry(index, "w/200035")
    l0 = e["l0"]
    i0 = l0["i0"]
    verts = npz["verts0"][i0:i0 + l0["nverts"]]
    norms = npz["norm0"][i0:i0 + l0["nverts"]]
    uv0 = npz["uv0"][i0:i0 + l0["nverts"]]
    uv1 = npz["uv1"][i0:i0 + l0["nverts"]]
    walls = np.abs(norms[:, 1]) < 1e-6
    assert walls.any()
    assert verts[walls][:, 1].min() == pytest.approx(-1.5, abs=1e-4)
    assert uv0[walls][:, 1].min() == pytest.approx(-1.5, abs=1e-3)
    assert uv0[walls][:, 1].max() == pytest.approx(13.0, abs=1e-3)
    assert set(np.round(uv1[walls][:, 1], 3)) == {13.0}


def test_l2_prisms(built) -> None:
    _city, _qa, npz, index = built
    for e in index:
        if e.get("bid") is None:
            continue
        l2 = e["l2"]
        v = npz["verts2"][l2["i0"]:l2["i0"] + l2["nverts"]]
        t = npz["tris2"][l2["it2"]:l2["it2"] + l2["ntris"]] - l2["i0"]
        tv = v[t].astype(np.float64)
        vol = float(np.einsum("ij,ij->i", tv[:, 0],
                              np.cross(tv[:, 1], tv[:, 2])).sum() / 6.0)
        assert vol > 0, e["id"]
        assert v[:, 1].max() == pytest.approx(e["roof_y"], abs=0.01), e["id"]


def test_bid_continuity(built) -> None:
    _city, _qa, npz, _index = built
    lod2_bids = {0.0, 1.0}
    osm_bids = set(npz["bid0"].tolist()) - lod2_bids
    assert osm_bids == {float(i) for i in range(2, 11)}


def test_covered_by_lod2_containment_and_negative_controls() -> None:
    from shapely.geometry import box
    from shapely.strtree import STRtree

    lod2 = [box(0, 0, 40, 30)]
    tree = STRtree(lod2)
    # Small OSM room inside the huge LoD2 hall: IoU ~ 0.04, overlap share 1.0.
    inside = box(10, 10, 14, 14)
    assert covered_by_lod2(inside, tree, lod2)
    # Same-size footprint still matches via IoU.
    assert covered_by_lod2(box(0, 0, 40, 30), tree, lod2)
    # Negative control: only a small corner overlaps -> keep the OSM building.
    corner = box(-5, -5, 5, 5)
    assert not covered_by_lod2(corner, tree, lod2)
    # Negative control: disjoint footprint -> keep.
    assert not covered_by_lod2(box(60, 60, 70, 70), tree, lod2)
    # No LoD2 polygons -> nothing is covered.
    assert not covered_by_lod2(inside, None, [])


def test_osm_pass_suppresses_contained_outline_and_part(tmp_path: Path) -> None:
    from shapely.geometry import box

    city = config.load("_fixture")
    frame = Frame(city["frame"])
    lod2 = [box(0, 0, 40, 30)]
    layers = Layers()
    layers.buildings.append({
        "id": "w/inside", "tags": {"building": "yes", "building:levels": "1"},
        "points": [(10, 10), (16, 10), (16, 16), (10, 16)],
    })
    layers.buildings.append({
        "id": "w/outside", "tags": {"building": "yes", "building:levels": "1"},
        "points": [(60, 10), (66, 10), (66, 16), (60, 16)],
    })
    layers.building_parts.append({
        "id": "w/inside_part",
        "tags": {"building:part": "yes", "building:levels": "2"},
        "points": [(20, 10), (26, 10), (26, 16), (20, 16)],
    })
    layers.building_parts.append({
        "id": "w/outside_part",
        "tags": {"building:part": "yes", "building:levels": "2"},
        "points": [(70, 10), (76, 10), (76, 16), (70, 16)],
    })
    work = tmp_path / "build"
    qa = run_osm_pass(city, frame, layers, work, set(), 2, {}, lod2)
    index = json.loads((work / "buildings" / "index_osm.json").read_text())
    by_id = {e["id"]: e for e in index}
    assert qa["osm_buildings"] == 2            # only the two outside LoD2
    assert by_id["w/inside"]["skipped"] == "lod2"
    assert by_id["w/inside_part"]["skipped"] == "lod2"
    assert by_id["w/outside"]["bid"] == 2
    assert by_id["w/outside_part"]["bid"] == 3


def test_osm_pass_skips_replaced_ids_and_keeps_unlisted_negative_control(
        tmp_path: Path) -> None:
    """replaced_osm_ids suppress every listed outline/part, nothing else."""
    city = config.load("_fixture")
    frame = Frame(city["frame"])

    def square(x: float) -> list[tuple[float, float]]:
        return [(x, 10), (x + 6, 10), (x + 6, 16), (x, 16)]

    layers = Layers()
    for wid, x in (("w/replace_a", 10), ("w/replace_b", 20), ("w/keep", 60)):
        layers.buildings.append({
            "id": wid, "tags": {"building": "yes", "building:levels": "1"},
            "points": square(x),
        })
    for wid, x in (("w/replace_part", 30), ("w/keep_part", 70)):
        layers.building_parts.append({
            "id": wid,
            "tags": {"building:part": "yes", "building:levels": "2"},
            "points": square(x),
        })

    skip = {"w/replace_a", "w/replace_b", "w/replace_part"}
    work = tmp_path / "skip"
    qa = run_osm_pass(city, frame, layers, work, skip, 2, {}, [])
    index = json.loads((work / "buildings" / "index_osm.json").read_text())
    by_id = {e["id"]: e for e in index}
    assert qa["osm_buildings"] == 2
    for wid in skip:
        assert by_id[wid]["bid"] is None
        assert by_id[wid]["skipped"] == "landmark"
    assert by_id["w/keep"]["bid"] == 2
    assert by_id["w/keep_part"]["bid"] == 3
    assert "skipped" not in by_id["w/keep"]
    assert set(np.unique(np.load(work / "buildings" / "buildings_osm.npz")["bid0"])) == {2.0, 3.0}

    # Negative control: without skip_ids the same inputs all emit geometry.
    work2 = tmp_path / "keep"
    qa2 = run_osm_pass(city, frame, layers, work2, set(), 2, {}, [])
    index2 = json.loads((work2 / "buildings" / "index_osm.json").read_text())
    assert qa2["osm_buildings"] == 5
    assert not any("skipped" in e for e in index2)
    assert set(np.unique(np.load(work2 / "buildings" / "buildings_osm.npz")["bid0"])) == {
        2.0, 3.0, 4.0, 5.0, 6.0,
    }


def test_semantic_kinds_in_osm_buildings(built) -> None:
    """OSM buildings must distinguish ground cap (0), walls (1), roof (2).
    Mapping ground to walls rendered roof/ground caps as facade geometry."""
    _city, _qa, npz, index = built
    assert set(np.unique(npz["kind0"])) == {0.0, 1.0, 2.0}
    e = _entry(index, "w/200033")
    l0 = e["l0"]
    kinds = npz["kind0"][l0["i0"]:l0["i0"] + l0["nverts"]]
    tris = npz["tris0"][l0["it0"]:l0["it0"] + l0["ntris"]] - l0["i0"]
    tri_kind = kinds[tris[:, 0]]
    assert (tri_kind == 0.0).any() and (tri_kind == 1.0).any()
    assert (tri_kind == 2.0).any()
