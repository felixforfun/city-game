"""clip_osm: build stages must only see local geometry (R-13 live bug).

The first real Overpass extract contained complete ways spanning the whole
region (nodes lat 4-17): the roads stage profiled continental geometry. The
clip keeps the area-local parts, drops partial closed rings, and rebuilds
multipolygon/boundary relations from their clipped geometry.
"""

from __future__ import annotations

import pytest

from citycompiler.frame import Frame
from citycompiler.sources import osm_parse

FRAME_CFG = {"crs": "EPSG:25832", "origin_e": 551500, "origin_n": 5266100,
             "h0": 395.0, "chunk_size_m": 250}


def _osm() -> tuple[osm_parse.OsmData, Frame]:
    """Synthetic extract around the slice box centre (box = +-250 m frame)."""
    frame = Frame(FRAME_CFG)
    ll = lambda x, z: frame.frame_to_ll(x, z)  # noqa: E731
    centre = ll(0, 0)
    ne = ll(200, 200)      # inside, near the NE corner (clip is built there)
    far = ll(2000, 2000)   # far outside
    sw = ll(-200, -200)    # inside, near the SW corner
    far_sw = ll(-2000, -2000)
    ne_out = ll(600, 600)  # outside, past the corner

    d = osm_parse.OsmData()
    # highway running from far SW to far NE through the box
    d.nodes[1] = far_sw
    d.nodes[2] = sw
    d.nodes[3] = ne
    d.nodes[4] = far
    d.way_nodes[10] = [1, 2, 3, 4]
    d.way_tags[10] = {"highway": "residential", "name": "through-way"}
    # building ring straddling the NE box edge -> dropped
    d.nodes[11] = ne
    d.nodes[12] = ne_out
    d.nodes[13] = ll(600, 0)
    d.way_nodes[20] = [11, 12, 13, 11]
    d.way_tags[20] = {"building": "yes"}
    # building fully inside -> kept
    d.nodes[14] = ll(0, 0)
    d.nodes[15] = ll(100, 0)
    d.nodes[16] = ll(100, 100)
    d.nodes[17] = ll(0, 100)
    d.way_nodes[21] = [14, 15, 16, 17, 14]
    d.way_tags[21] = {"building": "yes"}
    # boundary relation: one closed ring split across two open member ways
    # (the OSM norm; each way's endpoints connect to the other way's)
    d.nodes[60] = ll(-600, -600)
    d.nodes[61] = ll(600, -600)
    d.nodes[62] = ll(600, 600)
    d.nodes[63] = ll(-600, 600)
    d.way_nodes[35] = [60, 61, 62]
    d.way_nodes[36] = [62, 63, 60]
    d.rel_members[40] = [("way", 35, "outer"), ("way", 36, "outer")]
    d.rel_tags[40] = {"type": "boundary", "boundary": "administrative",
                      "admin_level": "8", "name": "Region"}
    # route relation must vanish (never an area)
    d.rel_members[41] = [("way", 30, "")]
    d.rel_tags[41] = {"type": "route", "route": "bus", "name": "Bus 2"}
    return d, frame


def test_clip_keeps_local_parts_and_drops_far_geometry() -> None:
    from shapely.geometry import box

    d, frame = _osm()
    x0, z0 = frame.ll_to_frame(*sw(frame))
    x1, z1 = frame.ll_to_frame(*ne(frame))
    clip = box(min(x0, x1), min(z0, z1), max(x0, x1), max(z0, z1))
    out = osm_parse.clip_osm(d, clip, frame)

    # the through-way survives as a line, truncated to the box
    assert out.way_nodes[10] == [2, 3], out.way_nodes[10]
    assert out.way_tags[10]["name"] == "through-way"

    # straddling building dropped, interior building kept
    assert 20 not in out.way_nodes
    assert 21 in out.way_nodes and out.way_tags[21]["building"] == "yes"

    # boundary relation kept with synthetic closed member ways
    assert 40 in out.rel_tags
    way_refs = [ref for t, ref, _role in out.rel_members[40] if t == "way"]
    assert way_refs and all(ref < 0 for ref in way_refs)
    for ref in way_refs:
        run = out.way_nodes[ref]
        assert run[0] == run[-1] and len(run) >= 4

    # route relation dropped
    assert 41 not in out.rel_tags

    # nodes far outside are gone
    assert 1 not in out.nodes and 4 not in out.nodes
    assert 12 not in out.nodes


