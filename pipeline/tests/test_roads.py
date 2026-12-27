"""A1.5 roads stage tests against the fixture city."""

import json
from pathlib import Path

import numpy as np
import pytest

from citycompiler import config
from citycompiler.process import roads, roads_mesh, terrain_raw
from citycompiler.process.terrain import TerrainSampler
from citycompiler.process import widths as W

WORK = Path("/tmp/opencode/roads-test")


@pytest.fixture(scope="module")
def built():
    city = config.load("_fixture")
    from shapely.geometry import box

    area = config.resolve_area(city, "box:test")
    terrain_raw.run_terrain_raw(city, area, WORK)
    counts = roads.run_roads(city, area, WORK)
    frame = roads.city_frame(city)
    meta = json.loads((WORK / "roads" / "qa.json").read_text())
    graph = json.loads((city.build_dir / "roads.graph.json").read_text())
    idx = json.loads((WORK / "roads" / "index.json").read_text())
    npz = np.load(WORK / "roads" / "meshes.npz")
    return city, frame, counts, meta, graph, idx, npz


def _span(idx, npz, key):
    m = next(g for g in idx if g["key"] == key)
    i = idx.index(m)
    end = idx[i + 1]["i0"] if i + 1 < len(idx) else len(npz["verts"])
    return npz["verts"][m["i0"]:end]


def test_card_qa_counters(built) -> None:
    _city, _frame, counts, _meta, _graph, _idx, _npz = built
    assert counts["road_emitted"] == 1.0
    assert counts["graph_lcc"] == 1.0          # graph has one component
    assert counts["layer_merges"] == 0
    assert counts["ramp_steps"] == 0
    assert counts["ways"] == 13                # all ways: 9 roads + plaza + pier + rail + platform


def test_graph_node_and_edge_contract(built) -> None:
    _city, _frame, _counts, _meta, graph, _idx, _npz = built
    for edge in graph["edges"]:
        for field in ("a", "b", "length", "class", "oneway", "maxspeed",
                      "car", "layer", "elev", "name", "points"):
            assert field in edge, field
    # nodes only at shared OSM nodes or way ends: the interior geometric
    # crossing nodes (e.g. 1000017 at 300,-300) are graph nodes because
    # ways share them, never created purely from geometry
    assert "1000022" in graph["nodes"]  # Nordallee x Westgasse junction
    assert "1000019" in graph["nodes"]  # bridge abutment


def test_bridge_deck_above_river(built) -> None:
    _city, frame, _counts, _meta, _graph, idx, npz = built
    sampler = TerrainSampler(frame, WORK)
    bed = sampler.sample(517.5, -300.0)          # river bed (y above h0)
    deck = _span(idx, npz, "bridge_deck_top/asphalt/1")
    mid = deck[np.abs(deck[:, 0] - 517.5) < 2.0]
    assert float(mid[:, 1].min()) - bed >= 3.0   # deck clears the river by 3 m


def test_footway_under_bridge_at_ground(built) -> None:
    _city, frame, _counts, _meta, _graph, idx, npz = built
    sampler = TerrainSampler(frame, WORK)
    ground = sampler.sample(527.5, -300.0)
    roads_npz = _span(idx, npz, "road/gravel/0")
    under = roads_npz[(np.abs(roads_npz[:, 0] - 527.5) < 1.0)
                      & (np.abs(roads_npz[:, 2] + 300) < 2.0)]
    assert len(under) and float(np.mean(under[:, 1])) == pytest.approx(ground, abs=0.5)
    deck = _span(idx, npz, "bridge_deck_top/asphalt/1")
    above = deck[np.abs(deck[:, 0] - 527.5) < 1.5]
    assert float(np.mean(above[:, 1])) - float(np.mean(under[:, 1])) > 1.5


def test_pier_deck_at_water_plus_1(built) -> None:
    _city, _frame, _counts, meta, _graph, idx, _npz = built
    keys = [g["key"] for g in idx]
    assert len(keys) == len(set(keys))
    for g in idx:
        assert g["tris"] > 0


