# Examples: a complete mini city pack for the fixture city

`_fixture/` contains one valid example of every city-pack file. It serves three purposes:
1. **Golden examples** for content authors: copy the shape, change the values.
2. **Validator self-test input** (A0.4: `tools/validate.py --self-test`).
3. **The fixture city's content**: A0.7 copies `_fixture/` to `cities/_fixture/` unchanged, then writes the OSM file, DEM and CityGML so every reference below resolves.

All facts here are synthetic and say so. Real cities need real sources (AGENTS.md R2).

## Fixture contract
Frame: EPSG:25832, origin E 500000 / N 5300000, h0 100 m. Positions are frame metres (x = east, z = −north). Area: x 0…600, z −600…0.

| OSM id | What | Where (frame metres) | Used by |
|---|---|---|---|
| r/300000 | city boundary, admin_level 8, name "Fixture Town" | the whole square | scout |
| r/300001 | district `oldtown`, admin_level 10 | x 0…300 | districts.json |
| r/300002 | district `harbour`, admin_level 10 | x 300…600 | districts.json |
| w/200100 | primary road, lanes=2 | along z = −300, x 0…600 | car spot, prologue car spawn |
| w/200101, w/200102 | residential streets | along x = 150 and x = 450 | |
| w/200103 | residential street | along z = −150, x 0…600 | bakery and café face it |
| w/200020 | highway=pedestrian, area=yes, name "Marktplatz" | x 215…285, z −195…−265 | spawn `sp_fixture_square` |
| w/200030 | building, height=32 | 10 × 10 m centred at (235, −210) | landmark `lm_fixture_tower`; LoD2 gml id `FIXTURE_LOD2_0001` |
| n/100001 | shop=bakery | (180, −136), building x 172…188, z −142…−130 | `poi_osm_n100001` |
| n/100007 | entrance=main (bakery) | (180, −142) | `ent_osm_n100007` |
| n/100002 | amenity=cafe | (232, −164), building x 224…240, z −170…−158 | `poi_osm_n100002` |
| n/100008 | entrance=main (café) | (232, −158) | `ent_osm_n100008` |
| n/100003 | amenity=fountain | (260, −240) | `poi_osm_n100003`, prologue start |
| w/200040 | natural=water, name "Fixture Pond" | 16-gon, radius 40 m, centred (360, −400); DEM flat at H = 102 m (frame y = 2) | boat race, ducks |
| w/200010 | man_made=pier | from (360, −360) to (360, −378) | spawn `sp_fixture_harbour`, boat spot |

Add whatever else the tests need (a river with a bridge, a park, trees, parking, a railway, more buildings) away from these features, and list exact counts in `cities/_fixture/README.md`.