def test_clip_keeps_line_with_one_inside_node_and_crossing_way() -> None:
    """A way entering the box with only one node inside must not vanish.

    Real case: Thierschbruecke (bridge=yes) starts inside the slice box and
    ends outside; dropping it removed the bridge from the road graph.
    """
    from shapely.geometry import box

    d, frame = _osm()
    ll = lambda x, z: frame.frame_to_ll(x, z)  # noqa: E731
    # dangling way: inside node 2 -> outside node far_sw, via outside node 1
    d.way_nodes[11] = [1, 2]
    d.way_tags[11] = {"highway": "residential", "bridge": "yes", "name": "bridge"}
    # crossing way: both endpoints outside, passes through an inside node
    d.nodes[41] = ll(-2000, -2000)
    d.nodes[42] = ll(2000, 2000)
    d.nodes[43] = ll(0, 0)
    d.way_nodes[12] = [41, 43, 42]
    d.way_tags[12] = {"highway": "residential", "name": "crossing"}

    x0, z0 = frame.ll_to_frame(*sw(frame))
    x1, z1 = frame.ll_to_frame(*ne(frame))
    clip = box(min(x0, x1), min(z0, z1), max(x0, x1), max(z0, z1))
    out = osm_parse.clip_osm(d, clip, frame)

    refs = out.way_nodes.get(11)
    assert refs is not None and len(refs) == 2
    assert 2 in refs                      # original inside node kept
    assert any(r < 0 for r in refs)       # synthetic boundary endpoint added
    assert all(r in out.nodes for r in refs)

    refs2 = out.way_nodes.get(12)
    assert refs2 is not None and len(refs2) >= 3
    assert 43 in refs2 and all(r in out.nodes for r in refs2)

    layers = osm_parse.to_layers(out, frame)
    bridge = next(r for r in layers.highways if r["id"] == "w/11")
    assert bridge["tags"]["bridge"] == "yes"
    assert len(bridge["points"]) == 2


def test_clip_keeps_standalone_poi_nodes() -> None:
    """Standalone tagged nodes survive the clip (R-13 live bug #2).

    The slice build lost all 89 in-slice shop nodes plus real entrances and
    landmark nodes: the final 're-collect used nodes' pass kept only nodes
    referenced by a way, silently dropping every standalone POI.
    """
    from shapely.geometry import box

    d, frame = _osm()
    # a standalone shop node and an entrance node, both inside the box
    d.node_tags[50] = {"shop": "bakery", "name": "Test bakery"}
    d.nodes[50] = frame.frame_to_ll(0, 50)
    d.node_tags[51] = {"entrance": "yes"}
    d.nodes[51] = frame.frame_to_ll(50, 0)
    # an untagged node inside the box, referenced by no way: may vanish
    d.nodes[52] = frame.frame_to_ll(100, 100)

    x0, z0 = frame.ll_to_frame(*sw(frame))
    x1, z1 = frame.ll_to_frame(*ne(frame))
    clip = box(min(x0, x1), min(z0, z1), max(x0, x1), max(z0, z1))
    out = osm_parse.clip_osm(d, clip, frame)

    assert out.nodes[50] == d.nodes[50]
    assert out.node_tags[50]["shop"] == "bakery"
    assert 51 in out.nodes and out.node_tags[51].get("entrance") == "yes"
    # negative control: with the bug reintroduced (keep only way-referenced
    # nodes) both would vanish — these asserts fail against the old code.

    # untagged, unreferenced node is dropped (it is pure geometry)
    assert 52 not in out.nodes

    # to_layers must now classify the shop as a POI
    layers = osm_parse.to_layers(out, frame)
    poi_ids = {rec["id"] for rec in layers.pois}
    assert "n/50" in poi_ids


def test_clip_huge_polygon_is_noop() -> None:
    """Negative control: a clip polygon covering everything keeps all rings."""
    from shapely.geometry import box

    d, frame = _osm()
    x, z = frame.ll_to_frame(*far(frame))
    clip = box(-x, -z, x, z)
    out = osm_parse.clip_osm(d, clip, frame)
    assert out.way_nodes[10] == [1, 2, 3, 4]
    assert 20 in out.way_nodes and 21 in out.way_nodes
    assert 40 in out.rel_tags
    # route relations are never kept, even when fully inside
    assert 41 not in out.rel_tags


def sw(frame: Frame):
    return frame.frame_to_ll(-200, -200)


def ne(frame: Frame):
    return frame.frame_to_ll(200, 200)


def far(frame: Frame):
    return frame.frame_to_ll(3000, 3000)


def test_parse_duplicate_skeleton_way_keeps_tags() -> None:
    """Overpass repeats relation-member ways as untagged skeletons."""
    xml = """<?xml version="1.0"?>
<osm version="0.6">
  <node id="1" lat="47.54" lon="9.68"/>
  <node id="2" lat="47.541" lon="9.681"/>
  <way id="10"><nd ref="1"/><nd ref="2"/><tag k="highway" v="residential"/><tag k="bridge" v="yes"/></way>
  <node id="1" lat="47.54" lon="9.68"/>
  <node id="2" lat="47.541" lon="9.681"/>
  <way id="10"><nd ref="1"/><nd ref="2"/></way>
</osm>
"""
    d = osm_parse.parse_osm(xml)
    assert d.way_tags[10].get("highway") == "residential"
    assert d.way_tags[10].get("bridge") == "yes"


