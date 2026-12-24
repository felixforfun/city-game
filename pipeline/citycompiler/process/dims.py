"""A1.R3 measured dimensions for landmarks.

`research dims <lm_id> [--write]`:
- Resolves the landmark's LoD2 building (content/landmarks.json.lod2_ids)
  or its OSM footprint from the build index.
- From the LoD2 semantics: oriented width/depth (minimum rotated
  rectangle of the ground surface, long side = width), eave height
  (top of wall surfaces), ridge/max height (roof surface top or
  height attribute), roof type (gml roof_type or the OSM roof:shape tag).
- Prints the `measured` JSON; `--write` merges it into
  content/landmarks.json (never overwrites fields that already exist
  with a different source).
"""

from __future__ import annotations

import json
from pathlib import Path

ROOF_ALIAS = {"pyramidal": "pyramid", "pyramid": "pyramid",
              "gabled": "gabled", "gable": "gabled", "hipped": "hipped",
              "hip": "hipped", "flat": "flat", "dome": "dome",
              "quadruple_saltbox": "gabled", "round": "dome",
              "skillion": "shed", "saltbox": "gabled", "mansard": "hipped"}


def _lod2_building(city, entry: dict):
    """CityGmlBuilding for the landmark, via lod2_ids or the osm index."""
    from ..sources.lod2_citygml import read_lod2

    cfg = city["sources"].get("buildings", {})
    folder = (cfg.get("params") or {}).get("folder")
    if not folder:
        return None, []
    gml_paths = sorted((city.dir / folder).glob("*.gml"))
    if not gml_paths:
        return None, []
    wanted = list(entry.get("lod2_ids") or [])
    for path in gml_paths:
        for b in read_lod2(path):
            if b.gml_id in wanted:
                return b, []
    return None, wanted


def _roof_shape_from_osm(city, entry: dict) -> str | None:
    ref = (entry.get("ref") or {}).get("osm")
    if not ref:
        return None
    idx_p = city.build_dir / "work/buildings/index.json"
    if idx_p.is_file():
        for e in json.loads(idx_p.read_text()):
            if e.get("matched") == ref and e.get("tags", {}).get("roof:shape"):
                return e["tags"]["roof:shape"]
    from .inputs import load_layers
    from ..frame import Frame

    kind, num = ref.split("/", 1)
    if kind == "w":
        for rec in load_layers(city, Frame(city["frame"])).buildings:
            if rec["id"] == ref:
                return rec["tags"].get("roof:shape")
    return None


def measure(entry: dict, building) -> dict:
    """landmarks.json.measured dict from LoD2 semantics."""
    from shapely.geometry import Polygon
    from shapely.ops import unary_union

    ground = [p for p in building.polygons if p.kind == "GroundSurface"]
    walls = [p for p in building.polygons if p.kind == "WallSurface"]
    roofs = [p for p in building.polygons if p.kind == "RoofSurface"]
    plan = unary_union([Polygon([(c[0], c[1]) for c in p.outer])
                        for p in (ground or roofs or building.polygons)])
    rect = plan.minimum_rotated_rectangle
    coords = list(rect.exterior.coords)
    sides = sorted((( (dx2 - dx) ** 2 + (dy2 - dy) ** 2) ** 0.5
                    for (dx, dy), (dx2, dy2) in zip(coords, coords[1:])),
                   reverse=True)
    w, d = sides[0], sides[-1]          # two long + two short sides

    def zmax(polys) -> float | None:
        zs = [c[2] for p in polys for c in p.outer if len(c) > 2]
        return round(max(zs), 2) if zs else None

    h0 = zmax(ground) or 0.0
    eave = zmax(walls)
    ridge = zmax(roofs)
    height = ridge or eave
    if building.height_m:
        height = max(height or 0, float(building.height_m))
    roof = building.roof_type or None
    if roof is None and roofs:
        # eave = lowest roof-edge height, ridge = highest (sloped if unequal)
        roof_z = [c[2] for p in roofs for c in p.outer if len(c) > 2]
        roof_eave = min(roof_z)
        if max(roof_z) > roof_eave:
            roof = "gabled" if len(roofs) <= 2 else "hipped"
    measured = {"w": round(w, 2), "d": round(d, 2),
                "h": round((height - h0) if height is not None else 0, 2),
                "roof": ROOF_ALIAS.get(roof or "", roof or "flat"),
                "source": "lod2"}
    if roofs and ridge is not None and eave is not None:
        roof_eave = round(min(c[2] for p in roofs for c in p.outer
                              if len(c) > 2), 2)
        if ridge > max(roof_eave, eave) and ridge > h0:
            measured["eave_h"] = round(min(roof_eave, eave) - h0, 2)
            measured["ridge_h"] = round(ridge - h0, 2)
    return measured


def run(city, lm_id: str, write: bool = False) -> dict:
    path = city.dir / "content" / "landmarks.json"
    entries = json.loads(path.read_text()).get("landmarks", [])
    entry = next((e for e in entries if e["id"] == lm_id), None)
    if entry is None:
        raise SystemExit(f"research dims: unknown landmark {lm_id!r}")
    building, _ = _lod2_building(city, entry)
    if building is None:
        raise SystemExit(f"research dims: no LoD2 building for {lm_id}")
    measured = measure(entry, building)
    osm_shape = _roof_shape_from_osm(city, entry)
    if osm_shape and measured["roof"] == "flat":
        measured["roof"] = ROOF_ALIAS.get(osm_shape, osm_shape)
    if write:
        old = entry.get("measured") or {}
        if old == measured:
            print("research dims: measured already up to date")
        elif old.get("source") not in (None, "lod2"):
            print(f"research dims: keeping existing measured "
                  f"(source={old.get('source')})")
        else:
            entry["measured"] = measured
            path.write_text(json.dumps({"landmarks": entries}, indent=2)
                            + "\n")
            print(f"research dims: written into {path.relative_to(city.dir)}")
    print(json.dumps(measured, indent=1))
    return measured
