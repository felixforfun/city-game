"""A1.10 props and vegetation: trees, furniture, lamps, parked cars.

Placement rules from card A1.10, all deterministic (seeded helpers, no
random.random):
- OSM `natural=tree` nodes -> `tree` props as-is.
- `natural=tree_row` ways sampled every 8 m.
- Forest polygons (landuse=forest / natural=wood) Poisson-disk 5 m.
- Park polygons (leisure=park) Poisson-disk 14 m, avoiding path ways
  (footway/path/track centerlines buffered 1.5 m).
- Furniture from OSM nodes first: bench, waste_basket, fountain,
  bicycle_parking, post_box, vending_machine, bus_stop.
- Street lamps every 28 m alternating sides on lit/urban car roads
  (lit=yes or way inside the built-up polygon), skipped within 15 m of a
  mapped street_lamp node.
- Waste bins beside benches (+1.5 m, seeded direction).
- Bollards where footway/pedestrian ways meet a plaza boundary.
- Parked cars: amenity=parking surface areas -> 2.5 x 5 m grid filled 60%
  (seeded). parking:lane:* tags would add slots every 5.5 m along the road
  (none in the fixture).

Every prop is validated against building footprints (from the buildings
stage), carriageway buffers and water polygons; violators are dropped and
counted in QA. Positions get y from the final terrain chunk bins.
Output: work/props/props.json + qa.json.
"""

from __future__ import annotations

import json
import math
from pathlib import Path

from shapely import distance
from shapely import wkt as shp_wkt
from shapely.geometry import LineString, Point, Polygon
from shapely.ops import unary_union

from .buildings_osm import final_height
from .widths import car_width, road_class, sidewalk_widths
from .street_context import build_street_env
from .street_dressing import apply_street_dressing
from .street_terrace import add_bicycles_for_rack, add_terrace_furniture
from .streetscape_content import (
    closed_umbrella_chance,
    load_streetscape,
    terrace_furnish,
)
from ..util.rng import seeded

TREE_ROW_STEP = 8.0
FOREST_STEP = 5.0
PARK_STEP = 14.0
PATH_CLEAR = 1.5
LAMP_STEP = 28.0
LAMP_CLEAR = 15.0
LAMP_OFFSET = 0.8          # from carriageway edge when no sidewalk
LAMP_CURB_INSET = 0.5      # lamp offset inside a mapped sidewalk band
BIN_OFFSET = 1.5
CAR_W, CAR_L = 2.5, 5.0
CAR_SLOT = 5.5
CAR_FILL = 0.35
CAR_LANE_FILL = 0.45
# Parked cars belong on normal carriageways; living streets/plazas and
# service aisles stay clear of generated car props.
CAR_CLASSES = {"primary", "secondary", "tertiary", "residential",
               "unclassified", "road"}
NO_PARK_CLASSES = {"pedestrian", "living_street", "footway", "path",
                   "cycleway", "steps", "track", "bridleway"}
LAMP_CLASSES = {"primary", "secondary", "tertiary", "residential",
                "living_street", "pedestrian"}
FOOT_CLASSES = {"footway", "path", "steps", "track", "pedestrian"}
FURNITURE = {"bench": "bench", "waste_basket": "waste_basket",
             "fountain": "fountain", "bicycle_parking": "bicycle_parking",
             "post_box": "post_box", "vending_machine": "vending_machine",
             "street_lamp": "lamp_street"}
WALL_BARRIERS = {"wall", "retaining_wall", "city_wall"}
WALL_HEIGHT = 2.4
WALL_SEG_MAX = 8.0
SEATING_AMENITIES = {"cafe", "restaurant", "pub", "bar", "biergarten",
                     "ice_cream", "fast_food"}


