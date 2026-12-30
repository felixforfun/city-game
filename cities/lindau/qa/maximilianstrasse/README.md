# Maximilianstraße west stretch — reference comparison (before / after / current / furniture)

Direct-request visual comparison on one existing stretch of the built Lindau
slice: **Maximilianstraße, frame s 45–105** (roughly 60 m of the pedestrian /
shop block between Inselgraben–Zeppelinstraße and Vordere Metzgergasse, inside
chunk `c_-1_0`). No chunks, boxes, roads or terrain were added, and
`city.yaml` `frame.*` was not touched.

## Files

| File | What it is |
|---|---|
| `references.png` | Contact sheet of the 7 curated reference photos |
| `comparison.png` | Reference photo (left) / current pre-furniture build (centre) / with street furniture and GLB rendering fixes (right) for each of the 6 camera positions |
| `current-furniture.png` | Current vs furniture only, full width, with camera poses (includes the GLB rendering fixes listed below) |
| `before-after.png` | Previous before/after pass kept for history |
| `before/maximilian-0*.jpg`, `after/maximilian-0*.jpg`, `current/maximilian-0*.jpg`, `furniture/maximilian-0*.jpg` | Per-shot frames (1280×720 originals in `/tmp/opencode/shots` at capture time) |
| `shots.json` | Fixed camera positions/targets/FOV and seed/time used for both passes |
| `capture.mjs` | Headless capture through the debug API + CDP (see quirks below) |
| `make_sheets.py` | Builds the four sheets and per-shot JPEGs from the raw PNGs (`CAPTURE_DIR` overrides `/tmp/opencode/shots`) |
| `../../research/refs/maximilianstrasse/` | Curated reference photos + `metadata.json` + attribution (`reference_only`, CC BY-SA 4.0, ledger `asset_ref_maximilianstrasse_01..07`) |

## How the passes were produced

All passes use the same fixed shots, same `?seed=12345&time=day`, same
1280×720 viewport and the same debug camera (`window.__cam`, `__followCam.update`
pinned to a no-op, player avatar hidden).

```sh
# Vite dev server reachable from the Chrome sidecar (see PLAYBOOK_FEEDBACK)
npm --prefix engine run dev -- --host 172.19.0.29 --port 5173 --strictPort
# Sidecar Chrome CDP IP changes between runs; override CDP_URL when needed.
# From the repo root:
CAPTURE_DIR=/tmp/opencode/shots node cities/lindau/qa/maximilianstrasse/capture.mjs before
CAPTURE_DIR=/tmp/opencode/shots node cities/lindau/qa/maximilianstrasse/capture.mjs after
CAPTURE_DIR=/tmp/opencode/shots node cities/lindau/qa/maximilianstrasse/capture.mjs current
# With content/streetscape.json active; waits for authored prop groups to load:
CAPTURE_DIR=/tmp/opencode/shots node cities/lindau/qa/maximilianstrasse/capture.mjs furniture
CAPTURE_DIR=/tmp/opencode/shots pipeline/.venv/bin/python cities/lindau/qa/maximilianstrasse/make_sheets.py
```

The "before" frames were captured on the unmodified 49-chunk build (backed up
to `/tmp/opencode/lindau-build-before`). The "after" frames were captured on
the rebuilt 49-chunk slice (48.9 MB, QA errors 0 / warnings 40), which stays in
`cities/lindau/build/`. The "current" frames use the prior-pass city build
(`/tmp/opencode/lindau-build-current`, `337a358-2026-12-29`) before
`content/streetscape.json` existed; the "furniture" frames use
`cities/lindau/build` (`19d9940-2026-12-30`) rebuilt with that content and the
selected-GLB loading/material fixes (49 chunks, 36552 props, QA errors 0 /
warnings 40). The right-hand column therefore differs by
`content/streetscape.json` plus those GLB fixes, which also re-texture existing
selected-GLB props (bicycles, bins, planters).

## What changed between before and after (previous pass)

All changes are content/config only (`cities/lindau/content/`); no engine code
was edited.

1. **`identity.json`** (baked into buildings/chunks, so a full `box:slice`
   rebuild was required):
   - wall palette replaced with 12 sampled old-town colours (slate blue
     `#7f91b8`, mustard/ochre `#d9a94e`/`#e6c577`, apricot/salmon `#d98b62`,
     dusty rose `#d5a3a0`/`#c9796f`, cream/stone `#e9ddc2`/`#efe9dc`/`#cfae8d`,
     pale blue-grey `#a9b8c6`, sage `#b8bfae`, brick `#b56650`) and weights;
   - roof palette shifted to slate/grey + clay tones;
   - `styleMix` shifted from generic pastel/postwar/modern to
     `plaster_old_town` 0.60 + `gruenderzeit_stone` 0.22 (plus small villa,
     modern, postwar, brick remainders; glass office removed).
