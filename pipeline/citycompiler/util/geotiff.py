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


def _lzw_decode(data: bytes, expected: int) -> bytes:
    """TIFF LZW (compression 5): MSB-first codes, 256 clear, 257 EOD.

    Code width grows to 10/11/12 bits when the table reaches 512/1024/2048
    entries (entries 0-511 all assigned at 512 -> the next code no longer
    fits in 9 bits). Stops early once `expected` bytes are decoded.
    """
    out = bytearray()
    table = [bytes([i]) for i in range(256)] + [b"", b""]  # 256 clear, 257 EOD
    width = 9
    prev: bytes | None = None
    bitbuf = 0
    bitcnt = 0
    pos = 0
    n = len(data)
    while len(out) < expected:
        while bitcnt < width:
            if pos >= n:
                raise ValueError("lzw: truncated stream")
            bitbuf = (bitbuf << 8) | data[pos]
            pos += 1
            bitcnt += 8
        code = (bitbuf >> (bitcnt - width)) & ((1 << width) - 1)
        bitcnt -= width
        if code == 256:
            table = [bytes([i]) for i in range(256)] + [b"", b""]
            width = 9
            prev = None
            continue
        if code == 257:
            break
        entry = table[code] if code < len(table) else b""
        if not entry:
            if prev is None:
                raise ValueError(f"lzw: undefined code {code}")
            entry = prev + prev[:1]
        out += entry
        if prev is not None and len(table) < 4096:
            table.append(prev + entry[:1])
            # switch width early: once entries 0..2^width-2 all exist, the
            # next code would not fit (verified against Pillow's decoder
            # on a real DGM1 tile — rule "2^width" decodes garbage)
            if len(table) >= (1 << width) - 1:
                width = min(width + 1, 12)
        prev = entry
    return bytes(out[:expected])


def _strip_bytes(data: bytes, compression: int, raw: bytes, expected: int) -> bytes:
    if compression == 1:
        return raw
    if compression == 5:
        return _lzw_decode(raw, expected)
    if compression in (8, 32946):
        import zlib

        return zlib.decompress(raw)[:expected]
    raise ValueError(f"TIFF compression {compression} not supported")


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
    compression = tags.get(259, (0, 0, 1))[2]
    if compression not in (1, 5, 8, 32946):
        raise ValueError(f"{path}: compressed TIFF not supported "
                         f"(compression={compression})")
    bits, fmt = tags[258][2], tags.get(339, (0, 0, 1))[2]
    if bits != 32 or fmt != 3:
        raise ValueError(f"{path}: only float32 DEMs supported (bits={bits}, sampleformat={fmt})")
    rows_per_strip = tags[278][2]
    offsets, counts = plain(273), plain(279)
    predictor = plain(317)[0] if 317 in tags else 1
    values: list[float] = []
    for strip, (off, cnt) in enumerate(zip(offsets, counts)):
        n_rows = min(rows_per_strip, rows - strip * rows_per_strip)
        expected = n_rows * cols * 4
        raw = _strip_bytes(data, compression, data[off:off + cnt], expected)
        if predictor == 2:  # horizontal byte differencing: undiff per strip
            row_bytes = rows_per_strip * cols * 4
            b = bytearray(raw)
            for r in range(rows_per_strip):
                base = r * cols * 4
                for i in range(4):  # channel planes, byte order LE
                    for c in range(1, cols):
                        b[base + c * 4 + i] = (b[base + (c - 1) * 4 + i]
                                               + b[base + c * 4 + i]) & 0xFF
            raw = bytes(b)
        elif predictor != 1:
            raise ValueError(f"{path}: predictor {predictor} not supported")
        values.extend(struct.unpack_from(f"<{expected // 4}f", raw, 0))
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
