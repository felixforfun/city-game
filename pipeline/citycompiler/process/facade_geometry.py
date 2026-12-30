"""Facade/wall helpers for street dressing (ER-002..ER-025).

Builds lightweight building models from the buildings stage index and links
POIs to the nearest footprint within LINK_DIST, mirroring meta.run_pois.
Wall frames use engine convention: local +Z is outward normal, local +X runs
along the wall; rot = atan2(nx, nz).
"""

from __future__ import annotations

import json
import math
from dataclasses import dataclass, field
from pathlib import Path

from shapely import wkt as shp_wkt
from shapely.geometry import LineString, Point, Polygon

LINK_DIST = 10.0
SHOP_AMENITIES = {
    "cafe", "restaurant", "pub", "bar", "biergarten", "fast_food",
    "ice_cream", "bakery", "bank", "pharmacy", "marketplace",
}
SEATING_AMENITIES = {
    "cafe", "restaurant", "pub", "bar", "biergarten", "ice_cream", "fast_food",
}


@dataclass
class Wall:
    a: tuple[float, float]
    b: tuple[float, float]
    length: float
    mid: tuple[float, float]
    tx: float
    tz: float
    nx: float
    nz: float
    yaw: float

    def point_at(self, s: float, outward: float = 0.0) -> tuple[float, float]:
        """Point s metres from wall midpoint along tangent, offset outward."""
        x = self.mid[0] + self.tx * s + self.nx * outward
        z = self.mid[1] + self.tz * s + self.nz * outward
        return x, z


@dataclass
class Building:
    bid: int
    osm_id: str
    source: str
    footprint: Polygon
    centroid: tuple[float, float]
    tags: dict
    levels: int
    chunk: str
    walls: list[Wall] = field(default_factory=list)
    windows: bool = True
    poi: str | None = None

    def nearest_wall(self, x: float, z: float) -> tuple[Wall, float, float] | None:
        """Closest wall, along-tangent offset from midpoint, and distance."""
        best = None
        pt = Point(x, z)
        for wall in self.walls:
            line = LineString([wall.a, wall.b])
            along = max(-wall.length / 2,
                        min(wall.length / 2, (x - wall.mid[0]) * wall.tx
                            + (z - wall.mid[1]) * wall.tz))
            px, pz = wall.point_at(along)
            d = math.hypot(x - px, z - pz)
            if best is None or d < best[1]:
                best = (wall, d, along)
        return best


def _levels(tags: dict) -> int:
    try:
        return max(1, int(float(str(tags.get("building:levels", "2")))))
    except (TypeError, ValueError):
        return 2


def _make_walls(poly: Polygon, centroid: tuple[float, float]) -> list[Wall]:
    walls: list[Wall] = []
    ring = list(poly.exterior.coords)
    cx, cz = centroid
    for (ax, az), (bx, bz) in zip(ring[:-1], ring[1:]):
        dx, dz = bx - ax, bz - az
        length = math.hypot(dx, dz)
        if length < 0.6:
            continue
        tx, tz = dx / length, dz / length
        nx, nz = -tz, tx
        mx, mz = (ax + bx) / 2, (az + bz) / 2
        if (mx - cx) * nx + (mz - cz) * nz < 0:
            nx, nz = -nx, -nz
        yaw = math.atan2(nx, nz)
        walls.append(Wall((ax, az), (bx, bz), length, (mx, mz),
                          tx, tz, nx, nz, yaw))
    return walls


def load_buildings(work_dir: Path, pois: dict[str, dict] | None = None,
                   windows_off_ids: set[str] | None = None
                   ) -> list[Building]:
    """Load building polygons/walls from work/buildings indexes."""
    off = windows_off_ids or set()
    out: list[Building] = []
    poi_list = list(pois.items()) if pois else []
    poi_tree = None
    if poi_list:
        from shapely.strtree import STRtree
        poi_tree = STRtree([Point(p["x"], p["z"]) for _, p in poi_list])
    for idx_name, source in (("index.json", "lod2"),
                             ("index_osm.json", "osm")):
        path = work_dir / "buildings" / idx_name
        if not path.is_file():
            continue
        for entry in json.loads(path.read_text()):
            if entry.get("bid") is None or not entry.get("footprint"):
                continue
            try:
                poly = shp_wkt.loads(entry["footprint"])
            except Exception:  # noqa: BLE001 - malformed source geometry
                continue
            if poly.is_empty or poly.area < 1.0:
                continue
            centroid = entry.get("centroid") or [poly.centroid.x, poly.centroid.y]
            cx, cz = float(centroid[0]), float(centroid[1])
            tags = entry.get("tags") or {}
            osm_id = str(entry.get("id", ""))
            matched = str(entry.get("matched", "") or "")
            windows = not ({osm_id, matched} & off)
            walls = _make_walls(poly, (cx, cz))
            b = Building(
                bid=int(entry["bid"]), osm_id=osm_id, source=source,
                footprint=poly, centroid=(cx, cz), tags=tags,
                levels=_levels(tags), chunk=str(entry.get("chunk", "")),
                walls=walls, windows=windows,
            )
            if poi_tree is not None:
                best = None
                for idx in sorted(poi_tree.query(
                        poly, predicate="dwithin", distance=LINK_DIST).tolist()):
                    pid, poi = poi_list[int(idx)]
                    d = poly.distance(Point(poi["x"], poi["z"]))
                    if d <= LINK_DIST and (best is None or d < best[1]):
                        best = (pid, d)
                if best is not None:
                    b.poi = best[0]
            out.append(b)
    return out


def pois_by_id(layers) -> dict[str, dict]:
    """Canonical POI records keyed like meta (`poi_osm_n100001`)."""
    out: dict[str, dict] = {}
    for rec in layers.pois:
        tags = rec.get("tags", {})
        if not any(k in tags for k in ("amenity", "shop", "tourism",
                                        "historic", "craft", "office")):
            continue
        pts = rec.get("points") or []
        if not pts:
            continue
        if len(pts) == 1:
            x, z = pts[0][0], pts[0][1]
        else:
            try:
                poly = Polygon(pts).buffer(0)
            except Exception:  # noqa: BLE001
                poly = Polygon()
            if not poly.is_empty:
                c = poly.centroid
                x, z = c.x, c.y
            else:
                line = LineString(pts)
                x, z = line.interpolate(0.5, normalized=True).coords[0][:2]
        pid = f"poi_osm_{str(rec['id']).replace('/', '')}"
        out[pid] = {"id": pid, "osm": rec["id"], "x": float(x), "z": float(z),
                    "tags": tags, "rec": rec}
    return out


def linked_building(buildings: list[Building], pid: str,
                    x: float, z: float) -> Building | None:
    for b in buildings:
        if b.poi == pid:
            return b
    best: tuple[float, Building] | None = None
    pt = Point(x, z)
    for b in buildings:
        d = b.footprint.distance(pt)
        if d <= LINK_DIST and (best is None or d < best[0]):
            best = (d, b)
    return best[1] if best else None


def is_shop_tags(tags: dict) -> bool:
    return bool(tags.get("shop")) or (
        tags.get("amenity") in SHOP_AMENITIES and
        tags.get("amenity") not in ("fountain", "bench", "waste_basket")
    )


def wall_anchor(building: Building, x: float, z: float,
                margin: float = 0.25) -> tuple[Wall, float] | None:
    """Nearest wall to a POI and along-tangent offset clamped to the bay."""
    hit = building.nearest_wall(x, z)
    if hit is None:
        return None
    wall, _d, along = hit
    half = max(0.0, wall.length / 2 - margin)
    return wall, max(-half, min(half, along))
