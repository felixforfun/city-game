"""Source adapters: osm, buildings3d and dem (A1.2/A1.3)."""

from __future__ import annotations

import json
import math
import re
import shutil
from pathlib import Path

from .base import Item, LicenceInfo, ManualDownloadNeeded, OSM_LICENCE, SourceError
from .dem import CopernicusGlo30, DemGeoTiff, DemXyz
from .lod2_citygml import Lod2CityGml
from .osm_parse import OsmData, parse_osm
from .state_de import Dgm1DeBy, Dgm1DeHe, Dgm1DeNw, Lod2DeBy, Lod2DeHe, Lod2DeNw

def query_all(qbbox: tuple[float, float, float, float], timeout: int = 90) -> str:
    """Everything inside the bbox as OSM XML (recursively closed)."""
    s, w, n, e = qbbox
    from citycompiler.sources import osm_overpass

    return osm_overpass.query(
        f"[out:xml][timeout:{timeout}];(nwr({s},{w},{n},{e}););out body;>;out skel qt;")


class OsmOverpass:
    id = "osm_overpass"
    kind = "osm"

    def __init__(self, params: dict) -> None:
        self.params = params

    def plan(self, area_ll: tuple[float, float, float, float]) -> list[Item]:
        s, w, n, e = area_ll
        name = f"bbox_{abs(s):.4f}_{abs(w):.4f}_{abs(n):.4f}_{abs(e):.4f}.osm"
        return [Item(name=name, bbox=(s, w, n, e))]

    def fetch(self, items: list[Item], cache) -> list[Path]:
        out: list[Path] = []
        for item in items:
            if not cache.has(item.name):
                body = query_all(item.bbox)
                cache.path(item.name).write_text(body, encoding="utf-8")
            out.append(cache.path(item.name))
        return out

    def licence(self) -> LicenceInfo:
        return OSM_LICENCE


class OsmFixture:
    """Reads a committed/manual `.osm` extract (city.yaml sources.osm.extract)."""

    id = "osm_fixture"
    kind = "osm"

    def __init__(self, params: dict) -> None:
        self.params = params

    def plan(self, extract: Path) -> list[Item]:
        if not extract.is_file():
            raise SourceError(f"fixture extract missing: {extract}")
        return [Item(name=extract.name, bbox=None, url=str(extract))]

    def fetch(self, items: list[Item], cache) -> list[Path]:
        return [Path(item.url) for item in items]

    def licence(self) -> LicenceInfo:
        return OSM_LICENCE


GEOFABRIK_INDEX = "https://download.geofabrik.de/index-v1.json"
CAR_DRIVABLE = re.compile(r"^(motorway|trunk|primary|secondary|tertiary|unclassified|"
                          r"residential|living_street|service|road)(_link)?$")


def pick_extract(index: dict, centre: tuple[float, float]) -> tuple[str, str]:
    """Smallest Geofabrik extract containing the point -> (name, pbf url)."""
    lat, lon = centre
    best: tuple[float, dict] | None = None
    for feature in index.get("features", []):
        geom = feature.get("geometry", {})
        polys: list[list[list[float]]] = []
        if geom.get("type") == "Polygon":
            polys = [geom["coordinates"][0]]
        elif geom.get("type") == "MultiPolygon":
            polys = [poly[0] for poly in geom["coordinates"]]
        for ring in polys:
            if not _polygon_contains(ring, lat, lon):
                continue
            area = _ring_area(ring)
            if best is None or area < best[0]:
                best = (area, feature)
    if best is None:
        raise SourceError(f"no Geofabrik extract covers ({lat}, {lon})")
    props = best[1]["properties"]
    return props["name"], props.get("urls", {}).get("pbf", "")


def _polygon_contains(ring: list[list[float]], lat: float, lon: float) -> bool:
    inside = False
    j = len(ring) - 1
    for i, (ilon, ilat) in enumerate(ring):  # geojson order: [lon, lat]
        if (ilat > lat) != (ring[j][1] > lat) and \
                lon < (ring[j][0] - ilon) * (lat - ilat) / (ring[j][1] - ilat) + ilon:
            inside = not inside
        j = i
    return inside


