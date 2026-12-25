# A1 — The city compiler (Python)

Goal: `python -m citycompiler <city> build --area <area>` turns open data into chunk files the engine streams; plus scout and research tools for Track B.
Inputs for all tasks: `foundations/02-conventions.md` (frame, tiers, chunk files), `foundations/03-data-sources.md`, `cities/_fixture`.

## Package layout
```
pipeline/citycompiler/
  __main__.py   CLI          config.py  city.yaml loading + Area resolution     frame.py  transforms + chunk math
  cache.py      downloads + sources.lock.json                                   log.py
  sources/      osm_overpass.py osm_pbf.py lod2_citygml.py dem_geotiff.py dem_xyz.py copernicus.py worldcover.py + state adapters
  process/      terrain_raw.py roads.py water.py terrain_final.py buildings_citygml.py buildings_osm.py ground.py props.py pois.py
  export/       glb.py chunks.py minimap.py
  qa/           metrics.py plots.py report.py
  research/     scout.py landmarks.py refs.py dims.py culture.py
  util/         geom.py (earcut wrapper, newell, densify, drape, obb) rng.py
```

## CLI
```
python -m citycompiler init <city> --name "<Name>" --country DE --region BY
python -m citycompiler <city> box <name> --around "<place>" --size <m>
python -m citycompiler <city> scout   [--step resolve|frame|water|districts|metrics|score|map|options|all]
python -m citycompiler <city> research landmarks [--area city|pilot|district:<id>]
python -m citycompiler <city> research refs <lm_id>|district:<id> [--n 20]
python -m citycompiler <city> research dims <lm_id>
python -m citycompiler <city> research culture-seed
python -m citycompiler <city> research find "<name>"
python -m citycompiler <city> fetch --area <area> [--only osm|buildings|terrain]
python -m citycompiler <city> build --area <area> [--stage <stage>[,<stage>]]
python -m citycompiler <city> qa    --area <area>      # = build --stage qa
```
`build` runs `scout --step districts` itself when no district geometry exists (hidden prerequisite found in review). `fetch` exits 0 (ok), 1 (error, including network failures, reported not raised) or 3 (manual download needed; the list is printed). `make city CITY=<c> AREA=<a>` = fetch → build → qa. A `build` never deletes old output and `terrain_final` also writes apron chunks that are not in the manifest: **`manifest.json` is the source of truth**; the release step must copy files by manifest, not by directory.
`<area>` = `pilot` | `district:<id>` | `all` | `preview:<option>` (B1.8) | `box:<name>` (a named box in city.yaml, used by the vertical slice and M3).

Stage order (fixed): `terrain_raw → roads → water → terrain_final → buildings → ground → props → pois → chunks → minimap → qa`. Each stage writes `build/work/<stage>/`, records an input hash in `.done`, and is skipped when inputs are unchanged. `--stage` forces a re-run of the named stages and everything after them that depends on them.

## Source adapter interface
```python
class Source(Protocol):
    id: str                      # "lod2_de_by"
    kind: Literal["osm", "buildings3d", "dem", "landcover"]
    def plan(self, area: Area) -> list[Item]           # tiles / URLs / manual files
    def fetch(self, items: list[Item], cache: Cache) -> list[Path]
    def licence(self) -> LicenceInfo                   # id, url, exact attribution text, modified_note
```
Non-automatable portals: `plan()` returns `Item(manual=True, hint=...)`; `fetch()` raises `ManualDownloadNeeded(files, folder)`; the CLI prints the instructions and exits 3. The agent then writes `WAITING FOR HUMAN: manual download` in STATUS.md.

---

