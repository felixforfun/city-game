"""LZW GeoTIFF support (R-13: real Bavarian DGM1 tiles are LZW float32).

Uses the committed real DGM1 tiles (cities/lindau/cache/manual, 1 km tiles,
~3 MB): the primary check is our decoder vs Pillow's independent decoder on
the same bytes. Skipped when the tiles are absent (e.g. fresh partial clone).
"""

from __future__ import annotations

import struct
import tempfile
from pathlib import Path

import numpy as np
import pytest

from citycompiler.util import geotiff

Image = pytest.importorskip("PIL.Image")

DGM_DIR = Path(__file__).parent.parent.parent / "cities" / "lindau" / "cache" \
    / "manual" / "dgm1_de_by"
TILES = sorted(DGM_DIR.glob("*.tif"))


def test_lzw_dgm1_matches_pillow() -> None:
    if not TILES:
        pytest.skip("committed DGM1 tiles not present")
    for path in TILES:
        grid = geotiff.read(path)
        values = np.array(grid.values, dtype=np.float32)
        ref = np.array(Image.open(path), dtype=np.float32).ravel()
        assert values.shape == ref.shape, path
        assert np.allclose(values, ref, atol=1e-3), \
            f"{path}: maxdiff {np.abs(values - ref).max()}"
        assert grid.step == 1.0, path


def test_lzw_truncated_stream_fails_loudly() -> None:
    """Cut a real tile short: decode must raise, not return zeros/garbage."""
    if not TILES:
        pytest.skip("committed DGM1 tiles not present")
    data = TILES[0].read_bytes()
    broken = Path(tempfile.mkdtemp()) / "broken.tif"
    broken.write_bytes(data[: len(data) * 3 // 5])
    with pytest.raises((ValueError, struct.error)):
        geotiff.read(broken)
