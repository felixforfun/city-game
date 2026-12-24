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


def road_class(tags: dict[str, str]) -> str:
    return tags.get("highway", "")


def surface_class(tags: dict[str, str]) -> str:
    """One of the playbook surface classes (or a bridge/deck special)."""
    surface = (tags.get("surface") or "").lower()
    if surface in ("sett", "cobblestone"):
        return "sett"
    if surface in ("paving_stones", "asphalt", "gravel"):
        return surface
    return DEFAULT_SURFACE.get(road_class(tags), "asphalt")


def car_width(tags: dict[str, str]) -> float:
    """`width` tag > lanes x 3.25 > class default."""
    width = (tags.get("width") or "").strip().replace("m", "")
    try:
        return float(width)
    except ValueError:
        pass
    try:
        return float(tags["lanes"]) * 3.25
    except (KeyError, ValueError):
        return CLASS_DEFAULT_WIDTH.get(road_class(tags), 5.5)


def sidewalk_widths(tags: dict[str, str], built_up: bool) -> tuple[float, float]:
    """(left, right) sidewalk widths: 2 m per side when tagged or defaulted.

    `sidewalk=separate` means the sidewalk is its own mapped way -> 0 here.
    """
    both = tags.get("sidewalk", "")
    if both == "separate" or tags.get("sidewalk:both") == "separate":
        return 0.0, 0.0
    sides: list[float] = []
    for side in ("left", "right"):
        explicit = tags.get(f"sidewalk:{side}", both)
        if explicit in ("yes", "both", "left", "right", "side"):
            sides.append(2.0)
        elif road_class(tags) in SIDEWALK_AUTO and built_up:
            sides.append(2.0)
        else:
            sides.append(0.0)
    return sides[0], sides[1]


def has_sidewalk(widths: tuple[float, float]) -> bool:
    return any(w > 0 for w in widths)
