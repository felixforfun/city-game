"""Minimal GeoTIFF reader for single-band float32 DEMs (A1.1).

Supports uncompressed little-endian rasters with ModelPixelScale +
ModelTiepoint georeferencing (what our DEM sources produce). Enough for
`scout --step frame` (extent + median) and later terrain staging.
"""

from __future__ import annotations

import math
import struct
from pathlib import Path

TYPE_BYTES = {1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 6: 1, 7: 1, 8: 2, 9: 4, 10: 8, 11: 4, 12: 8}
TYPE_FMT = {1: "b", 2: "c", 3: "H", 4: "I", 5: "I", 6: "b", 7: "B", 8: "h", 9: "i", 10: "i", 11: "f", 12: "d"}


class DemGrid:
    def __init__(self, epsg: int, west: float, north: float, step: float,
                 rows: int, cols: int, values: list[float]) -> None:
        self.epsg = epsg
        self.west = west      # easting of the first sample centre
        self.north = north    # northing of the first sample centre (row 0)
        self.step = step
        self.rows = rows
        self.cols = cols
        self.values = values  # row-major, row 0 = north edge

    def easting(self, col: int) -> float:
        return self.west + col * self.step

    def northing(self, row: int) -> float:
        return self.north - row * self.step

    def value(self, row: int, col: int) -> float:
        return self.values[row * self.cols + col]

    def extent(self) -> tuple[float, float, float, float]:
        """Sample-centre bbox: (min_e, min_n, max_e, max_n)."""
        return (self.easting(0), self.northing(self.rows - 1),
                self.easting(self.cols - 1), self.northing(0))


def read(path: Path) -> DemGrid:
    data = Path(path).read_bytes()
    if data[:2] == b"MM":
        raise ValueError(f"{path}: big-endian TIFF not supported")
    if data[:2] != b"II" or struct.unpack_from("<H", data, 2)[0] != 42:
        raise ValueError(f"{path}: not a TIFF")
    ifd = struct.unpack_from("<I", data, 4)[0]
    (count,) = struct.unpack_from("<H", data, ifd)
    tags: dict[int, tuple[int, int, int]] = {}
    for i in range(count):
        off = ifd + 2 + i * 12
        tag, typ, cnt = struct.unpack_from("<HHI", data, off)
        val = struct.unpack_from("<I", data, off + 8)[0]
        tags[tag] = (typ, cnt, val)

    def plain(tag: int) -> list[int | float]:
        typ, cnt, val = tags[tag]
        n = TYPE_BYTES[typ] * cnt
        raw = data[val:val + n] if n > 4 else struct.pack("<I", val)[:n]
        return list(struct.unpack("<" + TYPE_FMT[typ] * cnt, raw))

    rows, cols = int(tags[257][2]), int(tags[256][2])
    if tags.get(259, (0, 0, 1))[2] != 1:
        raise ValueError(f"{path}: compressed TIFF not supported")
    bits, fmt = tags[258][2], tags.get(339, (0, 0, 1))[2]
    if bits != 32 or fmt != 3:
        raise ValueError(f"{path}: only float32 DEMs supported (bits={bits}, sampleformat={fmt})")
    rows_per_strip = tags[278][2]
    offsets, counts = plain(273), plain(279)
    values: list[float] = []
    for strip, (off, cnt) in enumerate(zip(offsets, counts)):
        n = cnt // 4
        values.extend(struct.unpack_from(f"<{n}f", data, off))
        if len(values) >= rows * cols:
            break
    if len(values) < rows * cols:
        raise ValueError(f"{path}: short raster ({len(values)} < {rows * cols})")

    scale = plain(33550)
    tie = plain(33922)
    step = float(scale[0])
    west, north = float(tie[3]), float(tie[4])
    if (tie[3], tie[4]) and math.isfinite(west + north):
        pass  # tiepoint = first sample centre (raster-space point 0,0)
    else:
        west, north = float(tie[0]), float(tie[1])
    epsg = 0
    if 34735 in tags:
        keys = plain(34735)
        for i in range(int(keys[3])):
            key, _loc, _cnt, value = keys[4 + i * 4: 8 + i * 4]
            if key == 3072:
                epsg = int(value)
                break
    return DemGrid(epsg, west, north, step, rows, cols, values)
