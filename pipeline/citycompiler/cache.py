"""Download cache + sources.lock.json bookkeeping (A1.2)."""

from __future__ import annotations

import hashlib
import json
import datetime as dt
from dataclasses import dataclass
from pathlib import Path


class Cache:
    """Per-source download cache under cities/<c>/cache/<source-id>/."""

    def __init__(self, city_dir: Path, source_id: str) -> None:
        self.dir = city_dir / "cache" / source_id

    def path(self, name: str) -> Path:
        self.dir.mkdir(parents=True, exist_ok=True)
        return self.dir / name

    def has(self, name: str) -> bool:
        return self.path(name).is_file()

    def get(self, name: str) -> bytes | None:
        p = self.path(name)
        return p.read_bytes() if p.is_file() else None


@dataclass
class LockedFile:
    file: str
    url: str
    retrieved: str
    sha256: str
    crs: str
    licence: str
    attribution: str
    modified: bool


def write_lock(city_dir: Path, source_id: str, entries: list[LockedFile]) -> Path:
    path = city_dir / "sources.lock.json"
    lock = json.loads(path.read_text("utf-8")) if path.is_file() else {}
    lock[source_id] = [e.__dict__ for e in entries]
    path.write_text(json.dumps(lock, indent=2) + "\n", encoding="utf-8")
    return path


def sha256_of(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def today() -> str:
    return f"{dt.date.today():%Y-%m-%d}"
