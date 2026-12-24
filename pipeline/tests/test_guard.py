"""Tests for the engine guard (A0.6)."""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "tools"))

from guard_engine import find_violations  # noqa: E402


def make_city(root: Path, guard_terms: list[str]) -> None:
    city = root / "cities" / "testville"
    city.mkdir(parents=True)
    terms = ", ".join(f'"{term}"' for term in guard_terms)
    (city / "city.yaml").write_text(
        f"id: testville\nguard_terms: [{terms}]\n",
        encoding="utf-8",
    )


def test_forbidden_term_in_engine_source_fails(tmp_path: Path) -> None:
    make_city(tmp_path, ["ham"])
    src = tmp_path / "engine" / "src"
    src.mkdir(parents=True)
    (src / "main.ts").write_text("const city = 'testville';\n", encoding="utf-8")
    assets = tmp_path / "engine" / "assets"
    assets.mkdir(parents=True)
    (assets / "catalog.json").write_text('{"note": "testville"}\n', encoding="utf-8")
    violations = find_violations(tmp_path, tmp_path / "guard_allow.txt")
    assert sorted((v.path.name, v.line, v.term) for v in violations) == [
        ("catalog.json", 1, "testville"),
        ("main.ts", 1, "testville"),
    ]


def test_whole_word_matching_passes(tmp_path: Path) -> None:
    make_city(tmp_path, ["ham"])
    src = tmp_path / "engine" / "src"
    src.mkdir(parents=True)
    (src / "main.ts").write_text("const hammer = 'testvilleish';\n", encoding="utf-8")
    assert find_violations(tmp_path, tmp_path / "guard_allow.txt") == []


def test_allow_listed_line_passes(tmp_path: Path) -> None:
    make_city(tmp_path, ["ham"])
    src = tmp_path / "engine" / "src"
    src.mkdir(parents=True)
    (src / "main.ts").write_text("keep\nconst city = 'testville';\n", encoding="utf-8")
    (src / "other.ts").write_text("// testville in a comment\n", encoding="utf-8")
    allow = tmp_path / "tools" / "guard_allow.txt"
    allow.parent.mkdir()
    allow.write_text("engine/src/main.ts:2  testville  intentional\n", encoding="utf-8")
    violations = find_violations(tmp_path, allow)
    assert [(v.path.name, v.term) for v in violations] == [("other.ts", "testville")]


def test_guard_term_also_fails(tmp_path: Path) -> None:
    make_city(tmp_path, ["Ham Street"])
    src = tmp_path / "engine" / "src"
    src.mkdir(parents=True)
    (src / "main.ts").write_text("const street = 'HAM STREET';\n", encoding="utf-8")
    violations = find_violations(tmp_path, tmp_path / "guard_allow.txt")
    assert [(v.path.name, v.term) for v in violations] == [("main.ts", "ham street")]


def test_fixture_city_is_not_guarded(tmp_path: Path) -> None:
    fixture = tmp_path / "cities" / "_fixture"
    fixture.mkdir(parents=True)
    (fixture / "city.yaml").write_text("id: _fixture\nguard_terms: [secretterm]\n", encoding="utf-8")
    src = tmp_path / "engine" / "src"
    src.mkdir(parents=True)
    (src / "main.ts").write_text("const x = 'secretterm';\n", encoding="utf-8")
    assert find_violations(tmp_path, tmp_path / "guard_allow.txt") == []