def _poisson(poly: Polygon, min_d: float, seed_id: str, avoid=None,
             limit: int = 4000) -> list[tuple[float, float]]:
    """Seeded dart-throwing Poisson sampling inside poly (not within avoid)."""
    rng = seeded(0, seed_id)
    minx, miny, maxx, maxy = poly.bounds
    if maxx <= minx or maxy <= miny:
        return []
    area = poly.area
    attempts = min(limit, max(50, int(area / (math.pi * (min_d / 2) ** 2) * 12)))
    pts: list[tuple[float, float]] = []
    for _ in range(attempts):
        x = minx + rng() * (maxx - minx)
        z = miny + rng() * (maxy - miny)
        if any(math.hypot(px - x, pz - z) < min_d for px, pz in pts):
            continue
        p = Point(x, z)
        if not poly.covers(p):
            continue
        if avoid is not None and distance(p, avoid) < PATH_CLEAR:
            continue
        pts.append((x, z))
    return pts


def _geoms(geom):
    """Iterate the parts of any shapely result (empty/Point/Line/collection)."""
    if geom.is_empty:
        return []
    return geom.geoms if hasattr(geom, "geoms") else [geom]


def _along(line: LineString, spacing: float) -> list[tuple[float, float]]:
    n = max(int(line.length / spacing), 1)
    return [line.interpolate(i * spacing).coords[0][:2]
            for i in range(1, n + 1)]


def _offset_side(line: LineString, t: float, side: int, off: float
                 ) -> tuple[float, float] | None:
    p = line.interpolate(t)
    d = line.interpolate(min(t + 1.0, line.length))
    dx, dz = d.x - p.x, d.y - p.y
    norm = math.hypot(dx, dz)
    if norm < 1e-9:
        return None
    nx, nz = -dz / norm, dx / norm
    s = off if side == 0 else -off
    return p.x + nx * s, p.y + nz * s


def _car_footprint(x: float, z: float, heading: float,
                   width: float = CAR_W, length: float = CAR_L) -> Polygon:
    """Rotated rectangle of a parked car (heading = compass radians)."""
    fx, fz = math.sin(heading), -math.cos(heading)
    rx, rz = math.cos(heading), math.sin(heading)
    hl, hw = length / 2, width / 2
    corners = [
        (x + sx * hl * fx + sy * hw * rx, z + sx * hl * fz + sy * hw * rz)
        for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1))
    ]
    return Polygon(corners)


def _has_parking(value: str | None) -> bool:
    return bool(value) and value.lower() not in (
        "no", "none", "separate", "disabled", "private",
    )


def _parking_sides(tags: dict) -> list[str]:
    """Mapped on-street parking sides from OSM parking/lane tags."""
    if (_has_parking(tags.get("parking:lane:both"))
            or _has_parking(tags.get("parking:both"))
            or tags.get("parking:lane:left") == "both"
            or tags.get("parking:lane:right") == "both"):
        return ["left", "right"]
    out = []
    for side in ("left", "right"):
        if (_has_parking(tags.get(f"parking:lane:{side}"))
                or _has_parking(tags.get(f"parking:{side}"))):
            out.append(side)
    return out


def _line_heading(line: LineString, t: float) -> float:
    """Compass heading (radians) of a road tangent at distance t."""
    d = min(1.0, max(0.25, line.length / 10.0))
    a = line.interpolate(max(0.0, t - d))
    b = line.interpolate(min(line.length, t + d))
    dx, dz = b.x - a.x, b.y - a.y
    if abs(dx) + abs(dz) < 1e-9:
        return 0.0
    return math.atan2(dx, -dz)


# Engine vegetation variants (indices match engine/assets/models/trees order):
# 0 round broadleaf, 1 birch, 2 fir/spruce, 3 pine, 4 broad crown,
# 5 compact broadleaf, 6 tall broadleaf, 7 willow.
TREE_VARIANTS = {
    "broadleaf": (0, 4, 5, 6),
    "needleleaf": (2, 3),
    "birch": (1,),
    "willow": (7,),
}

