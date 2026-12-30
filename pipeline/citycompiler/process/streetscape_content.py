"""Optional content/streetscape.json loader and defaults (ER-002..ER-025).

The file is optional: without it only OSM-derived data drives the
streetscape (outdoor seating furniture, mapped racks/barriers, ground
details). Content switches opt into seeded facade dressing and POI-keyed
props. Schema: schemas/streetscape.schema.json.
"""

from __future__ import annotations

import json
from pathlib import Path


def load_streetscape(city) -> dict:
    path = Path(city.dir) / "content" / "streetscape.json"
    if not path.is_file():
        return {}
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}
    return data if isinstance(data, dict) else {}


def section(st: dict, key: str) -> dict:
    value = st.get(key)
    return value if isinstance(value, dict) else {}


def items(st: dict, key: str) -> list[dict]:
    value = st.get(key)
    if not isinstance(value, list):
        return []
    return [v for v in value if isinstance(v, dict) and isinstance(v.get("poi"), str)]


def flag(st: dict, key: str, default: bool) -> bool:
    value = section(st, key).get("enabled")
    return default if not isinstance(value, bool) else value


def poi_scope(st: dict, key: str) -> set[str] | None:
    """Optional POI allowlist for a global or facade section.

    Absent ``pois`` means no restriction; an explicit list (including an
    empty one) limits the section to those POI ids.
    """
    raw = section(st, key).get("pois")
    if not isinstance(raw, list):
        return None
    return {v for v in raw if isinstance(v, str) and v.startswith("poi_")}


def chance(st: dict, key: str, default: float) -> float:
    value = section(st, key).get("chance")
    if isinstance(value, (int, float)) and not isinstance(value, bool):
        return max(0.0, min(1.0, float(value)))
    return default


def terrace_furnish(st: dict) -> bool:
    value = section(st, "cafe_terraces").get("furnish")
    return True if not isinstance(value, bool) else value


def terrace_barriers(st: dict) -> tuple[bool, str]:
    """(enabled, style) for terrace barrier loops."""
    root = st.get("terrace_barriers")
    if isinstance(root, bool):
        return root, "auto"
    opt = section(st, "terrace_barriers")
    if opt:
        enabled = opt.get("enabled", True)
        style = opt.get("style", "auto")
    else:
        cafe = section(st, "cafe_terraces").get("barriers")
        if isinstance(cafe, bool):
            enabled, style = cafe, "auto"
        elif isinstance(cafe, str):
            enabled, style = True, cafe
        else:
            enabled, style = True, "auto"
    if style not in ("auto", "wood", "trough", "glass"):
        style = "auto"
    return bool(enabled), str(style)


def closed_umbrella_chance(st: dict) -> float:
    value = section(st, "cafe_terraces").get("closed_umbrella_chance")
    if isinstance(value, (int, float)) and not isinstance(value, bool):
        return max(0.0, min(1.0, float(value)))
    return 0.2


def ground_option(st: dict, key: str) -> tuple[bool, bool]:
    """(enabled, allow_asphalt) for a ground detail kind.

    Absent option means enabled on non-asphalt paved ground only; an explicit
    true seeds the detail onto asphalt carriageways as well; false disables.
    """
    details = st.get("ground_details")
    if not isinstance(details, dict) or key not in details:
        return True, False
    value = details.get(key)
    if isinstance(value, bool):
        return value, value
    return True, False
