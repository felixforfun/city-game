"""A1.15 scout step tests against the fixture city."""

import json
from pathlib import Path

import pytest
from shapely.geometry import shape

from citycompiler import config
from citycompiler.process import scout as sc

ROOT = Path(__file__).resolve().parents[2]
CITY = ROOT / "cities" / "_fixture"


@pytest.fixture(scope="module")
def city():
    return config.load("_fixture")


@pytest.fixture(scope="module")
def scored(city):
    sc.districts(city)
    sc.metrics(city)
    out = sc.score(city)
    return out


def test_resolve_document(city) -> None:
    doc = sc.resolve(city)
    assert doc["osm"] == "r/300000"
    assert doc["bbox_frame"] and doc["centroid_latlon"]
    assert (CITY / "research/city-resolve.json").is_file()


def test_two_districts_with_contract_ids(city, scored) -> None:
    """A1.15 check: fixture produces 2 districts; A0.7 contract ids."""
    reg = json.loads((CITY / "districts.json").read_text())["districts"]
    assert [d["id"] for d in reg] == ["oldtown", "harbour"]
    assert all(d["tier"] == "unassigned" and d["maturity"] == "M0" for d in reg)
    geo = json.loads((city.work_dir("districts") / "districts.json").read_text())
    assert geo["method"] == "osm_admin"
    for g in geo["districts"]:
        poly = shape(g["geometry"])
        assert poly.area > 0


def test_metrics_complete(scored) -> None:
    fields = {"area_km2", "buildings", "road_km", "footway_km", "water_km2",
              "relief_m", "railway_km", "stations", "airfield", "parks_ha",
              "pedestrian_km", "pois", "landmarks", "landmark_importance",
              "lod3_coverage"}
    for d in scored:
        assert fields <= set(d["metrics"]), (d["id"], fields - set(d["metrics"]))
    # fixture ground truth: 12 buildings, oldtown has the shops and the park
    oldtown = next(d for d in scored if d["id"] == "oldtown")
    assert oldtown["metrics"]["buildings"] == 12
    assert oldtown["metrics"]["pois"]["shops"] >= 4
    assert oldtown["metrics"]["parks_ha"] >= 1.0


def test_scores_in_range(scored) -> None:
    for d in scored:
        assert 0.0 <= d["score"] <= 1.0
        assert set(d["score_parts"]) == {"identity", "affordances", "culture",
                                         "distinct", "data", "cost"}


def test_map_and_water(city) -> None:
    p = sc.map_step(city)
    assert p.is_file() and p.stat().st_size > 1000
    bodies = sc.water_step(city)
    assert (CITY / "research/water-bodies.json").is_file()
    assert all(b["area_ha"] >= 1.0 for b in bodies)


def test_options_geojson(city, scored) -> None:
    files = sc.options(city, scored)
    assert [f.name for f in files] == ["opt1.geojson", "opt2.geojson",
                                       "opt3.geojson"]
    for f in files:
        gj = json.loads(f.read_text())
        assert gj["type"] == "Feature"
        poly = shape(gj["geometry"])
        assert poly.is_valid and poly.area > 0
        assert gj["properties"]["reason"]
