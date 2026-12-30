"""Hermetic streetscape tests for ER-002..ER-025 (pipeline side).

Synthetic StreetEnv gives full control over paving, water and building tags so
each positive case has a negative control. See test_streetscape_e2e.py for the
fixture-city integration check.
"""

from __future__ import annotations

import json
import math
import sys
from pathlib import Path
from types import SimpleNamespace

from shapely.geometry import Point, Polygon, box
from shapely.ops import unary_union

from citycompiler.process import props as props_mod
from citycompiler.process import roads_mesh, widths
from citycompiler.process.facade_geometry import Building, _make_walls
from citycompiler.process.roads import collect_ways
from citycompiler.process.street_context import PavedArea, StreetEnv
from citycompiler.process.street_dressing import (
    add_manholes,
    add_storm_drains,
    add_tree_pits,
    apply_street_dressing,
)
from citycompiler.process.street_facade import (
    add_awnings,
    add_flower_boxes,
    add_hanging_baskets,
    add_menu_cases,
    add_wall_lanterns,
)
from citycompiler.process.street_props import (
    KIND_VARIANT,
    TERRACE_STYLE_VARIANT,
    place_beer_tables,
    place_canopy_stalls,
    place_display_racks,
    place_newsstands,
    place_osm_planters,
    place_planter_entries,
    place_sandwich_boards,
    valid_pavement,
)
from citycompiler.process.street_signs import (
    _sign_variant,
    place_advertising_columns,
    place_directory_pylons,
    place_traffic_signs,
)
from citycompiler.process.street_terrace import (
    add_bicycles_for_rack,
    add_terrace_barriers,
    add_terrace_furniture,
)
from citycompiler.process.streetscape_content import (
    ground_option,
    load_streetscape,
    terrace_barriers,
)

ROOT = Path(__file__).resolve().parents[2]
TOOLS = ROOT / "tools"
if str(TOOLS) not in sys.path:
    sys.path.insert(0, str(TOOLS))


def _building(bid, bounds, tags, pid=None, *, windows=True, levels=2):
    poly = box(*bounds)
    cx, cz = poly.centroid.x, poly.centroid.y
    return Building(
        bid=bid, osm_id=f"w/{bid}", source="osm", footprint=poly,
        centroid=(cx, cz), tags=tags, levels=levels, chunk="c_0_0",
        walls=_make_walls(poly, (cx, cz)), windows=windows, poi=pid,
    )


def make_env() -> StreetEnv:
    plaza_poly = box(-10, -10, 66, 38)
    sidewalk_poly = box(-10, 38, 66, 42)
    road_poly = box(-10, 46, 66, 52)
    water_poly = box(70, 0, 95, 30)
    layers = SimpleNamespace(planters=[], traffic_signs=[], highways=[],
                             plazas=[])
    shop = _building(0, (10, 10, 20, 18),
                     {"building": "retail", "shop": "bakery"}, "poi_shop")
    cafe = _building(1, (30, 10, 40, 18),
                     {"building": "yes", "amenity": "cafe"}, "poi_cafe")
    res = _building(2, (50, 10, 60, 18), {"building": "house"})
    dark = _building(3, (10, 24, 20, 32), {"building": "yes"},
                     windows=False)
    low = _building(4, (30, 24, 40, 32), {"building": "yes"}, levels=1)
    buildings = [shop, cafe, res, dark, low]
    built = unary_union([b.footprint.buffer(0.3) for b in buildings])
    areas = [
        PavedArea(plaza_poly, "fan_cobble", "plaza", {}, "plaza"),
        PavedArea(sidewalk_poly, "slabs", "sidewalk", {}, "sw"),
    ]
    road_areas = [PavedArea(road_poly, "asphalt", "road", {}, "road")]
    walkable = unary_union([plaza_poly, sidewalk_poly])
    return StreetEnv(
        frame=SimpleNamespace(chunk_size=250), work_dir=Path("."),
        chunk_root=Path("."), chunk_size=250, layers=layers,
        pois={
            "poi_shop": {"id": "poi_shop", "x": 15.0, "z": 14.0,
                         "tags": {"shop": "bakery"}},
            "poi_cafe": {"id": "poi_cafe", "x": 35.0, "z": 14.0,
                         "tags": {"amenity": "cafe"}},
        },
        buildings=buildings, built=built, carriageway=road_poly,
        water=water_poly, paved_areas=areas, road_areas=road_areas,
        walkable=walkable, paved=walkable,
    )


