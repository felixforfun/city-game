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
            tags = _tags(el)
            if tags or nid not in data.node_tags:
                data.node_tags[nid] = {**data.node_tags.get(nid, {}), **tags}
            el.clear()
        elif el.tag == "way":
            wid = int(el.attrib["id"])
            refs = [int(nd.attrib["ref"]) for nd in el.findall("nd")]
            if refs or wid not in data.way_nodes:
                data.way_nodes[wid] = refs
            tags = _tags(el)
            # Overpass `out body; >; out skel qt` repeats relation-member
            # ways as untagged skeletons; never let those erase real tags
            if tags or wid not in data.way_tags:
                data.way_tags[wid] = {**data.way_tags.get(wid, {}), **tags}
            el.clear()
        elif el.tag == "relation":
            rid = int(el.attrib["id"])
            members = [(m.attrib["type"], int(m.attrib["ref"]),
                        m.attrib.get("role", "")) for m in el.findall("member")]
            if members or rid not in data.rel_members:
                data.rel_members[rid] = members
            tags = _tags(el)
            if tags or rid not in data.rel_tags:
                data.rel_tags[rid] = {**data.rel_tags.get(rid, {}), **tags}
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
    barriers: list[dict] = field(default_factory=list)
    planters: list[dict] = field(default_factory=list)
    traffic_signs: list[dict] = field(default_factory=list)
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
    # closed ring: real OSM has self-touching ways (A,B,A + close) that leave
    # < 3 distinct coords after the closing duplicate is dropped — those are
    # lines, not areas, or Polygon() crashes downstream (R-13, slice build)
    if pts[0] == pts[-1]:
        cand, refs_c = pts[:-1], refs[:-1] if len(refs) == len(pts) else refs
        if len({tuple(p) for p in cand}) >= 3:
            pts, refs, area = cand, refs_c, True
        else:
            area = False
    else:
        area = False
    return {"id": f"w/{wid}", "tags": tags, "points": pts, "area": area,
            "nodes": refs}


def _join_way_rings(ways: list[tuple[list[int], XY]]) -> list[XY]:
    """Assemble OSM relation member ways into closed rings.

    A multipolygon outer/inner ring is usually split across several open
    ways whose endpoints share node ids; treating each way as an independent
    ring (the old behavior) fabricated one bogus polygon per segment (Lake
    Constance: 42 outer ways became 584..2711 overlapping rings). Closed
    member ways stay rings as-is; open ways are chained by matching endpoints
    in either orientation. Chains that never close (broken extract / clipped
    member) are dropped rather than auto-closed into a huge fake polygon.
    """
    rings: list[XY] = []
    chains: list[tuple[list[int], XY]] = []
    for refs, pts in ways:
        if len(refs) < 2 or len(pts) < 2:
            continue
        if refs[0] == refs[-1] or pts[0] == pts[-1]:
            ring = pts[:-1] if pts[0] == pts[-1] else pts
            if len({(round(p[0], 6), round(p[1], 6)) for p in ring}) >= 3:
                rings.append(ring)
            continue
        chains.append((list(refs), list(pts)))

    while True:
        merged = False
        for i in range(len(chains)):
            ri, pi = chains[i]
            for j in range(len(chains)):
                if i == j:
                    continue
                rj, pj = chains[j]
                if ri[-1] == rj[0]:
                    nr, np_ = ri + rj[1:], pi + pj[1:]
                elif ri[-1] == rj[-1]:
                    nr, np_ = ri + rj[-2::-1], pi + pj[-2::-1]
                elif ri[0] == rj[-1]:
                    nr, np_ = rj + ri[1:], pj + pi[1:]
                elif ri[0] == rj[0]:
                    nr, np_ = rj[::-1] + ri[1:], pj[::-1] + pi[1:]
                else:
                    continue
                if nr[0] == nr[-1]:
                    ring = np_[:-1] if np_[0] == np_[-1] else np_
                    if len({(round(p[0], 6), round(p[1], 6))
                            for p in ring}) >= 3:
                        rings.append(ring)
                    # remove the two merged chains
                    if j < i:
                        chains.pop(j)
                        chains.pop(i - 1)
                    else:
                        chains.pop(i)
                        chains.pop(j - 1)
                else:
                    chains[i] = (nr, np_)
                    chains.pop(j)
                merged = True
                break
            if merged:
                break
        if not merged:
            break
    return rings


