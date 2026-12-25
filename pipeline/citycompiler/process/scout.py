"""A1.15 Scout: resolve, districts, metrics, score, map, water, options.

Read-only against the OSM source (fixture extract or cached Overpass XML);
writes `cities/<id>/research/*` plus the two districts.json views (pack root
for the schema-validated registry, build/work/districts/districts.json with
frame-coordinate geometry for config.district_polygons).
"""

from __future__ import annotations

import json
import math
import re
import unicodedata
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
from shapely import wkt as shp_wkt
import shapely
from shapely.geometry import LineString, MultiPoint, Point, Polygon, shape, box
from shapely.ops import unary_union

from ..frame import Frame

DISTRICT_LEVELS = [10]          # overridden by city.yaml districts.admin_levels
PLACE_FALLBACK = ("suburb", "quarter", "neighbourhood")
LANDMARK_KEYS = ("tourism", "historic", "man_made", "memorial", "monument")
WEIGHTS = {"identity": 30, "affordances": 25, "culture": 15, "distinct": 10,
           "data": 10, "cost": 10}


def _slug(name: str) -> str:
    """OSM name -> schema-safe district id ('Altstadt (Fixture)' -> altstadt)."""
    text = re.sub(r"\([^)]*\)", " ", name)          # drop disambiguation groups
    text = unicodedata.normalize("NFKD", text)
    text = "".join(c for c in text if not unicodedata.combining(c))
    text = re.sub(r"[^a-z0-9]+", "_", text.lower()).strip("_")
    return text or "district"


def _poly_of(rec: dict) -> Polygon:
    return Polygon(rec["rings"]["outer"][0],
                   rec["rings"]["inner"] or None)


def _area_poly(rec: dict) -> Polygon | None:
    """Polygon for a way record (closed) or None for lines/relations."""
    if rec.get("rings"):
        return _poly_of(rec)
    if rec.get("area") and len(rec["points"]) >= 3:
        return Polygon(rec["points"])
    return None


def _line_of(rec: dict) -> LineString | None:
    pts = rec.get("points") or []
    return LineString(pts) if len(pts) >= 2 else None


def _research_dir(city) -> Path:
    d = city.dir / "research"
    d.mkdir(parents=True, exist_ok=True)
    return d


def _district_levels(city) -> set[int]:
    return set(city.get("districts", {}).get("admin_levels", DISTRICT_LEVELS))


# -- resolve -------------------------------------------------------------------
def resolve(city) -> dict:
    """City identity: osm id, wikidata, bbox, centroid -> research/city-resolve.json."""
    frame = Frame(city["frame"])
    cfg = city["sources"].get("osm", {})
    if cfg.get("method") == "fixture":
        from ..sources import osm_parse

        osm = osm_parse.parse_osm(city.dir / cfg["extract"])
        best = None
        for rid, tags in osm.rel_tags.items():
            if tags.get("boundary") != "administrative" or "admin_level" not in tags:
                continue
            lvl = int(tags["admin_level"])
            if best is None or lvl < best[0]:
                best = (lvl, rid, tags)
        if best is None:
            raise RuntimeError(f"{city.id}: no administrative boundary in extract")
        _lvl, rid, tags = best
        poly = _poly_of(osm_parse._relation_area(osm, rid, tags, frame))
        lat, lon = frame.frame_to_ll(poly.centroid.x, poly.centroid.y)
        doc = {"name": tags.get("name", city["name"]),
               "osm": f"r/{rid}", "wikidata": tags.get("wikidata"),
               "admin_level": _lvl, "country": city["country"],
               "bbox_frame": [round(v, 1) for v in poly.bounds],
               "centroid_frame": [round(poly.centroid.x, 1),
                                  round(poly.centroid.y, 1)],
               "centroid_latlon": [round(lat, 6), round(lon, 6)],
               "source": "fixture extract"}
    else:
        import requests

        from ..sources import osm_overpass

        resp = requests.get(
            "https://nominatim.openstreetmap.org/search",
            params={"q": f'{city["name"]}, {city["country"]}', "format": "json",
                    "limit": 1},
            headers={"User-Agent": osm_overpass.user_agent()}, timeout=30)
        resp.raise_for_status()
        rows = resp.json()
        if not rows:
            raise RuntimeError(f'{city.id}: Nominatim found nothing for '
                               f'{city["name"]!r}')
        row = rows[0]
        doc = {"name": city["name"],
               "osm": f'{row.get("osm_type", "r")[0]}/{row.get("osm_id")}',
               "wikidata": None, "country": city["country"],
               "admin_level": None,
               "bbox_latlon": [float(v) for v in row["boundingbox"]],
               "centroid_latlon": [float(row["lat"]), float(row["lon"])],
               "source": "nominatim"}
    doc["generated"] = datetime.now(timezone.utc).isoformat(timespec="seconds")
    (_research_dir(city) / "city-resolve.json").write_text(json.dumps(doc, indent=1))
    print(f"scout resolve: {doc['osm']} ({doc['name']}) -> research/city-resolve.json")
    return doc


