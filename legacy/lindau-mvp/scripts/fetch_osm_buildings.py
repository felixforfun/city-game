#!/usr/bin/env python3
"""Fetch real OSM building footprints around Maximilianstrasse and export local game coordinates.

Run from the project root: python scripts/fetch_osm_buildings.py
Requires: pip install requests
The game reads assets/osm-buildings.json automatically. OSM data is ODbL; retain attribution.
"""
import json, math, time
from pathlib import Path
import requests

# Bounding box covers the 230 m Maximilianstrasse corridor and the first row of side streets.
SOUTH, WEST, NORTH, EAST = 47.54545, 9.6819, 47.54865, 9.6890
LAT0, LON0 = 47.54705, 9.68545
query = f'''[out:json][timeout:60];(way["building"]({SOUTH},{WEST},{NORTH},{EAST}););out body geom;'''
endpoints = ["https://overpass-api.de/api/interpreter", "https://overpass.kumi.systems/api/interpreter"]
last_error = None
for endpoint in endpoints:
    try:
        response = requests.post(endpoint, data={"data": query}, timeout=90, headers={"User-Agent":"LindauStreetMVP/0.2 (local educational game prototype)"})
        response.raise_for_status(); payload = response.json(); break
    except Exception as exc:
        last_error = exc; time.sleep(2)
else:
    raise SystemExit(f"Could not retrieve OSM data from Overpass: {last_error}")

features=[]
for element in payload.get("elements", []):
    geom=element.get("geometry") or []
    if len(geom)<4: continue
    coords=[]
    for point in geom:
        # Game X = northing; game Z = negative easting, so the street runs down the Z axis.
        x=(point["lat"]-LAT0)*111320.0
        z=-(point["lon"]-LON0)*111320.0*math.cos(math.radians(LAT0))
        coords.append([round(x,2),round(z,2)])
    tags=element.get("tags",{})
    height=None
    try: height=float(str(tags.get("height","")).replace("m", "").strip())
    except (ValueError,TypeError): pass
    levels=None
    try: levels=int(tags.get("building:levels"))
    except (ValueError,TypeError): pass
    features.append({"id":element["id"],"coordinates":coords,"height":height,"levels":levels,"name":tags.get("name"),"addr":tags.get("addr:housenumber")})

out=Path(__file__).resolve().parents[1]/"assets"/"osm-buildings.json"
out.parent.mkdir(parents=True,exist_ok=True)
out.write_text(json.dumps({"source":"OpenStreetMap","license":"ODbL 1.0","attribution":"© OpenStreetMap contributors","features":features},ensure_ascii=False),encoding="utf-8")
print(f"Wrote {len(features)} building footprints to {out}")
print("Attribution: © OpenStreetMap contributors (ODbL 1.0)")