_SPECIES_GROUPS = (
    ("birch", ("betula",)),
    ("willow", ("salix",)),
    ("needleleaf", ("abies", "picea", "pinus", "larix", "pseudotsuga",
                    "sequoia", "sequoiadendron", "cedrus", "taxus",
                    "juniperus", "thuja")),
    ("broadleaf", ("fagus", "quercus", "tilia", "acer", "platanus",
                   "magnolia", "aesculus", "ulmus", "fraxinus", "carpinus",
                   "juglans", "robinia", "castanea", "populus", "pyrus",
                   "malus", "prunus", "sorbus", "aesculus")),
)


def tree_variant(tags: dict, pid: str) -> int:
    """Pick a deterministic tree variant index from OSM species tags.

    Explicit genus/species wins over leaf_type; unknown trees use a seeded
    mix of broadleaf/birch/conifer forms so groves are not uniform.
    """
    text = " ".join(str(tags.get(k, "")).lower() for k in
                    ("species", "genus", "leaf_type"))
    group = ""
    for name, words in _SPECIES_GROUPS:
        if any(w in text for w in words):
            group = name
            break
    if not group:
        if tags.get("leaf_type") == "needleleaved":
            group = "needleleaf"
        elif tags.get("leaf_type") == "broadleaved":
            group = "broadleaf"
        else:
            rng = seeded(0, f"tree_variant_{pid}")
            choices = (0, 1, 2, 3, 4, 5, 6, 4, 0, 6)
            return choices[int(rng() * len(choices))]
    choices = TREE_VARIANTS[group]
    if len(choices) == 1:
        return choices[0]
    rng = seeded(0, f"tree_variant_{pid}")
    return choices[int(rng() * len(choices))]


def orient_wall_fountains(props: list[dict],
                          wall_segments: list[tuple[float, float, float]],
                          max_dist: float = 12.0) -> None:
    """Turn wall-adjacent fountains so their +Z side faces into the square.

    A wall prop runs along local X; its +Z normal after yaw ``wrot`` is
    ``(sin(wrot), cos(wrot))``. The fountain takes the normal of the nearest
    wall segment, flipped toward the side of the wall the fountain stands on.
    Fountains farther than ``max_dist`` from every wall keep their rotation.
    """
    if not wall_segments:
        return
    for p in props:
        if p["catalog"] != "fountain":
            continue
        fx, fz = p["pos"][0], p["pos"][2]
        best = None
        for wx, wz, wrot in wall_segments:
            d = math.hypot(fx - wx, fz - wz)
            if d <= max_dist and (best is None or d < best[0]):
                best = (d, wx, wz, wrot)
        if best is None:
            continue
        _, wx, wz, wrot = best
        nx, nz = math.sin(wrot), math.cos(wrot)
        if (fx - wx) * nx + (fz - wz) * nz < 0:
            nx, nz = -nx, -nz
        p["rot"] = round(math.atan2(nx, nz), 3)


