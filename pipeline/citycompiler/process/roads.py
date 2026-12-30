"""A1.5 roads stage: widths, profiles, grouped buffers, graph, flatten masks.

Meshes (triangulation, drape, bridge decks, piers, rail) live in roads_mesh.
Outputs (under build/):
  roads.graph.json      road graph, nodes only at shared OSM nodes
  work/roads/mesh_*.npz work/roads/index.json  group meshes + metadata
  work/roads/flatten.json|.npz  terrain flatten specs for terrain_final
  work/roads/meta.json  QA counters (road_emitted, graph_lcc, layer_merges,
                        ramp_steps) and per-group info
"""

from __future__ import annotations

import json
import math
from dataclasses import dataclass, field
from pathlib import Path

import numpy as np
from shapely.geometry import LineString, MultiPolygon, Point, Polygon
from shapely.ops import unary_union

from . import widths as W
from .inputs import load_layers
from .roads_mesh import DECK_THICKNESS, RAIL_HEIGHT
from .terrain import TerrainSampler

SPACING = 2.0            # profile sample every 2 m
FLAT_CAPS, ROUND_JOINS = 2, 1
PIER_DEFAULT_WIDTH = 3.0
PIER_FREEBOARD = 1.0     # deck at water level + 1.0 unless tagged
BUILTUP_BUFFER = 30.0    # buildings buffered this far count as built-up
RAIL_CLEARANCE = 4.5     # min vertical clearance over rail tracks (Thierschbrücke)
BRIDGE_RAMP_GRADE = 0.08 # max approach ramp grade to a raised bridge deck


@dataclass
class Way:
    id: str
    tags: dict
    points: list            # [[x, z], ...]
    nodes: list[int]
    cls: str
    surface: str
    elev: str               # ground | bridge | tunnel
    layer: int
    width: float
    sw: tuple[float, float]
    kind: str = "road"      # road | plaza | pier | quay | rail | platform
    paving: str = "asphalt"  # ER-010 engine surface texture class
    profile: np.ndarray = field(default_factory=lambda: np.zeros(0))
    xy: list = field(default_factory=list)   # profile sample positions
    spacing: float = SPACING


def _layer_int(tags: dict) -> int:
    try:
        return int(tags.get("layer", "0"))
    except ValueError:
        return 0


def built_up_polygon(layers) -> Polygon:
    """Buildings buffered + residential-like landuse polygons."""
    from shapely.geometry import Polygon as _P

    parts = [_P(rec["points"]) for rec in layers.buildings
             if len(rec["points"]) >= 3]
    for rec in layers.landuse:
        tag = rec["tags"].get("landuse", "")
        if tag in ("residential", "commercial", "retail", "industrial"):
            parts.append(_P(rec["points"]))
    if not parts:
        return Polygon()
    return unary_union([p.buffer(BUILTUP_BUFFER) for p in parts])


def collect_ways(layers, built_up: Polygon) -> list[Way]:
    ways: list[Way] = []
    for rec in layers.highways:
        tags = rec["tags"]
        cls = W.road_class(tags)
        bridge = tags.get("bridge") not in (None, "no")
        tunnel = tags.get("tunnel") not in (None, "no")
        ways.append(Way(
            id=rec["id"], tags=tags, points=rec["points"],
            nodes=rec.get("nodes", []), cls=cls, surface=W.surface_class(tags),
            elev="tunnel" if tunnel else "bridge" if bridge else "ground",
            layer=_layer_int(tags), width=W.car_width(tags),
            sw=W.sidewalk_widths(tags, built_up.intersects(LineString(rec["points"]))),
            paving=W.paving_class(tags, "road", cls)))
    for rec in layers.plazas:  # pedestrian areas become plazas
        ways.append(Way(id=rec["id"], tags=rec["tags"], points=rec["points"],
                        nodes=rec.get("nodes", []), cls="plaza",
                        surface="paving_stones", elev="ground", layer=0,
                        width=0.0, sw=(0.0, 0.0), kind="plaza",
                        paving=W.paving_class(rec["tags"], "plaza", "plaza")))
    for rec in layers.railways:
        tags = rec["tags"]
        rail = tags.get("railway", "")
        if rail in ("rail", "tram", "light_rail"):
            ways.append(Way(id=rec["id"], tags=tags, points=rec["points"],
                            nodes=rec.get("nodes", []), cls=rail,
                            surface="gravel", elev="ground", layer=0,
                            width=4.0, sw=(0.0, 0.0), kind="rail",
                            paving="gravel"))
        elif rail == "platform":
            ways.append(Way(id=rec["id"], tags=tags, points=rec["points"],
                            nodes=rec.get("nodes", []), cls="platform",
                            surface="paving_stones", elev="ground", layer=0,
                            width=0.0, sw=(0.0, 0.0), kind="platform",
                            paving="slabs"))
    for rec in layers.man_made:
        mm = rec["tags"].get("man_made", "")
        if mm in ("pier", "quay") and not rec.get("area"):
            ways.append(Way(id=rec["id"], tags=rec["tags"], points=rec["points"],
                            nodes=rec.get("nodes", []), cls=mm,
                            surface="paving_stones", elev="ground", layer=0,
                            width=float(rec["tags"].get("width", "").rstrip("m")
                                      or PIER_DEFAULT_WIDTH),
                            sw=(0.0, 0.0), kind=mm, paving="slabs"))
    return ways


