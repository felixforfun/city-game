"""A1.R3 measured dimensions tests against the fixture city."""

import json
from pathlib import Path

import pytest

from citycompiler import config
from citycompiler.process import dims
from citycompiler.sources.lod2_citygml import read_lod2

ROOT = Path(__file__).resolve().parents[2]
CITY = ROOT / "cities" / "_fixture"


@pytest.fixture(scope="module")
def city():
    return config.load("_fixture")


def _entry(city, lm_id: str) -> dict:
    return next(e for e in json.loads(
        (city.dir / "content/landmarks.json").read_text())["landmarks"]
        if e["id"] == lm_id)


def test_tower_matches_fixture_contract(city) -> None:
    """Card check: reproduced measured equals the hand-curated values."""
    measured = dims.run(city, "lm_fixture_tower")
    assert measured == _entry(city, "lm_fixture_tower")["measured"]
    assert measured["w"] == 10.0 and measured["d"] == 10.0
    assert measured["h"] == 32.0 and measured["roof"] == "pyramid"
    assert measured["source"] == "lod2"


def test_lod2_roof_types_and_heights(city) -> None:
    b = {g.gml_id: g for g in
         read_lod2(CITY / "cache/manual/lod2/fixture_lod2.gml")}
    bakery = dims.measure({"id": "x"}, b["FIXTURE_LOD2_0002"])
    assert bakery["roof"] == "gabled"          # 2 sloped roof surfaces
    assert bakery["w"] == 16.0 and bakery["d"] == 12.0
    cafe = dims.measure({"id": "x"}, b["FIXTURE_LOD2_0003"])
    assert cafe["roof"] == "hipped"
    assert cafe["eave_h"] == 6.0 and cafe["ridge_h"] == 8.0
    tower = dims.measure({"id": "x"}, b["FIXTURE_LOD2_0001"])
    assert tower["roof"] == "flat"             # massing; OSM tag -> pyramid in run()
    assert "eave_h" not in tower


def test_unknown_landmark_exits_2(city) -> None:
    with pytest.raises(SystemExit):
        dims.run(city, "lm_nope")


def test_write_is_idempotent(city) -> None:
    before = (city.dir / "content/landmarks.json").read_text()
    dims.run(city, "lm_fixture_tower", write=True)
    assert (city.dir / "content/landmarks.json").read_text() == before
