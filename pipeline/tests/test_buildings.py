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


def test_l2_prism_walls_outward_concave_and_courtyard() -> None:
    """Wall winding must be outward for concave footprints and holes.

    The old centroid-dot orientation flipped walls on L-shaped footprints
    and on courtyard (interior ring) walls, showing buildings see-through
    with FrontSide facade materials.
    """
    from shapely.geometry import Point

    concave = Polygon([(0, 0), (10, 0), (10, 4), (4, 4), (4, 10), (0, 10)])
    courtyard = Polygon([(0, 0), (10, 0), (10, 10), (0, 10)],
                        [[(3, 3), (3, 7), (7, 7), (7, 3)]])
    for fp in (concave, courtyard):
        verts, tris = buildings._prism(fp, 0.0, 8.0)
        tv = verts[tris].astype(np.float64)
        n = np.cross(tv[:, 1] - tv[:, 0], tv[:, 2] - tv[:, 0])
        walls = np.abs(n[:, 1]) < 1e-6
        assert walls.sum() > 0
        for tri, nrm in zip(tris[walls], n[walls]):
            c = verts[tri].astype(np.float64).mean(axis=0)
            h = np.array([nrm[0], 0.0, nrm[2]])
            h /= np.linalg.norm(h)
            out = fp.covers(Point(float(c[0] + h[0] * 1e-3),
                                  float(c[2] + h[2] * 1e-3)))
            inn = fp.covers(Point(float(c[0] - h[0] * 1e-3),
                                  float(c[2] - h[2] * 1e-3)))
            assert not out and inn, (tri, c, h)
        tv = verts[tris].astype(np.float64)
        vol = float(np.einsum("ij,ij->i", tv[:, 0],
                              np.cross(tv[:, 1], tv[:, 2])).sum() / 6.0)
        assert vol > 0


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


def test_semantic_kind_attribute(built) -> None:
    """kind0 is written per vertex so chunk export can split by surface
    semantics even for steep roofs (0=ground, 1=wall, 2=roof)."""
    _city, _qa, npz, index = built
    assert "kind0" in npz.files
    n = len(npz["verts0"])
    assert npz["kind0"].shape == (n,)
    assert set(np.unique(npz["kind0"])) >= {1.0, 2.0}
    entry, l0 = _building(npz, index, "FIXTURE_LOD2_0002")
    kinds = npz["kind0"][l0["i0"]:l0["i0"] + l0["nverts"]]
    tris = npz["tris0"][l0["it0"]:l0["it0"] + l0["ntris"]] - l0["i0"]
    tri_kind = kinds[tris[:, 0]]
    # every roof surface still classified as roof, walls as wall
    norm = npz["norm0"][tris[:, 0]]
    steep = tri_kind == 2.0
    assert steep.any()
    walls = tri_kind == 1.0
    assert walls.any()
    assert not np.any(np.abs(norm[walls, 1]) > 0.5)


def test_sanitize_replaces_malformed_roof_and_keeps_clean_roof() -> None:
    fp = Polygon([(-5, -4), (5, -4), (5, 4), (-5, 4)])   # 10 x 8 = 80 m²
    ground = buildings._roof_surface(
        [np.array([[-5, 0, -4], [5, 0, -4], [5, 0, 4], [-5, 0, 4]],
                  dtype=float)], fp, 0.0)
    vertical = buildings.Surface(
        "roof", np.array([[0, 0, 0], [2, 0, 0], [2, 10, 0], [0, 10, 0]],
                         dtype=float),
        np.array([[0, 1, 2], [0, 2, 3]], dtype=np.uint32),
        np.array([0.0, 0.0, 1.0]), 0.0)
    # ground-level RoofSurface duplicate (flat, at base_y)
    base_dup = buildings._roof_surface(
        [np.array([[-5, 0.01, -4], [5, 0.01, -4], [5, 0.01, 4],
                   [-5, 0.01, 4]], dtype=float)], fp, 0.0)
    out = buildings.sanitize_building_surfaces(
        [ground, vertical, base_dup], fp, 10.0, {"roof:shape": "pyramidal"}, {})
    roofs = [s for s in out if s.kind == "roof"]
    assert roofs, "malformed roof must be replaced, not left roofless"
    all_v = np.concatenate([s.verts[s.tris] for s in roofs]).reshape(-1, 3)
    assert all_v[:, 1].max() == pytest.approx(10.0, abs=0.01)
    assert all_v[:, 1].min() > 4.0                 # raised eave, not base dup
    for s in roofs:
        tv, nn, _area = buildings._tri_frames(s.verts, s.tris)
        assert np.all(nn[:, 1] > 0.08)             # no vertical roof dupes
        assert tv[:, :, 1].min() > 0.5
    # negative control: an already clean gable roof is kept as-is
    clean_roof = buildings._replacement_roof(fp, 7.0, 10.0, "gabled")
    kept = buildings.sanitize_building_surfaces(
        list(clean_roof), fp, 10.0, {}, {})
    assert [id(s) for s in kept] == [id(s) for s in clean_roof]


