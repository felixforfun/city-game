"""Frame, heading and chunk-grid helpers (mirrors engine/src/core)."""

from __future__ import annotations

from typing import Any, Mapping

Point3 = tuple[float, float, float]


def heading_to_yaw(deg: float) -> float:
    """Compass heading (degrees, 0 = north) to three.js yaw (radians)."""
    return (-deg * 3.141592653589793) / 180


def frame_from_utm(e: float, n: float, h: float, frame: Mapping[str, Any]) -> Point3:
    """Source CRS metres + height to game axes: x = E-E0, y = H-h0, z = -(N-N0)."""
    return (
        e - frame["origin_e"],
        h - frame["h0"],
        -(n - frame["origin_n"]),
    )


def utm_from_frame(x: float, y: float, z: float, frame: Mapping[str, Any]) -> Point3:
    """Inverse of frame_from_utm."""
    return (
        x + frame["origin_e"],
        frame["origin_n"] - z,
        y + frame["h0"],
    )


def chunk_of(x: float, z: float, size: float) -> str:
    """Chunk id on the S-metre grid: floor(x / S), floor(z / S)."""
    return f"c_{int(x // size)}_{int(z // size)}"
