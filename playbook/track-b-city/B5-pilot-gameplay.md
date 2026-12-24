# B5 — Pilot gameplay

Goal: the smallest set that shows what the city will feel like as a game: free roam with the G0 vehicles, 3–5 activities, a prologue plus one mission, a collectible set, neighbours that talk.
Inputs: G0 decisions, `track-a-engine/A6-activity-archetypes.md` (selection table and formula), `content/facts.json`, `research/memories.json`, the examples in `playbook/examples/_fixture/content/`.
Always: places come from tools or the picker (R1). After every file run `python tools/validate.py <c>` and `python tools/spatial_check.py <c>`. Content JSON: use schema-constrained output if your setup supports it.

### B5.1 Spawns and vehicle spots  🟡
Do: in `content/world.json` add 1–2 `spawns` (one on foot at a landmark square, one at the main vehicle) and 2–6 `vehicle_spots` (rental- or garage-like places for each pilot vehicle). Get places from `research find`, landmark offsets or the picker (`make dev CITY=<c>`, then `?debug=1`).

### B5.2 Activity plan  🟡
Do: score candidates with A6's formula (feature strength, local link, novelty, size cost) and pick 3–5 with diversity: at least one vehicle activity, one on foot, one local-culture activity. Write `research/activity-plan.md`: id, archetype, local idea, facts or memories, places, size.

### B5.3 Author activities  🟡
Do: one file per activity in `content/activities/` (shape: `playbook/examples/_fixture/content/activities/act_fixture_boat_race.json`), params per `schemas/archetypes/<archetype>.json`, texts in every locale. Medals for time metrics: `t_ref = route length / v_ref` with v_ref on foot 4 m/s, bicycle 6, car 12, boat 9, plane 40; gold = 1.10 × t_ref, silver = 1.30 ×, bronze = 1.60 × (other metrics: archetype defaults). The human retunes medals at G3.
Check: validate, spatial check, `npm --prefix engine run e2e -- --grep <activity id>`.

### B5.4 Story seed and prologue  🟡 (creative)
Do: pick a premise from `playbook/templates/story-bible.md` that fits the town's affordances and memories. Write `content/story/cast.json` (2–3 characters for now) with dialogues, `content/missions/ms_prologue.json` (6–10 steps, under 8 minutes: arrive, walk, talk, interact, get the main vehicle, a short delivery or activity) and one first-chapter mission. Shapes: `playbook/examples/_fixture/content/missions/ms_fixture_prologue.json` and `.../story/cast_and_dialogue.json`.
Check: validate, spatial check, flow tests for both missions.

### B5.5 Collectibles, chatter, doorbells  🟡 (creative)
Do: `content/collectibles.json` with one set of 10–20 items tied to verified facts or memories. Put at least five of them, or other discoveries, away from the routes the activities and the prologue use, so there is something to find without being directed (scorecard P7). In `world.json`: 20 `chatter` lines and 10 `doorbell_lines` for the pilot district: invented neighbours, gentle humour, dialect only from verified dialect facts, R3 always.

### B5.6 Cards, credits, final check  🟢
Do: `python tools/shots.py <c> --generate cards` and `make shots CITY=<c> SET=cards` (arcade thumbnails), `python tools/credits.py <c>`, `make check`, `python tools/spatial_check.py <c>`, all flow tests for the city.
Done when: everything is green and STATUS.md lists B6.1 next.
