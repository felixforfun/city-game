"""Validate the Python helpers against the shared test vectors (A0.5)."""

import json
from pathlib import Path

import pytest

from citycompiler.util import (
    chunk_of,
    fnv1a32,
    frame_from_utm,
    heading_to_yaw,
    mulberry32,
    seeded,
    utm_from_frame,
)

VECTORS = json.loads((Path(__file__).resolve().parents[2] / "tests" / "vectors.json").read_text(encoding="utf-8"))


def test_fnv1a32() -> None:
    for case in VECTORS["fnv1a32"]:
        assert fnv1a32(case["input"]) == case["output"]


def test_mulberry32() -> None:
    for case in VECTORS["mulberry32"]:
        rng = mulberry32(case["seed"])
        for value in case["values"]:
            assert rng() == pytest.approx(value, abs=1e-12)


def test_seeded() -> None:
    for case in VECTORS["seeded"]:
        rng = seeded(case["seed"], case["id"])
        for value in case["values"]:
            assert rng() == pytest.approx(value, abs=1e-12)


def test_heading_to_yaw() -> None:
    for case in VECTORS["headingToYaw"]:
        assert heading_to_yaw(case["input"]) == pytest.approx(case["output"], abs=1e-12)


def test_frame_from_utm_and_inverse() -> None:
    for case in VECTORS["frameFromUTM"]:
        frame = case["frame"]
        x, y, z = frame_from_utm(case["e"], case["n"], case["h"], frame)
        assert x == pytest.approx(case["x"], abs=1e-6)
        assert y == pytest.approx(case["y"], abs=1e-9)
        assert z == pytest.approx(case["z"], abs=1e-6)

        e, n, h = utm_from_frame(x, y, z, frame)
        assert e == pytest.approx(case["e"], abs=1e-5)
        assert n == pytest.approx(case["n"], abs=1e-5)
        assert h == pytest.approx(case["h"], abs=1e-9)


def test_chunk_of() -> None:
    for case in VECTORS["chunkOf"]:
        assert chunk_of(case["x"], case["z"], case["s"]) == case["id"]
