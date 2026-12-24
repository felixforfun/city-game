"""A1.9 ground class tests against the fixture city."""

import json
from pathlib import Path

import numpy as np
import pytest
from PIL import Image
from shapely.geometry import box as shp_box

from citycompiler import config
from citycompiler.process import ground

BUILD = Path(__file__).resolve().parents[2] / "cities" / "_fixture" / "build"


@pytest.fixture(scope="module")
def built():
    city = config.load("_fixture")
    area = config.Area("box:test", shp_box(0, -600, 600, 0), 250, 2500)
    qa = ground.run_ground(city, area, BUILD / "work")
    return city, qa


def test_chunk_png_format(built) -> None:
    _city, _qa = built
    d = BUILD / "chunks" / "c_0_-1"
    img = Image.open(d / "ground.png")
    meta = json.loads((d / "meta.json").read_text())
    assert img.mode == "L"
    assert img.size == (meta["ground"]["n"], meta["ground"]["n"])
    assert meta["ground"]["step"] == pytest.approx(1.0)
    assert np.asarray(img).max() <= 12


def test_fixture_classes(built) -> None:
    """Card check: park -> 1, pond -> 9, square -> 7."""
    _city, qa = built
    assert qa["chunks"] == 16
    hist = qa["classes"]
    assert "1" in hist and hist["1"] > 0          # park
    assert "9" in hist and hist["9"] > 0          # water bed
    assert "7" in hist and hist["7"] > 0          # plaza
    assert hist.get("12", 0) == 0                 # no pitches in the fixture


def _class_at(x: float, z: float) -> int:
    step = 1.0
    ix, iz = int(x // 250), int(z // 250)
    grid = np.asarray(Image.open(
        BUILD / "chunks" / f"c_{ix}_{iz}" / "ground.png"))
    return int(grid[int((z - iz * 250) / step), int((x - ix * 250) / step)])


def test_park_pond_plaza_points(built) -> None:
    _city, _qa = built
    assert _class_at(90, -500) == 1               # inside Fixturepark
    assert _class_at(360, -400) == 9              # pond centre (lakebed)
    assert _class_at(240, -230) == 7              # Marktplatz (off the boundary)
    assert _class_at(60, -220) == 0               # bare soil elsewhere


def test_priority_overlap(built) -> None:
    """Card priority: plaza > pitch > water bed > park > forest > farmland."""
    xs = np.arange(0.5, 10, 1.0)
    zs = np.arange(0.5, 10, 1.0)
    gx, gz = np.meshgrid(xs, zs)
    park = shp_box(0, 0, 10, 10)
    plaza = shp_box(5, 0, 15, 10)
    grid = ground._paint([(1, park), (7, plaza)], gx.ravel(), gz.ravel())
    grid = grid.reshape(len(zs), len(xs))
    assert grid[0, 0] == 1                        # park only
    assert grid[0, -1] == 7                       # plaza wins in the overlap
    assert ground.classify({"leisure": "pitch"}) == 12
    assert ground.classify({"leisure": "park"}) == 1
