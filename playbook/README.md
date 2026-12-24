# City Open-World Playbook

Turn any city into a Ruhrside-style browser open world: the real town rebuilt from open data, walk / drive / sail / fly, an **Arcade Mode** full of local minigames, a short **Story Mode** that opens the city bit by bit, and an **Open City** free-roam with several start points.

This folder is **instructions for an AI coding agent**, not the game. It is written so that mid-tier ("non-frontier") models can execute most of it, while you decide at a handful of gates. It replicates Ruhrside's *format*, not its code or content.

## How it works

| Track | What | How often | Who |
|---|---|---|---|
| **A: Engine** | Build the reusable browser engine and the offline "city compiler" (Python) once | once, then maintenance | agent; the 🔴 tasks need your strongest model and/or your hands-on feel review |
| **B: City** | Scout a city → build a **pilot neighbourhood to 80 %** → you play it → choose expansions → story → release | every city | agent; you at gates |

Before the full engine exists, a **vertical slice** proves the core is fun: a 500 m piece of your first city with walking, a car and one activity, built on the final file formats but with thin internals. You play it at gate **GS** and decide whether to continue as planned, adjust, or rethink. The slice also measures what your local models can do on the hardest tasks.

Every city then starts small. Track B builds one neighbourhood (0.5–2 km²) to a measurable **80-point scorecard** with a minimum in every category and a fun gate: world complete, hero landmarks recognisable from the player's view, 1–2 vehicles, 3–5 activities, a story prologue, and a stranger who wants to keep playing. You play it, then pick which neighbourhoods to add and at what detail level.

## Setup (once)

1. Create an empty git repository for the game (a monorepo).
2. Copy this folder into it as `playbook/`.
3. Copy `playbook/AGENTS.md` to the repo root. Many agent harnesses read `AGENTS.md` automatically; if yours doesn't, point it at the file (for example Aider: `--read AGENTS.md`).
4. Copy `playbook/templates/STATUS.md`, `DECISIONS.md`, `ENGINE_REQUESTS.md` and `MODEL_CALIBRATION.md` to the repo root.
5. Optional: put the old prototype in `legacy/lindau-mvp/` (read-only). See `foundations/06-wip-repo-assessment.md`.

Start the agent with:

> Follow `playbook/PLAYBOOK.md`. Start Track A at task A0.1. Update STATUS.md after every task. Stop at gates.

Once task A0.9 exists, let `python tools/drive.py` run the loop instead: one task card per fresh session, checks run by the script.

**First city: Lindau, the reference city.** Its intake (B0) and pilot choice (G0: the island, via the known-city shortcut) come right after A0, because the vertical slice is built on a box of the real city. The legacy prototype serves as a known reference for the new pipeline.

**Second city: Wiesbaden, the portability test.** It must reach its pilot playtest without engine changes (PLAYBOOK §City order). Start it after the Lindau pilot passes G3:

> Follow `playbook/PLAYBOOK.md`, Track B, for city id `wiesbaden` (name "Wiesbaden", country DE, region HE). Start at B0. This is the portability test: tag `pre-wiesbaden` first.

## Your job at the gates

| Gate | When | You decide | Typical time |
|---|---|---|---|
| GS | after the vertical slice (once) | is walking and driving here fun, does it look like the town? continue, adjust or rethink | 30–45 min |
| G0 | after scouting | pilot area (one of 3 proposals or your own polygon), device profile, vibe, vehicles | 30–60 min |
| G1 | after the geodata build | does the town look right from above and at street level? | 15 min |
| G2 | after landmarks | are the hero landmarks recognisable from the player's view? includes a blind test, ideally with a local | 30 min |
| G3 | pilot playtest | play with the script, fill in the feel form and fun questions; someone new to the project plays 20 min (stranger test) | 60–90 min |
| G4 | expansion | which neighbourhoods next, and in which detail tier | 20 min |
| G5 | story | approve the story bible | 30 min |
| G6 | release | final check | 30 min |

Also answer the **memory interview** during B1 (`templates/memory-interview.md`). Ruhrside's charm comes from its maker's memories of his hometown; this is where yours go in. If you don't know the city, interview someone who does.

## Model tiers used in the files

| Mark | Meaning | Typical model |
|---|---|---|
| 🟢 | run scripts, fill templates, validate | any local coding model that handles tool use |
| 🟡 | implement a specified module with tests; write content against a schema | your best local coding model |
| 🔴 | vehicle feel, shaders, streaming, novel minigames, geometry robustness | your largest local model given more time, the card split into sub-cards, or you in the loop |
| 👁 | needs image judgement | a local vision-language model as a yes/no checklist reviewer, otherwise you |

Most of Track B is 🟢/🟡. Track A front-loads the 🔴 work so later cities don't need it.

### Running on open-weight models in a homelab
Run one task card per agent session (STATUS.md carries the memory), give content files to your inference server's JSON-schema-constrained decoding, and use the task driver (A0.9) so checks are run by a script and the loop stops at gates. No step needs web search or a hosted model: research uses scripted public APIs. Details: `foundations/05-running-with-smaller-models.md` §Homelab setup.

## Requirements

Git, Python ≥ 3.11, Node ≥ 20, `osmium-tool`, Chromium for Playwright. Optional: Blender 4.x (external landmark models), a free Mapillary token in `.env` (never committed).

## Folder map

```
README.md        this file (for you)
CHANGELOG.md     what changed between playbook versions
AGENTS.md        rules the agent follows every session (copy to repo root)
PLAYBOOK.md      master index: tracks, phases, gates, milestones, city checklist
foundations/     architecture, conventions, data sources, gates & scorecards, working with smaller models, WIP repo assessment
track-a-engine/  A0–A8 plus AS, the vertical slice: build the engine and the city compiler (once)
track-b-city/    B0–B10: per-city runbook (repeat)
schemas/         JSON Schemas for every content file (copied into the repo in A0)
templates/       files the agent copies and fills (STATUS, dossier, pilot proposal, scorecard, ...)
examples/        a complete mini city pack for the synthetic fixture city: one valid example of every content file
```

## Honest expectations

Ruhrside's author spent hundreds of hours with a frontier model. A playbook can't remove that effort. It moves it into Track A (once) and into templates, validators and checklists, so city #2 onward is mostly data, configuration and curated content. Quality is still set by your taste at the gates, especially vehicle feel and minigame fun. With local models, expect more iterations on the 🔴 cards; the task structure keeps those failures small and contained.

Licence notes in `foundations/03-data-sources.md` are practical guidance, not legal advice; check terms before you publish.
