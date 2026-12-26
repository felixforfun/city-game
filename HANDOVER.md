# HANDOVER (2026-12-24, from the review session to the next agent)

## 0. Update 2026-12-25 night (authoritative where it differs from older sections)

The Lindau slice now exists and is live: `http://10.88.88.10:5173/?city=lindau&debug=1&profile=tablet` (relay `city-dev-relay` → opencode:5173). The 2026-12-24 sections below are the historical baseline; read them for environment facts but trust this section for current state.

**Verified 2026-12-25 night**
- Lindau slice full rebuild after bridge fixes exited 0: 2704 buildings (1338 OSM-matched), `skipped_bridge=3`, QA errors 0 / warnings 21, 9 chunks 18.3 MB. QA report/metrics/plots updated in tree.
- Engine realism/life changes: identity roof material with palette (`engine/src/world/roof-material.ts`), facade→roof assignment, improved procedural asphalt/cobble (`roads-material.ts`), deterministic ambient traffic + pedestrians (`engine/src/life/*`, instanced procedural meshes, no external assets), `__game.stats().life`, street HUD. `npm test` 158/158, typecheck/lint/build green, `tools/guard_engine.py` clean, `tools/validate.py lindau` ok.
- Live CDP check (sidecar at `http://172.19.0.8:9222`, tablet/debug URL): ground loaded, 14 cars / 34 pedestrians (10 / 25 visible), HUD "Paradiesplatz", materials `roofs:roof`, `roads:road-asphalt`, `sidewalks:road-cobble`, `bridges:road-asphalt`; zero JS exceptions and zero console errors after fixing a GLSL reserved-word bug (`patch` → `wearPatch`). Screenshot in `/tmp/opencode/live-realism2.png` (not in repo).
- Water relation fix: `osm_parse._join_way_rings` chains open multipolygon member ways by endpoint (either orientation), drops unclosed chains; Bodensee `r/1156846` now yields 1 valid outer ring (536,383,741 m², 14,555 pts) + 37 inner rings. Tests added in `pipeline/tests/test_osm_clip.py`; 23/23 pass across `test_osm_clip.py`, `test_osm_layers.py`, `test_water.py`. **No Lindau rebuild run with the water fix**, and the box was NOT expanded.
- Groundtruth evaluation: `docs/groundtruth-evaluation.md`; recommendation is not to adopt wholesale (R3F/Rapier stack mismatch, CC BY-NC-SA cars and Mixamo people licence risk); use simulation ideas, keep procedural life.
- A5.10-thin driving audio implemented in `engine/src/audio/driving-audio.ts`: synthesized engine oscillator pitch/filter track speed, engine gain 0 on foot; one CC0 ambience WAV (`engine/assets/audio/ambience-oldtown.wav`, hash `413eb215…`) reproducible with `tools/synth_ambience.py`, ledgered in `engine/assets/ledger.json`. Browser autoplay requires a trusted gesture; verified via CDP real mouse click → `contextState: running`, ambience resource 206, zero exceptions. 6 new hermetic tests (164 total engine tests pass).
- A7.3-thin physics probe: `make probe CITY=lindau` / `tools/task.py probe --city lindau [--count N] [--seed S]` runs seeded downward rays over the city box through Vite SSR + the runtime `ChunkColliders`/Rapier builder, writes `cities/lindau/qa/probe-report.json`, exits 1 on fall-throughs or height mismatch > 0.2 m. Probe found and fixed three collider defects: terrain overlap/diagonal/decimation (now exact extent, full 1 m grid, rendered anti-diagonal split; decimating 2/4 gave 0.47/1.74 m max deviation), prop colliders not lifted by half height + invisible fountain collider removed, and low architecture classification independent of tolerance. Added `sampleTerrainSurface()` (rendered-triangle height). Lindau 200 drops: pass, 0.000 m max delta; 1000 drops seed 7: pass, 0.055 m (tree crown approximation). `engine/tests/probe.test.ts` covers determinism + 4 negative controls; 173 engine tests pass, typecheck/lint/build green, guard clean, validate lindau ok.
- AS.3-thin one activity (2026-12-25): pure TS gameplay modules in `engine/src/gameplay/` (events, zones, timers, places, host, HUD, runtime), `delivery_run` archetype (`engine/src/activities/delivery_run/`, schema `schemas/archetypes/delivery_run.json`, requirements + README), Lindau activity `cities/lindau/content/activities/act_island_market_run.json` (on-foot Marktplatz → Cavazzen → Alte Hauptwache → Narrenbrunnen; `time_s`; gold 140 / silver 165 / bronze 205 s; 300 s limit), fixture delivery activity, `tools/spatial_check.py` (+ `spatial_build.py`, `spatial_graph.py`), `tools/flowtest.py` + `engine/scripts/run-flow.mjs` (`engine/src/qa/flow.ts`, `flow-sim.ts`). `make spatial` / `make flowtest` / `task.py spatial|flowtest --city …`; `task.py check` runs both for built cities after pytest. Results: spatial lindau pass (6 checks, route 483.8 m, chain 502.8 m; advisory world warnings only), flowtest lindau pass (success/fail/wrong-order), fixture delivery pass. Live CDP `?city=lindau&activity=act_island_market_run&debug=1` verified: start now waits for the start chunk's L0 collider before countdown/teleport (fix in `main.ts`: `activityFocus` + `pendingGround`; player grounded at y 5.84), HUD objective/timer/distance renders, both stops progress through pickup/dropoff, result card shows gold + best result, zero console errors. Timer-expiry fail path is covered by `flowtest`, not live CDP. 4 new engine test files (final run 210/210 pass; the pre-existing `car.test.ts` idle-drift test flaked once under full-suite load and passes alone 22/22); typecheck/lint/build/guard/validate green. Full `tools/task.py check` green from the working tree: 228 passed pipeline pytest, spatial/flow checks for `_fixture` and `lindau`, engine 210/210, typecheck/lint, guard clean, validate ok. Quirks logged in `PLAYBOOK_FEEDBACK.md`.
- Background full pipeline pytest after M2 fix: 228 passed, 5 deprecation warnings (8m46s); timestamp-only `_fixture` artifacts reverted.

