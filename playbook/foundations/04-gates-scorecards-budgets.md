# 04 — Gates, the 80 % scorecard, the fun gate, maturity levels, budgets

## District maturity levels
| Level | Name | Meaning |
|---|---|---|
| M0 | Scouted | metrics and score exist (B1) |
| M1 | Preview | L1 geometry only, free-fly camera (optional B1.8) |
| M2 | **Pilot-80** | scorecard passes every pass rule below, including the fun gate (B6). The pilot district ends here. |
| M3 | Built | world + identity + ≥ 3 activities + collectibles + spawn + part of the story (B7) |
| M4 | Polished | all planned content, audio, performance and QA pass (B10) |

City v1 release target (adjust at G4): 5–10 km² playable, 15–25 Tier A/B landmarks, 8–15 activities, 6–10 story missions, 30–50 discoverables, at least 2 vehicle types plus on foot. Ruhrside-scale is 40+ activities, mostly parameter variants of a smaller set of archetypes.

## The pilot scorecard (100 points)
"Built to 80 %" means: the world is essentially complete, the identity is recognisable, and the gameplay is a representative sample that is already fun. Gameplay carries the most weight on purpose: an accurate city that isn't enjoyable has failed. `tools/scorecard.py` fills the [A] items; the human fills the [H] items and the fun gate at G3. Copy `templates/pilot-scorecard.md` for each review.

| # | Item | Pts | How measured |
|---|---|---|---|
| **World** | | **25** | |
| W1 | Buildings in the hero area rendered for ≥ 97 % of OSM/LoD2 footprints | 4 | [A] `building_coverage` |
| W2 | **Blocker**: no terrain holes or spikes; roads never below terrain; no steps at junctions or bridge ends | 5 | [A] `make probe`, `ramp_steps` = 0, `layer_merges` = 0 |
| W3 | ≥ 98 % of car-accessible ways emitted; largest graph component ≥ 95 % | 4 | [A] `road_emitted`, `graph_lcc` |
| W4 | Water at the right level, plausible shoreline, boat depth where expected | 3 | [A] `water_depth_ok` ≥ 0.8 + [H] |
| W5 | OSM trees placed; parks and forests populated | 2 | [A] |
| W6 | Bridges, piers, railways present and plausible | 3 | [H] |
| W7 | Edges: surrounding and background tiers, horizon, soft boundary | 4 | [H] |
| **Identity** | | **20** | |
| I1 | ≥ 80 % of Tier A landmarks built, approved at G2 and recognised in the blind test | 8 | [A] statuses + [H] |
| I2 | ≥ 80 % of Tier B landmarks built | 3 | [A] |
| I3 | Facades, palette and roofs read as "this town" at street level | 4 | [H] 👁 |
| I4 | Street furniture, street-name signs, place-name sign, local plates present | 2 | [A] + [H] |
| I5 | ≥ 10 verified local references used in content | 3 | [A] facts with `used_in` |
| **Play** | | **35** | |
| P1 | Walking feels good | 4 | [H] feel form |
| P2 | Driving (and the other pilot vehicles) still fun after 10 minutes; headless vehicle tests green | 7 | [H] + [A] |
| P3 | ≥ 3 activities completable start to finish, medals reachable | 8 | [A] flow tests + [H] playtest |
| P4 | Prologue + 1 mission completable | 4 | [A] flow test + [H] |
| P5 | Map, minimap, GPS, discoveries, collectibles, save/load work | 3 | [A] e2e |
| P6 | Activities worth replaying: one was replayed unprompted, or replay rated ≥ 4/5 | 4 | [H] |
| P7 | Things to discover without being directed: ≥ 3 found off the objective paths | 3 | [H] |
| P8 | The town feels alive: people, sounds, chatter, small motion | 2 | [H] |
| **Tech** | | **20** | |
| T1 | Performance budget met for the profile, crowds at target density | 6 | [A] `make bench` |
| T2 | Download size and time to play within budget | 3 | [A] bench |
| T3 | **Blocker**: 0 console errors in the 10-minute bench run; 0 fall-throughs in the probe run | 5 | [A] |
| T4 | **Blocker**: `make check` green; content validated; ledgers complete; credits generated | 6 | [A] |

