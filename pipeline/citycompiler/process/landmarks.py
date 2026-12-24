"""A1.R1 landmark long list: OSM landmark-tag features merged with Wikidata.

`research landmarks --area city|pilot|district:<id> [--write]`:
- OSM candidates: features tagged wikidata/historic/heritage, tourism
  attraction|museum|viewpoint|artwork, building church|cathedral|castle,
  man_made tower|lighthouse|water_tower, amenity=place_of_worship.
- Wikidata SPARQL (wikibase:box) over the area bbox adds sitelinks,
  English labels, P18/P373 photo signals — live for real cities, skipped
  for the fixture extract (deterministic offline check).
- Signals per B3.1; `--write` merges into content/landmarks.json keeping
  hand-edited fields (existing entries keep tier/status/refs/features).
"""

from __future__ import annotations

import json
import re
import unicodedata
from datetime import datetime, timezone
from pathlib import Path

from shapely import wkt as shp_wkt
from shapely.geometry import Point, Polygon, shape

from ..frame import Frame
from .scout import _slug

VISUAL = {"tower": 1, "church": 1, "castle": 1, "gate": 1, "lighthouse": 1,
          "bridge": 1, "statue": 1, "museum": 0.5, "civic": 0.5,
          "station": 0.5, "harbour": 0.5, "fountain": 0.5, "viewpoint": 0.5,
          "square": 0, "park": 0, "industrial": 0, "house": 0, "other": 0}
HOOK = {"tower", "church", "castle", "museum", "gate", "lighthouse", "bridge",
        "viewpoint"}

OSM_LM_KEYS = ("wikidata", "historic", "heritage")
TOURISM = ("attraction", "museum", "viewpoint", "artwork")
BUILDING_LM = ("church", "cathedral", "castle")
MAN_MADE_LM = ("tower", "lighthouse", "water_tower")


def _category(tags: dict) -> str:
    t = tags
    if t.get("man_made") in MAN_MADE_LM:
        return t["man_made"].replace("water_tower", "tower")
    if t.get("building") in BUILDING_LM or t.get("amenity") == "place_of_worship":
        return "church"
    if t.get("tourism") == "museum":
        return "museum"
    if t.get("tourism") == "viewpoint":
        return "viewpoint"
    if t.get("tourism") == "artwork":
        return "statue"
    hist = t.get("historic", "")
    if hist in ("castle", "fort", "castle_fort", "fortress"):
        return "castle"
    if hist == "city_gate":
        return "gate"
    if hist in ("memorial", "monument", "statue"):
        return "statue"
    if hist == "ruins":
        return "castle"
    if t.get("man_made") == "pier" or "harbour" in (t.get("name") or "").lower():
        return "harbour"
    if t.get("building") in ("train_station", "station"):
        return "station"
    if t.get("amenity") == "fountain" or t.get("historic") == "fountain":
        return "fountain"
    if t.get("building") in ("public", "civic", "townhall", "government"):
        return "civic"
    return "other"


def _is_candidate(tags: dict) -> bool:
    return (any(k in tags for k in OSM_LM_KEYS)
            or tags.get("tourism") in TOURISM
            or tags.get("building") in BUILDING_LM
            or tags.get("man_made") in MAN_MADE_LM
            or tags.get("amenity") == "place_of_worship")


def _candidates(city, poly) -> list[dict]:
    from .inputs import load_layers

    layers = load_layers(city, Frame(city["frame"]))
    out = []
    seen: set[str] = set()
    for rec in layers.buildings + layers.building_parts + layers.pois \
            + layers.man_made + layers.plazas:
        tags = rec["tags"]
        if not _is_candidate(tags):
            continue
        area = rec.get("rings") or rec.get("area")
        pos_poly = None
        if rec.get("rings"):
            pos_poly = Polygon(rec["rings"]["outer"][0],
                               rec["rings"]["inner"] or None)
        elif rec.get("area") and len(rec["points"]) >= 3:
            pos_poly = Polygon(rec["points"])
        if pos_poly is not None and not pos_poly.is_empty:
            centre = pos_poly.centroid
        else:
            centre = Point(rec["points"][0])
        if rec["id"] in seen or not poly.covers(centre):
            continue
        seen.add(rec["id"])
        out.append({"ref_osm": rec["id"], "tags": tags,
                    "category": _category(tags),
                    "name": tags.get("name"),
                    "pos": [round(centre.x, 1), round(centre.y, 1)],
                    "footprint_wkt": pos_poly.wkt if pos_poly is not None else "",
                    "poly": pos_poly})
    return out