def test_relation_open_ways_join_into_single_outer_ring() -> None:
    """Multipolygon member ways assemble by endpoint; orientation is free.

    Real case: Bodensee r/1156846 outer ring is 42 open ways. Treating each
    way as its own ring produced hundreds of bogus overlapping polygons
    instead of the 536 km2 lake.
    """
    from shapely.geometry import Polygon

    frame = Frame(FRAME_CFG)
    d = osm_parse.OsmData()
    corners = [(0, 0), (100, 0), (100, 100), (0, 100)]
    for i, (x, z) in enumerate(corners):
        d.nodes[100 + i] = frame.frame_to_ll(x, z)
    d.nodes[110] = frame.frame_to_ll(50, 0)     # split point bottom edge
    d.nodes[111] = frame.frame_to_ll(50, 100)   # split point top edge
    # four open ways, deliberately with mixed orientation
    d.way_nodes[201] = [100, 110, 101]          # bottom, eastward
    d.way_nodes[202] = [102, 101]               # right, southward
    d.way_nodes[203] = [102, 111, 103]          # top, westward
    d.way_nodes[204] = [100, 103]               # left, northward
    # an inner hole as a normal closed way
    d.nodes[120] = frame.frame_to_ll(20, 20)
    d.nodes[121] = frame.frame_to_ll(20, 30)
    d.nodes[122] = frame.frame_to_ll(30, 30)
    d.nodes[123] = frame.frame_to_ll(30, 20)
    d.way_nodes[205] = [120, 121, 122, 123, 120]
    d.rel_members[300] = [
        ("way", 201, "outer"), ("way", 203, "outer"),
        ("way", 202, "outer"), ("way", 204, "outer"),
        ("way", 205, "inner"),
    ]
    d.rel_tags[300] = {"type": "multipolygon", "natural": "water",
                       "name": "Testsee"}

    rec = osm_parse._relation_area(d, 300, d.rel_tags[300], frame)
    assert rec is not None
    assert len(rec["rings"]["outer"]) == 1
    assert len(rec["rings"]["inner"]) == 1
    outer = Polygon(rec["rings"]["outer"][0])
    assert outer.is_valid
    assert outer.area == pytest.approx(100.0 * 100.0, abs=0.5)
    inner = Polygon(rec["rings"]["inner"][0])
    assert outer.contains(inner) and inner.area == pytest.approx(100.0)

    # to_layers emits exactly one water relation record
    layers = osm_parse.to_layers(d, frame)
    water = [w for w in layers.water if w["id"] == "r/300"]
    assert len(water) == 1
    assert len(water[0]["rings"]["outer"]) == 1


def test_relation_unclosed_chain_is_not_auto_closed() -> None:
    """Negative control: open members with no closing way stay invalid.

    Auto-closing every open way (first point to last point) invented giant
    polygons from route and extract fragments.
    """
    frame = Frame(FRAME_CFG)
    d = osm_parse.OsmData()
    for nid, (x, z) in enumerate([(0, 0), (100, 0), (100, 100)], start=1):
        d.nodes[nid] = frame.frame_to_ll(x, z)
    d.way_nodes[1] = [1, 2]
    d.way_nodes[2] = [2, 3]
    d.rel_members[9] = [("way", 1, "outer"), ("way", 2, "outer")]
    d.rel_tags[9] = {"type": "multipolygon", "natural": "water"}
    assert osm_parse._relation_area(d, 9, d.rel_tags[9], frame) is None
    layers = osm_parse.to_layers(d, frame)
    assert not [w for w in layers.water if w["id"] == "r/9"]


def test_clip_relation_rebuilds_clipped_lake_ring() -> None:
    """A lake relation split into ways keeps one valid ring after clipping."""
    from shapely.geometry import Polygon, box

    d, frame = _osm()
    # lake square +-600 split into four open ways, tagged as water
    d.rel_members[42] = [
        ("way", 35, "outer"), ("way", 36, "outer"),
    ]
    d.rel_tags[42] = {"type": "multipolygon", "natural": "water",
                      "name": "Lake"}
    x0, z0 = frame.ll_to_frame(*sw(frame))
    x1, z1 = frame.ll_to_frame(*ne(frame))
    clip = box(min(x0, x1), min(z0, z1), max(x0, x1), max(z0, z1))
    out = osm_parse.clip_osm(d, clip, frame)

    assert 42 in out.rel_tags
    members = [ref for t, ref, role in out.rel_members[42]
               if t == "way" and role == "outer"]
    assert len(members) == 1 and members[0] < 0
    ring_refs = out.way_nodes[members[0]]
    assert ring_refs[0] == ring_refs[-1] and len(ring_refs) >= 4
    ring_pts = [list(frame.ll_to_frame(*out.nodes[r])) for r in ring_refs]
    clipped = Polygon(ring_pts)
    assert clipped.is_valid
    # clip_osm buffers the clip polygon by 1 m so boundary nodes survive
    assert clipped.area == pytest.approx(402.0 * 402.0, rel=2e-3)

    layers = osm_parse.to_layers(out, frame)
    lake = next(w for w in layers.water if w["id"] == "r/42")
    assert len(lake["rings"]["outer"]) == 1
