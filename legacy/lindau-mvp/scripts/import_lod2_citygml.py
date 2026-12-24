#!/usr/bin/env python3
"""Convert Bavarian LoD2 CityGML to lightweight Babylon.js triangle meshes.

Download the official 2 km tile(s) covering Maximilianstraße and unpack the
GML/XML files into data/lod2/. The converter transforms EPSG:25832 to the
prototype's local axes and normalises absolute height to the median ground
surface elevation, preventing buildings from floating hundreds of metres up.
"""
from pathlib import Path
import xml.etree.ElementTree as ET
import json, statistics, sys
try:
    from pyproj import Transformer
except ImportError:
    raise SystemExit("Install dependency first: python -m pip install pyproj")

ROOT=Path(__file__).resolve().parents[1]
SRC=ROOT/"data"/"lod2"
OUT=ROOT/"assets"/"lod2-buildings.json"
import geoframe

E0, N0 = geoframe.E0, geoframe.N0

def lname(tag): return tag.split("}")[-1]
def first_poslist(el):
    # Prefer the exterior ring. Interior rings are intentionally ignored by
    # this light MVP converter; most LoD2 wall/roof polygons have no holes.
    exterior=next((x for x in el.iter() if lname(x.tag)=="exterior"),None)
    search=exterior if exterior is not None else el
    for node in search.iter():
        if lname(node.tag)=="posList" and node.text:
            vals=[float(v) for v in node.text.split()]
            dim=int(node.attrib.get("srsDimension", node.attrib.get("dimension","3")))
            if dim<3: dim=3
            return [vals[i:i+dim][:3] for i in range(0,len(vals),dim) if len(vals[i:i+dim])>=3]
    # Some CityGML producers encode a LinearRing as repeated gml:pos nodes.
    pts=[]
    for node in search.iter():
        if lname(node.tag)=="pos" and node.text:
            vals=[float(v) for v in node.text.split()]
            if len(vals)>=3: pts.append(vals[:3])
    return pts

def local_raw(p):
    # EPSG:25832 CityGML tuples are easting, northing, elevation (E, N, H).
    # Map into the shared street-aligned frame: X = perpendicular, Z = along.
    e,n,h=p[:3]
    x,z=geoframe.to_game(e,n)
    return [round(x,3),round(h,3),round(z,3)]

