"""`fetch`: download (or locate) the configured source data for an area.

One entry point over the per-kind adapters, whose plan() signatures differ.
Exit codes: 0 ok, 1 error, 3 manual download needed (files listed on stdout).
Everything written lands in cities/<c>/cache/ (never committed) and is
recorded in cities/<c>/sources.lock.json with sha256 + licence (R4).
"""

from __future__ import annotations

import subprocess
from pathlib import Path

from .. import cache as cache_mod
from .. import config
from ..frame import Frame
from ..sources import adapters
from ..sources.base import ManualDownloadNeeded, SourceError

EXIT_OK, EXIT_ERROR, EXIT_MANUAL = 0, 1, 3


def area_bbox_ll(city: config.City, area: config.Area) -> tuple[float, float, float, float]:
    """(south, west, north, east) of everything the area covers, WGS84."""
    frame = Frame(city["frame"])
    x0, z0, x1, z1 = area.polygon.bounds
    lats, lons = [], []
    for x, z in ((x0, z0), (x0, z1), (x1, z0), (x1, z1)):
        lat, lon = frame.frame_to_ll(x, z)
        lats.append(lat)
        lons.append(lon)
    return min(lats), min(lons), max(lats), max(lons)


def _lock(city: config.City, source_id: str, paths: list[Path], licence, crs: str) -> None:
    entries = [cache_mod.LockedFile(
        file=str(p.relative_to(city.dir)) if p.is_relative_to(city.dir) else str(p),
        url="", retrieved=cache_mod.today(), sha256=cache_mod.sha256_of(p), crs=crs,
        licence=licence.id, attribution=licence.attribution, modified=True) for p in paths if p.is_file()]
    cache_mod.write_lock(city.dir, source_id, entries)


def fetch_osm(city: config.City, bbox: tuple[float, float, float, float]) -> list[Path]:
    cfg = city["sources"]["osm"]
    method = cfg["method"]
    if method == "fixture":
        print("fetch osm: fixture extract, nothing to download")
        return []
    if method == "overpass":
        ad = adapters.OsmOverpass(cfg)
        cache = cache_mod.Cache(city.dir, "osm_overpass")
        files = ad.fetch(ad.plan(bbox), cache)
        print(f"fetch osm: {len(files)} Overpass extract(s) in {cache.dir}")
        _lock(city, "osm_overpass", files, ad.licence(), "EPSG:4326")
        return files
    if method == "pbf":
        ad = adapters.OsmPbf(cfg)
        s, w, n, e = bbox
        cache = cache_mod.Cache(city.dir, "osm_pbf")
        raw = ad.fetch(ad.plan(((s + n) / 2, (w + e) / 2), cache), cache)
        out_cache = cache_mod.Cache(city.dir, "osm_overpass")  # the build reads XML from here
        out: list[Path] = []
        for pbf in raw:
            target = out_cache.path(f"pbf_{s:.4f}_{w:.4f}_{n:.4f}_{e:.4f}.osm")
            if not target.is_file():
                subprocess.run(["osmium", "extract", "-b", f"{w},{s},{e},{n}", str(pbf),
                                "-o", str(target), "--overwrite"], check=True)
            out.append(target)
        print(f"fetch osm: clipped {len(out)} extract(s) from Geofabrik into {out_cache.dir}")
        _lock(city, "osm_pbf", raw, ad.licence(), "EPSG:4326")
        return out
    raise SourceError(f"unknown sources.osm.method {method!r}")


def _manual_files_present(city: config.City, adapter_id: str) -> list[Path]:
    folder = city.dir / "cache" / "manual" / adapter_id
    return sorted(p for p in folder.glob("*") if p.is_file()) if folder.is_dir() else []


def fetch_adapter(city: config.City, kind: str, bbox: tuple[float, float, float, float]) -> list[Path]:
    """buildings / terrain: manual adapters report what to download."""
    cfg = city["sources"][kind]
    from ..sources import make_adapter

    ad = make_adapter(cfg["adapter"], cfg.get("params", {}))
    adapter_id = cfg["adapter"]
    # state adapters (lod2_de_*, dgm1_de_*): manual folder cache/manual/<id>/
    present = _manual_files_present(city, adapter_id)
    if present and getattr(ad, "portal", None):
        print(f"fetch {kind}: {len(present)} manual file(s) found for {adapter_id}")
        _lock(city, adapter_id, present, ad.licence(), "")
        return present
    try:
        plan = ad.plan(city.dir, bbox) if adapter_id == "copernicus_glo30" else ad.plan(city.dir)
    except ManualDownloadNeeded as exc:
        raise ManualDownloadNeeded(exc.files, exc.folder) from exc
    manual = [i for i in plan if i.manual]
    if manual:
        raise ManualDownloadNeeded([i.hint for i in manual],
                                   f"cities/{city.id}/cache/manual/{adapter_id}/")
    files = ad.fetch(plan, cache_mod.Cache(city.dir, adapter_id))
    print(f"fetch {kind}: {len(files)} file(s) via {adapter_id}")
    _lock(city, adapter_id, files, ad.licence(), "")
    return files


def run_fetch(city_id: str, area_sel: str, only: str = "") -> int:
    city = config.load(city_id)
    area = config.resolve_area(city, area_sel)
    bbox = area_bbox_ll(city, area)
    print(f"fetch {city_id} area={area_sel} bbox(lat/lon)="
          f"{bbox[0]:.4f},{bbox[1]:.4f},{bbox[2]:.4f},{bbox[3]:.4f}")
    manual: list[ManualDownloadNeeded] = []
    try:
        if only in ("", "osm"):
            fetch_osm(city, bbox)
        for kind in ("buildings", "terrain"):
            if only in ("", kind):
                try:
                    fetch_adapter(city, kind, bbox)
                except ManualDownloadNeeded as exc:
                    manual.append(exc)
                    print(f"fetch {kind}: MANUAL DOWNLOAD NEEDED")
                    print(f"  files : {', '.join(exc.files)}")
                    print(f"  folder: {exc.folder}")
    except SourceError as exc:
        print(f"fetch: error: {exc}")
        return EXIT_ERROR
    except Exception as exc:  # network failures etc.: report, don't traceback
        print(f"fetch: failed: {type(exc).__name__}: {exc}")
        return EXIT_ERROR
    if manual:
        print("fetch: write `WAITING FOR HUMAN: manual download` in STATUS.md, then re-run fetch.")
        return EXIT_MANUAL
    print("fetch: done")
    return EXIT_OK
