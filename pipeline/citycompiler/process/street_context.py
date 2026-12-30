"""Shared geometry context for street dressing emission (ER-002..ER-025)."""

from __future__ import annotations

import json
from dataclasses import dataclass, field
from pathlib import Path

from shapely.geometry import LineString, Point, Polygon
from shapely.ops import unary_union

from .facade_geometry import Building, load_buildings, pois_by_id
from .widths import car_width, paving_class, road_class, sidewalk_widths

FOOT_HIGHWAYS = {
    "footway", "path", "steps", "pedestrian", "living_street",
    "cycleway", "track", "bridleway",
}
CAR_CLASSES = {
    "primary", "secondary", "tertiary", "residential", "unclassified",
    "service", "living_street", "road", "trunk", "motorway",
}
PEDESTRIAN_KINDS = {"plaza", "footway", "path", "pedestrian",
                    "living_street", "cycleway", "track"}
PAVED_CLASSES = {"asphalt", "cobble", "fan_cobble", "small_setts", "slabs"}


@dataclass
class PavedArea:
    poly: Polygon
    paving: str
    kind: str
    tags: dict
    id: str = ""


@dataclass
class StreetEnv:
    frame: object
    work_dir: Path
    chunk_root: Path
    chunk_size: float
    layers: object
    pois: dict[str, dict]
    buildings: list[Building]
    built: object
    carriageway: object
    water: object
    paved_areas: list[PavedArea] = field(default_factory=list)
    road_areas: list[PavedArea] = field(default_factory=list)
    walkable: object = None
    paved: object = None

    def paved_class_at(self, x: float, z: float) -> str | None:
        pt = Point(x, z)
        for area in self.paved_areas:
            if area.poly.covers(pt):
                return area.paving
        return None

    def ground_class_at(self, x: float, z: float) -> str | None:
        pt = Point(x, z)
        for area in self.paved_areas + self.road_areas:
            if area.poly.covers(pt):
                return area.paving
        return None

    def ground_area_at(self, x: float, z: float) -> PavedArea | None:
        pt = Point(x, z)
        for area in self.paved_areas + self.road_areas:
            if area.poly.covers(pt):
                return area
        return None

    def on_walkable(self, x: float, z: float) -> bool:
        return bool(self.walkable is not None and
                    self.walkable.covers(Point(x, z)))

    def on_paved(self, x: float, z: float) -> bool:
        return bool(self.paved is not None and
                    self.paved.covers(Point(x, z)))

    def pedestrian_area(self) -> object:
        """Walkable polygons that are pedestrian lanes/squares (not sidewalks)."""
        parts = [a.poly for a in self.paved_areas
                 if a.kind in PEDESTRIAN_KINDS]
        return unary_union(parts) if parts else Polygon()


def _foot_buffer(rec: dict) -> Polygon | None:
    pts = rec.get("points") or []
    if len(pts) < 2:
        return None
    tags = rec.get("tags", {})
    cls = road_class(tags)
    if cls in ("living_street", "pedestrian"):
        half = max(1.5, car_width(tags) / 2)
    else:
        half = 1.2
    try:
        return LineString(pts).buffer(half, cap_style=2, join_style=2)
    except Exception:  # noqa: BLE001 - degenerate source lines
        return None


def _sidewalk_band(rec: dict, built_up) -> Polygon | None:
    tags = rec.get("tags", {})
    if road_class(tags) not in CAR_CLASSES:
        return None
    pts = rec.get("points") or []
    if len(pts) < 2 or road_class(tags) == "living_street":
        return None
    try:
        line = LineString(pts)
    except Exception:  # noqa: BLE001
        return None
    sw = sidewalk_widths(tags, built_up.intersects(line))
    if not any(w > 0 for w in sw):
        return None
    half = car_width(tags) / 2
    outer = half + max(sw)
    band = line.buffer(outer, cap_style=2, join_style=2)
    road = line.buffer(half, cap_style=2, join_style=2)
    return band.difference(road)


def _landmark_windows_off(city_dir: Path | None) -> set[str]:
    out: set[str] = set()
    if city_dir is None:
        return out
    path = Path(city_dir) / "content" / "landmarks.json"
    if not path.is_file():
        return out
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return out
    for lm in data.get("landmarks", []):
        if (lm.get("visual") or {}).get("windows") is False:
            if lm.get("osm"):
                out.add(str(lm["osm"]))
            for key in lm.get("replaced_osm_ids") or []:
                out.add(str(key))
    return out


def build_street_env(frame, work_dir: Path, chunk_root: Path, layers,
                     built, carriageway, water, city_dir: Path | None = None
                     ) -> StreetEnv:
    from .roads import built_up_polygon

    pois = pois_by_id(layers)
    buildings = load_buildings(work_dir, pois, _landmark_windows_off(city_dir))
    built_up = built_up_polygon(layers)
    areas: list[PavedArea] = []
    road_areas: list[PavedArea] = []
    for rec in layers.plazas:
        pts = rec.get("points") or []
        if len(pts) < 3:
            continue
        try:
            poly = Polygon(pts).buffer(0)
        except (ValueError, IndexError):
            continue
        if poly.is_empty:
            continue
        areas.append(PavedArea(
            poly, paving_class(rec.get("tags", {}), "plaza", "plaza"),
            "plaza", rec.get("tags", {}), str(rec.get("id", ""))))
    walk_parts = [a.poly for a in areas]
    for rec in layers.highways:
        tags = rec.get("tags", {})
        cls = road_class(tags)
        if cls in FOOT_HIGHWAYS:
            poly = _foot_buffer(rec)
            if poly is not None and not poly.is_empty:
                areas.append(PavedArea(
                    poly, paving_class(tags, "road", cls), cls, tags,
                    str(rec.get("id", ""))))
                walk_parts.append(poly)
        if cls in CAR_CLASSES:
            pts = rec.get("points") or []
            if len(pts) >= 2:
                try:
                    road_poly = LineString(pts).buffer(
                        car_width(tags) / 2, cap_style=2, join_style=2)
                except Exception:  # noqa: BLE001
                    road_poly = None
                if road_poly is not None and not road_poly.is_empty:
                    road_areas.append(PavedArea(
                        road_poly, paving_class(tags, "road", cls), "road",
                        tags, str(rec.get("id", ""))))
        band = _sidewalk_band(rec, built_up)
        if band is not None and not band.is_empty:
            side = (tags.get("surface:sidewalk") or "").lower()
            side_class = (paving_class({"surface": side}) if side
                          else "slabs")
            areas.append(PavedArea(band, side_class, "sidewalk", tags,
                                   str(rec.get("id", ""))))
            walk_parts.append(band)
    walkable = unary_union(walk_parts) if walk_parts else Polygon()
    paved = unary_union([a.poly for a in areas]) if areas else Polygon()
    return StreetEnv(
        frame=frame, work_dir=work_dir, chunk_root=chunk_root,
        chunk_size=frame.chunk_size, layers=layers, pois=pois,
        buildings=buildings, built=built, carriageway=carriageway,
        water=water, paved_areas=areas, road_areas=road_areas,
        walkable=walkable, paved=paved,
    )