def _relation_area(osm: OsmData, rid: int, tags: dict, frame) -> dict | None:
    outer_ways: list[tuple[list[int], XY]] = []
    inner_ways: list[tuple[list[int], XY]] = []
    for mtype, ref, role in osm.rel_members.get(rid, []):
        if mtype != "way" or ref not in osm.way_nodes:
            continue
        refs = [r for r in osm.way_nodes[ref] if r in osm.nodes]
        if len(refs) < 2:
            continue
        pts = [list(frame.ll_to_frame(*osm.nodes[r])) for r in refs]
        (inner_ways if role == "inner" else outer_ways).append((refs, pts))
    outer = _join_way_rings(outer_ways)
    inner = _join_way_rings(inner_ways)
    if not outer:
        return None
    return {"id": f"r/{rid}", "tags": tags, "rings": {"outer": outer, "inner": inner}}


def clip_osm(osm: OsmData, polygon, frame) -> OsmData:
    """Keep only OSM geometry inside the frame-coordinate polygon.

    Overpass returns complete ways: one way that merely touches the extract
    bbox carries nodes across the whole region (a route or boundary relation
    member can add hundreds of km). Build stages assume local data, so clip
    before to_layers:
    - nodes outside `polygon` are dropped,
    - line ways keep only their longest run of inside nodes,
    - closed area ways (buildings, plazas) are dropped unless fully inside,
    - multipolygon/boundary relations keep their tags; geometry is the part
      of the clipped relation polygon with the largest area, re-emitted as
      synthetic ways with negative ids (relation contract stays unchanged).

    Returns a new OsmData; the input is not modified.
    """
    import numpy as np
    from shapely import contains_xy
    from shapely.geometry import MultiPolygon, Polygon as ShPoly
    from shapely.ops import transform as shp_transform
    from shapely.ops import unary_union

    out = OsmData()
    if not osm.nodes:
        return out

    # inside-test in lon/lat: transform the clip polygon out of frame coords
    polygon = polygon.buffer(1.0)  # keep nodes sitting exactly on the edge

    def _to_lonlat(x: float, y: float) -> tuple[float, float]:
        lat, lon = frame.frame_to_ll(x, y)
        return lon, lat

    clip_ll = shp_transform(_to_lonlat, polygon)

    ids = sorted(osm.nodes)
    lons = np.fromiter((osm.nodes[i][1] for i in ids), float, len(ids))
    lats = np.fromiter((osm.nodes[i][0] for i in ids), float, len(ids))
    inside = contains_xy(clip_ll, lons, lats)
    kept_nodes = {nid for nid, ok in zip(ids, inside) if ok}

    def run_keep(refs: list[int]) -> list[int] | None:
        """Longest maximal run of kept refs; None if fewer than 2 remain."""
        best: list[int] = []
        cur: list[int] = []
        for r in refs:
            if r in kept_nodes:
                cur.append(r)
                if len(cur) > len(best):
                    best = cur
            else:
                cur = []
        return best if len(best) >= 2 else None

    from shapely.geometry import LineString

    extra_nodes: dict[int, tuple[float, float]] = {}
    syn_node = -1

    def clip_line(refs: list[int]) -> list[int] | None:
        """Clip a non-closed way to the polygon when no 2-node inside run exists.

        Partial crossing ways (for example a bridge entering the slice box
        with only its inside endpoint present) used to vanish completely.
        Keep the longest clipped piece and add synthetic nodes on the boundary.
        """
        nonlocal syn_node
        pts = [frame.ll_to_frame(*osm.nodes[r]) for r in refs
               if r in osm.nodes]
        if len(pts) < 2:
            return None
        inter = LineString(pts).intersection(polygon)
        if isinstance(inter, LineString):
            parts = [inter]
        else:
            parts = [g for g in getattr(inter, "geoms", [])
                     if isinstance(g, LineString)]
        if not parts:
            return None
        coords = list(max(parts, key=lambda g: g.length).coords)
        if len(coords) < 2:
            return None
        kept = {}
        for r in refs:
            if r in kept_nodes:
                x, z = frame.ll_to_frame(*osm.nodes[r])
                kept[(round(x, 3), round(z, 3))] = r
        new_refs: list[int] = []
        for x, z in coords:
            match = kept.get((round(x, 3), round(z, 3)))
            if match is not None:
                ref = match
            else:
                extra_nodes[syn_node] = frame.frame_to_ll(x, z)
                ref = syn_node
                syn_node -= 1
            if not new_refs or new_refs[-1] != ref:
                new_refs.append(ref)
        return new_refs if len(new_refs) >= 2 else None

    for wid, refs in sorted(osm.way_nodes.items()):
        closed = len(refs) >= 4 and refs[0] == refs[-1]
        if closed:
            if not all(r in kept_nodes for r in refs):
                continue  # partial rings would turn areas into lines
            out.way_nodes[wid] = refs
        else:
            run = run_keep(refs)
            if run is not None:
                out.way_nodes[wid] = run
            else:
                clipped = clip_line(refs)
                if clipped is not None:
                    out.way_nodes[wid] = clipped
        if wid in out.way_nodes:
            out.way_tags[wid] = osm.way_tags.get(wid, {})

    out.nodes = {nid: osm.nodes[nid] for nid in kept_nodes}
    out.nodes.update(extra_nodes)
    out.node_tags = {nid: t for nid, t in osm.node_tags.items()
                     if nid in kept_nodes}

    # relations: keep multipolygon/boundary areas, clipped, as synthetic ways
    syn_way = -1
    for rid, tags in sorted(osm.rel_tags.items()):
        if tags.get("type") not in ("multipolygon", "boundary"):
            continue
        rec = _relation_area(osm, rid, tags, frame)
        if rec is None:
            continue
        try:
            outers = rec["rings"]["outer"]
            inners = rec["rings"]["inner"]
            parts = []
            for outer in outers:
                own = [ring for ring in inners
                       if ShPoly(outer).contains(ShPoly(ring).representative_point())]
                parts.append(ShPoly(outer, own).buffer(0))
            geom = unary_union(parts)
        except Exception:
            continue
        geom = geom.intersection(polygon)
        if geom.is_empty:
            continue
        if isinstance(geom, MultiPolygon):
            geom = max(geom.geoms, key=lambda g: g.area)
        if not isinstance(geom, ShPoly) or not geom.is_valid:
            continue

        members: list[tuple[str, int, str]] = [
            m for m in osm.rel_members.get(rid, []) if m[0] != "way"]
        for role, rings in (("outer", [geom.exterior]),
                            ("inner", list(geom.interiors))):
            for r in rings:
                refs: list[int] = []
                for x, z, *_ in r.coords:
                    out.nodes[syn_node] = frame.frame_to_ll(x, z)
                    refs.append(syn_node)
                    syn_node -= 1
                refs.append(refs[0])  # closed
                out.way_nodes[syn_way] = refs
                out.way_tags[syn_way] = {}
                members.append(("way", syn_way, role))
                syn_way -= 1
        out.rel_tags[rid] = tags
        out.rel_members[rid] = members

    # nodes referenced only by dropped ways vanish; re-collect used nodes.
    # Standalone TAGGED nodes (shop/amenity/tourism/historic/entrance POIs)
    # are content in their own right — keep them even though no way refs
    # them (real-data bug: the slice build lost all 89 in-slice shop nodes,
    # real entrances and landmark nodes, leaving only way-attached POIs).
    used = {r for refs in out.way_nodes.values() for r in refs}
    out.nodes = {nid: out.nodes[nid] for nid in out.nodes
                 if nid in used or nid in out.node_tags}
    # node members whose node fell outside the clip are labels — drop them
    out.rel_members = {
        rid: [m for m in mem if m[0] != "node" or m[1] in out.nodes]
        for rid, mem in out.rel_members.items()}
    return out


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
        elif tags.get("barrier") in ("wall", "retaining_wall", "city_wall"):
            layers.add("barriers", rec)
        elif tags.get("barrier") == "planter":
            layers.add("planters", rec)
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
        elif tags.get("traffic_sign") is not None:
            layers.add("traffic_signs", rec)
        elif tags.get("barrier") == "planter":
            layers.add("planters", rec)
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
