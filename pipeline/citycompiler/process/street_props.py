"""Content/OSM-driven street props for ER-002..ER-025 (non-facade).

All placements are deterministic (seeded helpers) and only use data supplied
by OSM layers or content/streetscape.json. Props requiring pavement are
validated against the shared StreetEnv (walkable/paved, buildings, roads,
water) before the caller's add callback emits them.
"""

from __future__ import annotations

import math

from shapely.geometry import Point, Polygon

from ..util.rng import seeded
from .facade_geometry import Building, is_shop_tags, linked_building
from .street_context import StreetEnv
from .streetscape_content import items, section

KIND_VARIANT = {
    "planter": {"trough": 0, "tree_box": 1, "tub": 2, "box": 3, "potted": 4},
    "display_rack": {"rail": 0, "spinner": 1, "bucket": 2},
    "traffic_sign": {
        "pedestrian_zone": 0, "no_entry": 1, "parking": 2,
        "arrow": 3, "speed": 4,
    },
    "traffic_alias": {
        "pedestrian": "pedestrian_zone", "zone": "pedestrian_zone",
        "noentry": "no_entry", "no-entry": "no_entry",
        "park": "parking", "direction": "arrow", "limit": "speed",
    },
}
TERRACE_STYLE_VARIANT = {"wood": 0, "trough": 1, "glass": 2}


def _u(key: str) -> float:
    return seeded(0, key)()


def _blocked(env: StreetEnv, x: float, z: float,
             margin: float = 0.0) -> bool:
    geom = Point(x, z) if margin <= 0 else Point(x, z).buffer(margin)
    for area, predicate in ((env.built, "covers" if margin <= 0 else "intersects"),
                            (env.carriageway, "covers" if margin <= 0 else "intersects"),
                            (env.water, "covers" if margin <= 0 else "intersects")):
        if area is not None and not area.is_empty:
            if getattr(area, predicate)(geom):
                return True
    return False


def valid_pavement(env: StreetEnv, x: float, z: float) -> bool:
    if not env.on_paved(x, z) or not env.on_walkable(x, z):
        return False
    return not _blocked(env, x, z)


def footprint_free(env: StreetEnv, x: float, z: float, yaw: float,
                   hx: float, hz: float, on_walkable: bool = False) -> bool:
    """Rotated rectangle around (x,z) clear of buildings/roads/water."""
    c, s = math.cos(yaw), math.sin(yaw)
    corners = []
    for lx, lz in ((-hx, -hz), (hx, -hz), (hx, hz), (-hx, hz)):
        corners.append((x + lx * c + lz * s, z - lx * s + lz * c))
    fp = Polygon(corners)
    for area in (env.built, env.carriageway, env.water):
        if area is not None and not area.is_empty and area.intersects(fp):
            return False
    if on_walkable and not env.walkable.buffer(0.05).covers(fp):
        return False
    return True


def _wall_distance(wall, x: float, z: float) -> float:
    mx, mz = wall.mid
    return math.hypot(x - mx, z - mz)


def candidate_spots(env: StreetEnv, poi: dict, building: Building | None,
                    out_min: float = 2.0, out_max: float = 4.0,
                    margin: float = 0.35, include_poi: bool = False
                    ) -> list[tuple[float, float, float]]:
    """Deterministic valid-pavement spots near a POI/facade (x,z,yaw)."""
    x, z = float(poi["x"]), float(poi["z"])
    out: list[tuple[float, float, float]] = []
    seen: set[tuple[float, float]] = set()

    def push(px: float, pz: float, yaw: float) -> None:
        key = (round(px, 2), round(pz, 2))
        if key in seen or not valid_pavement(env, px, pz):
            return
        seen.add(key)
        out.append((px, pz, yaw))

    if include_poi:
        push(x, z, math.atan2(x - (building.centroid[0] if building else x),
                              z - (building.centroid[1] if building else z)))
    if building is not None:
        walls = sorted(building.walls,
                       key=lambda w: (_wall_distance(w, x, z),
                                      -w.length, round(w.mid[0], 2),
                                      round(w.mid[1], 2)))
        steps = [0.0, 0.7, -0.7, 1.4, -1.4, 2.1, -2.1, 2.8, -2.8]
        for wall in walls:
            anchor = max(-wall.length / 2 + margin,
                         min(wall.length / 2 - margin,
                             (x - wall.mid[0]) * wall.tx
                             + (z - wall.mid[1]) * wall.tz))
            lo = max(-wall.length / 2 + margin + 0.05, -wall.length / 2)
            hi = min(wall.length / 2 - margin - 0.05, wall.length / 2)
            alongs = [max(lo, min(hi, anchor + d)) for d in steps]
            dist = out_min
            while dist <= out_max + 1e-6:
                for along in alongs:
                    px, pz = wall.point_at(along, dist)
                    push(px, pz, wall.yaw)
                dist += 0.5
    # radial fallback around the POI (also covers unlinked POIs)
    phase = _u(f"spot_phase_{poi.get('id', '')}") * math.pi / 8
    for rad in (2.0, 2.6, 3.2, 3.8, 4.4, 5.2, 6.0):
        for k in range(16):
            ang = phase + k * math.pi / 8
            px, pz = x + math.cos(ang) * rad, z + math.sin(ang) * rad
            push(px, pz, math.atan2(px - x, pz - z))
    return out


