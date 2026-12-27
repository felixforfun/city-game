# STATUS

track: A (engine) + first-city intake      phase file: playbook/track-a-engine/A3-player-physics-car.md
Read `HANDOVER.md` first (position, environment quirks, what is verified). Full verbose log of the first agent: `docs/archive/STATUS-agent-log-2026-12-24.md`.

## Current task
**Backlog audit + fixes (2026-12-27): Phase 0 audit of 11 backlog items against main @ fe68f1f; implement only genuinely missing/broken parts, verify tests + live, commit locally (no push).**

Phase 0 audit (2026-12-27, main @ fe68f1f; evidence under /tmp/opencode/audit_before* + build inspection):

| # | Item | Status | Evidence |
|---|---|---|---|
| 1 | Two Zeppelin airships + ZF/sponsor livery | OPEN | scene `zeppelins: 0`; no content/assets/code; facts only `fact_pfaender_panorama` |
| 2 | Pfänder + Alpine panorama | OPEN | `world.json` 4 generic ridges (215/148/126/170°, heights 6.4/5/5.6/2.5°); real bearings 100–220°; sky/schema max 4 |
| 3 | Pedestrians walking into water | DONE | `pedestrian-sim.ts` dry-edge/hotspot/isWater filters; live 30 samples 3120/3120 dry; tests in `features-life.test.ts` |
| 4 | Rüberplatz wall/fountain/orientation | DONE | wall rows `c_0_0/props.json` z 167.3, fountain `[35,2.65,168.18]` rot -2.6°; wall behind, +Z basin faces plaza z 185; colliders in `chunk-colliders.ts` (wall cuboid, fountain cylinder); live shot `audit_before_rueber.png`; OSM node unnamed -> no invented name |
| 5 | Plaza-over-road subtraction/drape | OPEN | `roads_mesh.write_meshes` plazas raw `terrain_at` drape, no road subtraction; `flatten_specs` roads only; no plaza flatten |
| 6 | See-through buildings | OPEN | wall winding scan 58,060/819,067 m² (7.1%) inward; 8 L2 buildings >50%; facade/roof `MeshStandardMaterial` default FrontSide; DoubleSide diff 261,607 px |
| 7 | 0.05 m terrain seam QA | OPEN | `c_0_-5` stale: edge (0,-1080) built 11.23 vs 11.18; current `terrain_final` gives 11.1774 on both; rebuild terrain_final + QA |
| 8 | Bumpy/back-and-forth driving | PARTIAL | prior fix dropped >0.08 m 346->44; residual 54,938 samples: 723 >0.04, 158 >0.08, 43 >0.15, worst +0.511 m at (403,-121.6) service road |
| 9 | Crashed ambient cars remain solid | OPEN | `TrafficSim` visual-only; `ChunkColliders` no ambient bodies; `physics-world.ts` comment claims kinematic colliders that do not exist |
| 10 | Thierschbrücke geometry/clearance/colliders | OPEN | built deck 1/23 top y 4.51–4.99, terrain 3.57–5.08 (terrain pokes above deck -0.17 m), rail 3.6–3.9 (~0.6–1.1 m clearance); sidewalk/railing `collider: False`; mesh index entries 1/23 |
| 11 | Cybertruck + VW Golf GTI traffic/parked | OPEN | player defs/GLBs exist; `CAR_MODEL_URLS` 7 entries (no cyber/golf); `TRAFFIC_MODEL_COUNT=7`; `PARKED_CAR_MIX` 5 types excludes both; tests assert 7 |

Plan: fix in independent small commits: (a) terrain seam rebuild, (b) see-through material/winding, (c) plaza subtraction/drape, (d) Thiersch clearance/colliders, (e) ambient car colliders, (f) Cybertruck/Golf ambient+parked, (g) zeppelins + facts, (h) panorama, (i) residual bumps; verify each, final full check + live.