def make_add(env: StreetEnv):
    placed: list[dict] = []

    def add(catalog, x, z, pid, rot=None, validate=True, scale=None,
            variant=None, y_offset=0.0, label=None, **kw):
        if validate:
            pt = Point(x, z)
            for area in (env.built, env.carriageway, env.water):
                if area is not None and not area.is_empty and area.covers(pt):
                    return False
        placed.append({
            "catalog": catalog, "x": x, "z": z, "id": pid,
            "rot": rot, "scale": scale, "variant": variant,
            "y_offset": y_offset, "label": label, "kw": kw,
        })
        return True

    return placed, add


def _counts(placed):
    out: dict[str, int] = {}
    for item in placed:
        out[item["catalog"]] = out.get(item["catalog"], 0) + 1
    return out


def _near_boundary(building: Building, x: float, z: float) -> bool:
    return building.footprint.exterior.distance(Point(x, z)) <= 0.05


def test_schema_and_content_loader(tmp_path) -> None:
    from validate_content import validate_streetscape

    city = tmp_path / "city"
    content = city / "content"
    content.mkdir(parents=True)
    (content / "streetscape.json").write_text(json.dumps({
        "version": 1,
        "cafe_terraces": {"furnish": True, "barriers": "wood",
                          "closed_umbrella_chance": 0.2},
        "sandwich_boards": [{"poi": "poi_osm_n1", "label": "Frisches Brot"}],
        "planters": [{"poi": "poi_osm_n1", "kind": "trough", "seed": 1,
                      "count": 2}],
        "traffic_signs": {"auto_osm": True,
                          "items": [{"poi": "poi_osm_n1", "kind": "parking"}]},
        "menu_cases": [{"poi": "poi_osm_n1", "text": "Tageskarte"}],
        "terrace_barriers": {"enabled": True, "style": "glass"},
        "ground_details": {"manholes": True},
        "awnings": {"enabled": True, "pois": ["poi_osm_n1"]},
    }))
    assert validate_streetscape(city) == []
    city_obj = SimpleNamespace(dir=city)
    assert load_streetscape(city_obj)["version"] == 1
    # Negative: unknown property and malformed POI are rejected.
    (content / "streetscape.json").write_text(json.dumps({
        "version": 1, "invented_key": [], "planters": [{"poi": "n1"}],
    }))
    errs = validate_streetscape(city)
    assert errs and any("invented_key" in e.format() or "poi" in e.format()
                        for e in errs)
    # Broken JSON / missing file fall back to empty content, never crash.
    (content / "streetscape.json").write_text("{broken")
    assert load_streetscape(city_obj) == {}
    (content / "streetscape.json").unlink()
    assert load_streetscape(city_obj) == {}


def test_streetscape_defaults_and_terrace_barrier_options() -> None:
    assert ground_option({}, "manholes") == (True, False)
    assert ground_option({"ground_details": {"manholes": True}},
                         "manholes") == (True, True)
    assert ground_option({"ground_details": {"manholes": False}},
                         "manholes") == (False, False)
    assert terrace_barriers({}) == (True, "auto")
    assert terrace_barriers({"cafe_terraces": {"barriers": "glass"}}) == \
        (True, "glass")
    assert terrace_barriers(
        {"terrace_barriers": {"enabled": False}}) == (False, "auto")


