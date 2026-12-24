"""OSM data model + typed-layer extraction (A1.2).

One parser for `.osm` XML files and Overpass XML responses (stdlib iterparse;
pyosmium is used only for `.pbf` in osm_pbf.py when it is installed).

Layer records (frame coordinates, x east / z south):
- way:     {"id", "tags", "points": [[x, z], ...], "area": bool}
- relation area: {"id", "tags", "rings": {"outer": [...], "inner": [[...], ...]}}
"""

from __future__ import annotations

import xml.etree.ElementTree as ET
from dataclasses import dataclass, field
from pathlib import Path
from typing import Callable

LL = tuple[float, float]  # (lat, lon)
XY = list[list[float]]    # [[x, z], ...]


class OsmData:
    def __init__(self) -> None:
        self.nodes: dict[int, LL] = {}
        self.node_tags: dict[int, dict[str, str]] = {}
        self.way_nodes: dict[int, list[int]] = {}
        self.way_tags: dict[int, dict[str, str]] = {}
        self.rel_members: dict[int, list[tuple[str, int, str]]] = {}
        self.rel_tags: dict[int, dict[str, str]] = {}

    def merge(self, other: "OsmData") -> "OsmData":
        """Combine two extracts (later wins on id collisions)."""
        for attr in ("nodes", "node_tags", "way_nodes", "way_tags",
                     "rel_members", "rel_tags"):
            getattr(self, attr).update(getattr(other, attr))
        return self


def parse_osm(source: Path | str) -> OsmData:
    """Parse an .osm XML file or Overpass XML response string."""
    data = OsmData()
    if isinstance(source, str):
        import io

        source = io.BytesIO(source.encode("utf-8"))
    for _ev, el in ET.iterparse(source, events=("end",)):
        if el.tag == "node":
            nid = int(el.attrib["id"])
            data.nodes[nid] = (float(el.attrib["lat"]), float(el.attrib["lon"]))
            data.node_tags[nid] = _tags(el)
            el.clear()
        elif el.tag == "way":
            wid = int(el.attrib["id"])
            data.way_nodes[wid] = [int(nd.attrib["ref"]) for nd in el.findall("nd")]
            data.way_tags[wid] = _tags(el)
            el.clear()
        elif el.tag == "relation":
            rid = int(el.attrib["id"])
            data.rel_members[rid] = [(m.attrib["type"], int(m.attrib["ref"]),
                                      m.attrib.get("role", "")) for m in el.findall("member")]
            data.rel_tags[rid] = _tags(el)
            el.clear()
    return data


def _tags(el: ET.Element) -> dict[str, str]:
    return {t.attrib["k"]: t.attrib["v"] for t in el.findall("tag")}


def _xy(osm: OsmData, refs: list[int], frame) -> XY:
    return [list(frame.ll_to_frame(*osm.nodes[r])) for r in refs if r in osm.nodes]


@dataclass
class Layers:
    buildings: list[dict] = field(default_factory=list)
    building_parts: list[dict] = field(default_factory=list)
    highways: list[dict] = field(default_factory=list)
    plazas: list[dict] = field(default_factory=list)
    railways: list[dict] = field(default_factory=list)
    water: list[dict] = field(default_factory=list)
    waterways: list[dict] = field(default_factory=list)
    landuse: list[dict] = field(default_factory=list)
    pois: list[dict] = field(default_factory=list)
    entrances: list[dict] = field(default_factory=list)
    trees: list[dict] = field(default_factory=list)
    tree_rows: list[dict] = field(default_factory=list)
    man_made: list[dict] = field(default_factory=list)
    aeroways: list[dict] = field(default_factory=list)
    admin: list[dict] = field(default_factory=list)

    def add(self, name: str, rec: dict) -> None:
        getattr(self, name).append(rec)


POI_KEYS = ("amenity", "shop", "tourism", "historic", "craft", "office")
AEROWAY = {"runway", "taxiway", "apron", "helipad"}
MAN_MADE = {"pier", "quay", "tower", "lighthouse", "water_tower"}
GREEN = ("landuse", "leisure", "natural")