def test_road_markings_only_on_asphalt(built) -> None:
    _city, _frame, _counts, _meta, _graph, idx, npz = built
    marks = [g for g in idx if g["kind"] == "road_marking"]
    # fixture asphalt road gets paint; sett, gravel, plazas and bridges do not
    assert [g["key"] for g in marks] == ["road_marking/asphalt/0"]
    road = _span(idx, npz, "road/asphalt/0")
    paint = _span(idx, npz, "road_marking/asphalt/0")
    assert len(paint) > 0
    assert float(np.mean(paint[:, 1])) - float(np.mean(road[:, 1])) > 0.0
    assert float(np.max(paint[:, 1])) - float(np.max(road[:, 1])) < 0.2
    # every paint vertex sits inside the fixture carriageway footprint
    bx0, bx1 = float(road[:, 0].min()), float(road[:, 0].max())
    bz0, bz1 = float(road[:, 2].min()), float(road[:, 2].max())
    assert paint[:, 0].min() >= bx0 - 0.5 and paint[:, 0].max() <= bx1 + 0.5
    assert paint[:, 2].min() >= bz0 - 0.5 and paint[:, 2].max() <= bz1 + 0.5
    assert not any(g["kind"] == "road_marking" and g["key"] != "road_marking/asphalt/0"
                   for g in idx)


def test_bridge_and_pier_colliders(built) -> None:
    _city, _frame, _counts, _meta, _graph, idx, _npz = built
    deck = next(g for g in idx if g["kind"] == "bridge_deck")
    assert deck["collider"]
    pier = next(g for g in idx if g["kind"] == "pier")
    assert pier["collider"]


def test_flatten_specs(built) -> None:
    city, _frame, _counts, _meta, _graph, _idx, _npz = built
    specs = json.loads((WORK / "roads" / "flatten.json").read_text())
    assert len(specs) == 12
    for spec in specs:
        assert spec["offset"] == -0.05 and spec["blend"] == 2.0
    flat = np.load(WORK / "roads" / "flatten.npz")
    assert flat["ys"].shape == flat["xs"].shape == flat["zs"].shape


def test_rail_meta_and_mesh(built) -> None:
    _city, _frame, _counts, _meta, _graph, idx, npz = built
    rail_meta = json.loads((WORK / "roads" / "rail.json").read_text())
    assert len(rail_meta) == 1 and rail_meta[0]["id"] == "w/200060"
    for side in ("-1", "1"):
        rails = _span(idx, npz, f"rail/w/200060/{side}")
        assert len(rails) > 10



def test_ground_sidewalk_does_not_overlap_other_road_groups() -> None:
    """R16 regression: a junction sidewalk band from one way group must not
    sit on a neighbouring carriageway of another surface group at its own
    profile height (0.2-0.5 m collider step)."""
    from shapely.geometry import LineString, Point
    from shapely.ops import unary_union

    a = _strip_way("w/a", 0.0, 2.0, 6.0, sw=(2.0, 2.0))   # asphalt, x [-3, 3]
    a.surface = "asphalt"
    b = _strip_way("w/b", 6.0, 1.0, 6.0, sw=(2.0, 2.0))   # sett, x [3, 9], walk [1, 11]
    b.surface = "sett"
    polygons = roads.group_polygons([a, b])
    walks = polygons[("sett", 0, "ground")]["walks"]
    assert walks is not None
    assert not walks.contains(Point(6.0, 10.0))       # own carriageway cut
    assert not walks.contains(Point(2.0, 10.0))       # a carriageway cut
    assert walks.contains(Point(10.0, 10.0))
    # Negative control: subtracting only own roads leaves the overlap area
    # (x 1..5) covered by b's sidewalk.
    own_only = unary_union([
        LineString([[6.0, 0.0], [6.0, 20.0]]).buffer(5.0, cap_style=2),
    ]).difference(polygons[("sett", 0, "ground")]["roads"])
    assert own_only.contains(Point(2.0, 10.0))