def test_er002_er007_terrace_furniture_and_umbrella_variants() -> None:
    env = make_env()
    placed, add = make_add(env)
    add_terrace_furniture(add, "n/1", 22.0, 22.0, 0)
    tables = [p for p in placed if p["catalog"] == "cafe_table"]
    chairs = [p for p in placed if p["catalog"] == "cafe_chair"]
    assert len(tables) == 1 and 2 <= len(chairs) <= 4
    for chair in chairs:
        assert math.hypot(chair["x"] - 22.0, chair["z"] - 22.0) <= 1.0
        assert chair["variant"] == tables[0]["variant"]
    assert tables[0]["variant"] in (0, 1)
    again, add2 = make_add(env)
    add_terrace_furniture(add2, "n/1", 22.0, 22.0, 0)
    assert again == placed                       # deterministic per seed/key
    calls = []
    add_terrace_furniture(lambda *a, **k: calls.append(a) or False,
                          "n/1", 0.0, 0.0, 0)
    assert len(calls) == 1                       # rejected table stops chairs
    # Umbrella content chance helper: closed state still deterministic.
    from citycompiler.process.streetscape_content import closed_umbrella_chance
    assert closed_umbrella_chance({}) == 0.2
    assert closed_umbrella_chance(
        {"cafe_terraces": {"closed_umbrella_chance": 1.0}}) == 1.0


def test_er004_sandwich_board_content_and_rejection() -> None:
    env = make_env()
    placed, add = make_add(env)
    assert place_sandwich_boards(env, {}, add) == 0   # absent list -> none
    content = {"sandwich_boards": [{"poi": "poi_shop",
                                    "label": "Frisches Brot" * 5}]}
    assert place_sandwich_boards(env, content, add) == 1
    board = placed[0]
    assert board["catalog"] == "sandwich_board"
    assert len(board["label"]) <= 40
    assert valid_pavement(env, board["x"], board["z"])
    assert not env.carriageway.covers(Point(board["x"], board["z"]))
    # Negative: all candidate pavement covered by water -> none.
    wet = make_env()
    wet.water = box(-100, -100, 200, 200)
    assert place_sandwich_boards(wet, content, make_add(wet)[1]) == 0
    # Deterministic placement.
    again, add_again = make_add(env)
    assert place_sandwich_boards(env, content, add_again) == 1
    assert again == placed


def test_er006_planter_variants_and_deterministic_colour() -> None:
    env = make_env()
    placed, add = make_add(env)
    assert place_planter_entries(env, {}, add) == 0
    kinds = ("trough", "tree_box", "tub", "box", "potted")
    entries = [{"poi": "poi_shop", "kind": kind, "seed": 1, "count": 1}
               for kind in kinds]
    content = {"planters": entries}
    assert place_planter_entries(env, content, add) == 5
    by_id = {p["id"]: p for p in placed}
    for idx, kind in enumerate(kinds):
        base = KIND_VARIANT["planter"][kind]
        item = by_id[f"pr_planter_poi_shop_{idx}_0"]
        assert item["variant"] == base + 5 * ((1 + idx) % 4)
        assert valid_pavement(env, item["x"], item["z"])
    again, add2 = make_add(env)
    place_planter_entries(env, content, add2)
    assert again == placed
    # OSM barrier=planter row and negative empty/blocked source.
    env.layers.planters = [
        {"id": "n/9", "points": [[24.0, 22.0], [26.0, 22.0],
                                 [26.0, 23.0], [24.0, 23.0]]}]
    osm_placed, add_osm = make_add(env)
    assert place_osm_planters(env, add_osm) == 1
    assert osm_placed[0]["catalog"] == "planter"
    assert osm_placed[0]["variant"] % 5 == KIND_VARIANT["planter"]["trough"]
    assert place_osm_planters(env, lambda *a, **k: False) == 0
    empty = make_env()
    assert place_osm_planters(empty, make_add(empty)[1]) == 0


def test_er008_display_racks_content_gating() -> None:
    env = make_env()
    placed, add = make_add(env)
    assert place_display_racks(env, {}, add) == 0
    content = {"display_racks": [
        {"poi": "poi_shop", "kind": "spinner", "count": 1},
        {"poi": "poi_cafe", "kind": "rail", "count": 1},
    ]}
    assert place_display_racks(env, content, add) == 2
    assert sorted(p["variant"] for p in placed) == [
        KIND_VARIANT["display_rack"]["rail"],
        KIND_VARIANT["display_rack"]["spinner"]]
    assert all(valid_pavement(env, p["x"], p["z"]) for p in placed)
    again, add2 = make_add(env)
    place_display_racks(env, content, add2)
    assert again == placed


