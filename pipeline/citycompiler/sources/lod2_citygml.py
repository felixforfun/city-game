"""CityGML LoD2 reader + the generic folder adapter (A1.3).

Streams Building/BuildingPart elements with lxml.iterparse (CityGML 1.0 and
2.0; matching is by local name so both namespaces work). Coordinates stay in
the source CRS; conversion to frame coords happens in the build stage.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from pathlib import Path

from lxml import etree

from .base import Item, LicenceInfo, ManualDownloadNeeded

GML_NS = "http://www.opengis.net/gml"


def _local(tag: str) -> str:
    return tag.rsplit("}", 1)[-1] if "}" in tag else tag


@dataclass
class GmlPolygon:
    kind: str                                   # GroundSurface/WallSurface/RoofSurface/...
    outer: list[tuple[float, ...]]              # source-CRS coords, 2D or 3D
    inner: list[list[tuple[float, ...]]] = field(default_factory=list)


@dataclass
class CityGmlBuilding:
    gml_id: str
    height_m: float | None
    function: str | None
    roof_type: str | None
    polygons: list[GmlPolygon]


def _id(el) -> str:
    for key, value in el.attrib.items():
        if key.endswith("}id") or key == "id":
            return value
    return ""


def _coords(ring_el, dim: int) -> list[tuple[float, ...]]:
    nums: list[float] = []
    for pos_el in ring_el.iter():
        if _local(pos_el.tag) not in ("posList", "pos") or not (pos_el.text or "").strip():
            continue
        nums.extend(float(v) for v in pos_el.text.split())
        if _local(pos_el.tag) == "pos":  # gml:pos = one coordinate triple
            if nums and len(nums) % dim == 0:
                break
            continue
    if len(nums) < dim:
        return []
    out = [tuple(nums[i:i + dim]) for i in range(0, len(nums) - dim + 1, dim)]
    if out[0] == out[-1]:  # drop the closing duplicate
        out = out[:-1]
    return out


def _rings(polygon_el, dim: int) -> tuple[list, list]:
    outer: list = []
    inner: list[list] = []
    for child in polygon_el:
        name = _local(child.tag)
        if name == "exterior":
            for ring in child.iter():
                if _local(ring.tag) == "LinearRing":
                    outer = _coords(ring, dim)
        elif name == "interior":
            for ring in child.iter():
                if _local(ring.tag) == "LinearRing":
                    inner.append(_coords(ring, dim))
    return outer, inner


def _dim(el) -> int:
    for node in el.iter():
        for key, value in node.attrib.items():
            if key.endswith("srsDimension") or key == "srsDimension":
                return int(value)
    return 3


def _height(el) -> float | None:
    for child in el:
        if _local(child.tag) == "measuredHeight":
            text = (child.text or "").strip()
            m = re.match(r"[-+0-9.eE]+", text)
            if m:
                return float(m.group(0))
    return None


def _prop(el, name: str) -> str | None:
    for child in el:
        if _local(child.tag) == name:
            return (child.text or "").strip() or None
    return None


SEMANTIC = {"GroundSurface", "WallSurface", "RoofSurface", "ClosureSurface", "FloorSurface",
            "InteriorWallSurface", "WaterSurface", "TrafficArea"}
WRAPPERS = {"surfaceMember", "CompositeSurface", "CompositeCurve", "Solid", "MultiSurface",
            "lod0Solid", "lod1Solid", "lod2Solid", "lod3Solid", "lod4Solid", "exterior",
            "interior", "lod0MultiSurface", "lod1MultiSurface", "lod2MultiSurface",
            "lod3MultiSurface", "lod4MultiSurface", "multiSurface", "multiPolygon"}


def _semantic_kind(poly_el) -> str:
    """Nearest semantic surface element around a Polygon, or 'unclassified'."""
    node = poly_el.getparent()
    while node is not None and _local(node.tag) in WRAPPERS:
        node = node.getparent()
    name = _local(node.tag) if node is not None else ""
    return name if name in SEMANTIC else "unclassified"


def _polygons(el) -> list[GmlPolygon]:
    polys: list[GmlPolygon] = []
    dim = _dim(el)
    for poly in el.iter():
        if _local(poly.tag) != "Polygon":
            continue
        outer, inner = _rings(poly, dim)
        if not outer:
            continue
        polys.append(GmlPolygon(_semantic_kind(poly), outer, inner))
    return _classify_unsemantic(polys)


def _classify_unsemantic(polys: list[GmlPolygon]) -> list[GmlPolygon]:
    """Geometric fallback for sources without semantic surface wrappers.

    Real example: the Bavarian ADV LoD2 product (lod2_de_by) references bare
    gml:Polygon elements from bldg:lod2Solid, no Ground/Wall/RoofSurface.
    Same rules as the fixture GML (A1.7): vertical -> wall, horizontal at the
    building's lowest z -> ground, everything else -> roof.
    """
    if all(p.kind != "unclassified" for p in polys):
        return polys
    z_min = min(min(v[2] for v in p.outer) for p in polys if p.outer)
    out: list[GmlPolygon] = []
    for p in polys:
        if p.kind != "unclassified":
            out.append(p)
            continue
        zs = [v[2] for v in p.outer]
        planar_span = max(zs) - min(zs)
        area_xy = 0.0  # projected area via the shoelace formula
        for i in range(len(p.outer) - 1):
            x0, y0, _ = p.outer[i]
            x1, y1, _ = p.outer[i + 1]
            area_xy += x0 * y1 - x1 * y0
        area_xy = abs(area_xy) / 2
        if area_xy <= 1e-6:          # vertical -> zero footprint
            p.kind = "WallSurface"
        elif planar_span <= 1e-6 and min(zs) <= z_min + 1e-3:
            p.kind = "GroundSurface"
        else:
            p.kind = "RoofSurface"
        out.append(p)
    return out


def read_lod2(path: Path) -> list[CityGmlBuilding]:
    """Stream a CityGML file and return one record per Building/BuildingPart."""
    out: list[CityGmlBuilding] = []
    for _ev, el in etree.iterparse(str(path), events=("end",), huge_tree=True):
        name = _local(el.tag)
        if name not in ("Building", "BuildingPart"):
            continue
        out.append(CityGmlBuilding(
            gml_id=_id(el),
            height_m=_height(el),
            function=_prop(el, "function"),
            roof_type=_prop(el, "roofType"),
            polygons=_polygons(el),
        ))
        parent = el.getparent()
        if parent is not None:
            while el.getprevious() is not None:  # keep memory flat while streaming
                del parent[0]
            parent.remove(el)
    return out


class Lod2CityGml:
    """Generic LoD2 adapter for a folder of .gml files (lod2_manual)."""

    kind = "buildings3d"

    def __init__(self, params: dict) -> None:
        self.params = params

    def plan(self, city_dir: Path) -> list[Item]:
        folder = city_dir / self.params.get("folder", "")
        if not folder.is_dir():
            raise ManualDownloadNeeded(
                ["*.gml (LoD2 CityGML)"], str(folder))
        items = [Item(name=p.name, bbox=None, url=str(p)) for p in sorted(folder.glob("*.gml"))]
        if not items:
            raise ManualDownloadNeeded(["*.gml (LoD2 CityGML)"], str(folder))
        return items

    def fetch(self, items: list[Item], cache) -> list[Path]:
        return [Path(item.url) for item in items]

    def licence(self) -> LicenceInfo:
        return _licence_from_params(self.params)


def _licence_from_params(params: dict) -> LicenceInfo:
    licence = params.get("licence", "")
    attribution = params.get("attribution", "")
    url = params.get("url", "")
    if not (licence and attribution and url):
        from citycompiler.config import ConfigError

        raise ConfigError(
            "manual source needs licence, attribution and url in city.yaml params "
            "(R4: unknown licence -> don't use)")
    return LicenceInfo(licence, url, attribution,
                       params.get("modified_note", "converted to the game frame"))
