"""Shared helpers for city-pack validation."""

from __future__ import annotations

import json
import re
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Iterator

import yaml
from jsonschema import Draft202012Validator


ROOT = Path(__file__).resolve().parents[1]
SCHEMAS = ROOT / "schemas"

GLOBS: list[tuple[str, str]] = [
    ("city.yaml", "city"),
    ("districts.json", "districts"),
    ("ledger.json", "ledger"),
    ("content/landmarks.json", "landmarks"),
    ("content/landmarks/*.spec.json", "landmark-spec"),
    ("content/activities/*.json", "activity"),
    ("content/missions/*.json", "mission"),
    ("content/story/*.json", "story"),
    ("content/facts.json", "facts"),
    ("content/collectibles.json", "collectibles"),
    ("content/world.json", "world"),
    ("content/liveliness.json", "liveliness"),
    ("content/harbor.json", "harbor"),
    ("content/businesses.json", "businesses"),
    ("content/identity.json", "identity"),
    ("content/streetscape.json", "streetscape"),
    ("content/i18n/*.json", "i18n"),
]

PLACE_KEYS = {"poi", "osm", "landmark", "offset", "entrance", "pos", "y", "src"}
FACT_REF_RE = re.compile(r"\[(fact_[a-z0-9_]+)\]")


@dataclass
class Error:
    file: Path
    path: str
    message: str

    def format(self) -> str:
        try:
            shown = self.file.relative_to(ROOT)
        except ValueError:
            shown = self.file
        return f"{shown}: {self.path}: {self.message}"


def jp(*parts: object) -> str:
    return ".".join(str(p) for p in parts if p not in ("", None))


def load_schema(name: str) -> Draft202012Validator | None:
    path = SCHEMAS / f"{name}.schema.json"
    if not path.exists():
        return None
    return Draft202012Validator(json.loads(path.read_text(encoding="utf-8")))


def schema_validate(
    data: Any,
    schema_name: str,
    file: Path,
    errors: list[Error],
    prefix: str = "",
) -> None:
    validator = load_schema(schema_name)
    if validator is None:
        errors.append(Error(file, prefix or "$", f"missing schema schemas/{schema_name}.schema.json"))
        return
    for err in sorted(validator.iter_errors(data), key=lambda e: [str(p) for p in e.absolute_path]):
        path = jp(prefix, *err.absolute_path) or "$"
        errors.append(Error(file, path, err.message))


def load_data(file: Path, errors: list[Error]) -> Any | None:
    try:
        text = file.read_text(encoding="utf-8")
        if file.suffix == ".yaml":
            return yaml.safe_load(text)
        return json.loads(text)
    except Exception as exc:  # noqa: BLE001 - report all parse failures
        errors.append(Error(file, "$", f"cannot parse file: {exc}"))
        return None


def walk(node: Any, path: str = "") -> Iterator[tuple[str, Any]]:
    yield path, node
    if isinstance(node, dict):
        for key, value in node.items():
            yield from walk(value, jp(path, key))
    elif isinstance(node, list):
        for idx, value in enumerate(node):
            yield from walk(value, jp(path, idx))


def ids_from(data: Any, key: str, id_field: str = "id") -> list[str]:
    if not isinstance(data, dict):
        return []
    items = data.get(key, [])
    if not isinstance(items, list):
        return []
    return [str(item[id_field]) for item in items if isinstance(item, dict) and id_field in item]


def build_ids(city_dir: Path) -> dict[str, set[str]] | None:
    build = city_dir / "build"
    if not build.is_dir():
        return None
    metas = sorted(build.rglob("meta.json"))
    if not metas:
        return None  # build started (work/ only) but no compiled ids yet
    result = {"poi": set(), "entrance": set()}
    used = False
    for meta_path in metas:
        try:
            meta = json.loads(meta_path.read_text(encoding="utf-8"))
        except Exception:
            continue
        if "pois" not in meta and "entrances" not in meta:
            continue  # stage-only meta (terrain, roads) has no ids yet
        used = True
        for field, target in (("pois", "poi"), ("entrances", "entrance")):
            for item in meta.get(field, []) or []:
                if isinstance(item, str):
                    result[target].add(item)
                elif isinstance(item, dict) and isinstance(item.get("id"), str):
                    result[target].add(item["id"])
    return result if used else None


def is_place(node: Any) -> bool:
    return (
        isinstance(node, dict)
        and bool(node)
        and set(node) <= PLACE_KEYS
        and any(k in node for k in ("poi", "osm", "landmark", "entrance", "pos"))
    )


def check_duplicates(ids: list[str], file: Path, path: str, errors: list[Error]) -> None:
    seen: set[str] = set()
    for item in ids:
        if item in seen:
            errors.append(Error(file, path, f"duplicate id '{item}'"))
        seen.add(item)


