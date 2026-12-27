"""A1.11 POIs, entrances, building meta and landmark anchors.

POIs come from OSM nodes and areas carrying amenity/shop/tourism/historic/
craft/office tags (category = tag key, name = raw OSM name for matching
only — R3 in-game names live in content/businesses.json). Entrances come
from `entrance=*` nodes; buildings without one get a synthetic entrance on
the footprint wall edge closest to a car road (within 15 m, wall midpoint,
ground level, stable id). Building meta carries index, source ids,
function/type, levels, height, roof type, centroid, linked POI (within
10 m) and street-facing wall edges (edge midpoint within 15 m of a car
road). Landmark anchors resolve `anchor.osm` to the OSM footprint centroid
on the final terrain.

Everything is merged into the per-chunk meta.json (keys pois/entrances/
buildings/landmarkAnchors) so the validator's build_ids check picks them up;
QA counters go to work/pois/qa.json.
"""

from __future__ import annotations

import json
from pathlib import Path

from shapely import wkt as shp_wkt
from shapely.geometry import LineString, Point, Polygon
from shapely.strtree import STRtree

from .buildings_osm import final_height
from .widths import road_class

LINK_DIST = 10.0           # building <-> POI link distance
ROAD_NEAR = 15.0           # wall counts as street-facing within this
CAR_CLASSES = {"primary", "secondary", "tertiary", "residential",
               "unclassified", "living_street", "service", "road"}
POI_KEYS = ("amenity", "shop", "tourism", "historic", "craft", "office")


def _osm_id(osm: str) -> str:
    return osm.replace("/", "")


def _category(tags: dict) -> str | None:
    for key in POI_KEYS:
        if key in tags:
            return tags[key]
    return None


