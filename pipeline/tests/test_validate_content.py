from __future__ import annotations

import json
import shutil
import subprocess
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
TOOLS = ROOT / "tools"
if str(TOOLS) not in sys.path:
    sys.path.insert(0, str(TOOLS))

from validate_content import (  # noqa: E402
    validate_archetype_params,
    validate_business_names,
    validate_content,
    validate_fact_verification,
    validate_identity,
    validate_i18n_coverage,
    validate_ledger_completeness,
    validate_step_params,
)


def write_json(path: Path, data: object) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data), encoding="utf-8")


def test_ledger_completeness_accepts_matching_entries(tmp_path: Path) -> None:
    repo = tmp_path / "repo"
    city = repo / "cities" / "demo"
    engine_file = repo / "engine" / "assets" / "models" / "demo.glb"
    city_file = city / "content" / "refs" / "source.png"
    engine_file.parent.mkdir(parents=True)
    city_file.parent.mkdir(parents=True)
    engine_file.write_bytes(b"engine asset")
    city_file.write_bytes(b"city asset")
    write_json(
        repo / "engine" / "assets" / "ledger.json",
        {"assets": [{"files": ["models/demo.glb"]}]},
    )
    write_json(
        city / "ledger.json",
        {"assets": [{"files": ["content/refs/source.png"]}]},
    )
    write_json(city / "content" / "ignored.json", {"data": True})

    assert validate_ledger_completeness(city, repo_root=repo) == []


def test_ledger_completeness_reports_unlisted_engine_and_city_files(
    tmp_path: Path,
) -> None:
    repo = tmp_path / "repo"
    city = repo / "cities" / "demo"
    engine_file = repo / "engine" / "assets" / "models" / "unlisted.glb"
    city_file = city / "content" / "references" / "unlisted.pdf"
    engine_file.parent.mkdir(parents=True)
    city_file.parent.mkdir(parents=True)
    engine_file.write_bytes(b"missing ledger entry")
    city_file.write_bytes(b"missing ledger entry")
    write_json(repo / "engine" / "assets" / "ledger.json", {"assets": []})
    write_json(city / "ledger.json", {"assets": []})

    errors = validate_ledger_completeness(city, repo_root=repo)
    messages = [error.format() for error in errors]
    assert any("unlisted.glb" in message and "ledger" in message for message in messages)
    assert any("unlisted.pdf" in message and "ledger" in message for message in messages)


def test_i18n_coverage_compares_nested_leaf_paths(tmp_path: Path) -> None:
    city = tmp_path / "city"
    i18n = city / "content" / "i18n"
    write_json(i18n / "de.json", {"story": {"intro": "Hallo", "end": "Ende"}})
    write_json(i18n / "en.json", {"story": {"intro": "Hello", "outro": "Goodbye"}})

    errors = validate_i18n_coverage(city)
    rendered = [error.format() for error in errors]
    assert any("de.json" in message and "story.outro" in message for message in rendered)
    assert any("en.json" in message and "story.end" in message for message in rendered)


def test_i18n_coverage_accepts_identical_nested_and_flat_paths(tmp_path: Path) -> None:
    city = tmp_path / "city"
    i18n = city / "content" / "i18n"
    write_json(i18n / "de.json", {"story": {"intro": "Hallo"}, "menu.title": "Menü"})
    write_json(i18n / "en.json", {"story": {"intro": "Hello"}, "menu.title": "Menu"})

    assert validate_i18n_coverage(city) == []


def test_fact_verification_requires_a_quality_a_for_sensitive_and_rejects_verified_c_only(
    tmp_path: Path,
) -> None:
    city = tmp_path / "city"
    facts_path = city / "content" / "facts.json"
    write_json(
        facts_path,
        {
            "facts": [
                {
                    "id": "fact_sensitive",
                    "sensitivity": "people",
                    "verified": True,
                    "used_in": ["ms_test"],
                    "sources": [{"quality": "B"}],
                },
                {
                    "id": "fact_c_only",
                    "sensitivity": "none",
                    "verified": True,
                    "sources": [{"quality": "C"}, {"quality": "C"}],
                },
                {
                    "id": "fact_safe",
                    "sensitivity": "tragedy",
                    "verified": False,
                    "sources": [{"quality": "A"}, {"quality": "C"}],
                },
                {
                    "id": "fact_unused_sensitive",
                    "sensitivity": "tragedy",
                    "verified": True,
                    "sources": [{"quality": "B"}],
                    "used_in": [],
                },
            ]
        },
    )

    errors = validate_fact_verification(city)
    rendered = [error.format() for error in errors]
    assert len(errors) == 2
    assert any("quality-A" in message for message in rendered)
    assert any("quality-C" in message and "verified=false" in message for message in rendered)


