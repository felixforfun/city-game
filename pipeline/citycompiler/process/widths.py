"""Width, surface class and sidewalk rules for roads (A1.5 item 1)."""

from __future__ import annotations

# metres, per playbook A1.5
CLASS_DEFAULT_WIDTH = {
    "motorway": 14.0, "trunk": 12.0, "primary": 10.0, "secondary": 8.5,
    "tertiary": 7.5, "unclassified": 5.5, "residential": 6.0,
    "living_street": 5.0, "service": 4.0, "pedestrian": 6.0, "track": 3.0,
    "cycleway": 2.0, "footway": 2.0, "path": 1.5, "steps": 2.0,
}
# highway classes "residential and above" get sidewalks by default
SIDEWALK_AUTO = {"motorway": False, "trunk": True, "primary": True,
                 "secondary": True, "tertiary": True, "unclassified": True,
                 "residential": True, "living_street": True}
CAR_DRIVABLE = {"motorway", "trunk", "primary", "secondary", "tertiary",
                "unclassified", "residential", "living_street", "service"}
SURFACES = ("asphalt", "sett", "cobblestone", "paving_stones", "gravel")
DEFAULT_SURFACE = {"footway": "gravel", "path": "gravel", "steps": "gravel",
                   "track": "gravel", "pedestrian": "paving_stones",
                   "cycleway": "asphalt"}
CYCLE_LANE_WIDTH = 1.5    # advisory/exclusive cycle lane on the carriageway


def road_class(tags: dict[str, str]) -> str:
    return tags.get("highway", "")


PAVING_CLASSES = ("asphalt", "fan_cobble", "small_setts", "slabs", "gravel")


def paving_class(tags: dict[str, str], kind: str = "road",
                 cls: str = "") -> str:
    """ER-010 paving texture class from OSM surface/highway tags.

    Pedestrian squares/lanes with no explicit surface default to fan cobble,
    footways to slabs, carriageways to asphalt; explicit tags win.
    """
    surface = (tags.get("surface") or "").lower()
    if surface in ("cobblestone", "cobblestone:flattened", "unhewn_cobblestone"):
        return "fan_cobble"
    if surface == "sett":
        return "small_setts"
    if surface == "paving_stones":
        return "slabs"
    if surface in ("asphalt", "concrete", "concrete:lanes"):
        return "asphalt"
    if surface in ("gravel", "fine_gravel", "pebblestone", "dirt", "ground",
                   "grass", "sand", "wood", "compacted"):
        return "gravel"
    hw = tags.get("highway", "")
    if kind == "plaza":
        return "fan_cobble"
    if cls in ("pedestrian", "pedestrian_zone", "living_street") or hw in (
            "pedestrian", "pedestrian_zone", "living_street"):
        return "fan_cobble"
    if cls in ("footway", "path", "steps", "cycleway", "track") or hw in (
            "footway", "path", "steps", "cycleway", "track"):
        return "slabs" if cls in ("footway", "path") else "small_setts"
    if kind in ("platform", "pier", "quay"):
        return "slabs"
    return "asphalt"


def sidewalk_paving(tags: dict[str, str], base: str) -> str:
    """Sidewalk band paving: explicit surface:sidewalk, else paved class."""
    side = (tags.get("surface:sidewalk") or "").lower()
    if side:
        mapped = paving_class({"surface": side})
        if mapped != "asphalt" or side == "asphalt":
            return mapped
    if base in ("fan_cobble", "small_setts", "slabs"):
        return base
    return "slabs"


def surface_class(tags: dict[str, str]) -> str:
    """One of the playbook surface classes (or a bridge/deck special)."""
    surface = (tags.get("surface") or "").lower()
    if surface in ("sett", "cobblestone"):
        return "sett"
    if surface in ("paving_stones", "asphalt", "gravel"):
        return surface
    return DEFAULT_SURFACE.get(road_class(tags), "asphalt")


def _cycle_lanes(tags: dict[str, str]) -> int:
    """Count mapped cycle lanes that widen the carriageway.

    A one-way street tagged `lanes=1` plus `cycleway:right=lane` is wider
    than 3.25 m: the cycle lane is part of the same paved carriageway.
    """
    both = tags.get("cycleway:both")
    count = 0
    for side in ("left", "right"):
        v = tags.get(f"cycleway:{side}")
        if v is None:
            v = both
        if v == "lane":
            count += 1
    if count == 0 and tags.get("cycleway") == "lane":
        count = 1
    return count


def car_width(tags: dict[str, str]) -> float:
    """`width` tag > lanes x 3.25 (+ cycle lanes) > class default."""
    width = (tags.get("width") or "").strip().replace("m", "")
    try:
        return float(width)
    except ValueError:
        pass
    try:
        base = float(tags["lanes"]) * 3.25
        return base + _cycle_lanes(tags) * CYCLE_LANE_WIDTH
    except (KeyError, ValueError):
        return CLASS_DEFAULT_WIDTH.get(road_class(tags), 5.5)


def sidewalk_widths(tags: dict[str, str], built_up: bool) -> tuple[float, float]:
    """(left, right) sidewalk widths: 2 m per side when tagged or defaulted.

    `separate` / `no` / `none` on either side means no generated sidewalk
    band there (a separate mapped footway supplies the pavement). Explicit
    side tags override the class default; `sidewalk=left|right` applies only
    to that side.
    """
    both = tags.get("sidewalk", "")
    if both == "separate" or tags.get("sidewalk:both") == "separate":
        return 0.0, 0.0
    sides: list[float] = []
    for side in ("left", "right"):
        explicit = tags.get(f"sidewalk:{side}")
        if explicit is None:
            if both in ("left", "right"):
                explicit = "yes" if side == both else "no"
            else:
                explicit = both
        if explicit in ("separate", "no", "none"):
            sides.append(0.0)
        elif explicit in ("yes", "both", "left", "right", "side"):
            sides.append(2.0)
        elif road_class(tags) in SIDEWALK_AUTO and built_up:
            sides.append(2.0)
        else:
            sides.append(0.0)
    return sides[0], sides[1]


def has_sidewalk(widths: tuple[float, float]) -> bool:
    return any(w > 0 for w in widths)