## Waiting
- WAITING FOR HUMAN DECISION: (1) lake expansion beyond the slice box — user directed keeping the slice box unchanged (2026-12-26); water rebuilt in place (27 bodies, QA 0 errors). (2) Groundtruth asset/licence choice (`docs/groundtruth-evaluation.md`). (3) road-ribbon burial fix belongs to A1.5 full (do not compensate with z-offset).
- WAITING FOR GATE Gx: none. Next gate after AS is GS (fun check) — per playbook order AS comes first.
- AS.1 A7.4-thin + M3 blocked: need Playwright/`tools/shots.py` on a glibc browser (Alpine musl can't run the bundled Chromium).
- Whole-city OSM fetch (B1/B2): needs osmium-tool in a glibc container or per-box Overpass (see DECISIONS 2026-12-25).
- CDP sidecar Chrome moved to `172.19.0.8:9222` (was .24); software WebGL ~1-11 fps — usable for checks, not for tuning.
- Visual gaps observed: road ribbons still buried/cracked between drape vertices (A1.5 full card); content files world/collectibles/landmarks/businesses.json not authored for lindau (4 benign 404s); water barely intersects the slice until the box decision.
- G0 lindau decisions given 2026-12-24 (island, desktop, stylized_real, on_foot+car+boat, de+en); frame FROZEN 2026-12-25. Bodensee level now gauge-sourced (fact_lindau_water_mean 395.29 m NHN).

## Done (newest first)
- DONE backlog #9 crashed ambient cars solid — `engine/src/life/ambient-car-colliders.ts` adds kinematic Rapier cuboid per crashed ambient car in `vehicles` group, synced to slide/heading and removed on 14 s recovery; wired via `AmbientLife.physics` + `main.ts` (`__ambientCarColliders` debug hook), `physics-world.ts` comment corrected; new `ambient-car-colliders.test.ts` 3 tests incl. projectile blocked vs free negative control; `features-life`/`physics-world` 36 passed, typecheck green.
- DONE backlog #11 Cybertruck + VW Golf GTI ambient/parked — built `cybertruck_ambient.glb` (3,245 tris) + `vw_golf_gti_ambient.glb` (3,168 tris), ledger updated; `CAR_MODEL_URLS`/`TRAFFIC_MODEL_COUNT` 9, `PARKED_CAR_MIX` 7 types (classic_car 9, cybertruck 4); `features-life`/`features-world` 38 passed, `car.test.ts` 26 passed, typecheck green (full vitest one timeout under parallel load, passes alone).
- DONE Inselbahnhof external landmark (2026-12-27): `lm_inselbahnhof` placement updated to tool-fit yaw 102.0°/scale 0.72/origin -239.73,197.88/y 4.0 (body IoU 0.756 vs OSM reception union), `replaced_osm_ids` includes `r/1607046`; rebuilt Lindau `buildings`+`chunks` only (49 chunks, 48.97 MB): `DEBY_LOD2_343984` recorded `replaced_by: lm_inselbahnhof` with no mesh, 17 OSM station ways `skipped: landmark`; `run_chunks` now prunes stale `large/*.glb` (b_34 removed, 1,742 orphans cleaned, manifest 98/98 files). Live CDP at `172.19.0.40:5173`: model 9 meshes/7,508 tris at `[-239.73,4,197.88]`, yaw 102°, scale 0.72, bbox `[-258.02,167.19,-224.38,228.60]` y 4–18.08; GLB HTTP 200. Tests 254 pytest + 361 vitest + typecheck + guard + validate green; engine lint has 9 pre-existing errors in untouched files. Details in DECISIONS/PLAYBOOK_FEEDBACK.
- DONE bumpy-driving fix + rebuild (2026-12-26): `terrain_final._apply_flatten` and `roads_mesh._group_drape` now share one ownership rule (carriageway/core band beats wider sidewalk band, then nearest centreline, ties first), eliminating terrain-vs-ribbon profile mismatches on overlaps. Offline wheel samples >0.08 m dropped 346 → 44 (0.11%), >0.15 m 153 → 2, max 0.78 → 0.32 m. Rebuilt roads+terrain_final+chunks (49 chunks, 49.0 MB) and fresh QA (errors 1 known terrain seam step 0.05 m, warnings 40). Live CDP fixed-step Bahnhofplatz drive: max Δy 0.0162 m / 0.05 s, max Δpitch 0.49°, max Δroll 0.36°, all wheels in contact; parked drift 0.2 km/h, no skid marks; rolling handbrake produced 226 skid-mark segments, audio skid gain 0.378 with `skid-squeal.wav` HTTP 200, and release zeroed intensity/gain/marks growth.
- DONE direct-request polish (2026-12-26): realistic Grab3D CC0 characters (`man_tshirt`, `woman_sweater`, `teacher`; clip names normalised, one-shot jump fallback), 7 Quaternius cars, Poly Haven textures (`surface-textures.ts`), avoidance (`avoidance.ts`), player avatar, rebuild water fix (27 bodies, QA 0 errors/warnings 27), landmark facade overrides (7 landmarks). Engine 231/231, `tsc`/lint/guard/validate green; live CDP verified on `http://10.88.88.10:5173`. Vehicle damage exists in `Car`; gore mode only reference.
- DONE AS.3-thin one activity (2026-12-25): `delivery_run` module/schema/requirements/README + `act_island_market_run` in Lindau; events/zones/timers/host/HUD modules; spatial check and generated flow test (success/fail/wrong-order) wired into `task.py check`; start waits for the start-chunk collider so `?activity=` never spawns over missing terrain. Reports in `cities/{lindau,_fixture}/qa/{spatial,flow}-report.json`. Quirks in `PLAYBOOK_FEEDBACK.md`.
- DONE 2026-12-25 night — bridge/parse rebuild + engine realism/ambient life + water relation-ring fix:
  - Rebuilt Lindau slice after bridge fixes (LoD2 bridge filter `skipped_bridge=3`, clip crossing ways, duplicate tag merge). QA errors 0 / warnings 21. QA report/plots updated.
  - Engine: `roof-material.ts` (identity roof palette, tile rows / bitumen), facade assignment sends `roofs*` to roof material; improved procedural asphalt/cobble (`roads-material.ts`); ambient life (`engine/src/life/`: road-network, traffic-sim, pedestrian-sim, instanced procedural cars/walkers); `__game.stats().life` added. Tests `engine/tests/realism.test.ts` (158 total passing), typecheck/lint/build green, guard clean, validate ok. Live verified at `http://10.88.88.10:5173` (tablet/debug): zero exceptions/console errors, roof/asphalt/cobble materials assigned, HUD live.
  - Pipeline: `osm_parse._join_way_rings` assembles multipolygon relation member ways by endpoint (mixed orientation, drops unclosed chains); `_relation_area` uses it. Tests in `test_osm_clip.py` (joined square, unclosed negative control, clipped lake ring). 23 passed in clip/layers/water tests. Real Bodensee `r/1156846`: 1 valid outer ring, 536,383,741 m², 37 inner rings, slice intersection 4,657 m², origin 203.7 m from shore. Rebuild with fix still pending human box decision.
  - `docs/groundtruth-evaluation.md`: recommendation against wholesale Groundtruth adoption (R3F stack mismatch; NC/Mixamo licence concerns); borrow simulation ideas only; keep procedural life.
  - DONE A5.10-thin (AS.2): synthesized engine loop whose pitch/filter track car speed + one CC0 ambience bed (`engine/assets/audio/ambience-oldtown.wav`, reproducible via `tools/synth_ambience.py`, ledger `engine/assets/ledger.json`). Starts on first trusted user gesture, silent on foot (engine gain 0), retries resume if first context stays suspended. `engine/tests/audio.test.ts` (6 tests incl. negative controls); 164 engine tests passing; live CDP verified real click → context running, ambience 206, zero errors.
- DONE AS.1 thin rows (engine-side): road materials (asphalt/cobble), water layer, instanced props (tree/lamp/bench), sky dome + day/dusk/night, `window.__game` test API + position picker, shot mode. 17 hermetic tests (R16). Verified live in CDP Chrome: sky gradient, trees/lamps render, `__game.stats` reports facades/roads/props/fps. Known gap recorded: road ribbons bury between drape vertices (A1.5 full card). Demo cubes gated to fixture.
- DONE M2 legacy regression test (`pipeline/tests/test_legacy_m2.py`): legacy LDBV-LoD2 corridor frame fit vs current OSM build — global displacement < 0.5 m, ≥ 85 % within 5 m. Per-building ≤ 0.05 m unsatisfiable across data sources (LDBV survey vs OSM); reinterpretation recorded in PLAYBOOK_FEEDBACK.
- DONE AS.1 first real-data Lindau slice build — full chain exits 0, QA errors 0 / warnings 21 (accepted-by-card: dem-median lake levels, road LCC 0.038 = pedestrian-zone geography, terrain spikes). Real-data bug cluster fixed: DGM1 -9999 sentinel masked; inverted `grow_w` in terrain_raw (grid coverage → bit-identical seams); `water_bodies` schema `match` + `level_m − h0`; Bodensee multipolygon relation rings now included; clip_osm at all call sites; STRtree road drape; per-triangle building orientation; degenerate-data guards. `11af586` pushed.
- DONE B0 lindau live — box slice (5.6 km car road, 79 landmarks, frame bbox [-290,-257,210,243]), fetch overpass + LoD2 550_5266 + DGM1 551_5265/66 via WMS grid (sha256 in sources.lock.json), districts (place-Voronoi fallback, 3 districts, 39% cov), frame check (h0 395 confirmed) + frozen G0. Real-data bug cluster fixed (R-13): degenerate rings, osm_place fixture-only, shapely 2 voronoi, City.id type bug; geotiff LZW decoder verified vs Pillow + tests. validate ok, `task.py check` all green.
- DONE review+fixes 2026-12-24 — clean-state `task.py check` green (191 pytest, 115 vitest, lint, typecheck, build). Fixed: hermetic pytest (`conftest.py` rebuilds the fixture build), `fetch` implemented (+7 tests), `qa` command, `build` auto-runs districts, `init` default adapters, `task.py city/dev` wired and stubs exit 2, guard hit in an engine comment. Details: REVIEW.md, PLAYBOOK_FEEDBACK.md.
- DONE B0 (offline part) lindau — `cities/lindau/city.yaml` valid; frame proposal, sources, G0 answers; networked steps listed in its README.
- DONE A3.6 vehicle variants — taxi, van, classic_car, bus, tractor; `tests/vehicle-variants.test.ts` runs the table per definition (42 tests); `engine/assets/vehicles/README.md`.
- DONE A3.4 car (headless-verified, browser-unverified) — `vehicles/{car,vehicle-def,vehicle-controller,vehicle-system,vehicle-camera,driving}.ts`, `assets/vehicles/car_compact.json`; 48 tests (car 20, system+camera 8, variants 42 incl. car). Quirks: A3 card §quirks, PLAYBOOK_FEEDBACK.
- DONE A3.3 cameras — spring arm, first-person, orbit (agent; e2e logic checked in browser by CDP per agent log).
- DONE A3.2 on-foot controller + input (agent) — card numbers verified headless.
- DONE A3.1 physics world + colliders (agent) — decimated trimesh terrain colliders (Rapier 0.21 heightfield defect).
- DONE A2.4 facades + roofs, A2.3 terrain, A2.2 pack loader + streamer, A2.1 app shell (agent) — deviations in the archive log + PLAYBOOK_FEEDBACK.
- DONE A1 (all of A1.1–A1.15, R1–R5) and A0.1–A0.9 (agent) — on the fixture city only; the real-data path (fetch from the network) has never run live.

## Not started (by design, order enforced by AGENTS.md R18)
Post-GS only: A1.5 full (road burial), A2.4 full, A3.5, A4, A5 full, A6 full, A7.4, A8, AS.4/AS.5, B4, M3–M5. Pre-GS AS.3-thin is done; next gate is human GS.

## Milestones
- [x] MA0 scout-ready (tools exist; Lindau scout steps not run)   - [ ] MA0.5 world in the browser   - [ ] MA0.7 walk and drive   - [x] MA0.8 one activity (AS.3-thin; human play at GS pending)   - [ ] GS fun check
- [ ] MA1 pilot-ready   - [ ] MP portability proven   - [ ] MA2 Ruhrside parity

## City checklist (lindau)
- [x] B0 intake: city.yaml + sources + frame proposal done offline; resolve/districts/box/fetch/frame-freeze DONE live 2026-12-25
- [x] G0: decisions given by the human, frame frozen 2026-12-25
- [ ] B1 research (dossier, memory interview postponed by the human)   - [ ] B2 … B10