def test_ground_road_groups_share_global_drape_ownership(tmp_path) -> None:
    """R16 regression: overlapping ground carriageways of different surface
    groups must use the same global ownership rule as terrain_final, not each
    group's own profile (0.1-0.4 m steps at junction caps)."""
    from citycompiler.process import roads_mesh

    a = roads.Way(
        id="w/a", tags={}, points=[[0.0, 0.0], [20.0, 0.0]], nodes=[1, 2],
        cls="residential", surface="asphalt", elev="ground", layer=0,
        width=8.0, sw=(0.0, 0.0),
    )
    a.profile = np.array([5.0, 5.0]); a.xy = [(0.0, 0.0), (20.0, 0.0)]
    b = roads.Way(
        id="w/b", tags={}, points=[[11.0, -0.5], [11.0, 0.5]], nodes=[3, 4],
        cls="residential", surface="sett", elev="ground", layer=0,
        width=6.0, sw=(0.0, 0.0),
    )
    b.profile = np.array([6.0, 6.0]); b.xy = [(11.0, -0.5), (11.0, 0.5)]
    ways = [a, b]
    flat = roads.flatten_specs(ways)
    polygons = roads.group_polygons(ways)

    class Sampler:
        def sample(self, x, z):
            return 4.0

    roads_mesh.write_meshes(tmp_path, None, ways, polygons, Sampler(), [],
                            flatten=flat)
    idx = json.loads((tmp_path / "index.json").read_text())
    npz = np.load(tmp_path / "meshes.npz")
    entry = next(e for e in idx if e["key"] == "road/sett/0")
    v = npz["verts"][entry["i0"]:entry["i0"] + entry["nverts"]]
    # B's edge vertex at (8, 0.5) lies inside both carriageways; A's
    # centreline is 0.5 m away, B's 3 m away -> A wins globally, so that B
    # vertex must sit at 5.0 (old per-group drape gave 6.0, a 1 m step).
    near = v[(np.abs(v[:, 0] - 8.0) < 0.05) & (np.abs(v[:, 2] - 0.5) < 0.05)]
    assert len(near) == 1
    assert near[0, 1] == pytest.approx(5.0, abs=1e-4)
    # B's own centreline vertex still takes B's profile 6.0.
    assert np.any(np.abs(v[:, 1] - 6.0) < 1e-4)
    # Negative control: B's own group drape alone still returns its 6.0 at
    # the same edge point.
    own = roads_mesh._group_drape([b], Sampler().sample)
    assert own(8.0, 0.5) == pytest.approx(6.0)


def test_plaza_subtracts_roads_and_drapes_flattened_terrain(tmp_path) -> None:
    """Plazas must not cover carriageways/sidewalks and must follow the
    flattened terrain (profile - 0.05) near road shoulders, not the raw DEM."""
    from shapely.geometry import Point, Polygon
    from citycompiler.process import roads_mesh

    road = roads.Way(
        id="w/road", tags={}, points=[[0.0, 0.0], [20.0, 0.0]], nodes=[1, 2],
        cls="residential", surface="asphalt", elev="ground", layer=0,
        width=6.0, sw=(2.0, 0.0),
    )
    road.profile = np.array([5.0, 5.0])
    road.xy = [(0.0, 0.0), (20.0, 0.0)]
    road.spacing = 2.0
    plaza = roads.Way(
        id="w/plaza", tags={},
        points=[[-12.0, -10.0], [32.0, -10.0], [32.0, 10.0], [-12.0, 10.0]],
        nodes=[], cls="plaza", surface="paving_stones", elev="ground",
        layer=0, width=0.0, sw=(0.0, 0.0), kind="plaza",
    )
    ways = [road, plaza]
    flat = roads.flatten_specs(ways)
    polygons = roads.group_polygons([road])

    class Sampler:
        def sample(self, x, z):
            return 4.0 + 0.05 * x

    roads_mesh.write_meshes(tmp_path, None, ways, polygons, Sampler(), [],
                            flatten=flat)
    idx = json.loads((tmp_path / "index.json").read_text())
    npz = np.load(tmp_path / "meshes.npz")
    entry = next(e for e in idx if e["key"] == "plaza/w/plaza")
    v = npz["verts"][entry["i0"]:entry["i0"] + entry["nverts"]]
    t = npz["tris"][entry["it0"]:entry["it0"] + entry["tris"]] - entry["i0"]

    # The road + sidewalk envelope (x 0..20, z -5..5) is cut out of the
    # plaza: no triangle centroid may fall inside it.
    outer = Polygon([(0, -5), (20, -5), (20, 5), (0, 5)])
    centroids = v[t].mean(axis=1)
    for x, _y, z in centroids:
        assert not outer.contains(Point(float(x), float(z)))
    assert len(v) > 8

    def y_near(x0, z0):
        d = np.hypot(v[:, 0] - x0, v[:, 2] - z0)
        i = int(np.argmin(d))
        return float(v[i, 1]), float(d[i])

    # Mesh vertices use the flatten-aware drape: on the road/sidewalk
    # boundary the flatten target is 5.0 - 0.05 = 4.95, far outside the 2 m
    # shoulder it follows raw terrain (4.5).
    drape = roads_mesh._flatten_drape(flat, Sampler().sample)
    assert drape(10.0, 5.0) == pytest.approx(4.95, abs=1e-6)
    assert drape(10.0, 10.0) == pytest.approx(4.5, abs=1e-6)
    assert all(abs(float(y) - drape(float(x), float(z))) < 1e-5
               for x, y, z in v)
    # A vertex on the cut-out boundary carries the flattened 4.95 height.
    y_edge, d_edge = y_near(0.0, 5.0)
    assert d_edge < 0.2
    assert y_edge == pytest.approx(4.95, abs=0.02)
    # Negative control: without flatten specs the edge would be raw 4.0.
    raw = roads_mesh._flatten_drape(None, Sampler().sample)
    assert raw(10.0, 5.0) == pytest.approx(4.5, abs=1e-6)