def test_er017_er018_beer_tables_and_canopy_stall() -> None:
    env = make_env()
    placed, add = make_add(env)
    assert place_beer_tables(env, {}, add) == 0   # plain/none -> none
    assert place_canopy_stalls(env, {}, add) == 0
    env.pois["poi_bier"] = {"id": "poi_bier", "x": 24.0, "z": 21.0,
                            "tags": {"amenity": "biergarten"}}
    env.pois["poi_rest"] = {"id": "poi_rest", "x": 46.0, "z": 21.0,
                            "tags": {"amenity": "restaurant",
                                     "outdoor_seating": "yes"}}
    env.pois["poi_plain_rest"] = {"id": "poi_plain_rest", "x": 46.0,
                                  "z": 34.0,
                                  "tags": {"amenity": "restaurant"}}
    n = place_beer_tables(env, {}, add)
    assert n >= 1
    assert {p["catalog"] for p in placed} == {"beer_table_set"}
    assert not any("plain_rest" in p["id"] for p in placed)
    # Content opt-in for any POI, with requested count.
    placed.clear()
    env.pois = {k: v for k, v in env.pois.items()
                if k in ("poi_shop", "poi_cafe")}
    content = {"beer_table_sets": [{"poi": "poi_shop", "count": 2,
                                    "seed": 3}]}
    assert place_beer_tables(env, content, add) == 2
    assert {p["catalog"] for p in placed} == {"beer_table_set"}

    stalls, add_stall = make_add(env)
    content = {"cafe_canopy_stalls": [{"poi": "poi_cafe", "label": "Kaffee"}]}
    assert place_canopy_stalls(env, content, add_stall) == 1
    stall = [p for p in stalls if p["catalog"] == "cafe_canopy_stall"]
    assert len(stall) == 1 and stall[0]["label"] == "Kaffee"
    assert valid_pavement(env, stall[0]["x"], stall[0]["z"])
    stools = [p for p in stalls if p["catalog"] == "bar_stool"]
    assert len(stools) == 3
    assert all(math.hypot(s["x"] - stall[0]["x"],
                          s["z"] - stall[0]["z"]) < 2.0 for s in stools)
    # Negative: absent content -> no stall; unknown POI -> no stall.
    assert place_canopy_stalls(env, {}, make_add(env)[1]) == 0
    assert place_canopy_stalls(
        env, {"cafe_canopy_stalls": [{"poi": "poi_missing"}]},
        make_add(env)[1]) == 0


def test_er018_newsstand_kiosk_gating() -> None:
    env = make_env()
    _, add = make_add(env)
    assert place_newsstands(env, {}, add) == 0
    content = {"newsstand_kiosks": [{"poi": "poi_shop"}]}
    placed, add2 = make_add(env)
    assert place_newsstands(env, content, add2) == 1
    assert placed[0]["catalog"] == "newsstand_kiosk"
    assert valid_pavement(env, placed[0]["x"], placed[0]["z"])


