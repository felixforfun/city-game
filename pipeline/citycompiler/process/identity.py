"""B4/A2.4 building visual identity: facade style index + wall tint.

Reads ``content/identity.json`` when the city pack has one and maps each
building deterministically (by its build id and OSM tags) to a facade
style (index into the engine style catalog) and a linear-RGBA wall tint.
Without an identity file buildings keep style 0 and white, preserving the
pre-B4 build output.
"""

from __future__ import annotations

import json
from pathlib import Path

import numpy as np

# Must match the engine facade style catalog order (engine/src/world/facade-styles.ts).
STYLE_INDEX = {
    "plaster_old_town": 0,
    "gruenderzeit_stone": 1,
    "timber_frame": 2,
    "modern_render": 3,
    "postwar_block": 4,
    "brick_industrial": 5,
    "villa": 6,
    "glass_office": 7,
}

_CACHE: dict[tuple[str, int], dict | None] = {}
_WHITE = np.array([1.0, 1.0, 1.0, 1.0], dtype=np.float32)
_FUNCTION_KEYS = ("amenity", "shop", "office", "tourism", "leisure", "craft")
_SHOP_AMENITIES = {
    "cafe", "restaurant", "pub", "bar", "biergarten", "fast_food",
    "ice_cream", "bakery", "bank", "pharmacy", "marketplace",
}
# ER-009: fractional _style values select the glazed shopfront atlas rows
# (3 wide display, 4 door+sidelight, 5 transom). Zero keeps the old front.
_SHOPFRONT_FRACTIONS = (0.1, 0.2, 0.3)


def _hash_unit(n: int) -> float:
    x = (n * 2654435761 + 12345) & 0x7FFFFFFF
    x ^= x >> 13
    x = (x * 1274126177) & 0x7FFFFFFF
    return x / float(0x80000000)


def load_identity(city) -> dict | None:
    path = Path(city.dir) / "content" / "identity.json"
    if not path.is_file():
        return None
    key = (str(path), path.stat().st_mtime_ns)
    if key not in _CACHE:
        _CACHE[key] = json.loads(path.read_text())
    return _CACHE[key]


def _hex_linear_rgba(hex_color: str) -> np.ndarray:
    h = hex_color.lstrip("#")
    rgb = [int(h[i:i + 2], 16) / 255.0 for i in (0, 2, 4)]
    lin = [c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
           for c in rgb]
    return np.array([lin[0], lin[1], lin[2], 1.0], dtype=np.float32)


def _rule_matches(rule: dict, tags: dict) -> bool:
    if "district" in rule:
        if tags.get("district") != rule["district"]:
            return False
    if "age" in rule:
        if tags.get("age") != rule["age"]:
            return False
    if "buildingType" in rule:
        if tags.get("building") != rule["buildingType"]:
            return False
    if "buildingFunction" in rule:
        want = rule["buildingFunction"]
        if not any(tags.get(k) == want for k in _FUNCTION_KEYS):
            return False
    return True


def _pick_style(identity: dict, tags: dict, bid: int) -> int:
    rules = [r for r in identity.get("styleMix", []) if _rule_matches(r, tags)]
    if not rules:
        return 0
    weights = [max(0.0, float(r.get("weight", 1.0))) for r in rules]
    total = sum(weights)
    if total <= 0:
        idx = int(_hash_unit(bid + 31) * len(rules)) % len(rules)
    else:
        target = _hash_unit(bid + 31) * total
        acc = 0.0
        idx = len(rules) - 1
        for i, w in enumerate(weights):
            acc += w
            if target < acc:
                idx = i
                break
    return STYLE_INDEX.get(rules[idx].get("style", ""), 0)


def _pick_tint(identity: dict, bid: int) -> np.ndarray:
    pal = (identity.get("palettes") or {}).get("walls") or {}
    colors = pal.get("colors") or []
    if not colors:
        return _WHITE
    weights = pal.get("weights") or [1.0] * len(colors)
    if len(weights) != len(colors):
        weights = [1.0] * len(colors)
    weights = [max(0.0, float(w)) for w in weights]
    total = sum(weights)
    if total <= 0:
        return _hex_linear_rgba(colors[0])
    target = _hash_unit(bid + 101) * total
    acc = 0.0
    chosen = colors[-1]
    for color, w in zip(colors, weights):
        acc += w
        if target < acc:
            chosen = color
            break
    return _hex_linear_rgba(chosen)


def _is_shop(tags: dict) -> bool:
    if tags.get("shop"):
        return True
    return tags.get("amenity") in _SHOP_AMENITIES


def assign_identity(city, tags: dict, bid: int) -> tuple[float, np.ndarray]:
    """Return (style index, linear RGBA wall tint) for one building."""
    identity = load_identity(city)
    if not identity:
        return 0.0, _WHITE.copy()
    style = _pick_style(identity, tags, bid)
    if _is_shop(tags):
        frac = _SHOPFRONT_FRACTIONS[(bid % len(_SHOPFRONT_FRACTIONS))]
        style = float(style) + frac
    return float(style), _pick_tint(identity, bid)
