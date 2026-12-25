# 02 — Conventions (the contract between pipeline, engine and content)

## Coordinate frame (per city; frozen at G0)
- **Source CRS** `frame.crs`: a projected metric CRS. Use the CRS of the city's 3D building data (Germany: EPSG:25832; Berlin, Brandenburg, Sachsen, Mecklenburg-Vorpommern deliver EPSG:25833). Otherwise the UTM zone of the city centre.
- **Origin** `origin_e`, `origin_n`: city centre rounded to 100 m. **Vertical origin** `h0`: a round number of metres near the lowest common playable ground or the main water level, in the national vertical datum (`vertical_datum`, e.g. DHHN2016).
- **Game axes** (three.js, right-handed, Y up): `x = E − E0` (east is +x), `z = −(N − N0)` (north is −z), `y = H − h0`.
- **Headings** in data files: compass degrees (0 = north, 90 = east). In code use the shared helper `headingToYaw(deg)`; never re-derive it.
- float32 precision is fine within ~20 km of the origin. Larger cities need a floating origin (Engine Request).
- WGS84 lat/lon appear only in research files and tool inputs; tools convert them.

Why north-aligned: the legacy prototype rotated the frame to one street's axis. That works for one street and breaks everything else (window placement, chunking, adding districts).

## Units
Metres, seconds, kilograms, m/s (UI shows km/h), degrees in data, radians in code.

## Chunk grid
- `S = frame.chunk_size_m` (default 250).
- `ix = floor(x / S)`, `iz = floor(z / S)`; id `c_{ix}_{iz}`, e.g. `c_-2_3`.
- **Vertex layout, literally**: every `POSITION` triple in every GLB (buildings, roads, water, props) is `[x, height, z]` in game axes (x east, **y up**, z south). A first build wrote roads and water as `[x, z, height]` and buildings as `[x, height, z]`; both rendered fine in their own tests and only the engine exposed it. A regression test on every producer is required (`test_game_axis_vertex_order`).
- Every feature belongs to exactly one chunk: buildings by footprint centroid; lines and areas are clipped at chunk edges; props by position. Terrain samples include the shared border row and column, so neighbours match.
- Oversize features (a building or landmark whose bounding box reaches more than 60 m beyond its owning chunk: halls, stadiums, big castles) go to `build/large/` instead: one file per LOD, listed in `manifest.large` with its bounding box. The streamer treats each one as a small chunk of its own, by distance to its bounding box.

## Detail tiers

| Tier | Built for | Buildings | Terrain step | Props |
|---|---|---|---|---|
| hero (L0) | districts the player plays in | full LoD2 or OSM extrusion, roofs, full facade shader, landmarks | 1 m (or DEM resolution) | all |
| surrounding (L1) | ring around hero (`pilot.ring_l1_m`, default 250 m) and districts marked surrounding | same meshes, simple facade shader | 2 m | trees only |
| background (L2) | ring to `pilot.ring_l2_m` (default 2.5 km) plus distant terrain | merged footprint extrusions, flat roofs | 8–16 m | forest impostors |

The runtime chooses files by distance (defaults: L0 < 300 m, L1 < 1,000 m, L2 beyond; tuned per profile). A hero chunk ships all three LODs; a surrounding chunk ships L1 + L2; a background chunk ships L2.

Visual fidelity ladder (one name per treatment):

| Level | Treatment | Where it comes from |
|---|---|---|
| A | hand-built, recognisable landmark | Tier A, `kit_replace` or `external_glb` (A8, B3) |
| B | accurate LoD2 geometry, enhanced materials, 1–5 signature parts | Tier B `lod2_plus_kit`, and historic buildings given special styles in `identity.json` |
| C | procedural architecture: LoD2 or OSM massing with the facade shader | every other building in hero and surrounding tiers |
| D | simplified massing | background tier (L2) |

Levels A and B are judged from gameplay cameras (A8.3), not from above.

## Ids
Lowercase snake_case with prefixes: `lm_` landmark, `act_` activity, `ms_` mission, `ch_` character, `col_` collectible, `cs_` collectible set, `sp_` spawn, `fact_` fact, `asset_` ledger asset, `src_` data source, `poi_` point of interest, `ent_` entrance, `shot_` QA camera, `dlg_` dialogue, `egg_` easter egg, `vs_` vehicle spot. District ids are plain slugs (`insel`).
OSM-derived ids keep the OSM type and number: `poi_osm_n123`, `ent_osm_n456`, `poi_osm_w789`. Generated ids must be stable (derived from sorted inputs), e.g. `ent_b<buildingId>_<n>`.