def _way_record(osm: OsmData, wid: int, tags: dict, frame) -> dict | None:
    refs = [r for r in osm.way_nodes.get(wid, []) if r in osm.nodes]
    pts = _xy(osm, osm.way_nodes.get(wid, []), frame)
    if len(pts) < 2:
        return None
    area = len(pts) >= 4 and pts[0] == pts[-1]
    if area:
        pts = pts[:-1]
        refs = refs[:-1] if len(refs) == len(pts) + 1 else refs
    return {"id": f"w/{wid}", "tags": tags, "points": pts, "area": area,
            "nodes": refs}


def _relation_area(osm: OsmData, rid: int, tags: dict, frame) -> dict | None:
    outer: list[XY] = []
    inner: list[XY] = []
    for mtype, ref, role in osm.rel_members.get(rid, []):
        if mtype == "way" and ref in osm.way_nodes:
            pts = _xy(osm, osm.way_nodes[ref], frame)
            if len(pts) >= 4 and pts[0] == pts[-1]:
                pts = pts[:-1]
            (outer if role != "inner" else inner).append(pts)
    if not outer:
        return None
    return {"id": f"r/{rid}", "tags": tags, "rings": {"outer": outer, "inner": inner}}


def to_layers(osm: OsmData, frame) -> Layers:
    """Classify parsed OSM elements into typed layers."""
    layers = Layers()
    # multipolygon/boundary relations first: they consume member ways
    rel_ways: set[int] = set()
    for rid, tags in sorted(osm.rel_tags.items()):
        rec = _relation_area(osm, rid, tags, frame)
        if rec is None:
            continue
        for mtype, ref, _role in osm.rel_members[rid]:
            if mtype == "way":
                rel_ways.add(ref)
        if tags.get("type") in ("boundary", "multipolygon") and (
                tags.get("boundary") == "administrative" or "natural" in tags):
            layers.add("admin" if tags.get("boundary") else "water", rec)

    for wid in sorted(osm.way_nodes):
        tags = osm.way_tags.get(wid, {})
        if wid in rel_ways and not (tags.get("highway") or tags.get("waterway")):
            continue  # already part of a relation area (A1.2: plain rings)
        rec = _way_record(osm, wid, tags, frame)
        if rec is None:
            continue
        if "building:part" in tags:
            layers.add("building_parts", rec)
        elif "building" in tags:
            layers.add("buildings", rec)
        elif "highway" in tags:
            if rec["area"] and tags.get("highway") in ("pedestrian", "footway", "plaza"):
                layers.add("plazas", rec)
            else:
                layers.add("highways", rec)
        elif "railway" in tags:
            layers.add("railways", rec)
        elif tags.get("natural") == "water" or tags.get("waterway") == "riverbank":
            layers.add("water", rec)
        elif "waterway" in tags:
            layers.add("waterways", rec)
        elif "aeroway" in tags:
            layers.add("aeroways", rec)
        elif tags.get("natural") == "tree_row":
            layers.add("tree_rows", rec)
        elif tags.get("man_made") in MAN_MADE:
            layers.add("man_made", rec)
        elif any(k in tags for k in ("landuse", "leisure")) or (
                "natural" in tags and tags["natural"] not in ("tree", "tree_row", "coastline", "water")):
            layers.add("landuse", rec)

    for nid, tags in sorted(osm.node_tags.items()):
        pt = list(frame.ll_to_frame(*osm.nodes[nid])) if nid in osm.nodes else None
        if pt is None:
            continue
        rec = {"id": f"n/{nid}", "tags": tags, "points": [pt], "area": False}
        if tags.get("entrance"):
            layers.add("entrances", rec)
        elif tags.get("natural") == "tree":
            layers.add("trees", rec)
        elif tags.get("man_made") in MAN_MADE:
            layers.add("man_made", rec)
        elif any(k in tags for k in POI_KEYS):
            layers.add("pois", rec)

    # POI ways and areas (e.g. parking, cafes drawn as ways)
    for wid in sorted(osm.way_nodes):
        tags = osm.way_tags.get(wid, {})
        if "building" in tags or "building:part" in tags:
            continue
        if any(k in tags for k in POI_KEYS) and "highway" not in tags and "railway" not in tags:
            rec = _way_record(osm, wid, tags, frame)
            if rec is not None:
                layers.add("pois", rec)
    return layers


def counts(layers: Layers) -> dict[str, int]:
    return {name: len(getattr(layers, name)) for name in Layers.__dataclass_fields__}