def run_props(city, area, work_dir: Path) -> dict:
    from ..frame import Frame
    from .inputs import load_layers

    frame = Frame(city["frame"])
    layers = load_layers(city, frame, clip=area.polygon)
    out_dir = work_dir / "props"
    out_dir.mkdir(parents=True, exist_ok=True)
    chunk_root = work_dir.parent / "chunks"
    chunk_size = frame.chunk_size

    # exclusion geometry ---------------------------------------------------
    footprints = []
    for name in ("index.json", "index_osm.json"):
        p = work_dir / "buildings" / name
        if p.is_file():
            for e in json.loads(p.read_text()):
                if e.get("footprint"):
                    footprints.append(shp_wkt.loads(e["footprint"]))
    built = unary_union([f.buffer(0.3) for f in footprints]) if footprints \
        else Polygon()
    car_bufs = []
    for rec in layers.highways:
        if road_class(rec["tags"]) in CAR_CLASSES:
            car_bufs.append(LineString(rec["points"]).buffer(
                car_width(rec["tags"]) / 2))
    carriageway = unary_union(car_bufs) if car_bufs else Polygon()
    bodies_path = work_dir / "water" / "bodies.json"
    water = Polygon()
    if bodies_path.is_file():
        water = unary_union([shp_wkt.loads(b["poly"])
                             for b in json.loads(bodies_path.read_text())])
    blocked = unary_union([g for g in (built, carriageway, water)
                           if not g.is_empty])
    env = build_street_env(frame, work_dir, chunk_root, layers, built,
                           carriageway, water, city.dir)
    st = load_streetscape(city)
    closed_umbrella = closed_umbrella_chance(st)
    furnish_terrace = terrace_furnish(st)

    props: list[dict] = []
    skipped = {"footprint": 0, "carriageway": 0, "water": 0}
    terrace_spots: dict[str, list[tuple[float, float]]] = {}

    def add(catalog: str, x: float, z: float, pid: str, tags=None,
            rot: float | None = None, validate: bool = True,
            scale: float | None = None, variant=None, y_offset: float = 0.0,
            label: str | None = None) -> bool:
        x, z = round(x, 2), round(z, 2)      # stored pos must match stored y
        p = Point(x, z)
        if validate:
            if not built.is_empty and built.covers(p):
                skipped["footprint"] += 1
                return False
            if not carriageway.is_empty and carriageway.covers(p):
                skipped["carriageway"] += 1
                return False
            if not water.is_empty and water.covers(p):
                skipped["water"] += 1
                return False
        entry = {
            "id": pid, "catalog": catalog,
            "pos": [x, round(final_height(
                chunk_root, x, z, chunk_size) + y_offset, 2), z],
            "rot": round(rot if rot is not None else seeded(0, pid)() * 2 * math.pi, 3),
            "chunk": frame.chunk_of(x, z),
            **({"tags": tags} if tags else {}),
        }
        if scale is not None:
            entry["scale"] = round(float(scale), 3)
        if label is not None:
            entry["label"] = label
        if catalog == "tree":
            entry["variant"] = tree_variant(tags or {}, pid)
        elif variant is not None:
            entry["variant"] = variant
        props.append(entry)
        return True

    # 1-2: OSM trees and tree rows ------------------------------------------
    def tree_tags(tags: dict) -> dict:
        return {k: tags[k] for k in ("leaf_type", "genus", "species",
                                     "taxon") if tags.get(k)}

    for rec in layers.trees:
        x, z = rec["points"][0][:2]
        add("tree", x, z, f"pr_{rec['id']}", tags=tree_tags(rec["tags"]))
    for rec in layers.tree_rows:
        line = LineString(rec["points"])
        for k, (x, z) in enumerate(_along(line, TREE_ROW_STEP)):
            add("tree", x, z, f"pr_{rec['id']}_t{k}",
                tags=tree_tags(rec["tags"]))

    # 3-4: forests and parks -------------------------------------------------
    forests, parks = [], []
    for rec in layers.landuse:
        # real OSM has degenerate/malformed area ways (R-13: <3 points)
        if len(rec["points"]) < 3:
            continue
        try:
            poly = Polygon(rec["points"]).buffer(0)
        except (ValueError, IndexError):
            continue
        if poly.is_empty:
            continue
        tags = rec["tags"]
        if tags.get("landuse") == "forest" or tags.get("natural") == "wood":
            forests.append((rec["id"], poly, tags.get("leaf_type", "")))
        elif tags.get("leisure") == "park":
            parks.append((rec["id"], poly))
    paths = unary_union([LineString(rec["points"]).buffer(PATH_CLEAR)
                         for rec in layers.highways
                         if road_class(rec["tags"]) in FOOT_CLASSES])
    for fid, poly, leaf in forests:
        for k, (x, z) in enumerate(_poisson(poly, FOREST_STEP, f"forest_{fid}")):
            add("tree", x, z, f"pr_forest_{fid}_k{k}", tags={"leaf_type": leaf})
    for pid_, poly in parks:
        for k, (x, z) in enumerate(_poisson(poly, PARK_STEP, f"park_{pid_}",
                                            avoid=paths)):
            add("tree", x, z, f"pr_park_{pid_}_k{k}")

    # 5: furniture from OSM nodes --------------------------------------------
    for rec in layers.pois:
        amen = rec["tags"].get("amenity", "")
        if amen in FURNITURE and len(rec["points"]) == 1:
            x, z = rec["points"][0][:2]
            rack_rot = None
            if amen == "bicycle_parking":
                rack_rot = seeded(0, f"rack_rot_{rec['id']}")() * 2 * math.pi
            ok = add(FURNITURE[amen], x, z, f"pr_{rec['id']}", rot=rack_rot)
            if ok and amen == "bicycle_parking":
                add_bicycles_for_rack(add, f"pr_{rec['id']}", x, z,
                                      rack_rot or 0.0)
        if rec["tags"].get("highway") == "bus_stop" and len(rec["points"]) == 1:
            x, z = rec["points"][0][:2]
            add("bus_stop", x, z, f"pr_{rec['id']}")
        if amen == "bench" and len(rec["points"]) == 1:
            rng = seeded(0, f"bin_{rec['id']}")
            ang = rng() * 2 * math.pi
            add("waste_basket", rec["points"][0][0] + BIN_OFFSET * math.cos(ang),
                rec["points"][0][1] + BIN_OFFSET * math.sin(ang),
                f"pr_bin_{rec['id']}")

    # 5b: walls (barrier=wall ways) split into straight segments -----------
    wall_segments: list[tuple[float, float, float]] = []
    for rec in layers.barriers:
        if rec["tags"].get("barrier") not in WALL_BARRIERS:
            continue
        try:
            height = float(rec["tags"].get("height", WALL_HEIGHT))
        except (TypeError, ValueError):
            height = WALL_HEIGHT
        height = max(1.0, min(6.0, height))
        pts = rec["points"]
        k = 0
        for a, b in zip(pts, pts[1:]):
            dx, dz = b[0] - a[0], b[1] - a[1]
            seg = math.hypot(dx, dz)
            if seg < 0.3:
                continue
            pieces = max(1, int(math.ceil(seg / WALL_SEG_MAX)))
            rot = math.atan2(-dz, dx)
            for j in range(pieces):
                t0, t1 = j / pieces, (j + 1) / pieces
                cx = a[0] + dx * (t0 + t1) / 2
                cz = a[1] + dz * (t0 + t1) / 2
                piece_len = seg / pieces
                if add("wall", cx, cz, f"pr_wall_{rec['id']}_{k}",
                       rot=rot, validate=False, scale=piece_len,
                       variant=round(height, 2)):
                    wall_segments.append((cx, cz, rot))
                k += 1

    # Wall fountains face away from the wall they stand against so the
    # basin projects into the square instead of a random direction.
    orient_wall_fountains(props, wall_segments)

    # 5c: cafe / restaurant outdoor seating parasols -----------------------
    for rec in layers.pois:
        tags = rec["tags"]
        if tags.get("outdoor_seating") != "yes":
            continue
        amen = tags.get("amenity", "")
        if amen not in SEATING_AMENITIES:
            continue
        pts = rec["points"]
        if not pts:
            continue
        if len(pts) == 1:
            cx, cz = pts[0][0], pts[0][1]
        else:
            cx = sum(p[0] for p in pts) / len(pts)
            cz = sum(p[1] for p in pts) / len(pts)
        rng = seeded(0, f"seating_{rec['id']}")
        want = 2 + int(rng() * 3)
        placed = 0

        def emit_umbrella(x: float, z: float, k: int, rot: float) -> bool:
            ckey = f"umbrella_variant_{rec['id']}_{k}"
            colour = int(seeded(0, ckey)() * 4) % 4
            closed = (closed_umbrella > 0.0 and
                      seeded(0, ckey + "_closed")() < closed_umbrella)
            variant = colour + (4 if closed else 0)
            if not add("cafe_umbrella", x, z,
                       f"pr_umbrella_{rec['id']}_{k}",
                       validate=True, rot=rot, variant=variant):
                return False
            if furnish_terrace:
                add_terrace_furniture(add, rec["id"], x, z, k)
            terrace_spots.setdefault(rec["id"], []).append(
                (round(x, 2), round(z, 2)))
            return True

        for k in range(want):
            for attempt in range(12):
                ang = rng() * 2 * math.pi
                rad = 2.2 + rng() * 3.0
                x, z = cx + math.cos(ang) * rad, cz + math.sin(ang) * rad
                if emit_umbrella(x, z, k, rng() * 2 * math.pi):
                    placed += 1
                    break
            if placed >= want:
                break
        if placed < want:
            # OSM POIs often sit inside a large building footprint; fall back
            # to valid pavement spots along the linked facade.
            from .facade_geometry import linked_building
            from .street_props import candidate_spots

            poi_key = f"poi_osm_{str(rec['id']).replace('/', '')}"
            poi = env.pois.get(poi_key) or {
                "id": rec["id"], "x": cx, "z": cz, "tags": tags}
            building = linked_building(env.buildings, poi_key, cx, cz)
            for x, z, yaw in candidate_spots(
                    env, poi, building, 2.5, 6.0, margin=0.75):
                if placed >= want:
                    break
                existing = terrace_spots.get(rec["id"], [])
                if any(math.hypot(x - px, z - pz) < 1.6
                       for px, pz in existing):
                    continue
                if emit_umbrella(x, z, placed, yaw):
                    placed += 1

    # 6: street lamps ----------------------------------------------------------
    mapped_lamps = unary_union([Point(rec["points"][0][:2]).buffer(LAMP_CLEAR)
                                for rec in layers.pois
                                if rec["tags"].get("amenity") == "street_lamp"
                                and len(rec["points"]) == 1]) \
        if any(rec["tags"].get("amenity") == "street_lamp"
               for rec in layers.pois) else None
    from .roads import built_up_polygon
    built_up = built_up_polygon(layers)
    for rec in layers.highways:
        tags = rec["tags"]
        cls = road_class(tags)
        if cls not in LAMP_CLASSES or rec["tags"].get("bridge") not in (None, "no"):
            continue
        if not (tags.get("lit") == "yes" or built_up.intersects(
                LineString(rec["points"]))):
            continue
        line = LineString(rec["points"])
        half = car_width(tags) / 2
        sw = sidewalk_widths(tags, built_up.intersects(line))
        # Put poles on the sidewalk side(s) just behind the curb; only fall
        # back to alternating off-carriageway spots when the way has no
        # mapped sidewalk band (e.g. a separate footway or no sidewalk).
        sides = [(si, half + min(LAMP_CURB_INSET, side_w * 0.5))
                 for si, side_w in enumerate(sw) if side_w > 0]
        if not sides:
            sides = [(0, half + LAMP_OFFSET), (1, half + LAMP_OFFSET)]
        n = max(int(line.length / LAMP_STEP), 1)
        for k in range(1, n + 1):
            t = k * line.length / (n + 1)
            si, off = sides[(k - 1) % len(sides)]
            spot = _offset_side(line, t, si, off)
            if spot is None:
                continue
            x, z = spot
            pid = f"pr_lamp_{rec['id']}_{k}"
            if mapped_lamps is not None and mapped_lamps.covers(Point(x, z)):
                continue
            lamp_variant = 1 if seeded(
                0, f"lamp_variant_{pid}")() < 0.4 else 0
            add("lamp_street", x, z, pid, variant=lamp_variant)

    # 7: bollards at pedestrian-zone entrances --------------------------------
    for rec in layers.plazas:
        poly = Polygon(rec["points"]).buffer(0)
        if poly.is_empty:
            continue
        k = 0
        for foot in layers.highways:
            if road_class(foot["tags"]) not in FOOT_CLASSES:
                continue
            line = LineString(foot["points"])
            if not line.intersects(poly.exterior):
                continue
            for g in _geoms(line.intersection(poly.exterior)):
                if g.geom_type != "Point":
                    continue
                x, z = g.coords[0][:2]
                add("bollard", x, z, f"pr_bollard_{rec['id']}_{k}",
                    validate=False)
                k += 1

    # 8: parked cars ------------------------------------------------------------
    def parked_clear(fp: Polygon, inside=None) -> bool:
        if not built.is_empty and built.intersects(fp):
            return False
        if not water.is_empty and water.intersects(fp):
            return False
        if inside is not None and not inside.covers(fp):
            return False
        return True

    # parking:lane:* tags -> slots every 5.5 m along the road edge, fully
    # inside the paved carriageway (the car's outer edge touches the kerb).
    for rec in layers.highways:
        tags = rec["tags"]
        sides = _parking_sides(tags)
        if not sides or road_class(tags) not in CAR_CLASSES:
            continue
        half = car_width(tags) / 2
        off = half - CAR_W / 2
        if off < 0:
            continue
        line = LineString(rec["points"])
        n = max(int(line.length / CAR_SLOT), 1)

        for k in range(1, n + 1):
            t = k * line.length / (n + 1)
            tangent = _line_heading(line, t)
            for side in sides:
                # Leave gaps along the kerb instead of filling every slot.
                if seeded(0, f"carlane_{rec['id']}_{k}_{side}")() >= CAR_LANE_FILL:
                    continue
                si = 0 if side == "right" else 1
                spot = _offset_side(line, t, si, off)
                if spot is None:
                    continue
                # Right-hand traffic: the right-hand kerb faces along the
                # way, the opposite kerb faces the other way.
                heading = tangent if si == 0 else tangent + math.pi
                fp = _car_footprint(spot[0], spot[1], heading)
                if parked_clear(fp, inside=carriageway):
                    add("car_parked", spot[0], spot[1],
                        f"pr_carlane_{rec['id']}_{k}_{side}",
                        rot=round(heading, 3), validate=False)
    # amenity=parking surface areas -> 2.5 x 5 m grid filled ~35% (seeded),
    # validated against the rotated car footprint inside the lot.
    for rec in layers.pois + layers.highways:
        tags = rec["tags"]
        if tags.get("amenity") != "parking" or len(rec["points"]) < 3:
            continue
        poly = Polygon(rec["points"]).buffer(0)
        if poly.is_empty:
            continue
        minx, minz, maxx, maxz = poly.bounds
        rng = seeded(0, f"cars_{rec['id']}")
        k = 0
        z = minz + CAR_W / 2
        heading = math.pi / 2
        while z < maxz:
            x = minx + CAR_L / 2
            while x < maxx:
                fp = _car_footprint(x, z, heading)
                if rng() < CAR_FILL and parked_clear(fp, inside=poly):
                    add("car_parked", x, z, f"pr_car_{rec['id']}_{k}",
                        rot=round(heading, 3), validate=False)
                    k += 1
                x += CAR_L
            z += CAR_W
    apply_street_dressing(env, st, props, add, terrace_spots)
    qa = {"props": len(props),
          "counts": {c: sum(1 for p in props if p["catalog"] == c)
                     for c in sorted({p["catalog"] for p in props})},
          "skipped": skipped}
    (out_dir / "props.json").write_text(json.dumps(props, indent=1))
    (out_dir / "qa.json").write_text(json.dumps(qa, indent=1))
    return qa
