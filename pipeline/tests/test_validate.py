import json
import shutil
import subprocess
import sys
from pathlib import Path

import pytest
import yaml

ROOT = Path(__file__).resolve().parents[2]
VALIDATE = ROOT / "tools" / "validate.py"
FIXTURE = ROOT / "playbook" / "examples" / "_fixture"


def run_validate(city_dir: Path) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        [sys.executable, str(VALIDATE), str(city_dir)],
        cwd=ROOT,
        text=True,
        capture_output=True,
    )


def mutate_json(path: Path) -> None:
    data = json.loads(path.read_text(encoding="utf-8"))
    if path.name == "districts.json":
        data["districts"][0]["maturity"] = "M99"
    elif path.name == "ledger.json":
        del data["assets"]
    elif path.name == "landmarks.json":
        data["landmarks"][0]["category"] = "spaceship"
    elif path.name.endswith(".spec.json"):
        del data["parts"]
    elif path.name.startswith("act_"):
        data["id"] = "Bad ID"
    elif path.name.startswith("ms_"):
        data["start"] = {}
    elif path.name == "cast_and_dialogue.json":
        data["characters"][0]["fictional"] = "yes"
    elif path.name == "facts.json":
        del data["facts"][0]["sensitivity"]
    elif path.name == "collectibles.json":
        data["sets"][0]["id"] = "Bad ID"
    elif path.name == "world.json":
        data["spawns"][0]["heading_deg"] = 400
    elif path.name == "businesses.json":
        del data["businesses"][0]["name"]
    else:
        raise AssertionError(path)
    path.write_text(json.dumps(data), encoding="utf-8")


def test_self_test_is_green() -> None:
    result = subprocess.run(
        [sys.executable, str(VALIDATE), "--self-test"],
        cwd=ROOT,
        text=True,
        capture_output=True,
    )
    assert result.returncode == 0, result.stderr
    assert "ok: self-test" in result.stdout


@pytest.mark.parametrize(
    "relpath",
    [
        "districts.json",
        "ledger.json",
        "content/landmarks.json",
        "content/landmarks/lm_fixture_tower.spec.json",
        "content/activities/act_fixture_boat_race.json",
        "content/missions/ms_fixture_prologue.json",
        "content/story/cast_and_dialogue.json",
        "content/facts.json",
        "content/collectibles.json",
        "content/world.json",
        "content/businesses.json",
    ],
)
def test_broken_example_fails_readably(tmp_path: Path, relpath: str) -> None:
    city = tmp_path / "city"
    shutil.copytree(FIXTURE, city)
    mutate_json(city / relpath)
    result = run_validate(city)
    assert result.returncode == 1
    assert relpath in result.stderr
    assert ": " in result.stderr


def test_broken_city_yaml_fails(tmp_path: Path) -> None:
    city = tmp_path / "city"
    shutil.copytree(FIXTURE, city)
    data = yaml.safe_load((city / "city.yaml").read_text(encoding="utf-8"))
    del data["seed"]
    (city / "city.yaml").write_text(yaml.safe_dump(data), encoding="utf-8")
    result = run_validate(city)
    assert result.returncode == 1
    assert "city.yaml" in result.stderr


def test_broken_i18n_fails(tmp_path: Path) -> None:
    city = tmp_path / "city"
    shutil.copytree(FIXTURE, city)
    path = city / "content" / "i18n" / "en.json"
    data = json.loads(path.read_text(encoding="utf-8"))
    data["act.act_fixture_boat_race.title"] = 123
    path.write_text(json.dumps(data), encoding="utf-8")
    result = run_validate(city)
    assert result.returncode == 1
    assert "en.json" in result.stderr


def test_reference_and_i18n_errors_fail(tmp_path: Path) -> None:
    city = tmp_path / "city"
    shutil.copytree(FIXTURE, city)
    i18n = city / "content" / "i18n" / "de.json"
    data = json.loads(i18n.read_text(encoding="utf-8"))
    del data["lm.lm_fixture_tower.blurb"]
    i18n.write_text(json.dumps(data), encoding="utf-8")
    world = city / "content" / "world.json"
    world_data = json.loads(world.read_text(encoding="utf-8"))
    world_data["spawns"][0]["place"] = {"landmark": "lm_missing"}
    world.write_text(json.dumps(world_data), encoding="utf-8")
    result = run_validate(city)
    assert result.returncode == 1
    assert "unknown landmark 'lm_missing'" in result.stderr
    assert "missing in locale 'de'" in result.stderr


def test_markdown_fact_reference_fails(tmp_path: Path) -> None:
    city = tmp_path / "city"
    shutil.copytree(FIXTURE, city)
    research = city / "research"
    research.mkdir()
    (research / "dossier.md").write_text("A claim [fact_missing].\n", encoding="utf-8")
    result = run_validate(city)
    assert result.returncode == 1
    assert "unknown fact 'fact_missing'" in result.stderr


def test_weak_verified_fact_fails(tmp_path: Path) -> None:
    city = tmp_path / "city"
    shutil.copytree(FIXTURE, city)
    path = city / "content" / "facts.json"
    data = json.loads(path.read_text(encoding="utf-8"))
    data["facts"][0]["sources"] = [data["facts"][0]["sources"][0] | {"quality": "C"}]
    path.write_text(json.dumps(data), encoding="utf-8")
    result = run_validate(city)
    assert result.returncode == 1
    assert "verified fact needs a quality A/B source" in result.stderr


def test_unordered_medals_fail(tmp_path: Path) -> None:
    city = tmp_path / "city"
    shutil.copytree(FIXTURE, city)
    path = city / "content" / "activities" / "act_fixture_boat_race.json"
    data = json.loads(path.read_text(encoding="utf-8"))
    data["medals"]["gold"] = 50
    path.write_text(json.dumps(data), encoding="utf-8")
    result = run_validate(city)
    assert result.returncode == 1
    assert "medals are not ordered" in result.stderr


def test_poi_references_resolve_when_build_exists(tmp_path: Path) -> None:
    city = tmp_path / "city"
    shutil.copytree(FIXTURE, city)
    meta = city / "build" / "chunks" / "c_0_0" / "meta.json"
    meta.parent.mkdir(parents=True)
    meta.write_text(json.dumps({"pois": [], "entrances": []}), encoding="utf-8")
    result = run_validate(city)
    assert result.returncode == 1
    assert "unknown POI 'poi_osm_n100001'" in result.stderr
    assert "unknown entrance 'ent_osm_n100008'" in result.stderr


def test_city_content_can_reference_engine_ledger_assets(tmp_path: Path) -> None:
    city = tmp_path / "city"
    shutil.copytree(FIXTURE, city)
    landmarks = city / "content" / "landmarks.json"
    data = json.loads(landmarks.read_text(encoding="utf-8"))
    data["landmarks"][0]["references"] = [
        "asset_hall_copper_roof", "asset_fixture_tower_photo_1",
        "asset_fixture_tower_photo_2",
    ]
    landmarks.write_text(json.dumps(data), encoding="utf-8")
    ok = run_validate(city)
    assert ok.returncode == 0, ok.stderr

    # Negative control: unknown asset ids still fail.
    data["landmarks"][0]["references"].append("asset_does_not_exist")
    landmarks.write_text(json.dumps(data), encoding="utf-8")
    bad = run_validate(city)
    assert bad.returncode == 1
    assert "unknown asset 'asset_does_not_exist'" in bad.stderr
