# DECISIONS

One entry per decision, newest first. Gate decisions use the title `G<n> <city> <date>`.

## 2026-12-24 G0 lindau (partial): pilot, profile, art, vehicles, locales
- decided (human, in chat): pilot = the island (Lindau Insel, 0.68 km²); profile `desktop`; art `stylized_real`; pilot vehicles on foot + car + boat; locales de + en. Memory interview postponed. Vertical slice order accepted (Lindau intake + slice before A3.5/A4).
- why: playbook B1 known-city shortcut; the island has little car road (mostly footways/pedestrian streets), so the slice box must include the road bridge and a mainland stretch (README step 3).
- NOT decided yet: frame freeze (needs real data), official Bodensee gauge level, district id of the island.
- by: human; recorded by review session
- affects: cities/lindau/city.yaml, cities/lindau/README.md

## 2026-12-24 Brake strength is specified as deceleration in g (A3.4)
- decided: vehicle definitions use `engine.brakeDecelG` / `handbrakeDecelG`; `Car` converts with `BRAKE_UNITS_PER_G = 6.6`. The raw `brakeForce`/`handbrakeForce` fields are gone.
- why: measured on rapier3d-compat 0.21.0 (1100–9000 kg): the wheel brake is not friction-limited (3 g from 100 km/h) and its units scale with mass; decel in g ≈ 6.6 × brake / mass up to ~1.4 g, then it saturates. A physical unit makes definitions comparable and tests meaningful.
- by: agent (review session, A3.4/A3.6)
- affects: engine/assets/vehicles/*.json, src/vehicles/{car,vehicle-def}.ts

## 2026-12-24 Tyre friction 1.5/1.3 and a parking lock (A3.4)
- decided: `frictionSlipFront/Rear` = 1.5/1.3 for car_compact (1.2–1.6 for heavier ones); the handbrake also damps horizontal chassis velocity (×0.2/step) below 1 m/s on ≥3 grounded wheels.
- why: Rapier's default friction gives 3–6 g lateral and flips the car at 110 km/h with full lock; the wheel brake leaves a 0.04 m/s creep on a 20 % slope, the card wants < 0.1 m in 5 s.
- by: agent (review session)
- affects: car_compact.json, car.ts (PARK_SPEED, PARK_DAMP)

## 2026-12-24 Tests are hermetic: conftest rebuilds the fixture build when stale
- decided: `pipeline/tests/conftest.py` hashes the compiler code + fixture inputs and runs `build --area all` when `cities/_fixture/build/` is missing or the hash differs (`CITYGAME_REBUILD=1` forces it).
- why: a clean checkout failed 17 tests + 18 errors because tests read gitignored build output (the build-data zip handed over with the repo was also stale: 16 chunks vs 14 now).
- by: agent (review session)
- affects: pipeline/tests/conftest.py, A0.8 card (playbook v1.2)

## 2026-12-24 Unimplemented commands exit 2; `qa`, `fetch`, auto-districts (AGENTS R17)
- decided: stub `task.py` targets exit 2 and name their card; `citycompiler qa` = `build --stage qa`; `build` runs `scout --step districts` when no district geometry exists; `fetch` implemented (osm via Overpass or Geofabrik PBF + osmium clip, state/DEM adapters report manual downloads with exit 3, sha256 + licence into sources.lock.json).
- why: stubs that print "not implemented" and exit 0 look like success to a driver script; `fetch` was a stub behind "done" cards, so the real-data path had never run.
- by: agent (review session)
- affects: tools/task.py, pipeline/citycompiler/{__main__.py,process/fetch.py}; **fetch against live servers is untested** (mocked in tests/test_fetch.py)

## 2026-12-24 `init` writes only registered adapters, region-based (B0.3)
- decided: `init` picks `lod2_de_by/dgm1_de_by` (BY), `_nw`, `_he` for DE states, else `lod2_manual` + `copernicus_glo30`; locales = [local language, en].
- why: it wrote the unregistered adapter `osm_extrude`, so `fetch` failed on every new city.
- by: agent (review session)

## 2026-12-24 CI runs `check` on GitHub Actions (A0.8)
- decided: yes — `.github/workflows/check.yml` runs `python tools/task.py check` on every push to `main` and on PRs (ubuntu-latest, Python 3.12, Node 26; deps via `pip install -e pipeline[dev]` + `npm ci`; no Playwright browser download since `check` runs no e2e).
- why: the A0.8 card asks the human once; answered in session.
- by: human decision, recorded by agent (A0.8)

## 2026-12-24 Engine TypeScript pinned to 6.0.3, not 7.1.2 (A0.8)
- decided: engine `typescript` pin changed 7.1.2 → 6.0.3.
- why: `typescript-eslint` 8.77.0 (the only line supporting ESLint 10's flat config in practice) rejects the TS 7 API at import time and its peer range is `<6.1.0`; TS 7's native parser is not yet consumable by it (issue typescript-eslint#10940). TS 6.0.3 satisfies both `tsc` and the linter; typecheck + vitest verified green on 6.0.3.
- by: agent (A0.8), superseding the A0.2 pin decision
- affects: engine/package.json, engine/package-lock.json

## 2026-12-24 Fixture manual data is committed (A0.7)
- decided: `cities/_fixture/cache/**` is no longer gitignored (`!cities/_fixture/cache/` exception), so `fixture.osm`, the fixture DEM and the LoD2 CityGML are committed.
- why: A0's done-when requires `make setup && make check` green on a fresh clone without network access; the fixture's manual inputs must ship with the repo. Real cities keep `cache/` ignored.
- by: agent (A0.7)
- affects: .gitignore, cities/_fixture/cache/**

## 2026-12-24 Shared helper semantics (A0.5)
- decided: `headingToYaw(deg)` returns `-deg` in radians, so a three.js object with `rotation.y = yaw` (default forward −z) faces the compass heading; `seeded(seed, id)` hashes the string `"<seed>|<id>"` with FNV-1a-32 and feeds mulberry32 (canonical JS variant); chunk ids use `floor(x/S)`, `floor(z/S)`. Shared test vectors live in `tests/vectors.json` at the repo root (10+ cases per function), generated once from the Python implementation.
- why: fixes the conventions from `foundations/02-conventions.md` into testable code; the root location serves both `engine/tests` (vitest, JSON import) and `pipeline/tests` (pytest).
- by: agent (A0.5)
- affects: engine/src/core/helpers.ts, pipeline/citycompiler/util/, tests/vectors.json, engine/tsconfig.json (`resolveJsonModule`)

## 2026-12-24 Pipeline scaffold dependencies
- decided: pin the Python stack in `pipeline/pyproject.toml`: pyproj 3.8.0, shapely 2.2.0, numpy 2.5.5, lxml 6.2.1, mapbox-earcut 2.1.0, trimesh 5.2.6, pygltflib 1.16.5, Pillow 13.0.0, matplotlib 3.11.2, jsonschema 4.26.0, pyyaml 6.0.5, requests 2.34.2, pytest 9.2.0. Put rasterio 1.5.2 and osmium 4.4.0 in the optional `geo` extra because PyPI publishes no musl/Alpine wheels for them (checked on PyPI).
- why: A0.3 scaffold; the core CLI and tests need no geospatial wheels, and `make setup` installs `pipeline[dev]` into `pipeline/.venv`.
- by: agent (A0.3)
- affects: pipeline/pyproject.toml, pipeline/citycompiler, tools/task.py

## 2026-12-24 Engine scaffold dependencies
- decided: pin exact versions in `engine/package.json`: vite 8.4.6, typescript 7.1.2, three 0.188.0, @types/three 0.188.0, @dimforge/rapier3d-compat 0.21.0, lil-gui 0.21.0, vitest 5.1.2, @playwright/test 1.66.1, eslint 10.17.0.
- why: A0.2 scaffold; exact pins keep installs reproducible via `engine/package-lock.json`.
- by: agent (A0.2)
- affects: engine/package.json, engine/package-lock.json

## 2026-12-24 Code licence: MIT
- decided: use the MIT licence for this repository.
- why: permissive open-source licence suggested by playbook task A0.1; chosen by the human.
- by: human
- affects: LICENSE

## 2026-12-24 A1.8 height semantics and building:part
- decided: an explicit `height` tag is the eave/wall height (roof adds on top), matching the card's `building:levels x 3.0 (+ roof)` pattern; `building:part` ways replace their parent outline literally — the outline is not emitted when a part lies inside it, only the parts are built (fixture: w/200081 dropped, w/200082 built at 18 m).
- why: card A1.8 wording "building:part replaces the outline"; treating `height` as eave keeps the LoD2 fixture consistent (levels 2 -> 6 m walls + 2.5 m roof = 8.5 ridge, same as the GML).
- by: agent (A1.8)
- affects: pipeline/citycompiler/process/buildings_osm.py, tests/test_buildings_osm.py

## 2026-12-24 A1.12 chunk export conventions
- decided: roads are split per chunk by triangle centroid (verts duplicated at chunk borders); l1.glb is a byte copy of l0 (tier shaders differ engine-side per 02-conventions); building l0 triangles split into `walls`/`roofs` meshes by vertex normal (|ny| >= 0.5 -> roofs, ground caps included); L2 prisms ship as mesh `walls` with recomputed flat normals and no UVs; chunks without L2 content get a valid empty GLB (not an l0 copy).
- why: the A1.7/A1.8 npz stores global triangle indices, so per-building extraction remaps against the full arrays; an l0-copy l2 would double background-tier download size for no benefit.
- oversize rule: a building whose footprint spans more than one chunk goes to build/large/b_<bid>_l{0,2}.glb and is excluded from chunk GLBs (fixture: none). Tier is `hero` for all chunks while districts.json has no polygon geometry (fixture); polygon WKT lookup is implemented for real cities. manifest.version = git short hash + date.

## 2026-12-24 A1.14 QA report layout and terrain seam policy
- `process/qa_report.py` (CLI stage `qa`, last in READY_STAGES) reads all stage qa.json files and chunk outputs and writes to `cities/<id>/qa/`: `geodata-metrics.json` (metrics + seams + warnings/errors), `plots/*.png` (tier map w/ chunk grid, hillshade, ground classes, graph components, LoD2-vs-OSM footprints), `geodata-report.md` (summary table). Plots use matplotlib (Agg), no tight bbox; seam/spike thresholds live in module constants.
- Terrain metrics: spikes = adjacent-sample jumps > 2 m, scoped to the hero polygon, split into land vs water-carve (within 3 m of a water poly); only land spikes warn. Seam check compares same-step chunk borders only (different tiers legitimately differ); threshold 0.05 m; duplicate building ids across index.json/index_osm.json are an error.
- Terrain raw global fill (decision carried into A1.4 code): DEM nodata is filled once on a globally padded + edge-extended grid in `run_terrain_raw`; chunks never fill nodata independently. STAGE_VERSION bumps invalidate work/terrain_raw/.done (currently a1.4-6).
- Neighbouring-area seam checks (roads continuous across area boundaries) are reported as skipped — a single-city build has no adjacent built areas yet; the fixture checks intra-area chunk seams instead.

## 2026-12-24 A1.15 scout conventions
- `process/scout.py` + CLI `scout --step resolve|districts|metrics|score|map|water|options|all` (writes research files; `frame` stays print-only). District ids are slugs of the OSM name with disambiguation "(...)" groups dropped ("Oldtown (Fixture)" -> `oldtown`) — the fixture contract in playbook/examples/README.md pins the ids `oldtown`/`harbour`, so the fixture relation names were renamed to match (display names were not contractual).
- districts.json is written twice: pack root (schema registry: id, name, source, tier, maturity, area_km2) and `build/work/districts/districts.json` ({id, geometry} geojson in FRAME coordinates, read by config.district_polygons). Coverage is computed against the union of admin boundaries at levels outside `districts.admin_levels`; a warning prints below 95%.
- Fallback chain: admin boundaries -> place=suburb|quarter|neighbourhood nodes -> Voronoi clipped to the city -> 1 km grid (districts.grid_km). Fixture uses admin boundaries (2 districts, 100% coverage).
- Score per B1.6 with default weights (identity 30 / affordances 25 / culture 15 / distinct 10 / data 10 / cost 10); city.yaml `scout.weights` overrides. `score_parts` is persisted in research/district-scores.json so `options` can rank by the affordances component after reload. Landmark importance is a cheap proxy (historic/tourism/wikidata/heritage counts) — B3's formula replaces it.
- `options` applies the B1.7 size rules; fixture districts are 0.18 km² each, so opt1/opt2 merge best district + best neighbour (0.36 km²) and opt3 = second-best district. Pilot-options geojson geometries are frame coordinates (noted in properties).
- The pond (0.16 ha) is below the 1 ha threshold, so fixture research/water-bodies.json is empty — correct per card.

## 2026-12-24 A1.R1 landmark long list
- `process/landmarks.py` + CLI `research landmarks [--area city|pilot|district:<id>] [--write]`. OSM candidates from the card's tag set (wikidata/historic/heritage, tourism attraction|museum|viewpoint|artwork, building church|cathedral|castle, man_made tower|lighthouse|water_tower, amenity=place_of_worship) classified into the landmarks.schema categories; Wikidata SPARQL (wikibase:box) implemented for live cities — skipped for the fixture (deterministic offline run), so fixture sitelinks/photos stay 0 and hand-set values must not be clobbered by the merge.
- Merge rule (`--write`): match by ref osm/wikidata; existing entries keep id/tier/status/features/measured — only sitelinks/photos refresh when the new value is > 0 (0 = "no data", never overwrites), importance recomputed per B3.1 (30·tourism_listed + 25·min(1, sitelinks/20) + 15·visual + 10·footprint + 10·min(1, photos/10) + 10·hook + 10·memory, cap 100). New candidates enter as tier C / status candidate / lod2_only.
- Fixture tower w/200030 got real landmark tags (man_made=tower, tourism=attraction, wikidata Q900001, heritage 8) in fixture.osm so the longlist check "candidates > 0 with an osm ref" holds; display name unchanged.

## 2026-12-24 A1.R2 reference images
- `process/refs.py` + CLI `research refs <lm_id>`. Live cities: Wikidata wbgetclaims (P18 image + P373 Commons category) -> Commons API categorymembers (iiurlwidth 1600, jpeg/png only) -> download to research/refs/<lm_id>/commons_NN.* + ledger entries (usage reference_only, author/licence from extmetadata). Mapillary needs an app token — deferred until a city needs it.
- Fixture (offline): the pack's canned ledger entries declare research/refs/lm_fixture_tower/{south,east}.png; the tool renders synthetic stand-ins (matplotlib front elevation from landmarks.json.measured, Agg, no bbox_inches tight) for any missing file and is idempotent — existing files and ledger are never touched.

## 2026-12-24 A1.R3 measured dimensions
- `process/dims.py` + CLI `research dims <lm_id> [--write]`. From the landmark's LoD2 building: w/d from the minimum rotated rectangle of the GroundSurface (long = width, short = depth — bug found: duplicated side lengths sorted, take max/min not [0]/[1]), h = max(roof top, height attr) − ground z; eave/ridge from roof-surface edge z (gable-end WALLS reach ridge height, so wall-top max is NOT the eave); roof type = gml roofType, else geometry fallback (2 sloped roof surfaces -> gabled, else hipped), else the OSM roof:shape tag via build index then OSM layer lookup. `--write` merges into landmarks.json.measured only when the entry changes; identical values are a no-op (keeps the fixture pack's compact JSON style — json.dumps reformats the whole file otherwise).
- Fixture check: tower reproduces the hand-curated measured exactly (10×10, h 32, pyramid via OSM tag since the LoD2 massing roof is flat).

## 2026-12-24 A1.R4 culture seed
- `process/culture.py` + CLI `research culture-seed`: Wikipedia article per city locale + en, Wikivoyage (en + first locale) via MediaWiki API (prop=extracts|info, explaintext, redirects) -> research/sources/<site>-<lang>.md with provenance header (URL, revision id, CC BY-SA 4.0 licence, retrieved date) + "Researcher input only — never game text" marker. Missing article prints and continues (a real city can lack a Wikivoyage page).
- Fixture (synthetic city, no real articles): deterministic placeholder files (stable within a day — no per-run timestamp, only the Retrieved date), so the offline check passes and the shape for real cities is visible. The placeholders are committed with the pack.

## 2026-12-24 A1.R5 find + A1 wrap-up
- `process/find.py` + CLI `research find "<name>"`: case-insensitive substring search over named nodes/ways/relations of the city's own OSM source; type from a tag priority chain, district via scout district geometry, frame position via node/way/relation centroid. Empty result falls back to Nominatim bounded to the resolved city bbox for real cities (fixture: city-extract search always answers).
- A1 "Done when" verification: `build --area all` + QA offline on the fixture — 14 chunks, minimap 78 tiles/zoom, QA 0 errors / 1 known warning (card-mandated lake level). The `qa` CLI subcommand stays a stub by design: QA runs as the last build stage (A1.14).

## 2026-12-24 A2.1 app shell + profiles
- `core/params.ts` (all 14 card URL params, flag forms for bench/debug, safe seed parsing) and `core/profiles.ts` (desktop/tablet per the card table; `resolveProfile` accepts auto with an isTabletLike UA hint, unknown ids fall back to desktop).
- `core/shell.ts`: renderer per profile (pixel-ratio cap, antialias, PCF soft shadows, ACES filmic, sRGB), fixed-step accumulator 60 Hz with max 5 steps/frame then backlog shed, pause on hidden tab (accumulator drained), resize, WebGL failure panel instead of a hard crash. Fog starts at 55% of fogEnd.
- main.ts keeps the physics demo scene but runs through the shell (onStep/onFrame callbacks); `__benchInfo` now reports three revision + `describeProfile(profile)` so `?profile=tablet` is visible in the debug overlay. Browser e2e check stays blocked (no Chromium in container) — verified by unit tests on params/profiles/overlay line.

## 2026-12-24 A2.2 pack loader + chunk streamer (+ pipeline axis fix)
- Pipeline bug found while wiring the engine: roads/water meshes emitted verts as (x, z_game, height) while 02-conventions says (x = east, y = height, z = south). Fixed in roads_mesh.py (_surface_tris, bridge walls, railings, piers, rails) and water.py; regression test test_game_axis_vertex_order pins slot order for every mesh kind. Fixture rebuilt (16 chunks, QA 0 errors / 1 known warning).
- engine/vite.config.ts serves the cities/ tree at /cities/ (path-traversal guarded, correct mime for glb/json/png/webp) so the dev server loads build/manifest.json + chunk files straight from the repo. Added @types/node 26.6.12 (pinned) to types.
- world/city-pack.ts: manifest + content/*.json + i18n loading, manifest-relative url() helper; content files optional (missing = skipped, not fatal).
- world/chunk-streamer.ts: desiredLod by distance+tier (non-hero never L0), priority = dist − 0.5·(v·dir)·2 s, ≤4 concurrent fetches, one in-flight load per chunk, stale-swap check at resolution time (chunk beyond radius or wanted lod changed → drop), keep-old-LOD swap, LRU(12) keyed by chunk id + lod (entry parked on unload, evicted entries disposed only when not visible). unloadBeyond defaults to 2×l1Distance.
- main.ts loads the pack for ?city=, frames camera + sun shadow frustum over the chunk bounds, feeds streamer.update from the focus each frame; pack failure shows the WebGL-style failure panel with the reason. __benchInfo reports chunk stats.
- Visual browser check still blocked: Playwright's chromium builds are glibc, this container is musl — binary won't exec. Verified over HTTP instead (manifest/chunks/terrain/content all 200) + 24 vitest tests.
- Exposure: Tower relay container `city-dev-relay` (alpine/socat, proxynet, `-p 5173:5173`, restart unless-stopped, target `tcp:opencode:5173`) serves the dev server at http://10.88.88.10:5173. The opencode container itself only publishes 4096. Remove with `ssh tower docker rm -f city-dev-relay` when a real serving path (static build or template) replaces it.

## 2026-12-24 A2.3 terrain + real-browser verification loop
- Visual verification now runs through the karakeep sidecar Chrome (CDP ws://172.19.0.24:9222 from the opencode container, proxynet). Playwright-core 1.66.1 installed --no-save for checks only. Screenshot via raw CDP Page.captureScreenshot (playwright's own screenshot hangs waiting on document.fonts in that browser).
- Ground material: MeshStandardMaterial + onBeforeCompile; ground.png sampled nearest with a 4-texel gather (bilinear weights) so class borders blend; atlas tile UVs are fract(worldXZ / tileSize) world-scale; slope blend to rock over 35 deg via vWorldNormal. Terrain gets polygonOffset so draped roads/buildings win depth at equal height.
- Terrain geometry: skirts 2 m below edge verts with per-edge winding (north/east normal order, south/west flipped) and analytic heightfield normals for grid verts (cross-chunk continuity; computeVertexNormals alone shades seams against skirt verts).
- Ground atlas: procedural canvas (4x4 tiles of 256 px, one per A1.9 class), LinearFilter no mipmaps (fract() tile UVs break mip derivatives -> banding). Deviation from card (CC0 Poly Haven/ambientCG sets) logged in PLAYBOOK_FEEDBACK; ambientCG reachable for the upgrade.
- Shadow rig: r188 removed PCFSoftShadowMap (falls back to PCF with a console warning) -> use PCFShadowMap; shadow camera must set near/far explicitly (defaults 0.5/500 clip a city lit from ~800 m); normalBias 0.5 for the large ortho. ACES filmic eats light: sky background 0x9db8d2, hemi 2.6, sun 3.2 reads correctly.

## 2026-12-24 A2.4 facades
- Facade style catalog lives in engine/src/world/facade-styles.ts (typed TS, no fetch); the card wanted engine/assets/facades/styles.json. Atlas painting and the shader both read the same module; a JSON import would add a loader step without changing content. If B4 cities need data-driven styles, move the module behind a fetch then.
- Facade atlas is procedural canvas (8 styles x 3 variants, 128 px cells): wall pixels transparent (vertex tint shows through), glass alpha exactly 1 doubles as the night lit mask. GLTFLoader renames duplicate mesh names (walls_1, roofs_2...), so assignment matches by prefix, not equality.
- ?time=night sets litRatio 0.38 + a temporary dark rig (shell.setNight: dark fog, hemi 0.5, sun 0.25). Scene-wide time of day stays A2.8; this rig only makes lit windows verifiable.
- OrbitControls (three examples addon, touch: 1 finger rotate, 2 finger dolly/pan) wired to the shell canvas; default camera is now a low oblique view (max(50 m, 0.06*ext) up, 0.26*ext back) instead of the 250 m aerial that read as specks. Debug mode exposes window.__cam / window.__scene for verification and the A2.12 test API.

## 2026-12-24 A3.1 physics colliders
- Terrain colliders are decimated trimeshes (every 4th heightfield point, ~7.7k tris per chunk) instead of Rapier heightfields: the 0.21.0 compat build's heightfield narrow phase lets dynamic bodies fall through fields whose stored heights are provably correct (repro in PLAYBOOK_FEEDBACK). ChunkColliders opts {decimate: 1} gives the exact 251² grid where tests need it.
- Static colliders attach at the streamer's L0 radius (~300 m) via chunk:loaded(lod=l0) and are removed on chunk:unloaded; building/bridge/pier trimeshes reuse the already-loaded GLB scene (matrixWorld applied), so collider geometry always matches what is rendered.
- Props use a small shape catalog in chunk-colliders.ts (tree/lamp cylinder, bench cuboid, fountain disc) as approximation until A2.7 places real prop meshes; sizes are guesses flagged there.

## 2026-12-24 A3.2 on-foot controller
- Player body is kinematicPositionBased with gravity integrated in OnFootController (vy -= 9.81*dt), the pattern Rapier's KCC examples use; dynamic body would fight the controller's movement solving.
- Terrain collider grids overlap by one cell on each side and the far edge lands exactly on the chunk border (step = size/n): adjacent chunk trimeshes share ground instead of meeting at a vertical seam plane. Without this, ghost internal walls between two separate colliders block the character at x=250 even with FIX_INTERNAL_EDGES (which only fixes edges inside one mesh).
- Input layer maps to one ActionState (move/run/jump + edge-triggered interact/enter/camera/map/pause via takeActions()); gamepad polled on rAF, first connected pad wins.

## 2026-12-24 A3.3 follow camera
- Spring arm clamps the boom with world.castRay (player collider excluded) instead of post-hoc camera correction: the camera position is ray-cast head→desired every frame, so it can never be pushed into a wall along the boom; sideways entry is additionally covered by the e2e (300 samples, 0 ball-intersection hits).
- Start mode is follow (third person); orbit is kept as the free-view fallback via the C cycle. Initial view at spawn = 4.5 m behind the player (in-city impression) instead of the previous aerial; pinch/wheel zoom covers 1.2–400 m.

## 2026-12-25 B0 lindau: OSM source method overpass (for the slice), pbf deferred for whole city
- No `osmium` CLI on this Alpine container (R-11), so the pbf path (Geofabrik download + `osmium extract`) cannot run here. The card's ≤4 km² Overpass rule applies to the whole-city bbox (~87 km²), but B0/AS only need the 0.5 km² slice box: `fetch --area box:slice` with `method: overpass` fetched it live (SHA-256 in `sources.lock.json`).
- Whole-city fetch for B1/B2 will need one of: osmium-tool in a glibc container, Overpass per-box queries, or a hosted extraction service. Decision deferred until B1; noted in STATUS Waiting.

## 2026-12-25 B0 lindau: slice box placement (AS.0 pre-work)
- `box slice --around "Maximilianstraße, Lindau" --size 500`: 5.6 km of car road inside the box (requirement ≥1 km), 79 landmark candidates, centre at frame (−40, −7) → lat/lon 47.5441–47.5486, 9.6806–9.6872 (island core, bridges + harbour within reach). No need for the Landtorbrücke 700 m fallback.
- Box spans UTM32 tiles E 550–551 km, N 5266–5268 km → two DGM1 tiles (551_5265, 551_5266) and one LoD2 tile (550_5266) cover it.

## 2026-12-25 B0 lindau: manual tiles fetched via the opengeodata WMS grid service
- LoD2/DGM1 are "manual download" cards, but the browser UI is only a frontend for a WMS grid service; `GetFeatureInfo` per grid cell returns the direct `bayernwolke.de` URL, so the agent fetched the three tiles itself (no human round-trip). Tiles live in `cities/lindau/cache/manual/` (DGM1 committed as LZW test data; LoD2 50 MB stays local, sha256 in `sources.lock.json`).
- Attribution verified from the Nutzungsbedingungen FAQ: "Geobasisdaten: Bayerische Vermessungsverwaltung – www.geodaten.bayern.de, Lizenz: CC BY 4.0" (recorded per source in city.yaml params).

## 2026-12-25 G0 lindau: frame frozen
- `scout --step frame` on the real DGM1 tiles suggests origin_e 551400, origin_n 5265800, h0 395. The existing proposal (E 551500 / N 5266100 / h0 395.0, EPSG:25832, DHHN2016) was kept: it already centers the slice box, the h0 matches the DEM's lake-side median, and A2/M2 legacy assets were authored against it. `frozen: true` from now on (R6).
- DHHN2016 lake surface ≈ 395 m also resolves the Bodensee water level for B0.5 pragmatically: `level_m: null` + `level_source: dem_median` stays until the human supplies an official gauge mean (open question).

## 2026-12-25 AS.0: desktop reference machine
- Reference for the frame-time check (p50 ≤ 22 ms on `?city=lindau&area=box:slice`): the human's iPhone 15 via Tower LAN is NOT the reference (mobile); the AS check runs in the sidecar Chrome over CDP on the Tower host (Alpine container, software GL — treat measured p50 there as an upper bound, not the reference machine). Real desktop reference: any current mid-range desktop/notebook with hardware GL; to be filled with numbers the first time a human plays at gate GS.

## 2026-12-26 slice polish (direct user requests)

- **Characters: Grab3D CC0 rigged humans replace the Quaternius stylised pack.** The user rejected the previous bobble-headed characters. Grab3D `man-in-t-shirt`, `woman-in-sweater`, and `teacher` are real-world-height (1.65-1.78 m) clothed adults, CC0 1.0, with Walk/Run clips; Vinish (CC BY 4.0, low-poly) and Innerscene (download endpoint refuses bulk downloads) were rejected. Grab3D discloses an AI-assisted source pipeline (Meshy base + Blender cleanup); this is recorded in `engine/assets/ledger.json` notes and sources. Raw files were 13-16 MB / 244k-300k triangles with 4K textures; offline `@gltf-transform` + `sharp` + `meshoptimizer` prep produced 12k/24k/12k-triangle GLBs (0.68/1.76/0.76 MB), basecolor 512 px, normal 256 px, ORM 128 px. `CHARACTER_SCALE` is now 1.0. Source clip names are mixed-case (`walk`, `run`, `Idle`) and there is no Idle/Jump; `normalizeCharacterClips` canonicalises names, the exporter synthesises a one-frame `Idle` from Walk frame 0, and the avatar derives a one-shot jump from Run/Walk/Idle. Simplification below ~0.07 ratio produced holes; 0.04-0.08 with error 0.05 was visually checked.
- **Ambient cars, textures, and landmark details.** Quaternius Cars Pack (7 CC0 models, 0.24-0.27 MB each, merged vertex-coloured single-mesh GLBs rotated front to +X) stays. Poly Haven CC0 textures (`asphalt_02`, `cobblestone_02`, `grass_ground`, `forest_floor`, `farm_soil`, `gravelly_sand`, `rock_boulder_dry`) are resized/composed into `engine/assets/textures/{asphalt,cobble,ground-atlas}.jpg`; atlas class-0 default ground was switched from farm-soil brown to tinted cobblestone after spawn screenshots looked like tilled field, and `wrap_resize()` pads with wrapped neighbours before Lanczos so tiled edges are cyclic. Landmark visuals stay data-driven: optional `visual` hints in `cities/lindau/content/landmarks.json` matched by OSM ref to chunk building `bid` (7 matched: Mangturm, Neues Rathaus, Diebsturm, Cavazzen, Alte Hauptwache, Zeughaus, Haus zum Storchen), rendered as facade shader overrides (wall tint, ashlar/fresco/timber pattern, plinth, cornice, trim). No unlicensed satellite/photo imagery.
- **Water rebuild, vehicle damage, gore mode.** Rebuilt Lindau in place with `--stage water` without changing the slice box: 27 water bodies, 2704 buildings, QA 0 errors / 27 accepted lake-level + road-LCC warnings; Bodensee shore visible at the terrain edge only. Vehicle damage already exists in `Car` (`damageLevel`, `powerScale`, contact-force accumulation; `car_compact.json` thresholds); visible smoke/flame/wreck feedback is still missing. Gore mode was answered as a feasible reference only and deliberately not implemented.
- **Verification and licences.** `engine/assets/ledger.json` now carries the three Grab3D character entries with CC0-1.0, source URLs, modification notes, AI-assisted disclosure, and file sizes (Quaternius character entry/source removed). Engine tests 231 pass incl. lowercase-clip normalisation and jump-fallback negative controls; live CDP verified realistic avatar/peds, animated walk clip, textured roads/ground, water, and landmark `_bid`/ashlar rendering with zero non-favicon failures.
