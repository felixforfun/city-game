"""Hermetic A7.4-thin shot generation tests."""

import importlib.util
import json
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
SPEC = importlib.util.spec_from_file_location("shots", ROOT / "tools" / "shots.py")
assert SPEC is not None and SPEC.loader is not None
shots = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(shots)


def city_pack(tmp_path: Path) -> tuple[str, Path]:
    city = "sample"
    base = tmp_path / "cities" / city
    (base / "content").mkdir(parents=True)
    (base / "city.yaml").write_text(
        "id: sample\nseed: 77\nboxes:\n  slice:\n    frame_bbox: [-20, -10, 30, 40]\n",
        encoding="utf-8",
    )
    (base / "content" / "world.json").write_text('{"spawns": []}', encoding="utf-8")
    (base / "content" / "landmarks.json").write_text('{"landmarks": []}', encoding="utf-8")
    return city, base


def test_generation_schema_count_and_determinism(tmp_path: Path) -> None:
    city, base = city_pack(tmp_path)
    shots.ROOT = tmp_path
    first = shots.generate(city, "box:slice")
    first_bytes = (base / "qa" / "shots.json").read_bytes()
    second = shots.generate(city, "box:slice")
    assert first == second
    assert first_bytes == (base / "qa" / "shots.json").read_bytes()
    assert len(first) == 8
    for shot in first:
        assert set(("id", "pos", "target", "fov")) <= shot.keys()
        assert len(shot["pos"]) == len(shot["target"]) == 3
        assert -20 <= shot["pos"][0] <= 30
        assert -10 <= shot["pos"][2] <= 40
    bench = json.loads((base / "qa" / "bench-path.json").read_text())
    assert len(bench["path"]) == 8


def test_negative_control_missing_config_fails(tmp_path: Path) -> None:
    shots.ROOT = tmp_path
    with pytest.raises(SystemExit) as exc:
        shots.generate("missing", "box:slice")
    assert exc.value.code != 0
    assert "A7.4" in str(exc.value.code)


def test_invalid_set_name_fails_before_browser_import(tmp_path: Path) -> None:
    city, _ = city_pack(tmp_path)
    shots.ROOT = tmp_path
    shots.generate(city, "box:slice")
    with pytest.raises(SystemExit) as exc:
        shots.capture(city, "../escape")
    assert exc.value.code != 0
    assert "A7.4" in str(exc.value.code)


def test_generation_uses_terrain_and_road_graph_when_present(tmp_path: Path) -> None:
    import numpy as np

    city, base = city_pack(tmp_path)
    shots.ROOT = tmp_path
    terrain = base / "build" / "work" / "terrain_raw"
    terrain.mkdir(parents=True)
    grid = np.full((251, 251), 4.0, dtype=np.float32)
    grid[125, 125] = 9.0
    np.save(terrain / "c_0_0.npy", grid)
    graph = {"edges": [{"points": [[0.0, 0.0], [10.0, 0.0]]}]}
    (base / "build" / "roads.graph.json").write_text(json.dumps(graph), encoding="utf-8")
    generated = shots.generate(city, "box:slice")
    assert len(generated) == 8
    for shot in generated:
        assert shot["pos"][1] >= 4.0 + 1.7 - 0.01