## Referring to places in content (`place` objects)
Use, in order of preference:
1. `{"poi": "poi_osm_n123"}` (ids from chunk `meta.json`)
2. `{"osm": "n/123"}` or `{"osm": "w/456"}` (tools resolve to centroid)
3. `{"landmark": "lm_mangturm", "offset": [dx, dz]}` (metres, frame axes)
4. `{"entrance": "ent_osm_n456"}`
5. `{"pos": [x, z], "src": "picker:2027-01-10"}` (from the in-game picker or a tool; `y` is snapped to ground unless `"y"` is given)
Never type coordinates you did not get from a tool (R1).

## Files
- JSON, UTF-8, 2-space indent. One entity per file for landmark specs, activities and missions; collections elsewhere.
- Generated data is binary or JSON under `build/`. Never hand-edited (R13), never committed.
- Committed: `city.yaml`, `districts.json`, `ledger.json`, `sources.lock.json`, `research/**` (not `research/cache/`), `content/**`, small `qa/**` reports.

## Chunk files (pipeline → engine)

`build/manifest.json`:
```json
{
  "city": "lindau", "version": "a1b2c3d-2027-01-12",
  "frame": {"crs": "EPSG:25832", "origin": [551500, 5266100], "h0": 395.0},
  "chunkSize": 250,
  "chunks": [{"id": "c_0_-1", "ix": 0, "iz": -1, "tier": "hero", "district": "insel",
              "files": {"terrain": "chunks/c_0_-1/terrain.bin", "ground": "chunks/c_0_-1/ground.png",
                        "l0": "chunks/c_0_-1/l0.glb", "l1": "chunks/c_0_-1/l1.glb", "l2": "chunks/c_0_-1/l2.glb",
                        "props": "chunks/c_0_-1/props.json", "meta": "chunks/c_0_-1/meta.json"},
              "bytes": 1834221}],
  "roadGraph": "roads.graph.json",
  "large": [{"id": "b_48213", "bbox": [612, -930, 790, -760],
             "files": {"l0": "large/b_48213_l0.glb", "l1": "large/b_48213_l1.glb", "l2": "large/b_48213_l2.glb"}}],
  "water": [{"id": "bodensee", "level": 0.3, "mesh": "water/bodensee.glb"}],
  "minimap": {"tiles": "minimap/{z}/{x}_{y}.webp", "zooms": [0, 1, 2, 3], "metersPerPixel": [4, 2, 1, 0.5]}
}
```

Per chunk:
- `terrain.bin`: little-endian Uint16, `(n+1) × (n+1)` samples, row-major (rows along +z, columns along +x), `n = S / step`. Height `y = min + value × scale`. `meta.json.terrain = {"step": 1, "n": 250, "min": -12.4, "scale": 0.01}`.
- `ground.png`: 8-bit greyscale PNG, `n × n`, value = ground class id (table in A1.9).
- `l0/l1/l2.glb`: meshes named `walls`, `roofs`, `roads`, `sidewalks`, `plazas`, `bridges`, `rail`, `piers`. Attributes: `POSITION`, `NORMAL`, `TEXCOORD_0` (metres: walls u = along wall, v = up; roofs: planar metres), `TEXCOORD_1` (walls: wall length, wall height), `COLOR_0` (tint), `_STYLE` (facade style index, float), `_BID` (building index). three.js `GLTFLoader` lowercases custom attribute names: `_STYLE` arrives as `_style`.
- `props.json`: `{"instances": {"<catalog id>": [[x, y, z, headingDeg, scale], ...]}}`.
- `meta.json`: `{"terrain": {...}, "pois": [...], "entrances": [...], "buildings": [...], "landmarkAnchors": [...]}`.

`build/roads.graph.json`: `{"nodes": [[x, z], ...], "edges": [[a, b, lengthM, class, oneway, maxspeedKmh, carAccess, nameIdx, tunnel], ...], "names": [...], "polylines": {"<edgeIdx>": [[x, z], ...]}}`.

## i18n
Keys look like `act.act_harbour_race.title`, `ms.ms_prologue.step.s2`, `dlg.dlg_intro.l3`. All player-visible text goes through keys in `content/i18n/<lang>.json`. The validator fails if a key is missing in any locale listed in `city.yaml`.

## Seeds and determinism
`seed` in `city.yaml`. Per element: `rng = seeded(seed, elementId)` = mulberry32 seeded with FNV-1a-32 of `"<seed>|<elementId>"`. Python and TypeScript implementations share test vectors in `tests/vectors.json` (A0.5).

## Versions
`manifest.version` = git short sha + build date. Saves store the pack version; on mismatch the engine migrates or resets that city's progress with a notice.
