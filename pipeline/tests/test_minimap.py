"""A1.13 minimap tile tests against the fixture city."""

import json
from pathlib import Path

import pytest
from PIL import Image
from shapely.geometry import box

from citycompiler import config
from citycompiler.process import minimap as mm

BUILD = Path(__file__).resolve().parents[2] / "cities" / "_fixture" / "build"


@pytest.fixture(scope="module")
def built():
    city = config.load("_fixture")
    area = config.resolve_area(city, "box:test")
    qa = mm.run_minimap(city, area, BUILD / "work")
    return city, area, qa


def _tile(zoom: int, x: float, z: float) -> tuple[Image.Image, int, int]:
    mpp = mm.MPP[zoom]
    tw = mm.TILE_PX * mpp
    tx, ty = int(x // tw), int(z // tw)
    img = Image.open(BUILD / "minimap" / str(zoom) / f"{tx}_{ty}.webp")
    return img.convert("RGB"), tx, ty


def _pixel(zoom: int, x: float, z: float) -> tuple[int, int, int]:
    img, tx, ty = _tile(zoom, x, z)
    mpp = mm.MPP[zoom]
    tw = mm.TILE_PX * mpp
    return img.getpixel((int((x - tx * tw) / mpp), int((z - ty * tw) / mpp)))


def _close(got, want, tol=8) -> bool:
    return all(abs(a - b) <= tol for a, b in zip(got, want))


def test_tiles_exist_and_format(built) -> None:
    _city, _area, qa = built
    assert qa["per_zoom"] == {0: 4, 1: 9, 2: 16, 3: 49}
    n = 0
    for zoom in mm.ZOOMS:
        zdir = BUILD / "minimap" / str(zoom)
        files = list(zdir.glob("*.webp"))
        assert len(files) == qa["per_zoom"][zoom]
        for f in files:
            img = Image.open(f)
            assert img.size == (256, 256)
            assert img.format == "WEBP"
            n += 1
    assert n == qa["tiles"]


def test_coverage(built) -> None:
    """Tiles cover the hero area + surrounding ring (card check)."""
    city, area, qa = built
    want = area.surrounding.bounds
    mpp = mm.MPP[0]
    tw = mm.TILE_PX * mpp
    tiles = sorted(p.stem.split("_") for p in
                   (BUILD / "minimap/0").glob("*.webp"))
    txs = [int(a) for a, _b in tiles]
    tys = [int(b) for _a, b in tiles]
    have = (min(txs) * tw, min(tys) * tw,
            (max(txs) + 1) * tw, (max(tys) + 1) * tw)
    assert all(have[i] <= want[i] for i in (0, 1))
    assert all(have[i] >= want[i] for i in (2, 3))
    assert qa["coverage_bounds"] == [round(v, 1) for v in want]


def test_layer_colours(built) -> None:
    _city, _area, _qa = built
    style = json.loads(mm.STYLE_PATH.read_text())
    # pond centre -> water
    assert _close(_pixel(3, 360, -400), _rgb(style["water"]["fill"]))
    # park interior off the paths -> parks
    assert _close(_pixel(3, 60, -480), _rgb(style["parks"]["fill"]))
    # Nordallee (primary) -> roads.by_class
    assert _close(_pixel(2, 400, -300), _rgb(style["roads"]["primary"]["stroke"]))
    # Westgasse (residential)
    assert _close(_pixel(3, 150, -200), _rgb(style["roads"]["residential"]["stroke"]))
    # building w/200082 interior -> buildings fill
    assert _close(_pixel(3, 37, -369), _rgb(style["buildings"]["fill"]))
    # background far corner (no content)
    assert _close(_pixel(0, -90, 90), _rgb(style["background"]))


def _rgb(hexstr: str) -> tuple[int, int, int]:
    return tuple(int(hexstr[i:i + 2], 16) for i in (1, 3, 5))


def test_manifest_updated(built) -> None:
    _city, _area, _qa = built
    m = json.loads((BUILD / "manifest.json").read_text())
    assert m["minimap"] == {"tiles": "minimap/{z}/{x}_{y}.webp",
                            "zooms": [0, 1, 2, 3],
                            "metersPerPixel": [4.0, 2.0, 1.0, 0.5]}


def test_deterministic(built) -> None:
    city, area, qa = built
    again = mm.run_minimap(city, area, BUILD / "work")
    assert again == qa
