#!/usr/bin/env python3
"""Write the fixture DEM: a 1 m GeoTIFF with a hill, a river valley and a flat pond (A0.7).

Output: cities/_fixture/cache/manual/dem/fixture_dem.tif
- extent: frame x 0..600, z -600..0 (601 x 601 samples, 1 m, EPSG:25832)
- base height 100 m + a gentle 12 m hill centred at frame (480, -470)
- a river valley carved along the Fixture River (x 510..525)
- the pond area (centre (360, -400), radius ~41 m) is flat at H = 102 m
(frame y = 2), matching the fixture contract.

The GeoTIFF is written with a minimal pure-Python TIFF writer (little-endian,
single float32 strip) so the task runs without GDAL/rasterio.
"""

from __future__ import annotations

import math
import struct
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "cities" / "_fixture" / "cache" / "manual" / "dem" / "fixture_dem.tif"

E0, N0 = 500000.0, 5300000.0
EXTENT_M = 600
STEP = 1
COLS = ROWS = EXTENT_M // STEP + 1  # 601 x 601

POND_CX, POND_CZ, POND_R = 360.0, -400.0, 40.0
POND_FLAT_R = POND_R + 1.0  # flat shore band inside the water level
HILL_CX, HILL_CZ, HILL_H, HILL_SIGMA = 480.0, -470.0, 12.0, 90.0
RIVER_CX, RIVER_DEPTH, RIVER_SIGMA = 517.5, 8.0, 13.0
BASE_H = 100.0


def height(x: float, z: float) -> float:
    h = BASE_H + HILL_H * math.exp(-((x - HILL_CX) ** 2 + (z - HILL_CZ) ** 2) / (2 * HILL_SIGMA**2))
    h -= RIVER_DEPTH * math.exp(-((x - RIVER_CX) / RIVER_SIGMA) ** 2)
    if (x - POND_CX) ** 2 + (z - POND_CZ) ** 2 <= POND_FLAT_R**2:
        return 102.0  # flat pond surface, frame y = 2
    return h


def build_geotiff(rows: int, cols: int, data: bytes) -> bytes:
    """Assemble the GeoTIFF bytes (kept simple and explicit)."""
    geo_keys = struct.pack(
        "<16H",
        1, 1, 0, 3,
        1024, 0, 1, 2,
        1025, 0, 1, 1,
        3072, 0, 1, 25832,
    )
    pixel_scale = struct.pack("<3d", float(STEP), float(STEP), 0.0)
    # tiepoint at the centre of pixel (row 0, col 0) = north-west corner.
    # Frame z = -(N - N0): content z -600..0 sits at N0+600..N0, so row 0
    # (north edge) is at northing N0 + 600.
    tiepoint = struct.pack("<6d", 0.0, 0.0, 0.0, E0 + STEP / 2, N0 + EXTENT_M - STEP / 2, 0.0)

    TYPE_BYTES = {1: 1, 2: 2, 3: 4, 4: 8, 12: 8}
    TYPE_FMT = {1: "B", 2: "H", 3: "I", 4: "I", 12: "d"}

    # tag, type, count, payload-or-inline
    entries = [
        (256, 3, 1, cols),        # ImageWidth
        (257, 3, 1, rows),        # ImageLength
        (258, 3, 1, 32),          # BitsPerSample
        (259, 3, 1, 1),           # Compression = none
        (262, 3, 1, 1),           # Photometric = BlackIsZero
        (273, 4, 1, None),        # StripOffsets (patched)
        (277, 3, 1, 1),           # SamplesPerPixel
        (278, 3, 1, rows),        # RowsPerStrip
        (279, 4, 1, len(data)),   # StripByteCounts
        (284, 3, 1, 1),           # PlanarConfiguration
        (33550, 12, 3, pixel_scale),   # ModelPixelScaleTag
        (33922, 12, 6, tiepoint),      # ModelTiepointTag
        (34735, 3, len(geo_keys) // 2, geo_keys),  # GeoKeyDirectoryTag (SHORT)
        (339, 3, 1, 3),           # SampleFormat = float
    ]
    entries.sort(key=lambda e: e[0])

    header_len = 8
    ifd_len = 2 + 12 * len(entries) + 4
    after_ifd = header_len + ifd_len

    payloads: list[bytes] = []
    patched: dict[int, int] = {}
    cursor = after_ifd

    def payload_offset(length: int) -> int:
        nonlocal cursor
        off = cursor
        cursor += length + (length % 2)  # keep even alignment
        return off

    final_entries = []
    for tag, typ, count, value in entries:
        if isinstance(value, bytes):
            off = payload_offset(len(value))
            payloads.append(value)
            if len(value) > 4:
                patched[tag] = off
                final_entries.append((tag, typ, count, off))
            else:
                final_entries.append((tag, typ, count, int.from_bytes(value.ljust(4, b"\x00"), "little")))
        else:
            final_entries.append((tag, typ, count, value))

    strip_off = payload_offset(len(data))
    payloads.append(data)
    final_entries = [(273, 4, 1, strip_off) if tag == 273 else (tag, typ, count, val)
                     for tag, typ, count, val in final_entries]
    final_entries.sort(key=lambda e: e[0])

    out = bytearray()
    out += b"II" + struct.pack("<HI", 42, header_len)
    out += struct.pack("<H", len(final_entries))
    for tag, typ, count, value in final_entries:
        out += struct.pack("<HHI4s", tag, typ, count, struct.pack("<I", value))
    out += struct.pack("<I", 0)  # next IFD offset
    assert len(out) == after_ifd, (len(out), after_ifd)
    for payload in payloads:
        out += payload
        if len(payload) % 2:
            out += b"\x00"
    return bytes(out)


def main() -> int:
    rows_bytes = bytearray()
    for r in range(ROWS):  # row 0 = north edge: z = -600 + r (northings N0+600-r)
        z = -EXTENT_M + r * STEP
        for c in range(COLS):
            rows_bytes += struct.pack("<f", height(c * STEP, z))
    data = bytes(rows_bytes)

    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_bytes(build_geotiff(ROWS, COLS, data))

    heights = [height(x, z) for x in range(0, 601, 20) for z in range(0, -601, -20)]
    print(f"wrote {OUT} ({OUT.stat().st_size} bytes)")
    print(f"grid {COLS}x{ROWS} 1 m float32; sample min/max {min(heights):.2f}/{max(heights):.2f}")
    print(f"hill top {height(HILL_CX, HILL_CZ):.2f} m, river bed {height(RIVER_CX, -300):.2f} m, "
          f"pond {height(POND_CX, POND_CZ):.2f} m")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
