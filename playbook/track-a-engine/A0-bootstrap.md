# A0 — Bootstrap the monorepo

Goal: an empty but fully wired repository where `make check` runs schema validation, guards, Python tests, TypeScript type-checks and unit tests on a synthetic fixture city, offline.

Read first: `foundations/01-architecture.md` (layout, stack), `foundations/02-conventions.md`.

### A0.1 Repository skeleton  🟢
Do:
1. Create the directory tree from `01-architecture.md` §Repository layout (empty dirs get a `.gitkeep`).
2. `.gitignore`: `cities/*/build/`, `cities/*/cache/`, `research/cache/`, `node_modules/`, `.venv/`, `.env`, `dist/`, `__pycache__/`, `*.pyc`, `.DS_Store`, `playwright-report/`, `test-results/`.
3. `.editorconfig` (utf-8, lf, 2 spaces; 4 for `*.py`).
4. `tools/task.py`: cross-platform task runner with subcommands `setup check dev city shots bench probe scorecard release` (each exits 2 with "not implemented yet (card X)" until its card exists, AGENTS.md R17). `Makefile` forwards: `make check` → `python tools/task.py check`, `make city CITY=x AREA=y` → `python tools/task.py city --city x --area y`, etc.
5. Ask the human for the code licence (suggest MIT) and record it in DECISIONS.md; add `LICENSE`.
Check: `make help` (or `python tools/task.py --help`) lists all targets.

### A0.2 Engine scaffold  🟡
Do:
1. `engine/`: Vite + TypeScript (`strict`, `noUncheckedIndexedAccess`), dependencies `three`, `@types/three`, `@dimforge/rapier3d-compat`, `lil-gui`; dev: `vitest`, `@playwright/test`, `eslint`, `typescript`. Pin exact versions in `package.json`; record them in DECISIONS.md.
2. `src/main.ts`: create a `WebGLRenderer`, a lit rotating cube, and the frame-cadence overlay ported from `legacy/lindau-mvp/bench-stats.js` (`debug/bench-overlay.ts`).
3. `src/physics/init.ts`: `await RAPIER.init()` and drop a box onto a plane (proves WASM loads in Vite).
4. Scripts: `dev`, `build`, `typecheck` (`tsc --noEmit`), `test` (vitest), `e2e` (playwright).
Check: `npm --prefix engine run typecheck && npm --prefix engine test` green; `npm --prefix engine run dev` shows the cube and fps overlay.

### A0.3 Pipeline scaffold  🟡
Do: `pipeline/pyproject.toml` (or `requirements.txt`) with the libraries from `01-architecture.md`, pinned. Package `citycompiler` with `__main__.py` (argparse subcommands `init scout research fetch build qa`, each prints "not implemented" and exits 2). `pipeline/tests/test_cli.py`. Document setup in `make setup` (venv + pip install + npm ci + playwright install chromium; checks that `osmium` is on PATH and warns if not).
Check: `python -m citycompiler --help` works; `pytest pipeline` green.

### A0.4 Schemas and the validator  🟡
Inputs: `playbook/schemas/*.json`, `playbook/examples/*`.
Do:
1. Copy `playbook/schemas/*.json` to `schemas/`.
2. `tools/validate.py [city]`:
   - glob → schema map: `city.yaml`→city, `districts.json`→districts, `content/landmarks.json`→landmarks, `content/landmarks/*.spec.json`→landmark-spec, `content/activities/*.json`→activity, `content/missions/*.json`→mission, `content/story/*.json`→story, `content/facts.json`→facts, `content/collectibles.json`→collectibles, `content/world.json`→world, `content/i18n/*.json`→i18n, `ledger.json`→ledger, `content/businesses.json`→businesses, `content/identity.json`→identity (schema written in A2.4).
   - activity `params` validated against `schemas/archetypes/<archetype>.json` when that file exists (A6 adds them).
   - Referential integrity: every referenced id exists (landmarks, activities, missions, characters, dialogues, facts, ledger assets, POIs/entrances when a build exists; `[fact_…]` references in `research/*.md` and `content/story/bible.md`). Every i18n key referenced exists in all `locales`. Facts with `verified: true` have ≥ 1 source of quality A/B or ≥ 2 of quality C.
   - Exit code 1 on any error; print `file: path.to.field: message`.
3. `tools/validate.py --self-test` validates `playbook/examples/_fixture/` as a complete city pack (schemas and references; POI and entrance references resolve only once a build exists).
Check: self-test green; deliberately broken copies of each example fail with a readable message.

### A0.5 Shared helpers with test vectors  🟡
Do: implement in both TS (`engine/src/core/`) and Python (`pipeline/citycompiler/util/`): `fnv1a32(str)`, `mulberry32(seed)`, `seeded(seed, id)`, `headingToYaw(deg)`, `frameFromUTM(e, n, h, frame)` / inverse, `chunkOf(x, z, S)`. Write `tests/vectors.json` (≥ 10 cases each, computed once in Python) and test both implementations against it.
Check: vitest and pytest both pass the same vectors.