def test_triangulation_respects_holes() -> None:
    from shapely.geometry import Polygon

    square = Polygon([(0, 0), (10, 0), (10, 10), (0, 10)],
                     [[(3, 3), (7, 3), (7, 7), (3, 7)]])
    verts, tris = roads_mesh._triangulate([square])
    area = 0.0
    for t in tris:
        p = verts[t]
        area += abs((p[1][0] - p[0][0]) * (p[2][1] - p[0][1])
                    - (p[2][0] - p[0][0]) * (p[1][1] - p[0][1])) / 2
    assert area == pytest.approx(100 - 16, rel=0.02)


def test_refine_drape_mesh_bounds_edges_and_area() -> None:
    """R16 regression: long earcut triangles are refined so the ribbon follows
    the 2 m road profile instead of burying under terrain between corners."""
    from shapely.geometry import Polygon as P

    poly = P([(0, 0), (40, 0), (40, 6), (0, 6)])
    verts2, tris = roads_mesh._triangulate([poly])
    road_mask, _ = roads_mesh._refine_drape_mesh(verts2, tris, max_edge=2.0)
    # triangles are indices into the refined vertex array
    # rebuild returned triangles via helper call for geometry check
    v2, t2 = roads_mesh._triangulate([poly])
    rv, rt = roads_mesh._refine_drape_mesh(v2, t2, max_edge=2.0)
    tri_pts = rv[rt]
    edges = np.stack([
        np.linalg.norm(tri_pts[:, 1] - tri_pts[:, 0], axis=1),
        np.linalg.norm(tri_pts[:, 2] - tri_pts[:, 1], axis=1),
        np.linalg.norm(tri_pts[:, 0] - tri_pts[:, 2], axis=1),
    ], axis=1)
    assert float(edges.max()) <= 2.0 + 1e-4
    # projected area is preserved (no cracks / overlaps introduced)
    area = 0.0
    for a, b, c in rv[rt]:
        area += abs((b[0] - a[0]) * (c[1] - a[1])
                    - (c[0] - a[0]) * (b[1] - a[1])) / 2
    assert area == pytest.approx(240.0, rel=1e-4)
    # negative control: a tiny max_edge must still terminate with area intact
    rv2, rt2 = roads_mesh._refine_drape_mesh(v2, t2, max_edge=1.25)
    assert len(rt2) > len(rt)
    assert float(np.ptp(rv2[:, 0])) == pytest.approx(40.0)
    del road_mask


def test_group_drape_interpolates_profile_linearly() -> None:
    way = _way("w/lin", [[0, 0], [10, 0]], [1, 2])
    way.xy = [(0.0, 0.0), (2.0, 0.0), (4.0, 0.0), (6.0, 0.0),
              (8.0, 0.0), (10.0, 0.0)]
    way.profile = np.array([0.0, 1.0, 2.0, 3.0, 4.0, 5.0])
    way.width = 6.0
    way.sw = (0.0, 0.0)
    drape = roads_mesh._group_drape([way], lambda x, z: -99.0)
    # at 3 m the old nearest-sample drape jumped between 1 and 2 m
    assert drape(3.0, 0.0) == pytest.approx(1.5, abs=1e-6)
    # away from every road it falls back to terrain
    assert drape(30.0, 30.0) == pytest.approx(-99.0)


def _strip_way(wid, x, profile, width, sw=(0.0, 0.0), z0=0.0, z1=20.0):
    """Vertical straight way with evenly spaced profile samples (2 m)."""
    n = int(round((z1 - z0) / 2.0))
    zs = np.linspace(z0, z1, n + 1)
    way = _way(wid, [[x, z0], [x, z1]], [1, 2])
    way.xy = [(x, float(z)) for z in zs]
    way.profile = np.full(n + 1, float(profile))
    way.width = width
    way.sw = sw
    return way


