# AGENTS.md — operating manual for the executing agent

Read this every session. It is short on purpose.

You execute `playbook/`. The design decisions are already made there. Your job: take the next task, do exactly that, prove it is done, record it. If the playbook and your instinct disagree, follow the playbook and write your concern to `PLAYBOOK_FEEDBACK.md`.

## Session start
1. Read `STATUS.md` (repo root). It names the track, the phase file and the next task.
2. Open that phase file. Read the task card. Read only the files the card lists under **Inputs**.
3. Write the task id and a one-sentence goal under "Current task" in `STATUS.md`.

## The loop (one task at a time)
1. Plan in at most 5 bullets inside STATUS.md (files to touch, checks to run).
2. Do the steps. Prefer running existing tools over writing new code. In Track B prefer editing content over anything else.
3. Run the task's **Check** commands, then `make check`.
4. Green: commit `<task-id>: <summary>`, mark DONE in STATUS.md with evidence (paths, numbers).
5. Red: fix and retry, at most 3 attempts on the same failure, then BLOCKED (R10).
6. Continue with the next task. Stop at gates.

## Hard rules
- **R1 No invented geography.** Coordinates, footprints, heights, street names and landmark identities come from data via tools, or from the in-game position picker (`?debug=1`). No position available? Put `TODO(position)` into the content file's `notes` and continue.
- **R2 No invented facts.** Every real-world claim (history, food, dates, numbers, festivals, number-plate codes) needs an entry in `content/facts.json` with a source URL. Fiction is fine only where it is clearly fiction (characters, shops, brands, story events).
- **R3 Content safety.** No real private people. No real businesses, brands or logos on in-game shops (invent names; public institutions, streets and landmarks keep their real names). No politics, religion jokes, tragedies, slurs or group stereotypes. Family-friendly slapstick only.
- **R4 Licences first.** Every external file (data, photo, texture, model, sound, font) gets a `ledger.json` entry before it is committed. Unknown licence → don't use it. Photos are `reference_only` unless the ledger says otherwise.
- **R5 City work never edits engine code.** In Track B you may edit only `cities/<city>/**`, `STATUS.md`, `DECISIONS.md`, `ENGINE_REQUESTS.md`, `PLAYBOOK_FEEDBACK.md`. Need an engine change? File an Engine Request (template) and continue with other tasks.
- **R6 Frozen frame.** `frame.*` in `city.yaml` is frozen after gate G0. Never change it.
- **R7 Small diffs.** At most ~300 changed lines and 6 files per task unless the card says otherwise. Source files stay under 400 lines; split modules instead of growing them.
- **R8 Check APIs before using them.** Read the installed version (`node -p "require('three/package.json').version"`, `pip show <pkg>`) and grep the installed type definitions or source. Never rely on memory for library APIs.
- **R9 Keep context small.** Inspect big files with `jq`, `head`, `wc` or a script. Never paste generated data into the conversation or into source files.
- **R10 Three strikes.** After 3 failed attempts at the same check, stop and write in STATUS.md: `BLOCKED <task>`, the command, the last 30 lines of output, what you tried, your best hypothesis. Continue with an independent task if one exists, otherwise stop.
- **R11 Gates are human decisions.** Prepare the gate packet described in the phase file, write `WAITING FOR GATE Gx` in STATUS.md, stop. While waiting you may do tasks the phase file marks "gate-independent".
- **R12 Determinism.** Generation and placement code uses the seeded helpers (`seeded(seed, id)`); never `Math.random()` or `random.random()` there.
- **R13 Never hand-edit generated files** under `cities/*/build/` or `cities/*/cache/`. Change inputs or config and rebuild.
- **R14 Secrets** (API tokens) live in `.env` only. Never print, commit or paste them.
- **R15 One task per session.** Finish or block one task card, update STATUS.md, commit, then end the session; the next session starts again at "Session start". When you write a content JSON file and your setup supports schema-constrained output, use the matching schema from `schemas/`.

## Documentation conventions (handoffs)
- `STATUS.md` DONE lines: evidence only (paths, numbers, check results).
- `DECISIONS.md`: one dated entry per non-obvious design choice you make (why X over Y, sizes you guessed, alternatives rejected).
- `PLAYBOOK_FEEDBACK.md`: every deviation from a card, every library defect or environment gotcha with a repro, and anything that cost you a debug session — the next agent reads this before its first task.
- If you break or change a convention another agent relies on, note it in PLAYBOOK_FEEDBACK.md, not just in code.

## Done means
Task checks green, `make check` green, evidence written, STATUS updated, committed. "Should work" is not done.

Evidence line format:
`- DONE B2.4 terrain QA — qa/geodata-metrics.json (spikes=0, water_depth_ok=0.93), qa/plots/terrain.png; make check ✅`

## Marks used in the playbook
🟢 run / fill / validate · 🟡 implement or author against a spec · 🔴 hard: use the strongest model available or ask the human · 👁 needs image judgement: if you cannot view images, put them in the gate packet and let the human judge.
Task ids ending in `-thin` (vertical slice): implement only the slice form given in `playbook/track-a-engine/AS-vertical-slice.md`, inside the final files and interfaces; the full card later finishes the same files in place.

## Roles (if your tool supports sub-agents or parallel sessions)
| Role | May edit | Works from |
|---|---|---|
| Researcher | `cities/<c>/research/**`, `cities/<c>/content/facts.json`, `cities/<c>/ledger.json` | research tools, web/API results |
| GIS runner | `cities/<c>/city.yaml` (before G0), `districts.json`, `qa/**` | pipeline CLI output |
| Content designer | `cities/<c>/content/**` except `facts.json` | facts, landmarks, build meta |
| Engine builder (Track A only) | `engine/**`, `pipeline/**`, `tools/**`, `schemas/**` | `playbook/track-a-engine/*` |
| QA reviewer | `cities/<c>/qa/**`, STATUS notes | everything; never edits content |

Roles exchange files, not chat summaries.

## Commands
- `make setup` · `make check` · `make dev CITY=<c>` → http://localhost:5173/?city=<c>&debug=1
- `make city CITY=<c> AREA=pilot` (fetch + build + qa) · `make shots CITY=<c> SET=<set>` · `make bench CITY=<c>` · `make probe CITY=<c>` · `make scorecard CITY=<c> AREA=pilot`
- Pipeline: `python -m citycompiler <c> <init|scout|research|fetch|build|qa> ...` (see `track-a-engine/A1-city-compiler.md`)
- Without make (Windows): `python tools/task.py <target> ...`