# -- districts -----------------------------------------------------------------
def districts(city) -> list[dict]:
    """Admin boundaries at the configured levels (fallbacks: place Voronoi, grid)."""
    frame = Frame(city["frame"])
    from .inputs import load_layers

    layers = load_layers(city, frame)
    levels = _district_levels(city)
    polys: list[tuple[str, str, Polygon]] = []
    for rec in layers.admin:
        lvl = rec["tags"].get("admin_level")
        if lvl is None or int(lvl) not in levels:
            continue
        try:
            poly = _poly_of(rec)
        except (IndexError, KeyError, ValueError):
            # IndexError/KeyError: malformed record; ValueError: degenerate
            # ring from a relation clipped by the extract bbox (real-data
            # bug found live on the first real city, see PLAYBOOK_FEEDBACK R-13).
            continue
        if poly.is_valid and not poly.is_empty:
            polys.append((rec["id"], rec["tags"].get("name", rec["id"]), poly))
    city_poly = _city_boundary(city, frame, layers)
    method = "osm_admin"

    if not polys:
        method = "osm_place"
        nodes = _place_nodes(city)
        if len(nodes) >= 3:
            city_area = city_poly or _grid_area(city)
            pts = MultiPoint([n[2] for n in nodes])
            vor = shapely.voronoi_polygons(pts)
            cells = sorted(vor.geoms if hasattr(vor, "geoms") else [vor],
                           key=lambda c: (c.centroid.x, c.centroid.y))
            # Each place node belongs to the cell that CONTAINS its point.
            # Pairing the two independently sorted lists is wrong (real-data
            # bug: the "Insel" point landed in a cell 4 km away, and the
            # three whole-city districts carried other nodes' geometry).
            for rid, name, pt in nodes:
                point = Point(pt)
                cell = min(cells, key=lambda c: c.distance(point))
                cell = cell.intersection(city_area)
                if not cell.is_empty:
                    got = cell if isinstance(cell, Polygon) else \
                        max(cell.geoms, key=lambda g: g.area)
                    polys.append((rid, name, got))
    if not polys:
        method = "grid"
        polys = _grid_districts(city)

    if city_poly is not None:
        clipped = []
        for rid, name, poly in polys:
            poly = poly.intersection(city_poly)
            if not poly.is_empty:
                polys_ok = poly if isinstance(poly, Polygon) else \
                    max(poly.geoms, key=lambda g: g.area)
                clipped.append((rid, name, polys_ok))
        polys = clipped

    seen: set[str] = set()
    out: list[dict] = []
    for rid, name, poly in sorted(polys, key=lambda t: t[2].area, reverse=True):
        did = _slug(name)
        while did in seen:
            did = f"{did}_{len(seen) + 1}"
        seen.add(did)
        out.append({"id": did, "name": name,
                    "source": {"osm": rid} if rid.startswith("r/")
                    else {"grid": rid},
                    "area_km2": round(poly.area / 1e6, 4),
                    "tier": "unassigned", "maturity": "M0",
                    "_poly": poly})

    geo_root = city.work_dir("districts")
    geo_root.mkdir(parents=True, exist_ok=True)
    (geo_root / "districts.json").write_text(json.dumps(
        {"districts": [{"id": d["id"],
                        "geometry": d["_poly"].__geo_interface__} for d in out],
         "method": method}, indent=1))
    (city.dir / "districts.json").write_text(json.dumps(
        {"districts": [_strip(d) for d in out]}, indent=1) + "\n")
    cover = ""
    if city_poly is not None and city_poly.area:
        cov = unary_union([d["_poly"] for d in out]).area / city_poly.area
        cover = f", coverage {cov:.0%}"
        if cov < 0.95:
            cover += " (below 95% — consider osm_place or grid)"
    print(f"scout districts: {len(out)} districts ({method}){cover}")
    return out


