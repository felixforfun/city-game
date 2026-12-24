"""Shared build-stage inputs: OSM layers from the city's configured source."""

from __future__ import annotations

from ..frame import Frame


def load_layers(city, frame: Frame):
    """Typed OSM layers for a city (fixture extract or cached Overpass XML)."""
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
    return osm_parse.to_layers(osm, frame)
