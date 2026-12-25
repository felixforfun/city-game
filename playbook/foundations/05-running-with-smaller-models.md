# 05 — Running this playbook with non-frontier models

Ruhrside was built with a frontier model plus hundreds of hours of human direction. With smaller models you replace raw capability with **structure**: precise task cards, deterministic tools, validators that catch mistakes, golden examples, and short human feedback loops.

## Principles
1. **Decide once, execute many times.** Design choices live in the playbook; the model never re-decides architecture.
2. **Tools over reasoning.** Anything geometric, factual or numeric is computed by a script, not by the model.
3. **Validators everywhere.** Schemas, referential integrity, spatial checks, headless physics tests, screenshot sheets. A failing check is cheaper than a wrong assumption.
4. **Small, closed tasks.** One task card = one commit, ≤ 300 lines, explicit inputs, outputs and checks, explicit out-of-scope.
5. **Golden examples.** `examples/_fixture/` holds one valid file of every content type; copy the shape, change the values.
6. **Escalate narrowly.** When a task fails three times, hand only that task (plus the BLOCKED note) to a stronger model or to the human; then continue with the cheaper model.

## Task card format (used in all phase files)
```
### A1.6 Water & terrain final  🟡
Inputs:  02-conventions.md §Chunk files; build/work/terrain_raw/; build/work/roads/flatten.npz; city.yaml water_bodies
Do:      numbered steps
Check:   exact commands and expected values
Done when: observable result
Out of scope: what not to touch
```
Write the plan for a task into STATUS.md before starting it (AGENTS.md loop).

## Model routing

| Work | Examples | Tier |
|---|---|---|
| Run tools, fill templates, update ledgers | B2 builds, sources.lock, credits | 🟢 |
| Research with citations | dossier, fact ledger, landmark long list | 🟢/🟡 (needs web or API access) |
| Author content against schemas | activities, collectibles, world.json, landmark specs | 🟡 |
| Creative writing | story bible, dialogue, chatter, business names | 🟡, human edits at G5 |
| Implement a specified module with tests | most of Track A | 🟡 |
| Hard engineering | streaming (A2.2), facade shader (A2.4), robust roads/buildings geometry (A1.5, A1.7), vehicle feel (A3/A4), crane/sling/moving-platform archetypes | 🔴 |
| Visual judgement | screenshot vs reference | 👁 |

Context budget for ~32k-token models: AGENTS.md (~2.5k tokens) + one phase file (3–6k) + the task's inputs (≤ 10k) leaves room to work. That is why source files stay under 400 lines and phase files are split.

## Failure patterns and countermeasures

| Pattern | Countermeasure |
|---|---|
| Hallucinated library APIs | R8: read installed versions and type definitions; follow existing code in the repo |
| Invented coordinates or facts | R1/R2; validators reject places without a resolvable reference and claims without fact ids |
| Scope creep ("while I'm here…") | Out-of-scope lines in task cards; R7 diff limits |
| Declaring success without proof | Evidence lines in STATUS.md; QA reviewer role re-runs checks |
| City-specific hacks in the engine | R5 + `guard_engine.py` + fixture-city tests |
| Editing generated files | R13; build outputs are not committed, so edits vanish |
| Giant files that no longer fit in context | R7; split by responsibility |
| Losing the thread across sessions | STATUS.md is the single source of progress; always start there |
| Tuning by guesswork | Symptom → parameter tables (A3, A4) and headless tests with numeric targets |
| Judging images without vision | 👁 tasks go to the gate packet for the human |

## Getting the human's taste in cheaply
- **Feel form** (`templates/playtest-and-feel-form.md`): per vehicle, 1–5 ratings on acceleration, top speed, steering, stability, braking, camera, sound, with "too much / too little". The agent maps answers to parameter changes with the symptom tables and changes one parameter group at a time.
- **Shot sheets**: fixed camera positions rendered beside reference photos; the human marks rows "ok / wrong because …".
- **Memory interview** (B1): the cheapest source of local charm.

## Prompt snippets for roles
Use as the first message of a sub-agent or a fresh session.

- **Researcher**: "You research <city> for a game. Use the research tools and APIs listed in B1/B8. Every claim you write must become an entry in content/facts.json with a source URL and quality grade. If two sources disagree, record both and mark the fact unverified. Never write coordinates; use OSM or Wikidata ids."
- **GIS runner**: "You run the city compiler for <city> exactly as B2 describes. Do not edit pipeline code. If output looks wrong, change only city.yaml options listed in B2 §Allowed fixes, or file an Engine Request with the QA evidence."
- **Content designer**: "You write content JSON for <city> that validates against schemas/. Copy shapes from playbook/examples. Places must use poi/osm/landmark/entrance references or picker positions. Run tools/validate.py and tools/spatial_check.py after every file."
- **QA reviewer**: "You verify, you do not fix. Re-run every check named in the task's evidence. Report pass/fail per item with output excerpts. Flag anything that contradicts the playbook."