def test_er019_er020_traffic_signs_pylons_and_columns() -> None:
    env = make_env()
    placed, add = make_add(env)
    assert place_traffic_signs(env, {}, add) == 0   # missing data fallback
    assert place_directory_pylons(env, {}, add) == 0
    assert place_advertising_columns(env, {}, add) == 0
    for kind, expected in (("pedestrian_zone", 0), ("no_entry", 1),
                           ("parking", 2), ("arrow", 3), ("speed", 4),
                           ("no-entry", 1), ("unknown", 0), (None, 0)):
        assert _sign_variant(kind) == expected
    content = {
        "traffic_signs": {"auto_osm": False,
                          "items": [{"poi": "poi_shop", "kind": "no_entry"}]},
        "directory_pylons": [
            {"poi": "poi_shop", "panels": 5},
            {"poi": "poi_cafe", "panels": 1},      # clamped to 3 panels
        ],
        "advertising_columns": [{"poi": "poi_cafe"}],
    }
    assert place_traffic_signs(env, content, add) == 1
    assert placed[-1]["catalog"] == "traffic_sign"
    assert placed[-1]["variant"] == 1
    assert place_directory_pylons(env, content, add) == 2
    pylon_variants = sorted(p["variant"] for p in placed
                            if p["catalog"] == "directory_pylon")
    assert pylon_variants == [0, 2]              # panels-3, clamped 3..5
    assert place_advertising_columns(env, content, add) == 1
    assert placed[-1]["catalog"] == "advertising_column"
    assert all(valid_pavement(env, p["x"], p["z"]) for p in placed
               if p["catalog"] in ("traffic_sign", "advertising_column"))
    # OSM traffic_sign auto mode, only recognised kinds and pavement only.
    env.layers.traffic_signs = [
        {"id": "n/1", "points": [[24.0, 21.0]],
         "tags": {"traffic_sign": "pedestrian_zone"}},
        {"id": "n/2", "points": [[25.0, 21.0]],
         "tags": {"traffic_sign": "other"}},
        {"id": "n/3", "points": [[80.0, 10.0]],
         "tags": {"traffic_sign": "parking"}},      # in water -> rejected
    ]
    auto_placed, add_auto = make_add(env)
    auto = {"traffic_signs": {"auto_osm": True, "items": []}}
    assert place_traffic_signs(env, auto, add_auto) == 1
    assert auto_placed[0]["variant"] == 0
    assert valid_pavement(env, auto_placed[0]["x"], auto_placed[0]["z"])


def test_er021_er023_er025_facade_props_gating_and_boundaries() -> None:
    env = make_env()
    placed, add = make_add(env)
    assert add_awnings(env, {}, add) == 0
    assert add_wall_lanterns(env, {}, add) == 0
    assert add_flower_boxes(env, {}, add) == 0
    assert add_hanging_baskets(env, {}, add) == 0
    assert add_menu_cases(env, {}, add) == 0
    content = {
        "awnings": {"enabled": True, "chance": 1.0},
        "wall_lanterns": {"enabled": True, "chance": 1.0},
        "flower_boxes": {"enabled": True, "chance": 1.0},
        "hanging_baskets": {"enabled": True, "chance": 1.0},
        "menu_cases": [{"poi": "poi_cafe", "text": "Tageskarte"}],
    }
    assert add_awnings(env, content, add) == 2
    awnings = [p for p in placed if p["catalog"] == "awning"]
    shop_cafe = [b for b in env.buildings if b.poi in ("poi_shop", "poi_cafe")]
    for a in awnings:
        assert any(_near_boundary(b, a["x"], a["z"]) for b in shop_cafe)
        assert a["variant"] in (0, 1, 2, 3)
        assert 1.4 <= a["scale"] <= 3.2
    # Residential / dark buildings never receive awnings.
    assert all(not _near_boundary(env.buildings[2], a["x"], a["z"])
               for a in awnings)

    placed.clear()
    assert add_wall_lanterns(env, content, add) > 0
    lanterns = [p for p in placed if p["catalog"] == "wall_lantern"]
    windowed = [b for b in env.buildings if b.windows]
    assert all(any(_near_boundary(b, p["x"], p["z"]) for b in windowed)
               for p in lanterns)
    assert all(not _near_boundary(env.buildings[3], p["x"], p["z"])
               for p in lanterns)

    placed.clear()
    assert add_flower_boxes(env, content, add) == 12
    boxes = [p for p in placed if p["catalog"] == "flower_box"]
    eligible = [b for b in env.buildings if b.windows and b.levels >= 2]
    for p in boxes:
        near = Point(p["x"], p["z"])
        assert any(b.footprint.exterior.distance(near) <= 0.2
                   for b in eligible), p
        assert p["y_offset"] == 3.0 + 0.82
        assert p["variant"] in range(5)
        assert 0.6 <= p["scale"] <= 1.0
    # Non-window and single-storey buildings get no boxes.
    for p in boxes:
        near = Point(p["x"], p["z"])
        for b in env.buildings:
            if not b.windows or b.levels < 2:
                assert b.footprint.exterior.distance(near) > 0.2

    placed.clear()
    assert add_hanging_baskets(env, content, add) == 2
    assert {p["catalog"] for p in placed} == {"hanging_basket"}

    placed.clear()
    assert add_menu_cases(env, content, add) == 1
    case = placed[0]
    assert case["catalog"] == "menu_case"
    assert case["label"] == "Tageskarte"
    assert _near_boundary(env.buildings[1], case["x"], case["z"])
    placed.clear()
    long_text = "  " + "Speisekarte " * 5 + "  "
    assert add_menu_cases(
        env, {"menu_cases": [{"poi": "poi_cafe", "text": long_text}]},
        add) == 1
    assert placed[0]["label"] == long_text.strip()[:40]
    assert add_menu_cases(
        env, {"menu_cases": [{"poi": "poi_missing"}]}, add) == 0
    # Disabled switches yield nothing.
    for fn in (add_awnings, add_wall_lanterns, add_flower_boxes,
               add_hanging_baskets):
        assert fn(env, {"awnings": {"enabled": False},
                        "wall_lanterns": {"enabled": False},
                        "flower_boxes": {"enabled": False},
                        "hanging_baskets": {"enabled": False}}, add) == 0


