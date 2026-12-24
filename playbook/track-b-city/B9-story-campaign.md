# B9 — Story campaign

Goal: 6–10 missions that open the city chapter by chapter (as Ruhrside's campaign opens the town bit by bit), approved at G5.

### B9.1 Story bible  🟡 (creative)
Do: copy `playbook/templates/story-bible.md` to `content/story/bible.md`. Keep or revise the pilot premise. One chapter per hero district or district bundle, in G4 order, each with a new mechanic or vehicle, 2–3 missions, a set piece and what it unlocks (Open City districts, spawns, vehicles, activities). 4–8 invented characters with a quirk and a home place. Three running gags. Facts and memories used (ids). No-gos from the dossier and the memory interview.

### B9.2 Gate G5  🟢
Packet: the bible, the chapter map, the mission list (one line each). Write `WAITING FOR GATE G5`.

### B9.3 Missions  🟡
Do: one file per mission. Rules: 4–8 minutes; teaches at most one new thing; first step `go_to` with a marker; at most 12 steps; `checkpoint: true` every 3–4 steps; at least one local reference (fact or memory); `activity` steps where an arcade activity fits the plot; `rewards.unlock` follows the chapter map.

### B9.4 Dialogue  🟡 (creative)
Do: lines of at most 120 characters, 2–6 lines per beat, every character recognisable by voice. Write each locale natively, not as a literal translation. Dialect only from verified dialect facts. Character names are invented; avoid names of people who appear in the dossier or the research sources.

### B9.5 Cutscenes  🟢
Do: camera shots from the picker, at most 20 s each, always skippable.

### B9.6 Verify  🟢
Do: validate, spatial check, flow tests for every mission (success and fail path). The human plays the campaign once before G6; record findings in STATUS.md.