def run_pois(city, area, work_dir: Path) -> dict:
    from ..frame import Frame
    from .inputs import load_layers

    frame = Frame(city["frame"])
    layers = load_layers(city, frame, clip=area.polygon)
    out_dir = work_dir / "pois"
    out_dir.mkdir(parents=True, exist_ok=True)
    chunk_root = work_dir.parent / "chunks"
    chunk_size = frame.chunk_size

    car_segments = [LineString([a[:2], b[:2]])
                    for rec in layers.highways
                    if road_class(rec["tags"]) in CAR_CLASSES
                    for a, b in zip(rec["points"][:-1], rec["points"][1:])]
    car_tree = STRtree(car_segments) if car_segments else None

    def road_distance(a, b) -> float:
        if car_tree is None:
            return float("inf")
        seg = LineString([a[:2], b[:2]])
        hits = car_tree.query(seg, predicate="dwithin", distance=ROAD_NEAR)
        if not len(hits):
            return float("inf")
        return min(seg.distance(car_segments[int(i)]) for i in hits)

    mapped = _mapped(layers, chunk_root, chunk_size, frame)

    # ---- POIs --------------------------------------------------------------
    pois: list[dict] = []
    for rec in layers.pois:
        category = _category(rec["tags"])
        if category is None:
            continue
        osm = _osm_id(rec["id"])
        if len(rec["points"]) == 1:
            x, z = rec["points"][0][:2]
        else:
            # real OSM maps some POIs as open lines (fences, walls with
            # shop tags) — use their midpoint, Polygon() would crash (R-13)
            try:
                poly = Polygon(rec["points"]).buffer(0)
            except (ValueError, IndexError):
                poly = Polygon()
            if poly.is_empty:
                line = LineString(rec["points"])
                x, z = line.interpolate(0.5, normalized=True).coords[0][:2]
            else:
                c = poly.centroid
                x, z = c.x, c.y
        pois.append({
            "id": f"poi_osm_{osm}", "osm": rec["id"], "category": category,
            "name": rec["tags"].get("name", ""),
            "pos": [round(x, 2), round(final_height(
                chunk_root, x, z, chunk_size), 2), round(z, 2)],
            "chunk": frame.chunk_of(x, z),
        })

    # ---- buildings + synthetic entrances ------------------------------------
    buildings: list[dict] = []
    syn_entrances: list[dict] = []
    building_polys: list[Polygon] = []
    mapped_points = [Point(e["pos"][0], e["pos"][2]) for e in mapped]
    mapped_buf = [pt.buffer(0.5) for pt in mapped_points]
    mapped_tree = STRtree(mapped_buf) if mapped_buf else None
    poi_tree = STRtree([Point(p["pos"][0], p["pos"][2]) for p in pois]) if pois else None
    for source, name in ((work_dir / "buildings" / "index.json", "lod2"),
                         (work_dir / "buildings" / "index_osm.json", "osm")):
        if not source.is_file():
            continue
        for e in json.loads(source.read_text()):
            if e.get("bid") is None:
                continue
            poly = shp_wkt.loads(e["footprint"])
            tags = e.get("tags", {})
            edges = list(poly.exterior.coords)
            near = []
            for i, (a, b) in enumerate(zip(edges[:-1], edges[1:])):
                d = road_distance(a, b)
                if d <= ROAD_NEAR:
                    near.append((i, d))
            walls = []
            for i, _d in near:
                a, b = edges[i], edges[i + 1]
                walls.append({"mid": [round((a[0] + b[0]) / 2, 2),
                                      round((a[1] + b[1]) / 2, 2)],
                              "dir": [round(b[0] - a[0], 2),
                                      round(b[1] - a[1], 2)],
                              "length": round(
                                  LineString([a, b]).length, 2)})
            entry = {
                "bid": e["bid"], "id": e["id"], "source": name,
                "osm": e.get("matched"),
                "function": tags.get("building", "yes"),
                "levels": tags.get("building:levels"),
                "height": e.get("height_m") or e.get("wall_y"),
                "roof": tags.get("roof:shape"),
                "centroid": e["centroid"],
                "footprint": e["footprint"],
                "walls": walls,
                "chunk": e["chunk"],
            }
            linked = None
            best = LINK_DIST
            if poi_tree is not None:
                for idx in sorted(poi_tree.query(poly, predicate="dwithin",
                                                 distance=LINK_DIST).tolist()):
                    poi = pois[idx]
                    d = poly.distance(Point(poi["pos"][0], poi["pos"][2]))
                    if d < best:
                        best, linked = d, poi["id"]
            entry["poi"] = linked
            buildings.append(entry)
            building_polys.append(poly)
            has_mapped = bool(mapped_tree is not None and len(
                mapped_tree.query(poly, predicate="intersects")))
            if near and not has_mapped:
                i, _d = min(near, key=lambda t: t[1])
                a, b = edges[i], edges[i + 1]
                x = round((a[0] + b[0]) / 2, 2)
                z = round((a[1] + b[1]) / 2, 2)
                syn_entrances.append({
                    "id": f"ent_syn_b{e['bid']}", "building": e["bid"],
                    "pos": [x, round(final_height(
                        chunk_root, x, z, chunk_size), 2), round(z, 2)],
                    "chunk": frame.chunk_of(x, z),
                })
    if buildings:
        buffered = [p.buffer(0.5) for p in building_polys]
        btree = STRtree(buffered)
        for ent in mapped:
            pt = Point(ent["pos"][0], ent["pos"][2])
            for idx in sorted(btree.query(pt, predicate="intersects").tolist()):
                if buffered[idx].covers(pt):
                    ent["building"] = buildings[idx]["bid"]
                    break

    # ---- landmark anchors ----------------------------------------------------
    landmarks: list[dict] = []
    lm_path = city.dir / "content" / "landmarks.json"
    if lm_path.is_file():
        data = json.loads(lm_path.read_text())
        by_osm = {r["id"]: r for r in layers.buildings}
        for lm in data.get("landmarks", []):
            anchor = (lm.get("anchor") or {})
            osm = anchor.get("osm") or (lm.get("ref") or {}).get("osm")
            rec = by_osm.get(osm)
            if rec is None:
                continue
            poly = Polygon(rec["points"]).buffer(0)
            c = poly.centroid
            landmarks.append({
                "id": lm["id"], "osm": osm,
                "pos": [round(c.x, 2), round(final_height(
                    chunk_root, c.x, c.y, chunk_size), 2), round(c.y, 2)],
                "chunk": frame.chunk_of(c.x, c.y),
            })

    # ---- merge into per-chunk metas -------------------------------------------
    per_chunk: dict[str, dict] = {}
    for key, items in (("pois", pois), ("entrances", mapped + syn_entrances),
                       ("buildings", buildings), ("landmarkAnchors", landmarks)):
        for item in items:
            per_chunk.setdefault(item["chunk"], {}).setdefault(key, []).append(
                {k: v for k, v in item.items() if k != "chunk"})
    written = 0
    for chunk, add in per_chunk.items():
        path = chunk_root / chunk / "meta.json"
        if not path.is_file():
            continue
        meta = json.loads(path.read_text())
        meta.update(add)
        path.write_text(json.dumps(meta))
        written += 1
    entrances = mapped + syn_entrances
    qa = {"pois": len(pois), "entrances": len(entrances),
          "entrances_mapped": len(mapped),
          "entrances_synthetic": len(syn_entrances),
          "buildings": len(buildings),
          "linked_pois": sum(1 for b in buildings if b["poi"]),
          "landmarks": len(landmarks), "chunks": written}
    (out_dir / "qa.json").write_text(json.dumps(qa, indent=1))
    return qa


def _mapped(layers, chunk_root: Path, chunk_size: float, frame) -> list[dict]:
    out = []
    for rec in layers.entrances:
        x, z = rec["points"][0][:2]
        out.append({
            "id": f"ent_osm_{_osm_id(rec['id'])}", "osm": rec["id"],
            "entrance": rec["tags"].get("entrance", "yes"),
            "pos": [round(x, 2), round(final_height(
                chunk_root, x, z, chunk_size), 2), round(z, 2)],
            "chunk": frame.chunk_of(x, z),
        })
    return out
