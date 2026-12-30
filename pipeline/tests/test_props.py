"""A1.10 props and vegetation tests against the fixture city."""

import json
from pathlib import Path

import math
import pytest
from shapely import wkt as shp_wkt
from shapely.geometry import LineString, Point, Polygon
from shapely.ops import unary_union

from citycompiler import config
from citycompiler.process import props as props_mod
from citycompiler.process.buildings_osm import final_height
from citycompiler.process.widths import car_width, road_class

WORK = Path(__file__).resolve().parents[2] / "cities" / "_fixture" / "build"


@pytest.fixture(scope="module")
def props():
    city = config.load("_fixture")
    from shapely.geometry import box

    area = config.resolve_area(city, "box:test")
    qa = props_mod.run_props(city, area, WORK / "work")
    list_ = json.loads((WORK / "work" / "props" / "props.json").read_text())
    return city, qa, list_


def _counts(props_list) -> dict:
    out: dict[str, int] = {}
    for p in props_list:
        out[p["catalog"]] = out.get(p["catalog"], 0) + 1
    return out


def test_counts(props) -> None:
    _city, qa, list_ = props
    counts = _counts(list_)
    assert counts == qa["counts"]
    assert counts["bench"] == 2
    assert counts["waste_basket"] == 2      # bins beside benches
    assert counts["fountain"] == 1
    assert counts["tree"] >= 40             # 20 OSM + rows + park poisson
    assert 50 <= counts["car_parked"] <= 110    # ~35% of 160 slots, full-footprint fit


def test_deterministic(props) -> None:
    _city, _qa, list_ = props
    city = config.load("_fixture")
    from shapely.geometry import box

    area = config.resolve_area(city, "box:test")
    props_mod.run_props(city, area, WORK / "work")
    again = json.loads((WORK / "work" / "props" / "props.json").read_text())
    assert again == list_


def _exclusion(props_city):
    """(footprints, carriageway, water) as the stage builds them."""
    layers = props_mod.__dict__  # not used; recompute directly
    from citycompiler.process.inputs import load_layers
    from citycompiler.process import roads as roads_mod

    frame = roads_mod.city_frame(props_city)
    layers = load_layers(props_city, frame)
    footprints = []
    for name in ("index.json", "index_osm.json"):
        p = WORK / "work" / "buildings" / name
        if p.is_file():
            for e in json.loads(p.read_text()):
                if e.get("footprint"):
                    footprints.append(shp_wkt.loads(e["footprint"]))
    built = unary_union([f.buffer(0.3) for f in footprints])
    car = unary_union([LineString(r["points"]).buffer(car_width(r["tags"]) / 2)
                       for r in layers.highways
                       if road_class(r["tags"]) in props_mod.CAR_CLASSES])
    water = unary_union([shp_wkt.loads(b["poly"])
                         for b in json.loads(
                             (WORK / "work" / "water" / "bodies.json")
                             .read_text())])
    return built, car, water


def test_no_prop_in_footprint_or_carriageway(props) -> None:
    city, _qa, list_ = props
    built, car, water = _exclusion(city)
    bad = []
    for p in list_:
        if p["catalog"] == "car_parked":
            continue                       # parked cars may sit on roads
        pt = Point(p["pos"][0], p["pos"][2])
        if built.covers(pt) or car.covers(pt) or water.covers(pt):
            bad.append(p["id"])
    assert bad == []


def test_tree_row_spacing(props) -> None:
    _city, _qa, list_ = props
    row = [p for p in list_ if p["id"].startswith("pr_w/200090_t")]
    assert len(row) >= 3
    pts = [(p["pos"][0], p["pos"][2]) for p in row]
    for a, b in zip(pts, pts[1:]):
        assert math.hypot(a[0] - b[0], a[1] - b[1]) == pytest.approx(8.0, abs=0.5)


def test_park_trees_min_distance(props) -> None:
    _city, _qa, list_ = props
    park = [p for p in list_ if p["id"].startswith("pr_park_w/200050")]
    assert len(park) >= 10
    for i, a in enumerate(park):
        for b in park[i + 1:]:
            d = math.hypot(a["pos"][0] - b["pos"][0],
                           a["pos"][2] - b["pos"][2])
            assert d >= 13.9, (a["id"], b["id"], d)


def test_park_trees_avoid_paths(props) -> None:
    city, _qa, list_ = props
    from citycompiler.process.inputs import load_layers
    from citycompiler.process import roads as roads_mod

    frame = roads_mod.city_frame(city)
    layers = load_layers(city, frame)
    paths = unary_union([LineString(r["points"]).buffer(props_mod.PATH_CLEAR)
                         for r in layers.highways
                         if road_class(r["tags"]) in props_mod.FOOT_CLASSES])
    for p in [p for p in list_ if p["id"].startswith("pr_park_w/200050")]:
        assert paths.distance(Point(p["pos"][0], p["pos"][2])) >= 1.4, p["id"]