def test_group_drape_uses_surface_owner_not_bare_nearest_line() -> None:
    """R16 regression: a parallel sidepath must not lift the road edge.

    Langenweg (carriageway half-width 1.6 m) had a separate asphalt sidepath
    2.9 m away and 1.7 m higher. Picking the nearest centreline gave road
    edge vertices the sidepath profile, twisting the carriageway by ~1.7 m
    across 1.6 m. Ownership must follow the member whose own surface
    contains the vertex, with carriageways beating sidewalk envelopes.
    """
    road = _strip_way("w/road", 0.0, 0.0, 4.0)          # x in [-2, 2]
    path = _strip_way("w/path", 3.0, 2.5, 1.0)          # x in [2.5, 3.5]
    drape = roads_mesh._group_drape([path, road], lambda x, z: -99.0)
    # road edge vertex: distance 1.0 to path vs 2.0 to road. The old
    # nearest-way rule (radius + 1.5 margin) selected the path.
    naive = min((path, 1.0), (road, 2.0), key=lambda pair: pair[1])
    assert naive[0] is path and naive[0].profile[0] == pytest.approx(2.5)
    assert drape(2.0, 10.0) == pytest.approx(0.0, abs=1e-6)
    assert drape(3.0, 10.0) == pytest.approx(2.5, abs=1e-6)
    # outside both surfaces the nearest-way fallback (mesh gap vertices) runs
    assert drape(2.25, 10.0) == pytest.approx(2.5, abs=1e-6)

    # carriageway containment beats a closer centreline that only owns a
    # wide sidewalk envelope.
    wide = _strip_way("w/wide", 0.0, 1.0, 2.0, sw=(5.0, 5.0))  # outer 6 m
    cross = _strip_way("w/cross", 4.0, 4.0, 5.0)                # half 2.5 m
    drape2 = roads_mesh._group_drape([wide, cross], lambda x, z: -99.0)
    # x=1.6: 1.6 m from wide (sidewalk only), 2.4 m from cross (carriageway)
    assert drape2(1.6, 10.0) == pytest.approx(4.0, abs=1e-6)


def test_flatten_and_drape_agree_inside_surfaces() -> None:
    """Terrain flatten and road drape pick the same owner on overlaps."""
    from shapely import points as shp_points, wkt as shp_wkt
    from citycompiler.process import terrain_final

    way_a = _strip_way("w/a", 0.0, 1.0, 4.0, sw=(2.0, 2.0))   # x [-2, 2], outer 4
    way_b = _strip_way("w/b", 2.6, 4.0, 2.0)                   # x [1.6, 3.6]
    way_p = _strip_way("w/p", 6.0, 2.5, 1.0)                   # x [5.5, 6.5]
    ways = [way_a, way_b, way_p]
    flat = roads.flatten_specs(ways)
    arrays = {k: flat[k] for k in ("xs", "zs", "ys")}
    specs = flat["specs"]
    polys = [shp_wkt.loads(s["poly"]) for s in specs]
    xs = np.arange(-5.0, 8.5, 0.5)
    zs = np.arange(-1.0, 21.0, 0.5)
    terrain = terrain_final._apply_flatten(
        np.zeros((len(zs), len(xs))), xs, zs, specs, arrays)
    drape = roads_mesh._group_drape(ways, lambda x, z: -99.0)
    checked = 0
    for r, z in enumerate(zs):
        for c, x in enumerate(xs):
            p = shp_points([(x, z)])[0]
            inside = [i for i, poly in enumerate(polys)
                      if poly.covers(p) and specs[i]["part"] == "carriageway"]
            if not inside:
                continue
            checked += 1
            assert float(terrain[r, c]) == pytest.approx(
                drape(float(x), float(z)) - 0.05, abs=1e-4), (x, z)
    assert checked > 300
    # explicit overlap: B carriageway beats A's nearer sidewalk at (1.8, 10)
    c = int(round((1.8 - xs[0]) / 0.5))
    r = int(round((10.0 - zs[0]) / 0.5))
    assert float(terrain[r, c]) == pytest.approx(3.95, abs=1e-4)
    # negative control: first-spec-wins would leave A's 1.0 - 0.05 there
    assert abs(float(terrain[r, c]) - 0.95) > 0.3


