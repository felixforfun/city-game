# PLAYBOOK FEEDBACK

Concerns or suggested improvements to `playbook/` go here (one entry per concern).

## Review entries 2026-12-24 (written by the review session; format: symptom / cause / fix / how to detect it next time)

### R-01 A clean clone failed 17 tests and errored 18 more
- symptom: `task.py check` red on a fresh checkout; `FileNotFoundError: cities/_fixture/build/work/roads/meshes.npz` and similar.
- cause: tests read the gitignored generated `build/` of the fixture and nothing built it. The build-data zip that travelled with the repo was also stale (16 chunks; current code writes 14).
- fix: `pipeline/tests/conftest.py` rebuilds on a missing/stale input hash. Playbook A0.8 and AGENTS.md R16 now require hermetic tests.
- detect: `rm -rf cities/_fixture/build && python tools/task.py check` must be green. Do it before declaring any phase done.

### R-02 `fetch` and `qa` were stubs behind "done" cards; stubs exited 0
- symptom: AGENTS.md says `make city` = fetch + build + qa, but `fetch` printed "not implemented", `qa` too, and `task.py city/dev/shots/bench/probe` printed the same and returned 0.
- cause: the stubs came from A0.1/A0.3, and A1 was "done" on the fixture, whose inputs are local files, so fetching was never needed.
- fix: `fetch` implemented, `qa` aliased, `task.py city/dev` wired, remaining stubs exit 2 and name their card (R17).
- detect: `grep -rn "not implemented" tools pipeline/citycompiler` after every phase; any hit must be a card that is still open.
- caveat: `fetch` against live servers is **unverified** (tests mock the network). The Geofabrik PBF + osmium-clip path has never run.

### R-03 Hidden prerequisite: `build` needed `scout --step districts` first
- symptom: `build --area all` on a clean city: "no district geometry ... run scout --step districts first".
- fix: `build` runs the districts step itself when geometry is missing (box areas never need it).
- detect: run the documented command sequence on a clean city pack, not on a pack that has already been built.

### R-04 `init` wrote an adapter that does not exist
- symptom: every new city got `sources.buildings.adapter: osm_extrude`, which is not registered, so `fetch` would fail.
- fix: region-based defaults using registered adapters only; locales [local language, en]; test added.
- detect: a test that instantiates every adapter named by `init` output (now in test_config.py).

### R-05 The agent skipped the vertical slice and built A1/A2 in full first
- symptom: after ~25 cards there was no Lindau city pack, no G0, no real-data run and no fun check.
- cause: STATUS.md "next" followed card order (A-numbers), not the playbook order (AS before A1.x beyond A1.3).
- fix: AGENTS.md R18 and PLAYBOOK.md §Order is a rule. HANDOVER.md now states the order explicitly.
- detect: compare STATUS.md "Current task" with PLAYBOOK.md §Order at each session start.

### R-06 STATUS.md rotted (37 KB, duplicated headings, out of order)
- fix: archived to docs/archive/, replaced by a 3 KB version; R19 caps entries at ~600 characters and forbids duplicate headings.

### R-07 A "stop when speed < 0.2" loop never ended: holding brake reverses (car tests)
- symptom: brake-distance measurements of 170–260 m for some vehicles and 3.7 m for others, non-monotonic in brake force.
- cause: at standstill the brake input is mapped to reverse (arcade mapping), so the car drives backwards and `speedMs` never stays below 0.2; the earlier car test only passed because it happened to cross zero between two steps.
- fix: stop conditions use `forwardSpeed`; lower and upper bounds on the distance so a teleport-stop cannot pass either.
- detect: print the measured value next to the window for every numeric test (R16).

### R-08 Two vacuous tests passed whatever the code did
- anti-roll sign test compared 1.5° with 1.6°; slope test put the car 5 m from the slab's lower edge so it fell off. Both were green.
- fix: rewrote them (in-air roll test with reversed-sign control; negative control "slides without the handbrake").
- detect: R16: run each test against a deliberately wrong parameter once.

