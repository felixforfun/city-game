"""A1.11 POIs, entrances, building meta tests against the fixture city."""

import copy
import dataclasses
import json
from pathlib import Path

import pytest
from shapely.geometry import Point

from citycompiler import config
from citycompiler.process import meta as meta_stage
from citycompiler.process.inputs import load_layers

WORK = Path(__file__).resolve().parents[2] / "cities" / "_fixture" / "build"


def _chunk_items(kind: str) -> list[dict]:
    out = []
    for m in sorted(WORK.glob("chunks/*/meta.json")):
        out += json.loads(m.read_text()).get(kind, [])
    return out


@pytest.fixture(scope="module")
def built():
    city = config.load("_fixture")
    from shapely.geometry import box

    area = config.Area("box:test", box(0, -600, 600, 0), 250, 2500)
    qa = meta_stage.run_pois(city, area, WORK / "work")
    return city, qa


def test_contract_ids(built) -> None:
    """Content pack references resolve: poi_osm_n100001..3, ent_osm_n100007/8."""
    _city, _qa = built
    poi_ids = {p["id"] for p in _chunk_items("pois")}
    ent_ids = {e["id"] for e in _chunk_items("entrances")}
    for ref in ("poi_osm_n100001", "poi_osm_n100002", "poi_osm_n100003"):
        assert ref in poi_ids
    for ref in ("ent_osm_n100007", "ent_osm_n100008"):
        assert ref in ent_ids


def test_poi_category_and_raw_name(built) -> None:
    _city, _qa = built
    by_id = {p["id"]: p for p in _chunk_items("pois")}
    assert by_id["poi_osm_n100001"]["category"] == "bakery"
    assert by_id["poi_osm_n100001"]["name"] == "Backstube Nord"
    assert by_id["poi_osm_n100002"]["category"] == "cafe"
    assert by_id["poi_osm_n100003"]["category"] == "fountain"
    # raw OSM names only (R3: in-game names come from businesses.json)
    assert all("Bäckerei Morgenkruste" != p["name"]
               for p in _chunk_items("pois"))


def test_mapped_entrances_linked_to_buildings(built) -> None:
    _city, qa = built
    ents = _chunk_items("entrances")
    assert qa["entrances_mapped"] == 2
    assert qa["entrances_synthetic"] == 0    # both buildings have mapped ones
    by_id = {e["id"]: e for e in ents}
    assert by_id["ent_osm_n100007"]["building"] == 0    # bakery LoD2 bid
    assert by_id["ent_osm_n100008"]["building"] == 1    # café LoD2 bid


def test_synthetic_entrances_when_unmapped(built, monkeypatch) -> None:
    city, _qa = built
    from citycompiler.process import roads as roads_mod

    frame = roads_mod.city_frame(city)
    layers = load_layers(city, frame)
    patched = dataclasses.replace(layers, entrances=[])
    monkeypatch.setattr("citycompiler.process.inputs.load_layers",
                        lambda *a, **k: patched)
    from shapely.geometry import box

    area = config.Area("box:test", box(0, -600, 600, 0), 250, 2500)
    qa = meta_stage.run_pois(city, area, WORK / "work")
    assert qa["entrances_mapped"] == 0
    assert qa["entrances_synthetic"] == 2    # bakery + café have roads <= 15 m
    syn = {e["id"] for e in _chunk_items("entrances")}
    assert syn == {"ent_syn_b0", "ent_syn_b1"}
    # restore the real run so later assertions see mapped ids
    monkeypatch.setattr("citycompiler.process.inputs.load_layers",
                        lambda *a, **k: load_layers(city, frame))
    meta_stage.run_pois(city, area, WORK / "work")


def test_building_meta_fields(built) -> None:
    _city, _qa = built
    blds = {b["id"]: b for b in _chunk_items("buildings")}
    assert len(blds) == 11
    bakery = blds["FIXTURE_LOD2_0002"]
    assert bakery["source"] == "lod2"
    assert bakery["function"] == "yes"
    assert bakery["levels"] == "2"
    assert bakery["height"] == pytest.approx(8.5, abs=0.01)
    assert bakery["roof"] == "gabled"
    assert bakery["poi"] == "poi_osm_n100001"    # POI within 10 m
    assert len(bakery["walls"]) >= 1             # street-facing edges
    assert all(w["length"] > 0 for w in bakery["walls"])
    assert all(abs(w["dir"][0]) + abs(w["dir"][1]) > 0
               for w in bakery["walls"])
    part = blds["w/200082"]
    assert part["source"] == "osm"
    assert part["height"] == pytest.approx(18.0, abs=0.01)
    assert part["roof"] == "flat"


def test_building_poi_links(built) -> None:
    _city, qa = built
    assert qa["linked_pois"] >= 2
    for b in _chunk_items("buildings"):
        if b["poi"] is not None:
            pois = {p["id"] for p in _chunk_items("pois")}
            assert b["poi"] in pois


def test_landmark_anchor(built) -> None:
    _city, qa = built
    assert qa["landmarks"] == 1
    lm = _chunk_items("landmarkAnchors")[0]
    assert lm["id"] == "lm_fixture_tower"
    assert lm["osm"] == "w/200030"
    assert lm["pos"][0] == pytest.approx(235.0, abs=0.1)
    assert lm["pos"][2] == pytest.approx(-210.0, abs=0.1)
    assert lm["pos"][1] == pytest.approx(0.0, abs=0.1)


def test_pois_on_terrain(built) -> None:
    city, _qa = built
    from citycompiler.process.buildings_osm import final_height

    for p in _chunk_items("pois") + _chunk_items("entrances"):
        expected = final_height(WORK / "chunks", p["pos"][0], p["pos"][2], 250)
        assert p["pos"][1] == pytest.approx(expected, abs=0.05), p["id"]