def _ring_area(ring: list[list[float]]) -> float:
    area = 0.0
    j = len(ring) - 1
    for i, (lon, lat) in enumerate(ring):
        area += math.radians(ring[j][0] - lon) * (2 + math.sin(math.radians(lat)) +
                                                  math.sin(math.radians(ring[j][1])))
        j = i
    return abs(area / 2)


class OsmPbf:
    """Geofabrik extract download + osmium clip. Requires pyosmium/osmium CLI."""

    id = "osm_pbf"
    kind = "osm"

    def __init__(self, params: dict) -> None:
        self.params = params

    def plan(self, centre: tuple[float, float], cache) -> list[Item]:
        import requests

        from citycompiler.sources import osm_overpass

        index = json.loads(requests.get(GEOFABRIK_INDEX, timeout=60,
                                        headers={"User-Agent": osm_overpass.user_agent()}).text)
        name, url = pick_extract(index, centre)
        base = url.rsplit("/", 1)[-1] if url else f"{name}-latest.osm.pbf"
        return [Item(name=base, bbox=None, url=url)]

    def fetch(self, items: list[Item], cache) -> list[Path]:
        import requests

        from citycompiler.sources import osm_overpass

        if not shutil_which("osmium"):
            raise SourceError("osmium CLI not on PATH; install osmium-tool (task.py setup warns)")
        out: list[Path] = []
        for item in items:
            raw = cache.path(item.name)
            if not raw.is_file():
                resp = requests.get(item.url, timeout=600,
                                    headers={"User-Agent": osm_overpass.user_agent()})
                resp.raise_for_status()
                raw.write_bytes(resp.content)
            out.append(raw)
        return out

    def licence(self) -> LicenceInfo:
        return OSM_LICENCE


def shutil_which(name: str) -> str | None:
    return shutil.which(name)


def read_pbf(path: Path) -> OsmData:
    """Parse .pbf via pyosmium; raises SourceError when pyosmium is missing."""
    try:
        import osmium
    except ImportError as exc:
        raise SourceError(f"pyosmium not installed (musl wheels unavailable): {exc}") from exc

    data = OsmData()
    for obj in osmium.FileProcessor(str(path)):
        if obj.type == "n":
            data.nodes[obj.id] = (obj.location.lat, obj.location.lon)
            data.node_tags[obj.id] = {t.k: t.v for t in obj.tags}
        elif obj.type == "w":
            data.way_nodes[obj.id] = [n.ref for n in obj.nodes]
            data.way_tags[obj.id] = {t.k: t.v for t in obj.tags}
        elif obj.type == "r":
            data.rel_members[obj.id] = [(m.type, m.ref, m.role) for m in obj.members]
            data.rel_tags[obj.id] = {t.k: t.v for t in obj.tags}
    return data


ADAPTERS: dict[str, type] = {
    "osm_overpass": OsmOverpass,
    "osm_pbf": OsmPbf,
    "osm_fixture": OsmFixture,
    "lod2_manual": Lod2CityGml,
    "lod2_de_by": Lod2DeBy,
    "lod2_de_nw": Lod2DeNw,
    "lod2_de_he": Lod2DeHe,
    "dem_manual": DemGeoTiff,
    "dem_xyz": DemXyz,
    "dgm1_de_by": Dgm1DeBy,
    "dgm1_de_nw": Dgm1DeNw,
    "dgm1_de_he": Dgm1DeHe,
    "copernicus_glo30": CopernicusGlo30,
}


def make_adapter(adapter_id: str, params: dict | None = None):
    if adapter_id not in ADAPTERS:
        raise SourceError(f"unknown adapter {adapter_id!r}")
    return ADAPTERS[adapter_id](params or {})

import json
import math
import re
from dataclasses import dataclass
from pathlib import Path

from .osm_parse import OsmData
