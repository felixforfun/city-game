# PLAYBOOK FEEDBACK

Concerns or suggested improvements to `playbook/` go here (one entry per concern).

## 2026-12-24 A1.4: rasterio is not installable here (musl)
- The card says "mosaic DEM tiles (rasterio.merge), reproject". rasterio has no musl wheels in this container, so terrain_raw implements mosaicking, bilinear reprojection/sampling, nodata fill and Gaussian smoothing with numpy + pyproj + shapely (`process/terrain_raw.py`). The array-based merge only handles axis-aligned same-CRS GeoTIFF tiles (what our sources produce); a general rasterio.merge replacement would be needed for rotated/swath DEMs.

## 2026-12-24 A1.2 parser: pyosmium is not installable here (musl)
- The card says "one parser (pyosmium) produces typed layers", but this environment (Alpine/musl) gets no pyosmium wheel — PyPI only ships a source tarball that needs libosmium. The typed-layer parser is implemented on stdlib `ElementTree` (`sources/osm_parse.py`) and is shared by `.osm` files and Overpass XML output; `sources/adapters.py::read_pbf` uses pyosmium for `.pbf` when it is installed. Fixture-count check runs on the XML path and is green here.

## 2026-12-24 R15 ("one task per session") conflicts with the loop

- The loop says "Continue with the next task. Stop at gates.", but R15 says end the session after one task card. Following R15 literally makes the agent stop after every A0 task, which reads as unnecessary checkpoints.
- Human instruction (2026-12-24): keep working task after task in one session until a gate, a needed decision or a blocker. Suggestion: drop R15 or reword it to "one task at a time" (the loop already says that).