### A1.1 Config, areas, frame  🟡
Do: `config.load(city)` validates `city.yaml` against `schemas/city.schema.json`. `Area` = hero polygon(s) in frame coordinates plus rings: `surrounding = hero.buffer(ring_l1) − hero`; `background = hero.buffer(ring_l2) − hero − surrounding`. `frame.py`: `to_frame(E, N, H)`, `from_frame(x, z, y)`, `ll_to_frame(lat, lon)`, `chunk_of`, `chunk_bounds`, `chunks_for(polygon)`. `scout --step frame` prints a suggested origin (centroid rounded to 100 m) and h0 (rounded DEM/water median) without writing them. Also implement `init <city>`: creates the city pack skeleton (`city.yaml` with id, name, country, region filled and frame values 0, empty `districts.json` and `ledger.json`, the `content/` folders, `RETRO.md` from `playbook/templates/RETRO.md`). And `box <name> --around "<place>" --size <m>`: resolves the place by name inside the city (Nominatim, as in `scout --step resolve`), writes a square `boxes.<name>` in frame coordinates (`src: "tool:box"`), fetches OSM for it and prints its car-road kilometres and landmark candidates.
Check: `pytest -k frame`: round-trip < 1 mm; `chunk_of(-0.1, 0) == (-1, 0)`; shared vectors pass.

### A1.2 OSM sources  🟡
Do: `osm_overpass` (port endpoint fallback and User-Agent from legacy `fetch_public_data.py`; query everything in the bbox: `nwr(bbox); out body; >; out skel qt;`); `osm_pbf` (choose the smallest Geofabrik extract containing the area via `index-v1.json`, download, `osmium extract -p area.geojson`); `fixture` reader for `.osm` files. One parser (pyosmium) produces typed layers: buildings and building parts, highways, railways, water polygons (including multipolygons), waterways, landuse/natural/leisure areas, amenity/shop/tourism/historic features, entrances, trees and tree rows, man_made (pier, quay, tower, lighthouse), aeroways.
Check: fixture counts equal `cities/_fixture/README.md`.

