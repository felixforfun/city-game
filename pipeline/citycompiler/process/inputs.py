"""Shared build-stage inputs: OSM layers from the city's configured source."""

from __future__ import annotations

from ..frame import Frame


def load_layers(city, frame: Frame, clip=None):
    """Typed OSM layers for a city (fixture extract or cached Overpass XML).

    `clip` (frame-coordinate shapely polygon) restricts the data to the build
    area before to_layers — Overpass extracts contain complete ways that can
    span the whole region (see osm_parse.clip_osm).
    """
    from ..sources import osm_parse

    cfg = city["sources"].get("osm", {})
    method = cfg.get("method", "overpass")
    if method == "fixture":
        path = city.dir / cfg["extract"]
        return osm_parse.to_layers(osm_parse.parse_osm(path), frame)
    osm = None
    for path in sorted((city.dir / "cache" / "osm_overpass").glob("*.osm")):
        data = osm_parse.parse_osm(path)
        osm = data if osm is None else osm.merge(data)
    if osm is None:
        raise RuntimeError(f"{city.id}: no cached OSM extract; run fetch first")
    if clip is not None:
        osm = osm_parse.clip_osm(osm, clip, frame)
    return osm_parse.to_layers(osm, frame)