def test_business_names_reject_osm_names_and_brands(tmp_path: Path) -> None:
    repo = tmp_path / "repo"
    city = repo / "cities" / "demo"
    brands = repo / "tools" / "data" / "brands.txt"
    brands.parent.mkdir(parents=True)
    brands.write_text("# brand list\nAcme\n", encoding="utf-8")
    osm = city / "cache" / "manual" / "osm" / "demo.osm"
    osm.parent.mkdir(parents=True)
    osm.write_text(
        '<osm><node id="1"><tag k="name" v="Known Square"/></node></osm>',
        encoding="utf-8",
    )
    write_json(
        city / "content" / "businesses.json",
        {
            "businesses": [
                {"name": "aCmE"},
                {"name": "KNOWN SQUARE"},
                {"name": "Morning Crust"},
            ]
        },
    )

    errors = validate_business_names(city, repo_root=repo)
    rendered = [error.format() for error in errors]
    assert len(errors) == 2
    assert any("brand denylist" in message and "aCmE" in message for message in rendered)
    assert any("OSM name" in message and "KNOWN SQUARE" in message for message in rendered)


def test_business_real_name_requires_demo_flag(tmp_path: Path) -> None:
    repo = tmp_path / "repo"
    city = repo / "cities" / "demo"
    brands = repo / "tools" / "data" / "brands.txt"
    brands.parent.mkdir(parents=True)
    brands.write_text("# brand list\nAcme\n", encoding="utf-8")
    osm = city / "cache" / "manual" / "osm" / "demo.osm"
    osm.parent.mkdir(parents=True)
    osm.write_text('<osm><node id="1"><tag k="name" v="Known Square"/></node></osm>', encoding="utf-8")
    write_json(
        city / "content" / "businesses.json",
        {"businesses": [{"name": "Real Shop", "fictional": False}]},
    )

    errors = validate_business_names(city, repo_root=repo)
    rendered = [error.format() for error in errors]
    assert len(errors) == 1
    assert "demo_real_branding" in rendered[0]


def test_business_demo_real_branding_allows_real_names_and_warns(tmp_path: Path) -> None:
    repo = tmp_path / "repo"
    city = repo / "cities" / "demo"
    brands = repo / "tools" / "data" / "brands.txt"
    brands.parent.mkdir(parents=True)
    brands.write_text("# brand list\nAcme\n", encoding="utf-8")
    osm = city / "cache" / "manual" / "osm" / "demo.osm"
    osm.parent.mkdir(parents=True)
    osm.write_text('<osm><node id="1"><tag k="name" v="Known Square"/></node></osm>', encoding="utf-8")
    write_json(
        city / "content" / "businesses.json",
        {
            "demo_real_branding": True,
            "businesses": [
                {"name": "Acme", "fictional": False},
                {"name": "Known Square", "fictional": False},
                {"name": "Morning Crust", "fictional": True},
            ],
        },
    )

    with pytest.warns(RuntimeWarning, match="demo_real_branding"):
        errors = validate_business_names(city, repo_root=repo)

    assert errors == []


def test_business_file_may_be_absent(tmp_path: Path) -> None:
    city = tmp_path / "city"
    (city / "content").mkdir(parents=True)

    assert validate_business_names(city, repo_root=tmp_path) == []


def test_business_names_warn_when_osm_cache_is_absent(tmp_path: Path) -> None:
    repo = tmp_path / "repo"
    city = repo / "cities" / "demo"
    brands = repo / "tools" / "data" / "brands.txt"
    brands.parent.mkdir(parents=True)
    brands.write_text("# brand list\nKnown Global Brand\n", encoding="utf-8")
    write_json(
        city / "content" / "businesses.json",
        {"businesses": [{"name": "Fictional Bakery"}]},
    )

    with pytest.warns(RuntimeWarning, match="no cached OSM XML extract"):
        errors = validate_business_names(city, repo_root=repo)

    assert errors == []