def test_facade_poi_scope_limits_to_listed_buildings() -> None:
    env = make_env()
    scoped = {
        "awnings": {"enabled": True, "chance": 1.0, "pois": ["poi_shop"]},
        "wall_lanterns": {"enabled": True, "chance": 1.0,
                          "pois": ["poi_shop"]},
        "flower_boxes": {"enabled": True, "chance": 1.0,
                         "pois": ["poi_shop"]},
        "hanging_baskets": {"enabled": True, "chance": 1.0,
                            "pois": ["poi_shop"]},
    }
    shop = env.buildings[0]
    placed, add = make_add(env)
    assert add_awnings(env, scoped, add) == 1
    assert all(_near_boundary(shop, p["x"], p["z"]) for p in placed)
    placed.clear()
    assert add_wall_lanterns(env, scoped, add) > 0
    assert all(_near_boundary(shop, p["x"], p["z"]) for p in placed)
    placed.clear()
    assert add_flower_boxes(env, scoped, add) == 4
    for p in placed:
        assert shop.footprint.exterior.distance(Point(p["x"], p["z"])) <= 0.2
        for other in env.buildings[1:]:
            assert other.footprint.exterior.distance(
                Point(p["x"], p["z"])) > 0.2
    placed.clear()
    assert add_hanging_baskets(env, scoped, add) == 1
    assert all(_near_boundary(shop, p["x"], p["z"]) for p in placed)

    # Negative: a scope that matches no POI/building places nothing.
    missing = {
        key: {**value, "pois": ["poi_missing"]}
        for key, value in scoped.items()
    }
    placed, add = make_add(env)
    for fn in (add_awnings, add_wall_lanterns, add_flower_boxes,
               add_hanging_baskets):
        assert fn(env, missing, add) == 0
    assert placed == []


def test_er022_tree_pits_only_on_paved_and_out_of_water() -> None:
    env = make_env()
    trees = [
        {"catalog": "tree", "id": "t_paved", "pos": [0.0, 0.0, 0.0],
         "rot": 0.2},
        {"catalog": "tree", "id": "t_soil", "pos": [-30.0, 0.0, -30.0],
         "rot": 0.0},
    ]
    placed, add = make_add(env)
    assert add_tree_pits(env, {}, trees, add) == 1
    assert placed[0]["catalog"] == "tree_grate"
    assert placed[0]["variant"] in (0, 1, 2)
    assert add_tree_pits(env, {"tree_pits": {"enabled": False}},
                         trees, add) == 0
    assert add_tree_pits(env, {"tree_pits": {"chance": 0.0}}, trees,
                         add) == 0
    # Water covering the only paved tree spot -> skipped.
    wet = make_env()
    wet.water = box(-1, -1, 1, 1)
    assert add_tree_pits(wet, {"tree_pits": {"chance": 1.0}}, trees,
                         make_add(wet)[1]) == 0