### R-09 Rapier 0.21 behaviours (all measured; details in the A3 card and engine/assets/vehicles/README.md)
- positive wheel steering turns left; axle +x drives toward −z; `frictionSlip` is not a coefficient (default flips the car); wheel brake is mass-dependent, not friction-limited, saturating at ~1.4 g; brake leaves 0.04 m/s creep on slopes; the query pipeline only sees colliders added before the last `world.step()`; `ColliderDesc.heightfield` is broken for non-flat fields; `setIndexForwardAxis` is a *setter named like a method* in the typings.

### R-10 Build output directory is not cleaned; apron chunks are not in the manifest
- symptom: 35 chunk folders on disk, 14 in `manifest.json`; switching `--area` leaves old files (e.g. an old `l0.glb` of a chunk that is no longer listed).
- cause: `terrain_final`/`ground` write all apron chunks (background ring), `build` never deletes.
- fix: documented: **the manifest is the source of truth**; the release step (B10.6) must copy files by manifest. Optionally add `build --clean` later.
- detect: compare `ls build/chunks | wc -l` with `jq '.chunks|length' build/manifest.json` before packaging.

### R-11 Environment: rasterio and pyosmium are not installable on Alpine/musl
- the agent implemented numpy/pyproj/XML replacements (accepted). On a Debian/Ubuntu container the intended libraries install from wheels (`pip install -e "pipeline[geo]"`). The XML OSM parser is fine for boxes; for a Geofabrik-sized PBF, `osmium extract` (the CLI) clips to XML first, which `fetch` does.
- browser: Playwright's Chromium does not run on musl; the first agent used a sidecar Chrome over CDP (~4 fps). Prefer a glibc container.

### R-12 What the first agent did well (keep doing it)
- honest deviation notes with evidence (axis order, earcut ring semantics, DEM seam bug, heightfield defect); regression tests for every bug it found; deterministic test rigs (driving player.update + world.step directly instead of real time); reading installed type definitions (R8).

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

## 2026-12-24 A1.14: terrain seams — fill nodata globally, never per chunk
- The seam check (terrain step < 0.05 m at shared chunk edges) caught a real bug class: filling DEM nodata inside `sample_chunk` lets each chunk's apron see a different neighbourhood, so two chunks that share a border sample *different* fill values and the seam diverges by metres (fixture: up to 7.87 m). Fix: pad + fill + edge-extend the DEM **once** on the global grid before any chunk is sampled (`run_terrain_raw`), covering every area chunk plus a chunk-size apron.
- Any future stage that post-processes terrain per chunk (water carve, flatten, smoothing) must derive from that one global grid, or the seam check will re-catch it. The seam check is cheap and belongs in every QA run.

## 2026-12-24 A1.14: per-tier sample steps must divide the chunk size
- Background chunks originally sampled at 8 m: 250/8 does not divide evenly (31 samples ≈ 248 m), which silently corrupts downstream grid indexing (QA mosaics broadcast-failed; `.n` and step disagreed). TIER_STEP is now {hero: 1.0, surrounding: 2.0, background: 10.0} — every step divides `chunk_size` exactly. Keep that invariant if chunk size or tiers change.

## 2026-12-24 A1.14: bathymetry carve produces shoreline cliffs (known, not a bug)
- The A1.6 water carve replaces terrain with `level − depth` inside the water polygon, with no shore blend. The fixture's river sits in a DEM gorge (−7.8 m) and the carve makes the bed shallow (−0.3 m), so adjacent-sample jumps of 5–8 m appear at every shoreline (1108 spike cells in the fixture, all within 3 m of a water polygon; land spikes: 0).
- QA therefore splits terrain spikes into `spikes_land` (warn/error) and `spikes_water_carve` (context only). If a future card wants walkable shorelines, add a slope-limited shore blend in `_apply_water` — then the split metric becomes the regression check for it.

## 2026-12-24 QA stage (A1.14): matplotlib `bbox_inches="tight"` can OOM in small containers
- `fig.savefig(..., bbox_inches="tight")` triggered a canvas-expansion `MemoryError: std::bad_alloc` on this container for modest figures. Plots are saved without the tight bbox.

