# B10 — Release

### B10.1 Content freeze  🟢
Done when: all hero districts at M3, the story complete, the release scorecard (`make scorecard CITY=<c> AREA=all-hero`) passing every rule in `foundations/04-gates-scorecards-budgets.md`, including the stranger test.

### B10.2 Performance pass  🟡
Do: `make bench CITY=<c>` from every spawn. Over budget → content levers first (prop density per district, a lower tier for far districts), then an Engine Request.

### B10.3 Loading screen and device notice  🟢
Do: loading screen with tips from verified facts and the download size; a notice that the game is made for computers and that touch controls work with the device held sideways (tablet wording if `profile: tablet`).

### B10.4 Credits and data licences  🟢
Do: `python tools/credits.py <c>`; check the OSM notice in the map corner, every state dataset with its exact attribution and the "modified" note, `build/LICENSE-DATA.txt` (ODbL), and the line that all people, shops and brands are invented.
Check: `make check` (ledger completeness).

### B10.5 Privacy  🟢
Default: no tracking; saves stay in the browser. Analytics only by a human decision (DECISIONS.md) plus a privacy page.

### B10.6 Build and deploy  🟢
Do: `make release CITY=<c>` → `dist/<c>/` (engine build, build data, content). Chunk files carry content hashes and long cache headers. Upload to the static host the human chose, after checking its per-file and total size limits. Optional: a service worker with Cache Storage for offline play and instant reloads (saves stay in localStorage; they are a few kilobytes).

### B10.7 Device smoke test  🟢 (human)
The first 10 minutes of the playtest script on each target device.

### B10.8 Gate G6  🟢
Packet: release scorecard, bench results, credits preview, smoke-test notes. Write `WAITING FOR GATE G6`. After: tag `<c>-v1.0`, complete `RETRO.md`, collect playbook improvements in `PLAYBOOK_FEEDBACK.md`.
