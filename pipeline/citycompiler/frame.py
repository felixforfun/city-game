"""Frame transforms and chunk math (A1.1). Wraps the A0.5 helpers in util/geo.py."""

from __future__ import annotations

from functools import lru_cache
from typing import Any, Mapping

from shapely.geometry import box as shp_box
from shapely.geometry.base import BaseGeometry

from .util import geo

WGS84 = "EPSG:4326"


class Frame:
    """Per-city frame: source CRS + origin + vertical origin + chunk size."""

    def __init__(self, cfg: Mapping[str, Any]) -> None:
        self.crs: str = cfg["crs"]
        self.origin_e: float = float(cfg["origin_e"])
        self.origin_n: float = float(cfg["origin_n"])
        self.h0: float = float(cfg["h0"])
        self.chunk_size: float = float(cfg.get("chunk_size_m", 250))
        self._dict = dict(cfg)

    def to_frame(self, e: float, n: float, h: float) -> tuple[float, float, float]:
        """Source CRS metres + height -> game axes (x east, y up, z south)."""
        return geo.frame_from_utm(e, n, h, self._dict)

    def from_frame(self, x: float, y: float, z: float) -> tuple[float, float, float]:
        """Game axes -> (E, N, H) in the source CRS."""
        return geo.utm_from_frame(x, y, z, self._dict)

    def ll_to_frame(self, lat: float, lon: float) -> tuple[float, float]:
        """WGS84 lat/lon -> frame (x, z) metres (ground plane)."""
        e, n = transformer(WGS84, self.crs).transform(lon, lat)  # always_xy
        x, _y, z = self.to_frame(e, n, self.h0)
        return x, z

    def frame_to_ll(self, x: float, z: float) -> tuple[float, float]:
        """Frame (x, z) -> (lat, lon)."""
        e, n, _ = self.from_frame(x, 0.0, z)
        lon, lat = transformer(self.crs, WGS84).transform(e, n)
        return lat, lon

    # -- chunk grid ---------------------------------------------------------
    def chunk_of(self, x: float, z: float) -> str:
        return geo.chunk_of(x, z, self.chunk_size)

    def chunk_bounds(self, ix: int, iz: int) -> tuple[float, float, float, float]:
        """Cell of chunk (ix, iz) in frame metres: (min_x, min_z, max_x, max_z)."""
        s = self.chunk_size
        return ix * s, iz * s, (ix + 1) * s, (iz + 1) * s

    def chunks_for(self, polygon: BaseGeometry) -> list[str]:
        """Chunk ids whose cell intersects the polygon's bbox (conservative)."""
        min_x, min_y, max_x, max_y = polygon.bounds  # (x, z) plane
        s = self.chunk_size
        ids: list[str] = []
        for ix in range(int(min_x // s), int(max_x // s) + 1):
            for iz in range(int(min_y // s), int(max_y // s) + 1):
                cell = shp_box(*self.chunk_bounds(ix, iz))
                if cell.intersects(polygon):
                    ids.append(self.chunk_id(ix, iz))
        return ids

    def chunk_id(self, ix: int, iz: int) -> str:
        return f"c_{ix}_{iz}"


@lru_cache(maxsize=16)
def transformer(src: str, dst: str):
    from pyproj import Transformer

    return Transformer.from_crs(src, dst, always_xy=True)