## 2026-12-24 A1.R1 lessons
- Never monkeypatch `config.ROOT` + `sys.modules.pop` in tests to fake a city pack: after the pop, lazily-imported modules bind a NEW config module, so exceptions raised as `ConfigError` are a different class than the one collected test modules caught — caused a confusing cross-test failure in `test_sources` that passed in isolation. Fix: construct `config.City(id, yaml)` directly and override the plain `city.dir` attribute onto a tmp copy (copy the small files the step reads: content/, cache extract, build/work/districts geometry).
- CLI subcommand tests that assert argparse stubs break when a stub becomes real (research): keep stub lists in sync with the parser; assert per-action stubs, not per-command.

## 2026-12-24 A2.2 — axis order was not enforced by the contract doc
- 02-conventions.md says meshes are y-up game axes, but nothing stated where height goes in the vertex triple. Roads/water wrote (x, z, height), buildings wrote (x, height, z); both "worked" locally and only the engine wiring exposed it (roads would render vertical, and chunk assignment used height as z). Lesson: contract docs that fix a memory layout should show the literal tuple, and every producer needs a shared regression test — added test_game_axis_vertex_order.
- Old-LOD-while-loading and LRU semantics interact: an LRU keyed by chunk id must store the lod along with the entry, or a cached L0 gets returned for an L1 request. Worth one line in the A2.2 card ("cache key = chunk id + lod").

## 2026-12-24 A2.3 — texture sourcing + engine-API drift lessons
- The card says "one CC0 texture set per class (Poly Haven/ambientCG, ledgered)" but gives no fetch/unzip/ledger recipe; that is a pipeline-sized task of its own. Deviation: procedural atlas first (zero licence risk, deterministic), CC0 upgrade noted. Suggest a dedicated card or script (tools/fetch-textures.py) so the sourcing step is one command.
- Engine cards were written against an older three: r188 has no PCFSoftShadowMap and default shadow-camera far (500) is wrong for city-scale sun distances. Cards should pin the three minor and say "verify removed/renamed APIs against the installed version" (R8 already demands this — worth surfacing in the A2 phase file).

## 2026-12-24 A2.4 — card/scope notes
- Card paths: styles.json wanted at engine/assets/facades/styles.json but everything else in the card is TS modules; used a TS catalog (typed, no loader). Suggest the card either accept a TS module or add a schema for styles.json so data-driven styles in B4 have a contract.
- Roof CC0 textures (item 7) not done: procedural world-UV striping instead, same licence-risk reasoning as the ground atlas. The identity.schema.json roofs.texture field is ready for the CC0 upgrade.
- Check list includes "desktop budget holds with 2,000 buildings (synthetic stress scene)" — needs the A2.13 bench/shot modes to be meaningful; deferred rather than hand-rolling a throwaway stress harness.

## 2026-12-24 A3.1 — rapier3d-compat 0.21.0 heightfield defect (repro)
- ColliderDesc.heightfield(nrows, ncols, heights, scale): scale is the FULL x/z extent (not per-quad spacing) and nrows/ncols are matrix point counts (quad counts crash the wasm with "unreachable"). With a correct 3x3 matrix (verified via collider.heightfieldHeights()), dynamic balls still fall through most of the field: flat fields rest fine, but any height variation breaks contacts in a patchy pattern; FIX_INTERNAL_EDGES does not help. Rebuild the terrain collider with heightfields when the library is fixed; until then the card's "heightfield collider" is a decimated trimesh (same API surface, ChunkColliders).

## 2026-12-24 A3.2 — deviations and gotchas
- Look controls: card asks for pointer-lock mouse + right-half touch look; currently look is OrbitControls drag/pinch (already interactive). Proper camera modes + look rework land in A3.3 (cameras).
- Headless CDP verification gotcha: the karakeep sidecar Chrome renders at ~4 fps under the dev server, and the fixed-step loop sheds backlog, so real-time "hold W for 5 s" only advances ~0.2 s of sim. Deterministic browser checks must drive player.update + world.step directly in page.evaluate (600 steps = 10 sim-s), like the vitest rig does.
- Character spawn must wait for the focus chunk's colliders (chunk:loaded l0 -> chunkColliderData resolved); spawning at t0 falls through the not-yet-built terrain.

