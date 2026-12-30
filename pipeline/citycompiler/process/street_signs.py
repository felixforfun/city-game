"""Street traffic signs, directory pylons and advertising columns
(ER-019, ER-020). Content/OSM keyed and deterministic."""

from __future__ import annotations

import math

from .facade_geometry import Building  # noqa: F401  (typing re-export)
from .street_context import StreetEnv
from .street_props import (
    KIND_VARIANT,
    _poi_and_building,
    _pick_spots,
    _u,
    footprint_free,
    valid_pavement,
)
from .streetscape_content import items, section


def _sign_variant(kind: object) -> int:
    if not isinstance(kind, str):
        return 0
    key = kind.strip().lower()
    key = KIND_VARIANT["traffic_alias"].get(key, key)
    return KIND_VARIANT["traffic_sign"].get(key, 0)


def place_traffic_signs(env: StreetEnv, st: dict, add) -> int:
    placed = 0
    opts = section(st, "traffic_signs")
    raw_items = opts.get("items")
    entries = [e for e in raw_items if isinstance(e, dict)
               and isinstance(e.get("poi"), str)] if isinstance(raw_items, list) else []
    for idx, entry in enumerate(entries):
        pid = entry["poi"]
        poi, building, _xy = _poi_and_building(env, pid)
        if poi is None:
            continue
        variant = _sign_variant(entry.get("kind"))
        spots = _pick_spots(env, poi, building, 0.8, 4.0, margin=0.35,
                            include_poi=True)
        if not spots:
            continue
        x, z, yaw = spots[0]
        if add("traffic_sign", x, z, f"pr_sign_{pid}_{idx}",
               rot=yaw, variant=variant, validate=True):
            placed += 1
    if opts.get("auto_osm") is True:
        for rec in getattr(env.layers, "traffic_signs", []):
            pts = rec.get("points") or []
            if not pts:
                continue
            text = str(rec.get("tags", {}).get("traffic_sign", "")).lower()
            kind = None
            for token, name in (
                ("pedestrian", "pedestrian_zone"), ("no_entry", "no_entry"),
                ("noentry", "no_entry"), ("parking", "parking"),
                ("arrow", "arrow"), ("speed", "speed"), ("limit", "speed"),
            ):
                if token in text:
                    kind = name
                    break
            if kind is None:
                continue
            x, z = pts[0][0], pts[0][1]
            if not valid_pavement(env, x, z):
                continue
            rid = str(rec.get("id", "")).replace("/", "_")
            if add("traffic_sign", x, z, f"pr_sign_osm_{rid}",
                   rot=_u(f"sign_osm_{rid}") * 2 * math.pi,
                   variant=_sign_variant(kind), validate=True):
                placed += 1
    return placed


def place_directory_pylons(env: StreetEnv, st: dict, add) -> int:
    placed = 0
    for idx, entry in enumerate(items(st, "directory_pylons")):
        pid = entry["poi"]
        poi, building, _xy = _poi_and_building(env, pid)
        if poi is None:
            continue
        panels = max(3, min(5, int(entry.get("panels", 4))))
        variant = panels - 3
        for x, z, yaw in _pick_spots(env, poi, building, 1.2, 4.0,
                                     margin=0.45, include_poi=True):
            if not footprint_free(env, x, z, yaw, 0.45, 0.28):
                continue
            if add("directory_pylon", x, z, f"pr_pylon_{pid}_{idx}",
                   rot=yaw, variant=variant, validate=True):
                placed += 1
                break
    return placed


def place_advertising_columns(env: StreetEnv, st: dict, add) -> int:
    placed = 0
    for idx, entry in enumerate(items(st, "advertising_columns")):
        pid = entry["poi"]
        poi, building, _xy = _poi_and_building(env, pid)
        if poi is None:
            continue
        for x, z, yaw in _pick_spots(env, poi, building, 1.8, 5.0,
                                     margin=0.9, include_poi=True):
            if not footprint_free(env, x, z, yaw, 0.8, 0.8):
                continue
            if add("advertising_column", x, z, f"pr_column_{pid}_{idx}",
                   rot=yaw, variant=0, validate=True):
                placed += 1
                break
    return placed
