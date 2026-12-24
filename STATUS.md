# STATUS

track: A            city: —            phase file: playbook/track-a-engine/A0-bootstrap.md

## Current task
A0.6 — Engine guard against leaked city identifiers (`tools/guard_engine.py`).
Plan:
- scan `cities/*/city.yaml` (except `_fixture`) for city id + `guard_terms`
- whole-word, case-insensitive checks over engine/pipeline/tools source and `engine/assets/**/*.json`
- `tools/guard_allow.txt` exceptions; unit test with a temporary `testville` city

## Waiting
none
<!-- WAITING FOR GATE Gx — packet: <files> | WAITING FOR HUMAN: <what, and where to put files> -->

## Blocked
none
<!-- BLOCKED <task> — command, last 30 lines of output, attempts, best hypothesis -->

## Done (newest first)
- DONE A0.5 Shared helpers — `engine/src/core/helpers.ts` + `pipeline/citycompiler/util/` (rng.py, geo.py): fnv1a32, mulberry32 (canonical, seed-0 first output matches published vector `4434b462`), seeded, headingToYaw (−deg rad), frameFromUTM/utmFromFrame, chunkOf; shared `tests/vectors.json` (10 cases/function) generated once from Python; vitest 9 ✅, pytest 28 ✅ (both languages pass the same vectors); tsconfig gained `resolveJsonModule`
- DONE A0.4 Schemas and validator — copied 14 schemas to `schemas/`, implemented `tools/validate.py` (+ `validate_common.py`, `validate_lib.py`) with schema validation, archetype params hook, cross-file id/i18n/fact checks, medal ordering, build POI/entrance checks when a build exists, markdown `[fact_…]` checks, and `--self-test`; `pipeline/tests/test_validate.py` (19 tests including broken copies of every example file); `pipeline/.venv/bin/python tools/validate.py --self-test` ✅, `pipeline/.venv/bin/pytest pipeline -q` ✅ (22 passed), broken landmark copy prints `file: landmarks.0.category: …` and exits 1 ✅
- DONE A0.3 Pipeline scaffold — `pipeline/pyproject.toml` pinned deps (+ `geo` extra for rasterio/osmium, no musl wheels), `citycompiler` CLI with 6 subcommands printing not implemented and exiting 2, `pipeline/tests/test_cli.py` (3 tests), `tools/task.py setup` creates `.venv`, installs `pipeline[dev]`, runs `npm ci` + playwright install, warns missing osmium; `pipeline/.venv/bin/python -m citycompiler --help` ✅, `pipeline/.venv/bin/pytest pipeline -q` ✅ (3 passed), `python3 tools/task.py setup` ✅
- DONE A0.2 Engine scaffold — `engine/` Vite 8.4.6 + TS 7.1.2 (strict, noUncheckedIndexedAccess), pinned deps + package-lock; `src/main.ts` lit rotating cube + Rapier box drop; `src/debug/bench-overlay.ts` ported from legacy with tests; `src/physics/init.ts` Rapier WASM demo; `npm --prefix engine run typecheck` ✅, `npm --prefix engine test` ✅ (3 tests), `npm --prefix engine run build` ✅, Vite dev server serves `/`, `/src/main.ts`, `/src/debug/bench-overlay.ts`, `/src/physics/init.ts` (HTTP 200); browser render not visually checked (container lacks a compatible Chromium)
- DONE A0.1 Repository skeleton — layout dirs with `.gitkeep` (schemas/, tools/, pipeline/citycompiler/, engine/src/*, engine/assets/*, engine/tests/e2e/, cities/_fixture/); `.gitignore`, `.editorconfig`, `tools/task.py` (9 targets), `Makefile`, MIT `LICENSE` + DECISIONS.md entry; `python tools/task.py --help` lists all targets and each target prints "not implemented" ✅ (make is not installed in the container, so the `--help` alternative from the check was used)

## Milestones
- [ ] MA0 scout-ready  - [ ] MA0.5 world in the browser  - [ ] MA0.7 walk and drive  - [ ] MA0.8 one activity  - [ ] GS fun check
- [ ] MA1 pilot-ready  - [ ] MP portability proven  - [ ] MA2 Ruhrside parity

## City checklist
<!-- paste the checklist from playbook/PLAYBOOK.md when a city starts -->
