"""Facade-mounted street dressing (ER-005, ER-021, ER-023, ER-025)."""

from __future__ import annotations

import math

from shapely.geometry import Point

from ..util.rng import seeded
from .facade_geometry import (
    Building,
    is_shop_tags,
    linked_building,
    wall_anchor,
)
from .street_context import StreetEnv
from .streetscape_content import chance, flag, items, poi_scope, section

FLOWER_FLOOR_HEIGHT = 3.0
FLOWER_MOUNT_OFFSET = 0.82


def _u(key: str) -> float:
    return seeded(0, key)()


def _hkey(a: float, b: float, c: float) -> str:
    return f"{a:.2f},{b:.2f},{c:.2f}"


def _poi_xy(poi: dict) -> tuple[float, float]:
    return float(poi["x"]), float(poi["z"])


def _scope_ok(st: dict, key: str, pid: str) -> bool:
    scope = poi_scope(st, key)
    return scope is None or pid in scope


def _scoped_building_ids(env: StreetEnv, st: dict, key: str) -> set[int] | None:
    scope = poi_scope(st, key)
    if scope is None:
        return None
    ids: set[int] = set()
    for pid in scope:
        poi = env.pois.get(pid)
        if poi is None:
            continue
        x, z = _poi_xy(poi)
        building = linked_building(env.buildings, pid, x, z)
        if building is not None:
            ids.add(building.bid)
    return ids


def shop_links(env: StreetEnv) -> list[tuple[str, dict, Building, object, float]]:
    """Shop POIs linked to a building facade with a usable wall anchor."""
    out = []
    for pid in sorted(env.pois):
        poi = env.pois[pid]
        if not is_shop_tags(poi.get("tags", {})):
            continue
        x, z = _poi_xy(poi)
        building = linked_building(env.buildings, pid, x, z)
        if building is None or not building.windows or not building.walls:
            continue
        hit = wall_anchor(building, x, z, margin=0.4)
        if hit is None:
            continue
        wall, along = hit
        out.append((pid, poi, building, wall, along))
    return out


def _residential_windows(b: Building) -> bool:
    """True when a building façade may carry generic window dressing."""
    return bool(b.windows and b.levels >= 2)


def add_awnings(env: StreetEnv, st: dict, add) -> int:
    if not flag(st, "awnings", False):
        return 0
    p = chance(st, "awnings", 0.5)
    allowed = section(st, "awnings").get("variants")
    variants = [int(v) for v in allowed if isinstance(v, int)
                and not isinstance(v, bool) and 0 <= v <= 3] if isinstance(
                    allowed, list) else []
    if not variants:
        variants = [0, 1, 2, 3]
    placed = 0
    seen_wall: set[tuple[int, int]] = set()
    for pid, _poi, building, wall, along in shop_links(env):
        if not _scope_ok(st, "awnings", pid):
            continue
        if wall.length < 1.4:
            continue
        key = f"awning_{building.bid}_{pid}"
        if _u(key) >= p:
            continue
        if (building.bid, id(wall)) in seen_wall:
            continue
        seen_wall.add((building.bid, id(wall)))
        x, z = wall.point_at(along, 0.0)
        if env.water is not None and not env.water.is_empty \
                and env.water.covers(Point(x, z)):
            continue
        width = round(min(3.2, max(1.4, wall.length - 0.6)), 2)
        variant = variants[int(_u(key + "_v") * len(variants)) % len(variants)]
        if add("awning", x, z, f"pr_awning_{pid}",
               rot=wall.yaw, scale=width, variant=variant, validate=False):
            placed += 1
    return placed


def _lantern_areas(env: StreetEnv):
    """Walkable ground (pedestrian lanes and street sidewalks)."""
    if env.walkable is not None and not env.walkable.is_empty:
        return env.walkable
    ped = env.pedestrian_area()
    return None if ped.is_empty else ped


def add_wall_lanterns(env: StreetEnv, st: dict, add) -> int:
    if not flag(st, "wall_lanterns", False):
        return 0
    p = chance(st, "wall_lanterns", 0.3)
    ped = _lantern_areas(env)
    if ped is None:
        return 0
    scoped = _scoped_building_ids(env, st, "wall_lanterns")
    placed = 0
    for building in sorted(env.buildings, key=lambda b: b.bid):
        if scoped is not None and building.bid not in scoped:
            continue
        if not building.windows:
            continue
        for wi, wall in enumerate(building.walls):
            if wall.length < 1.5:
                continue
            mx, mz = wall.point_at(0.0, 0.45)
            if ped.distance(Point(mx, mz)) > 3.0:
                continue
            key = f"lantern_{building.bid}_{wi}"
            if _u(key) >= p:
                continue
            span = max(0.0, wall.length / 2 - 0.6)
            along = (_u(key + "_s") * 2 - 1) * min(span, 3.0)
            x, z = wall.point_at(along, 0.0)
            if env.water is not None and not env.water.is_empty \
                    and env.water.covers(Point(x, z)):
                continue
            if add("wall_lantern", x, z, f"pr_lantern_{building.bid}_{wi}",
                   rot=wall.yaw, variant=0, validate=False):
                placed += 1
    return placed


