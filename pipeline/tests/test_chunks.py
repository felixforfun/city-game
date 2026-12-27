"""A1.12 chunk export and manifest tests against the fixture city."""

import json
from pathlib import Path

import numpy as np
import pytest
from pygltflib import GLTF2
from shapely.geometry import box

from citycompiler import config
from citycompiler.process import chunks as chunks_mod

BUILD = Path(__file__).resolve().parents[2] / "cities" / "_fixture" / "build"


@pytest.fixture(scope="module")
def built():
    city = config.load("_fixture")
    area = config.resolve_area(city, "box:test")
    qa = chunks_mod.run_chunks(city, area, BUILD / "work")
    manifest = json.loads((BUILD / "manifest.json").read_text())
    return city, qa, manifest


def _glb(rel: str) -> GLTF2:
    return GLTF2().load(str(BUILD / rel))


def test_manifest_shape(built) -> None:
    _city, qa, m = built
    assert m["city"] == "_fixture"
    assert m["chunkSize"] == 250
    assert m["frame"] == {"crs": "EPSG:25832", "origin": [500000, 5300000],
                          "h0": 100}
    assert m["roadGraph"] == "roads.graph.json"
    assert len(m["chunks"]) == 16                  # every chunk in the area
    assert {c["id"] for c in m["chunks"]} == {
        f"c_{ix}_{iz}" for ix in (-1, 0, 1, 2) for iz in (-1, 0, -2, -3)}
    for c in m["chunks"]:
        assert c["tier"] == "hero"
        for key, rel in c["files"].items():
            assert (BUILD / rel).is_file(), (c["id"], key)
            assert rel.startswith(f"chunks/{c['id']}/")
        assert c["bytes"] == sum((BUILD / rel).stat().st_size
                                 for rel in c["files"].values())


def test_l0_attributes_and_mesh_names(built) -> None:
    _city, _qa, m = built
    g = _glb("chunks/c_0_-1/l0.glb")
    names = [mesh.name for mesh in g.meshes]
    assert "walls" in names and "roofs" in names
    prim = g.meshes[0].primitives[0]
    attrs = {k: v for k, v in prim.attributes.__dict__.items() if v is not None}
    assert set(attrs) == {"POSITION", "NORMAL", "TEXCOORD_0", "TEXCOORD_1",
                          "COLOR_0", "_STYLE", "_BID"}
    acc = g.accessors[attrs["POSITION"]]
    assert acc.min is not None and acc.max is not None
    assert acc.min[1] >= -3.0                      # below any terrain base


def test_l2_prisms_no_uvs(built) -> None:
    _city, _qa, m = built
    g = _glb("chunks/c_0_-1/l2.glb")
    assert [mesh.name for mesh in g.meshes] == ["walls"]
    prim = g.meshes[0].primitives[0]
    attrs = {k: v for k, v in prim.attributes.__dict__.items() if v is not None}
    assert set(attrs) == {"POSITION", "NORMAL", "COLOR_0", "_STYLE", "_BID"}


def test_empty_chunk_l2_is_valid_empty_glb(built) -> None:
    _city, _qa, m = built
    corner = next(c for c in m["chunks"] if c["id"] == "c_-1_-3")
    g = _glb(corner["files"]["l2"])
    assert g.meshes == []


