"""A1.1 config checks: city.yaml validation, Area rings, init skeleton."""

import json
from pathlib import Path

import pytest

from citycompiler import config
from citycompiler.frame import Frame

ROOT = Path(__file__).resolve().parents[2]


def test_load_validates_fixture_city() -> None:
    city = config.load("_fixture")
    assert city["name"] == "Fixture Town"
    assert city["frame"]["h0"] == 100


def test_load_rejects_bad_yaml(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(config, "ROOT", _fake_root(tmp_path))
    pack = tmp_path / "cities" / "broken"
    pack.mkdir(parents=True)
    (pack / "city.yaml").write_text("id: [unclosed\n", encoding="utf-8")
    with pytest.raises(config.ConfigError, match="invalid YAML"):
        config.load("broken")


def test_load_rejects_schema_violation(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(config, "ROOT", _fake_root(tmp_path))
    pack = tmp_path / "cities" / "broken"
    pack.mkdir(parents=True)
    (pack / "city.yaml").write_text("id: broken\nframe: {}\n", encoding="utf-8")
    with pytest.raises(config.ConfigError, match="schema"):
        config.load("broken")


def _fake_root(tmp_path: Path) -> Path:
    """Mirror the repo layout (schemas) under tmp_path."""
    root = tmp_path
    (root / "schemas").mkdir()
    (root / "schemas" / "city.schema.json").write_text((ROOT / "schemas" / "city.schema.json").read_text("utf-8"))
    return root


def test_area_rings() -> None:
    import math

    from shapely.geometry import box

    area = config.Area("box:t", box(0, -600, 600, 0), 100, 300)
    assert area.hero.area == pytest.approx(600 * 600)
    # shapely buffer includes round corners: A + P*r + pi*r^2 for a convex base
    inner = 600 * 600 + 2400 * 100 + math.pi * 100**2
    outer = 600 * 600 + 2400 * 300 + math.pi * 300**2
    assert area.surrounding.area == pytest.approx(inner - 360000, rel=0.02)
    assert area.background.area == pytest.approx(outer - inner, rel=0.02)
    assert area.polygon.area == pytest.approx(outer, rel=0.02)
    assert area.hero.intersection(area.surrounding).area == pytest.approx(0, abs=1e-6)


def test_resolve_area_box() -> None:
    city = config.City("test", {"pilot": {"selection": {}, "ring_l1_m": 100, "ring_l2_m": 300},
                                "boxes": {"t": {"frame_bbox": [0, -600, 600, 0], "src": "tool:box"}}})
    area = config.resolve_area(city, "box:t")
    assert area.hero.bounds == (0.0, -600.0, 600.0, 0.0)
    with pytest.raises(config.ConfigError, match="no box"):
        config.resolve_area(city, "box:missing")


def test_frame_reads_fixture_values() -> None:
    frame = Frame(config.load("_fixture")["frame"])
    x, z = frame.ll_to_frame(47.8545656, 9.0024063)
    assert 175 < x < 185 and z < 0  # node 100001 at frame (180, -136)


def _fake_root(tmp_path: Path) -> Path:
    """Mirror the repo layout (schemas + templates) under tmp_path."""
    root = tmp_path
    (root / "schemas").mkdir()
    (root / "schemas" / "city.schema.json").write_text((ROOT / "schemas" / "city.schema.json").read_text("utf-8"))
    (root / "playbook" / "templates").mkdir(parents=True)
    (root / "playbook" / "templates" / "RETRO.md").write_text("# RETRO\n")
    return root


def test_init_creates_pack(tmp_path: Path, monkeypatch: pytest.MonkeyPatch, capsys) -> None:
    from citycompiler.__main__ import cmd_init

    monkeypatch.setattr(config, "ROOT", _fake_root(tmp_path))
    args = type("Args", (), {"city": "testville", "name": "Testville",
                             "country": "de", "region": "XX", "crs": "EPSG:25832"})()
    assert cmd_init(args) == 0
    pack = tmp_path / "cities" / "testville"
    city = config.load("testville")  # generated yaml validates against the schema
    assert city["id"] == "testville"
    assert city["country"] == "DE"
    assert city["frame"]["origin_e"] == 0 and city["frame"]["frozen"] is False
    assert (pack / "districts.json").is_file()
    assert (pack / "ledger.json").is_file()
    assert (pack / "RETRO.md").is_file()
    assert (pack / "content" / "facts.json").is_file()
    assert (pack / "content" / "i18n" / "en.json").is_file()
    for sub in ("activities", "landmarks", "missions", "story"):
        assert (pack / "content" / sub).is_dir()
    assert cmd_init(args) == 1  # refuses to overwrite
    assert "already exists" in capsys.readouterr().err


def test_init_writes_valid_yaml_without_region() -> None:
    from citycompiler.__main__ import new_city_yaml

    args = type("Args", (), {"city": "x", "name": "X", "country": "fr",
                             "region": "", "crs": "EPSG:25832"})()
    data = new_city_yaml(args)
    assert data["region"] == ""
    assert data["sources"]["osm"] == {"method": "overpass"}


def test_init_defaults_use_only_registered_adapters_and_region_sources(tmp_path, monkeypatch) -> None:
    """Review finding: init used to write the unregistered adapter `osm_extrude`."""
    import argparse

    from citycompiler.__main__ import new_city_yaml
    from citycompiler.sources import ADAPTERS

    for country, region, bld, ter, locales in [
        ("DE", "BY", "lod2_de_by", "dgm1_de_by", ["de", "en"]),
        ("DE", "NW", "lod2_de_nw", "dgm1_de_nw", ["de", "en"]),
        ("DE", "HE", "lod2_de_he", "dgm1_de_he", ["de", "en"]),
        ("DE", "SN", "lod2_manual", "copernicus_glo30", ["de", "en"]),
        ("GB", "", "lod2_manual", "copernicus_glo30", ["en"]),
    ]:
        data = new_city_yaml(argparse.Namespace(city="x", name="X", country=country, region=region,
                                                crs="EPSG:25832"))
        assert data["sources"]["buildings"]["adapter"] == bld
        assert data["sources"]["terrain"]["adapter"] == ter
        assert data["locales"] == locales
        for kind in ("buildings", "terrain"):
            assert data["sources"][kind]["adapter"] in ADAPTERS
