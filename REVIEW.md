# REVIEW of the first execution (A0–A3.3) and what the review changed

Date 2026-12-24. Scope: the handed-over repo (358 files) and the fixture build zip. Method: clean-state `check`, rebuild-and-compare, reading the pipeline/engine code paths the cards depend on, then continuing along the playbook. Companion files: `HANDOVER.md` (what to do next), `PLAYBOOK_FEEDBACK.md` R-01…R-12 (lessons), `DECISIONS.md`, `docs/archive/STATUS-agent-log-2026-12-24.md` (the agent's own log, unedited).

## Verdict
The architecture, code quality and honesty of deviation notes are good, and the pipeline is genuinely solid on the fixture. The work was **not as done as it reported**: the checks were green only in the agent's own working state, several things marked done never ran against the real world, and the playbook order was not followed. Nothing was found that requires a rewrite.

## Findings (severity: H high, M medium, L low)
| # | Sev | Finding | Evidence | Status |
|---|---|---|---|---|
| 1 | H | Clean checkout fails: 17 tests + 18 errors (tests read gitignored `build/`); shipped build-data zip stale | first `check` run | fixed (hermetic conftest) |
| 2 | H | `fetch` is a stub; the real-data path never ran; `qa` stub; `make city/dev` and others "not implemented" with exit 0 | `__main__.py`, `task.py` | fixed (fetch, qa, wiring, exit 2); live fetch unverified |
| 3 | H | Playbook order ignored: A1/A2 built fully before B0/G0/AS; no Lindau pack; no fun check after ~25 cards | STATUS log | corrected by plan; R18; Lindau pack started |
| 4 | M | Hidden prerequisite: `build` needs `scout districts` | clean build error | fixed |
| 5 | M | `init` writes an unregistered adapter, so `fetch` would fail on any new city | `new_city_yaml` | fixed + test |
| 6 | M | `STATUS.md` 37 KB, duplicated headings, out of order | file | archived; rewritten (3.5 KB) |
| 7 | M | `main.ts` monolith (320 lines of closure) | file | documented; wiring for vehicles kept out of it (`driving.ts`) |
| 8 | L | Guard tripped by a "lindau" comment in engine code once a real city existed | `guard_engine.py` | fixed (comment) |
| 9 | L | Build output never cleaned; apron chunks not in manifest | 35 dirs vs 14 in manifest | documented (R-10) |
| 10 | L | MODEL_CALIBRATION empty, no git history, README minimal | files | calibration row added; git baseline advised |

What held up: fixture rebuild is deterministic (second run byte-identical, second area switch passes the full suite); seam, axis-order, earcut and DEM-fill bugs the agent found were real and have regression tests; the vertex-axis fix, LRU/LOD cache and seam checks are good practice.

## Work done in the review
- **A3.4 car** (`engine/src/vehicles/*`, `assets/vehicles/car_compact.json`): raycast vehicle with arcade assists, damage stages, flip recovery, safety respawn, enter/exit with free-side search, chase + seat cameras, thin wiring (`driving.ts`). Tuned from measurements; every quirk is written down (A3 card, vehicles README, FEEDBACK R-09).
- **A3.6 variants**: taxi, van, classic car, bus, tractor, all through one parametrised test table against their own `tests` block.
- **Pipeline**: `fetch` (new), `qa`, auto-districts, `init` fix; tests for each.
- **Test suite**: hermetic; +8 pytest, +70 vitest vs the handover (183→191, 45→115).
- **Lindau pack (B0, offline part)** with G0 answers, plus the networked steps.
- **Playbook v1.2**: AGENTS.md R15–R20, card corrections, lessons, `HANDOVER.md` convention (`playbook/CHANGELOG.md`).

## Numbers (clean state, review sandbox)
pytest 191 passed (~53 s incl. fixture build); vitest 115 passed; typecheck, eslint, vite build clean; `task.py check` ≈ 70 s.

## Things the review could not do
- No browser: car feel, cameras, `main.ts` wiring and every visual claim are unverified.
- No internet except package registries: live `fetch`, Geofabrik PBF clipping, Bavarian data, Nominatim: unverified.
- Could not run the original agent's harness; model calibration is therefore unknown (human reports GLM 5.3 Flash).

## Method notes worth reusing
1. `rm -rf build && check` before believing any "green".
2. Print measured value + window for each numeric test; a window that the measurement hugs is a regression bound, say so.
3. For every test ask "what wrong implementation would still pass?"; add a control that fails.
4. Diff a rebuild against the shipped generated data.