def _district_of(city, pos: list[float]) -> str:
    geo_p = city.work_dir("districts") / "districts.json"
    if not geo_p.is_file():
        return ""
    pt = Point(pos)
    for g in json.loads(geo_p.read_text())["districts"]:
        if shape(g["geometry"]).covers(pt):
            return g["id"]
    return ""


def _area_poly(city, area: str):
    """Geometry for city | pilot | district:<id>."""
    if area == "city":
        geo_p = city.work_dir("districts") / "districts.json"
        if geo_p.is_file():
            from shapely.ops import unary_union

            polys = [shape(g["geometry"])
                     for g in json.loads(geo_p.read_text())["districts"]]
            if polys:
                return unary_union(polys)
        raise RuntimeError(f"{city.id}: no district geometry; run scout districts")
    from .. import config

    return config.resolve_area(city, area).hero


def wikidata_items(south: float, west: float, north: float, east: float,
                   timeout: int = 60) -> list[dict]:
    """Live SPARQL (wikibase:box) for the bbox; WKT corners are Point(lon lat)."""
    import requests

    from ..sources import osm_overpass

    query = f"""
SELECT ?item ?itemLabel ?label_en ?loc ?sitelinks ?p18 ?p373 ?p1435 WHERE {{
  SERVICE wikibase:box {{
    ?item wdt:P625 ?loc .
    bd:serviceParam wikibase:box "point({west} {south})" "point({east} {north})" .
  }}
  ?item wikibase:sitelinks ?sitelinks .
  OPTIONAL {{ ?item rdfs:label ?itemLabel FILTER(lang(?itemLabel) = "en") }}
  OPTIONAL {{ ?item rdfs:label ?label_en FILTER(lang(?label_en) = "en") }}
  OPTIONAL {{ ?item wdt:P18 ?p18 }}
  OPTIONAL {{ ?item wdt:P373 ?p373 }}
  OPTIONAL {{ ?item wdt:P1435 ?p1435 }}
}} LIMIT 500"""
    resp = requests.get("https://query.wikidata.org/sparql",
                        params={"query": query, "format": "json"},
                        headers={"User-Agent": osm_overpass.user_agent()},
                        timeout=timeout)
    resp.raise_for_status()
    rows = resp.json().get("results", {}).get("bindings", [])
    out = []
    for r in rows:
        qid = str(r["item"]["value"]).rsplit("/", 1)[-1]
        lon, lat = [float(v) for v in
                    r["loc"]["value"].removeprefix("Point(")
                    .removesuffix(")").split()]
        out.append({"wikidata": qid, "name": r.get("itemLabel", {}).get("value"),
                    "lat": lat, "lon": lon,
                    "sitelinks": int(r["sitelinks"]["value"]),
                    "photos": sum(1 for k in ("p18", "p373") if k in r),
                    "heritage": "p1435" in r})
    return out


def _longlist(city, area: str, live_wikidata: bool) -> dict:
    poly = _area_poly(city, area)
    frame = Frame(city["frame"])
    items: list[dict] = []
    wd_by_qid: dict[str, dict] = {}
    if live_wikidata:
        from shapely.ops import transform as shp_transform
        from functools import partial
        import pyproj

        to_ll = partial(pyproj.Transformer.from_crs(
            frame.crs, "EPSG:4326", always_xy=True).transform)
        wgs = shp_transform(to_ll, poly)
        west, south, east, north = wgs.bounds
        for row in wikidata_items(south, west, north, east):
            wd_by_qid[row["wikidata"]] = row

    for cand in _candidates(city, poly):
        tags = cand["tags"]
        qid = tags.get("wikidata")
        wd = wd_by_qid.get(qid, {})
        category = cand["category"]
        signals = {
            "tourism_listed": False,          # human fills (B3.1, from sources)
            "sitelinks": int(wd.get("sitelinks", 0)),
            "visual": VISUAL[category],
            "has_footprint": bool(cand["footprint_wkt"]),
            "photos": int(wd.get("photos", 0)),
            "gameplay_hook": category in HOOK,
            "memory": False,
        }
        importance = _importance(signals)
        name = cand["name"] or wd.get("name") or f"landmark {cand['ref_osm']}"
        items.append({
            "id": _lm_id(name, cand["ref_osm"]),
            "name": name,
            "name_en": wd.get("name") if wd.get("name") != name else None,
            "category": category,
            "district": _district_of(city, cand["pos"]),
            "osm": cand["ref_osm"],
            "wikidata": qid or None,
            "pos_frame": cand["pos"],
            "footprint_wkt": cand["footprint_wkt"] or None,
            "signals": signals,
            "importance": importance,
            "source": "fixture extract" if not live_wikidata else "osm+wikidata",
        })
    # pure Wikidata hits without an OSM feature (geometry only)
    if live_wikidata:
        osm_qids = {i["wikidata"] for i in items if i["wikidata"]}
        for qid, wd in wd_by_qid.items():
            if qid in osm_qids:
                continue
            x, z, _ = frame.ll_to_frame(wd["lat"], wd["lon"])
            if not poly.covers(Point(x, z)):
                continue
            cat = _category({})
            items.append({
                "id": _lm_id(wd.get("name") or qid, qid),
                "name": wd.get("name") or qid, "name_en": wd.get("name"),
                "category": "other", "district": _district_of(city, [x, z]),
                "osm": None, "wikidata": qid,
                "pos_frame": [round(x, 1), round(z, 1)],
                "footprint_wkt": None,
                "signals": {"tourism_listed": False,
                            "sitelinks": wd["sitelinks"], "visual": 0,
                            "has_footprint": False, "photos": wd["photos"],
                            "gameplay_hook": False, "memory": False},
                "importance": _importance({"tourism_listed": False,
                                           "sitelinks": wd["sitelinks"],
                                           "visual": 0, "has_footprint": False,
                                           "photos": wd["photos"],
                                           "gameplay_hook": False,
                                           "memory": False}),
                "source": "wikidata"})
    items.sort(key=lambda i: -i["importance"])
    return {"generated": datetime.now(timezone.utc).isoformat(timespec="seconds"),
            "area": area, "items": items}


