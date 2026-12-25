"""M2 legacy regression: the Lindau build keeps the legacy corridor's frame.

The legacy prototype (`legacy/lindau-mvp/assets/lod2-buildings.json`,
Bavarian LDBV LoD2 CityGML) stores 176 buildings in a legacy frame:
[dx, up, dz] offsets rotated by `bearingDeg` around an origin given both
as lat/lon and UTM32 (e0/n0). This test transforms each legacy
GroundSurface centroid into the current frame (city.yaml frame origin)
and checks the fit against the current build's footprints
(work/buildings/index.json).

The two builds use DIFFERENT footprint sources (LDBV survey polygons vs
OSM `building=*`), so per-building centroids legitimately scatter
~1.5 m (PLAYBOOK_FEEDBACK 2026-12-25). What a frame regression would
break — and what this test pins — is the global fit:

- mean displacement < 0.5 m (hand-tuned legacy bearing/origin still fits,
  no rotation or translation drift), and
- >= 85 % of legacy buildings have a current building within 5 m
  (no gross flip: the wrong sign convention gives medians of 6-7 m).

Runs only when the lindau build exists; skips otherwise (fixture boxes).
"""

from __future__ import annotations

import json
import math
from pathlib import Path

import pytest
from shapely import wkt as shp_wkt

ROOT = Path(__file__).resolve().parents[2]
LEGACY = ROOT / "legacy" / "lindau-mvp" / "assets" / "lod2-buildings.json"
CITY = ROOT / "cities" / "lindau"

pytestmark = pytest.mark.skipif(
    not LEGACY.exists() or not (CITY / "build" / "work").exists(),
    reason="legacy asset or lindau build not present",
)


def _legacy_centroids() -> list[tuple[float, float]]:
    data = json.loads(LEGACY.read_text())
    out = []
    for building in data["buildings"]:
        pts = [
            v
            for surface in building["surfaces"]
            if surface["type"] == "GroundSurface"
            for v in surface["vertices"]
        ]
        if pts:
            out.append(
                (
                    sum(p[0] for p in pts) / len(pts),
                    sum(p[2] for p in pts) / len(pts),
                ),
            )
    return out


def _to_frame(cents: list[tuple[float, float]]) -> list[tuple[float, float]]:
    data = json.loads(LEGACY.read_text())
    origin = data["origin"]
    b = math.radians(origin["bearingDeg"])
    cb, sb = math.cos(b), math.sin(b)
    # legacy convention (verified: wrong signs give 6-7 m medians):
    # east = e0 + dx*cos + dz*sin, north = n0 - dx*sin + dz*cos,
    # current frame z = -(north - origin_n).
    out = []
    for dx, dz in cents:
        e = origin["e0"] + dx * cb + dz * sb
        n = origin["n0"] - dx * sb + dz * cb
        out.append((e - 551500.0, -(n - 5266100.0)))
    return out


def _current_centroids() -> list[tuple[float, float]]:
    index = json.loads((CITY / "build" / "work" / "buildings" / "index.json").read_text())
    # LoD2 entries filtered out as bridge stand-ins carry no footprint
    # (e.g. the road bridge over the rail tracks); they cannot contribute a
    # centroid and are not current buildings.
    return [
        list(shp_wkt.loads(b["footprint"]).centroid.coords)[0]
        for b in index
        if isinstance(b.get("footprint"), str) and b["footprint"]
    ]


def test_legacy_corridor_frame_fit() -> None:
    current = _current_centroids()
    cur = [[c[0], c[1]] for c in current]
    legacy = _to_frame(_legacy_centroids())

    dists = []
    diffs = []
    for lx, lz in legacy:
        best = min(
            cur,
            key=lambda c: (c[0] - lx) ** 2 + (c[1] - lz) ** 2,
        )
        dists.append(math.hypot(best[0] - lx, best[1] - lz))
        diffs.append((best[0] - lx, best[1] - lz))

    mean_dx = sum(d[0] for d in diffs) / len(diffs)
    mean_dz = sum(d[1] for d in diffs) / len(diffs)
    assert math.hypot(mean_dx, mean_dz) < 0.5, (
        f"global frame drift {math.hypot(mean_dx, mean_dz):.2f} m "
        f"({mean_dx:+.2f}, {mean_dz:+.2f})"
    )
    within5 = sum(1 for d in dists if d <= 5.0)
    assert within5 / len(dists) >= 0.85, (
        f"only {within5}/{len(dists)} legacy buildings within 5 m"
    )
