"""A1.R5 find tests against the fixture city."""

import json
from pathlib import Path

import pytest
from shapely.geometry import shape

from citycompiler import config
from citycompiler.process import find

ROOT = Path(__file__).resolve().parents[2]
CITY = ROOT / "cities" / "_fixture"


@pytest.fixture(scope="module")
def city():
    return config.load("_fixture")


def test_finds_named_features(city, capsys) -> None:
    rows = find.run(city, "Fixture")
    assert rows, "no candidates"
    by_osm = {r["osm"]: r for r in rows}
    tower = by_osm["w/200030"]
    assert tower["name"] == "Fixture-Turm"
    assert tower["district"] == "oldtown"
    assert tower["pos"] == [235.0, -210.0]
    assert "Fixture Town" in capsys.readouterr().out


def test_type_and_district(city) -> None:
    rows = {r["osm"]: r for r in find.run(city, "Marktplatz")}
    plaza = rows["w/200020"]
    assert plaza["type"] == "pedestrian"
    assert plaza["district"] == "oldtown"


def test_no_candidates_empty(city, capsys) -> None:
    assert find.run(city, "Nonexistent Place") == []
    assert "no candidates" in capsys.readouterr().out


def test_district_lookup_uses_scout_geometry(city) -> None:
    """Cross-check: candidate districts agree with scout district polygons."""
    geo = json.loads((city.work_dir("districts") / "districts.json")
                     .read_text())["districts"]
    polys = {g["id"]: shape(g["geometry"]) for g in geo}
    from shapely.geometry import Point

    assert polys["oldtown"].covers(Point(235, -210))
    assert polys["harbour"].covers(Point(360, -400))
