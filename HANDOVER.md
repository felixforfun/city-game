# HANDOVER (2026-12-24, from the review session to the next agent)

Read this after `AGENTS.md` and `STATUS.md`. It is the single place that says where the project stands, what is trustworthy, what is not, and what to do next. Findings and evidence: `REVIEW.md`. Lessons per area: `PLAYBOOK_FEEDBACK.md` (entries R-01…R-12 are new; read the ones for the area you touch).

## 1. Position in one paragraph
Engine and city compiler are built and green **on the synthetic fixture city only**: A0, A1 (all), A2.1–A2.4, A3.1–A3.4, A3.6. The first real city (**Lindau**, pilot = the island) has a valid `city.yaml` and a README of networked steps, but no data has been fetched and no real build has run. The playbook's vertical slice (AS) and the fun check (GS) have **not** happened, and nothing has been seen by a human yet. Do not start A3.5, A4, A5+ before AS/GS (AGENTS.md R18).

## 2. Get running (5 minutes)
```
python3 tools/task.py setup          # venv in pipeline/.venv, pip install -e pipeline[dev], npm ci, playwright (browser download may fail: ignore)
pipeline/.venv/bin/python tools/task.py check     # must be green from a CLEAN state; ~70 s; builds the fixture itself
```
Expected: 191 pytest, 115 vitest, typecheck, lint, guard, validator. If the clean-state check is not green, fix that before anything else (R16).
Other commands: `task.py city --city <id> --area <area>` (fetch → build → qa; exit 3 = manual download), `task.py dev --city _fixture` (Vite at :5173, `?city=_fixture&debug=1`), `python -m citycompiler <city> <init|scout|box|research|fetch|build|qa> …` (run from `pipeline/` or with the venv python from the repo root). `bench/probe/shots/scorecard/release` are still stubs (exit 2, card named).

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