def test_er011_ground_details_paved_only_deterministic() -> None:
    env = make_env()
    placed, add = make_add(env)
    n_manholes = add_manholes(env, {}, add)
    drain_placed, add_drains = make_add(env)
    n_drains = add_storm_drains(env, {}, add_drains)
    assert n_manholes > 0 and n_drains > 0
    assert all(env.paved.covers(Point(p["x"], p["z"])) for p in placed)
    assert all(env.paved.covers(Point(p["x"], p["z"]))
               for p in drain_placed)
    assert all(not env.water.covers(Point(p["x"], p["z"]))
               for p in placed + drain_placed)
    assert all(not env.carriageway.covers(Point(p["x"], p["z"]))
               for p in placed + drain_placed)
    _, add2 = make_add(env)
    assert add_manholes(env, {}, add2) == n_manholes
    assert add_manholes(env, {"ground_details": {"manholes": False}},
                        add2) == 0
    assert add_storm_drains(env, {"ground_details": {"storm_drains": False}},
                            add2) == 0

    # Asphalt-only negative control: absent defaults to non-asphalt only.
    road = box(0, 0, 60, 60)
    empty = Polygon()
    asphalt = StreetEnv(
        frame=SimpleNamespace(chunk_size=250), work_dir=Path("."),
        chunk_root=Path("."), chunk_size=250,
        layers=SimpleNamespace(planters=[], traffic_signs=[]),
        pois={}, buildings=[],
        built=empty, carriageway=empty, water=empty,
        paved_areas=[PavedArea(road, "asphalt", "road", {}, "r1")],
        road_areas=[PavedArea(road, "asphalt", "road", {}, "r1")],
        walkable=road, paved=road,
    )
    _, add_a = make_add(asphalt)
    assert add_manholes(asphalt, {}, add_a) == 0
    assert add_storm_drains(asphalt, {}, add_a) == 0
    seeded = {"ground_details": {"manholes": True, "storm_drains": True}}
    assert add_manholes(asphalt, seeded, add_a) > 0
    assert add_storm_drains(asphalt, seeded, add_a) > 0


def test_er013_er024_bicycles_barriers_and_opening() -> None:
    env = make_env()
    placed, add = make_add(env)
    n = add_bicycles_for_rack(add, "pr_rack", 22.0, 22.0, 0.4)
    assert 2 <= n <= 4
    assert _counts(placed) == {"bicycle": n}
    for p in placed:
        assert math.hypot(p["x"] - 22.0, p["z"] - 22.0) <= 0.8
    again, add2 = make_add(env)
    assert add_bicycles_for_rack(add2, "pr_rack", 22.0, 22.0, 0.4) == n
    assert again == placed
    assert add_bicycles_for_rack(lambda *a, **k: False, "pr_rack",
                                 0.0, 0.0, 0.0) == 0

    spots = {"n/1": [(20.0, 20.0), (22.0, 20.0), (21.0, 21.0)]}
    barrier_placed, add_b = make_add(env)
    count = add_terrace_barriers(env, {}, add_b, spots)
    assert count >= 5
    barriers = [p for p in barrier_placed
                if p["catalog"] == "terrace_barrier"]
    assert all(env.walkable.covers(Point(p["x"], p["z"])) for p in barriers)
    assert all(env.paved.covers(Point(p["x"], p["z"])) for p in barriers)
    # The seeded gap leaves one angular opening in the loop.
    cx = sum(p[0] for p in spots["n/1"]) / 3
    cz = sum(p[1] for p in spots["n/1"]) / 3
    angles = sorted(math.atan2(p["z"] - cz, p["x"] - cx) for p in barriers)
    gaps = [((angles[(i + 1) % len(angles)] - angles[i]) % (2 * math.pi))
            for i in range(len(angles))]
    step = 2 * math.pi / (len(barriers) + 1)
    assert max(gaps) > step * 1.5
    _, add_off = make_add(env)
    assert add_terrace_barriers(env, {"terrace_barriers": {"enabled": False}},
                                add_off, spots) == 0
    assert add_terrace_barriers(env, {"cafe_terraces": {"barriers": False}},
                                add_off, spots) == 0
    glass_placed, add_style = make_add(env)
    add_terrace_barriers(env, {"terrace_barriers": {"style": "glass"}},
                         add_style, spots)
    glass = [p for p in glass_placed if p["catalog"] == "terrace_barrier"]
    assert glass and all(p["variant"] == TERRACE_STYLE_VARIANT["glass"]
                         for p in glass)


