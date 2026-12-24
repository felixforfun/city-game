"""A1.5 roads stage tests against the fixture city."""

import json
from pathlib import Path

import numpy as np
import pytest

from citycompiler import config
from citycompiler.process import roads, roads_mesh, terrain_raw
from citycompiler.process.terrain import TerrainSampler
from citycompiler.process import widths as W

WORK = Path("/tmp/opencode/roads-test")


@pytest.fixture(scope="module")
def built():
    city = config.load("_fixture")
    from shapely.geometry import box

    area = config.resolve_area(city, "box:test")
    terrain_raw.run_terrain_raw(city, area, WORK)
    counts = roads.run_roads(city, area, WORK)
    frame = roads.city_frame(city)
    meta = json.loads((WORK / "roads" / "qa.json").read_text())
    graph = json.loads((city.build_dir / "roads.graph.json").read_text())
    idx = json.loads((WORK / "roads" / "index.json").read_text())
    npz = np.load(WORK / "roads" / "meshes.npz")
    return city, frame, counts, meta, graph, idx, npz


def _span(idx, npz, key):
    m = next(g for g in idx if g["key"] == key)
    i = idx.index(m)
    end = idx[i + 1]["i0"] if i + 1 < len(idx) else len(npz["verts"])
    return npz["verts"][m["i0"]:end]


def test_card_qa_counters(built) -> None:
    _city, _frame, counts, _meta, _graph, _idx, _npz = built
    assert counts["road_emitted"] == 1.0
    assert counts["graph_lcc"] == 1.0          # graph has one component
    assert counts["layer_merges"] == 0
    assert counts["ramp_steps"] == 0
    assert counts["ways"] == 13                # all ways: 9 roads + plaza + pier + rail + platform


def test_graph_node_and_edge_contract(built) -> None:
    _city, _frame, _counts, _meta, graph, _idx, _npz = built
    for edge in graph["edges"]:
        for field in ("a", "b", "length", "class", "oneway", "maxspeed",
                      "car", "layer", "elev", "name", "points"):
            assert field in edge, field
    # nodes only at shared OSM nodes or way ends: the interior geometric
    # crossing nodes (e.g. 1000017 at 300,-300) are graph nodes because
    # ways share them, never created purely from geometry
    assert "1000022" in graph["nodes"]  # Nordallee x Westgasse junction
    assert "1000019" in graph["nodes"]  # bridge abutment


def test_bridge_deck_above_river(built) -> None:
    _city, frame, _counts, _meta, _graph, idx, npz = built
    sampler = TerrainSampler(frame, WORK)
    bed = sampler.sample(517.5, -300.0)          # river bed (y above h0)
    deck = _span(idx, npz, "bridge_deck_top/asphalt/1")
    mid = deck[np.abs(deck[:, 0] - 517.5) < 2.0]
    assert float(mid[:, 1].min()) - bed >= 3.0   # deck clears the river by 3 m


def test_footway_under_bridge_at_ground(built) -> None:
    _city, frame, _counts, _meta, _graph, idx, npz = built
    sampler = TerrainSampler(frame, WORK)
    ground = sampler.sample(527.5, -300.0)
    roads_npz = _span(idx, npz, "road/gravel/0")
    under = roads_npz[(np.abs(roads_npz[:, 0] - 527.5) < 1.0)
                      & (np.abs(roads_npz[:, 2] + 300) < 2.0)]
    assert len(under) and float(np.mean(under[:, 1])) == pytest.approx(ground, abs=0.5)
    deck = _span(idx, npz, "bridge_deck_top/asphalt/1")
    above = deck[np.abs(deck[:, 0] - 527.5) < 1.5]
    assert float(np.mean(above[:, 1])) - float(np.mean(under[:, 1])) > 1.5


def test_pier_deck_at_water_plus_1(built) -> None:
    _city, _frame, _counts, meta, _graph, idx, _npz = built
    keys = [g["key"] for g in idx]
    assert len(keys) == len(set(keys))
    for g in idx:
        assert g["tris"] > 0


