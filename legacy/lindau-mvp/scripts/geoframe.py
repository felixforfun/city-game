"""Shared georeferencing frame for the Lindau Maximilianstraße prototype.

All dataset converters (LoD2 CityGML, DGM1 terrain, OSM) must map into this
single frame so the game's street corridor matches the real street.

Origin: centroid of the mapped Maximilianstraße pedestrian section
(OpenStreetMap way 54613401), in EPSG:25832 / UTM zone 32N (ETRS89).
Rotation: the street's principal axis, measured from the way's geometry
(principal-component fit, bearing 70.61 deg clockwise from north), becomes
the game's Z axis. X is perpendicular to the street (positive = right of
the walking direction, i.e. roughly SSE), Y is elevation.

The street is not perfectly straight: its geometry deviates from this axis
by up to ~9 m (mean ~4 m). The corridor geometry imported from LoD2 keeps
the real curvature; only axis-based filters and the fallback street are
straight-line approximations.
"""
import math

E0 = 551462.5          # UTM32N easting of frame origin (street midpoint)
N0 = 5266103.6         # UTM32N northing of frame origin
BEARING_DEG = 70.61    # street axis, degrees clockwise from geographic north

_sin = math.sin(math.radians(BEARING_DEG))
_cos = math.cos(math.radians(BEARING_DEG))


def to_utm(lat, lon):
    """WGS84 lat/lon -> EPSG:25832 (easting, northing)."""
    from pyproj import Transformer
    tr = Transformer.from_crs("EPSG:4326", "EPSG:25832", always_xy=True)
    return tr.transform(lon, lat)


def to_game(e, n):
    """UTM32N easting/northing -> game-plane (X, Z) metres."""
    de = e - E0
    dn = n - N0
    x = de * _cos - dn * _sin    # perpendicular to street
    z = de * _sin + dn * _cos    # along street
    return (x, z)


def game_to_utm(x, z):
    """Game-plane (X, Z) -> UTM32N (easting, northing)."""
    de = x * _cos + z * _sin
    dn = -x * _sin + z * _cos
    return (E0 + de, N0 + dn)


def origin_latlon():
    """Frame origin as WGS84 (lat, lon), for metadata only."""
    from pyproj import Transformer
    tr = Transformer.from_crs("EPSG:25832", "EPSG:4326", always_xy=True)
    lon, lat = tr.transform(E0, N0)
    return (lat, lon)
