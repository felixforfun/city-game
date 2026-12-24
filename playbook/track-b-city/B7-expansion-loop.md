# B7 — Expansion loop (repeat per district, in G4 order)

### B7.1 Area  🟢
Do: confirm the district's `tier` in `districts.json` (hero, surrounding or background). Hero districts go through B7.2–B7.5; surrounding and background districts only need B7.6.

### B7.2 Geodata  🟢
Do: `make city CITY=<c> AREA=district:<id>`. QA thresholds as in B2.3, plus the seam checks in the QA report (roads continuous across the boundary, no duplicate buildings, terrain continuous with built neighbours). Fixes per B2.4.

### B7.3 Landmarks  🟡
Do: B3.1–B3.7 scoped to the district (`--area district:<id>`). Tier A sheets go to the human asynchronously (`status: pending_review`); keep working meanwhile.

### B7.4 Identity  🟡
Do: B4.1–B4.4 for the district. A new palette and style mix if the district looks different (for example a Gründerzeit quarter next to an old town).

### B7.5 Content  🟡
Do: 2–5 activities (not the same archetype as a neighbouring district unless the reskin is clearly different), one spawn, 5–15 collectibles (extend city-wide sets where it fits), 15 chatter and 8 doorbell lines, discovery content for all its landmarks.

### B7.6 Surrounding and background tiers  🟢
Do, once per expansion round: `make city CITY=<c> AREA=all` builds every district at its tier, so the whole town shows on the horizon.

### B7.7 District done (M3)  🟢
Done when: world QA at target; ≥ 3 activities pass flow tests; spawn valid; ≥ 80 % of Tier A/B landmarks modelled; `make bench CITY=<c>` within budget with the new district loaded. Then set `maturity: M3`, add actual hours to `RETRO.md`, re-run `python tools/effort.py <c> --candidates`.
Stop and tell the human if: the bench is over budget (Engine Request for streaming/LOD, or a lower tier for a district), or three districts in a row took more than twice their estimate.