2. **`businesses.json`**: 5 new fictional shop signs on POIs along the stretch
   (existing fictional `Modehaus Schanzengasse` / `Wurschtbaron` for the two
   west-end POIs were kept):
   - `Alpenrose Trachten` (clothes, hanging shingle, `poi_osm_n11465367744`)
   - `Apotheke am Leuchtturm` (chemist, lit box, `poi_osm_n476091592`)
   - `Kaffeestube Seehas` (cafe, painted board, `poi_osm_n3664807592`)
   - `Inselbank Lindau` (bank, painted board, `poi_osm_n476091584`)
   - `Wohnkultur Insel` (interior_decoration, lit box, `poi_osm_n7931177475`)
3. **`liveliness.json`**: one new pedestrian hotspot
   `live_maximilianstrasse_west` at `[-151, 44]`, radius 34 m, crowd 6,
   ambience `square` (the existing `live_maximilianstrasse` sits at
   `[-21, -12]`, ~160 m east and did not cover this stretch).

## What changed for the current → furniture pass

`cities/lindau/content/streetscape.json` adds furniture on the same stretch,
keyed only to real mapped OSM POIs (no raw coordinates, R1):

- striped awnings (variants 2/3) on Cecil/Alpenrose, Boto Sushi, Raphael and
  BodenseeBank;
- planter trough at the Apotheke POI and tree-box planter at the bank POI;
- clothes display rail at the s.Oliver POI;
- advertising column at the mapped information point;
- A-board and wall menu case at Boto Sushi, labelled `Tageskarte`;
- `cafe_terraces.barriers: false` for this stretch.

The `current` captures use the prior-pass build `/tmp/opencode/lindau-build-current`
(`337a358-2026-12-29`, same palette/sign content but without `streetscape.json`
and before the selected-GLB rendering fixes). The `furniture` captures use
`cities/lindau/build` (`19d9940-2026-12-30`) with `content/streetscape.json`
active and the GLB material/loading fixes. The current → furniture difference
therefore includes both the new authored furniture and the GLB rendering
changes for existing selected props (bicycles, bins, planters).

The pipeline gained optional per-section `pois` allowlists so global facade
sections (`awnings`, `wall_lanterns`, `flower_boxes`, `hanging_baskets`) can
be scoped to chosen POIs without changing defaults. Selected GLB props now
keep their materials/texture maps, multi-material groups and shared-resource
disposal; prop models are preloaded concurrently before instance groups are
built. Capture waits for the authored prop group names because GLB parsing
can lag chunk loading on the software renderer. Between "current" and
"furniture" these GLB fixes also re-texture existing world props (bicycles,
bins, planters), not only the authored furniture.

## What the photos showed and what remains different

Reference photos (Panoramax 2024/2026, Mapillary 2017/2018) show:
dense ochre/mustard, apricot/salmon, slate-blue and cream plaster facades with
stone-base corner buildings, varied rooflines, fan-pattern cobble paving, wide
ground-floor shopfronts with awnings and projecting/hanging signs, trees in
planters, bike racks, benches, cafe umbrellas and many pedestrians.

The furniture pass adds selected striped awnings, planters, a clothes rail,
menu case, A-board and advertising column, and uses selected GLB models with
their texture maps. It still does not reproduce fan-pattern cobble paving /
paving banding in full, shopfront glazing divisions on every facade, uniform
upper-floor window rhythm, or all the street-side planting from the photos.
ER-005 open/closed awning states remain unimplemented; additional planter
types are generated procedurally when no selected GLB variant exists. See
`ENGINE_REQUESTS.md` for open items.

## References / licensing

Reference photos are **reference_only** (R4): CC BY-SA 4.0, curated to max
1024 px, metadata in `research/refs/maximilianstrasse/metadata.json` and
ledger entries `asset_ref_maximilianstrasse_01..07` in
`cities/lindau/ledger.json`. No photo pixels are used as textures or in-game
assets. Real brands, logos and persons visible in the photos are context only
and are not reproduced in-game (R3); all shop names in `businesses.json` are
invented. `streetscape.json` notes are descriptive only; selected GLB
and texture licences are recorded in `engine/assets/ledger.json` (selected
CC-BY 4.0 assets keep attribution there).