def test_vertical_roof_surface_on_boundary_becomes_wall() -> None:
    """Mislabelled exterior walls stored as RoofSurface (Mangturm quirk)."""
    fp = Polygon([(-5, -4), (5, -4), (5, 4), (-5, 4)])

    def ground() -> buildings.Surface:
        return buildings._roof_surface(
            [np.array([[-5, 0, -4], [5, 0, -4], [5, 0, 4], [-5, 0, 4]],
                      dtype=float)], fp, 0.0)

    def vertical_roof(verts: list[list[float]]) -> buildings.Surface:
        s = buildings.Surface(
            "roof", np.array(verts, dtype=float),
            np.array([[0, 1, 2], [0, 2, 3]], dtype=np.uint32),
            np.array([-1.0, 0.0, 0.0]), 0.0)
        s.uv0 = np.zeros((len(verts), 2), np.float32)
        s.uv1 = np.ones((len(verts), 2), np.float32)
        return s

    west = [[-5, 0, -4], [-5, 0, 4], [-5, 10, 4], [-5, 10, -4]]
    out = buildings.sanitize_building_surfaces(
        [ground(), vertical_roof(west)], fp, 10.0, {"roof:shape": "flat"}, {})
    walls = [s for s in out if s.kind == "wall"]
    assert len(walls) == 1
    _tv, nn, _area = buildings._tri_frames(walls[0].verts, walls[0].tris)
    assert np.all(np.abs(nn[:, 1]) < 1e-6)       # vertical wall, not roof
    assert np.all(nn[:, 0] < -0.9)               # outward west
    assert walls[0].verts[:, 1].min() == pytest.approx(-1.5, abs=1e-6)

    # Negative control 1: an interior vertical RoofSurface is still dropped.
    inner = [[0, 0, 0], [2, 0, 0], [2, 10, 0], [0, 10, 0]]
    out2 = buildings.sanitize_building_surfaces(
        [ground(), vertical_roof(inner)], fp, 10.0, {"roof:shape": "flat"}, {})
    assert not any(s.kind == "wall" for s in out2)

    # Negative control 2: a boundary duplicate of an existing wall is dropped.
    existing = vertical_roof(west)
    existing.kind = "wall"
    existing.normal = np.array([-1.0, 0.0, 0.0])
    out3 = buildings.sanitize_building_surfaces(
        [ground(), existing, vertical_roof(west)], fp, 10.0,
        {"roof:shape": "flat"}, {})
    walls3 = [s for s in out3 if s.kind == "wall"]
    assert len(walls3) == 1 and walls3[0] is existing


def test_landmark_replace_accepts_external_glb_and_ignores_other_strategies(tmp_path):
    from types import SimpleNamespace
    from citycompiler.process.buildings import _landmark_replace

    content = tmp_path / "content"
    content.mkdir()
    (content / "landmarks.json").write_text(json.dumps({"landmarks": [
        {
            "id": "lm_external",
            "ref": {"osm": "w/123"},
            "lod2_ids": ["DEBY_LOD2_1"],
            "replaced_osm_ids": ["w/124", "w/125", "r/1607046", 42],
            "model": {"strategy": "external_glb", "glb": "models/landmarks/x.glb"},
        },
        {
            "id": "lm_ignored_extra",
            "replaced_osm_ids": ["w/999"],
            "model": {"strategy": "procedural"},
        },
        {
            "id": "lm_kit",
            "ref": {"osm": "w/456"},
            "lod2_ids": ["DEBY_LOD2_2"],
            "model": {"strategy": "kit_replace"},
        },
        {
            "id": "lm_procedural",
            "ref": {"osm": "w/789"},
            "lod2_ids": ["DEBY_LOD2_3"],
            "model": {"strategy": "procedural"},
        },
    ]}))
    replace, osm_ids = _landmark_replace(SimpleNamespace(dir=tmp_path))
    assert replace == {"DEBY_LOD2_1": "lm_external", "DEBY_LOD2_2": "lm_kit"}
    assert osm_ids == {"w/123", "w/124", "w/125", "r/1607046", "w/456"}
    assert "DEBY_LOD2_3" not in replace
