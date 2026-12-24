# Fixture city

Synthetic offline city pack (A0.7). Content files are copied unchanged from
`playbook/examples/_fixture/`; the manual source files under `cache/manual/`
are authored here and committed so a fresh clone can build and test offline.
All facts are synthetic and say so (AGENTS.md R2).

Frame: EPSG:25832, origin E 500000 / N 5300000, h0 100 m. Positions in this
file are frame metres: x = east, z = −north; area x 0…600, z −600…0.

## Manual sources (`cache/manual/`)

| File | What |
|---|---|
| `osm/fixture.osm` | the OSM extract below (186 nodes, 34 ways, 3 relations); street crossings and the bridge ends are shared OSM junction nodes |
| `dem/fixture_dem.tif` | 1 m DEM, 601 × 601 float32 samples, EPSG:25832, row 0 = north edge (northing N0+600 ↔ frame z = −600); regenerate with `python tools/make_fixture_dem.py` |
| `lod2/fixture_lod2.gml` | 3 LoD2 buildings (see below) |

## Expected counts (what tests should assert)

Terrain (DEM):
- base height 100 m; gentle 12 m hill centred at (480, −470) → max 112 m
- river valley along x 510…525 (centre x 517.5), bed ≈ 92 m at the centre
- pond area flat at H = 102 m (frame y = 2), centre (360, −400), radius ~41 m flat

Roads and paths (ways):
- 4 streets: `w/200100` primary (`lanes=2`, along z = −300, x 0…600), `w/200101`
  and `w/200102` residential along x = 150 / x = 450, `w/200103` residential
  along z = −150
- 1 bridge deck `w/200110` (primary, `bridge=yes`, `layer=1`) spanning the river
  at z = −300 (overlay on the same alignment as `w/200100`)
- 2 footways: `w/200200` (z = −310, x 100…400) and `w/200210` riverside
  (x = 527.5, z −250…−350, passes under the bridge)
- 2 park paths: `w/200201`, `w/200202`
- 1 pedestrian square: `w/200020` (highway=pedestrian, area=yes), x 215…285, z −195…−265

Water:
- pond `w/200040`: 16-gon, radius 40 m, centred (360, −400), `natural=water`
- river `w/200041`: 15 m wide bank-to-bank (x 510…525, z 0…−600), `natural=water`
  + `waterway=riverbank`
- pier `w/200010`: (360, −360) → (360, −378), `man_made=pier`

Green and furniture:
- 1 park `w/200050` (x 40…140, z −450…−550) with the 2 paths above
- 20 trees: node ids 1000155…1000174, `natural=tree` (12 in the park, 8 elsewhere)
- 1 tree row: `w/200090` (`natural=tree_row`, 6 nodes along z = −290)
- 2 benches: nodes 100020 (park), 100021 (near the square)

Buildings: 12 `building=yes` ways + 1 `building:part`:
- `w/200030` tower, 10 × 10 m centred (235, −210), height 32, roof:shape pyramidal
- `w/200031` bakery, x 172…188 / z −142…−130, 2 levels, gabled
- `w/200032` café, x 224…240 / z −170…−158, 2 levels, hipped
- `w/200033`, `w/200034`, `w/200035`, `w/200036`, `w/200037`, `w/200038`,
  `w/200039`, `w/200080` along the western residential blocks
- `w/200081` with `building:part` `w/200082` (height 18) at x 20…60, z −360…−380
- roof mix: 5 gabled, 3 hipped, 3 flat + 1 pyramidal (tower) + 1 flat building:part

POIs, entrances, transport:
- 5 shops: nodes 100001 (bakery), 100002 (café), 100010, 100011, 100012
- 1 fountain: node 100003 (260, −240)
- 2 entrances: nodes 100007 (180, −142), 100008 (232, −158)
- 1 parking lot: `w/200070` (x 455…505, z −200…−240)
- 1 short railway `w/200060` (z = −500, x 180…480) with platform `w/200061`
  (x 260…340, z −504…−502)

Administration:
- `r/300000` city boundary, admin_level 8, whole square
- `r/300001` district `oldtown` (admin_level 10, x 0…300)
- `r/300002` district `harbour` (admin_level 10, x 300…600)

LoD2 CityGML (`cache/manual/lod2/fixture_lod2.gml`), 24 polygons total, each
wrapped in its semantic surface element (`bldg:GroundSurface` / `WallSurface`
/ `RoofSurface`, classified by geometry — no horizontal projection → wall):
- `FIXTURE_LOD2_0001` — tower `w/200030`, flat massing roof at 32 m (the
  pyramidal roof comes from the landmark kit spec); replaced by the
  landmark kit in the build (`kit_replace` in `content/landmarks.json`)
- `FIXTURE_LOD2_0002` — bakery `w/200031`, gabled roof (eaves 6 m, ridge 8.5 m)
- `FIXTURE_LOD2_0003` — café `w/200032`, hipped roof (eaves 6 m, ridge 8 m);
  its ground polygon has an interior ring (courtyard hole 4 × 4 m)

## Contract ids referenced by the content pack

`poi_osm_n100001`, `poi_osm_n100002`, `poi_osm_n100003`, `ent_osm_n100007`,
`ent_osm_n100008`, `w/200010`, `w/200020`, `w/200030`, `r/300001`, `r/300002` —
all present above; POI/entrance references resolve once a build exists
(`tools/validate.py` only checks them against `build/**/meta.json`).