def test_er014_er015_er016_existing_prop_types_mapped() -> None:
    # All existing OSM-generated rows map to renderable prop catalogues.
    assert props_mod.FURNITURE["bicycle_parking"] == "bicycle_parking"
    assert props_mod.FURNITURE["waste_basket"] == "waste_basket"
    assert props_mod.FURNITURE["vending_machine"] == "vending_machine"
    assert props_mod.FURNITURE["post_box"] == "post_box"
    assert props_mod.FURNITURE["bench"] == "bench"


def test_apply_street_dressing_empty_content_defaults() -> None:
    env = make_env()
    placed, add = make_add(env)
    counts = apply_street_dressing(env, {}, [], add, {})
    assert counts["manhole_cover"] > 0 and counts["storm_drain"] > 0
    for key in ("planter", "sandwich_board", "display_rack",
                "beer_table_set", "cafe_canopy_stall", "newsstand_kiosk",
                "awning", "wall_lantern", "flower_box", "hanging_basket",
                "menu_case", "tree_grate", "terrace_barrier", "traffic_sign",
                "directory_pylon", "advertising_column"):
        assert counts[key] == 0, key
    assert {p["catalog"] for p in placed} <= {"manhole_cover", "storm_drain"}


def test_er010_paving_classes_and_way_collection() -> None:
    assert widths.paving_class({"highway": "pedestrian"}, "road",
                               "pedestrian") == "fan_cobble"
    assert widths.paving_class({}, "plaza", "plaza") == "fan_cobble"
    assert widths.paving_class({"highway": "footway"}, "road",
                               "footway") == "slabs"
    assert widths.paving_class({"surface": "sett"}, "road",
                               "residential") == "small_setts"
    assert widths.paving_class({"surface": "paving_stones"}, "road",
                               "residential") == "slabs"
    assert widths.paving_class({"surface": "cobblestone"}, "road",
                               "residential") == "fan_cobble"
    assert widths.paving_class({}, "road", "primary") == "asphalt"
    assert widths.sidewalk_paving({"surface:sidewalk": "asphalt"},
                                  "asphalt") == "asphalt"
    assert widths.sidewalk_paving({"surface": "asphalt"},
                                  "asphalt") == "slabs"
    assert widths.sidewalk_paving({}, "fan_cobble") == "fan_cobble"
    layers = SimpleNamespace(
        highways=[{"id": "w/1", "tags": {"highway": "pedestrian",
                                         "surface": "sett"},
                   "points": [[0, 0], [10, 0]]}],
        plazas=[{"id": "w/2", "tags": {}, "points":
                 [[0, 0], [5, 0], [5, 5], [0, 5]]}],
        railways=[], man_made=[],
    )
    ways = collect_ways(layers, Polygon())
    assert [w.paving for w in ways] == ["small_setts", "fan_cobble"]
    assert roads_mesh._group_paving([ways[0]]) == "small_setts"
    bad = collect_ways(SimpleNamespace(
        highways=[{"id": "w/3", "tags": {"highway": "primary"},
                   "points": [[0, 0], [10, 0]]}],
        plazas=[], railways=[], man_made=[]), Polygon())
    assert roads_mesh._group_paving(bad) == "asphalt"
