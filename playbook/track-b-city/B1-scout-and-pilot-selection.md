# B1 — Scout the city and choose the pilot area

Goal: a well-founded choice of a 0.5–2 km² pilot area for the human at gate G0. Requires MA0; the known-city shortcut below needs only B1.1.
Outputs: `districts.json`, `research/landmarks-longlist.json`, `research/dossier.md`, `content/facts.json`, `research/memories.md` and `memories.json`, `research/district-scores.json`, `research/district-map.png`, `research/pilot-options/opt{1,2,3}.geojson`, `research/pilot-proposal.md`.

### Known-city shortcut
If the human already knows which area should be the pilot (for example a home town, or Lindau's island), skip the three-option proposal: run B1.1, let the human name the area (a district id, or a polygon via `box`), and go straight to G0 with decisions only. Run B1.2–B1.5 afterwards; they must be done before B3 and B4 start.

### B1.1 Districts  🟢
Do: `python -m citycompiler <c> scout --step districts` → `districts.json` (all `tier: unassigned`, `maturity: M0`).
Check: `jq '.districts | length' districts.json` is between 3 and 40, and the tool reports ≥ 95 % city coverage. Otherwise (or if many districts are below 0.05 km²) set `districts.method: osm_place`, or `grid` with `grid_km: 1`, re-run, and note it in DECISIONS.md.

### B1.2 Landmark long list  🟢
Do: `python -m citycompiler <c> research landmarks --area city` → `research/landmarks-longlist.json`.
Check: `jq '.items | length'` > 0; every item has an `osm` or `wikidata` reference.

### B1.3 District metrics  🟢
Do: `python -m citycompiler <c> scout --step metrics`. Per district: area, buildings, road km by class, footway km, water km² with lake/river/harbour flags, relief (DEM max − min), railway km and stations, airfield, parks in ha, pedestrian-zone km, POI counts (tourism, historic, food and drink, shops, marketplace), landmark count and importance sum, 3D-data coverage.
Check: every district in `research/district-scores.json` has all metric fields.

### B1.4 Culture seed and dossier  🟡
Do:
1. `python -m citycompiler <c> research culture-seed` → `research/sources/*.md`.
2. Copy `playbook/templates/dossier.md` to `research/dossier.md` and fill it from those sources and the long list. Every real-world claim becomes a fact in `content/facts.json`. Quality A = official or primary source, B = Wikipedia or Wikivoyage with a citation, C = local media; forums and blogs never count. Cite facts as `[fact_x]` in the dossier. Paraphrase; never copy sentences.
3. Keep it to 2–3 pages and fill the "sensitive topics" section.
Check: `python tools/validate.py <c>` (it also checks that every `[fact_…]` in `research/*.md` exists).

### B1.5 Memory interview  🟢 (human)
Do: copy `playbook/templates/memory-interview.md` to `research/memories.md`, write `WAITING FOR HUMAN: memory interview (optional, recommended)` in STATUS.md, and continue with B1.6 meanwhile (re-run it when answers arrive).
When answered: fill the extraction table at the end of `memories.md` and write `research/memories.json` (`{"places": [{"name", "osm", "district", "weight"}], "nogo": [...]}`). Resolve each name with `python -m citycompiler <c> research find "<name>"`; if it's unclear which result the human meant, ask.

### B1.6 Score and map  🟢
Do: `python -m citycompiler <c> scout --step score`, then `--step map`. Default weights (`scout.weights` in city.yaml overrides them):

| Component | Weight | Computed from |
|---|---|---|
| identity | 30 | sum of landmark importance in the district, normalised to the best district |
| affordances | 25 | water 0.30, relief ≥ 30 m 0.20, harbour or marina 0.15, railway 0.10, park ≥ 2 ha 0.10, pedestrian zone 0.10, airfield 0.05 (capped at 1) |
| culture | 15 | food/drink + tourism + marketplace POIs per km², normalised |
| distinct | 10 | share of buildings tagged historic/heritage or inside an old-town area, normalised |
| data | 10 | 3D-building coverage × DEM quality (1 m = 1.0, 30 m = 0.3) |
| cost | 10 | 1 − building count normalised (smaller is cheaper) |
| memory bonus | +10 | weighted mentions in `memories.json` |
| start bonus | +5 | contains the human's start point |

### B1.7 Pilot options  🟡
Do:
1. `python -m citycompiler <c> scout --step options` writes three polygons with stats:
   - **opt1 "best overall"**: the top-scoring district. Larger than 2 km² → clipped to an 800 m circle around its landmark cluster centre (weighted centroid of its top 10 candidates). Smaller than 0.5 km² → merged with its best-scoring neighbour.
   - **opt2 "best playground"**: the district with the highest affordances component, same size rules.
   - **opt3 "your place"**: a 600–800 m circle around the top memory place or the start point; without either, the second-best district.
2. Copy `playbook/templates/pilot-proposal.md` to `research/pilot-proposal.md`. Per option: stats, top 8 landmark candidates, vehicles it supports, 3–5 activity ideas (an archetype from A6's selection table plus a local reskin backed by a fact or memory), a one-line story seed, risks (manual downloads, few car roads, unknown water levels), effort from `python tools/effort.py <c> --option optN`. Recommend one option in two sentences.
Check: validate; three geojson files exist; areas within 0.5–2 km² (circle options may be smaller at coasts).

### B1.8 Optional preview  🟢 (needs MA1)
Do: `make city CITY=<c> AREA=preview:opt1` (L1 only, no landmarks), likewise opt2 and opt3, then `python tools/shots.py <c> --generate preview` and `make shots CITY=<c> SET=preview` → images for the G0 packet.

### B1.9 Gate G0  🟢
Packet: dossier, district map and scores, pilot proposal, memories (if answered), previews (if built). Write the decisions needed as a checklist in STATUS.md: option or own polygon; profile (desktop/tablet); locales; art style (`stylized_real` default or `lowpoly`); pilot vehicles; no-go places. Write `WAITING FOR GATE G0` and stop.
Gate-independent while waiting: `python -m citycompiler <c> fetch --area all --only osm`; Track A tasks.
After G0: set `pilot.selection`, `profile`, `locales`, `art.style`, `gameplay.vehicles`, `frame.frozen: true`; set the pilot district(s) to `tier: hero`; DECISIONS.md entry `G0 <c> <date>: …`; commit.
