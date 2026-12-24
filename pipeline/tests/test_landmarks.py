"""A1.R1 landmark long list tests against the fixture city."""

import json
import shutil
import sys
from pathlib import Path

import pytest

from citycompiler import config
from citycompiler.process import landmarks as lm

ROOT = Path(__file__).resolve().parents[2]
CITY = ROOT / "cities" / "_fixture"


@pytest.fixture(scope="module")
def doc():
    city = config.load("_fixture")
    return lm.run(city, "city")


def test_candidates_found(doc) -> None:
    """Card: fixture candidates exist with an osm ref (the tower)."""
    assert doc["items"], "no landmark candidates"
    for item in doc["items"]:
        assert item["osm"] or item["wikidata"]
    tower = next(i for i in doc["items"] if i["osm"] == "w/200030")
    assert tower["category"] == "tower"
    assert tower["signals"]["visual"] == 1
    assert tower["signals"]["has_footprint"] is True
    assert tower["signals"]["gameplay_hook"] is True
    # 15·visual + 10·footprint + 10·hook (no wikidata data offline)
    assert tower["importance"] == 35
    assert tower["district"] == "oldtown"


def test_importance_formula() -> None:
    sig = {"tourism_listed": True, "sitelinks": 4, "visual": 1,
           "has_footprint": True, "photos": 2, "gameplay_hook": True,
           "memory": False}
    assert lm._importance(sig) == 72          # 30+25·0.2+15+10+10·0.2+10
    assert lm._importance({**sig, "memory": True}) == 82
    assert lm._importance({**sig, "sitelinks": 99}) == 92   # 30+25+15+10+2+10
    assert lm._importance({**sig, "memory": True, "sitelinks": 99}) == 100


def test_pilot_area(doc) -> None:
    city = config.load("_fixture")
    pilot_doc = lm.run(city, "pilot")
    ids = {i["osm"] for i in doc["items"]}
    assert ids <= {i["osm"] for i in pilot_doc["items"]}


def test_write_merges_and_keeps_hand_edited(tmp_path) -> None:
    """--write adds new candidates but never drops hand-edited fields."""
    pack = tmp_path / "_fixture"
    shutil.copytree(CITY, pack, ignore=shutil.ignore_patterns(
        "build", "cache", "qa", "research"))
    (pack / "build" / "work" / "districts").mkdir(parents=True)
    shutil.copy2(CITY / "build/work/districts/districts.json",
                 pack / "build/work/districts/districts.json")
    (pack / "cache" / "manual" / "osm").mkdir(parents=True)
    shutil.copy2(CITY / "cache/manual/osm/fixture.osm",
                 pack / "cache/manual/osm/fixture.osm")
    import yaml as yaml_mod

    from citycompiler.config import City

    city = City("_fixture", yaml_mod.safe_load((CITY / "city.yaml").read_text()))
    city.dir = pack                       # isolated pack copy, no config patching
    lm.run(city, "city", write=True)
    data = json.loads((pack / "content/landmarks.json").read_text())
    ids = [e["id"] for e in data["landmarks"]]
    assert ids.count("lm_fixture_tower") == 1     # merged by ref, no dup
    tower = next(e for e in data["landmarks"] if e["ref"]["osm"] == "w/200030")
    assert tower["importance"] == 72              # hand-set signals survive
    assert tower["status"] == "approved"
    assert tower["tier"] == "A"
    assert tower["measured"]["h"] == 32.0


def test_unknown_research_landmark_fails_cleanly() -> None:
    import subprocess

    r = subprocess.run(
        [sys.executable, "-m", "citycompiler", "_fixture", "research", "dims",
         "lm_nope"],
        capture_output=True, text=True, cwd=ROOT / "pipeline")
    assert r.returncode == 1
    assert "unknown landmark" in r.stderr
