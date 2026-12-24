# A7 — QA harness

Goal: everything the scorecard needs is measurable by a command; screenshots go to humans as sheets, not as single files.

### A7.1 Content validator (extends A0.4)  🟡
Add archetype params validation, step-type params validation (A5.2 table), ledger completeness (every file under `engine/assets/**` and `cities/*/content/**` that is not JSON has a ledger entry), i18n coverage, fact verification rules, and "no real business names": business names must not equal any OSM `name` within the city or any entry in `tools/data/brands.txt` (a list of large brands, maintained by hand).

### A7.2 Spatial checks  🟡
`python tools/spatial_check.py <city>` loads the build (terrain, water, road graph, footprints, meta) and checks every activity's requirements (A6 vocabulary), every mission place and spawn (cars on drivable roads, boats on water ≥ 1.5 m deep, on-foot places not inside buildings or water), collectibles reachable on foot (path on footway/sidewalk graph), and landmark anchors inside their footprint. Output `qa/spatial-report.json`, non-zero exit on failures.

### A7.3 Physics probes  🟡
`make probe CITY=<c>`: in the browser (Playwright) or headless with the same collider builder, drop 500 seeded rays/spheres per hero km² and check ground hits within 0.2 m of terrain or a mesh; spawn every vehicle definition at every vehicle spawn and drive forward 5 s; check no NaN, no fall-through, no stuck-in-wall.

### A7.4 Shot sheets  🟡
`make shots CITY=<c> SET=<set>`: Playwright opens `?shot=<id>` for each shot in `qa/shots.json` with the set tag, waits for `SHOT_READY`, saves PNGs, then composes `qa/sheets/<set>.png` (grid with captions) and `qa/sheets/<set>.html`. If a shot has `ref` (ledger asset ids of reference photos), the HTML shows the photo beside the render. Standard sets: `pilot-aerial` (12 views at 120 m altitude around the area), `pilot-street` (8–12 street-level views at recognisable spots), `landmarks` (A8.3 gameplay-camera and 45° views), `landmarks-blind` (unlabelled, shuffled, for G2), `night-rain` (4 views). `python tools/shots.py <c> --generate pilot|district:<id>|box:<name>|cards|preview|landmarks` writes these standard sets into `qa/shots.json` (aerial ring, street views at the top landmarks and POIs, gameplay-camera landmark views per A8.3, activity start views) and a bench path into `qa/bench-path.json`.

### A7.5 Flow tests  🟡
For each mission and activity, an e2e test that starts it via URL (`?mission=` / `?activity=`), drives it with `window.__game` helpers (teleport to the next objective, force-complete physical sub-goals only where the archetype allows), and asserts the success path and the fail path. Generated from content files, so cities get flow tests for free.

### A7.6 Bench and budgets  🟡
`make bench CITY=<c> [PROFILE=desktop|tablet]` runs `?bench=1` on the bench path, writes `qa/bench-<profile>-<date>.json`, compares with the budget table (04), and prints pass/fail per metric. Every texture is created through the engine's texture registry, so the bench reports estimated GPU texture memory (WebGL does not expose real GPU memory); the crowd runs at the profile's density across every chunk loaded along the path. Once per new reference device: run it, record results and any budget calibration in DECISIONS.md.

### A7.7 Scorecard automation  🟢
`python tools/scorecard.py <city> --area pilot|district:<id>|all-hero` reads QA metrics, spatial report, probe and bench results, flow test results, landmark statuses and fact usage, fills the [A] rows of `templates/pilot-scorecard.md` into `qa/scorecard-<date>.md`, leaving [H] rows and the fun gate for the human. `--finalize` reads the completed file and computes the total, the category floors, the blockers and the fun-gate result (pass rules in 04).

### A7.8 Credits and attribution  🟢
`python tools/credits.py <city>` builds `content/credits.json` (rendered by the Credits menu) and `ATTRIBUTION.md` from `sources.lock.json`, the city ledger and the engine ledger: OSM notice, every state dataset with its exact attribution and "modified" note, every texture/model/sound/font with author and licence, plus a line that all people, shops and brands in the game are invented (as Ruhrside's credits state).

### A7.9 Helper tools for Track B  🟡
- `tools/shots.py <c> --generate …`: see A7.4.
- `tools/palette.py <c> --district <id>` or `--images <dir> --k 5`: k-means colour clusters (skipping sky-like and near-black pixels), output hex + share, pre-sorted into walls, roofs and trims by simple hue/brightness rules.
- `tools/names.py <c> --area <area>`: invented business names for shop and café POIs from `tools/data/name-patterns/<lang>.json` (category → patterns with slots for local nouns, adjectives, invented surnames), seeded per POI; writes a draft `content/businesses.json`.
- `tools/effort.py <c> --option <optN> | --candidates`: agent hours = 2 + 0.0015 × buildings + 0.4 × km² + 4 × Tier A + 1 × Tier B + 0.2 × Tier C + 1.5 × activities + 2 × missions + 0.2 × collectibles + 12 × new archetypes; human minutes = 30 × gates + 10 × Tier A + 15 × activities. Multiplied by the calibration factors in `RETRO.md` once they exist. `effort.py` is part of milestone MA0.

Done when (A7): on the fixture every command runs and the fixture scorecard reaches ≥ 80 automatically for the [A] rows.