## 2026-12-24 A3.3 — deviations
- Vehicle chase camera (distance 5.5→8 m, FOV 70→82) and driver's-seat camera are deferred to A3.4 (car) since they need the vehicle body to exist; cinematic cutscene path camera deferred to a polish pass.
- Debug-only page hooks extended for deterministic in-browser checks: __followCam, __v3, __rapier. The rAF frame loop doesn't run during a synchronous page.evaluate, so camera e2e must call followCam.update(1/60, playerPos) inside the walk loop — sampling the live camera without doing that tests a stale position (caught this: first probe reported 0 hits while sampling the pre-walk camera).

## 2026-12-25 B0 live run on the first real city: bug cluster (R-13)
The first live OSM fetch ran the real-data paths for the first time (REVIEW predicted this). Found and fixed:
- `scout districts`: bbox-clipped admin relations produce degenerate rings → shapely `ValueError` (only IndexError/KeyError were caught) and invalid polygons → `unary_union` TopologyException. Fix: catch ValueError + `buffer(0)` repair, drop empties.
- `osm_place` fallback was fixture-only (`raise RuntimeError` for method != fixture). Now reads the same cached Overpass extracts as `load_layers`.
- `shapely 2.x`: `MultiPoint.voronoi_diagram()` is gone → `shapely.voronoi_polygons(multiplier)` (module function). The fixture never exercised this path.
- `config.hero_polygons` passed a `City` object to `load_districts(city: str)` — type bug never hit because the fixture has districts.
- Detection heuristic: any path that only the fixture exercised is suspect on first real data. Before calling a scout/build step "done", run it on the real city once.
- Symptom in city.yaml terms: Lindau island has NO admin_level 9/10 boundaries (only levels 2–8, mostly bbox-cut garbage) → districts fall back to place-Voronoi (39% coverage). Districts are re-visited at B1.2 (osm_place/grid choice); not load-bearing for the AS slice.

## 2026-12-25 B0: minimal GeoTIFF reader needed LZW + Deflate (real DGM1 tiles)
- Real Bavarian DGM1 tiles are LZW-compressed (compression tag 5) float32 — the A1.1 reader ("what our DEM sources produce" = uncompressed) rejected them, and there is no osmium/rasterio here to convert. `util/geotiff.py` now decodes LZW + zlib strips with optional horizontal-diff predictor. Verified byte-identical against Pillow's independent decoder on both committed tiles (`pipeline/tests/test_geotiff_lzw.py`, negative control: truncated file must raise).
- TIFF-LZW gotcha #1: the code-width switch happens at table size `2^width − 1`, NOT `2^width` (libtiff early-change). Rule "2^width" decodes garbage — found by brute-forcing both rules against Pillow output.
- TIFF-LZW gotcha #2: the KwKwK case (code == next-free table entry) needs `table[code] if code < len(table)`; and a strip decodes to `rows_per_strip × cols × 4` bytes, NOT its compressed byte count.
- Pillow's own LZW *encoder* uses the other early-change convention → the regression test uses the real committed tiles (`cities/lindau/cache/manual/dgm1_de_by/`, ~3 MB, un-ignored in .gitignore), not a PIL-written synthetic.
- Negative-control order gotcha: writing `broken.tif` into the globbed tile dir polluted the sibling test (TILES is computed at import). Write scratch files to a temp dir.

## 2026-12-25 B0: Bavarian manual tiles are fetchable without a browser
- The opengeodata detail pages are JS SPAs, but the tile grid is a WMS: `GetFeatureInfo` on `https://geoservices.bayern.de/od/wms/grid/v1/opendatagrid?service=wms&...&query_layers=<lod2|dgm1>&srs=EPSG:25832&bbox=<x,y,x+100,y+100>&width=200&height=200&x=100&y=100&info_format=text/html` returns the direct download URL (`download1.bayernwolke.de`). LoD2 tiles are 2 km (`550_5266.gml`, 50 MB), DGM1 1 km (`551_5265.tif`/`551_5266.tif`, ~3 MB). Detection: the `abgabe_link` in `opengeodata_datensaetze.json` names the grid service.
- Exact attribution wording (from geodaten.bayern.de Nutzungsbedingungen/FAQ): "Geobasisdaten: Bayerische Vermessungsverwaltung – www.geodaten.bayern.de, Lizenz: CC BY 4.0". Recorded in `city.yaml sources.*.params.attribution` (schema has no top-level attribution; the DeStateSource adapters prefer params.attribution over the placeholder).

