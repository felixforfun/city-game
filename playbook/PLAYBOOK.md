# PLAYBOOK — master index

This file tells you *what to do next*. Phase files are self-contained: read one at a time.

## 0. Read once before starting
1. `foundations/01-architecture.md`: what we build and the one rule (the engine knows no city).
2. `foundations/02-conventions.md`: coordinate frame, chunks, tiers, ids, file contracts. Keep it open.
3. `foundations/05-running-with-smaller-models.md`: how to work: task cards, verification, escalation.
4. `foundations/04-gates-scorecards-budgets.md`: what "80 %" means, the fun gate, the performance budgets.

Reference, read when a phase file points to it: `foundations/03-data-sources.md`, `foundations/06-wip-repo-assessment.md`.

Running open-weight models locally: read `foundations/05-running-with-smaller-models.md` §Homelab setup and build the task driver (A0.9) early; it runs one task card per fresh session and does the checking itself.

## The path in one line
A0 bootstrap → first city's intake and pilot choice (B0, G0) → **vertical slice** (AS) → **fun check** (GS) → finish the engine (MA1) → first city's pilot (B2–B6) → **second city as the portability test** (MP) → everything else.

## Track A: Engine and city compiler (once)

| Phase | File | Output | Tier |
|---|---|---|---|
| A0 | `track-a-engine/A0-bootstrap.md` | monorepo, tooling, schemas, validator, fixture city, `make check`, task driver for local models | 🟡 |
| AS | `track-a-engine/AS-vertical-slice.md` | a 500 m piece of the first city: walk, drive, one activity; model calibration; gate GS | 🟡, A1.7/A2.4/A3.4 🔴 |
| A1 | `track-a-engine/A1-city-compiler.md` | Python pipeline: sources → terrain, roads, water, buildings, ground, props, POIs → chunks, minimap, QA; scout and research tools | 🟡, A1.5/A1.7 🔴 |
| A2 | `track-a-engine/A2-runtime-world.md` | streaming renderer, facade shader, water, sky/weather, map, debug picker, shot and bench modes | 🟡, A2.2/A2.4 🔴 |
| A3 | `track-a-engine/A3-player-physics-car.md` | Rapier world, on-foot controller, cameras, input, car, damage, tuning track, headless physics tests | 🔴 |
| A4 | `track-a-engine/A4-more-vehicles.md` | boat (pilot, if the city has water); optional capabilities: bicycle, motorbike, soapbox, plane, helicopter + sling, parachute | 🔴 |
| A5 | `track-a-engine/A5-gameplay-framework.md` | events, zones, mission runner, activity host, save, HUD, menus, daily challenge, dialogue, i18n, NPCs, audio | 🟡 |
| A6 | `track-a-engine/A6-activity-archetypes.md` | reusable minigame archetypes with parameter schemas and placement rules | 🟡 / 🔴 per archetype |
| A7 | `track-a-engine/A7-qa-harness.md` | validators, spatial checks, screenshot sheets, bench, physics probes, scorecard automation | 🟡 |
| A8 | `track-a-engine/A8-landmark-kit.md` | landmark DSL, builder, viewer, gameplay-camera and blind-test sheets | 🟡 |
| M | `foundations/06-wip-repo-assessment.md` §Migration | port the useful parts of `lindau-mvp` | 🟡 |

### Milestones
- **MA0 "Scout-ready"**: A0 + A1.1–A1.3 + A1.15 + A1.R1–R5 + `tools/effort.py` (A7.9). Enough for B0–B1.
- **MA0.5 "World in the browser"**, **MA0.7 "Walk and drive"**, **MA0.8 "One activity"**: the vertical slice (AS) on a box of the first city, thin versions of A1–A7 cards inside the final contracts. Ends with gate **GS**, the fun check.
- **MA1 "Pilot-ready"**: the thin tasks finished in place, plus A0, A1, A2, A3, A4.1 (boat; only if the city has water), A5.1–A5.9, A6 first three archetypes (`checkpoint_race`, `delivery_run`, `photo_hunt`), A7.1–A7.9, A8.1–A8.4, verified on the fixture city and on the first city's slice box.
- **MP "Portability proven"**: the second city's pilot passes G3 without unplanned engine changes (§City order).
- **MA2 "Ruhrside parity"**: optional capabilities, built when a city needs them: the rest of A4, 12 or more archetypes, weather, full audio, the daily challenge, ambient traffic. None of these is a prerequisite for producing a city.

Order: A0 → A1.1–A1.3 + A1.15 → B0 and G0 for the first city → AS (MA0.5 → MA0.7 → MA0.8) → GS → the rest of MA0 and the first city's B1 research → remaining A1 ∥ A2 → A3 → A5 → A6 → A8 → A4.1 → MA1. A7 grows alongside from A0 on.

## Order is a rule, not a suggestion
The path above is enforced by AGENTS.md R18. First execution lesson: an agent built A1 and A2 in full on the fixture before the vertical slice, so the first real city and the fun check (GS) were still missing after ~25 cards. Don't start a card from a later milestone while an earlier milestone is open; if you think the order is wrong, write it in PLAYBOOK_FEEDBACK.md and ask.

