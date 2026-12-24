# 06 — Assessment of the WIP repo `lindau-mvp` and migration

## Verdict: keep the knowledge, not the shape
The prototype is a careful, **fidelity-first** reconstruction of a 230 m stretch of Maximilianstraße: measured LoD2 buildings, DGM1 terrain, OSM context, around 2,400 geometric window recesses, PBR textures, iPad-tuned batching. Ruhrside works the other way round: **breadth-first** (the whole town, mostly procedural buildings, a small number of photo-modelled landmarks, dozens of activities). Continuing to grow `main-three.js` would produce a beautiful street, not a game.

So: start a new monorepo with the architecture in `01-architecture.md`, move the prototype to `legacy/lindau-mvp/`, and port its proven pieces with tests. The Maximilianstraße scene becomes the first regression target for the new pipeline.

## What is worth keeping

| Legacy file | What to keep | Destination |
|---|---|---|
| `scripts/geoframe.py` | the idea of one shared frame for all converters; pyproj usage | `pipeline/citycompiler/frame.py` (north-aligned, origin and h0 from city.yaml) |
| `scripts/import_lod2_citygml.py` | namespace-agnostic `lname()`, `posList`/`pos` parsing with `srsDimension`, Newell normal, the winding fix (CityGML promises outward rings; the Bavarian tile didn't deliver) | `sources/lod2_citygml.py` + `process/buildings_citygml.py` |
| `scripts/import_dgm1_geotiff.py` | rasterio sampling, nodata handling, sharing the LoD2 vertical reference | `sources/dem_geotiff.py` + `process/terrain_raw.py` |
| `scripts/fetch_public_data.py` | Overpass endpoint fallback list and User-Agent; Commons licence manifest per photo | `sources/osm_overpass.py`, `research/refs.py` |
| `scripts/validate_import.py` | top-down LoD2-vs-OSM alignment plot | `qa/plots.py` |
| `scripts/fetch_binary_assets.py` | rebuilding binaries from authoritative CC0 sources instead of committing them | `engine/assets` fetch script |
| `src/main-three.js` | renderer settings (ACES, sRGB, PCF soft shadows), device quality downgrade, touch joystick + right-half look, merged box batching | `core/app`, `world/batch.ts`, `player/input-touch.ts` |
| `src/streetlife.js` | merged-geometry batches, one canvas atlas for all sign faces (one draw call), POI-to-wall matching, "skip rather than force-place" | `world/props`, `world/signs`, B4 |
| `bench-stats.js` | frame-cadence overlay | `debug/bench-overlay.ts` |
| window interior atlas | 8-variant atlas idea | facade style atlas (A2.4) |
| Lindau look | palette, white globe lamps, slat benches, geranium boxes, granite plinths | `cities/lindau/content/identity.json` (B4) |

The data-provenance discipline (licence manifest, "no invented content") becomes AGENTS.md R1–R4.

## What blocks scaling

| Issue | Where | Why it matters |
|---|---|---|
| Frame rotated to the street axis (70.61°) | `geoframe.py` | window heuristics and filters assume one street direction; districts can't be added consistently |
| Vertical datum = median of whatever tile is loaded | `import_lod2_citygml.py`, `import_dgm1_geotiff.py` | adding data shifts every height; must be a fixed `h0` |
| Hard-coded bounding boxes and corridor filters (`abs(cx)>60 or abs(cz)>150`, fixed −60…60 / −150…150 terrain grid) | importers, `fetch_public_data.py` | one street only |
| Triangle fans, interior rings ignored | `import_lod2_citygml.py` | wrong roofs and courtyards on concave polygons |
| Float arrays in JSON (~600 KB for 176 buildings, ≈3.4 KB each) | `assets/*.json` | a town with tens of thousands of buildings would be over 100 MB of JSON; needs chunked, compressed GLB |
| One 667-line module doing everything; window placement tied to `alongZ/alongX` relative to the street frame; camera clamped to the corridor | `main-three.js` | can't host vehicles, missions, streaming |
| No bundler or tests (CDN import map) | `index-three.html` | Rapier WASM, TypeScript and test tooling need a build step |
| Real shop names on signs | `streetlife.js` | fine for a private demo; for publishing, use invented names like Ruhrside (R3) |
| Frozen Babylon.js build | `index.html`, `src/main.js` | dead weight; archive |
| Per-window boxes everywhere | `addLoD2Windows` | fine for one hero street; city-wide windows must come from the facade shader. Geometric recesses can return later as a hero-street detail pass. |

## Migration task cards (run after A0, alongside A1)

### M1 Archive the prototype  🟢
Copy the repo into `legacy/lindau-mvp/` unchanged. Add `legacy/README.md`: read-only, why it exists, what was ported (fill in as M2–M4 progress). Check: `git status` shows only additions under `legacy/`.

### M2 Port importers with regression tests  🟡
Inputs: legacy scripts above; A1.1, A1.3, A1.7 task cards.
Do: implement the new adapters (they live in `pipeline/` as A1 tasks); add `pipeline/tests/test_legacy_regression.py` which (1) converts the legacy corridor polygon (legacy frame → UTM via the legacy formulas → new frame) and (2) asserts the new pipeline finds the same 176 LoD2 buildings in it, with footprint centroids within 0.05 m of the legacy positions (after transform) and heights within 0.05 m (after the h0 difference). Needs the original LoD2 tile in `cities/lindau/cache/manual/lod2_de_by/`.
Done when: test green; differences documented in `legacy/README.md`.

### M3 Rebuild Maximilianstraße through the new pipeline  🟡 👁
Done inside the vertical slice (AS.1) when the slice box contains the legacy corridor; then skip the separate box below.
Add a named box `maxstrasse` under `boxes` in `cities/lindau/city.yaml` (300 m × 150 m around the old corridor, computed by a small tool from the legacy corridor polygon, `src: "tool:legacy_corridor"`) → `make city CITY=lindau AREA=box:maxstrasse`. Port the legacy camera start position to `qa/shots.json` (`shot_legacy_start`) and render it. Put old and new screenshots side by side in `qa/sheets/legacy-vs-new.png` for the human.

### M4 Port the look  🟡
Move palette, furniture styles and sign-atlas approach into Lindau's identity content (B4) and engine catalog items (generic ids, Lindau variants). No Lindau names in engine code (R5).

### M5 Retire  🟢
After G1 for Lindau's pilot: mark `legacy/` as superseded in README; stop maintaining it.
