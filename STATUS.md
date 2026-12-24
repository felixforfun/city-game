# STATUS

track: A            city: —            phase file: playbook/track-a-engine/A0-bootstrap.md

## Current task
none — A0.3 done. Next session starts at A0.4 (Schemas and the validator).

## Waiting
none
<!-- WAITING FOR GATE Gx — packet: <files> | WAITING FOR HUMAN: <what, and where to put files> -->

## Blocked
none
<!-- BLOCKED <task> — command, last 30 lines of output, attempts, best hypothesis -->

## Done (newest first)
- DONE A0.3 Pipeline scaffold — `pipeline/pyproject.toml` pinned deps (+ `geo` extra for rasterio/osmium, no musl wheels), `citycompiler` CLI with 6 subcommands printing not implemented and exiting 2, `pipeline/tests/test_cli.py` (3 tests), `tools/task.py setup` creates `.venv`, installs `pipeline[dev]`, runs `npm ci` + playwright install, warns missing osmium; `pipeline/.venv/bin/python -m citycompiler --help` ✅, `pipeline/.venv/bin/pytest pipeline -q` ✅ (3 passed), `python3 tools/task.py setup` ✅
- DONE A0.2 Engine scaffold — `engine/` Vite 8.4.6 + TS 7.1.2 (strict, noUncheckedIndexedAccess), pinned deps + package-lock; `src/main.ts` lit rotating cube + Rapier box drop; `src/debug/bench-overlay.ts` ported from legacy with tests; `src/physics/init.ts` Rapier WASM demo; `npm --prefix engine run typecheck` ✅, `npm --prefix engine test` ✅ (3 tests), `npm --prefix engine run build` ✅, Vite dev server serves `/`, `/src/main.ts`, `/src/debug/bench-overlay.ts`, `/src/physics/init.ts` (HTTP 200); browser render not visually checked (container lacks a compatible Chromium)
- DONE A0.1 Repository skeleton — layout dirs with `.gitkeep` (schemas/, tools/, pipeline/citycompiler/, engine/src/*, engine/assets/*, engine/tests/e2e/, cities/_fixture/); `.gitignore`, `.editorconfig`, `tools/task.py` (9 targets), `Makefile`, MIT `LICENSE` + DECISIONS.md entry; `python tools/task.py --help` lists all targets and each target prints "not implemented" ✅ (make is not installed in the container, so the `--help` alternative from the check was used)

## Milestones
- [ ] MA0 scout-ready  - [ ] MA0.5 world in the browser  - [ ] MA0.7 walk and drive  - [ ] MA0.8 one activity  - [ ] GS fun check
- [ ] MA1 pilot-ready  - [ ] MP portability proven  - [ ] MA2 Ruhrside parity

## City checklist
<!-- paste the checklist from playbook/PLAYBOOK.md when a city starts -->
