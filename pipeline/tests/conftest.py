"""Session setup: make the suite hermetic.

Many tests read cities/_fixture/build/ (gitignored, generated). Before the
first test, rebuild it when it is missing or stale (hash of the compiler code
plus the fixture inputs differs from the hash recorded at the last build), so a
clean checkout passes `pytest` and `make check` without a manual build.
Set CITYGAME_REBUILD=1 to force a rebuild.
"""

from __future__ import annotations

import hashlib
import os
import subprocess
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
FIXTURE = ROOT / "cities" / "_fixture"
STAMP = FIXTURE / "build" / ".inputs-hash"


def _inputs_hash() -> str:
    h = hashlib.sha256()
    roots = [ROOT / "pipeline" / "citycompiler", FIXTURE / "city.yaml", FIXTURE / "cache",
             FIXTURE / "content", ROOT / "schemas", ROOT / "engine" / "assets" / "map-style.json"]
    for root in roots:
        files = [root] if root.is_file() else sorted(p for p in root.rglob("*") if p.is_file())
        for p in files:
            if "__pycache__" in p.parts or p.suffix == ".pyc":
                continue
            h.update(str(p.relative_to(ROOT)).encode())
            h.update(p.read_bytes())
    return h.hexdigest()


def _run(*args: str) -> None:
    subprocess.run([sys.executable, "-m", "citycompiler", "_fixture", *args], cwd=ROOT / "pipeline",
                   check=True, stdout=subprocess.DEVNULL)


@pytest.fixture(scope="session", autouse=True)
def fixture_build() -> None:
    manifest = FIXTURE / "build" / "manifest.json"
    want = _inputs_hash()
    fresh = manifest.is_file() and STAMP.is_file() and STAMP.read_text().strip() == want
    if fresh and not os.environ.get("CITYGAME_REBUILD"):
        return
    _run("build", "--area", "all")  # also runs the districts step when missing
    STAMP.write_text(want + "\n")
