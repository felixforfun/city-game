# AS — Vertical slice: prove the core is fun before building the machinery

Goal: early in the project, play a small real piece of the first city: walk around, drive, finish one activity. Then decide at gate **GS** whether the core is worth mass-producing, and record what your local models managed on the hard cards.

How the slice works:
- **Thin, not throwaway.** It uses the final contracts (city.yaml, frame, chunk files, content schemas, module interfaces) with fewer features inside. Every thin task is later finished in place by its full card; nothing gets rewritten.
- **One task per row.** Each row below is its own task. Full rows use the card id (e.g. `A1.4`). Thin rows use `<card>-thin` (e.g. `A2.4-thin`): read the full card in its phase file and implement only the slice form given here. The task driver (A0.9) adds the matching row to the prompt.
- All AGENTS.md rules apply; the slice area is part of a real city pack.
- Out of scope until after GS: streaming, the facade style system, weather and night, minimap tiles, missions and story, menus, saves, crowds, touch controls, every vehicle except the car.

### AS.0 Prerequisites  🟢
1. A0 complete, plus A1.1–A1.3 and A1.15 (`init`, `box`, `scout --step resolve|frame|water|districts`).
2. The first city through B0 and a G0 decision on its pilot area (the B1 known-city shortcut is fine); the frame is frozen.
3. `python -m citycompiler <c> box slice --around "<place>" --size 500` writes `boxes.slice` and prints the box's car-road kilometres and landmark candidates. The box needs at least 1 km of car-accessible road and one landmark candidate. In pedestrian old towns or on islands, move or enlarge it (up to 800 m), for example to include a bridge and a stretch of ordinary road.
4. Record the desktop reference machine in DECISIONS.md. Copy `playbook/templates/MODEL_CALIBRATION.md` to the repo root.

### AS.1 World in the browser (MA0.5)
Everything on `AREA=box:slice`.

| Task | Slice form |
|---|---|
| `A1.4`, `A1.6` | full (terrain, water, synthetic bathymetry, final terrain) |
| `A1.5-thin` | carriageways, sidewalks, plazas and bridge decks with the layer rules; no markings, rail or piers |
| `A1.7` 🔴 | full; `A1.8` only if the box has buildings without 3D data |
| `A1.9-thin` | three ground classes: lawn, paved plaza, default |
| `A1.10-thin` | OSM-mapped trees, lamps and benches only |
| `A1.11`, `A1.12` | full (the activity needs entrances; the export is the contract) |
| `A1.14-thin` | metrics JSON and the alignment plot |
| `A2.1-thin` | desktop profile only |
| `A2.2-thin` | `ChunkStreamer` with its final interface; this implementation loads every chunk at start |
| `A2.3` | full |
| `A2.4-thin` 🔴 | one wall material: palette tint plus one tiling window texture on the wall UVs; ignores `_style` |
| `A2.5-thin` | asphalt and cobble only |
| `A2.6-thin` | flat water with a simple shader (only if the box has water) |
| `A2.7-thin` | one tree model, simple lamp and bench meshes, instanced |
| `A2.8-thin` | sky, sun, fog, fixed time of day |
| `A2.12-thin` | position picker, teleport, `window.__game.ready / teleport / stats` |
| `A2.13-thin` | shot mode only (bench mode waits) |
| `A7.4-thin` | `python tools/shots.py <c> --generate box:slice` (8 street-level views) and the sheet |
| `M2`, `M3` | Lindau only: legacy regression test and the old-vs-new sheet, when the box contains the legacy corridor |

Check: `make city CITY=<c> AREA=box:slice` exits 0; the browser shows the box with a p50 frame time of at most 22 ms on the reference machine; `qa/sheets/slice.png` exists.

### AS.2 Walk and drive (MA0.7)
| Task | Slice form |
|---|---|
| `A3.1`, `A3.3`, `A3.5` | full |
| `A3.2-thin` | keyboard, mouse and gamepad; touch later |
| `A3.4` 🔴 | full, including the headless test table |
| `A5.10-thin` | one engine loop with pitch by speed and one ambience bed (CC0, ledgered): sound changes how driving feels more than any parameter |
| `A7.3-thin` | 200 seeded drop probes over the box; no vehicle sweep |

Check: headless on-foot and car tests green; 0 fall-throughs in the probes; 10 minutes of driving the box by hand without getting stuck.

### AS.3 One activity (MA0.8)
| Task | Slice form |
|---|---|
| `A5.1-thin` | zones and timers |
| `A5.4-thin` | start with `?activity=<id>`, countdown, result with medal; no arcade cards |
| `A5.6-thin` | objective text, distance, waypoint arrow, timer, speed |
| one A6 archetype | `delivery_run` (preferred: it exercises streets, entrances and finding your way) or `checkpoint_race`, as a full module with params schema and requirements |
| `A7.2-thin`, `A7.5-thin` | spatial check and flow test for that one activity |
| content | one real activity in `cities/<c>/content/activities/` (B5.3 rules; any local flavour backed by a verified fact) |

Check: validate, spatial check and flow test green; the activity is completable by hand in under 5 minutes.

### AS.4 Model calibration  🟢
For every 🔴 task in the slice (at least `A1.7`, `A2.4-thin`, `A3.4`), fill a row in `MODEL_CALIBRATION.md`: model, attempts, whether it passed its checks alone, escalation used, human minutes. Write the summary: which kinds of card your local models handle alone, and which need splitting or pairing.

### AS.5 Gate GS: fun check (once, first city)  🟢
Packet: `qa/sheets/slice.png`, frame-time numbers, headless test results, `MODEL_CALIBRATION.md`, and a 20-minute play script (walk to the landmark, drive for 10 minutes, play the activity three times).
The human answers each question with 1–5 and one sentence: Is walking pleasant? Is driving still fun after 10 minutes? Does it look like this town? Would you play more if there were more to do? What is the single biggest problem? If someone new to the project is around, let them try too (optional here, required at G3).
Write `WAITING FOR GATE GS` and stop. The decision goes into DECISIONS.md:
- **Continue**: on to MA1; thin tasks are finished in place by their full cards.
- **Continue with changes**: for example a different art style, vehicle model, budget or scope. The agent adjusts STATUS.md and writes the needed playbook changes to PLAYBOOK_FEEDBACK.md.
- **Rethink**: Track A stops until the human decides what changes (for example the engine or the approach).

After GS, route the rest of Track A by the calibration summary (DECISIONS.md entry).
