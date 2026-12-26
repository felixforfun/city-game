# STATUS

track: A (engine) + first-city intake      phase file: playbook/track-a-engine/A3-player-physics-car.md
Read `HANDOVER.md` first (position, environment quirks, what is verified). Full verbose log of the first agent: `docs/archive/STATUS-agent-log-2026-12-24.md`.

## Current task
**Direct user-request slice polish (2026-12-26): realistic animated player/pedestrian characters (Grab3D CC0), varied Quaternius cars, Poly Haven ground/road textures, car/pedestrian avoidance, player avatar, Lindau rebuild with correct water, landmark facade overrides (7 matched), and answers on vehicle damage (exists; no visible smoke/wreck yet) and gore mode (feasible reference only, not implemented). Hermetic tests 231 pass, typecheck/lint/guard/validate green; live CDP verified realistic avatar and peds, textures, water, landmarks; `task.py check` all green.**

**Pre-GS AS.3-thin and A7.3-thin are done (2026-12-25): activity `act_island_market_run`, spatial/flow checks, physics probe 200/200; Lindau slice rebuilt with 2704 buildings, 0 QA errors, 9 chunks. Next gate is GS; details in Done and DECISIONS.**

## Waiting
- WAITING FOR HUMAN DECISION: (1) lake expansion beyond the slice box — user directed keeping the slice box unchanged (2026-12-26); water rebuilt in place (27 bodies, QA 0 errors). (2) Groundtruth asset/licence choice (`docs/groundtruth-evaluation.md`). (3) road-ribbon burial fix belongs to A1.5 full (do not compensate with z-offset).
- WAITING FOR GATE Gx: none. Next gate after AS is GS (fun check) — per playbook order AS comes first.
- AS.1 A7.4-thin + M3 blocked: need Playwright/`tools/shots.py` on a glibc browser (Alpine musl can't run the bundled Chromium).
- Whole-city OSM fetch (B1/B2): needs osmium-tool in a glibc container or per-box Overpass (see DECISIONS 2026-12-25).
- CDP sidecar Chrome moved to `172.19.0.8:9222` (was .24); software WebGL ~1-11 fps — usable for checks, not for tuning.
- Visual gaps observed: road ribbons still buried/cracked between drape vertices (A1.5 full card); content files world/collectibles/landmarks/businesses.json not authored for lindau (4 benign 404s); water barely intersects the slice until the box decision.
- G0 lindau decisions given 2026-12-24 (island, desktop, stylized_real, on_foot+car+boat, de+en); frame FROZEN 2026-12-25. Bodensee level now gauge-sourced (fact_lindau_water_mean 395.29 m NHN).

## Done (newest first)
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