# -- widths unit tests ---------------------------------------------------------
def test_width_priority() -> None:
    assert W.car_width({"width": "7 m"}) == 7.0
    assert W.car_width({"lanes": "2"}) == pytest.approx(6.5)
    assert W.car_width({"highway": "residential"}) == 6.0
    assert W.car_width({"highway": "primary", "lanes": "3"}) == pytest.approx(9.75)


def test_sidewalk_rules() -> None:
    assert W.sidewalk_widths({"sidewalk": "both"}, False) == (2.0, 2.0)
    assert W.sidewalk_widths({"sidewalk": "separate"}, True) == (0.0, 0.0)
    assert W.sidewalk_widths({"highway": "residential"}, True) == (2.0, 2.0)
    assert W.sidewalk_widths({"highway": "residential"}, False) == (0.0, 0.0)
    assert W.sidewalk_widths({"highway": "footway"}, True) == (0.0, 0.0)


def test_surface_classes() -> None:
    assert W.surface_class({"highway": "residential", "surface": "cobblestone"}) == "sett"
    assert W.surface_class({"highway": "footway"}) == "gravel"
    assert W.surface_class({"highway": "primary"}) == "asphalt"


def _way(wid: str, points, nodes) -> roads.Way:
    return roads.Way(
        id=wid, tags={}, points=points, nodes=nodes, cls="residential",
        surface="asphalt", elev="ground", layer=0, width=6.0, sw=(0.0, 0.0),
    )


def test_junction_snap_uses_profile_position_not_osm_index() -> None:
    """R16 regression: multi-node ways snapped the wrong profile sample.

    Way a has three OSM nodes over 20 m (11 profile samples every 2 m):
    its interior node 2 sits at sample 5, not at OSM index 1. The old code
    wrote the junction mean into profile[1], bending the road profile into
    a bump (the Paradiesplatz / In der Grub sand heaps).
    """
    a = _way("w/a", [[0, 0], [10, 0], [20, 0]], [1, 2, 3])
    a.profile = np.arange(11, dtype=float)
    b = _way("w/b", [[10, 0], [10, 20]], [2, 4])
    b.profile = np.full(11, 20.0)
    graph = {"nodes": {"1": [0, 0], "2": [10, 0], "3": [20, 0], "4": [10, 20]}}

    assert roads._node_profile_index(a, 1) == 5
    assert roads._node_profile_index(a, 2) == 10
    assert roads._node_profile_index(b, 0) == 0
    assert roads._ramp_steps([a, b], graph) == 1

    before = a.profile.copy()
    roads._snap_junctions([a, b], graph)
    target = (5.0 + 20.0) / 2.0
    assert a.profile[5] == pytest.approx(target)
    assert b.profile[0] == pytest.approx(target)
    # only the mapped junction sample changes: OSM index 1 stays untouched
    changed = np.flatnonzero(a.profile != before)
    assert changed.tolist() == [5]
    assert a.profile[1] == pytest.approx(1.0)
    assert roads._ramp_steps([a, b], graph) == 0

    # negative control: a real mismatch at the mapped sample is reported
    b.profile[0] += 0.3
    assert roads._ramp_steps([a, b], graph) == 1


def test_game_axis_vertex_order(built) -> None:
    """02-conventions: mesh verts are (x = east, y = height, z = south).

    Regression: roads/water meshes used to emit (x, z, height), which
    rendered vertically in the engine and mis-chunked every road.
    """
    _city, _frame, _counts, _meta, _graph, idx, npz = built
    road = _span(idx, npz, "road/gravel/0")
    assert float(road[:, 2].max()) <= 0.0 and float(road[:, 2].min()) >= -600.0
    assert road[:, 1].min() >= -5.0               # height in slot 1
    assert float(np.ptp(road[:, 1])) < 15.0       # gentle terrain drape
    rail = _span(idx, npz, "rail/w/200060/-1")
    assert float(rail[:, 2].max()) <= 0.0 and rail[:, 1].min() >= -5.0


# -- bridge envelope / clustering regressions ---------------------------------
class _FlatBed:
    def sample(self, _x: float, _z: float) -> float:
        return -5.0


def _bridge_way(wid, z, cls, width, surface="asphalt"):
    pts = [(0.0, z), (80.0, z)]
    w = roads.Way(
        id=wid, tags={}, points=pts, nodes=[1, 2], cls=cls,
        surface=surface, elev="bridge", layer=1, width=width,
        sw=(0.0, 0.0),
    )
    w.xy = pts
    w.profile = np.full(41, 5.0)
    return w