def _poi_and_building(env: StreetEnv, pid: str):
    poi = env.pois.get(pid)
    if poi is None:
        return None, None, None
    x, z = float(poi["x"]), float(poi["z"])
    building = linked_building(env.buildings, pid, x, z)
    return poi, building, (x, z)


def _pick_spots(env: StreetEnv, poi: dict, building, out_min: float,
                out_max: float, margin: float = 0.35,
                include_poi: bool = False):
    spots = candidate_spots(env, poi, building, out_min, out_max, margin,
                            include_poi=include_poi)
    return spots


def place_planter_entries(env: StreetEnv, st: dict, add) -> int:
    placed = 0
    for idx, entry in enumerate(items(st, "planters")):
        pid = entry["poi"]
        poi, building, _xy = _poi_and_building(env, pid)
        if poi is None:
            continue
        kind = entry.get("kind", "trough")
        base = KIND_VARIANT["planter"].get(kind, 0)
        seed = int(entry.get("seed", 0))
        count = max(1, min(3, int(entry.get("count", 1))))
        spots = _pick_spots(env, poi, building, 1.8, 3.6, margin=0.55,
                            include_poi=True)
        used: list[tuple[float, float]] = []
        made = 0
        for x, z, yaw in spots:
            if made >= count:
                break
            if any(math.hypot(x - ux, z - uz) < 1.3 for ux, uz in used):
                continue
            variant = base + 5 * (abs(seed + idx) % 4)
            if add("planter", x, z, f"pr_planter_{pid}_{idx}_{made}",
                   rot=yaw, variant=variant, validate=True):
                used.append((x, z))
                made += 1
        placed += made
    return placed


def place_osm_planters(env: StreetEnv, add) -> int:
    placed = 0
    recs = getattr(env.layers, "planters", [])
    for rec in recs:
        pts = rec.get("points") or []
        if not pts:
            continue
        if len(pts) == 1:
            x, z = pts[0][0], pts[0][1]
            kind = "potted"
        else:
            poly = Polygon(pts).buffer(0) if len(pts) >= 3 else None
            if poly is not None and not poly.is_empty:
                c = poly.centroid
                x, z = c.x, c.y
                kind = "trough"
            else:
                x, z = pts[0][0], pts[0][1]
                kind = "trough"
        base = KIND_VARIANT["planter"].get(kind, 0)
        seed = int(seeded(0, f"osm_planter_{rec.get('id', '')}")() * 4)
        if add("planter", x, z, f"pr_planter_{rec.get('id', '')}",
               rot=_u(f"osm_planter_rot_{rec.get('id', '')}") * 2 * math.pi,
               variant=base + 5 * seed, validate=True):
            placed += 1
    return placed


def place_sandwich_boards(env: StreetEnv, st: dict, add) -> int:
    placed = 0
    for idx, entry in enumerate(items(st, "sandwich_boards")):
        pid = entry["poi"]
        poi, building, _xy = _poi_and_building(env, pid)
        if poi is None:
            continue
        spots = _pick_spots(env, poi, building, 2.0, 4.0, margin=0.45)
        if not spots:
            continue
        x, z, yaw = spots[0]
        variant = max(0, int(entry.get("variant", 0)))
        kwargs = {}
        label = entry.get("label")
        if isinstance(label, str) and label.strip():
            kwargs["label"] = label.strip()[:40]
        if add("sandwich_board", x, z, f"pr_board_{pid}_{idx}",
               rot=yaw, variant=variant, validate=True, **kwargs):
            placed += 1
    return placed