def test_lamps_alternate_sides(props) -> None:
    _city, _qa, list_ = props
    lamps = [p for p in list_ if p["catalog"] == "lamp_street"]
    assert len(lamps) >= 10
    for p in lamps:
        assert p["id"].rsplit("_", 1)[1].isdigit()
    # same-way, same-parity lamps are ~56 m apart (28 m alternating)
    by_way: dict[str, list] = {}
    for p in lamps:
        way, k = p["id"][len("pr_lamp_"):].rsplit("_", 1)
        by_way.setdefault((way, int(k) % 2), []).append(p)
    checked = 0
    for (way, _parity), group in by_way.items():
        group.sort(key=lambda p: int(p["id"].rsplit("_", 1)[1]))
        for a, b in zip(group, group[1:]):
            d = math.hypot(a["pos"][0] - b["pos"][0],
                           a["pos"][2] - b["pos"][2])
            assert d >= 27.0, (way, d)
            checked += 1
    assert checked > 0


def test_parked_cars_inside_lot(props) -> None:
    city, _qa, list_ = props
    from citycompiler.process.inputs import load_layers
    from citycompiler.process import roads as roads_mod

    frame = roads_mod.city_frame(city)
    layers = load_layers(city, frame)
    lots = {r["id"]: Polygon(r["points"]).buffer(0)
            for r in layers.pois if r["tags"].get("amenity") == "parking"
            and len(r["points"]) >= 3}
    cars = [p for p in list_ if p["catalog"] == "car_parked"]
    assert cars
    for p in cars:
        way = p["id"][len("pr_car_"):].rsplit("_", 1)[0]
        poly = lots.get(way) or _car_lane_poly(city, p)
        fp = props_mod._car_footprint(
            p["pos"][0], p["pos"][2], p["rot"])
        # props stores rot rounded to 3 decimals; allow a 1 cm tolerance.
        assert poly is not None and poly.buffer(0.01).covers(fp), p["id"]
    # Negative control: the unrotated footprint helper still makes a 2.5 x 5 m box.
    box = props_mod._car_footprint(0.0, 0.0, 0.0)
    assert box.area == pytest.approx(props_mod.CAR_W * props_mod.CAR_L)


def test_parked_cars_clear_buildings_and_water(props) -> None:
    city, _qa, list_ = props
    built, _car, water = _exclusion(city)
    for p in list_:
        if p["catalog"] != "car_parked":
            continue
        fp = props_mod._car_footprint(p["pos"][0], p["pos"][2], p["rot"])
        assert not built.intersects(fp), p["id"]
        assert not water.intersects(fp), p["id"]


def _car_lane_poly(city, p):
    from citycompiler.process.inputs import load_layers
    from citycompiler.process import roads as roads_mod

    frame = roads_mod.city_frame(city)
    layers = load_layers(city, frame)
    way = p["id"][len("pr_carlane_"):].rsplit("_", 2)[0]
    for r in layers.highways:
        if r["id"] == way:
            return LineString(r["points"]).buffer(
                car_width(r["tags"]) / 2 + 0.01)
    return None


def test_wall_fountain_faces_square() -> None:
    """R16: a wall fountain turns its +Z face away from the nearest wall."""
    # Wall along local X (rot 0) -> +Z normal points toward +Z.
    wall = [(0.0, 0.0, 0.0)]
    north = {"catalog": "fountain", "pos": [0.0, 0.0, 2.0], "rot": 9.0}
    south = {"catalog": "fountain", "pos": [0.0, 0.0, -2.0], "rot": 9.0}
    far = {"catalog": "fountain", "pos": [30.0, 0.0, 0.0], "rot": 1.25}
    bench = {"catalog": "bench", "pos": [0.0, 0.0, 1.0], "rot": 9.0}
    props_mod.orient_wall_fountains([north, south, far, bench], wall)
    assert north["rot"] == pytest.approx(0.0, abs=1e-3)
    assert abs(abs(south["rot"]) - math.pi) < 1e-3
    assert far["rot"] == 1.25          # no wall nearby -> unchanged
    assert bench["rot"] == 9.0         # only fountains are oriented
    # Negative control: an empty wall list leaves every rotation untouched.
    other = {"catalog": "fountain", "pos": [0.0, 0.0, 2.0], "rot": 4.0}
    props_mod.orient_wall_fountains([other], [])
    assert other["rot"] == 4.0
    # Rotated wall runs along local Z -> +Z normal points toward +X.
    rotated = [(0.0, 0.0, math.pi / 2)]
    east = {"catalog": "fountain", "pos": [2.0, 0.0, 0.0], "rot": 9.0}
    west = {"catalog": "fountain", "pos": [-2.0, 0.0, 0.0], "rot": 9.0}
    props_mod.orient_wall_fountains([east, west], rotated)
    assert east["rot"] == pytest.approx(math.pi / 2, abs=1e-3)
    assert west["rot"] == pytest.approx(-math.pi / 2, abs=1e-3)


def test_positions_on_terrain(props) -> None:
    city, _qa, list_ = props
    from citycompiler.frame import Frame

    frame = Frame(city["frame"])
    chunk_root = WORK / "chunks"
    for p in list_:
        expected = final_height(chunk_root, p["pos"][0], p["pos"][2], 250)
        assert p["pos"][1] == pytest.approx(expected, abs=0.05), p["id"]
        # Storm drains/manholes sit on the riverside paved footway where the
        # valley terrain legitimately drops slightly below -3 m.
        assert -6.0 < p["pos"][1] < 40.0