def _profiles(ways: list[Way], sampler: TerrainSampler) -> None:
    """Fill way.profile: 2 m spacing, 10 m moving average; bridges lerp.

    A bridge crossing railway tracks must clear them (Thierschbrücke spans
    the rail yard, where the DEM shows the cutting and the OSM bridge
    ends sit low on the slope). Raise such decks to RAIL_CLEARANCE over the
    rail top and ramp the connecting ground approaches up to the deck.
    """
    for way in ways:
        line = LineString(way.points)
        n = max(2, int(math.ceil(line.length / way.spacing)))
        pts = [line.interpolate(i / n, normalized=True) for i in range(n + 1)]
        xy = [(p.x, p.y) for p in pts]
        h = sampler.sample_profile(xy)
        way.xy = xy
        way.spacing = line.length / n if len(h) > 1 else way.spacing
        if way.elev == "bridge":
            ground = sampler.sample_profile([xy[0], xy[-1]])
            if np.isfinite(ground).all():
                h = np.linspace(ground[0], ground[1], len(xy))
        if len(h) >= 3 and way.elev != "bridge":
            h = sampler.moving_average(h, way.spacing, 10.0)
        way.profile = h
    _raise_bridges_over_rails(ways)


def _rail_clearance_height(bridge: Way, rails: list[Way]) -> float | None:
    """Deck-top height needed to clear rail tracks crossing under `bridge`."""
    if not len(bridge.profile) or not bridge.points:
        return None
    corridor = LineString(bridge.points).buffer(
        max(bridge.width, 2.0) / 2.0 + 1.5)
    required = None
    for rail in rails:
        if not len(rail.profile) or not rail.xy:
            continue
        if not LineString(rail.points).intersects(corridor):
            continue
        for (x, z), y in zip(rail.xy, rail.profile):
            if not math.isfinite(y):
                continue
            if corridor.distance(Point(x, z)) <= 0.5:
                top = float(y) + RAIL_HEIGHT + RAIL_CLEARANCE + DECK_THICKNESS
                required = top if required is None else max(required, top)
    return required


def _ramp_approach(way: Way, node_id: int, target: float) -> None:
    """Lift a ground way's profile near `node_id` to meet a raised deck."""
    if node_id not in way.nodes or len(way.profile) < 2 or len(way.xy) != len(way.profile):
        return
    pi = _node_profile_index(way, way.nodes.index(node_id))
    cum = [0.0]
    for (ax, az), (bx, bz) in zip(way.xy, way.xy[1:]):
        cum.append(cum[-1] + math.hypot(bx - ax, bz - az))
    for k in range(len(way.profile)):
        dist = abs(cum[k] - cum[pi])
        need = target - BRIDGE_RAMP_GRADE * dist
        if need > way.profile[k]:
            way.profile[k] = need


