#!/usr/bin/env python3
"""Convert Bavarian DGM1 GeoTIFF tiles to a compact local terrain grid.

Place downloaded EPSG:25832 GeoTIFF tile(s) in data/dgm1/ and run this file.
If LoD2 has already been converted, its vertical offset is reused so DGM and
building geometry share a vertical datum.
"""
from pathlib import Path
import json, statistics, sys
try:
    import rasterio
except ImportError:
    raise SystemExit("Install dependencies: python -m pip install rasterio numpy pyproj")

ROOT=Path(__file__).resolve().parents[1]
SRC=ROOT/"data"/"dgm1"
OUT=ROOT/"assets"/"terrain-grid.json"
import geoframe

E0, N0 = geoframe.E0, geoframe.N0
files=list(SRC.rglob("*.tif"))+list(SRC.rglob("*.tiff"))
if not files: raise SystemExit(f"No GeoTIFF files found in {SRC}. Download Bavarian DGM1 tiles first.")

# 2 m grid over the street and adjoining building rows; enough for a smooth
# pedestrian-scale terrain surface without a heavy browser-side raster.
min_x,max_x,step_x=-60,60,2
min_z,max_z,step_z=-150,150,2
xs=list(range(min_x,max_x+1,step_x)); zs=list(range(min_z,max_z+1,step_z))
rasters=[]
for f in files:
    try:
        ds=rasterio.open(f)
        if ds.crs is None: print("Skip file without CRS",f); continue
        rasters.append((f,ds,ds.read(1)))
    except Exception as e: print("Skip",f,e)
if not rasters: raise SystemExit("No readable GeoTIFF tile found.")

absolute=[]; valid=[]
for z in zs:
    row=[]
    for x in xs:
        e,n=geoframe.game_to_utm(x,z); value=None
        for f,ds,array in rasters:
            try:
                if ds.crs.to_epsg()!=25832:
                    continue
                rr,cc=ds.index(e,n)
                if 0<=rr<ds.height and 0<=cc<ds.width:
                    v=float(array[rr,cc])
                    nd=ds.nodata
                    if (nd is None or v!=nd) and v==v and abs(v)<10000:
                        value=v; break
            except Exception: pass
        row.append(value)
        if value is not None: absolute.append(value)
    valid.append(row)
if len(absolute)<100: raise SystemExit("Too few valid DGM1 samples. Confirm that the downloaded tile covers Lindau and is EPSG:25832.")

# Reuse LoD2's ground-surface median where possible for exact vertical alignment.
height_offset=None
lod2=ROOT/"assets"/"lod2-buildings.json"
if lod2.exists():
    try: height_offset=json.loads(lod2.read_text(encoding="utf-8")).get("origin",{}).get("verticalOffset")
    except Exception: pass
if height_offset is None:
    central=[v for j,z in enumerate(zs) for i,x in enumerate(xs) if abs(x)<=7.5 and abs(z)<=115 and (v:=valid[j][i]) is not None]
    height_offset=statistics.median(central if central else absolute)

# Fill small no-data gaps from the nearest valid sample. The tiles normally
# overlap the requested grid; this is only an edge/nodata safety net.
points=[(i,j,valid[j][i]) for j in range(len(zs)) for i in range(len(xs)) if valid[j][i] is not None]
for j in range(len(zs)):
    for i in range(len(xs)):
        if valid[j][i] is None:
            ni,nj,_=min(points,key=lambda p:(p[0]-i)**2+(p[1]-j)**2)
            valid[j][i]=valid[nj][ni]
values=[[round(v-height_offset,3) for v in row] for row in valid]
OUT.parent.mkdir(exist_ok=True)
OUT.write_text(json.dumps({
    "source":"Bavarian LDBV DGM1 GeoTIFF","license":"CC BY 4.0",
    "attribution":"© Bayerische Vermessungsverwaltung (LDBV), CC BY 4.0",
    "origin":{"lat":round(geoframe.origin_latlon()[0],6),"lon":round(geoframe.origin_latlon()[1],6),"epsg":25832,"e0":E0,"n0":N0,"bearingDeg":geoframe.BEARING_DEG,"verticalOffset":round(height_offset,3)},
    "grid":{"minX":min_x,"maxX":max_x,"minZ":min_z,"maxZ":max_z,"stepX":step_x,"stepZ":step_z,"columns":len(xs),"rows":len(zs)},
    "values":values
},separators=(",",":")),encoding="utf-8")
for _,ds,_ in rasters: ds.close()
print(f"Wrote {len(xs)} × {len(zs)} terrain grid to {OUT}")
print(f"Vertical reference: {height_offset:.3f} m; valid raster samples: {len(absolute)}")
print("© Bayerische Vermessungsverwaltung (LDBV), CC BY 4.0")
