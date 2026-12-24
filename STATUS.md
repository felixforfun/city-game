# STATUS

track: A            city: —            phase file: playbook/track-a-engine/A0-bootstrap.md

## Current task
A1.1 (next phase file: playbook/track-a-engine/A1-city-compiler.md) — city compiler: `init`/`scout` subcommands.
Plan: read the A1 phase file and card A1.1; implement, check, record.

## Done (newest first)
- DONE A0.9 task driver — `tools/drive.py` (252 lines): reads the phase file + current task from STATUS.md (or `--task`), extracts the card by `### <id>` heading, appends `AS-vertical-slice.md` rows for `-thin` ids, builds the prompt (repo AGENTS.md + card + card Inputs under 400 lines inline / paths only for bigger files + last 20 STATUS lines) into `qa/logs/prompt-<id>.md`, runs `$AGENT_CMD` / `$AGENT_CMD_STRONG` from `.env` with `{prompt_file}`/`{task}` placeholders and `AGENT_TIMEOUT_MIN` (default 30), runs the card's backticked Check commands (make → `tools/task.py` mapping) plus `tools/task.py check`, logs to `qa/logs/drive-<date>.log`, 3 attempts then BLOCKED note, green → DONE line + commit; `python tools/drive.py --dry-run --task A0.1` prints prompt + would-run commands ✅, no-`--task` run picks A0.9 from STATUS.md ✅; `tools/task.py check` all green ✅
- DONE A0.8 `make check` — `tools/task.py check` runs the card's ordered chain and stops at the first failure: `guard_engine.py` → `validate.py --self-test` → `validate.py` (all cities) → `pytest pipeline` (33 passed) → engine `typecheck` → `vitest` (9 passed) → `eslint` (new `engine/eslint.config.mjs`, `@eslint/js` 10.0.1 + `typescript-eslint` 8.77.0; exit 0, no findings); `pipeline/.venv/bin/python tools/task.py check` → "check: all green"; CI: GitHub Actions workflow `.github/workflows/check.yml` added (human answered yes, recorded in DECISIONS.md); engine `typescript` pin moved 7.1.2 → 6.0.3 because typescript-eslint 8.77 rejects the TS 7 API (superseding decision in DECISIONS.md)

## Waiting
none
<!-- WAITING FOR GATE Gx — packet: <files> | WAITING FOR HUMAN: <what, and where to put files> -->

## Blocked
none
<!-- BLOCKED <task> — command, last 30 lines of output, attempts, best hypothesis -->

## Done (newest first)
- DONE A0.7 Fixture city — `cities/_fixture/` copied unchanged from the playbook examples; `cache/manual/osm/fixture.osm` (184 nodes, 34 ways, 3 relations: 4 streets + primary bridge deck, 2 footways + 2 park paths, square, 16-gon pond, 15 m river, pier, park, rail+platform, parking, 12 buildings + 1 building:part, 20 trees, tree row, 5 shops, 2 benches, fountain, 2 entrances, 3 admin relations); `tools/make_fixture_dem.py` (pure-Python GeoTIFF writer, 601×601 float32 1 m, 12 m hill, river valley, flat pond at 102 m); LoD2 `fixture_lod2.gml` (3 buildings: flat tower `FIXTURE_LOD2_0001`, gabled bakery, hipped café with courtyard hole); `cities/_fixture/README.md` exact counts; `pipeline/.venv/bin/python tools/validate.py _fixture` ✅; DEM tags and sample heights verified by re-reading the TIFF
- DONE A0.6 Engine guard — `tools/guard_engine.py` collects city id + `guard_terms` from every `cities/*/city.yaml` except `_fixture`, whole-word case-insensitive scan over `engine/src`, `pipeline/citycompiler`, `tools` (`*.ts/tsx/js/mjs/py/glsl/wgsl`) and `engine/assets/**/*.json`, exceptions in `tools/guard_allow.txt`; `pipeline/tests/test_guard.py` (5 tests: fail/pass/allow/guard-term/fixture); `pipeline/.venv/bin/pytest pipeline -q` ✅ (33 passed), `pipeline/.venv/bin/python tools/guard_engine.py` ✅ (no guarded cities yet, exit 0)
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
