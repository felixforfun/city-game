"""A1.R5 find: resolve a place name inside the city.

`research find "<name>"` searches the city's own OSM source (fixture
extract or cached Overpass XML) for named features and, for real
cities, Nominatim restricted to the city area. Prints candidates as
`<osm id>  <type>  <name>  [<district>]  frame (x, z)`.
"""

from __future__ import annotations

from shapely.geometry import LineString, Point, Polygon, shape

TYPES = (("node", "nodes"), ("way", "way_tags"), ("relation", "rel_tags"))


def _osm_data(city):
    from ..sources import osm_parse

    cfg = city["sources"].get("osm", {})
    if cfg.get("method") == "fixture":
        return osm_parse.parse_osm(city.dir / cfg["extract"])
    paths = sorted((city.dir / "cache" / "osm_overpass").glob("*.osm"))
    if not paths:
        raise RuntimeError(f"{city.id}: no cached OSM extract; run fetch")
    data = None
    for p in paths:
        d = osm_parse.parse_osm(p)
        data = d if data is None else data.merge(d)
    return data


def _named(osm, needle: str):
    """(kind, id, tags) for every element whose name contains the needle."""
    n = needle.casefold()
    out = []
    for nid, tags in sorted(osm.node_tags.items()):
        if "name" in tags and n in tags["name"].casefold():
            out.append(("node", nid, tags))
    for wid, tags in sorted(osm.way_tags.items()):
        if "name" in tags and n in tags["name"].casefold():
            out.append(("way", wid, tags))
    for rid, tags in sorted(osm.rel_tags.items()):
        if "name" in tags and n in tags["name"].casefold():
            out.append(("relation", rid, tags))
    return out


def _position(osm, frame, kind: str, oid: int):
    """Frame-space centroid point of an element, or None."""
    if kind == "node" and oid in osm.nodes:
        return Point(frame.ll_to_frame(*osm.nodes[oid])[:2])
    if kind == "way":
        pts = [osm.nodes[n] for n in osm.way_nodes.get(oid, []) if n in osm.nodes]
        if len(pts) >= 3:
            return Polygon([frame.ll_to_frame(*p)[:2] for p in pts]).centroid
        if len(pts) >= 2:
            return LineString([frame.ll_to_frame(*p)[:2] for p in pts]).centroid
    if kind == "relation":
        for mtype, ref, _role in osm.rel_members.get(oid, []):
            if mtype == "way" and ref in osm.way_nodes:
                pts = [osm.nodes[n] for n in osm.way_nodes[ref]
                       if n in osm.nodes]
                if len(pts) >= 3:
                    return Polygon(
                        [frame.ll_to_frame(*p)[:2] for p in pts]).centroid
    return None


def _nominatim_candidates(name: str, city, frame) -> list[dict]:
    """Live city fallback: Nominatim search restricted to the city."""
    import requests

    from ..sources import osm_overpass

    cfg = city["sources"].get("osm", {})
    if cfg.get("method") == "fixture":
        return []
    doc_p = city.dir / "research" / "city-resolve.json"
    viewbox = ""
    if doc_p.is_file():
        bbox = json_bbox(doc_p)
        viewbox = ",".join(str(v) for v in bbox)
    resp = requests.get(
        "https://nominatim.openstreetmap.org/search",
        params={"q": name, "format": "json", "limit": 10,
                **({"viewbox": viewbox, "bounded": 1} if viewbox else {})},
        headers={"User-Agent": osm_overpass.user_agent()}, timeout=30)
    resp.raise_for_status()
    out = []
    for row in resp.json():
        x, z, _alt = frame.ll_to_frame(float(row["lat"]), float(row["lon"]))
        out.append({"osm": f'{row.get("osm_type", "n")[0]}/{row.get("osm_id")}',
                    "type": row.get("type") or row.get("class") or "place",
                    "name": row.get("display_name", name),
                    "district": "", "pos": [round(x, 1), round(z, 1)],
                    "source": "nominatim"})
    return out


def json_bbox(path) -> list[float]:
    import json

    doc = json.loads(path.read_text())
    return doc.get("bbox_frame", [])


def run(city, name: str) -> list[dict]:
    from ..frame import Frame

    frame = Frame(city["frame"])
    osm = _osm_data(city)
    geo_p = city.work_dir("districts") / "districts.json"
    districts: dict[str, shape] = {}
    if geo_p.is_file():
        import json

        for g in json.loads(geo_p.read_text())["districts"]:
            districts[g["id"]] = shape(g["geometry"])

    def district_at(pos) -> str:
        if pos is None:
            return ""
        for did, poly in districts.items():
            if poly.covers(pos):
                return did
        return ""

    candidates: list[dict] = []
    for kind, oid, tags in _named(osm, name):
        pos = _position(osm, frame, kind, oid)
        candidates.append({
            "osm": f"{kind[0]}/{oid}",
            "type": tags.get("place") or tags.get("highway")
            or tags.get("building") or tags.get("leisure")
            or tags.get("amenity") or tags.get("natural")
            or tags.get("boundary") or "feature",
            "name": tags.get("name", name),
            "district": district_at(pos),
            "pos": [round(pos.x, 1), round(pos.y, 1)] if pos else None,
            "source": "city extract"})
    if not candidates:
        candidates = _nominatim_candidates(name, city, frame)
    for c in candidates:
        pos = f" ({c['pos'][0]}, {c['pos'][1]})" if c["pos"] else ""
        dist = f" [{c['district']}]" if c["district"] else ""
        print(f"{c['osm']:>14}  {c['type']:<12} {c['name']}{dist}{pos}")
    if not candidates:
        print(f"research find: no candidates for {name!r}")
    return candidates