def test_triangle_accounting(built) -> None:
    """Everything built upstream is shipped: roads, l0 and l2 buildings."""
    _city, _qa, m = built
    roads_idx = json.loads((BUILD / "work/roads/index.json").read_text())
    want_road = sum(e["tris"] for e in roads_idx)
    seen_road = seen_l0 = seen_l2 = 0
    for c in m["chunks"]:
        gl = _glb(c["files"]["l0"])
        for mesh in gl.meshes:
            n = sum(gl.accessors[pr.indices].count for pr in mesh.primitives)
            if mesh.name in ("roads", "road_markings", "sidewalks", "plazas",
                             "bridges", "rail", "piers"):
                seen_road += n // 3
            else:
                seen_l0 += n // 3
        g2 = _glb(c["files"]["l2"])
        for mesh in g2.meshes:
            seen_l2 += sum(g2.accessors[pr.indices].count
                           for pr in mesh.primitives) // 3
    assert seen_road == want_road
    def rendered_l0(path):
        data = np.load(BUILD / "work/buildings" / path)
        tris = data["tris0"]
        kinds = data["kind0"]
        # Ground caps (kind 0) are intentionally not rendered in chunk GLBs.
        return int((kinds[tris[:, 0]] != 0.0).sum())

    npz_l0 = rendered_l0("buildings.npz") + rendered_l0("buildings_osm.npz")
    npz_l2 = (len(np.load(BUILD / "work/buildings/buildings.npz")["tris2"])
              + len(np.load(BUILD / "work/buildings/buildings_osm.npz")["tris2"]))
    assert seen_l0 == npz_l0
    assert seen_l2 == npz_l2


def test_props_json_format(built) -> None:
    _city, _qa, m = built
    props = json.loads((BUILD / "chunks/c_0_-2/props.json").read_text())
    inst = props["instances"]
    assert "tree" in inst and len(inst["tree"]) >= 10
    for entry in inst["tree"]:
        assert len(entry) == 6
        x, y, z, heading, scale, variant = entry
        assert -3.0 < y < 40.0
        assert 0.0 <= heading < 360.0
        assert scale == 1.0
        assert isinstance(variant, int) and 0 <= variant <= 7
    # every prop lands in its own chunk: x/z within c_0_-2 (0..250, -500..-250)
    assert all(0 <= x < 250 and -500 <= z < -250
               for x, _y, z, _h, _s, _v in inst["tree"])


def test_road_mesh_name_mapping(built) -> None:
    _city, _qa, m = built
    names = set()
    for c in m["chunks"]:
        names |= {mesh.name for mesh in _glb(c["files"]["l0"]).meshes}
    assert {"roads", "road_markings", "sidewalks", "plazas", "bridges",
            "rail", "piers"} <= names
    assert "railing" not in names and "bridge_deck" not in names


def test_water_and_large_in_manifest(built) -> None:
    _city, _qa, m = built
    by_id = {w["id"]: w for w in m["water"]}
    assert set(by_id) == {"w/200040", "w/200041"}
    assert by_id["w/200040"]["level"] == pytest.approx(2.0)
    assert (BUILD / by_id["w/200040"]["mesh"]).is_file()
    # fixture has no multi-chunk buildings
    assert m["large"] == []


def test_large_filtered_to_area_with_bbox() -> None:
    """Slice builds must list only multi-chunk buildings in the area and
    keep their bbox (missing bbox collapsed every entry to (0, 0) in the
    engine streamer, starving chunk loads)."""
    from citycompiler.config import Area
    small = Area("test", box(0, 0, 100, 100), 100, 100)
    inside = {"bid": 1, "bbox": [10, 10, 40, 40]}
    crossing = {"bid": 2, "bbox": [-20, 50, 30, 60]}
    outside = {"bid": 3, "bbox": [500, 500, 520, 520]}
    kept = chunks_mod.large_in_area([inside, crossing, outside], small)
    assert [e["bid"] for e in kept] == [1, 2]   # negative control: 3 excluded


def test_stale_large_glbs_pruned(tmp_path) -> None:
    """Chunk rebuilds remove old large-building GLBs (e.g. replaced landmarks)."""
    root = tmp_path / "large"
    root.mkdir()
    for name in ("b_1_l0.glb", "b_1_l2.glb", "b_2_l0.glb", "b_2_l2.glb"):
        (root / name).write_bytes(b"x")
    chunks_mod._prune_stale_large(
        tmp_path, {"large/b_1_l0.glb", "large/b_1_l2.glb"})
    assert sorted(p.name for p in root.iterdir()) == ["b_1_l0.glb", "b_1_l2.glb"]


