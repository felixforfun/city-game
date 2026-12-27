"""A1.13 minimap tiles: 256 px WebP tiles at 4/2/1/0.5 m per pixel.

Vector layers are rasterised per tile with PIL: water polygons, parks,
building footprints, rail lines, then roads by class on top (style from
engine/assets/map-style.json; no text labels in v1). Tile (x, y) covers
frame coordinates [x*tw, (x+1)*tw) x [y*tw, (y+1)*tw) with tile world size
tw = 256 * metersPerPixel, indices aligned to the frame origin (x grows
east, y grows south with +z).

Coverage: the hero polygon plus the surrounding ring (area.surrounding
bounds). The build manifest gains the minimap block if present.
"""

from __future__ import annotations

import json
import shutil
from pathlib import Path

from PIL import Image, ImageDraw

ZOOMS = [0, 1, 2, 3]
MPP = [4.0, 2.0, 1.0, 0.5]        # meters per pixel per zoom
TILE_PX = 256
STYLE_PATH = Path(__file__).resolve().parents[3] / "engine" / "assets" / "map-style.json"


def _collect_layers(city, frame, style: dict) -> list[tuple[str, list]]:
    """Layer name -> list of ('poly', coords) / ('line', coords, width_m)."""
    from shapely import wkt as shp_wkt
    from shapely.geometry import LineString, Polygon
    from .inputs import load_layers
    from .ground import classify

    layers = load_layers(city, frame)
    out: list[tuple[str, list]] = []
    bodies_path = city.build_dir / "work/water/bodies.json"
    water = []
    if bodies_path.is_file():
        water = [list(shp_wkt.loads(b["poly"]).exterior.coords)
                 for b in json.loads(bodies_path.read_text())]
    out.append(("water", water))
    parks = []
    for rec in layers.landuse:
        if classify(rec["tags"]) in (1, 2, 3, 10):
            poly = Polygon(rec["points"]).buffer(0)
            if not poly.is_empty:
                parks.append(list(poly.exterior.coords))
    out.append(("parks", parks))
    buildings = []
    for name in ("index.json", "index_osm.json"):
        p = city.build_dir / "work/buildings" / name
        if not p.is_file():
            continue
        for e in json.loads(p.read_text()):
            if e.get("bid") is None or "footprint" not in e:
                continue
            buildings.append(list(shp_wkt.loads(e["footprint"]).exterior.coords))
    out.append(("buildings", buildings))
    rail = []
    for rec in layers.railways:
        rail.append((list(LineString(rec["points"]).coords),
                     style["rail"]["width_m"], style["rail"]["stroke"]))
    out.append(("rail", rail))
    roads = []
    for rec in layers.highways:
        cls = rec["tags"].get("highway", "")
        spec = style["roads"].get(cls, style["roads"]["default"])
        roads.append((list(LineString(rec["points"]).coords),
                      spec["width_m"], spec["stroke"]))
    # minor roads first so bigger ones paint over them
    roads.sort(key=lambda r: r[1])
    out.append(("roads", roads))
    return out


def run_minimap(city, area, work_dir: Path) -> dict:
    from ..frame import Frame

    frame = Frame(city["frame"])
    style = json.loads(STYLE_PATH.read_text())
    draw_layers = _collect_layers(city, frame, style)
    fill_hex = lambda c: tuple(int(c[i:i + 2], 16) for i in (1, 3, 5))

    # Precompute bounding boxes once: the old per-tile loop walked every
    # building/road for every tile (O(tiles x geometries)); with thousands of
    # buildings and hundreds of tiles that hung the real-city minimap build.
    indexed: list[tuple[str, list[tuple[tuple[float, float, float, float], object]]]] = []
    for name, geoms in draw_layers:
        ents = []
        for g in geoms:
            coords = g if name in ("water", "parks", "buildings") else g[0]
            if not coords:
                continue
            xs = [p[0] for p in coords]
            zs = [p[1] for p in coords]
            pad = 0.0 if name in ("water", "parks", "buildings") else g[1] * 0.5
            ents.append(((min(xs) - pad, min(zs) - pad,
                          max(xs) + pad, max(zs) + pad), g))
        indexed.append((name, ents))

    # coverage: hero + surrounding ring bounds
    bounds = area.surrounding.bounds          # (min_x, min_z, max_x, max_z)
    build = city.build_dir
    out_root = build / "minimap"
    shutil.rmtree(out_root, ignore_errors=True)   # fully generated output
    counts: dict[int, int] = {}
    for zoom, mpp in zip(ZOOMS, MPP):
        tw = TILE_PX * mpp
        tx0, ty0 = int(bounds[0] // tw), int(bounds[1] // tw)
        tx1, ty1 = int(bounds[2] // tw), int(bounds[3] // tw)
        zdir = out_root / str(zoom)
        zdir.mkdir(parents=True, exist_ok=True)
        n = 0
        for tx in range(tx0, tx1 + 1):
            for ty in range(ty0, ty1 + 1):
                x0, z0 = tx * tw, ty * tw
                x1, z1 = x0 + tw, z0 + tw
                img = Image.new("RGB", (TILE_PX, TILE_PX),
                                fill_hex(style["background"]))
                d = ImageDraw.Draw(img)
                for name, ents in indexed:
                    spec = style[name]
                    for bbox, g in ents:
                        if bbox[2] < x0 or bbox[0] > x1 \
                                or bbox[3] < z0 or bbox[1] > z1:
                            continue
                        if name in ("water", "parks", "buildings"):
                            pts = [(round((px - x0) / mpp),
                                    round((pz - z0) / mpp))
                                   for px, pz in g]
                            d.polygon(pts, fill=fill_hex(spec["fill"]),
                                      outline=(fill_hex(spec["stroke"])
                                               if name == "buildings"
                                               else None))
                        else:
                            line, width_m, stroke = g
                            _draw_line(d, line,
                                       {"width_m": width_m, "stroke": stroke},
                                       x0, z0, mpp)
                img.save(zdir / f"{tx}_{ty}.webp", "WEBP", quality=90)
                n += 1
        counts[zoom] = n
    block = {"tiles": "minimap/{z}/{x}_{y}.webp", "zooms": ZOOMS,
             "metersPerPixel": MPP}
    manifest_p = build / "manifest.json"
    if manifest_p.is_file():
        manifest = json.loads(manifest_p.read_text())
        manifest["minimap"] = block
        manifest_p.write_text(json.dumps(manifest, indent=1))
    qa = {"tiles": sum(counts.values()), "per_zoom": counts,
          "coverage_bounds": [round(v, 1) for v in bounds]}
    out_qa = work_dir / "minimap"
    out_qa.mkdir(parents=True, exist_ok=True)
    (out_qa / "qa.json").write_text(json.dumps(qa, indent=1))
    return qa


def _draw_line(d: ImageDraw.ImageDraw, coords, spec, x0: float, z0: float,
               mpp: float) -> None:
    pts = [((px - x0) / mpp, (pz - z0) / mpp) for px, pz in coords]
    width = max(1, round(spec["width_m"] / mpp))
    if all(px < -width or px > TILE_PX + width or pz < -width
           or pz > TILE_PX + width for px, pz in pts):
        return
    colour = tuple(int(spec["stroke"][i:i + 2], 16) for i in (1, 3, 5))
    if len(pts) == 1:
        r = width / 2
        d.ellipse([pts[0][0] - r, pts[0][1] - r, pts[0][0] + r,
                   pts[0][1] + r], fill=colour)
        return
    d.line(pts, fill=colour, width=width, joint="curve")