def place_display_racks(env: StreetEnv, st: dict, add) -> int:
    placed = 0
    for idx, entry in enumerate(items(st, "display_racks")):
        pid = entry["poi"]
        poi, building, _xy = _poi_and_building(env, pid)
        if poi is None:
            continue
        kind = entry.get("kind", "rail")
        base = KIND_VARIANT["display_rack"].get(kind, 0)
        seed = abs(int(entry.get("seed", 0)))
        count = max(1, min(2, int(entry.get("count", 1))))
        spots = _pick_spots(env, poi, building, 1.5, 3.2, margin=0.5,
                            include_poi=True)
        made = 0
        used: list[tuple[float, float]] = []
        for x, z, yaw in spots:
            if made >= count:
                break
            if any(math.hypot(x - ux, z - uz) < 1.2 for ux, uz in used):
                continue
            if add("display_rack", x, z, f"pr_rack_{pid}_{idx}_{made}",
                   rot=yaw, variant=base, validate=True):
                used.append((x, z))
                made += 1
        placed += made
    return placed


def place_beer_tables(env: StreetEnv, st: dict, add) -> int:
    entries: list[tuple[str, dict | None]] = [
        (e["poi"], e) for e in items(st, "beer_table_sets")]
    seen = {p for p, _ in entries}
    for pid, poi in sorted(env.pois.items()):
        if pid in seen:
            continue
        tags = poi.get("tags", {})
        amen = tags.get("amenity")
        if amen == "biergarten" or (
                amen in ("restaurant", "pub", "bar")
                and tags.get("outdoor_seating") == "yes"):
            entries.append((pid, None))
    placed = 0
    for idx, (pid, entry) in enumerate(entries):
        poi, building, _xy = _poi_and_building(env, pid)
        if poi is None:
            continue
        seed = abs(int((entry or {}).get("seed", 0)))
        if entry is not None and "count" in entry:
            count = max(1, min(4, int(entry["count"])))
        else:
            count = 1 + (1 if _u(f"beer_count_{pid}") > 0.5 else 0)
        spots = _pick_spots(env, poi, building, 2.0, 5.0, margin=1.0,
                            include_poi=True)
        made = 0
        used: list[tuple[float, float]] = []
        for x, z, yaw in spots:
            if made >= count:
                break
            if any(math.hypot(x - ux, z - uz) < 2.2 for ux, uz in used):
                continue
            if not footprint_free(env, x, z, yaw, 1.15, 0.9):
                continue
            rot = yaw + (_u(f"beer_rot_{pid}_{made}") - 0.5) * 0.12
            if add("beer_table_set", x, z, f"pr_beer_{pid}_{idx}_{made}",
                   rot=rot, validate=True):
                used.append((x, z))
                made += 1
        placed += made
    return placed


def place_canopy_stalls(env: StreetEnv, st: dict, add) -> int:
    placed = 0
    for idx, entry in enumerate(items(st, "cafe_canopy_stalls")):
        pid = entry["poi"]
        poi, building, _xy = _poi_and_building(env, pid)
        if poi is None:
            continue
        spots = _pick_spots(env, poi, building, 2.0, 5.0, margin=1.4,
                            include_poi=True)
        for x, z, yaw in spots:
            if not footprint_free(env, x, z, yaw, 1.65, 1.25, on_walkable=True):
                continue
            variant = max(0, int(entry.get("variant", 0)))
            label = entry.get("label")
            kwargs = {}
            if isinstance(label, str) and label.strip():
                kwargs["label"] = label.strip()[:30]
            if not add("cafe_canopy_stall", x, z,
                       f"pr_stall_{pid}_{idx}", rot=yaw,
                       variant=variant, validate=True, **kwargs):
                continue
            placed += 1
            # Tavern stools in front of the canopy counter (ER-018 asset).
            c, s = math.cos(yaw), math.sin(yaw)
            for j, lx in enumerate((-0.8, 0.0, 0.8)):
                lz = -0.45
                sx = x + lx * c + lz * s
                sz = z - lx * s + lz * c
                add("bar_stool", sx, sz, f"pr_stool_{pid}_{idx}_{j}",
                    rot=yaw, variant=0, validate=True)
            break
    return placed


def place_newsstands(env: StreetEnv, st: dict, add) -> int:
    placed = 0
    for idx, entry in enumerate(items(st, "newsstand_kiosks")):
        pid = entry["poi"]
        poi, building, _xy = _poi_and_building(env, pid)
        if poi is None:
            continue
        for x, z, yaw in _pick_spots(env, poi, building, 2.0, 5.5,
                                     margin=1.6, include_poi=True):
            if not footprint_free(env, x, z, yaw, 2.0, 2.2,
                                  on_walkable=True):
                continue
            if add("newsstand_kiosk", x, z, f"pr_kiosk_{pid}_{idx}",
                   rot=yaw, variant=0, validate=True):
                placed += 1
                break
    return placed