def _strip(d: dict) -> dict:
    return {k: v for k, v in d.items() if not k.startswith("_")}


def _city_boundary(city, frame, layers) -> Polygon | None:
    """Union of admin boundaries NOT used as districts (the city envelope).

    The extract bbox clips admin relation rings; ring reconstruction can
    then bridge the clip gap with straight lines far outside the area
    (real-data bug: Deutschland/Österreich fragments spanned 400+ km and
    the "city envelope" intersected away most Voronoi district cells,
    including the island's). Two guards fix this: parts must lie inside
    the extract bbox, and the union must cover the frame origin — the
    city centre is inside the municipality by construction. Otherwise
    there is no usable envelope and the caller falls back to the
    research bbox.
    """
    levels = _district_levels(city)
    parts = []
    for rec in layers.admin:
        lvl = rec["tags"].get("admin_level")
        if lvl is None or int(lvl) in levels:
            continue
        try:
            poly = _poly_of(rec)
        except (IndexError, KeyError, ValueError):
            continue  # clipped/degenerate relation (see R-13)
        # rings clipped by the extract bbox can still be constructed but be
        # self-invalid; repair with buffer(0), drop if that fails (R-13)
        if not poly.is_valid:
            poly = poly.buffer(0)
            if poly.is_empty:
                continue
        parts.append(poly)
    if not parts:
        return None
    # plausibility window: the extract bbox (with margin)
    from ..sources.osm_parse import parse_osm
    osm = None
    for path in sorted((city.dir / "cache" / "osm_overpass").glob("*.osm")):
        data = parse_osm(path)
        osm = data if osm is None else osm.merge(data)
    if (extract := city["sources"].get("osm", {}).get("extract")) and (
            city.dir / extract).is_file():
        osm = parse_osm(city.dir / extract)
    if osm is not None and osm.nodes:
        lats = [v[0] for v in osm.nodes.values()]
        lons = [v[1] for v in osm.nodes.values()]
        margin = 0.2  # degrees, generous
        xs, zs = [], []
        for lat, lon in ((min(lats) - margin, min(lons) - margin),
                         (min(lats) - margin, max(lons) + margin),
                         (max(lats) + margin, min(lons) - margin),
                         (max(lats) + margin, max(lons) + margin)):
            x, z = frame.ll_to_frame(lat, lon)[:2]
            xs.append(x)
            zs.append(z)
        window = box(min(xs), min(zs), max(xs), max(zs))
        parts = [p for p in parts if window.contains(p)]
        if not parts:
            return None
    union = unary_union([p for p in parts if p.is_valid and not p.is_empty])
    if union.is_empty or not union.contains(Point(0, 0)):
        return None
    return union


def _place_nodes(city) -> list[tuple[str, str, tuple[float, float]]]:
    from ..frame import Frame
    from ..sources import osm_parse

    cfg = city["sources"].get("osm", {})
    if cfg.get("method") == "fixture":
        osm = osm_parse.parse_osm(city.dir / cfg["extract"])
    else:
        # same cached extracts load_layers uses (live bug R-13: the
        # osm_place fallback previously only worked for fixture cities)
        osm = None
        for path in sorted((city.dir / "cache" / "osm_overpass").glob("*.osm")):
            data = osm_parse.parse_osm(path)
            osm = data if osm is None else osm.merge(data)
        if osm is None:
            raise RuntimeError(
                f"{city.id}: osm_place fallback needs a cached OSM extract; "
                "run fetch first")
    frame = Frame(city["frame"])
    return [(f"n/{nid}", tags.get("name", f"place/{nid}"),
             frame.ll_to_frame(*osm.nodes[nid])[:2])
            for nid, tags in sorted(osm.node_tags.items())
            if tags.get("place") in PLACE_FALLBACK and nid in osm.nodes]