### A0.6 Engine guard  🟢
Do: `tools/guard_engine.py` builds a list of forbidden terms from every `cities/*/city.yaml` except `_fixture`: the city `id` plus its optional `guard_terms` (explicit identifiers such as a street or landmark name that must never appear in engine code). It scans executable source and engine data only: `*.ts`, `*.tsx`, `*.js`, `*.mjs`, `*.py`, `*.glsl`, `*.wgsl` under `engine/src`, `pipeline/citycompiler` and `tools`, plus `engine/assets/**/*.json`. Matching is whole-word and case-insensitive (`\bterm\b`), so a city called "Hamm" doesn't trip on "hammer". Justified exceptions go in `tools/guard_allow.txt` (`path:line  term  reason`), reviewed at gates.
Check: a unit test with a temporary city `testville`: `"testville"` in an engine source file fails the guard; `testvilleish` and `hammer` pass; a line listed in `guard_allow.txt` passes.

### A0.7 Fixture city  🟡
Goal: an offline, synthetic city that exercises every feature.
Do:
1. Copy `playbook/examples/_fixture/` to `cities/_fixture/` unchanged (city.yaml: EPSG:25832, origin 500000 / 5300000, h0 100, chunk 250, seed 1; one content file of every type).
2. `cities/_fixture/cache/manual/osm/fixture.osm`: hand-written OSM XML inside the 600 m × 600 m square of `playbook/examples/README.md` §Fixture contract, using its ids and positions exactly, plus: a residential grid (4 streets, one primary road with `lanes=2`), a footway, a pedestrian square, a bridge over a 15 m river with a riverside footway passing under it, a pond (natural=water), a park with paths, 20 trees, a tree row, 12 buildings (mix of `building:levels`, `height`, `roof:shape` gabled/hipped/flat, one `building:part` tower), 5 shops, 2 benches, 1 fountain, 2 entrances, a parking lot, a pier, a short railway with a platform. Write `cities/_fixture/README.md` listing exact expected counts.
3. A script `tools/make_fixture_dem.py` that writes a 1 m GeoTIFF with a gentle 12 m hill, a river valley and the flat pond surface from the fixture contract into `cache/manual/dem/`, so terrain tests are deterministic.
4. One tiny LoD2 CityGML file in `cache/manual/lod2/` with 3 buildings matching 3 OSM footprints (hand-written; flat, gabled and hipped roofs, one polygon with a hole); one of them is the tower `FIXTURE_LOD2_0001`.
5. Write `cities/_fixture/README.md` with the exact feature counts the tests expect.
Check: `python tools/validate.py _fixture` green.

### A0.8 `make check`  🟢
Pytest is hermetic: `pipeline/tests/conftest.py` rebuilds `cities/_fixture/build/` when it is missing or when the hash of the compiler code and fixture inputs changed (`CITYGAME_REBUILD=1` forces it), so a clean clone passes without a manual build (first execution: 17 failures + 18 errors on a clean checkout). Runs in order: `guard_engine.py`, `validate.py --self-test`, `validate.py` for all cities, `pytest pipeline`, `npm run typecheck`, `npm test`, `eslint`. Later phases append `spatial_check.py` and ledger completeness.
Check: green on a clean clone (also in CI if the human wants GitHub Actions; ask once, record in DECISIONS.md).

### A0.9 Task driver for local models (recommended with open-weight models)  🟡
Goal: a fresh context for every task and checks run by a script, not by the model.
Do: `tools/drive.py`:
1. Read `STATUS.md`; take the next open task id of the current phase (or `--task <id>`).
2. Build a prompt file: AGENTS.md + the task card (extracted from the phase file by its `### <id>` heading; for ids ending in `-thin`, also the matching row of `AS-vertical-slice.md`) + the contents of the card's **Inputs** files that are under 400 lines (paths only for bigger ones) + the last 20 lines of STATUS.md.
3. Run the harness command from `.env`: `AGENT_CMD` with `{prompt_file}` and `{task}` placeholders, time-boxed by `AGENT_TIMEOUT_MIN` (default 30).
4. Run the card's **Check** commands (backticked commands on `Check:` lines) and `make check` itself; append everything to `qa/logs/drive-<date>.log`.
5. Green → mark the task DONE in STATUS.md with the check output as evidence and commit (`<task>: <first line of the agent's summary>`). Red → re-run up to 2 more times with the failing output appended to the prompt; still red → write the BLOCKED note (R10). If `AGENT_CMD_STRONG` is set and the card is 🔴 or BLOCKED, try once with it.
6. Stop at `WAITING FOR GATE` or `WAITING FOR HUMAN`.
Check: `python tools/drive.py --dry-run --task A0.1` prints the prompt and the commands it would run.

Done when (A0): `make setup && make check` green on a fresh clone without network access except package installs.
