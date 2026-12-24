# B0 — Intake

Goal: a valid `cities/<c>/city.yaml` with data sources and a proposed coordinate frame. Requires A0, A1.1–A1.3 and A1.15; for the first city this runs before the vertical slice, the rest of MA0 is needed from B1.2 on.
Ask the human once and record the answers in STATUS.md: city name, country (ISO two letters), region (Germany: state code such as BY, NW, HE), optionally favourite neighbourhoods, a start point, the maximum pilot size, device profile, languages.

### B0.1 Create the city pack  🟢
Do: `python -m citycompiler init <c> --name "<Name>" --country <CC> --region <RR>`. In `city.yaml` set `locales` = [local language, "en"] (local first), `profile: desktop` unless the human asked for tablet, `seed` = today as a YYYYMMDD integer.
Check: `python tools/validate.py <c>` passes (frame values stay placeholders until B0.4).

### B0.2 Resolve the city  🟢
Do: `python -m citycompiler <c> scout --step resolve`, then `jq '.candidates[] | {name, osm, admin_level, wikidata}' research/city-resolve.json`.
Check: exactly one candidate is selected, its name matches, its admin level is plausible (Germany: 6 for county-free cities, 8 for municipalities). Several plausible candidates: list them in STATUS.md as a question for the human and stop this task.

### B0.3 Choose source adapters  🟢
Do (decision tree in `foundations/03-data-sources.md`):
- `sources.osm.method`: `overpass` if the city's bounding box is at most 4 km², otherwise `pbf`.
- Germany, by region: BY → `lod2_de_by` + `dgm1_de_by`; NW → `lod2_de_nw` + `dgm1_de_nw`; HE → `lod2_de_he` + `dgm1_de_he` (manual downloads); any other state → `lod2_manual` + `dem_manual`, plus an Engine Request "source adapter for <state>" (manual mode works meanwhile).
- Elsewhere: an open LoD2 source from the awesome-citygml list → `lod2_manual` + Engine Request; otherwise `buildings: osm_overture`. Terrain: a national DTM adapter if one exists, else `copernicus_glo30`.
- `terrain_background: copernicus_glo30` when the 2.5 km ring crosses a border or coast, or the main DEM coverage ends.
Check: validate.

### B0.4 Propose the frame  🟢
Do: `python -m citycompiler <c> scout --step frame`; copy the suggested `origin_e`, `origin_n`, `h0` into `city.yaml`. `crs` = the 3D data's CRS (Germany EPSG:25832; EPSG:25833 for BE, BB, SN, MV). `chunk_size_m: 250`, `frozen: false`. Add a DECISIONS.md entry `frame proposal <c>` with the values and the reason.
Check: validate; origins are multiples of 100.

### B0.5 Water bodies  🟢
Do: `python -m citycompiler <c> scout --step water` lists named water polygons over 1 ha. For each lake or river that matters add a `water_bodies` entry. Level: an official gauge mean as a fact in `content/facts.json` (quality A) with `level_source: "gauge:<fact_id>"`; if none is found, `level_m: null` and `level_source: "dem_median"`.
Check: validate.

Done when: `city.yaml` validates, DECISIONS.md holds the frame proposal, STATUS.md lists B1.1 next.