def test_archetype_params_are_checked_when_schema_exists(tmp_path: Path) -> None:
    city = tmp_path / "city"
    schema_root = tmp_path / "schemas"
    write_json(
        schema_root / "archetypes" / "test_race.json",
        {
            "type": "object",
            "required": ["laps"],
            "properties": {"laps": {"type": "integer", "minimum": 1}},
            "additionalProperties": False,
        },
    )
    activity = city / "content" / "activities" / "act_test.json"
    write_json(activity, {"archetype": "test_race", "params": {"laps": 0}})

    errors = validate_archetype_params(city, schema_root=schema_root)
    assert len(errors) == 1
    assert errors[0].file == activity
    assert errors[0].path == "params.laps"


def test_archetype_params_accept_valid_params(tmp_path: Path) -> None:
    city = tmp_path / "city"
    schema_root = tmp_path / "schemas"
    write_json(
        schema_root / "archetypes" / "test_race.json",
        {
            "type": "object",
            "required": ["laps"],
            "properties": {"laps": {"type": "integer", "minimum": 1}},
            "additionalProperties": False,
        },
    )
    write_json(
        city / "content" / "activities" / "act_test.json",
        {"archetype": "test_race", "params": {"laps": 2}},
    )

    assert validate_archetype_params(city, schema_root=schema_root) == []


def test_step_type_params_are_checked_in_missions_and_activities(tmp_path: Path) -> None:
    city = tmp_path / "city"
    write_json(
        city / "content" / "missions" / "ms_test.json",
        {
            "steps": [
                {
                    "id": "s1",
                    "type": "go_to",
                    "params": {"target": {"poi": "poi_test"}, "radius": "six"},
                }
            ]
        },
    )
    write_json(
        city / "content" / "activities" / "act_test.json",
        {
            "steps": [
                {"id": "s1", "type": "wait", "params": {"seconds": -1}}
            ]
        },
    )

    errors = validate_step_params(city)
    rendered = [error.format() for error in errors]
    assert len(errors) == 2
    assert any("ms_test.json" in message and "steps.0.params.radius" in message for message in rendered)
    assert any("act_test.json" in message and "steps.0.params.seconds" in message for message in rendered)


def test_empty_activity_and_mission_sets_pass(tmp_path: Path) -> None:
    city = tmp_path / "city"
    (city / "content" / "activities").mkdir(parents=True)
    (city / "content" / "missions").mkdir(parents=True)

    assert validate_step_params(city) == []


def test_identity_schema_validation_positive_and_negative(tmp_path: Path) -> None:
    city = tmp_path / "city"
    write_json(city / "content" / "identity.json", {
        "version": 1,
        "palettes": {"walls": {"colors": ["#efe7d6"]}},
        "styleMix": [{"style": "plaster_old_town", "weight": 1}],
    })
    assert validate_identity(city, schema_root=ROOT / "schemas") == []

    write_json(city / "content" / "identity.json", {
        "version": 1,
        "palettes": {"walls": {"colors": ["not-a-colour"]}},
        "styleMix": [],
        "unexpected": True,
    })
    errors = validate_identity(city, schema_root=ROOT / "schemas")
    assert errors
    (city / "content" / "identity.json").unlink()
    assert validate_identity(city, schema_root=ROOT / "schemas") == []


@pytest.mark.skipif(
    not (
        (ROOT / "cities" / "_fixture" / "content" / "businesses.json").is_file()
        and (ROOT / "cities" / "_fixture" / "cache" / "manual" / "osm" / "fixture.osm").is_file()
        and (ROOT / "cities" / "_fixture" / "content" / "missions" / "ms_fixture_prologue.json").is_file()
    ),
    reason="optional fixture content is not present in this checkout",
)
def test_fixture_content_passes_a71_checks() -> None:
    fixture = ROOT / "cities" / "_fixture"

    assert validate_content(fixture, repo_root=ROOT, schema_root=ROOT / "schemas") == []



@pytest.mark.skipif(
    not (ROOT / "playbook" / "examples" / "_fixture" / "city.yaml").is_file(),
    reason="example city pack is not present in this checkout",
)
def test_validate_cli_applies_a71_ledger_check(tmp_path: Path) -> None:
    example = ROOT / "playbook" / "examples" / "_fixture"
    city = tmp_path / "city"
    shutil.copytree(example, city)
    unledgered = city / "content" / "unledgered-reference.md"
    unledgered.write_text("A synthetic reference file.\n", encoding="utf-8")

    result = subprocess.run(
        [sys.executable, str(ROOT / "tools" / "validate.py"), str(city)],
        cwd=ROOT,
        text=True,
        capture_output=True,
        check=False,
    )

    assert result.returncode == 1
    assert "unledgered-reference.md" in result.stderr
    assert "ledger" in result.stderr