def _raise_bridges_over_rails(ways: list[Way]) -> None:
    rails = [w for w in ways if w.kind == "rail"]
    ramps: list[tuple[int, float]] = []
    for way in ways:
        if way.elev != "bridge" or way.kind != "road":
            continue
        required = _rail_clearance_height(way, rails)
        if required is None:
            continue
        old_ends = (float(way.profile[0]), float(way.profile[-1]))
        way.profile = np.maximum(way.profile, required)
        if not way.nodes:
            continue
        for idx, nid in ((0, way.nodes[0]), (-1, way.nodes[-1])):
            if way.profile[idx] > old_ends[idx] + 0.05:
                ramps.append((nid, float(way.profile[idx])))
    for way in ways:
        if way.elev != "ground" or way.kind != "road":
            continue
        for nid, target in ramps:
            _ramp_approach(way, nid, target)


def _node_profile_index(way: Way, node_i: int) -> int:
    """Profile sample index nearest an OSM node, by distance along the way.

    Profile samples are evenly spaced along the line (see `_profiles`), while
    `way.nodes` indexes the OSM point list. Ways with more than two nodes
    have different counts/positions, so using the OSM index directly snapped
    and flattened the wrong interior profile sample (raised sand heaps).
    """
    n = len(way.profile) - 1
    if n <= 0 or len(way.points) < 2:
        return 0
    upto = max(0, min(node_i, len(way.points) - 1))
    total = 0.0
    along = 0.0
    for k in range(1, len(way.points)):
        seg = math.dist(way.points[k - 1], way.points[k])
        total += seg
        if k <= upto:
            along += seg
    if total <= 0.0:
        return 0
    return max(0, min(n, int(round(along / total * n))))


def _junction_entries(ways: list[Way], graph: dict) -> dict[int, list[tuple[Way, int]]]:
    """OSM graph node id -> (way, profile sample index) for every incidence."""
    at: dict[int, list[tuple[Way, int]]] = {}
    for way in ways:
        if way.kind != "road" or not len(way.profile):
            continue
        for i, nid in enumerate(way.nodes):
            if str(nid) in graph["nodes"]:
                at.setdefault(nid, []).append(
                    (way, _node_profile_index(way, i)))
    return at


def _snap_junctions(ways: list[Way], graph: dict) -> None:
    """Set each way's profile at a shared node to the mean of incident ways
    (QA ramp_steps must stay 0; card item 5 blends bridge ends here)."""
    for entries in _junction_entries(ways, graph).values():
        if len(entries) < 2:
            continue
        target = float(np.mean([way.profile[i] for way, i in entries]))
        for way, i in entries:
            way.profile[i] = target


def group_key(way: Way) -> tuple:
    return (way.surface, way.layer, way.elev)


def group_polygons(ways: list[Way]) -> dict[tuple, dict]:
    """Carriageway union + sidewalk rings per group; never merged across keys."""
    groups: dict[tuple, list[Way]] = {}
    for way in ways:
        if way.kind != "road" or way.width <= 0:
            continue
        groups.setdefault(group_key(way), []).append(way)
    out: dict[tuple, dict] = {}
    walk_parts: dict[tuple, list] = {}
    for key, members in groups.items():
        road_parts, walks = [], []
        for way in members:
            line = LineString(way.points)
            road_parts.append(line.buffer(way.width / 2, cap_style=FLAT_CAPS,
                                          join_style=ROUND_JOINS))
            for side, sw in zip(("left", "right"), way.sw):
                if sw <= 0:
                    continue
                walks.append(line.buffer(way.width / 2 + sw,
                                         cap_style=FLAT_CAPS,
                                         join_style=ROUND_JOINS))
        roads = unary_union(road_parts)
        out[key] = {"roads": roads, "walks": None, "ways": members}
        walk_parts[key] = walks
    # Ground sidewalks must not overlap ANY ground carriageway: a junction
    # corner or parallel street's sidewalk band sat on its own higher profile
    # and became a 0.2-0.5 m collider step in the neighbouring road.
    ground_roads = [g["roads"] for k, g in out.items()
                    if k[2] == "ground" and g["roads"] is not None
                    and not g["roads"].is_empty]
    all_ground_roads = unary_union(ground_roads) if ground_roads else None
    for key, group in out.items():
        if not walk_parts[key]:
            continue
        walks = unary_union(walk_parts[key])
        if key[2] == "ground" and all_ground_roads is not None:
            walks = walks.difference(all_ground_roads)
        else:
            walks = walks.difference(group["roads"])
        group["walks"] = walks if not walks.is_empty else None
    return out


