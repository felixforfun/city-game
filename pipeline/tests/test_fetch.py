"""`fetch`: one entry point over the per-kind source adapters."""

from __future__ import annotations

import json
import shutil
from pathlib import Path

import pytest

from citycompiler import config
from citycompiler.process import fetch
from citycompiler.sources import adapters

from test_cli import run_cli


def _city_copy(tmp_path: Path, monkeypatch: pytest.MonkeyPatch, **source_overrides) -> config.City:
    """A throwaway copy of the fixture pack with different `sources`."""
    base = config.load("_fixture")
    data = json.loads(json.dumps(base.data))
    data["sources"].update(source_overrides)
    city = config.City("_fixture", data)
    city.dir = tmp_path / "_fixture"
    city.dir.mkdir()
    shutil.copytree(base.dir / "cache", city.dir / "cache")
    monkeypatch.setattr(config, "load", lambda _id: city)
    return city


def test_fixture_fetch_ok_and_locks_files(tmp_path, monkeypatch) -> None:
    city = _city_copy(tmp_path, monkeypatch)
    assert fetch.run_fetch("_fixture", "box:test") == fetch.EXIT_OK
    lock = json.loads((city.dir / "sources.lock.json").read_text())
    assert {"lod2_manual", "dem_manual"} <= set(lock)
    entry = lock["lod2_manual"][0]
    assert len(entry["sha256"]) == 64 and entry["licence"]


def test_missing_manual_data_exits_3_and_names_the_folder(tmp_path, monkeypatch, capsys) -> None:
    city = _city_copy(tmp_path, monkeypatch)
    shutil.rmtree(city.dir / "cache" / "manual" / "lod2")
    assert fetch.run_fetch("_fixture", "box:test", only="buildings") == fetch.EXIT_MANUAL
    out = capsys.readouterr().out
    assert "MANUAL DOWNLOAD NEEDED" in out and "cache/manual/lod2" in out.replace("\\", "/")


def test_state_adapter_without_files_is_manual_with_portal_hint(tmp_path, monkeypatch, capsys) -> None:
    _city_copy(tmp_path, monkeypatch, buildings={"adapter": "lod2_de_by"})
    assert fetch.run_fetch("_fixture", "box:test", only="buildings") == fetch.EXIT_MANUAL
    out = capsys.readouterr().out
    assert "geodaten.bayern.de" in out and "lod2_de_by" in out


def test_state_adapter_uses_manual_folder_when_files_exist(tmp_path, monkeypatch) -> None:
    city = _city_copy(tmp_path, monkeypatch, buildings={"adapter": "lod2_de_by"})
    folder = city.dir / "cache" / "manual" / "lod2_de_by"
    folder.mkdir(parents=True)
    (folder / "tile_550_5266.gml").write_text("<x/>")
    assert fetch.run_fetch("_fixture", "box:test", only="buildings") == fetch.EXIT_OK
    lock = json.loads((city.dir / "sources.lock.json").read_text())
    assert lock["lod2_de_by"][0]["licence"] == "CC-BY-4.0"


def test_overpass_fetch_writes_cache_and_lock_without_network(tmp_path, monkeypatch) -> None:
    city = _city_copy(tmp_path, monkeypatch, osm={"method": "overpass"})
    calls: list[tuple] = []

    def fake_query(bbox, timeout=90):
        calls.append(bbox)
        return '<?xml version="1.0"?><osm version="0.6"></osm>'

    monkeypatch.setattr(adapters, "query_all", fake_query)
    assert fetch.run_fetch("_fixture", "box:test", only="osm") == fetch.EXIT_OK
    assert len(calls) == 1
    s, w, n, e = calls[0]
    assert s < n and w < e and 47.8 < s < 47.9 and 8.9 < w < 9.1  # fixture frame sits near 47.85N 9.0E
    assert list((city.dir / "cache" / "osm_overpass").glob("*.osm"))
    lock = json.loads((city.dir / "sources.lock.json").read_text())
    assert lock["osm_overpass"][0]["licence"] == "ODbL-1.0"
    # second run uses the cache, no new query
    assert fetch.run_fetch("_fixture", "box:test", only="osm") == fetch.EXIT_OK
    assert len(calls) == 1


def test_network_failure_is_reported_not_raised(tmp_path, monkeypatch, capsys) -> None:
    _city_copy(tmp_path, monkeypatch, osm={"method": "overpass"})

    def boom(bbox, timeout=90):
        raise ConnectionError("no route to host")

    monkeypatch.setattr(adapters, "query_all", boom)
    assert fetch.run_fetch("_fixture", "box:test", only="osm") == fetch.EXIT_ERROR
    assert "ConnectionError" in capsys.readouterr().out


def test_cli_fetch_and_qa_are_real_commands() -> None:
    r = run_cli("_fixture", "fetch", "--area", "box:test", "--only", "osm")
    assert r.returncode == 0 and "fixture extract" in r.stdout
    r = run_cli("_fixture", "qa")
    assert r.returncode == 0, r.stdout + r.stderr