**Pass rules** (all must hold):
1. Total ≥ 80.
2. Every category reaches 70 % of its maximum: World ≥ 17.5, Identity ≥ 14, Play ≥ 24.5, Tech ≥ 14. A strong category cannot buy the pass for a weak one.
3. Blockers W2, T3 and T4 at full points.
4. **Fun gate** (pass/fail, never points):
   - **F1**: after the 30-minute playtest script, the human wants to keep playing.
   - **F2, stranger test**: someone who has never seen the project plays for 20 minutes with only the URL and the controls card, finds things to do without help, and wants to continue. Required at G3 and G6. The human may waive it once in DECISIONS.md with a reason; it is then required at the next gate.

Partial points are allowed within an item (e.g. I1 with 60 % of Tier A built = 4.8 of 8).

## Gates
Each gate has a packet (files the agent prepares) and a decision recorded in `DECISIONS.md` as `G<n> <city> <date>: <decision>`.

| Gate | Packet | Decision options |
|---|---|---|
| **GS Fun check** (once, first city) | `track-a-engine/AS-vertical-slice.md` §AS.5 | continue / continue with changes / rethink |
| **G0 Pilot selection** | `research/dossier.md`, `research/district-map.png`, `research/district-scores.json`, `research/pilot-proposal.md`, `research/memories.md` (known-city shortcut: decisions only) | choose option 1/2/3 or name the area; confirm profile (desktop/tablet), locales, art direction, pilot vehicles; freeze the frame |
| **G1 Geodata** | `qa/geodata-report.md`, `qa/plots/*`, `qa/sheets/pilot-aerial.png`, `qa/sheets/pilot-street.png`, bench snapshot | approve / list fixes (configuration changes or Engine Requests) |
| **G2 Landmarks** | ranked table from `content/landmarks.json`; Tier A sheets from gameplay cameras beside reference photos; the blind test sheet (unlabelled street-level views, shuffled) | approve tiers; approve or reject each Tier A model (at most 2 more rounds each). A Tier A model counts only if it was recognised on the blind sheet, ideally by a local, otherwise by the human |
| **G3 Pilot playtest** | `qa/scorecard-<date>.md` (auto part filled), `qa/playtest-<date>.md` (script, feel form, fun questions, stranger-test notes), known-gaps list | pass / fix list (agent fixes and re-scores) |
| **G4 Expansion** | `research/expansion-report.md` | choose a plan; set the tier per district; set the city v1 targets |
| **G5 Story** | `content/story/bible.md`, chapter map, mission list | approve / edit |
| **G6 Release** | release checklist (B10), final scorecard including F2, credits preview | publish / hold |

## Performance budgets (defaults; calibrate on your own devices in A7.6)

| Metric | desktop profile | tablet profile |
|---|---|---|
| Reference device | laptop with Apple M1/M2 or a mid-range discrete GPU, 1080p (record yours in DECISIONS.md) | recent iPad (M-series) in Safari |
| Frame time | p50 ≤ 16.7 ms, p95 ≤ 25 ms | p50 ≤ 16.7 ms, p95 ≤ 33 ms |
| Draw calls (typical view) | ≤ 600 | ≤ 250 |
| Triangles in view | ≤ 3 M | ≤ 1.2 M |
| Estimated GPU textures | ≤ 512 MB | ≤ 300 MB |
| JS heap | ≤ 1.5 GB | ≤ 700 MB |
| Pilot download | ≤ 150 MB | ≤ 80 MB |
| Time to play (100 Mbit/s, warm CDN) | ≤ 25 s | ≤ 20 s |

Browsers don't expose GPU memory to WebGL. "Estimated GPU textures" is the sum over all live textures of width × height × bytes per texel (× 4/3 with mipmaps), tracked by the engine's texture registry (A7.6). The bench runs the crowd at the profile's target density across every chunk loaded along the bench path, not a fixed number of pedestrians.

Ruhrside targets computers and loads a few hundred MB; it shows a notice on phones and tablets. Our default profile is `desktop` with working touch controls; choose `tablet` at G0 if an iPad must be a first-class target.