def _grid_area(city) -> Polygon:
    doc_p = city.dir / "research" / "city-resolve.json"
    if doc_p.is_file():
        bounds = json.loads(doc_p.read_text()).get("bbox_frame")
        if bounds:
            return box(*bounds)
    r = float(city.get("pilot", {}).get("ring_l2_m", 3000))
    return box(-r, -r, r, r)


def _grid_districts(city) -> list[tuple[str, str, Polygon]]:
    km = float(city.get("districts", {}).get("grid_km", 1)) * 1000
    minx, minz, maxx, maxz = _grid_area(city).bounds
    out = []
    n = 0
    z = minz
    while z < maxz - 1:
        x = minx
        while x < maxx - 1:
            out.append((f"grid/{n}", f"grid_{n}", box(x, z, x + km, z + km)))
            n += 1
            x += km
        z += km
    return out


# -- registry access -------------------------------------------------------------
def _registry(city) -> list[dict]:
    """Pack-root districts.json records with frame geometry attached as _poly."""
    reg = json.loads((city.dir / "districts.json").read_text())["districts"]
    geo_p = city.work_dir("districts") / "districts.json"
    by_id = {g["id"]: shape(g["geometry"])
             for g in (json.loads(geo_p.read_text())["districts"]
                       if geo_p.is_file() else [])}
    out = []
    for d in reg:
        d = dict(d)
        if d["id"] in by_id:
            d["_poly"] = by_id[d["id"]]
        out.append(d)
    return out


def _with_registry_metrics(d: dict, from_scores: dict) -> dict:
    if from_scores.get("metrics"):
        d = {**d, "metrics": from_scores["metrics"]}
    if "score" in from_scores:
        d = {**d, "score": from_scores["score"]}
    if from_scores.get("score_parts"):
        d = {**d, "score_parts": from_scores["score_parts"]}
    return d


def _load_scored(city) -> list[dict]:
    scores = json.loads((city.dir / "research" / "district-scores.json")
                        .read_text())["districts"]
    by_id = {s["id"]: s for s in scores}
    return [_with_registry_metrics(d, by_id.get(d["id"], {}))
            for d in _registry(city)]