FLOWER_BOX_MAX_PER_BUILDING = 4


def add_flower_boxes(env: StreetEnv, st: dict, add) -> int:
    if not flag(st, "flower_boxes", False):
        return 0
    p = chance(st, "flower_boxes", 0.35)
    scoped = _scoped_building_ids(env, st, "flower_boxes")
    placed = 0
    for building in sorted(env.buildings, key=lambda b: b.bid):
        if scoped is not None and building.bid not in scoped:
            continue
        if not _residential_windows(building):
            continue
        # Deterministic candidate windows on upper-floor walls; the content
        # chance selects a subset, always capped per building.
        candidates: list[tuple[str, object, float, int, int]] = []
        for wi, wall in enumerate(building.walls):
            if wall.length < 1.4:
                continue
            bays = max(1, int(wall.length / 2.3))
            for floor in range(1, building.levels):
                for bi in range(bays):
                    key = f"flower_{building.bid}_{wi}_{floor}_{bi}"
                    if _u(key) >= p:
                        continue
                    along = (-wall.length / 2 + (bi + 0.5) * wall.length / bays)
                    along = max(-wall.length / 2 + 0.45,
                                min(wall.length / 2 - 0.45, along))
                    candidates.append((key, wall, along, floor, bays))
        candidates.sort(key=lambda c: (_u(c[0] + "_ord"), c[0]))
        for key, wall, along, floor, bays in candidates[:FLOWER_BOX_MAX_PER_BUILDING]:
            x, z = wall.point_at(along, 0.14)
            if env.water is not None and not env.water.is_empty \
                    and env.water.covers(Point(x, z)):
                continue
            mount = floor * FLOWER_FLOOR_HEIGHT + FLOWER_MOUNT_OFFSET
            width = round(min(1.0, max(0.6, wall.length / bays * 0.42)), 2)
            variant = int(_u(key + "_v") * 5) % 5
            if add("flower_box", x, z,
                   f"pr_flower_{key[len('flower_'):]}",
                   rot=wall.yaw, scale=width, variant=variant,
                   y_offset=mount, validate=False):
                placed += 1
    return placed


def add_hanging_baskets(env: StreetEnv, st: dict, add) -> int:
    if not flag(st, "hanging_baskets", False):
        return 0
    p = chance(st, "hanging_baskets", 0.3)
    placed = 0
    for pid, _poi, building, wall, along in shop_links(env):
        if not _scope_ok(st, "hanging_baskets", pid):
            continue
        if wall.length < 1.2:
            continue
        key = f"basket_{pid}"
        if _u(key) >= p:
            continue
        span = max(0.0, wall.length / 2 - 0.6)
        off = along + (_u(key + "_s") * 2 - 1) * min(span, 1.2)
        off = max(-span, min(span, off))
        x, z = wall.point_at(off, 0.0)
        if env.water is not None and not env.water.is_empty \
                and env.water.covers(Point(x, z)):
            continue
        if add("hanging_basket", x, z, f"pr_basket_{pid}",
               rot=wall.yaw, variant=0, validate=False):
            placed += 1
    return placed


def add_menu_cases(env: StreetEnv, st: dict, add) -> int:
    entries = items(st, "menu_cases")
    if not entries:
        return 0
    placed = 0
    for entry in entries:
        pid = entry["poi"]
        poi = env.pois.get(pid)
        if poi is None:
            continue
        x, z = _poi_xy(poi)
        building = linked_building(env.buildings, pid, x, z)
        if building is None or not building.walls:
            continue
        hit = wall_anchor(building, x, z, margin=0.5)
        if hit is None:
            continue
        wall, along = hit
        span = max(0.0, wall.length / 2 - 0.6)
        # beside the entrance/POI, offset along the wall tangent
        off = along + (1.25 if along + 1.25 <= span else -1.25)
        off = max(-span, min(span, off))
        wx, wz = wall.point_at(off, 0.0)
        if env.water is not None and not env.water.is_empty \
                and env.water.covers(Point(wx, wz)):
            continue
        kwargs = {}
        text = entry.get("text")
        if isinstance(text, str) and text.strip():
            kwargs["label"] = text.strip()[:40]
        if add("menu_case", wx, wz, f"pr_menucase_{pid}",
               rot=wall.yaw, variant=0, validate=False, **kwargs):
            placed += 1
    return placed