## City order
1. **Lindau, the reference city.** The legacy prototype is a known reference: migration tasks M2 and M3 compare the new pipeline with the old Maximilianstraße build (inside the slice when the slice box contains it). Pilot area: the island, chosen with the B1 known-city shortcut.
2. **Wiesbaden, the portability test.** Tag `pre-wiesbaden` before its B0. Its pilot must reach G3 without changes to `engine/`, `pipeline/`, `tools/` or `schemas/`: at G3, `git diff --stat pre-wiesbaden -- engine pipeline tools schemas` may show only planned work (such as the Hesse adapters listed in A1.3) or Engine Requests that are generic, pass the fixture-city tests and are logged as portability defects in `cities/wiesbaden/RETRO.md`. Target: zero defects. Passing = milestone **MP**.
3. Every later city: Track B as written.

## Track B: City (repeat per city)

| Phase | File | Gate | Main output |
|---|---|---|---|
| B0 | `track-b-city/B0-intake.md` | | `city.yaml` with frame, sources |
| B1 | `track-b-city/B1-scout-and-pilot-selection.md` | **G0** | dossier, district scores and map, memory interview, pilot proposal (3 options) or the known-city shortcut |
| B2 | `track-b-city/B2-geodata-build.md` | **G1** | pilot chunks, QA report, screenshot sheet |
| B3 | `track-b-city/B3-landmarks.md` | **G2** | ranked landmarks, Tier A/B/C models, gameplay-camera sheets, blind test |
| B4 | `track-b-city/B4-city-identity.md` | | facade styles, palette, fictional businesses, furniture, signage, ambience |
| B5 | `track-b-city/B5-pilot-gameplay.md` | | vehicles, spawns, 3–5 activities, prologue, collectibles, chatter |
| B6 | `track-b-city/B6-pilot-review-and-expansion-plan.md` | **G3**, **G4** | scorecard passing all rules, playtest and stranger test, expansion report |
| B7 | `track-b-city/B7-expansion-loop.md` | | more districts, per district |
| B8 | `track-b-city/B8-local-culture-and-easter-eggs.md` | | city-wide easter eggs, collectible sets |
| B9 | `track-b-city/B9-story-campaign.md` | **G5** | story bible, missions, dialogue |
| B10 | `track-b-city/B10-release.md` | **G6** | polished, credited, deployed build |

## Gates
**GS** fun check (once, after the slice) · **G0** pilot area · **G1** geodata · **G2** landmarks, with a blind test · **G3** pilot playtest: category floors, fun gate, stranger test · **G4** expansion · **G5** story · **G6** release. Packets and pass rules: `foundations/04-gates-scorecards-budgets.md`.

## City run checklist (copy into STATUS.md when starting a city)

```
city: <id>
- [ ] B0 intake: citycompiler init, sources, frame suggestion → DECISIONS.md
- [ ] B1 scout (or known-city shortcut): districts, landmarks long list, culture seed, dossier, memory interview, scores, pilot proposal
- [ ] G0 pilot area + profile + vibe + vehicles chosen; frame frozen
- [ ] B2 geodata: fetch, build, qa, shots → G1
- [ ] B3 landmarks: ranking, tiers, references, cards, specs, gameplay-camera sheets, blind test → G2
- [ ] B4 identity: palette, styles, businesses, furniture, signage, ambience
- [ ] B5 gameplay: vehicles, spawns, activities, prologue, collectibles off the main routes, chatter
- [ ] B6 review: scorecard with category floors, playtest, stranger test → G3; expansion report → G4
- [ ] B7 expansion: district 1 … n
- [ ] B8 culture and easter eggs
- [ ] B9 story → G5
- [ ] B10 release → G6
```

## Ruhrside parity map

| Ruhrside feature | Where it's covered |
|---|---|
| A whole real town rebuilt from open state data and OSM | A1, B2, B7 |
| Walk, drive, sail, fly; parachute | A3, A4 (beyond walk, car and boat: optional capabilities) |
| Most buildings procedural, a few landmarks modelled from photos | A1.7/A1.8, A2.4, A8, B3 |
| Story Mode that opens the town step by step | A5.2, B5.4, B9 |
| Arcade Mode with ~40 activities and a daily challenge | A5.7, A6, B5, B7 |
| Open City with several start places | A5.7, B5.1, B7 |
| Night and rain | A2.8 |
| Car damage, neighbours that talk, doorbells you can ring | A3.4, A5.3, A5.9, B5.5 |
| Local number plates; invented people, shops and brands | B4 |
| German and English | A5.8 |
| Credits listing texture, model and character sources | A7.8, B10 |
| Desktop first, touch controls as an extra | A2.1 profiles, A3.2 |

## Working rules in one line each
Engine knows no city (R5). Frame frozen at G0 (R6). Every fact sourced (R2), every file licensed (R4), every position from a tool (R1). Small tasks, evidence, three strikes, gates are human. Fun before machinery.