# -- metrics ---------------------------------------------------------------------
def metrics(city) -> list[dict]:
    """Per-district metrics (B1.3) -> research/district-scores.json."""
    from .inputs import load_layers

    frame = Frame(city["frame"])
    layers = load_layers(city, frame)
    ds = _registry(city)
    relief = _relief_fn(city)
    lod2 = _lod2_ids(city)

    scored = []
    for d in ds:
        poly = d["_poly"]
        m: dict = {"area_km2": round(poly.area / 1e6, 4), "buildings": 0,
                   "road_km": {}, "footway_km": 0.0, "water_km2": 0.0,
                   "relief_m": None, "railway_km": 0.0, "stations": 0,
                   "airfield": False, "parks_ha": 0.0, "pedestrian_km": 0.0,
                   "pois": {}, "landmarks": 0, "landmark_importance": 0.0,
                   "lod3_coverage": 0.0}
        for rec in layers.buildings:
            p = _area_poly(rec)
            if p is not None and p.intersects(poly):
                m["buildings"] += 1
        CAR = ("motorway", "trunk", "primary", "secondary", "tertiary",
               "residential", "unclassified", "service", "living_street", "road")
        for rec in layers.highways:
            line = _line_of(rec)
            if line is None or not poly.intersects(line):
                continue
            seg = line.intersection(poly)
            if seg.is_empty:
                continue
            km = seg.length / 1000
            cls = rec["tags"].get("highway", "road")
            if cls in ("footway", "path", "steps", "cycleway", "track"):
                m["footway_km"] = round(m["footway_km"] + km, 3)
            elif cls in ("pedestrian",):
                if rec.get("area"):
                    m["pedestrian_km"] = round(
                        m["pedestrian_km"] + seg.area / 1000, 3)
                else:
                    m["pedestrian_km"] = round(m["pedestrian_km"] + km, 3)
            else:
                base = cls.split("_")[0]
                if base in CAR:
                    m["road_km"][base] = round(
                        m["road_km"].get(base, 0.0) + km, 3)
        for rec in layers.water:
            p = _area_poly(rec)
            if p is not None and not p.is_empty:
                m["water_km2"] = round(
                    m["water_km2"] + p.intersection(poly).area / 1e6, 4)
        for rec in layers.railways:
            line = _line_of(rec)
            if line is not None and poly.intersects(line):
                seg = line.intersection(poly)
                if not seg.is_empty:
                    m["railway_km"] = round(m["railway_km"] + seg.length / 1000, 3)
            if rec["tags"].get("railway") == "station":
                p = _area_poly(rec) or Point(rec["points"][0])
                if p.intersects(poly):
                    m["stations"] += 1
        for rec in layers.aeroways:
            p = _area_poly(rec)
            if p is not None and p.intersects(poly):
                m["airfield"] = True
        for rec in layers.landuse:
            p = _area_poly(rec)
            tags = rec["tags"]
            green = (tags.get("leisure") in ("park", "garden", "playground")
                     or tags.get("landuse") in ("grass", "forest", "meadow")
                     or tags.get("natural") in ("wood", "scrub"))
            if green and p is not None and not p.is_empty:
                m["parks_ha"] = round(
                    m["parks_ha"] + p.intersection(poly).area / 1e4, 3)
        poi_classes = {"food": ("amenity", ("restaurant", "cafe", "fast_food",
                                            "bar", "pub", "ice_cream")),
                       "shops": ("shop", None), "tourism": ("tourism", None),
                       "historic": ("historic", None),
                       "marketplace": ("amenity", ("marketplace",))}
        for rec in layers.pois:
            pt = Point(rec["points"][0])
            if not poly.intersects(pt):
                continue
            tags = rec["tags"]
            for label, (key, vals) in poi_classes.items():
                v = tags.get(key)
                if v is not None and (vals is None or v in vals):
                    m["pois"][label] = m["pois"].get(label, 0) + 1
        for rec in layers.pois + layers.man_made:
            if any(k in rec["tags"] for k in LANDMARK_KEYS):
                pt = Point(rec["points"][0])
                if poly.intersects(pt):
                    m["landmarks"] += 1
                    m["landmark_importance"] += _importance(rec["tags"])
        if relief is not None:
            vals = _sample_grid(poly, 10.0, relief)
            if vals.size:
                m["relief_m"] = round(float(np.max(vals) - np.min(vals)), 1)
        if m["buildings"]:
            hit = sum(1 for _id, fp in lod2
                      if shp_wkt.loads(fp).intersects(poly))
            m["lod3_coverage"] = round(hit / m["buildings"], 2)
        d["metrics"] = m
        scored.append(d)

    (city.dir / "research" / "district-scores.json").write_text(
        json.dumps({"districts": [_strip(d) for d in scored]}, indent=1) + "\n")
    print(f"scout metrics: {len(scored)} districts -> research/district-scores.json")
    return scored


def _importance(tags: dict) -> float:
    """Cheap landmark importance proxy (B3's formula refines this later)."""
    score = 1.0
    score += 1.0 if tags.get("historic") else 0.0
    score += 1.0 if tags.get("tourism") in ("attraction", "museum") else 0.0
    score += 2.0 if tags.get("wikidata") else 0.0
    score += 1.0 if tags.get("heritage") else 0.0
    return score


def _lod2_ids(city) -> list[tuple[str, str]]:
    out = []
    for name in ("index.json", "index_osm.json"):
        p = city.build_dir / "work/buildings" / name
        if p.is_file():
            for e in json.loads(p.read_text()):
                if e.get("footprint"):
                    out.append((e["id"], e["footprint"]))
    return out


