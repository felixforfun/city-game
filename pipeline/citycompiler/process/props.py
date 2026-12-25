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
from .widths import car_width, road_class
from ..util.rng import seeded

TREE_ROW_STEP = 8.0
FOREST_STEP = 5.0
PARK_STEP = 14.0
PATH_CLEAR = 1.5
LAMP_STEP = 28.0
LAMP_CLEAR = 15.0
LAMP_OFFSET = 0.8          # from carriageway edge
BIN_OFFSET = 1.5
CAR_W, CAR_L = 2.5, 5.0
CAR_SLOT = 5.5
CAR_FILL = 0.6
CAR_CLASSES = {"primary", "secondary", "tertiary", "residential",
               "unclassified", "living_street", "service", "road"}
LAMP_CLASSES = {"primary", "secondary", "tertiary", "residential",
                "living_street", "pedestrian"}
FOOT_CLASSES = {"footway", "path", "steps", "track", "pedestrian"}
FURNITURE = {"bench": "bench", "waste_basket": "waste_basket",
             "fountain": "fountain", "bicycle_parking": "bicycle_parking",
             "post_box": "post_box", "vending_machine": "vending_machine",
             "street_lamp": "lamp_street"}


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

    props: list[dict] = []
    skipped = {"footprint": 0, "carriageway": 0, "water": 0}

    def add(catalog: str, x: float, z: float, pid: str, tags=None,
            rot: float | None = None, validate: bool = True) -> None:
        x, z = round(x, 2), round(z, 2)      # stored pos must match stored y
        p = Point(x, z)
        if validate:
            if not built.is_empty and built.covers(p):
                skipped["footprint"] += 1
                return
            if not carriageway.is_empty and carriageway.covers(p):
                skipped["carriageway"] += 1
                return
            if not water.is_empty and water.covers(p):
                skipped["water"] += 1
                return
        props.append({
            "id": pid, "catalog": catalog,
            "pos": [x, round(final_height(
                chunk_root, x, z, chunk_size), 2), z],
            "rot": round(rot if rot is not None else seeded(0, pid)() * 2 * math.pi, 3),
            "chunk": frame.chunk_of(x, z),
            **({"tags": tags} if tags else {}),
        })

    # 1-2: OSM trees and tree rows ------------------------------------------
    for rec in layers.trees:
        x, z = rec["points"][0][:2]
        add("tree", x, z, f"pr_{rec['id']}", tags={"leaf_type":
            rec["tags"].get("leaf_type", "")})
    for rec in layers.tree_rows:
        line = LineString(rec["points"])
        for k, (x, z) in enumerate(_along(line, TREE_ROW_STEP)):
            add("tree", x, z, f"pr_{rec['id']}_t{k}",
                tags={"leaf_type": rec["tags"].get("leaf_type", "")})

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
            add(FURNITURE[amen], x, z, f"pr_{rec['id']}")
        if rec["tags"].get("highway") == "bus_stop" and len(rec["points"]) == 1:
            x, z = rec["points"][0][:2]
            add("bus_stop", x, z, f"pr_{rec['id']}")
        if amen == "bench" and len(rec["points"]) == 1:
            rng = seeded(0, f"bin_{rec['id']}")
            ang = rng() * 2 * math.pi
            add("waste_basket", rec["points"][0][0] + BIN_OFFSET * math.cos(ang),
                rec["points"][0][1] + BIN_OFFSET * math.sin(ang),
                f"pr_bin_{rec['id']}")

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
        off = car_width(tags) / 2 + LAMP_OFFSET
        n = max(int(line.length / LAMP_STEP), 1)
        for k in range(1, n + 1):
            t = k * line.length / (n + 1)
            spot = _offset_side(line, t, k % 2, off)
            if spot is None:
                continue
            x, z = spot
            pid = f"pr_lamp_{rec['id']}_{k}"
            if mapped_lamps is not None and mapped_lamps.covers(Point(x, z)):
                continue
            add("lamp_street", x, z, pid)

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
    # parking:lane:* tags -> slots every 5.5 m along the road edge
    for rec in layers.highways:
        tags = rec["tags"]
        sides = [side for side in ("left", "right", "both")
                 if tags.get(f"parking:lane:{side}")
                 or (side == "both" and (tags.get("parking:both")
                                         or tags.get("parking:left")
                                         or tags.get("parking:right")))]
        if not sides or road_class(tags) not in CAR_CLASSES:
            continue
        line = LineString(rec["points"])
        n = max(int(line.length / CAR_SLOT), 1)
        for k in range(1, n + 1):
            t = k * line.length / (n + 1)
            for si, side in enumerate(sides[:2] if "both" not in sides
                                      else ("left", "right")):
                spot = _offset_side(line, t, si, car_width(tags) / 2 + CAR_W / 2)
                if spot is not None:
                    add("car_parked", spot[0], spot[1],
                        f"pr_carlane_{rec['id']}_{k}_{side}",
                        rot=round(math.pi / 2, 3), validate=False)
    # amenity=parking surface areas -> 2.5 x 5 m grid filled 60% (seeded)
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
        while z < maxz:
            x = minx + CAR_L / 2
            while x < maxx:
                if rng() < CAR_FILL and poly.covers(
                        Point(x, z).buffer(max(CAR_W, CAR_L) / 3)):
                    add("car_parked", x, z, f"pr_car_{rec['id']}_{k}",
                        rot=round(math.pi / 2, 3), validate=False)
                    k += 1
                x += CAR_L
            z += CAR_W
    qa = {"props": len(props),
          "counts": {c: sum(1 for p in props if p["catalog"] == c)
                     for c in sorted({p["catalog"] for p in props})},
          "skipped": skipped}
    (out_dir / "props.json").write_text(json.dumps(props, indent=1))
    (out_dir / "qa.json").write_text(json.dumps(qa, indent=1))
    return qa
