#!/usr/bin/env python3
"""Engine guard: city identifiers must never leak into engine code (A0.6).

Forbidden terms come from every `cities/*/city.yaml` except `_fixture`: the
city `id` plus its optional `guard_terms`. Matching is whole-word and
case-insensitive. Justified exceptions live in `tools/guard_allow.txt` as
`path:line  term  reason`.
"""

from __future__ import annotations

import argparse
import re
import sys
from dataclasses import dataclass
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parents[1]
ALLOW_FILE = ROOT / "tools" / "guard_allow.txt"
FIXTURE_CITY = "_fixture"

SCAN_DIRS = ("engine/src", "pipeline/citycompiler", "tools")
SCAN_SUFFIXES = (".ts", ".tsx", ".js", ".mjs", ".py", ".glsl", ".wgsl")
ASSET_GLOB = "engine/assets/**/*.json"


@dataclass
class Violation:
    path: Path
    line: int
    term: str

    def format(self, root: Path) -> str:
        try:
            shown = self.path.relative_to(root)
        except ValueError:
            shown = self.path
        return f"{shown.as_posix()}:{self.line}: forbidden term '{self.term}'"


@dataclass(frozen=True)
class AllowEntry:
    path: str
    line: int
    term: str


def collect_terms(root: Path) -> set[str]:
    """Forbidden terms: every non-fixture city id plus its guard_terms."""
    terms: set[str] = set()
    cities = root / "cities"
    if not cities.is_dir():
        return terms
    for city_dir in sorted(cities.iterdir()):
        config = city_dir / "city.yaml"
        if not city_dir.is_dir() or city_dir.name == FIXTURE_CITY or not config.is_file():
            continue
        try:
            data = yaml.safe_load(config.read_text(encoding="utf-8"))
        except Exception as exc:  # noqa: BLE001 - report unreadable city packs
            print(f"warning: cannot read {config.relative_to(root)}: {exc}", file=sys.stderr)
            continue
        if not isinstance(data, dict):
            continue
        city_terms: list[str] = []
        if isinstance(data.get("id"), str) and data["id"]:
            city_terms.append(data["id"])
        guard = data.get("guard_terms")
        if isinstance(guard, list):
            city_terms.extend(term for term in guard if isinstance(term, str) and term)
        if city_terms:
            terms.update(city_terms)
    return terms


def collect_files(root: Path) -> list[Path]:
    files: list[Path] = []
    for rel_dir in SCAN_DIRS:
        base = root / rel_dir
        if not base.is_dir():
            continue
        files.extend(path for path in sorted(base.rglob("*")) if path.suffix in SCAN_SUFFIXES and path.is_file())
    assets = root / "engine" / "assets"
    if assets.is_dir():
        files.extend(path for path in sorted(assets.rglob("*.json")) if path.is_file())
    return files


def parse_allow_file(path: Path) -> set[AllowEntry]:
    entries: set[AllowEntry] = set()
    if not path.is_file():
        return entries
    for raw in path.read_text(encoding="utf-8").splitlines():
        line = raw.strip()
        if not line or line.startswith("#"):
            continue
        parts = line.split()
        if len(parts) < 3 or ":" not in parts[0]:
            print(f"warning: bad guard_allow.txt line: {raw}", file=sys.stderr)
            continue
        file_part, _, line_part = parts[0].rpartition(":")
        try:
            line_no = int(line_part)
        except ValueError:
            print(f"warning: bad guard_allow.txt line: {raw}", file=sys.stderr)
            continue
        entries.add(AllowEntry(file_part.replace("\\", "/"), line_no, parts[1].lower()))
    return entries


def find_violations(root: Path, allow_file: Path = ALLOW_FILE) -> list[Violation]:
    terms = collect_terms(root)
    if not terms:
        return []
    pattern = re.compile(
        r"\b(?:" + "|".join(re.escape(term) for term in sorted(terms)) + r")\b",
        re.IGNORECASE,
    )
    allowed = parse_allow_file(allow_file)
    violations: list[Violation] = []
    for path in collect_files(root):
        try:
            text = path.read_text(encoding="utf-8")
        except (OSError, UnicodeDecodeError) as exc:
            print(f"warning: cannot read {path}: {exc}", file=sys.stderr)
            continue
        try:
            shown = path.relative_to(root).as_posix()
        except ValueError:
            shown = path.as_posix()
        for line_no, line in enumerate(text.splitlines(), 1):
            match = pattern.search(line)
            if match is None:
                continue
            term = match.group(0).lower()
            if AllowEntry(shown, line_no, term) in allowed:
                continue
            violations.append(Violation(path, line_no, term))
    return violations


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Guard engine code against city identifiers.")
    parser.parse_args(argv)
    terms = collect_terms(ROOT)
    if not terms:
        print("ok: no guarded cities")
        return 0
    violations = find_violations(ROOT)
    for violation in violations:
        print(violation.format(ROOT), file=sys.stderr)
    if violations:
        print(f"FAILED guard: {len(violations)} violation(s)", file=sys.stderr)
        return 1
    print(f"ok: guard clean ({len(terms)} term(s))")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