def _relief_fn(city):
    """Sampler (x, z) -> height above h0, from work/terrain_raw chunk bins."""
    work = city.build_dir / "work/terrain_raw"
    steps_p = work / "steps.json"
    if not steps_p.is_file():
        return None
    steps = json.loads(steps_p.read_text())
    chunks = {p.stem: np.load(p) for p in sorted(work.glob("c_*.npy"))}
    if not chunks:
        return None

    def sample(x: float, z: float) -> float | None:
        ix, iz = int(x // 250), int(z // 250)
        a = chunks.get(f"c_{ix}_{iz}")
        if a is None:
            return None
        s = steps.get(f"c_{ix}_{iz}", 250.0)
        n = a.shape[0] - 1
        c = int(np.clip(round((x - ix * 250) / s), 0, n))
        r = int(np.clip(round((z - iz * 250) / s), 0, n))
        return float(a[r, c])

    return sample


def _sample_grid(poly, stride: float, fn) -> np.ndarray:
    minx, minz, maxx, maxz = poly.bounds
    if (maxx - minx) * (maxz - minz) > 4e6:        # cap work on huge districts
        stride = max(stride, math.sqrt((maxx - minx) * (maxz - minz) / 40000))
    from shapely import contains_xy

    xs = np.arange(minx, maxx, stride)
    zs = np.arange(minz, maxz, stride)
    gx, gz = np.meshgrid(xs, zs)
    vals = np.array([fn(x, z) for x, z in zip(gx.ravel(), gz.ravel())],
                    dtype=float)
    inside = contains_xy(poly, gx.ravel(), gz.ravel())
    return vals[np.isfinite(vals) & inside]


# -- score -----------------------------------------------------------------------
def score(city, scored: list[dict] | None = None) -> list[dict]:
    """B1.6 weights -> score per district (updates research/district-scores.json)."""
    if scored is None:
        scored = _load_scored(city)
    weights = dict(WEIGHTS)
    weights.update(city.get("scout", {}).get("weights", {}))
    best_imp = max((d["metrics"]["landmark_importance"] for d in scored),
                   default=0.0) or 1.0
    culture = [(d["metrics"]["pois"].get("food", 0)
                + d["metrics"]["pois"].get("tourism", 0)
                + d["metrics"]["pois"].get("marketplace", 0))
               / max(d["metrics"]["area_km2"], 0.05) for d in scored]
    best_culture = max(culture, default=0.0) or 1.0
    max_b = max((d["metrics"]["buildings"] for d in scored), default=0) or 1
    for i, d in enumerate(scored):
        m = d["metrics"]
        aff = min(1.0, 0.30 * (m["water_km2"] > 0.0001)
                  + 0.20 * ((m["relief_m"] or 0) >= 30)
                  + 0.15 * (m.get("harbour", False))
                  + 0.10 * (m["railway_km"] > 0 or m["stations"] > 0)
                  + 0.10 * (m["parks_ha"] >= 2)
                  + 0.10 * (m["pedestrian_km"] > 0)
                  + 0.05 * m["airfield"])
        parts = {"identity": m["landmark_importance"] / best_imp,
                 "affordances": aff,
                 "culture": culture[i] / best_culture,
                 "distinct": m.get("historic_share", 0.0),
                 "data": min(1.0, m["lod3_coverage"]),
                 "cost": 1 - m["buildings"] / max_b}
        d["score"] = round(sum(weights[k] * parts[k] for k in weights) / 100, 3)
        d["score_parts"] = {k: round(v, 3) for k, v in parts.items()}
    (city.dir / "research" / "district-scores.json").write_text(
        json.dumps({"districts": [_strip(d) for d in scored]}, indent=1) + "\n")
    print("scout score: " + ", ".join(f"{d['id']}={d['score']}"
                                      for d in scored))
    return scored


# -- map -------------------------------------------------------------------------
def map_step(city, scored: list[dict] | None = None) -> Path:
    if scored is None:
        scored = _load_scored(city)
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    from matplotlib.patches import Polygon as MplPolygon

    from .inputs import load_layers

    layers = load_layers(city, Frame(city["frame"]))
    fig, ax = plt.subplots(figsize=(8, 8))
    for rec in layers.water:
        p = _area_poly(rec)
        if p is not None and not p.is_empty:
            ax.add_patch(MplPolygon(list(p.exterior.coords), closed=True,
                                    facecolor="#9cc0e0", edgecolor="none",
                                    zorder=1))
    scores = [d.get("score", 0.0) for d in scored]
    lo, hi = min(scores), max(scores)
    cmap = plt.get_cmap("viridis")
    for d in scored:
        poly = d["_poly"]
        t = ((d.get("score", 0.0) - lo) / (hi - lo)) if hi > lo else 0.5
        ax.add_patch(MplPolygon(list(poly.exterior.coords), closed=True,
                                facecolor=cmap(t), edgecolor="#333",
                                alpha=0.85, zorder=2))
        c = poly.centroid
        ax.text(c.x, c.y, f"{d['id']}\n{d.get('score', 0):.2f}", ha="center",
                va="center", fontsize=8, color="white", zorder=4)
    for rec in layers.pois + layers.man_made:
        if any(k in rec["tags"] for k in LANDMARK_KEYS):
            pt = Point(rec["points"][0])
            ax.plot(pt.x, pt.y, "o", ms=4, color="#d95a2a", zorder=5)
    ax.set_aspect("equal")
    ax.set_title(f"{city['name']} districts (colour = score)")
    out = _research_dir(city) / "district-map.png"
    fig.savefig(out, dpi=110)
    plt.close(fig)
    print(f"scout map: {out.relative_to(city.dir)}")
    return out


# -- water -----------------------------------------------------------------------
def water_step(city) -> list[dict]:
    """Named water polygons over 1 ha -> research/water-bodies.json."""
    from .inputs import load_layers

    layers = load_layers(city, Frame(city["frame"]))
    out = []
    for rec in layers.water + layers.waterways:
        tags = rec["tags"]
        p = _area_poly(rec)
        if p is None or p.is_empty or p.area < 1e4:      # 1 ha
            continue
        kind = ("river" if tags.get("waterway") in ("river", "stream", "canal")
                else "harbour" if "harbour" in tags.get("name", "").lower()
                else "lake")
        out.append({"id": rec["id"], "name": tags.get("name"), "type": kind,
                    "area_ha": round(p.area / 1e4, 2), "wkt": p.wkt})
    (_research_dir(city) / "water-bodies.json").write_text(
        json.dumps({"bodies": out}, indent=1) + "\n")
    print(f"scout water: {len(out)} bodies > 1 ha -> research/water-bodies.json")
    return out


# -- options ---------------------------------------------------------------------
def options(city, scored: list[dict] | None = None) -> list[dict]:
    """Three pilot polygons per B1.7 -> research/pilot-options/opt{1,2,3}.geojson."""
    if scored is None:
        scored = _load_scored(city)
    out_dir = _research_dir(city) / "pilot-options"
    out_dir.mkdir(parents=True, exist_ok=True)

    by_score = sorted(scored, key=lambda d: d.get("score", 0), reverse=True)
    by_aff = sorted(scored, key=lambda d: d["score_parts"]["affordances"], reverse=True)
    if not by_score:
        raise RuntimeError("scout options: no districts; run districts first")

    picks = []
    picks.append(_sized(by_score[0], by_score, "best overall"))
    picks.append(_sized(by_aff[0], by_score, "best playground"))
    if len(by_score) > 1:
        picks.append((by_score[1], "second-best district (no memory/start point)"))
    else:
        picks.append((by_score[0], "only district available"))

    written = []
    for i, (d, why) in enumerate(picks, 1):
        poly = d["_poly"]
        m = d.get("metrics", {})
        gj = {"type": "Feature",
              "properties": {"district": d["id"], "name": d["name"],
                             "reason": why, "score": d.get("score", 0.0),
                             "area_km2": round(poly.area / 1e6, 4),
                             "buildings": m.get("buildings", 0),
                             "road_km": round(sum(m.get("road_km", {})
                                                  .values()), 2),
                             "landmarks": m.get("landmarks", 0),
                             "note": "frame coordinates (x=east, z=south)"},
              "geometry": poly.__geo_interface__}
        p = out_dir / f"opt{i}.geojson"
        p.write_text(json.dumps(gj, indent=1))
        print(f"scout options: opt{i} {d['id']} {poly.area / 1e6:.2f} km² "
              f"score {d.get('score', 0):.2f} ({why})")
        written.append(p)
    return written


def _sized(d: dict, all_scored: list[dict], label: str) -> tuple[dict, str]:
    """B1.7 size rules: >2 km² clip to an 800 m circle; <0.5 km² merge best neighbour."""
    poly = d["_poly"]
    if poly.area > 2e6:
        return {**d, "_poly": poly.centroid.buffer(800)}, \
            f"{label}, clipped to 800 m circle"
    if poly.area < 0.5e6:
        nb = next((o for o in all_scored if o["id"] != d["id"]), None)
        if nb is not None:
            merged = poly.union(nb["_poly"])
            return {**d, "_poly": merged,
                    "name": f"{d['name']} + {nb['name']}"}, \
                f"{label}, merged with {nb['id']} (district < 0.5 km²)"
    return d, label
