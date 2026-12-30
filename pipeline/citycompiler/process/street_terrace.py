"""Terrace furniture, windbreak barriers and parked bicycles (ER-002,
ER-013, ER-024). Deterministic placements driven by OSM outdoor_seating and
content/streetscape.json."""

from __future__ import annotations

import math

from ..util.rng import seeded
from .street_context import StreetEnv
from .street_props import TERRACE_STYLE_VARIANT, valid_pavement


def _u(key: str) -> float:
    return seeded(0, key)()


def add_terrace_furniture(add, rec_id: str, x: float, z: float, k: int) -> None:
    """ER-002: deterministic table + 2-4 chairs at an umbrella base."""
    rng = seeded(0, f"terrace_furniture_{rec_id}_{k}")
    tv = int(rng() * 2) % 2
    if not add("cafe_table", x, z, f"pr_cafe_table_{rec_id}_{k}",
               rot=rng() * 2 * math.pi, variant=tv, validate=True):
        return
    n = 2 + int(rng() * 3)        # 2..4 chairs
    base = rng() * 2 * math.pi
    for j in range(n):
        ang = base + j * 2 * math.pi / n + (rng() - 0.5) * 0.18
        rad = 0.68 + (rng() - 0.5) * 0.12
        cx = x + math.cos(ang) * rad
        cz = z + math.sin(ang) * rad
        rot = math.atan2(x - cx, z - cz)
        add("cafe_chair", cx, cz, f"pr_cafe_chair_{rec_id}_{k}_{j}",
            rot=rot, variant=tv, validate=True)


def add_terrace_barriers(env: StreetEnv, st: dict, add,
                         spots_by_poi: dict[str, list[tuple[float, float]]]
                         ) -> int:
    from .streetscape_content import terrace_barriers

    enabled, style = terrace_barriers(st)
    if not enabled:
        return 0
    placed = 0
    for rec_id in sorted(spots_by_poi):
        spots = spots_by_poi[rec_id]
        if not spots:
            continue
        cx = sum(p[0] for p in spots) / len(spots)
        cz = sum(p[1] for p in spots) / len(spots)
        radius = max(2.0, max(math.hypot(x - cx, z - cz) for x, z in spots) + 0.85)
        radius = min(radius, 8.0)
        n = max(6, int(round(2 * math.pi * radius / 1.25)))
        gap = int(_u(f"terrace_gap_{rec_id}") * n) % n
        phase = _u(f"terrace_phase_{rec_id}") * 2 * math.pi / n
        variant = (int(_u(f"terrace_style_{rec_id}") * 3) % 3
                   if style == "auto" else TERRACE_STYLE_VARIANT[style])
        for i in range(n):
            if i == gap:
                continue
            ang = phase + i * 2 * math.pi / n
            x = cx + math.cos(ang) * radius
            z = cz + math.sin(ang) * radius
            if not valid_pavement(env, x, z):
                continue
            yaw = math.atan2(math.cos(ang), math.sin(ang))
            if add("terrace_barrier", x, z,
                   f"pr_barrier_{rec_id}_{i}", rot=yaw,
                   variant=variant, validate=True):
                placed += 1
    return placed


def add_bicycles_for_rack(add, rack_id: str, x: float, z: float,
                          rot: float) -> int:
    """ER-013: 2-4 deterministic bicycles leaning at one rack."""
    rng = seeded(0, f"bikes_{rack_id}")
    count = 2 + int(rng() * 3)        # 2..4
    c, s = math.cos(rot), math.sin(rot)
    offsets = [(-0.42, 0.0), (0.0, 0.0), (0.42, 0.0), (0.21, 0.32), (-0.21, 0.32)]
    placed = 0
    for j in range(count):
        placed_here = False
        for lx, lz in offsets[j:]:
            bx = x + lx * c + lz * s
            bz = z - lx * s + lz * c
            if add("bicycle", bx, bz, f"pr_bicycle_{rack_id}_{j}",
                   rot=rot, variant=0, validate=True):
                placed += 1
                placed_here = True
                break
        if not placed_here:
            continue
    return placed
