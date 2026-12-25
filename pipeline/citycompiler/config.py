"""city.yaml loading, validation and Area resolution (A1.1)."""

from __future__ import annotations

import json
from functools import lru_cache
from pathlib import Path

import jsonschema
import yaml
from shapely.geometry import shape
from shapely.geometry.base import BaseGeometry
from shapely.ops import unary_union

ROOT = Path(__file__).resolve().parents[2]


class ConfigError(Exception):
    pass


def city_dir(city: str) -> Path:
    return ROOT / "cities" / city


@lru_cache(maxsize=8)
def _schema() -> dict:
    return json.loads((ROOT / "schemas" / "city.schema.json").read_text(encoding="utf-8"))


class City:
    """Validated city.yaml plus the paths derived from it."""

    def __init__(self, city_id: str, data: dict) -> None:
        self.id = city_id
        self.data = data
        self.dir = city_dir(city_id)

    def __getitem__(self, key: str):
        return self.data[key]

    def get(self, key: str, default=None):
        return self.data.get(key, default)

    @property
    def build_dir(self) -> Path:
        return self.dir / "build"

    def work_dir(self, stage: str) -> Path:
        return self.build_dir / "work" / stage


def load(city: str) -> City:
    """Load and schema-validate cities/<city>/city.yaml."""
    path = city_dir(city) / "city.yaml"
    if not path.is_file():
        raise ConfigError(f"city pack not found: {path}")
    try:
        data = yaml.safe_load(path.read_text(encoding="utf-8"))
    except yaml.YAMLError as exc:
        raise ConfigError(f"{path}: invalid YAML: {exc}") from exc
    if data.get("id") != city:
        raise ConfigError(f"{path}: id {data.get('id')!r} != directory name {city!r}")
    validator = jsonschema.Draft202012Validator(_schema())
    errors = sorted(validator.iter_errors(data), key=lambda e: list(e.path))
    if errors:
        first = errors[0]
        where = ".".join(str(p) for p in first.path) or "<root>"
        raise ConfigError(f"{path}: {where}: {first.message}")
    return City(city, data)


def load_districts(city: str) -> list[dict]:
    path = city_dir(city) / "districts.json"
    if not path.is_file():
        return []
    return json.loads(path.read_text(encoding="utf-8")).get("districts", [])


def district_polygons(city: City) -> dict[str, BaseGeometry]:
    """District id -> frame-coordinate polygon, if the build has written one."""
    path = city.work_dir("districts") / "districts.json"
    if not path.is_file():
        return {}
    raw = json.loads(path.read_text(encoding="utf-8")).get("districts", [])
    return {d["id"]: shape(d["geometry"]) for d in raw if d.get("geometry")}


def hero_polygons(city: City) -> BaseGeometry | None:
    """Union of hero-tier district polygons (frame coords), None if unknown."""
    polys = district_polygons(city)
    if not polys:
        return None
    hero = [poly for d in load_districts(city.id)
            if (poly := polys.get(d["id"])) is not None and d.get("tier", "hero") == "hero"]
    return unary_union(hero) if hero else None


class Area:
    """Hero polygon(s) in frame coordinates plus the surrounding/background rings."""

    def __init__(self, kind: str, hero: BaseGeometry, ring_l1_m: float, ring_l2_m: float) -> None:
        self.kind = kind
        self.hero = hero
        # 32 segments per quarter-circle keeps ring geometry deterministic
        self.surrounding = hero.buffer(ring_l1_m, quad_segs=32).difference(hero)
        outer1 = hero.buffer(ring_l1_m, quad_segs=32)
        self.background = hero.buffer(ring_l2_m, quad_segs=32).difference(outer1)

    @property
    def polygon(self) -> BaseGeometry:
        """Everything the area covers (hero + both rings)."""
        return self.hero.buffer(0).union(self.surrounding).union(self.background)


def resolve_area(city: City, area: str) -> Area:
    """`pilot` | `district:<id>` | `all` | `box:<name>` -> Area."""
    pilot = city.data["pilot"]
    ring_l1 = float(pilot["ring_l1_m"])
    ring_l2 = float(pilot["ring_l2_m"])

    if area.startswith("box:"):
        name = area.removeprefix("box:")
        entry = city.data.get("boxes", {}).get(name)
        if entry is None:
            raise ConfigError(f"{city.id}: no box {name!r} in city.yaml")
        x0, z0, x1, z1 = entry["frame_bbox"]
        return Area(area, _box_poly(x0, z0, x1, z1), ring_l1, ring_l2)

    polys = district_polygons(city)
    if not polys:
        raise ConfigError(
            f"{city.id}: no district geometry in {city.work_dir('districts')}; "
            "run `scout --step districts` first")

    if area == "pilot":
        sel = pilot["selection"] or {}
        wanted = sel.get("district")
        ids = [wanted] if wanted else list(polys)
    elif area.startswith("district:"):
        ids = [area.removeprefix("district:")]
    elif area == "all":
        ids = list(polys)
    else:
        raise ConfigError(f"unknown area {area!r}")

    missing = [i for i in ids if i not in polys]
    if missing:
        raise ConfigError(f"{city.id}: no geometry for district(s) {missing}")
    hero = unary_union([polys[i] for i in ids])
    return Area(area, hero, ring_l1, ring_l2)


def _box_poly(x0: float, z0: float, x1: float, z1: float) -> BaseGeometry:
    from shapely.geometry import box

    return box(min(x0, x1), min(z0, z1), max(x0, x1), max(z0, z1))