## Homelab setup for open-weight models

The playbook assumes your strongest local model follows precise instructions well but is weaker than a frontier model at long, open-ended work. This setup compensates:

- **One task per session.** Start a fresh agent session for every task card; STATUS.md is the memory (AGENTS.md R15). Long sessions are where local models drift. The task driver (A0.9) automates this loop and runs the checks itself, so "done" never rests on the model's word.
- **Context.** Plan for about 32k tokens of usable context even if the model advertises more: long-context quality drops on most local models and the KV cache costs VRAM. File sizes in this playbook are chosen for that. With only 16k, load AGENTS.md, the single task card and its inputs, nothing else.
- **Sampling.** Code and JSON: temperature 0.1–0.3. Tasks marked "(creative)": 0.6–0.8, followed by a low-temperature pass that fixes validator errors.
- **Constrained JSON.** When generating content files, give the matching schema from `schemas/` to your inference server's JSON-schema-constrained decoding (Ollama, vLLM and llama.cpp each offer a form of it; check your server's docs). That guarantees the shape; `tools/validate.py` still checks references and meaning.
- **Harness.** Use an agent harness whose edit format works reliably with your model; some local models handle whole-file or diff edits better than native tool calls. If the harness doesn't read AGENTS.md automatically, configure it to (for example Aider's `--read AGENTS.md`).
- **No web search needed.** Every research step uses scripted public APIs (Wikidata, Wikipedia, Wikivoyage, Commons, Overpass, Nominatim). Web search is optional enrichment.
- **Vision.** Without a local vision-language model, every 👁 item goes to you in the gate packet. With one, use it only as a yes/no checklist reviewer (B3.6), never for open "does it look good" judgements.
- **Long jobs.** Builds and benches can run for minutes or hours. Start them through `tools/task.py` (logs in `qa/logs/`) and read only the tail of the log.
- **Safety net.** Tag a known-good commit after every green milestone (`git tag ma1-ok`). If a session wrecks the tree, reset to the tag and re-run the task.
- **Escalating without a frontier model.** For 🔴 cards or BLOCKED tasks: (1) run the card with your largest local model, slower is fine; (2) split it into sub-cards (`A2.4a`, `A2.4b`, …) in STATUS.md, each with its own check, sharing the parent's "Done when"; (3) pair with the human for 30 minutes on the failing check; (4) only if you choose to, one hosted-model call for that single card. Nothing in the playbook requires it.
- **Calibrate early.** The vertical slice (AS) records in `MODEL_CALIBRATION.md` how your models did on the first 🔴 cards (attempts, escalations, human minutes). Route the rest of Track A by that evidence, not by guesses.

## Lessons from the first execution (v1.2)
A local model executed A0–A3.3 (≈25 cards) and a review followed. What to expect and what changed:
- **It follows cards well and checks poorly.** Everything it built passed its own tests, yet a clean clone failed 35 tests, `fetch` was a stub behind a "done" card, and a car test compared 1.5° with 1.6° of roll. Hence R16–R17 and the rule that review re-runs checks from a clean state.
- **It reorders silently.** It built A1/A2 completely before the vertical slice. Hence R18 and the order section in PLAYBOOK.md.
- **STATUS.md rots.** 37 KB, duplicated headings, entries out of order. Hence R19.
- **Honest deviations are gold.** Its PLAYBOOK_FEEDBACK entries (axis order, earcut ring semantics, seam bug, Rapier heightfield defect) were accurate and several became card changes. Keep R20.
- **Environment.** Chromium (Playwright) does not run on Alpine/musl containers; use a Debian/Ubuntu container or the host for anything visual. Without a browser, visual cards cannot be verified: park them, don't mark them done.
- **Review pattern that worked:** clean-state `make check`, rebuild-and-diff the generated data, then print measured values for every numeric test.

## Recording what you learn
Each city gets `cities/<c>/RETRO.md`: actual agent hours per phase, human minutes per gate, what broke, what the playbook should change. Proposed playbook edits go to `PLAYBOOK_FEEDBACK.md`; the human merges them into `playbook/` between cities. `tools/effort.py` uses RETRO numbers to recalibrate estimates.