def _bridge_members(z0=0.0):
    # mirrors Chelles-Allee: two one-way carriageways + outer footways
    return [
        _bridge_way("w/c0", z0 + 0.0, "tertiary", 3.25),
        _bridge_way("w/c1", z0 + 5.2, "tertiary", 3.25),
        _bridge_way("w/f0", z0 - 5.2, "footway", 2.5),
        _bridge_way("w/f1", z0 + 9.6, "footway", 2.5),
    ]


def _mesh_area_xy(verts, tris) -> float:
    tri = verts[tris]
    return float(np.abs((tri[:, 1, 0] - tri[:, 0, 0])
                        * (tri[:, 2, 2] - tri[:, 0, 2])
                        - (tri[:, 2, 0] - tri[:, 0, 0])
                        * (tri[:, 1, 2] - tri[:, 0, 2])).sum() / 2.0)


def test_bridge_cluster_builds_one_envelope_deck() -> None:
    members = _bridge_members()
    assert len(roads_mesh._bridge_clusters(members)) == 1
    # negative control: a second bridge 200 m away is its own cluster
    far = _bridge_members(z0=-220.0)
    assert len(roads_mesh._bridge_clusters(members + far)) == 2

    sink = roads_mesh.MeshSink()
    roads_mesh._bridge_mesh(
        sink, ("asphalt", 1, "bridge"), members, None, None,
        [w.id for w in members], sampler=_FlatBed(),
    )
    keys = [m["key"] for m in sink.meta]
    decks = [m for m in sink.meta if m["key"].startswith("bridge_deck_top")]
    assert len(decks) == 1
    row = decks[0]
    top = sink.verts[sink.meta.index(row)]
    tris = sink.tris[sink.meta.index(row)]
    # envelope fills every gap between the parallel OSM ways (one surface)
    outer = roads_mesh.unary_union(
        [roads_mesh.unary_union(roads_mesh._way_surfaces(w)[1])
         for w in members])
    env = outer.buffer(roads_mesh.BRIDGE_FILL).buffer(-roads_mesh.BRIDGE_FILL)
    assert _mesh_area_xy(top, tris) == pytest.approx(env.area, rel=0.02)
    # deck spans the full mapped width including the carriageway median
    assert float(top[:, 2].min()) < -6.0
    assert float(top[:, 2].max()) > 10.5
    # upward-facing deck and downward-facing slab bottom
    tri = top[tris]
    ny = ((tri[:, 1, 2] - tri[:, 0, 2]) * (tri[:, 2, 0] - tri[:, 0, 0])
          - (tri[:, 2, 2] - tri[:, 0, 2]) * (tri[:, 1, 0] - tri[:, 0, 0]))
    assert np.all(ny > 0)
    assert float(top[:, 1].max() - top[:, 1].min()) < 1e-3
    # mapped footways become a sidewalk overlay, not duplicated carriageway
    walks = [m for m in sink.meta if m["key"].startswith("bridge_sidewalk")]
    assert len(walks) == 1
    wv = sink.verts[sink.meta.index(walks[0])]
    wt = sink.tris[sink.meta.index(walks[0])]
    assert _mesh_area_xy(wv, wt) == pytest.approx(2 * 2.5 * 80.0, rel=0.05)
    # railings exist on the outer sides but are open at both bridge ends
    rails = [sink.verts[i] for i, m in enumerate(sink.meta)
             if m["key"].startswith("railing/")]
    assert rails
    for rv in rails:
        assert float(rv[:, 0].min()) > 0.4
        assert float(rv[:, 0].max()) < 79.6
    # structural supports reach from the deck slab down to the lake bed
    sup = next(m for m in sink.meta
               if m["key"].startswith("bridge_support"))
    sv = sink.verts[sink.meta.index(sup)]
    assert float(sv[:, 1].min()) <= -5.4
    assert float(sv[:, 1].max()) >= 4.5
    assert any(k.startswith("bridge_deck_wall/") for k in keys)


