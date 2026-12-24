# PLAYBOOK FEEDBACK

Concerns or suggested improvements to `playbook/` go here (one entry per concern).

## 2026-12-24 A1.7: fixture LoD2 GML had no semantic surface classification
- The card assumes CityGML surfaces arrive as `bldg:GroundSurface/WallSurface/RoofSurface`, but the fixture GML shipped bare `gml:Polygon` elements inside `gml:surfaceMember`, so `read_lod2` returned kind `unclassified` for all 24 polygons and the buildings stage had nothing to classify. Since the fixture is our own synthetic source, the file now wraps every polygon in its semantic element, classified by geometry (zero horizontal projected area → WallSurface; horizontal at global min height → GroundSurface; else RoofSurface). Real CityGML (e.g. LoD2 city models) always carries these elements; a production source without them would need a geometric fallback classifier in the reader.

## 2026-12-24 A1.7: mesh index entries need triangle offsets, not only vertex offsets
- The card's per-building index layout ("i0, nverts") is ambiguous once meshes are concatenated: earcut compacts vertices (see A1.6 lesson), so triangle arrays are NOT index-aligned with vertex arrays — slicing `tris0[i0:i0+ntris]` grabs the wrong triangles (fixture gave −960 signed volume for a correct mesh). Both buildings (`it0`/`it2`) and roads (`it0`) index entries now carry the final triangle offset alongside `i0`/`nverts`/`ntris`.

## 2026-12-24 A1.6: mapbox_earcut ring semantics (R8 lesson)
- `earcut.triangulate_float32(verts, rings)` treats ring 0 as the outer ring and EVERY later ring as a hole of that one polygon — you cannot pass several polygons in one call. `_triangulate` now triangulates each geometry part separately and offsets indices. The first fixture build silently carved junction-shaped holes out of road groups and left ~2000 orphan vertices in the sidewalk group (82 tris for 2166 verts). Also: earcut internally drops collinear/duplicate ring points, so `MeshSink.save` compacts to referenced vertices (`nverts` in index.json); a flatten-vs-raw tie-break in `_apply_flatten` let a weight-0 carriageway spec override a weight-1 sidewalk spec (fixed to strongest-weight-wins).

## 2026-12-24 A1.6: the fixture check contradicts the card's own lake constants
- Card A1.6 says "Check: fixture pond depth > 1.5 m 10 m from shore" but also sets lake bathymetry defaults "shore_slope 0.12, max_depth 12 m". With those constants the depth 10 m from shore is 0.12 × 10 = 1.2 m — under 1.5. Implemented per the constants (1.2 m at 10 m, 4.8 m at the pond centre) and the fixture test asserts the constants, not the 1.5 m wording.

## 2026-12-24 A1.4: rasterio is not installable here (musl)
- The card says "mosaic DEM tiles (rasterio.merge), reproject". rasterio has no musl wheels in this container, so terrain_raw implements mosaicking, bilinear reprojection/sampling, nodata fill and Gaussian smoothing with numpy + pyproj + shapely (`process/terrain_raw.py`). The array-based merge only handles axis-aligned same-CRS GeoTIFF tiles (what our sources produce); a general rasterio.merge replacement would be needed for rotated/swath DEMs.

## 2026-12-24 A1.2 parser: pyosmium is not installable here (musl)
- The card says "one parser (pyosmium) produces typed layers", but this environment (Alpine/musl) gets no pyosmium wheel — PyPI only ships a source tarball that needs libosmium. The typed-layer parser is implemented on stdlib `ElementTree` (`sources/osm_parse.py`) and is shared by `.osm` files and Overpass XML output; `sources/adapters.py::read_pbf` uses pyosmium for `.pbf` when it is installed. Fixture-count check runs on the XML path and is green here.

## 2026-12-24 R15 ("one task per session") conflicts with the loop

- The loop says "Continue with the next task. Stop at gates.", but R15 says end the session after one task card. Following R15 literally makes the agent stop after every A0 task, which reads as unnecessary checkpoints.
- Human instruction (2026-12-24): keep working task after task in one session until a gate, a needed decision or a blocker. Suggestion: drop R15 or reword it to "one task at a time" (the loop already says that).


## 2026-12-24 A1.8: Overture height source does not exist in this pipeline
- The card's height resolution includes "Overture height" as a fallback, but no Overture source/adapter is configured in A0/A1 sources, so that step is a no-op here. If a real city adds an Overture buildings source later, wire it into `resolve_height` as the fallback between levels and type defaults.

## 2026-12-24 A1.12: GLB attribute conventions vs current mesh data
- The conventions require TEXCOORD_0/TEXCOORD_1/COLOR_0 on all meshes, but the roads meshes (A1.3/A1.4) store only verts+tris, and the L2 prisms carry no normals/UVs. The chunk exporter therefore ships roads as POSITION+NORMAL (flat) and recomputes L2 normals; the engine (A2) will need shader-side planar UVs for roads or the road stage must gain UVs before B-tiers. Building l0 keeps the full attribute set.

## 2026-12-24 A1.9: no ESA WorldCover source exists in this pipeline
- The card's "ESA WorldCover only where OSM has nothing" fallback has no adapter in A0/A1 sources, so the ground stage paints OSM-only; uncovered cells stay at class 0 (soil). If a real city needs it, add a raster adapter that writes the same class-id grid under `work/ground/` and let `run_ground` paint it as the last pre-default layer.