**What is NOT verified / still blocked**
- Real browser feel of car/physics on real GPU: only software WebGL CDP (~1–11 fps) checked; human play at gate GS still needed.
- A7.4-thin shot sheet and M3 old-vs-new sheet: no Playwright/glibc Chromium here.
- Whole-city OSM fetch (B1/B2): needs osmium in glibc container or per-box Overpass.
- Water visibility in the slice: current box intersects only ~4,657 m² water (corners) because origin is 203.7 m inland. Candidate expansions measured: 9-chunk north box `(-290,-480,240,243)` → ~103,396 m² water; 12-chunk north+east `(-290,-480,490,243)` → ~202,985 m². Awaiting human decision (long rebuild, slice-box change).
- Road ribbon burial/cracks between drape vertices remains the A1.5-full fix (do not fake it with a z-offset).
- Content files (`world/collectibles/landmarks/businesses.json`) still not authored for Lindau (4 benign 404s); data-source 404s are non-fatal.

**Next move in order**
1. Human decisions: slice box expansion for lake water; Groundtruth asset stance; then run a Lindau rebuild with the water relation fix and verify water mesh appears/levels are right (water stage/terrain_final/QA).
2. Human plays the Lindau activity at `http://10.88.88.10:5173/?city=lindau&activity=act_island_market_run&debug=1` and decides GS. Pre-GS AS.2/AS.3-thin is done; no further pre-GS cards need starting while waiting.
3. AS.4/AS.5 calibration; human GS gate; only after GS start A1.5 full road burial, A3.5, A4 boat, A5+ full, A8, A2.4 full.

Read this after `AGENTS.md` and `STATUS.md`. It is the single place that says where the project stands, what is trustworthy, what is not, and what to do next. Findings and evidence: `REVIEW.md`. Lessons per area: `PLAYBOOK_FEEDBACK.md` (entries R-01…R-12 are new; read the ones for the area you touch).

## 1. Position in one paragraph
Engine and city compiler are built and green **on the synthetic fixture city only**: A0, A1 (all), A2.1–A2.4, A3.1–A3.4, A3.6. The first real city (**Lindau**, pilot = the island) has a valid `city.yaml` and a README of networked steps, but no data has been fetched and no real build has run. The playbook's vertical slice (AS) and the fun check (GS) have **not** happened, and nothing has been seen by a human yet. Do not start A3.5, A4, A5+ before AS/GS (AGENTS.md R18).

## 2. Get running (5 minutes)
```
python3 tools/task.py setup          # venv in pipeline/.venv, pip install -e pipeline[dev], npm ci, playwright (browser download may fail: ignore)
pipeline/.venv/bin/python tools/task.py check     # must be green from a CLEAN state; ~70 s; builds the fixture itself
```
Expected: 191 pytest, 115 vitest, typecheck, lint, guard, validator. If the clean-state check is not green, fix that before anything else (R16).
Other commands: `task.py city --city <id> --area <area>` (fetch → build → qa; exit 3 = manual download), `task.py dev --city _fixture` (Vite at :5173, `?city=_fixture&debug=1`), `python -m citycompiler <city> <init|scout|box|research|fetch|build|qa> …` (run from `pipeline/` or with the venv python from the repo root). `bench/shots/scorecard/release` are still stubs (exit 2, card named); `probe` is implemented via `tools/probe.py` (A7.3-thin).