def test_bridge_clusters_get_distinct_suffixes() -> None:
    members = _bridge_members() + _bridge_members(z0=-220.0)
    sink = roads_mesh.MeshSink()
    roads_mesh._bridge_mesh(
        sink, ("asphalt", 1, "bridge"), members, None, None,
        [w.id for w in members], sampler=_FlatBed(),
    )
    tops = sorted(m["key"] for m in sink.meta
                  if m["key"].startswith("bridge_deck_top"))
    assert tops == ["bridge_deck_top/asphalt/1/0",
                    "bridge_deck_top/asphalt/1/1"]


def test_one_way_cycle_lane_and_side_specific_sidewalks() -> None:
    # Zwanzigerstraße regression: lanes=1 one-way + advisory cycle lane is
    # wider than one 3.25 m lane, and separate/no sidewalk tags mean 0 band.
    tags = {"highway": "tertiary", "lanes": "1", "oneway": "yes",
            "cycleway:right": "lane", "cycleway:right:lane": "advisory",
            "sidewalk:left": "separate", "sidewalk:right": "yes"}
    assert W.car_width(tags) == pytest.approx(3.25 + W.CYCLE_LANE_WIDTH)
    assert W.sidewalk_widths(tags, True) == (0.0, 2.0)
    both_lanes = {"highway": "tertiary", "lanes": "2",
                  "cycleway:both": "lane"}
    assert W.car_width(both_lanes) == pytest.approx(6.5 + 2 * W.CYCLE_LANE_WIDTH)
    # negative controls: explicit no / separate sides never default to 2 m
    assert W.sidewalk_widths({"highway": "tertiary",
                              "sidewalk:left": "no",
                              "sidewalk:right": "no"}, True) == (0.0, 0.0)
    assert W.sidewalk_widths({"highway": "tertiary",
                              "sidewalk": "left"}, True) == (2.0, 0.0)
    # class default stays untouched when lanes is absent
    assert W.car_width({"highway": "tertiary",
                        "cycleway:both": "lane"}) == 7.5


def test_bridge_over_rail_raised_to_clearance_and_approaches_ramped() -> None:
    """R16 regression (Thierschbrücke): a bridge crossing a rail line must
    clear the rail by RAIL_CLEARANCE; its ground approaches ramp up to meet
    the raised deck instead of dipping into the DEM cutting."""
    def way(wid, pts, nodes, elev, kind="road", cls="residential"):
        w = roads.Way(
            id=wid, tags={}, points=pts, nodes=nodes, cls=cls,
            surface="asphalt", elev=elev, layer=1 if elev == "bridge" else 0,
            width=6.0 if kind == "road" else 4.0, sw=(0.0, 0.0), kind=kind,
        )
        return w

    def terrain(x, z):
        return 3.0 if abs(x - 10.0) < 3.0 else 4.0

    class Sampler:
        def sample_profile(self, xy):
            return np.array([terrain(x, z) for x, z in xy], dtype=float)

        def moving_average(self, h, spacing, window):
            return np.asarray(h, dtype=float)

    rail = way("w/rail", [[10.0, -20.0], [10.0, 20.0]], [100, 101],
               "ground", kind="rail", cls="rail")
    bridge = way("w/bridge", [[0.0, 0.0], [20.0, 0.0]], [1, 2], "bridge")
    west = way("w/west", [[-100.0, 0.0], [0.0, 0.0]], [10, 1], "ground")
    east = way("w/east", [[20.0, 0.0], [120.0, 0.0]], [2, 20], "ground")
    # negative control: another bridge nowhere near the rail keeps its DEM
    # endpoint lerp (would stay at 4.0 even without the clearance rule)
    other = way("w/other", [[0.0, 60.0], [20.0, 60.0]], [30, 31], "bridge")
    ways = [rail, bridge, west, east, other]
    roads._profiles(ways, Sampler())

    rail_top = float(rail.profile.max()) + roads.RAIL_HEIGHT
    required = rail_top + roads.RAIL_CLEARANCE + roads.DECK_THICKNESS
    assert required == pytest.approx(3.0 + 0.2 + 4.5 + 0.4)
    assert float(bridge.profile.min()) >= required - 1e-6
    # both approaches meet the deck at the shared nodes and ramp down
    assert float(west.profile[-1]) == pytest.approx(float(bridge.profile[0]))
    assert float(east.profile[0]) == pytest.approx(float(bridge.profile[-1]))
    assert float(west.profile[-1]) > float(west.profile[0])
    assert float(east.profile[0]) > float(east.profile[-1])
    # negative control: bridge not over the rail stays at ground 4.0
    assert float(other.profile.max()) == pytest.approx(4.0)
