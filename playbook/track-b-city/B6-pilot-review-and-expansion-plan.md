# B6 — Pilot review (G3) and expansion plan (G4)

Goal: prove the pilot reaches the 80-point scorecard, get the human's playtest verdict, and propose where to grow.

### B6.1 Measure  🟢
Do: `make probe CITY=<c>`, `make bench CITY=<c>`, all flow tests, then `make scorecard CITY=<c> AREA=pilot` → `qa/scorecard-<date>.md` with the [A] rows filled.

### B6.2 Fix loop  🟡
Do: blockers first (W2, T3, T4), then the biggest point gaps. Only content and configuration fixes (B2.4 table, content files) or Engine Requests. At most 2 loops; list what remains under "known gaps" in the scorecard.

### B6.3 Playtest packet  🟢
Do: copy `playbook/templates/playtest-and-feel-form.md` to `qa/playtest-<date>.md`; fill the route with real ids and direct URLs (`?city=<c>&spawn=…`, `?activity=…`, `?mission=…`) and the known gaps. Prepare the stranger-test kit from the same template (URL and controls card, nothing else) and ask the human who will play it.

### B6.4 Gate G3  🟢
Packet: scorecard, playtest file, sheets. Write `WAITING FOR GATE G3`.
After the playtest:
- The human fills the [H] rows and the fun gate; `python tools/scorecard.py <c> --area pilot --finalize` computes the total, category floors, blockers and verdict (pass rules in `foundations/04-gates-scorecards-budgets.md`). Pass → pilot district `maturity: M2`.
- Fun gate failed (F1 or F2) → the fix list starts with the playtester's single biggest problem; nothing else counts as progress until it's fixed and re-tested with a playtest.
- Feel-form results for walking or vehicles → one Engine Request "tuning" with the form attached (vehicle definitions are engine assets, R5); the engine builder applies them with the symptom tables (A3.5, A4) and re-runs the headless tests.
- Medal and difficulty feedback → content changes here.
- Fail → fix list in STATUS.md, back to B6.2.

### B6.5 Expansion candidates  🟢
Do: fill `RETRO.md` for B0–B6 with actual hours first (calibration). Then `python tools/effort.py <c> --candidates` → an estimate per remaining district.

### B6.6 Expansion report  🟡
Do: copy `playbook/templates/expansion-report.md` to `research/expansion-report.md`. Propose 2–3 plans, for example:
- **Compact core**: the adjacent districts with the best scores.
- **Follow the landscape**: districts that add new vehicles or affordances (water, hills, an airfield).
- **Landmarks first**: the districts with the most Tier A candidates.
Per plan: districts with proposed tiers, the archetypes or vehicles it needs (and the Track A tasks behind them), estimated agent hours and human minutes, risks. Propose city v1 targets (defaults in `foundations/04-gates-scorecards-budgets.md`, adjusted). Recommend one plan.

### B6.7 Gate G4  🟢
Write `WAITING FOR GATE G4`. After: set `tier` and `order` in `districts.json`, `targets` in `city.yaml`, add one B7 block per district to the STATUS checklist, DECISIONS.md entry.
