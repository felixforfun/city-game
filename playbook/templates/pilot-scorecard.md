# Pilot scorecard — <city> — <date>

[A] rows: filled by `tools/scorecard.py`. [H] rows and the fun gate: filled by the human at G3. Then `tools/scorecard.py <c> --area pilot --finalize` computes totals, floors and the verdict. Definitions: `foundations/04-gates-scorecards-budgets.md`.

| # | Item | Max | A/H | Measured | Score | Evidence |
|---|---|---|---|---|---|---|
| W1 | building coverage ≥ 97 % | 4 | A | | | qa/geodata-metrics.json |
| W2 | **blocker**: no holes/spikes; roads above terrain; no steps (`ramp_steps`, `layer_merges` = 0) | 5 | A | | | probe report, metrics |
| W3 | roads emitted ≥ 98 %, graph component ≥ 95 % | 4 | A | | | |
| W4 | water level, shoreline, boat depth | 3 | A+H | | | |
| W5 | trees and parks populated | 2 | A | | | |
| W6 | bridges, piers, railways | 3 | H | | | sheets |
| W7 | edges, horizon, soft boundary | 4 | H | | | sheets |
| | **World** | **25** | | | | floor 17.5 |
| I1 | ≥ 80 % Tier A built, approved, recognised in the blind test | 8 | A+H | | | landmarks.json, blind key |
| I2 | ≥ 80 % Tier B built | 3 | A | | | |
| I3 | facades, palette, roofs read as this town at street level | 4 | H | | | pilot-street sheet |
| I4 | furniture, street signs, place sign, plates | 2 | A+H | | | |
| I5 | ≥ 10 verified local references used | 3 | A | | | facts.json |
| | **Identity** | **20** | | | | floor 14 |
| P1 | walking feels good | 4 | H | | | feel form |
| P2 | driving still fun after 10 min (+ headless tests green) | 7 | A+H | | | |
| P3 | ≥ 3 activities completable, medals reachable | 8 | A+H | | | flow tests |
| P4 | prologue + 1 mission completable | 4 | A+H | | | |
| P5 | map, minimap, GPS, discoveries, saves | 3 | A | | | e2e |
| P6 | activities worth replaying | 4 | H | | | playtest |
| P7 | ≥ 3 discoveries found off the objective paths | 3 | H | | | playtest |
| P8 | the town feels alive | 2 | H | | | playtest |
| | **Play** | **35** | | | | floor 24.5 |
| T1 | performance budget, crowds at target density | 6 | A | | | bench JSON |
| T2 | download size and time to play | 3 | A | | | |
| T3 | **blocker**: 0 console errors, 0 fall-throughs | 5 | A | | | |
| T4 | **blocker**: make check, validation, ledgers, credits | 6 | A | | | |
| | **Tech** | **20** | | | | floor 14 |
| | **Total** | **100** | | | | ≥ 80 |

Category floors: World ☐ · Identity ☐ · Play ☐ · Tech ☐
Blockers at full points: W2 ☐ · T3 ☐ · T4 ☐
Fun gate: F1 the human wants to keep playing ☐ · F2 stranger test ☐ (or waived: DECISIONS.md entry …)
**Pass** (total, all floors, all blockers, fun gate): ☐

## Known gaps
## Human notes
