"""DEM adapters: GeoTIFF/COG files, ASCII/XYZ grids, Copernicus GLO-30 (A1.3)."""

from __future__ import annotations

import struct
from pathlib import Path

from .base import Item, LicenceInfo, ManualDownloadNeeded
from .lod2_citygml import _licence_from_params


class DemGeoTiff:
    """DEM from a folder of GeoTIFF/COG tiles (dem_manual)."""

    kind = "dem"

    def __init__(self, params: dict) -> None:
        self.params = params

    def plan(self, city_dir: Path) -> list[Item]:
        folder = city_dir / self.params.get("folder", "")
        files = sorted(folder.glob("*.tif")) if folder.is_dir() else []
        if not files:
            raise ManualDownloadNeeded(["*.tif / *.tiff (DEM tiles)"], str(folder))
        return [Item(name=p.name, bbox=None, url=str(p)) for p in files]

    def fetch(self, items: list[Item], cache) -> list[Path]:
        return [Path(item.url) for item in items]

    def licence(self) -> LicenceInfo:
        return _licence_from_params(self.params)


def read_esri_ascii(path: Path) -> tuple[int, int, float, float, float, list[float]]:
    """Esri ASCII grid -> (rows, cols, xll, yll, cellsize, values row-major)."""
    header: dict[str, float] = {}
    values: list[float] = []
    for line in Path(path).read_text("utf-8").splitlines():
        parts = line.split()
        if len(parts) == 2 and parts[0].lower() in ("ncols", "nrows", "xllcorner", "yllcorner",
                                                    "cellsize", "nodata_value"):
            header[parts[0].lower()] = float(parts[1])
        else:
            values.extend(float(v) for v in parts)
    if "ncols" not in header or "nrows" not in header:
        raise ValueError(f"{path}: missing ncols/nrows header")
    nodata = header.get("nodata_value")
    if nodata is not None:
        values = [v if v != nodata else float("nan") for v in values]
    return (int(header["nrows"]), int(header["ncols"]), header["xllcorner"],
            header["yllcorner"], header["cellsize"], values)


def read_xyz(path: Path) -> tuple[list[float], list[float], list[float]]:
    """Plain x y z lines -> three parallel lists (source CRS, metres)."""
    xs: list[float] = []
    ys: list[float] = []
    zs: list[float] = []
    for line in Path(path).read_text("utf-8").splitlines():
        parts = line.split()
        if len(parts) >= 3:
            xs.append(float(parts[0]))
            ys.append(float(parts[1]))
            zs.append(float(parts[2]))
    return xs, ys, zs


def write_esri_ascii(path: Path, rows: int, cols: int, xll: float, yll: float,
                     cellsize: float, values: list[float], nodata: float = -9999.0) -> None:
    with Path(path).open("w", encoding="utf-8") as fh:
        fh.write(f"ncols {cols}\nnrows {rows}\nxllcorner {xll}\nyllcorner {yll}\n"
                 f"cellsize {cellsize}\nnodata_value {nodata}\n")
        fh.write(struct.pack(f"<{len(values)}f", *values).decode("latin-1"))


class DemXyz:
    """DEM from Esri ASCII (.asc) or .xyz point files (dem_xyz)."""

    kind = "dem"

    def __init__(self, params: dict) -> None:
        self.params = params

    def plan(self, city_dir: Path) -> list[Item]:
        folder = city_dir / self.params.get("folder", "")
        files: list[Path] = []
        if folder.is_dir():
            for pat in ("*.asc", "*.xyz"):
                files.extend(sorted(folder.glob(pat)))
        if not files:
            raise ManualDownloadNeeded(["*.asc (Esri ASCII grid) or *.xyz"], str(folder))
        return [Item(name=p.name, bbox=None, url=str(p)) for p in files]

    def fetch(self, items: list[Item], cache) -> list[Path]:
        return [Path(item.url) for item in items]

    def licence(self) -> LicenceInfo:
        return _licence_from_params(self.params)


class CopernicusGlo30:
    """Global 30 m DEM from the public S3 mirror (1° tiles)."""

    kind = "dem"
    BASE = "https://copernicus-dem-30m.s3.amazonaws.com"
    FILE = "{tile}/{tile}.tif"

    def __init__(self, params: dict) -> None:
        self.params = params

    def plan(self, city_dir: Path, bbox_ll: tuple[float, float, float, float]) -> list[Item]:
        s, w, n, e = bbox_ll
        items: list[Item] = []
        for lat in range(int(s // 1), int(n // 1) + 1):
            for lon in range(int(w // 1), int(e // 1) + 1):
                items.append(Item(name=self._tile(lat, lon) + ".tif", bbox=None,
                                  url=f"{self.BASE}/{self._tile(lat, lon)}/"
                                      f"{self._tile(lat, lon)}.tif"))
        return items

    def fetch(self, items: list[Item], cache) -> list[Path]:
        import requests

        from .. import cache as cache_mod
        from . import osm_overpass

        out: list[Path] = []
        locked: list[cache_mod.LockedFile] = []
        for item in items:
            if not cache.has(item.name):
                resp = requests.get(item.url, timeout=600,
                                    headers={"User-Agent": osm_overpass.user_agent()})
                resp.raise_for_status()
                cache.path(item.name).write_bytes(resp.content)
            path = cache.path(item.name)
            out.append(path)
            info = self.licence()
            locked.append(cache_mod.LockedFile(item.name, item.url, cache_mod.today(),
                                               cache_mod.sha256_of(path), "EPSG:4326",
                                               info.id, info.attribution, True))
        cache_mod.write_lock(cache.dir.parent.parent, self.id, locked)
        return out

    def licence(self) -> LicenceInfo:
        return LicenceInfo(
            "CC-BY-4.0", "https://spacedata.copernicus.eu/web/cscda/data-access",
            "Contains modified Copernicus data",
            "30 m surface model; buildings and trees masked in the build stage")

    @staticmethod
    def _tile(lat: int, lon: int) -> str:
        lat_s = f"{abs(lat):02d}_00"
        lon_s = f"{abs(lon):03d}_00"
        ns = "N" if lat >= 0 else "S"
        ew = "E" if lon >= 0 else "W"
        return f"Copernicus_DSM_COG_10_{ns}{lat_s}_{ew}{lon_s}_DEM"
