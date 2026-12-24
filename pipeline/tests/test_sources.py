"""A1.3 source adapter tests: CityGML reader, DEM readers, licences, lock file."""

import hashlib
import json
from pathlib import Path

import pytest

from citycompiler import config
from citycompiler import cache as cache_mod
from citycompiler.sources import adapters, make_adapter
from citycompiler.sources.lod2_citygml import read_lod2
from citycompiler.sources.dem import (DemGeoTiff, DemXyz, CopernicusGlo30,
                                      read_esri_ascii, read_xyz)
from citycompiler.sources.state_de import (Dgm1DeBy, Dgm1DeHe, Dgm1DeNw,
                                           Lod2DeBy, Lod2DeHe, Lod2DeNw)

ROOT = Path(__file__).resolve().parents[2]
FIXTURE_GML = ROOT / "cities/_fixture/cache/manual/lod2/fixture_lod2.gml"
FIXTURE_DEM = ROOT / "cities/_fixture/cache/manual/dem/fixture_dem.tif"


def test_lod2_fixture_buildings() -> None:
    buildings = {b.gml_id: b for b in read_lod2(FIXTURE_GML)}
    assert sorted(buildings) == ["FIXTURE_LOD2_0001", "FIXTURE_LOD2_0002", "FIXTURE_LOD2_0003"]
    assert buildings["FIXTURE_LOD2_0001"].height_m == 32.0
    assert sum(len(b.polygons) for b in buildings.values()) == 24
    cafe = buildings["FIXTURE_LOD2_0003"]
    grounds = [p for p in cafe.polygons if len(p.outer) == 4 and p.inner]
    assert len(grounds) == 1 and len(grounds[0].inner) == 1  # courtyard hole
    tower = buildings["FIXTURE_LOD2_0001"]
    roof = [p for p in tower.polygons if all(c[2] == 132.0 for c in p.outer)]
    assert len(roof) == 1 and len(roof[0].outer) == 4  # flat top at 32 m above h0=100


def test_lod2_source_crs_coordinates() -> None:
    bakery = {b.gml_id: b for b in read_lod2(FIXTURE_GML)}["FIXTURE_LOD2_0002"]
    # ground ring starts at frame x=172, z=-142 -> E=500172, N=5300142 (h0=100)
    first = bakery.polygons[0].outer[0]
    assert (round(first[0]), round(first[1])) == (500172, 5300142)


def test_all_adapters_licence_nonempty() -> None:
    licence_params = {"licence": "CC0-1.0", "attribution": "own", "url": "own:x"}
    for adapter_id in adapters.ADAPTERS:
        params = licence_params if adapter_id.endswith(("_manual",)) or adapter_id == "dem_xyz" else {}
        info = make_adapter(adapter_id, params).licence()
        assert info.id and info.attribution and info.url, adapter_id


def test_manual_adapters_licence_from_params(tmp_path: Path) -> None:
    for adapter_id, kind in (("lod2_manual", "buildings3d"), ("dem_manual", "dem"),
                             ("dem_xyz", "dem")):
        adapter = make_adapter(adapter_id, {})
        with pytest.raises(config.ConfigError):
            adapter.licence()  # params missing -> refuse (R4)
        filled = make_adapter(adapter_id, {
            "folder": "x", "licence": "CC0-1.0", "attribution": "own", "url": "own:x"})
        assert filled.licence().id == "CC0-1.0"


def test_dem_manual_plan_and_fetch() -> None:
    adapter = DemGeoTiff({"folder": "cache/manual/dem", "licence": "CC0-1.0",
                          "attribution": "own", "url": "own:x"})
    city = config.load("_fixture")
    items = adapter.plan(city.dir)
    assert [i.name for i in items] == ["fixture_dem.tif"]
    paths = adapter.fetch(items, None)
    assert paths == [city.dir / "cache/manual/dem/fixture_dem.tif"]


def test_dem_manual_missing_folder_raises(tmp_path: Path) -> None:
    adapter = DemGeoTiff({"folder": "nope", "licence": "CC0-1.0",
                          "attribution": "own", "url": "own:x"})
    with pytest.raises(adapters.ManualDownloadNeeded):
        adapter.plan(tmp_path)


def test_lod2_manual_plan_lists_gml(tmp_path: Path) -> None:
    adapter = make_adapter("lod2_manual", {
        "folder": "lod2", "licence": "CC0-1.0", "attribution": "own", "url": "own:x"})
    (tmp_path / "lod2").mkdir()
    (tmp_path / "lod2" / "a.gml").write_text("<x/>")
    items = adapter.plan(tmp_path)
    assert [i.name for i in items] == ["a.gml"]


def test_esri_ascii_and_xyz_roundtrip(tmp_path: Path) -> None:
    path = tmp_path / "tile.asc"
    rows, cols, values = 3, 4, [10.0, 11.0, 12.0, 13.0, 14.0, 15.0,
                                16.0, 17.0, 18.0, 19.0, 20.0, 21.0]
    DemXyz.write = None
    with path.open("w") as fh:
        fh.write("ncols 4\nnrows 3\nxllcorner 500000\nyllcorner 5300000\n"
                 "cellsize 1\nnodata_value -9999\n")
        for r in range(rows):
            fh.write(" ".join(str(v) for v in values[r * cols:(r + 1) * cols]) + "\n")
    nrows, ncols, xll, yll, cell, vals = read_esri_ascii(path)
    assert (nrows, ncols, xll, yll, cell) == (3, 4, 500000, 5300000, 1)
    assert vals == values
    xyz = tmp_path / "points.xyz"
    xyz.write_text("500000 5300000 100.5\n500001 5300001 101.0\n")
    xs, ys, zs = read_xyz(xyz)
    assert (xs, ys, zs) == ([500000.0, 500001.0], [5300000.0, 5300001.0], [100.5, 101.0])


def test_copernicus_tile_plan() -> None:
    items = CopernicusGlo30({}).plan(Path("/tmp"), (47.8, 9.0, 47.9, 9.1))
    assert [i.name for i in items] == ["Copernicus_DSM_COG_10_N47_00_E009_00_DEM.tif"]
    assert items[0].url.endswith(".tif")


def test_state_adapters_manual_flow(tmp_path: Path) -> None:
    for cls in (Lod2DeBy, Lod2DeNw, Lod2DeHe, Dgm1DeBy, Dgm1DeNw, Dgm1DeHe):
        adapter = cls({})
        items = adapter.plan(tmp_path)
        assert items[0].manual and items[0].hint
        with pytest.raises(adapters.ManualDownloadNeeded):
            adapter.fetch(items, None)


def test_lock_file_written_with_sha256(tmp_path: Path) -> None:
    (tmp_path / "dem.tif").write_bytes(b"fake tif")
    lock = cache_mod.write_lock(tmp_path, "dem_manual", [
        cache_mod.LockedFile("dem.tif", "https://example.org/dem.tif", "2026-12-24",
                             cache_mod.sha256_of(tmp_path / "dem.tif"), "EPSG:25832",
                             "CC0-1.0", "own", True)])
    data = json.loads(lock.read_text())
    entry = data["dem_manual"][0]
    assert entry["sha256"] == hashlib.sha256(b"fake tif").hexdigest()
    assert entry["attribution"] == "own"


def test_fixture_city_yaml_licences() -> None:
    city = config.load("_fixture")
    for key in ("buildings", "terrain"):
        params = city["sources"][key]["params"]
        assert params["licence"] and params["attribution"] and params["url"], key
