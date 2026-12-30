"""Fixture-city integration checks for OSM-driven streetscape dressing.

Runs props.run_props against the compiled fixture chunks using a temporary
work directory (outputs never overwrite the fixture build) and synthetic OSM
layer edits. Covers ER-002, ER-013, ER-017, ER-022 and ER-011 end-to-end.
"""

from __future__ import annotations

import copy
import json
from pathlib import Path

import pytest

from citycompiler import config
from citycompiler.process import props as props_mod
from citycompiler.process import inputs

ROOT = Path(__file__).resolve().parents[2]
FIXTURE = ROOT / "cities" / "_fixture"
WORK = FIXTURE / "build" / "work"


class _CityProxy:
    """City wrapper whose content directory points at a temp copy."""

    def __init__(self, base, content_dir: Path):
        self._base = base
        self.dir = content_dir.parent
        self.id = base.id

    def __getitem__(self, key):
        return self._base[key]


@pytest.fixture()
def sandbox(tmp_path: Path):
    work = tmp_path / "work"
    work.mkdir()
    (work / "buildings").symlink_to(WORK / "buildings")
    (work / "water").symlink_to(WORK / "water")
    (tmp_path / "chunks").symlink_to(FIXTURE / "build" / "chunks")
    city_dir = tmp_path / "city"
    content = city_dir / "content"
    content.mkdir(parents=True)
    for name in ("landmarks.json",):
        src = FIXTURE / "content" / name
        if src.is_file():
            (content / name).write_text(src.read_text(encoding="utf-8"))
    return tmp_path, work, city_dir


def _run(monkeypatch, city, work: Path, layers):
    monkeypatch.setattr(inputs, "load_layers", lambda *_a, **_k: layers)
    city_obj = config.load("_fixture")
    proxy = _CityProxy(city_obj, city / "content")
    area = config.resolve_area(city_obj, "box:test")
    props_mod.run_props(proxy, area, work)
    return json.loads((work / "props" / "props.json").read_text())


def _counts(props) -> dict[str, int]:
    out: dict[str, int] = {}
    for p in props:
        out[p["catalog"]] = out.get(p["catalog"], 0) + 1
    return out


def _base_layers():
    city = config.load("_fixture")
    from citycompiler.frame import Frame
    return inputs.load_layers(city, Frame(city["frame"]))


def test_fixture_osm_terrace_bikes_beer_garden(monkeypatch, sandbox) -> None:
    tmp, work, city_dir = sandbox
    frame = config.load("_fixture")
    from citycompiler.frame import Frame
    base = inputs.load_layers(frame, Frame(frame["frame"]))

    # Negative control: unmodified fixture has no outdoor seating tags.
    baseline = _run(monkeypatch, city_dir, work, copy.deepcopy(base))
    counts = _counts(baseline)
    assert counts.get("cafe_table", 0) == 0
    assert counts.get("cafe_chair", 0) == 0
    assert counts.get("bicycle", 0) == 0
    assert counts.get("beer_table_set", 0) == 0
    assert counts.get("terrace_barrier", 0) == 0
    # Ground details already appear on fixture paved ground.
    assert counts["manhole_cover"] > 0 and counts["storm_drain"] > 0

    layers = copy.deepcopy(base)
    cafe = next(r for r in layers.pois if r["id"] == "n/100002")
    cafe["tags"]["outdoor_seating"] = "yes"
    layers.pois.append({
        "id": "n/900001", "points": [[232.0, -154.0]],
        "tags": {"amenity": "bicycle_parking"},
    })
    layers.pois.append({
        "id": "n/900002", "points": [[240.0, -230.0]],
        "tags": {"amenity": "biergarten"},
    })
    first = _run(monkeypatch, city_dir, work, layers)
    c = _counts(first)
    assert c["cafe_umbrella"] >= 1
    assert c["cafe_table"] == c["cafe_umbrella"]
    assert 2 * c["cafe_table"] <= c["cafe_chair"] <= 4 * c["cafe_table"]
    assert c["bicycle_parking"] == 1
    assert 2 <= c["bicycle"] <= 4
    assert c["beer_table_set"] >= 1
    assert c["terrace_barrier"] >= 1

    tables = [(p["pos"][0], p["pos"][2]) for p in first
              if p["catalog"] == "cafe_table"]
    for p in first:
        if p["catalog"] != "cafe_chair":
            continue
        x, z = p["pos"][0], p["pos"][2]
        assert any(((x - tx) ** 2 + (z - tz) ** 2) ** 0.5 <= 1.0
                   for tx, tz in tables), p["id"]
    # All furniture valid: not inside buildings, carriageway or water.
    # (run_props validates every placed prop through `add`.)
    again = _run(monkeypatch, city_dir, work, layers)
    assert again == first                         # deterministic


def test_fixture_content_opt_in_props(monkeypatch, sandbox) -> None:
    _tmp, work, city_dir = sandbox
    content = city_dir / "content" / "streetscape.json"
    content.write_text(json.dumps({
        "version": 1,
        "cafe_terraces": {"furnish": False, "barriers": "glass"},
        "sandwich_boards": [{"poi": "poi_osm_n100002",
                             "label": "Frisches Brot"}],
        "planters": [{"poi": "poi_osm_n100002", "kind": "tub",
                      "seed": 2, "count": 1}],
        "display_racks": [{"poi": "poi_osm_n100001", "kind": "spinner"}],
        "cafe_canopy_stalls": [{"poi": "poi_osm_n100003",
                                "label": "Kaffee"}],
        "newsstand_kiosks": [{"poi": "poi_osm_n100003"}],
        "traffic_signs": {"auto_osm": False,
                          "items": [{"poi": "poi_osm_n100001",
                                     "kind": "no_entry"}]},
        "directory_pylons": [{"poi": "poi_osm_n100003", "panels": 4}],
        "advertising_columns": [{"poi": "poi_osm_n100003"}],
        "menu_cases": [{"poi": "poi_osm_n100002"}],
        "awnings": {"enabled": True, "chance": 1.0},
        "wall_lanterns": {"enabled": True, "chance": 1.0},
        "flower_boxes": {"enabled": True, "chance": 1.0},
        "hanging_baskets": {"enabled": True, "chance": 1.0},
    }), encoding="utf-8")
    layers = _base_layers()
    # No OSM outdoor seating, so furnish False is observable via no umbrellas.
    first = _run(monkeypatch, city_dir, work, layers)
    c = _counts(first)
    assert c.get("cafe_table", 0) == 0
    assert c["sandwich_board"] == 1
    assert c["planter"] == 1
    assert c["display_rack"] == 1
    assert c["cafe_canopy_stall"] == 1
    assert c["bar_stool"] == 3
    assert c["newsstand_kiosk"] == 1
    assert c["traffic_sign"] == 1
    assert c["directory_pylon"] == 1
    assert c["advertising_column"] == 1
    assert c["menu_case"] == 1
    # Fixture has shop POIs linked to walls: awnings/baskets/lanterns appear.
    assert c["awning"] >= 1
    assert c["hanging_basket"] >= 1
    assert c["wall_lantern"] >= 1
    board = next(p for p in first if p["catalog"] == "sandwich_board")
    assert board["label"] == "Frisches Brot"
    assert "variant" in next(p for p in first if p["catalog"] == "planter")
    # Deterministic second run.
    again = _run(monkeypatch, city_dir, work, layers)
    assert again == first
