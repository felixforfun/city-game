#!/usr/bin/env python3
"""Account-free public data importer for the Lindau street MVP."""
import json, math, time, re
from pathlib import Path
import requests

ROOT=Path(__file__).resolve().parents[1]
ASSETS=ROOT/"assets"; ASSETS.mkdir(exist_ok=True)
SOUTH,WEST,NORTH,EAST=47.54503,9.68160,47.54760,9.68623
import geoframe
HEADERS={"User-Agent":"LindauStreetMVP/0.3 (personal educational project)"}
def local(lat,lon):
    # Street-aligned game frame: [X perpendicular, Z along street].
    e,n=geoframe.to_utm(lat,lon)
    x,z=geoframe.to_game(e,n)
    return [round(x,2),round(z,2)]

query=f"""[out:json][timeout:90];
(
 way["building"]({SOUTH},{WEST},{NORTH},{EAST});
 way["highway"]({SOUTH},{WEST},{NORTH},{EAST});
 node["shop"]({SOUTH},{WEST},{NORTH},{EAST});
 node["amenity"]({SOUTH},{WEST},{NORTH},{EAST});
 node["tourism"]({SOUTH},{WEST},{NORTH},{EAST});
 node["historic"]({SOUTH},{WEST},{NORTH},{EAST});
 node["leisure"]({SOUTH},{WEST},{NORTH},{EAST});
 node["natural"="tree"]({SOUTH},{WEST},{NORTH},{EAST});
);
out body geom;"""
payload=None; errors=[]
for endpoint in ["https://overpass.private.coffee/api/interpreter","https://overpass-api.de/api/interpreter","https://overpass.kumi.systems/api/interpreter"]:
    try:
        r=requests.post(endpoint,data={"data":query},headers=HEADERS,timeout=110); r.raise_for_status()
        payload=r.json(); break
    except Exception as e:
        errors.append(f"{endpoint}: {e}"); time.sleep(2)
if payload is None: raise SystemExit("Overpass failed:\\n"+"\\n".join(errors))

buildings=[]; roads=[]; places=[]; trees=[]
for el in payload.get("elements",[]):
    tags=el.get("tags",{})
    if el["type"]=="node" and tags.get("natural")=="tree":
        trees.append({"id":el["id"],"position":local(el["lat"],el["lon"])})
        continue
    if el["type"]=="way":
        pts=[local(p["lat"],p["lon"]) for p in el.get("geometry",[])]
        if "building" in tags and len(pts)>=4:
            try: height=float(re.sub(r"[^0-9.]","",tags.get("height",""))) or None
            except: height=None
            try: levels=int(tags.get("building:levels",""))
            except: levels=None
            buildings.append({"id":el["id"],"coordinates":pts,"height":height,"levels":levels,"name":tags.get("name"),"building":tags.get("building"),"roof_shape":tags.get("roof:shape"),"addr":tags.get("addr:housenumber")})
        if "highway" in tags and len(pts)>=2:
            roads.append({"id":el["id"],"coordinates":pts,"highway":tags.get("highway"),"name":tags.get("name"),"surface":tags.get("surface")})
    elif el["type"]=="node":
        places.append({"id":el["id"],"position":local(el["lat"],el["lon"]),"name":tags.get("name"),"shop":tags.get("shop"),"amenity":tags.get("amenity"),"tourism":tags.get("tourism"),"historic":tags.get("historic"),"leisure":tags.get("leisure")})

(ASSETS/"osm-buildings.json").write_text(json.dumps({"source":"OpenStreetMap","license":"ODbL 1.0","attribution":"© OpenStreetMap contributors","features":buildings},ensure_ascii=False),encoding="utf-8")
(ASSETS/"osm-scene.json").write_text(json.dumps({"source":"OpenStreetMap","license":"ODbL 1.0","attribution":"© OpenStreetMap contributors","roads":roads,"places":places,"trees":trees},ensure_ascii=False),encoding="utf-8")
print(f"OSM: {len(buildings)} buildings, {len(roads)} roads/paths, {len(places)} POIs, {len(trees)} trees.")
print("© OpenStreetMap contributors — https://www.openstreetmap.org/copyright")

# Wikimedia Commons reference photos, no login/API key. Each licence is recorded.
try:
    refdir=ROOT/"references"/"commons"; refdir.mkdir(parents=True,exist_ok=True)
    params={"action":"query","format":"json","generator":"categorymembers","gcmtitle":"Category:Maximilianstraße (Lindau am Bodensee)","gcmtype":"file","gcmlimit":30,"prop":"imageinfo","iiprop":"url|extmetadata","iiurlwidth":1600}
    rr=requests.get("https://commons.wikimedia.org/w/api.php",params=params,headers=HEADERS,timeout=45); rr.raise_for_status()
    manifest=[]
    for page in rr.json().get("query",{}).get("pages",{}).values():
        ii=(page.get("imageinfo") or [{}])[0]; meta=ii.get("extmetadata",{}); url=ii.get("thumburl") or ii.get("url")
        if not url: continue
        safe=re.sub(r"[^A-Za-z0-9._-]+","_",page["title"].replace("File:",""))
        try:
            img=requests.get(url,headers=HEADERS,timeout=40); img.raise_for_status(); (refdir/safe).write_bytes(img.content)
            manifest.append({"file":safe,"title":page["title"],"license":meta.get("LicenseShortName",{}).get("value","Unknown"),"artist":meta.get("Artist",{}).get("value",""),"source_page":"https://commons.wikimedia.org/wiki/"+page["title"].replace(" ","_"),"license_url":meta.get("LicenseUrl",{}).get("value","")})
        except Exception as e: print("Skipped photo",page["title"],e)
    (refdir/"ATTRIBUTION.json").write_text(json.dumps(manifest,ensure_ascii=False,indent=2),encoding="utf-8")
    print(f"Commons reference photos: {len(manifest)} (licence manifest saved).")
except Exception as e: print("Commons photo retrieval skipped:",e)