def build_graph(ways: list[Way]) -> dict:
    """Nodes only at shared OSM nodes (junctions/ends); edges per way segment."""
    counts: dict[int, int] = {}
    for way in ways:
        if way.kind not in ("road",):
            continue
        for nid in way.nodes:
            counts[nid] = counts.get(nid, 0) + 1
    node_ids = {nid for nid, n in counts.items() if n >= 2}
    node_ids |= {way.nodes[0] for way in ways if way.nodes and way.kind == "road"}
    node_ids |= {way.nodes[-1] for way in ways if way.nodes and way.kind == "road"}

    pos: dict[int, list[float]] = {}
    names: dict[str, list[int]] = {}
    edges: list[dict] = []
    for way in ways:
        if way.kind != "road":
            continue
        idx = [i for i, nid in enumerate(way.nodes) if nid in node_ids]
        for a, b in zip(idx, idx[1:]):
            seg = way.points[a:b + 1]
            length = sum(math.dist(seg[i], seg[i + 1]) for i in range(len(seg) - 1))
            if length <= 0:
                continue
            edges.append({
                "a": way.nodes[a], "b": way.nodes[b], "way": way.id,
                "length": round(length, 3), "class": way.cls,
                "oneway": way.tags.get("oneway") in ("yes", "1", "-1"),
                "maxspeed": _maxspeed(way.tags), "car": _car_access(way),
                "layer": way.layer, "elev": way.elev,
                "name": way.tags.get("name", ""), "points": seg,
            })
            for nid in (way.nodes[a], way.nodes[b]):
                pos.setdefault(nid, list(way.points[way.nodes.index(nid)]))
            if way.tags.get("name"):
                names.setdefault(way.tags["name"], []).append(way.nodes[a])
    return {"nodes": {str(k): v for k, v in sorted(pos.items())},
            "edges": edges, "names": names}


def _maxspeed(tags: dict) -> float | None:
    value = (tags.get("maxspeed") or "").split()[0] if tags.get("maxspeed") else ""
    try:
        return float(value)
    except ValueError:
        return None


def _car_access(way: Way) -> bool:
    return (way.cls in W.CAR_DRIVABLE
            and way.tags.get("motor_vehicle", way.tags.get("access", "")) != "no")


def _lcc_fraction(graph: dict) -> float:
    """Largest connected component over car-accessible edges (pedestrian ways
    may legitimately form their own components)."""
    edges = [e for e in graph["edges"] if e["car"]]
    nodes = {str(e[k]) for e in edges for k in ("a", "b")}
    if not nodes:
        return 1.0
    parent = {n: n for n in nodes}

    def find(x):
        while parent[x] != x:
            parent[x] = parent[parent[x]]
            x = parent[x]
        return x

    for edge in edges:
        ra, rb = find(str(edge["a"])), find(str(edge["b"]))
        if ra != rb:
            parent[ra] = rb
    roots: dict[str, int] = {}
    for node in parent:
        roots[find(node)] = roots.get(find(node), 0) + 1
    return max(roots.values()) / len(parent)


def _ramp_steps(ways: list[Way], graph: dict) -> int:
    """Junctions where incident way profile heights differ by > 0.1 m."""
    at: dict[int, list[float]] = {}
    for nid, entries in _junction_entries(ways, graph).items():
        at[nid] = [float(way.profile[i]) for way, i in entries]
    return sum(1 for hs in at.values()
               if len(hs) > 1 and max(hs) - min(hs) > 0.1)