def _importance(signals: dict) -> int:
    score = (30 * bool(signals.get("tourism_listed"))
             + 25 * min(1.0, signals.get("sitelinks", 0) / 20)
             + 15 * signals.get("visual", 0)
             + 10 * bool(signals.get("has_footprint"))
             + 10 * min(1.0, signals.get("photos", 0) / 10)
             + 10 * bool(signals.get("gameplay_hook"))
             + (10 if signals.get("memory") else 0))
    return int(min(100, round(score)))


def _lm_id(name: str, ref: str) -> str:
    base = _slug(name or ref)
    return f"lm_{base}"[:60]


def run(city, area: str = "city", write: bool = False) -> dict:
    live = city["sources"].get("osm", {}).get("method") != "fixture"
    doc = _longlist(city, area, live)
    out = city.dir / "research" / "landmarks-longlist.json"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(doc, indent=1) + "\n")
    print(f"research landmarks: {len(doc['items'])} candidates, area {area} "
          f"-> {out.relative_to(city.dir)}"
          + ("" if live else " (fixture: wikidata skipped)"))
    if write:
        _merge(city, doc)
    return doc


def _merge(city, doc: dict) -> None:
    path = city.dir / "content" / "landmarks.json"
    data = json.loads(path.read_text())
    existing = data.get("landmarks", [])
    by_ref = {}
    for e in existing:
        ref = e.get("ref", {})
        for key in ("osm", "wikidata"):
            if ref.get(key):
                by_ref[(key, ref[key])] = e
    used: set[str] = {e["id"] for e in existing}
    added = refreshed = 0
    for item in doc["items"]:
        entry = None
        if item["osm"]:
            entry = by_ref.get(("osm", item["osm"]))
        if entry is None and item["wikidata"]:
            entry = by_ref.get(("wikidata", item["wikidata"]))
        if entry is not None:
            sig = entry.setdefault("signals", {})
            for key in ("sitelinks", "photos"):
                if item["signals"].get(key):     # 0/absent = no data, keep hand-set
                    sig[key] = item["signals"][key]
            sig.setdefault("visual", item["signals"]["visual"])
            sig.setdefault("has_footprint", item["signals"]["has_footprint"])
            sig.setdefault("gameplay_hook", item["signals"]["gameplay_hook"])
            entry["importance"] = _importance(sig)
            refreshed += 1
            continue
        district = item["district"] or "oldtown"
        new_id = item["id"]
        while new_id in used:
            new_id = f"{item['id']}_{len(used)}"
        used.add(new_id)
        ref = {"osm": item["osm"]} if item["osm"] else \
            {"wikidata": item["wikidata"]}
        entry = {
            "id": new_id, "name": item["name"],
            **({"name_en": item["name_en"]} if item.get("name_en") else {}),
            "category": item["category"], "district": district,
            "tier": "C", "importance": item["importance"],
            "signals": item["signals"], "ref": ref,
            "model": {"strategy": "lod2_only"},
            "discovery": {"radius_m": 20,
                          "blurb_key": f"lm.{new_id}.blurb", "facts": []},
            "status": "candidate",
        }
        existing.append(entry)
        added += 1
    data["landmarks"] = existing
    path.write_text(json.dumps(data, indent=2) + "\n")
    print(f"research landmarks: +{added} new, {refreshed} refreshed "
          f"-> content/landmarks.json")
