"""Street-dressing orchestrator and ground details (ER-011, ER-022).

Called from props.run_props after the base OSM props are emitted. All
placements are deterministic and gated by the optional content file, while
OSM-derived data (outdoor seating, barriers, parked bikes, tree pits on
paving) works without it.
"""

from __future__ import annotations

import math

from shapely.geometry import Point

from ..util.rng import seeded
from .street_context import StreetEnv
from .street_facade import (
    add_awnings,
    add_flower_boxes,
    add_hanging_baskets,
    add_menu_cases,
    add_wall_lanterns,
)
from .street_props import (
    place_beer_tables,
    place_canopy_stalls,
    place_display_racks,
    place_newsstands,
    place_osm_planters,
    place_planter_entries,
    place_sandwich_boards,
)
from .street_signs import (
    place_advertising_columns,
    place_directory_pylons,
    place_traffic_signs,
)
from .street_terrace import add_bicycles_for_rack, add_terrace_barriers
from .streetscape_content import (
    chance,
    flag,
    ground_option,
    load_streetscape,
)


def _u(key: str) -> float:
    return seeded(0, key)()


def _in_poly(poly, x: float, z: float) -> bool:
    return not poly.is_empty and poly.covers(Point(x, z))


def _safe_ground(env: StreetEnv, x: float, z: float,
                 allow_asphalt: bool) -> bool:
    pt = Point(x, z)
    if env.built is not None and not env.built.is_empty and env.built.covers(pt):
        return False
    if env.water is not None and not env.water.is_empty and env.water.covers(pt):
        return False
    if (not allow_asphalt and env.carriageway is not None
            and not env.carriageway.is_empty and env.carriageway.covers(pt)):
        return False
    return True


def _grid_points(poly, spacing: float, key: str):
    minx, minz, maxx, maxz = poly.bounds
    nx = max(1, int(math.ceil((maxx - minx) / spacing)))
    nz = max(1, int(math.ceil((maxz - minz) / spacing)))
    for ix in range(nx):
        for iz in range(nz):
            rng = seeded(0, f"{key}_{ix}_{iz}")
            cx = minx + (ix + 0.15 + 0.7 * rng()) * spacing
            cz = minz + (iz + 0.15 + 0.7 * rng()) * spacing
            yield cx, cz


def _polygon_parts(geom):
    if geom.is_empty:
        return []
    return list(geom.geoms) if hasattr(geom, "geoms") else [geom]


def add_manholes(env: StreetEnv, st: dict, add) -> int:
    enabled, allow_asphalt = ground_option(st, "manholes")
    if not enabled:
        return 0
    areas = list(env.paved_areas)
    if allow_asphalt:
        areas += list(env.road_areas)
    placed: list[tuple[float, float]] = []
    spacing = 20.0
    for area in areas:
        if area.paving == "asphalt" and not allow_asphalt:
            continue
        key = f"manhole_{area.id}_{area.kind}"
        for x, z in _grid_points(area.poly, spacing, key):
            if not area.poly.covers(Point(x, z)):
                continue
            if not _safe_ground(env, x, z, allow_asphalt):
                continue
            if any(math.hypot(x - px, z - pz) < 8.0 for px, pz in placed):
                continue
            variant = int(_u(f"manhole_v_{area.id}_{x:.1f}_{z:.1f}") * 3) % 3
            rot = _u(f"manhole_r_{area.id}_{x:.1f}_{z:.1f}") * 2 * math.pi
            if add("manhole_cover", x, z,
                   f"pr_manhole_{area.id}_{len(placed)}",
                   rot=rot, variant=variant, validate=False):
                placed.append((x, z))
    return len(placed)