## 3. Environment facts (these cost the first agent hours)
- The previous container was **Alpine/musl**: no wheels for `rasterio` and `pyosmium`, no Playwright Chromium. The code works around it (numpy/pyproj terrain, XML OSM parser). On Debian/Ubuntu you may `pip install -e "pipeline[geo]"`; do not rewrite working code for that without a reason.
- Browser: the first agent screenshot-checked through a sidecar Chrome over CDP (≈4 fps) via the dev server relay; real-time play is not testable that way. Use deterministic checks (drive `player.update` + `world.step` directly in `page.evaluate`) as it did. **My A3.4 work (car, enter/exit, cameras, `driving.ts` wiring in `main.ts`) was never seen in a browser.**
- No internet except package registries in the review sandbox. `fetch` (Overpass/Geofabrik/Copernicus) is unit-tested with mocks only: **first live run will probably find bugs; log them (R20).**
- Node 22 and Python 3.12 were used for the review (the repo pins Node 26 in CI; check CI before assuming parity).
- There is no git history in the handed-over zip. First thing: `git init && git add -A && git commit -m "handover baseline"` and tag it.

## 4. What is verified, what is not
| Area | Status |
|---|---|
| Pipeline on the fixture (terrain, roads, water, buildings, ground, props, POIs, chunks, minimap, QA) | verified: 191 tests, clean rebuild is deterministic (second run byte-identical) |
| Pipeline on real data (any real city) | **never run**; only the old Lindau prototype data and the fixture exist |
| `fetch` | tested with mocks (Overpass, manual, state adapters, lock file); **never against a live server** |
| Engine world rendering (A2.1–2.4) | built by the first agent, screenshots via CDP; **not re-verified in review** |
| On-foot controller, colliders (A3.1–3.2) | headless numeric tests green |
| Car (A3.4), variants (A3.6) | headless numeric tests green (card table, per vehicle); **feel is unverified** (no human, no browser) |
| Enter/exit, chase and seat camera, `driving.ts` | headless logic tests green; the wiring in `main.ts` is **typecheck-only** |
| Windows in each vehicle's `tests` block | some were set near the first measured value: regression bounds, not calibrated design truth |

## 5. Next steps, in order
1. **Human/homelab**: run `cities/lindau/README.md` steps 1–5 (resolve, districts, slice box, fetch with manual Bavarian LoD2/DGM1 tiles, frame check). The slice box needs ≥ 1 km of car road; the island is mostly pedestrian, see step 3 there.
2. **You, once the data is in `cities/lindau/cache/`**: freeze the frame (DECISIONS.md `G0 lindau`), then AS.0 → AS.1 (`playbook/track-a-engine/AS-vertical-slice.md`): `make city CITY=lindau AREA=box:slice`, QA metrics, M2 legacy regression (176 buildings, centroids ≤ 0.05 m), thin versions of A2.5–A2.13 as the AS table lists.
3. AS.2: walk and drive in Lindau's box: the car code exists, so this is mostly wiring spawn points and verifying in a browser; use `driving.ts` and extract the growing `main.ts` into modules first (it is 330 lines of closure).
4. AS.3: one activity (`delivery_run` preferred): needs A5.1/A5.4/A5.6-thin and the archetype module.
5. AS.4/AS.5: fill `MODEL_CALIBRATION.md`; human plays → **gate GS**.
Only after GS: A3.5 tuning track, A4.1 boat (Lindau needs it), A5–A8 per the milestone order.

## 6. Known debt and traps (do not rediscover)
- `engine/src/main.ts` is one async closure (≈330 lines); extract before adding features. It still steps a demo physics cube from A0.2.
- Terrain colliders are a decimated trimesh because `ColliderDesc.heightfield` is broken in rapier3d-compat 0.21.0 (repro in PLAYBOOK_FEEDBACK). Retest on a newer Rapier.
- Facade styles are a TS module, not `assets/facades/styles.json`; ground and roof textures are procedural (no CC0 sets fetched yet; ledger entries therefore missing for them). `gltf-transform` is not installed: GLBs are uncompressed.
- `build/` is not cleaned between runs; `manifest.json` is the source of truth (R-10).
- Vehicles: one wheel radius per definition; only `Car` exists; `Car.applyContactForces` needs the `VehicleSystem` event queue (the demo `physics.step()` in `main.ts` is replaced by `driving.step` once `installDriving` ran).
- Rapier query pipeline only sees colliders added before the last `world.step()` (tests: step once after adding colliders).
- `guard_engine.py` scans engine code for city ids and `guard_terms`: legacy-prototype references in comments tripped it once; say "the legacy prototype".
- `STATUS.md`: keep it small (R19). Old verbose log: `docs/archive/`.

## 7. Working agreements that changed (AGENTS.md v1.2)
R15 one task at a time (not one per session); R16 hermetic tests + negative controls; R17 stubs exit non-zero; R18 order is enforced; R19 STATUS stays small; R20 document every quirk (symptom, cause, fix, detection). `playbook/CHANGELOG.md` v1.2 lists the card changes.

## 8. Open questions for the human
- Which exact model/quantisation/harness ran A0–A3.3 (GLM 5.3 Flash per chat)? Were attempts logged by `tools/drive.py`?
- Official Bodensee level source for `water_bodies` (B0.5)? Is the island a district in OSM (step 2)?
- Memory interview: postponed; wanted before B3/B4.
- Is CI (GitHub Actions) in use? It pins Node 26 and does not install Playwright.