### A1.3 3D building and DEM sources  🟡
Do: generic `lod2_citygml` reader (CityGML 1.0/2.0, port `lname`, `posList`/`pos` handling; stream with `lxml.etree.iterparse` on `Building`/`BuildingPart`; read exterior and interior rings, `bldg:function`, `bldg:roofType`, `bldg:measuredHeight`, gml id). Thin state adapters that only implement `plan()` and `licence()`: `lod2_de_by`, `lod2_de_nw`, `lod2_de_he` (manual), `lod2_manual` (any folder). DEM: `dem_geotiff` (GeoTIFF/COG), `dem_xyz` (ASCII grids), adapters `dgm1_de_by`, `dgm1_de_nw`, `dgm1_de_he`, `dem_manual` (any folder), global `copernicus_glo30`. No 3D source: `osm_overture` (the A1.8 path, with heights from Overture's public GeoParquet releases, e.g. queried with DuckDB). Optional `worldcover`.
Check: unit tests on fixture files; every adapter's `licence()` has non-empty attribution text and URL; `sources.lock.json` is written with sha256 per file.

### A1.4 Terrain (raw)  🟡
Do: mosaic DEM tiles that intersect the area (rasterio.merge), reproject to the frame CRS if needed, sample each chunk at its tier step (hero 1 m, surrounding 2 m, background 8 m; bilinear when the DEM is coarser). For `copernicus_glo30`: mask building footprints (buffer 2 m) and inpaint, then Gaussian smooth σ = 1 cell. Fill nodata from nearest valid sample (port legacy). Output `work/terrain_raw/<chunk>.npy`.
Check: no NaN; neighbouring samples differ < 15 m unless a `natural=cliff` is mapped (else warning in QA).

### A1.5 Roads, paths, bridges, piers, rail  🔴
Do:
1. Width: `width` tag > `lanes × 3.25` > class default (motorway 14, trunk 12, primary 10, secondary 8.5, tertiary 7.5, unclassified 5.5, residential 6, living_street 5, service 4, pedestrian 6, track 3, cycleway 2, footway 2, path 1.5, steps 2). Sidewalk 2 m per side if `sidewalk*` tags say so; default both sides for residential and above inside built-up areas.
2. Profiles: sample terrain_raw along each centreline every 2 m; moving average over 10 m; bridges interpolate linearly between abutments.
3. Polygons: buffer centrelines (flat caps, round joins) and union them per group of (surface class, `layer`, bridge / tunnel / ground). Never merge across groups, so a bridge deck never fuses with the road below it. Surface classes: `asphalt`, `sett`/`cobblestone`, `paving_stones`, `gravel`. Sidewalks = outer buffer − carriageway within the same group; pedestrian areas (`area:highway`, `highway=pedestrian` areas) become plazas.
4. Triangulate with earcut (polygons with holes), densify edges to ≤ 2 m, drape to profile heights (plazas to terrain).
5. Bridges (`bridge=*`): deck 0.4 m thick at profile height, railings, collider flag; bridge ends meet the adjoining ground road within 0.05 m in height (profiles blended over 10 m). Tunnels: no mesh; graph edges flagged `tunnel`.
6. Piers and quays (`man_made=pier|quay`): walkable decks at water level + 1.0 m unless tagged.
7. Rail (`railway=rail|tram|light_rail`): ballast strip, two rails, platforms (`railway=platform`). Railway polylines also go into meta for moving trains (A6).
8. Road graph: nodes only at shared OSM nodes (junctions and ends), never at geometric crossings, so ways on different layers cross without a junction; edges with length, class, oneway, maxspeed, car access, name index, polyline → `build/roads.graph.json`.
9. Flatten masks for terrain_final: inside carriageway and sidewalk polygons target = profile − 0.05 m, blended over a 2 m shoulder.
Check: fixture: all ways emitted, bridge deck above river by ≥ 3 m, the footway under the bridge stays at ground level, graph has one component; real test box: `road_emitted ≥ 0.98`, `graph_lcc ≥ 0.95`. QA reports `layer_merges` (polygons of different groups merged; must be 0) and `ramp_steps` (junctions or bridge ends where adjoining surfaces differ by more than 0.1 m; must be 0).

### A1.6 Water and terrain (final)  🟡
Do: water polygons from `natural=water`, `waterway=riverbank`, `water=*` (coastline for sea cities). Lake level from `city.yaml water_bodies` (match by name or tags), else DEM median inside the polygon (QA warning). River level per segment from smoothed bank minima, monotonic downstream. Synthetic bathymetry inside water: `level − min(max_depth, shore_slope × distance_to_shore)` (defaults: lakes 0.12 and 12 m, rivers 0.2 and 3 m) because DEMs store flat water surfaces. If an open bathymetry dataset exists for a lake, a `bathymetry_dataset` adapter can replace the synthetic profile (Engine Request). Apply road flatten masks. Under LoD2 ground surfaces set terrain = min(terrain, ground height). Encode Uint16 per 02-conventions and write `terrain.bin` + `meta.terrain`. Emit one water mesh per water body (`build/water/<id>.glb`).
Check: fixture pond depth ≥ 1.1 m 10 m from shore (the lake defaults give 0.12 × 10 = 1.2 m; an earlier wording said 1.5 m, which contradicted the constants); no road vertex below terrain − 0.02 m.

### A1.7 Buildings from CityGML  🔴
Do:
1. For each surface polygon: exterior + interior rings → frame coordinates (`H − h0`).
2. Newell normal → 2D basis on the plane → earcut with holes → back to 3D.
3. Winding: roofs normal.y > 0, ground normal.y < 0, walls outward (port the legacy test: a point nudged 5 cm along the normal must lie outside the building's ground footprint union).
4. Wall skirts: extend wall bottoms 1.5 m below their base to hide terrain gaps.
5. UVs: walls `u` = horizontal distance along the wall, `v` = height above wall base; `TEXCOORD_1` = (wall length, wall height). Roofs: planar metres in the roof plane.
6. Attributes: `_BID` building index; `_STYLE` and the `COLOR_0` tint assigned from `content/identity.json` rules, seeded per building (style 0 and white while that file doesn't exist).
7. Join to OSM footprints by footprint overlap (IoU > 0.5) to inherit tags, names and shop POIs.
8. Skip buildings listed as `replace` in `content/landmarks.json` (A8); keep them in meta with `replacedBy`.
9. L0 = full mesh; L1 = same mesh; L2 = footprint simplified (Douglas–Peucker 1 m) extruded to mean roof height, merged per chunk.
Check: fixture (3 CityGML buildings, one with a hole): outward-normal ratio ≥ 0.98, signed volume > 0, courtyard hole open. Real test box: same plus matched-centroid offset to OSM ≤ 2 m median; ≤ 2,000 triangles per building (warn above).

### A1.8 Buildings from OSM (fallback and gap filler)  🟡
Use where no 3D source exists, or for OSM footprints without a LoD2 match (IoU < 0.3).
Do: height = `height` > `building:levels × 3.0 (+ roof)` > Overture height > default by type (house 7 m, apartments 14, retail/commercial 10, garage 3, shed 2.5, church 18). Roofs from `roof:shape` (flat, gabled, hipped, pyramidal, skillion, dome, onion; gambrel → gabled) with `roof:height`/`roof:angle` or city default (`defaults.roof` in city.yaml); geometry from the oriented bounding box when rectangularity ≥ 0.85, otherwise flat (pyramidal for near-squares). `building:part` replaces the outline when present. Same UV and attribute conventions as A1.7.
Check: fixture buildings match expected heights and roof types; no self-intersections (`shapely.is_valid`).

### A1.9 Ground classes  🟡
Do: rasterise landuse/natural/leisure polygons per chunk at terrain step into `ground.png`. Classes: 0 soil, 1 lawn/grass, 2 meadow, 3 forest floor, 4 farmland, 5 sand/beach, 6 gravel, 7 paved plaza, 8 rock, 9 lakebed, 10 garden, 11 cemetery, 12 sports pitch. Priority: plaza > pitch > water bed > park/lawn > forest > farmland > residential default. ESA WorldCover only where OSM has nothing.
Check: fixture park → 1, pond → 9, square → 7.

### A1.10 Props and vegetation  🟡
Do: trees from OSM nodes; tree rows every 8 m; forests Poisson-disk 5 m (mix by `leaf_type`); parks Poisson-disk 14 m avoiding paths. Furniture from OSM nodes first (bench, waste_basket, street_lamp, fountain, bicycle_parking, bus_stop shelter, post_box, vending_machine); then rules: lamps every 28 m alternating sides on lit/urban roads (skip within 15 m of a mapped lamp), bins beside benches, bollards at pedestrian-zone entrances. Parked cars: `parking:*` lane tags → slots every 5.5 m; `amenity=parking` surface areas → 2.5 × 5 m grid filled 60 % (seeded). Use generic catalog ids from `engine/assets/catalog.json` (e.g. `lamp_street`, `bench_park`); cities map them to variants at runtime (B4).
Check: no prop inside a footprint or on a carriageway (except parked cars on parking lanes); counts in QA.

### A1.11 POIs, entrances, building meta  🟡
Do: POIs with category and raw name (names are for matching only; in-game shop names come from `content/businesses.json`, R3). Entrances from `entrance=*`, else one synthetic entrance per building wall facing a road within 15 m (wall midpoint, ground level, stable id). Building meta: index, source ids, function/type, levels, height, roof type, centroid, linked POI (within 10 m), street-facing walls. Landmark anchors from `content/landmarks.json`.
Check: fixture entrances = 2 mapped + expected synthetic count.

### A1.12 Chunk export and manifest  🟡
Do: GLB writer (pygltflib) with the attribute set in 02-conventions; one GLB per chunk per LOD (oversize features into `build/large/`, see 02-conventions); then `gltf-transform optimize --compress meshopt` if installed (warn otherwise). Write `meta.json`, `props.json`, manifest, size report, and `build/LICENSE-DATA.txt` (ODbL notice for OSM-derived data).
Check: manifest validates; every chunk in the area exists; total size and largest chunk printed.

### A1.13 Minimap tiles  🟢
Do: render 256 px WebP tiles at 4, 2, 1, 0.5 m/px from vector layers (water, parks, buildings, roads by class, rail) using `engine/assets/map-style.json`. No text labels in v1.
Check: tiles cover all hero and surrounding chunks.

### A1.14 QA report  🟢
Do: metrics (`building_coverage`, `road_emitted`, `graph_lcc`, `layer_merges`, `ramp_steps`, terrain min/max/spikes, `water_depth_ok`, prop counts, chunk sizes, seam checks against already built neighbouring areas (roads continuous across the boundary, no duplicate buildings, terrain step < 0.05 m at shared edges), warnings) → `qa/geodata-metrics.json`; plots (LoD2-vs-OSM alignment ported from legacy `validate_import.py`, tier map with chunk grid, hillshade, ground classes, graph components) → `qa/plots/`; summary → `qa/geodata-report.md`.
Check: fixture report has no errors.

### A1.15 Scout  🟡
Do: `resolve` (Nominatim → admin relation id, wikidata id, bbox, centroid → `research/city-resolve.json`); `districts` (OSM admin boundaries at `districts.admin_levels`; fallback `place=suburb|quarter|neighbourhood` nodes → Voronoi clipped to the city; fallback 1 km grid) → `districts.json`; `metrics` and `score` (formulas in B1) → `research/district-scores.json`; `map` → `research/district-map.png` (polygons coloured by score, labels, landmark dots, water); `water` → named water polygons over 1 ha in `research/water-bodies.json`; `options` → three pilot polygons by the B1.7 rules in `research/pilot-options/opt{1,2,3}.geojson`, with stats.
Check: fixture produces 2 districts (A0.7 defines a boundary relation split); real city: every district has metrics.

## Research tools
### A1.R1 Landmark long list  🟡
Wikidata SPARQL with `SERVICE wikibase:box` over the area bbox (WKT `Point(lon lat)` corners) returning item, labels (local + en), `P31` types, `wikibase:sitelinks`, `P18` image, `P373` Commons category, `P1435` heritage status, coordinates; merge in Python with OSM features tagged `wikidata=*`, `historic=*`, `tourism=attraction|museum|viewpoint|artwork`, `building=church|cathedral|castle`, `man_made=tower|lighthouse|water_tower`, `amenity=place_of_worship`, `heritage=*`. Output `research/landmarks-longlist.json` with signals (B3 formula). With `--area pilot|district:<id> --write` it merges that area's candidates into `content/landmarks.json`, keeping hand-edited fields.
### A1.R2 Reference images  🟡
For a landmark: files in its Commons category and `P18`; optionally Mapillary images within 80 m whose compass angle points at it. Download ≤ 1600 px, write ledger entries (`usage: reference_only`, licence, author, URL) — port the legacy Commons manifest code. Output `research/refs/<lm_id>/`.
### A1.R3 Measured dimensions  🟡
For a landmark's footprint (OSM or LoD2 ids): oriented width/depth, eave and ridge heights, max height, roof type → printed JSON for `landmarks.json.measured`.
### A1.R4 Culture seed  🟢
Fetch plain text of the city's Wikipedia article (local language and English) and Wikivoyage article via their APIs, with URL, revision id and licence → `research/sources/*.md`. These are inputs for the Researcher, never game text.
### A1.R5 Find  🟢
`research find "<name>"` searches OSM names inside the city (Overpass) and Nominatim; prints candidates with OSM id, type, district and frame position.

Done when (A1): `make city CITY=_fixture AREA=all` produces a valid build and QA report offline; one real 500 m test box of the first city builds with QA metrics at target.