files=list(SRC.rglob("*.gml"))+list(SRC.rglob("*.xml"))
if not files: raise SystemExit(f"No CityGML files found in {SRC}. Download Bavarian LoD2 tile(s) first.")
raw_buildings=[]; ground_levels=[]; all_levels=[]
for file in files:
    try: root=ET.parse(file).getroot()
    except Exception as exc:
        print("Skipping unreadable",file,exc); continue
    def newell(verts):
        nx=ny=nz=0.0
        for i in range(len(verts)):
            a=verts[i]; b2=verts[(i+1)%len(verts)]
            nx+=(a[1]-b2[1])*(a[2]+b2[2]); ny+=(a[2]-b2[2])*(a[0]+b2[0]); nz+=(a[0]-b2[0])*(a[1]+b2[1])
        m=(nx*nx+ny*ny+nz*nz)**.5 or 1.0
        return (nx/m,ny/m,nz/m)
    for b in (el for el in root.iter() if lname(el.tag)=="Building"):
        surfaces=[]; b_ground=[]; b_all=[]
        for el in b.iter():
            typ=lname(el.tag)
            if typ not in ("RoofSurface","WallSurface","GroundSurface"): continue
            for poly in el.iter():
                if lname(poly.tag)!="Polygon": continue
                pts=first_poslist(poly)
                if len(pts)<4: continue
                if pts[0]==pts[-1]: pts=pts[:-1]
                if len(pts)<3: continue
                verts=[local_raw(p) for p in pts]
                b_all.extend(v[1] for v in verts)
                if typ=="GroundSurface": b_ground.extend(v[1] for v in verts)
                # Triangle fan is reliable for convex LoD2 surface rings;
                # unusually concave rings should be repaired with a full GIS tool.
                tris=[]
                for i in range(1,len(verts)-1): tris.extend([0,i,i+1])
                surfaces.append({"type":typ,"vertices":verts,"indices":tris})
        if surfaces:
            # Enforce outward-facing winding: the source tile stores rings with
            # inconsistent orientation (CityGML promises CCW-from-outside, the
            # LDBV data does not deliver it). Roof/ground surfaces are decided
            # by their vertical normal component; walls by a footprint test —
            # a point nudged 5 cm along the Newell normal that lands inside the
            # ground-ring footprint means the wall faces into the building mass
            # and the fan must flip. Without this, front-face culling shows
            # the building interiors from the street.
            def point_in_ring(px,pz,ring):
                inside=False; j=len(ring)-1
                for i in range(len(ring)):
                    xi,zi=ring[i]; xj,zj=ring[j]
                    if (zi>pz)!=(zj>pz) and px<(xj-xi)*(pz-zi)/(zj-zi)+xi: inside=not inside
                    j=i
                return inside
            rings=[[(v[0],v[2]) for v in s["vertices"]] for s in surfaces if s["type"]=="GroundSurface"]
            for s in surfaces:
                vs=s["vertices"]; n=newell(vs)
                fc=[sum(v[k] for v in vs)/len(vs) for k in range(3)]
                if s["type"]=="RoofSurface": flip=n[1]<0
                elif s["type"]=="GroundSurface": flip=n[1]>0
                else: flip=any(point_in_ring(fc[0]+n[0]*.05,fc[2]+n[2]*.05,r) for r in rings)
                if flip: s["indices"]=[t for i2 in range(1,len(vs)-1) for t in (0,i2+1,i2)]
            bid=""
            for child in b.iter():
                if lname(child.tag)=="name" and child.text:
                    bid=child.text.strip(); break
            ground_levels.extend(b_ground)
            all_levels.extend(b_all)
            raw_buildings.append({"id":bid or f"{file.stem}-{len(raw_buildings)}","surfaces":surfaces,"ground":b_ground,"all":b_all})

if not raw_buildings: raise SystemExit("No usable Building surfaces found. Check the tile format/version.")
base_elevation=statistics.median(ground_levels if ground_levels else all_levels)
buildings=[]
for b in raw_buildings:
    # Filter to the immediate 230 m street corridor plus side streets/context.
    pts=[p for s in b["surfaces"] for p in s["vertices"]]
    cx=sum(p[0] for p in pts)/len(pts); cz=sum(p[2] for p in pts)/len(pts)
    if abs(cx)>60 or abs(cz)>150: continue
    for surf in b["surfaces"]:
        for v in surf["vertices"]: v[1]=round(v[1]-base_elevation,3)
    buildings.append({"id":b["id"],"surfaces":b["surfaces"]})

OUT.parent.mkdir(exist_ok=True)
OUT.write_text(json.dumps({
    "source":"Bavarian LDBV LoD2 CityGML",
    "license":"CC BY 4.0",
    "attribution":"© Bayerische Vermessungsverwaltung (LDBV), CC BY 4.0",
    "origin":{"lat":round(geoframe.origin_latlon()[0],6),"lon":round(geoframe.origin_latlon()[1],6),"epsg":25832,"e0":E0,"n0":N0,"bearingDeg":geoframe.BEARING_DEG,"verticalOffset":round(base_elevation,3),"verticalMethod":"median GroundSurface elevation" if ground_levels else "minimum available building-surface elevation"},
    "buildings":buildings
},separators=(",",":")),encoding="utf-8")
print(f"Converted {len(buildings)} buildings from {len(files)} CityGML file(s) -> {OUT}")
print(f"Vertical reference: {base_elevation:.3f} m ({'ground-surface median' if ground_levels else 'surface minimum fallback'}).")
print("© Bayerische Vermessungsverwaltung (LDBV), CC BY 4.0")
print("Note: concave polygons/interior rings may need GIS repair; this lightweight converter uses a triangle fan.")
