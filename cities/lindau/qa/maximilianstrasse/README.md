# Maximilianstraße west stretch — reference comparison (before / after)

Direct-request visual comparison on one existing stretch of the built Lindau
slice: **Maximilianstraße, frame s 45–105** (roughly 60 m of the pedestrian /
shop block between Inselgraben–Zeppelinstraße and Vordere Metzgergasse, inside
chunk `c_-1_0`). No chunks, boxes, roads or terrain were added, and
`city.yaml` `frame.*` was not touched.

## Files

| File | What it is |
|---|---|
| `references.png` | Contact sheet of the 7 curated reference photos |
| `comparison.png` | Reference photo (left) / before (centre) / after (right) for each of the 6 camera positions |
| `before-after.png` | Before/after only, full width, with camera poses |
| `before/maximilian-0*.jpg`, `after/maximilian-0*.jpg` | Per-shot frames (1280×720 originals in `/tmp/opencode/shots` at capture time) |
| `shots.json` | Fixed camera positions/targets/FOV and seed/time used for both passes |
| `capture.mjs` | Headless capture through the debug API + CDP (see quirks below) |
| `make_sheets.py` | Builds the three sheets and the per-shot JPEGs from the raw PNGs |
| `../../research/refs/maximilianstrasse/` | Curated reference photos + `metadata.json` + attribution (`reference_only`, CC BY-SA 4.0, ledger `asset_ref_maximilianstrasse_01..07`) |

## How the two passes were produced

Both passes use the same fixed shots, same `?seed=12345&time=day`, same
1280×720 viewport and the same debug camera (`window.__cam`, `__followCam.update`
pinned to a no-op, player avatar hidden).

```sh
# Vite dev server reachable from the Chrome sidecar (see PLAYBOOK_FEEDBACK)
npm --prefix engine run dev -- --host 172.19.0.29 --port 5173 --strictPort
# Sidecar Chrome CDP at 172.19.0.9:9222; from cities/lindau/qa/maximilianstrasse:
CAPTURE_DIR=/tmp/opencode/shots node capture.mjs before
# (content edits + rebuild box:slice)
CAPTURE_DIR=/tmp/opencode/shots node capture.mjs after
pipeline/.venv/bin/python make_sheets.py   # or .venv python from repo root
```

The "before" frames were captured on the unmodified 49-chunk build (backed up
to `/tmp/opencode/lindau-build-before`). The "after" frames were captured on
the rebuilt 49-chunk slice (48.9 MB, QA errors 0 / warnings 40), which stays in
`cities/lindau/build/`.

## What changed between before and after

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

## What the photos showed and what remains different

Reference photos (Panoramax 2024/2026, Mapillary 2017/2018) show:
dense ochre/mustard, apricot/salmon, slate-blue and cream plaster facades with
stone-base corner buildings, varied rooflines, fan-pattern cobble paving, wide
ground-floor shopfronts with awnings and projecting/hanging signs, trees in
planters, bike racks, benches, cafe umbrellas and many pedestrians.

The after pass closes the **colour/style and signage** gap, and adds some
foot traffic. It does not yet reproduce:
- fan-pattern cobble paving / paving banding (ground atlas is engine/asset-level);
- awnings, shopfront glazing divisions, planters/flower boxes, visible bike racks;
- varied roof forms (gable/hip/dormers) and window rhythm — the facade atlas
  still draws uniform rows.

Those gaps are recorded as `ENGINE_REQUESTS.md` ER-001; they cannot be reached
from city content files alone (R5).

## References / licensing

Reference photos are **reference_only** (R4): CC BY-SA 4.0, curated to max
1024 px, metadata in `research/refs/maximilianstrasse/metadata.json` and
ledger entries `asset_ref_maximilianstrasse_01..07` in
`cities/lindau/ledger.json`. No photo pixels are used as textures or in-game
assets. Real brands, logos and persons visible in the photos are context only
and are not reproduced in-game (R3); all shop names in `businesses.json` are
invented.
