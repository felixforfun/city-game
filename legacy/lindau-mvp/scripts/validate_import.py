"""Visual QA for imported Lindau geodata before it is trusted in the engine.

Renders a top-down map of the converted LoD2 building footprints (coloured by
building height) with the OSM road network overlaid. If the two independently
sourced datasets align, the corridor geometry is trustworthy. Run after
import_lod2_citygml.py and import_dgm1_geotiff.py:

    python scripts/validate_import.py

Writes references/validation/import-check.png.

Attribution of plotted source data:
    Buildings: © Bayerische Vermessungsverwaltung (LDBV), CC BY 4.0
    Roads:     © OpenStreetMap contributors, ODbL 1.0
"""
import json
from pathlib import Path

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.collections import PolyCollection

ROOT = Path(__file__).resolve().parent.parent
LOD2 = ROOT / "assets" / "lod2-buildings.json"
OSM = ROOT / "assets" / "osm-scene.json"
TERRAIN = ROOT / "assets" / "terrain-grid.json"
OUT = ROOT / "references" / "validation" / "import-check.png"

lod2 = json.loads(LOD2.read_text())
osm = json.loads(OSM.read_text())

polys, heights = [], []
for b in lod2["buildings"]:
    roofs = [s for s in b["surfaces"] if s["type"] == "RoofSurface"]
    tops = [v[1] for s in roofs for v in s["vertices"]]
    h = max(tops) if tops else 0.0
    for s in b["surfaces"]:
        if s["type"] != "GroundSurface":
            continue
        v = s["vertices"]
        for i in range(0, len(s["indices"]), 3):
            tri = [v[s["indices"][i + k]] for k in range(3)]
            polys.append([(p[2], p[0]) for p in tri])  # (Z, X) game axes
            heights.append(h)

fig, ax = plt.subplots(figsize=(16, 9))
pc = PolyCollection(polys, array=heights, cmap="YlOrRd",
                    edgecolors="none", alpha=0.9)
ax.add_collection(pc)
plt.colorbar(pc, ax=ax, label="max roof elevation (m rel. datum)")

for road in osm["roads"]:
    pts = [(p[1], p[0]) for p in road["coordinates"]]  # (Z, X)
    ax.plot([p[0] for p in pts], [p[1] for p in pts],
            color="#1f6feb", linewidth=0.8, alpha=0.7)

ax.autoscale()
ax.set_aspect("equal")
ax.set_xlabel("game Z (-easting delta, m)")
ax.set_ylabel("game X (northing delta, m)")
ax.set_title("LoD2 buildings (fill, height-coloured) + OSM roads (blue)\n"
             "Maximilianstraße corridor, Lindau")
attribution = lod2.get("attribution", "") + " | Roads: " + osm.get("attribution", "")
ax.text(0.01, -0.06, attribution, transform=ax.transAxes, fontsize=7)
ax.grid(True, alpha=0.2)

OUT.parent.mkdir(parents=True, exist_ok=True)
fig.savefig(OUT, dpi=110, bbox_inches="tight")
print(f"Wrote {OUT}")

if TERRAIN.exists():
    t = json.loads(TERRAIN.read_text())
    vals = [v for row in t["values"] for v in row]
    valid = [v for v in vals if v is not None]
    print(f"terrain grid {t['grid']['columns']}x{t['grid']['rows']}, "
          f"elevation range {min(valid):.2f}..{max(valid):.2f} m")
xs = [p[1] for p in polys for p in p]   # game X (perpendicular)
zs = [p[0] for p in polys for p in p]   # game Z (along street)
print(f"footprint extent X {min(xs):.1f}..{max(xs):.1f} m, "
      f"Z {min(zs):.1f}..{max(zs):.1f} m, {len(lod2['buildings'])} buildings")
