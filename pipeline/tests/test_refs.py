"""A1.R2 reference image tests against the fixture city (offline)."""

import json
import shutil
from pathlib import Path

import pytest

from citycompiler import config
from citycompiler.process import refs

ROOT = Path(__file__).resolve().parents[2]
CITY = ROOT / "cities" / "_fixture"


def test_stand_ins_rendered(tmp_path) -> None:
    """Ledger-declared ref files are materialised; PNG magic bytes present."""
    import yaml as yaml_mod

    from citycompiler.config import City

    pack = tmp_path / "_fixture"
    shutil.copytree(CITY, pack, ignore=shutil.ignore_patterns(
        "build", "cache", "qa", "research"))
    city = City("_fixture", yaml_mod.safe_load((CITY / "city.yaml").read_text()))
    city.dir = pack
    files = refs.run(city, "lm_fixture_tower")
    assert {f.name for f in files} == {"south.png", "east.png"}
    for f in files:
        assert f.read_bytes()[:8] == b"\x89PNG\r\n\x1a\n"
        assert f.stat().st_size > 500
    assert files[0].is_relative_to(pack / "research/refs/lm_fixture_tower")


def test_stand_ins_idempotent(tmp_path) -> None:
    import yaml as yaml_mod

    from citycompiler.config import City

    pack = tmp_path / "_fixture"
    shutil.copytree(CITY, pack, ignore=shutil.ignore_patterns(
        "build", "cache", "qa", "research"))
    city = City("_fixture", yaml_mod.safe_load((CITY / "city.yaml").read_text()))
    city.dir = pack
    first = refs.run(city, "lm_fixture_tower")
    ledger_before = (pack / "ledger.json").read_text()
    second = refs.run(city, "lm_fixture_tower")
    assert second == []                      # files exist now, nothing to do
    assert (pack / "ledger.json").read_text() == ledger_before
    assert {f.name for f in first} == {"south.png", "east.png"}


def test_unknown_landmark_exits_2() -> None:
    city = config.load("_fixture")
    with pytest.raises(SystemExit) as exc:
        refs.run(city, "lm_nope")
    assert "unknown landmark" in str(exc.value)


def test_ledger_schema_still_valid() -> None:
    """Fixture ledger entries the renderer works from are schema-conform."""
    ledger = json.loads((CITY / "ledger.json").read_text())
    schema = json.loads((ROOT / "schemas" / "ledger.schema.json").read_text())
    import jsonschema

    for asset in ledger["assets"]:
        jsonschema.validate(asset, schema["properties"]["assets"]["items"])