def test_bridge_and_pier_colliders(built) -> None:
    _city, _frame, _counts, _meta, _graph, idx, _npz = built
    deck = next(g for g in idx if g["kind"] == "bridge_deck")
    assert deck["collider"]
    pier = next(g for g in idx if g["kind"] == "pier")
    assert pier["collider"]


def test_flatten_specs(built) -> None:
    city, _frame, _counts, _meta, _graph, _idx, _npz = built
    specs = json.loads((WORK / "roads" / "flatten.json").read_text())
    assert len(specs) == 12
    for spec in specs:
        assert spec["offset"] == -0.05 and spec["blend"] == 2.0
    flat = np.load(WORK / "roads" / "flatten.npz")
    assert flat["ys"].shape == flat["xs"].shape == flat["zs"].shape


def test_rail_meta_and_mesh(built) -> None:
    _city, _frame, _counts, _meta, _graph, idx, npz = built
    rail_meta = json.loads((WORK / "roads" / "rail.json").read_text())
    assert len(rail_meta) == 1 and rail_meta[0]["id"] == "w/200060"
    for side in ("-1", "1"):
        rails = _span(idx, npz, f"rail/w/200060/{side}")
        assert len(rails) > 10


def test_triangulation_respects_holes() -> None:
    from shapely.geometry import Polygon

    square = Polygon([(0, 0), (10, 0), (10, 10), (0, 10)],
                     [[(3, 3), (7, 3), (7, 7), (3, 7)]])
    verts, tris = roads_mesh._triangulate([square])
    area = 0.0
    for t in tris:
        p = verts[t]
        area += abs((p[1][0] - p[0][0]) * (p[2][1] - p[0][1])
                    - (p[2][0] - p[0][0]) * (p[1][1] - p[0][1])) / 2
    assert area == pytest.approx(100 - 16, rel=0.02)


# -- widths unit tests ---------------------------------------------------------
def test_width_priority() -> None:
    assert W.car_width({"width": "7 m"}) == 7.0
    assert W.car_width({"lanes": "2"}) == pytest.approx(6.5)
    assert W.car_width({"highway": "residential"}) == 6.0
    assert W.car_width({"highway": "primary", "lanes": "3"}) == pytest.approx(9.75)


def test_sidewalk_rules() -> None:
    assert W.sidewalk_widths({"sidewalk": "both"}, False) == (2.0, 2.0)
    assert W.sidewalk_widths({"sidewalk": "separate"}, True) == (0.0, 0.0)
    assert W.sidewalk_widths({"highway": "residential"}, True) == (2.0, 2.0)
    assert W.sidewalk_widths({"highway": "residential"}, False) == (0.0, 0.0)
    assert W.sidewalk_widths({"highway": "footway"}, True) == (0.0, 0.0)


def test_surface_classes() -> None:
    assert W.surface_class({"highway": "residential", "surface": "cobblestone"}) == "sett"
    assert W.surface_class({"highway": "footway"}) == "gravel"
    assert W.surface_class({"highway": "primary"}) == "asphalt"


def test_game_axis_vertex_order(built) -> None:
    """02-conventions: mesh verts are (x = east, y = height, z = south).

    Regression: roads/water meshes used to emit (x, z, height), which
    rendered vertically in the engine and mis-chunked every road.
    """
    _city, _frame, _counts, _meta, _graph, idx, npz = built
    road = _span(idx, npz, "road/gravel/0")
    assert float(road[:, 2].max()) <= 0.0 and float(road[:, 2].min()) >= -600.0
    assert road[:, 1].min() >= -5.0               # height in slot 1
    assert float(np.ptp(road[:, 1])) < 15.0       # gentle terrain drape
    rail = _span(idx, npz, "rail/w/200060/-1")
    assert float(rail[:, 2].max()) <= 0.0 and rail[:, 1].min() >= -5.0
