"""A1.4 terrain_raw stage tests (fixture DEM)."""

import json
import time
from pathlib import Path

import numpy as np
import pytest

from citycompiler import config
from citycompiler.frame import Frame
from citycompiler.process import terrain_raw
from citycompiler.util import geotiff

ROOT = Path(__file__).resolve().parents[2]
WORK = Path("/tmp/opencode/build-test")


@pytest.fixture(scope="module")
def area():
    from shapely.geometry import box

    return config.Area("box:t", box(0, -600, 600, 0), 250, 2500)


@pytest.fixture(scope="module")
def city():
    return config.load("_fixture")


@pytest.fixture(scope="module")
def chunks(city, area):
    return {p.stem: np.load(p) for p in terrain_raw.run_terrain_raw(city, area, WORK)}


def test_chunks_written_with_coverage(chunks, city) -> None:
    assert len(chunks) >= 12  # 600 m DEM -> 3x4 chunks plus the 1 m slivers
    steps = json.loads((WORK / "terrain_raw" / "steps.json").read_text())
    chunk_size = Frame(city["frame"]).chunk_size
    for name, a in chunks.items():
        n = int(round(chunk_size / steps[name])) + 1
        assert a.shape == (n, n), name
        assert not np.isnan(a).any(), name


def test_heights_match_dem(chunks) -> None:
    grid = geotiff.read(ROOT / "cities/_fixture/cache/manual/dem/fixture_dem.tif")
    a = chunks["c_1_-2"]  # x 250..500, z -500..-250
    assert float(a[30, 230]) == pytest.approx(12.0, abs=0.05)  # hill top (480, -470)
    # interior spot vs the DEM directly (y = H - h0); local row 200/col 50 is
    # frame (300, -300) -> E=500300, N=5300300
    y = terrain_raw._bilinear_at(grid, 500000 + 300.0, 5300000 + 300.0) - 100.0
    assert float(a[200, 50]) == pytest.approx(float(y), abs=0.01)


def test_shared_borders_match(chunks) -> None:
    assert np.array_equal(chunks["c_0_-1"][:, -1], chunks["c_1_-1"][:, 0])   # x = 250
    assert np.array_equal(chunks["c_0_-2"][-1, :], chunks["c_0_-1"][0, :])   # z = -250


def test_stage_skips_on_unchanged_inputs(city, area) -> None:
    out = terrain_raw.run_terrain_raw(city, area, WORK)
    mtimes = {p: p.stat().st_mtime_ns for p in out}
    time.sleep(0.01)
    out2 = terrain_raw.run_terrain_raw(city, area, WORK)
    assert {p: p.stat().st_mtime_ns for p in out2} == mtimes  # nothing rewritten


def test_fill_nodata() -> None:
    a = np.array([[1.0, np.nan, 3.0],
                  [np.nan, np.nan, np.nan],
                  [7.0, np.nan, 9.0]])
    filled = terrain_raw.fill_nodata(a)
    assert not np.isnan(filled).any()
    assert 1.0 <= filled[0, 1] <= 3.0
    assert 1.0 <= filled[1, 1] <= 9.0


def test_gaussian_smooth_keeps_flat() -> None:
    flat = np.full((10, 10), 5.0)
    assert np.allclose(terrain_raw.gaussian_smooth(flat, 1.0), 5.0)


def test_mosaic_first_tile_wins() -> None:
    g1 = geotiff.DemGrid(25832, 0.0, 10.0, 1.0, 2, 2, [1.0, 2.0, 3.0, 4.0])
    g2 = geotiff.DemGrid(25832, 1.0, 10.0, 1.0, 2, 2, [99.0, 99.0, 99.0, 99.0])
    merged = terrain_raw.mosaic.__wrapped__ if hasattr(terrain_raw.mosaic, "__wrapped__") else None
    # call the merge path directly via the module-level function
    import citycompiler.util.geotiff as gt

    orig = gt.read
    gt.read = lambda p: {Path("a.tif"): g1, Path("b.tif"): g2}[Path(p)]
    try:
        out = terrain_raw.mosaic([Path("a.tif"), Path("b.tif")])
    finally:
        gt.read = orig
    assert (out.rows, out.cols) == (2, 3)
    vals = np.asarray(out.values).reshape(2, 3)
    assert vals[0, 0] == 1.0 and vals[0, 2] == 99.0  # overlap: first tile wins