## 2026-12-25 B0: fetch without osmium / README step order
- No `osmium` CLI on Alpine (R-11) → `fetch --area box:slice` switched `sources.osm.method` from `pbf` to `overpass` (whole-city bbox is ~87 km², above the card's 4 km² Overpass limit — see DECISIONS.md; full-city fetch at B1/B2 needs osmium in a glibc container or per-box Overpass).
- `cities/<c>/README.md` step order is wrong: `scout --step districts` requires a cached OSM extract, so `box` + `fetch` must run BEFORE districts (README lists districts as step 2, fetch as step 4). Correct order: box → fetch → districts → frame.
- `scout --step frame` needs `sources.terrain.params.folder` (the DEM directory) in city.yaml; without it it exits 2 with "nothing to read" — the init template doesn't set it for manual-download adapters.
- CLI nit: `fetch` printed "error: osmium CLI not on PATH" but exited 0 (reported under its own fetch line); the task's overall contract (exit 3 on ManualDownloadNeeded) is fine, but the internal error path should exit non-zero too.

## 2026-12-25 AS.1 slice build on real data — second bug cluster (R-13)
All of these were fixture-invisible; each fix is exercised by the Lindau slice build.
- **Overpass extracts contain complete continent-spanning ways.** The `box:slice` Overpass fetch returned 46,324 ways / 679,765 nodes with node bbox lat 4–17 / lon 43–55; 87% of node refs belong to route/restriction relation member ways (route 105, public_transport 64, restriction 60, multipolygon 33, boundary 23 relations). The roads stage profiled continental geometry and stalled ~1 h. Fix: `sources/osm_parse.py clip_osm()` clips every layer to the area polygon at `load_layers` time (line ways → longest inside-run; partial closed rings dropped; multipolygon/boundary relations re-clipped and re-emitted as synthetic closed member ways with negative ids; route relations never kept). Wired into all six stage call sites. Clip load+to_layers: 27.5 s → 3,966 highways / 6,347 buildings local.
- **clip boundary exactness:** shapely `contains` is False for nodes exactly ON the clip boundary (synthetic test nodes at ±240 of a ±240 box failed). Clip polygon is buffered by 1 m; tests place nodes strictly inside.
- **Roads drape was O(verts × ways):** `roads_mesh._profiles_at` rebuilt a `LineString` per way per mesh vertex (fixture: tiny; Lindau old town: 4,110 ways × tens of thousands of verts → 40+ min unfinished). Replaced with per-group prepared lines + STRtree `dwithin` query; roads stage ~10 min end-to-end. (`group_polygons` itself is fine: 2.8 s.)
- **`sources.buildings.params.folder` is required** by the buildings stage (like `sources.terrain.params.folder` before it); the init template doesn't set it for manual-download adapters. Added `folder: cache/manual/lod2_de_by` to Lindau.
- **`_f(tags[key])` TypeError on explicit None:** `buildings_osm.resolve_roof` passes `tags.get("roof:height")` (None for most real buildings); `_f` only caught KeyError/ValueError. Fixture data never had the key-with-None shape. Now catches TypeError.
- **Bavarian ADV LoD2 has NO semantic surface wrappers:** `bldg:lod2Solid` references bare `gml:Polygon` elements (kind "unclassified", 2,707 buildings in tile 550_5266). `_polygons` now classifies geometrically when semantics are absent: vertical (zero projected area) → wall, planar at min-z → ground, else roof. After fix: 3,012 Ground / 3,912 Roof / 500 Wall in the sample.
- **ground stage: degenerate OSM area ways** (<3 points after clip) crash `Polygon(...)`; skipped now.
- **Self-touching OSM ways crash Polygon() downstream:** a closed way like `A,B,A + close` leaves [A,B,A] after the closing dup is dropped — `Polygon()` raises "linearring requires at least 4 coordinates". Hit in `props` after `ground` (same data, different stage) — `ground` had a per-stage guard, `props` didn't. Central fix in `_way_record`/`_relation_area` (osm_parse): a closed ring with < 3 distinct coords is a line, not an area; degenerate relation member rings are dropped. Per-stage `Polygon` guards are whack-a-mole on real data — centralize record validity in the parser.
- **Bavarian LoD2 "roof" polygons are often non-planar:** a whole multi-plane roof can be ONE ring (11 outer points, 7.8 m span). Newell-normal whole-surface orientation leaves per-triangle normals disagreeing (10 of 814 sampled roof surfaces carried most failing triangles → real-box outward ratio 0.60 vs the ≥ 0.98 gate). Fix: `_orient` now also orients per triangle (roof n.y<0, ground n.y>0, wall nudged-centroid-inside → flip), matching what `_qa_surfaces` tests per triangle.
- **`lod2MultiSurface` was missing from the CityGML wrapper set:** semantic surfaces wrapped via `bldg:lod2MultiSurface > gml:MultiSurface > surfaceMember > gml:Polygon` were read as unclassified (`_semantic_kind` stops at the first non-wrapper parent). Added lod0–lod4 `*MultiSurface` + `multiSurface`/`multiPolygon` to `WRAPPERS` (hermetic test: `pipeline/tests/test_lod2_unsemantic.py`).
- **Shell gotcha (self-inflicted):** `cmd 2>&1 | tail -n; echo EXIT=$?` reports `tail`'s exit status, not the command's. Use `${PIPESTATUS[0]}` or drop the pipe.
- **Wall nudge test is unclassifiable above the ground floor (real LoD2):** measured on 400 real buildings — 10,815 wall triangles classifiable (all already correctly oriented after the per-triangle fix), 1,058 AMBIGUOUS (5 cm nudge lands inside the 2D footprint in BOTH directions: dormer cheeks, bay walls, chimney sides — median wall height 12 m), 0 provably-wrong. The card's test only works for walls near the ground ring. QA change (documented deviation, AS.1): ambiguous triangles are excluded from the outward ratio's numerator AND denominator; only provably-inward triangles are failures. `_orient_triangles` flips only provably-inward walls. Fixture gate unchanged (planar prisms: 0 ambiguous).

## 2026-12-25 AS.1 slice build — QA findings on the first complete chain
- **Bavarian DGM1 nodata sentinel is -9999, not NaN:** 13% of the mosaic. `fill_nodata` only excluded NaN, so -10 km "terrain" flowed into water DEM medians (lake level -10394 m), the water carve, and the seam check (error: "terrain step at shared edges 10 399 m"). Fixed at the terrain_raw load point: anything < -1000 m → NaN before filling.
- **`water_bodies` matching ignored the schema contract:** `_configured_level` matched by `name`/`id`, but the schema defines tag-based `match` ({natural: water, name: Bodensee}); the existing `bodensee` entry therefore never matched, and it read `body["level"]` instead of schema key `level_m` (absolute metres above NHN). Now: `match`-based, `level_m` minus `frame.h0`, `level_src` records `configured:<level_source>`.
- **Lake Constance (the main water body) was silently missing:** it is a natural=water multipolygon RELATION; water stage `_poly` only accepted way records (`area`/`points`) and skipped ring-based relation records. `_poly` now falls back to the largest outer ring for relation recs. Harbor + lake get the gauge level 395.29 m NHN (fact `fact_lindau_water_mean`, gkd.bayern.de) = frame y 0.29.
- **Road graph car LCC 0.038 is REAL geography, not a bug:** the old town is a pedestrian zone; car streets dead-end into footways, which are excluded from the car LCC by design. Raw extract is well connected (4,208/4,405 highway ways share nodes; 3,559 2-way + 673 3-way shared nodes). Car network: 520 components, largest 132 edges (harbor ring + main roads). Accepted with warning; connecting pedestrian zones for driving is an A1.5-full design decision.
- **POI ways can be open lines** (fences/walls carrying POI tags): `Polygon()` on a 2-3 point line crashes — pois stage now uses the line midpoint when Polygon fails/empty.
- **Seam bug root cause — inverted `grow_w` in terrain_raw:** after the sentinel fix exposed real NaN west of the DEM mosaic, chunk `c_-4_*` straddled the grid edge; `sample_chunk`'s per-chunk apron `fill_nodata` then filled that NaN from chunk-dependent neighbourhoods, so neighbouring chunks disagreed at shared borders (seam error 17 m, worst borders all in the `c_-4_*` column). The global "extend by edge replication" had `grow_w = (minx − chunk) − x_first` — sign inverted, so the west shortfall (2,288 cells) was never padded while east/north/south grew correctly. Fixed to `x_first − (minx − chunk)`; verified both sides of every previously failing border now sample bit-identical values from one fully-covered grid. Lesson: the per-chunk apron-fill contract ("shared border cells filled from the same true samples") only holds when the global grid is complete — a per-chunk fallback fill silently breaks it. Any NaN surviving the global fill must be treated as a stage error, not filled locally.
- **Stage caching gotcha:** `inputs_hash` covers DEM bytes + params + `STAGE_VERSION`, not code, so editing stage code without bumping `STAGE_VERSION` silently reuses stale outputs (QA numbers didn't change after the first fix). Bump the version constant with every behavioural stage change.
- **AS.1 thin rows: engine-side modules + browser verify (2026-12-25):** A2.5-thin (asphalt/cobble procedural world-space materials), A2.6-thin (water layer: baked water GLBs + fresnel shader), A2.7-thin (instanced tree/lamp/bench from props.json; `car_parked` deliberately skipped until the A2.7 full card — it reuses vehicle models), A2.8-thin (SkyDome + day/dusk/night presets replacing the A2.4 temp night rig), A2.12-thin (`window.__game` ready/teleport/stats + click position picker; picker counts as a place source), A2.13-thin (`?shot=<id>` camera pin + `SHOT_READY` title handshake; bench overlay already existed from A2.13 bench part). Hermetic tests in `engine/tests/as1-thin.test.ts` (R16: 17 tests incl. negative controls). Vitest has no DOM environment on this box — game-api/shot-mode are written environment-agnostic (injectable global target, no `window`/`document` at import time); test global stubs replace `window`/`document`/`fetch`. The A0 physics demo cubes are now gated to `?city=fixture`.
- **Road ribbons are draped 2-7 cm proud of the terrain at their vertices but bury between them:** vertices sit above ground (verified in-browser vs terrain.bin bilinear), yet at street level only hairline "cracks" of the asphalt show. Cause: road drape samples the DEM sparsely along the polyline; between vertices the ribbon dips under the terrain grid's bilinear surface (plus terrain grid at 1 m resolution microrelief). Fix belongs to the A1.5 full card (denser drape sampling along the ribbon, sample every ~2 m) — do NOT compensate with a bigger z-offset, that would float the roads.
- **Pre-existing full-suite test flake:** `physics-world.test.ts` (sphere-on-terrain contact) and `vehicle-variants.test.ts` (bus idle drift) fail intermittently when the whole vitest suite runs in parallel workers, pass in isolation. Load-sensitive physics timing, not product code. If it blocks a gate run, re-run the failing file alone.
- **M2 legacy regression reinterpreted on real data:** the legacy prototype's 176 buildings come from Bavarian LDBV LoD2 CityGML (survey footprints); the current build uses OSM footprints. Per-building centroid scatter is ~1.5 m median / 7.5 m max — pure data-source difference (mean global offset after frame transform: 0.03/0.09 m). A per-building ≤ 0.05 m gate is unsatisfiable across sources; `pipeline/tests/test_legacy_m2.py` pins the frame instead: global displacement < 0.5 m and ≥ 85 % of legacy buildings within 5 m of a current building. Wrong frame sign conventions give 6-7 m medians, so the test catches flips/drift. Legacy frame convention recorded in the test docstring (bearing rotation + z = −(north − origin_n)).
- **Districts stage: two real bugs found while unblocking content authoring (2026-12-25).** (1) Place-Voronoi pairing paired place nodes with Voronoi cells from two INDEPENDENT sorts (nodes by OSM id, cells by centroid) — the "Insel" node's cell was 4 km away and the three whole-city districts carried other nodes' geometry. Fixed: each node now takes the cell that contains its point. (2) `_city_boundary` (the clip envelope) unioned bbox-clipped admin rings whose reconstruction bridges the clip gap far outside the extract (Deutschland/Österreich fragments spanned 400+ km), clipping away most district cells. Fixed: parts must lie inside the extract bbox, and the union must contain the frame origin; otherwise fall back to the research bbox. Result: Lindau now has 7 districts including `insel` (the island, previously missing entirely — content referencing districts had no valid id for the slice). The content kit's earlier "use insel" advice was correct only after this fix.
- **Cross-checking AI-authored content against build data is mandatory:** the schema validator passes content whose `place.osm` refs don't exist in the build extract (the validator can't see gitignored data). Local spot-check script against the cached OSM extract caught nothing this round (all 12 landmark refs + POI ids real), but the check must be part of the review loop for every external content contribution.
- **Engine: missing terrain read as "blue ground" (user report, 2026-12-25).** A transient ground.png/terrain.bin 404 (chunk rebuild rewriting files while the dev server streamed) permanently removed the terrain mesh — GroundLayer never retried, the streamer never re-adds — and the sky dome painted the horizon colour over the whole lower hemisphere, so the hole looked like a calm blue floor. Fixes: GroundLayer now retries failed chunk loads with backoff (4 attempts, cancelled by remove/dispose), and the dome fades dark below the horizon so missing data is obvious. Diagnosis trick: average-RGB band analysis of a CDP screenshot distinguishes blue floor (b>r) from soil/brown ground; blocking `*ground.png*` via CDP Fetch interception reproduces the failure deterministically.
- **POI visibility:** the slice build's pois stage produced only way-attached POIs (310, zero shops) because clip_osm's final node re-collection kept only way-referenced nodes, dropping standalone tagged nodes (all 89 in-slice shop nodes, real entrances, landmark nodes). Fixed in osm_parse.py with a regression test; slice now has 1584 POIs / 620 named. Content authoring against the kit needs this fix.
- **Engine: terrain invisible on real GPUs, fine in software WebGL (user report, 2026-12-25).** buildTerrainGeometry allocated normals for grid^2 verts while positions/uv/index covered grid^2+4*grid (skirt). ANGLE validates attribute buffers against the index range and rejected every terrain draw with GL_INVALID_OPERATION "vertex buffer is not big enough for the draw call"; SwiftShader (my CDP test browser) drew anyway — two renderers, two realities. Fix: copy computeVertexNormals' full array, overwrite only the grid part analytically. Detection: real-GPU browser + F12 console GL spam; the bench overlay now carries WebGL2/maxTex + ground chunk count + FAILED ids. Never trust a software-renderer-only pass for draw-call validity.
- **Engine: car falls into the abyss past ~300 m from spawn (user report, 2026-12-25).** Three compounding defects: (1) the streamer focus stayed fixed at the spawn point, so L0 chunks + colliders only existed near spawn while visual L1 terrain continued for 1 km; (2) slice builds exported 758 multi-chunk ("large") buildings from the whole city with no bbox in the manifest — the streamer collapsed every one to centre (0,0), gave them priority 0, and starved the actual terrain chunk loads (ground 0, player never spawned); (3) no safety net on foot. Fixes: focus now follows the driven car or player with velocity lookahead; pipeline filters large entries to the built area and writes bbox [x0,z0,x1,z1]; streamer penalises bbox-less large entries; A3 step-6 safety net implemented on foot (last safe spot + void floor), car gains an absolute void floor for null ground queries. 758 large -> 66 in the Lindau slice. 10-min drive check still to be done by hand.
- **Engine: mobile/touch gaps.** `?profile=mobile` silently fell back to desktop (only desktop/tablet exist) — accepted as a tablet alias now. Touch ACT fired `interact`, which nothing consumes yet, while enter/exit car was F-key only: ACT now toggles the car until A5 makes it context-sensitive. Touch had no run: pushing the joystick past 85 % of its radius now sets run.
