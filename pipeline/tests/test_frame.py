"""A1.1 frame checks: round-trip < 1 mm, chunk ids, shared vectors."""

import json
import math
from pathlib import Path

import pytest

from citycompiler.frame import Frame

ROOT = Path(__file__).resolve().parents[2]
FIXTURE_FRAME = {
    "crs": "EPSG:25832",
    "origin_e": 500000,
    "origin_n": 5300000,
    "h0": 100,
    "chunk_size_m": 250,
}


@pytest.fixture(scope="module")
def frame() -> Frame:
    return Frame(FIXTURE_FRAME)


def test_roundtrip_under_1mm(frame: Frame) -> None:
    for x, y, z in [(0.0, 0.0, 0.0), (123.456, -7.89, 432.1),
                    (-250.5, 12.0, -600.0), (600.0, -3.0, 601.25)]:
        e, n, h = frame.from_frame(x, y, z)
        rx, ry, rz = frame.to_frame(e, n, h)
        assert abs(rx - x) < 1e-3
        assert abs(ry - y) < 1e-3
        assert abs(rz - z) < 1e-3


def test_to_frame_game_axes(frame: Frame) -> None:
    x, y, z = frame.to_frame(500100.0, 5299900.0, 103.5)
    assert math.isclose(x, 100.0)
    assert math.isclose(y, 3.5)
    assert math.isclose(z, 100.0)  # 100 m south of origin -> +z


def test_chunk_of(frame: Frame) -> None:
    assert frame.chunk_of(-0.1, 0) == "c_-1_0"
    assert frame.chunk_of(0, 0) == "c_0_0"
    assert frame.chunk_of(249.9, -250.1) == "c_0_-2"
    assert frame.chunk_of(250, -250) == "c_1_-1"


def test_chunk_bounds_and_chunks_for(frame: Frame) -> None:
    from shapely.geometry import Polygon

    assert frame.chunk_bounds(2, -3) == (500.0, -750.0, 750.0, -500.0)
    poly = Polygon([(240, -240), (260, -240), (260, -260), (240, -260)])
    ids = frame.chunks_for(poly)
    assert set(ids) == {"c_0_-1", "c_1_-1", "c_0_-2", "c_1_-2"}
    small = Polygon([(10, -10), (20, -10), (20, -20), (10, -20)])
    assert frame.chunks_for(small) == ["c_0_-1"]


def test_ll_roundtrip(frame: Frame) -> None:
    x, z = frame.ll_to_frame(47.855, 9.003)
    lat, lon = frame.frame_to_ll(x, z)
    assert abs(lat - 47.855) < 1e-7
    assert abs(lon - 9.003) < 1e-7


def _load_vectors() -> dict:
    return json.loads((ROOT / "tests" / "vectors.json").read_text(encoding="utf-8"))


def test_shared_frame_vectors() -> None:
    vectors = _load_vectors()
    for case in vectors["frameFromUTM"]:
        f = Frame({**FIXTURE_FRAME, **case["frame"]})
        x, y, z = f.to_frame(case["e"], case["n"], case["h"])
        assert math.isclose(x, case["x"], abs_tol=1e-9), case
        assert math.isclose(y, case["y"], abs_tol=1e-9), case
        assert math.isclose(z, case["z"], abs_tol=1e-9), case


def test_shared_chunk_vectors() -> None:
    vectors = _load_vectors()
    for case in vectors["chunkOf"]:
        f = Frame({**FIXTURE_FRAME, "chunk_size_m": case["s"]})
        assert f.chunk_of(case["x"], case["z"]) == case["id"], case