def add_storm_drains(env: StreetEnv, st: dict, add) -> int:
    enabled, allow_asphalt = ground_option(st, "storm_drains")
    if not enabled:
        return 0
    areas = [a for a in env.paved_areas if a.kind in ("sidewalk", "road")]
    if allow_asphalt:
        areas += list(env.road_areas)
    placed = 0
    drains: list[tuple[float, float]] = []
    for area in areas:
        if area.paving == "asphalt" and not allow_asphalt:
            continue
        inner = area.poly.buffer(-0.4) if area.poly.area > 4.0 else area.poly
        for part in _polygon_parts(inner):
            if part.is_empty or part.area < 0.5:
                continue
            ring = part.exterior
            length = ring.length
            if length < 6.0:
                continue
            n = max(1, int(length / 22.0))
            phase = _u(f"drain_phase_{area.id}_{part.bounds[0]:.1f}") * (length / n)
            for i in range(n):
                d = (phase + i * length / n) % length
                pt = ring.interpolate(d)
                x, z = pt.x, pt.y
                if not _safe_ground(env, x, z, allow_asphalt):
                    continue
                if any(math.hypot(x - px, z - pz) < 2.0 for px, pz in drains):
                    continue
                tangent = ring.interpolate((d + 0.5) % length)
                rot = math.atan2(tangent.x - x, tangent.y - z)
                if add("storm_drain", x, z,
                       f"pr_drain_{area.id}_{i}", rot=rot,
                       variant=0, validate=False):
                    drains.append((x, z))
                    placed += 1
    return placed


def add_tree_pits(env: StreetEnv, st: dict, props: list[dict], add) -> int:
    if not flag(st, "tree_pits", True):
        return 0
    p = chance(st, "tree_pits", 1.0)
    placed = 0
    for tree in list(props):
        if tree.get("catalog") != "tree":
            continue
        x, z = tree["pos"][0], tree["pos"][2]
        if not env.on_paved(x, z):
            continue
        if env.water is not None and not env.water.is_empty \
                and env.water.covers(Point(x, z)):
            continue
        if _u(f"tree_pit_{tree['id']}") >= p:
            continue
        variant = int(_u(f"tree_pit_v_{tree['id']}") * 3) % 3
        if add("tree_grate", x, z, f"pr_treegrate_{tree['id']}",
               rot=tree.get("rot", 0.0), variant=variant, validate=True):
            placed += 1
    return placed


def apply_street_dressing(env: StreetEnv, st: dict, props: list[dict], add,
                          terrace_spots: dict[str, list[tuple[float, float]]]
                          ) -> dict[str, int]:
    counts: dict[str, int] = {}
    # OSM-derived ground/terrace props
    counts["planters_osm"] = place_osm_planters(env, add)
    counts["tree_grate"] = add_tree_pits(env, st, props, add)
    counts["terrace_barrier"] = add_terrace_barriers(
        env, st, add, terrace_spots)
    # Content-keyed props
    counts["sandwich_board"] = place_sandwich_boards(env, st, add)
    counts["planter"] = place_planter_entries(env, st, add)
    counts["display_rack"] = place_display_racks(env, st, add)
    counts["beer_table_set"] = place_beer_tables(env, st, add)
    counts["cafe_canopy_stall"] = place_canopy_stalls(env, st, add)
    counts["newsstand_kiosk"] = place_newsstands(env, st, add)
    counts["traffic_sign"] = place_traffic_signs(env, st, add)
    counts["directory_pylon"] = place_directory_pylons(env, st, add)
    counts["advertising_column"] = place_advertising_columns(env, st, add)
    # Facade-mounted dressing
    counts["awning"] = add_awnings(env, st, add)
    counts["wall_lantern"] = add_wall_lanterns(env, st, add)
    counts["flower_box"] = add_flower_boxes(env, st, add)
    counts["hanging_basket"] = add_hanging_baskets(env, st, add)
    counts["menu_case"] = add_menu_cases(env, st, add)
    # Ground decals
    counts["manhole_cover"] = add_manholes(env, st, add)
    counts["storm_drain"] = add_storm_drains(env, st, add)
    return counts


__all__ = [
    "apply_street_dressing",
    "add_manholes",
    "add_storm_drains",
    "add_tree_pits",
    "add_bicycles_for_rack",
    "load_streetscape",
]