def test_stale_chunk_dirs_pruned(tmp_path) -> None:
    """Old chunk dirs outside the current area must not survive a rebuild.

    Their stale terrain.bin made QA report a false 0.05 m seam step against
    the rebuilt neighbour (Lindau c_0_-5 vs c_-1_-5).
    """
    root = tmp_path / "chunks"
    for cid in ("c_0_-5", "c_-1_-5", "c_0_0"):
        (root / cid).mkdir(parents=True)
        (root / cid / "terrain.bin").write_bytes(b"stale")
    chunks_mod._prune_stale_chunks(root, {"c_-1_-5", "c_0_0"})
    assert sorted(p.name for p in root.iterdir()) == ["c_-1_-5", "c_0_0"]


def test_size_report_and_licence(built) -> None:
    _city, qa, m = built
    assert qa["chunks"] == 16
    assert qa["total_bytes"] == sum(c["bytes"] for c in m["chunks"])
    assert qa["largest"]["bytes"] == max(c["bytes"] for c in m["chunks"])
    assert qa["gltf_optimized"] is False    # gltf-transform not installed
    licence = (BUILD / "LICENSE-DATA.txt").read_text()
    assert "ODbL" in licence
    assert "OpenStreetMap contributors" in licence
    assert "CC0-1.0" in licence             # fixture DEM / LoD2 sources


def test_deterministic(built) -> None:
    city, _qa, _m = built
    area = config.resolve_area(city, "box:test")
    chunks_mod.run_chunks(city, area, BUILD / "work")
    again = json.loads((BUILD / "manifest.json").read_text())
    _city, _qa2, first = built
    assert again["chunks"] == first["chunks"]


def test_semantic_split_keeps_steep_roofs_out_of_walls() -> None:
    """Steep roofs (|ny| < 0.5) must follow semantic kind, not normal sign."""
    tris = np.array([[0, 1, 2], [3, 4, 5], [6, 7, 8]], dtype=np.int64)
    # vertex 0 of each tri: wall=1, roof=2, ground=0 (taken from tri[0])
    kinds = np.array([1.0, 1.0, 1.0, 2.0, 2.0, 2.0, 0.0, 0.0, 0.0], dtype=np.float32)
    # steep roof has ny=0.2; old |ny|<0.5 heuristic put it in walls
    normals = np.zeros((9, 3), dtype=np.float32)
    normals[0, 1] = 0.0
    normals[3, 1] = 0.2
    normals[6, 1] = -1.0
    walls, roofs = chunks_mod.split_surface_tris(tris, kinds, normals)
    assert walls.tolist() == [[0, 1, 2]]
    assert roofs.tolist() == [[3, 4, 5]]          # ground cap [6,7,8] dropped
    # legacy fallback (no kind0): upward faces -> roofs, downward/vertical -> walls
    walls_old, roofs_old = chunks_mod.split_surface_tris(tris, None, normals)
    assert roofs_old.tolist() == [[3, 4, 5]]
    assert walls_old.tolist() == [[0, 1, 2], [6, 7, 8]]


def test_chunks_preserves_minimap_manifest_block(built) -> None:
    """Chunk rebuilds must keep the minimap block written by the minimap stage."""
    city, _qa, _m = built
    area = config.resolve_area(city, "box:test")
    manifest_p = BUILD / "manifest.json"
    before = json.loads(manifest_p.read_text())
    marker = {"tiles": "minimap/{z}/{x}_{y}.webp", "zooms": [0, 1],
              "metersPerPixel": [4.0, 2.0]}
    before["minimap"] = marker
    manifest_p.write_text(json.dumps(before))
    try:
        chunks_mod.run_chunks(city, area, BUILD / "work")
        after = json.loads(manifest_p.read_text())
        assert after["minimap"] == marker
    finally:
        # leave the fixture manifest as the build test expects it
        chunks_mod.run_chunks(city, area, BUILD / "work")
