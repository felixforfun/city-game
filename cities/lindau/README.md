# Lindau (Bodensee): city pack status and the steps that need network

Reference city (PLAYBOOK §City order). Pilot = the island (G0, human, 2026-12-24). Written offline, so everything below that needs Overpass/Nominatim/Geofabrik/geodaten.bayern.de is **not done yet** and must run on a machine with internet access (the homelab; the review sandbox could not reach those hosts).

## Done (offline, B0.1/B0.3/B0.4 partial)
- `city.yaml` written and schema-valid; G0 answers applied: desktop, `stylized_real`, vehicles on_foot + car + boat, locales de + en.
- Frame **proposal**: EPSG:25832, origin E 551500 / N 5266100 (legacy origin E 551462.5 / N 5266103.6 rounded), h0 395.0 (Bodensee ≈ 395.2 m; the legacy street level was 401.21 m). `frozen: false` until verified.
- Sources chosen per B0.3: Bavarian LoD2 + DGM1 (manual download), Geofabrik PBF for OSM (> 4 km²), Copernicus GLO-30 for the background ring.

## To do on a networked machine (in this order; exit code 3 = manual download needed)
Prerequisite: `osmium-tool` on PATH (`apt install osmium-tool`), a descriptive User-Agent with a contact address in `.env` (see pipeline/citycompiler/sources/osm_overpass.py).

1. `python -m citycompiler lindau scout --step resolve`  → `research/city-resolve.json`; check one candidate, admin level 8, name matches.
2. `python -m citycompiler lindau scout --step districts` → check that the island is a district; if not, set `districts.method: osm_place` (or `grid`). Then set `pilot.selection: {district: <id>}`.
3. **Slice box** (AS.0): `python -m citycompiler lindau box slice --around "Maximilianstraße, Lindau" --size 500`. It prints car-road km. The island is mostly footpaths/pedestrian streets; **if < 1 km, rerun with `--around "Landtorbrücke, Lindau" --size 700`** (road bridge + mainland stretch) and note the choice in DECISIONS.md.
4. `python -m citycompiler lindau fetch --area box:slice`
   - OSM: downloads the Geofabrik extract and clips it with osmium (first live run of this path: report problems in PLAYBOOK_FEEDBACK.md).
   - LoD2 + DGM1 are manual: download from https://geodaten.bayern.de/opengeodata/ the 2 km LoD2 tile(s) and 1 km DGM1 tile(s) that cover the box (UTM32 E 550–552 km, N 5266–5268 km around the proposed origin), into `cities/lindau/cache/manual/lod2_de_by/` and `.../dgm1_de_by/`. **Copy the exact attribution wording from the product page** into `city.yaml` `sources.*.params` (R4); then rerun `fetch` (it records sha256 + licence in `sources.lock.json`).
5. `python -m citycompiler lindau scout --step frame` (prints the suggested origin/h0 from real data); update `frame` if it differs materially, set `frozen: true`, add `G0 lindau <date>` to DECISIONS.md.
6. Regression (migration task M2/M3): needs the original LoD2 tile that contains the legacy corridor; expected 176 buildings, centroids within 0.05 m of `legacy/lindau-mvp/assets/lod2-buildings.json` after the frame transform.
7. `make city CITY=lindau AREA=box:slice` then continue with AS.1 in `playbook/track-a-engine/AS-vertical-slice.md`.

## Not decided yet
- Official gauge level for the Bodensee (water_bodies[].level_m): needs a source + a fact (B0.5).
- Memory interview: postponed by the human ("not right now").