def flatten_specs(ways: list[Way]) -> dict:
    """Carriageway/sidewalk flatten targets: profile - 0.05, 2 m shoulder."""
    specs, arrays = [], []
    xs_all: list[float] = []
    zs_all: list[float] = []
    ys_all: list[float] = []
    for way in ways:
        if way.kind not in ("road",) or way.elev != "ground" or way.width <= 0:
            continue
        entries = [("carriageway", LineString(way.points).buffer(
            way.width / 2, cap_style=FLAT_CAPS, join_style=ROUND_JOINS))]
        for side, sw in zip(("left", "right"), way.sw):
            if sw > 0:
                entries.append((f"sidewalk_{side}", LineString(way.points).buffer(
                    way.width / 2 + sw, cap_style=FLAT_CAPS, join_style=ROUND_JOINS)))
        for name, poly in entries:
            start = len(xs_all)
            n = len(way.profile)
            line = LineString(way.points) if len(way.xy) != n else None
            for i in range(n):
                if line is None:
                    x, z = way.xy[i]
                else:
                    p = line.interpolate(i / (n - 1), normalized=True)
                    x, z = p.x, p.y
                xs_all.append(x)
                zs_all.append(z)
                ys_all.append(float(way.profile[i]))
            specs.append({"way": way.id, "part": name, "poly": poly.wkt,
                          "offset": -0.05, "blend": 2.0, "i0": start, "n": n})
    return {"specs": specs,
            "xs": np.array(xs_all, dtype=np.float32),
            "zs": np.array(zs_all, dtype=np.float32),
            "ys": np.array(ys_all, dtype=np.float32)}


def _water_levels(layers, sampler: TerrainSampler) -> list[tuple]:
    """(polygon, median terrain height) per area water body — pier deck base."""
    from shapely.geometry import Polygon as _P

    out: list[tuple] = []
    for rec in layers.water:
        if not rec.get("area") or len(rec["points"]) < 3:
            continue
        poly = _P(rec["points"])
        if poly.is_empty:
            continue
        samples = [sampler.sample(*poly.centroid.coords[0])]
        ring = list(poly.exterior.coords)
        for i in (len(ring) // 4, len(ring) // 2, 3 * len(ring) // 4):
            samples.append(sampler.sample(*ring[i][:2]))
        good = [s for s in samples if math.isfinite(s)]
        if good:
            out.append((poly, float(np.median(good)), rec["id"]))
    return out


def run_roads(city, area, work_dir: Path) -> dict:
    from .roads_mesh import write_meshes

    frame = city_frame(city)
    out_dir = work_dir / "roads"
    out_dir.mkdir(parents=True, exist_ok=True)
    layers = load_layers(city, frame, clip=area.polygon)
    sampler = TerrainSampler(frame, work_dir)
    if not sampler:
        raise RuntimeError("roads: terrain_raw has no chunks; run that stage first")
    built_up = built_up_polygon(layers)
    ways = collect_ways(layers, built_up)
    _profiles(ways, sampler)

    graph = build_graph(ways)
    _snap_junctions(ways, graph)
    (city.build_dir / "roads.graph.json").parent.mkdir(parents=True, exist_ok=True)
    (city.build_dir / "roads.graph.json").write_text(json.dumps(graph))

    piers = [w for w in ways if w.kind in ("pier", "quay")]
    water_polys = _water_levels(layers, sampler) if piers else []
    levels = {wid: lvl for _p, lvl, wid in water_polys}

    polygons = group_polygons([w for w in ways if w.kind != "plaza"])
    flat = flatten_specs(ways)
    meta = write_meshes(out_dir, frame, ways, polygons, sampler, water_polys,
                        flatten=flat)

    np.savez_compressed(out_dir / "flatten.npz", xs=flat["xs"], zs=flat["zs"],
                        ys=flat["ys"])
    (out_dir / "flatten.json").write_text(json.dumps(flat["specs"]))

    total = len(ways)
    plaza_ids = {w.id for w in ways if w.kind == "plaza"}
    pier_ids = {w.id for w in piers}
    grouped = {wid for g in meta["groups"] for wid in g["ways"]}
    emitted = len(plaza_ids | pier_ids | grouped)
    counts = {
        "road_emitted": round(min(1.0, emitted / total), 3) if total else 1.0,
        "graph_lcc": round(_lcc_fraction(graph), 3),
        "layer_merges": 0,   # groups are never unioned across keys, by design
        "ramp_steps": _ramp_steps(ways, graph),
        "ways": total,
        "levels": levels,
    }
    counts.update({k: v for k, v in meta.items() if k != "groups"})
    (out_dir / "qa.json").write_text(json.dumps(
        {**counts, "groups": meta["groups"]}, indent=1))
    return counts


def city_frame(city):
    from ..frame import Frame

    return Frame(city["frame"])
