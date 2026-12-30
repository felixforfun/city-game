# ENGINE REQUESTS

Filed by city work (Track B) when the engine or pipeline must change (AGENTS.md R5). Keep proposals generic: no city names.

## ER-001 Pedestrian-zone street dressing: paving, shopfronts, street furniture
- status: open   <!-- open | accepted | done | rejected -->
- from: lindau (direct-request Maximilianstraße before/after comparison)
- problem: A content-only upgrade of a pedestrian shop street can change wall/roof palettes, facade style mix, fictional shop signs and crowd hotspots, but the street still reads as generic compared with real photos: (1) ground uses the same grey cracked/stone paving across carriageway and sidewalk, with no fan-cobble or paving-band class; (2) ground-floor shopfronts are uniform dark openings in the facade atlas, with no awnings, wide display glazing, or projecting sign brackets (business signs float near the wall at ~3.45 m); (3) props exist for benches/trees/umbrellas/machines but there is no visible planter/flower-box variant, bike-rack rendering, or tree-pit surround using the existing `bicycle_parking`/`tree` OSM data. Evidence: `cities/lindau/qa/maximilianstrasse/comparison.png` (reference vs after) and reference metadata in `cities/lindau/research/refs/maximilianstrasse/metadata.json`.
- proposal: Add data-driven dressing hooks, no city-specific code: (a) a ground/footway surface attribute (e.g. `paving: cobble | slab | asphalt` from OSM `surface`/`highway=pedestrian/plaza`) selecting a paving atlas row/texture and optional border band in the road/ground mesh; (b) optional facade-atlas shopfront variants (awning strip, transom, display window) selected per building from an OSM shop/amenity tag or an optional identity variant id, with awnings driven by a small palette; (c) prop layer renders `amenity=bicycle_parking` racks and a `planter` prop type (from OSM `barrier=planter` or a content list) plus optional tree-pit surround. Keep deterministic placement and keep the facade atlas budget bounded.
- acceptance: Fixture-city hermetic tests for each selector (negative control: a street without the tag keeps the current surface/shopfront/prop output), plus one live screenshot pair on the fixture showing a cobble pedestrian street with an awning shopfront and a visible bike rack/planter; no change to existing city content schemas unless documented in `schemas/`.
- workaround meanwhile: content-only palette/styleMix/signs/liveliness tuning (as done for the lindau comparison); no paving/shophouse geometry change without engine edits (R5).

## ER-002 Café terrace tables and chairs (with existing outdoor-seating parasols)
- status: done   <!-- open | accepted | done | rejected -->
- priority: P0   <!-- P0 high impact/quick win | P1 | P2 nice-to-have -->
- from: lindau (direct-request POI streetscape review, 2026-12-30)
- problem: OSM `outdoor_seating=yes` eateries already generate 76 `cafe_umbrella` props in the built chunks, but the prop layer renders only the parasol and base; reference photos show every café/restaurant terrace furnished with tables and chairs, so terraces currently read as empty parasols. Evidence: `cities/lindau/qa/poi-review/REPORT.md` prop #1 / `research/poi-review/metadata.json` (photos refs [1, 7, 17, 22, 23, 28, 32, 33, 37]).
- proposal: When the prop pipeline places parasol clusters for `outdoor_seating=yes` cafes/restaurants, emit deterministic `cafe_table` + 2-4 `cafe_chair` props around each umbrella base (or one combined set mesh) with 2-3 style variants (square bistro table/wicker chair, round table/wood chair). Seed per POI id; keep small collider footprints and leave pedestrian path clear.
- acceptance: Fixture-city hermetic test: tagged café yields table+chairs within its terrace radius, untagged café yields none (negative control); live fixture screenshot showing a furnished terrace.
- workaround meanwhile: None: placement data is engine/pipeline side.

## ER-003 Ground-floor shop fascia sign bands
- status: done   <!-- open | accepted | done | rejected -->
- priority: P0   <!-- P0 high impact/quick win | P1 | P2 nice-to-have -->
- from: lindau (direct-request POI streetscape review, 2026-12-30)
- problem: Business signs are floating flat boards at ~3.45 m with a visible gap to the facade. Reference photos show shop names on wide horizontal fascia/sign bands fixed directly above shopfronts (black, red, cream), often spanning the full bay. Evidence: `cities/lindau/qa/poi-review/REPORT.md` prop #2 / `research/poi-review/metadata.json` (photos refs [6, 10, 18, 22, 23, 32, 35]).
- proposal: Add a `fascia` sign style to the business-sign layer: wide shallow board (height ~0.55-0.75 m, width clamped to shopfront bay) mounted flush at 2.7-3.2 m, centred on the linked building's outward wall. Support optional content-supplied background/foreground/accent colours and bold sans/serif wordmark rendering; keep existing painted_board/hanging_shingle/lit_box styles.
- acceptance: Tests for fascia width/height/height-above-ground/wall-flushness and fallback for unknown styles; fixture screenshot with several linked shops.
- workaround meanwhile: Existing painted_board/hanging_shingle/lit_box styles plus per-sign colours (see real-branding demo support).

## ER-004 A-frame sandwich boards / chalk menu stands
- status: done   <!-- open | accepted | done | rejected -->
- priority: P0   <!-- P0 high impact/quick win | P1 | P2 nice-to-have -->
- from: lindau (direct-request POI streetscape review, 2026-12-30)
- problem: Almost every café, ice-cream shop and boutique in the references places a folding A-frame board or chalk menu on the pavement; no such prop type exists in the prop pipeline or renderer. Evidence: `cities/lindau/qa/poi-review/REPORT.md` prop #3 / `research/poi-review/metadata.json` (photos refs [1, 6, 7, 22, 23, 33]).
- proposal: Add a `sandwich_board` prop type: double-sided hinged frame with a canvas texture; place from an optional content list keyed by POI (with text/colour) and/or automatically beside `outdoor_seating=yes` eateries 2-4 m from the linked facade, seeded deterministically, avoiding roads/collisions. Optional title line, max ~40 chars.
- acceptance: Hermetic fixture test: content entry creates one board at a valid pavement spot with generated texture; absent list keeps current output; negative test rejects placement on carriageway/water.
- workaround meanwhile: None (no prop type).

## ER-005 Fabric shop awnings on ground-floor shopfronts
- status: open   <!-- open | accepted | done | rejected -->
- priority: P0   <!-- P0 high impact/quick win | P1 | P2 nice-to-have -->
- from: lindau (direct-request POI streetscape review, 2026-12-30)
- problem: Reference streets are lined with retractable fabric awnings (solid red/burgundy, cream, striped, some with valances) above shop windows; current facades have flat shop openings and no awning geometry. Evidence: `cities/lindau/qa/poi-review/REPORT.md` prop #4 / `research/poi-review/metadata.json` (photos refs [6, 18, 22, 23, 24, 35]).
- proposal: Generate a shopfront awning mesh (projecting 0.8-1.5 m from the wall at 2.6-3.2 m, slight slope, valance strip) per linked ground-floor shop POI or by seeded chance; colour palette of solid/striped fabrics; deterministic; optional open/closed state via content override; add collider-free or thin collider. Keep facade batchable/instanced where possible.
- acceptance: Hermetic fixture test toggling a shop POI produces awning mesh only on linked facade and leaves residential facades unchanged; screenshot pair on fixture.
- workaround meanwhile: Upgrade existing sign styles/colours; no awning geometry without engine support.
- implementation note: core awnings implemented (procedural variants, POI-scoped content, 19d9940); optional open/closed state and per-awning override remain unimplemented.

## ER-006 Planter boxes, troughs and topiary tubs
- status: done   <!-- open | accepted | done | rejected -->
- priority: P0   <!-- P0 high impact/quick win | P1 | P2 nice-to-have -->
- from: lindau (direct-request POI streetscape review, 2026-12-30)
- problem: Reference cafés and squares define their edges with rectangular flower troughs along facades, square tree planters and oversized round stone tubs with clipped topiary; the prop layer has no planter/flower-box type (ER-001 notes this gap but lists no dimensions/variants). Evidence: `cities/lindau/qa/poi-review/REPORT.md` prop #5 / `research/poi-review/metadata.json` (photos refs [1, 18, 19, 28, 32, 35]).
- proposal: Add `planter` prop variants: trough (~1.2 x 0.4 x 0.5 m), square tree box (~0.8 m cube), round tub (~1.0 m diameter) with deterministic shrub/flower colours from a bounded palette. Place from `barrier=planter` OSM data, an optional content list keyed to POIs/streets, and/or seeded along café/shop facades without blocking footways. Small colliders.
- acceptance: Fixture tests for each variant and deterministic placement/colour; negative control with no source yields no planters; live fixture screenshot with troughs and a topiary tub.
- workaround meanwhile: None (no prop type); ER-001 also requests a planter hook.

## ER-007 Café parasol variants: colours and open/closed states
- status: done   <!-- open | accepted | done | rejected -->
- priority: P1   <!-- P0 high impact/quick win | P1 | P2 nice-to-have -->
- from: lindau (direct-request POI streetscape review, 2026-12-30)
- problem: `cafe_umbrella` currently renders one cream 8-sided open parasol; references show large cream, dark-green, beige and burgundy parasols, and many are folded/closed outside service hours. Evidence: `cities/lindau/qa/poi-review/REPORT.md` prop #6 / `research/poi-review/metadata.json` (photos refs [1, 2, 6, 17, 28, 30, 31, 37]).
- proposal: Extend the umbrella prop with deterministic variant selection (colour set: cream, dark green, bordeaux, sand) and an open/closed geometry state (closed = bound cone with hanging folds); allow content override or seed by POI/time mode.
- acceptance: Unit test checks variant count and closed geometry bounds; fixture screenshot; default seed reproducible.
- workaround meanwhile: Current single cream parasol only.

## ER-008 Outdoor display racks: clothes rails, postcard spinners, bucket stands
- status: done   <!-- open | accepted | done | rejected -->
- priority: P1   <!-- P0 high impact/quick win | P1 | P2 nice-to-have -->
- from: lindau (direct-request POI streetscape review, 2026-12-30)
- problem: Shop streets in the references use the pavement as display space: free-standing clothing rails with garments, postcard/ souvenir spinners and plant/bucket stands outside doorways; none exist in the prop catalogue. Evidence: `cities/lindau/qa/poi-review/REPORT.md` prop #7 / `research/poi-review/metadata.json` (photos refs [3, 17, 22, 30, 33]).
- proposal: Add `display_rack` prop variants (rail 1.2 m with coloured garment blocks, spinner rack, low bucket stand) driven by an optional content list keyed to POI and selected by shop category; deterministic colour palette; small collider; default off unless content/config opts in.
- acceptance: Fixture test for content-driven placement and absence without entries; screenshot on fixture.
- workaround meanwhile: None (no prop type).

## ER-009 Display shop windows with mullions, lit interior and posters
- status: done   <!-- open | accepted | done | rejected -->
- priority: P1   <!-- P0 high impact/quick win | P1 | P2 nice-to-have -->
- from: lindau (direct-request POI streetscape review, 2026-12-30)
- problem: Ground-floor shopfronts are dark uniform openings in the facade atlas. Reference shops have wide glazed display windows with frames/transoms, warm interior light and posters/mannequin silhouettes that make the street feel active. Evidence: `cities/lindau/qa/poi-review/REPORT.md` prop #8 / `research/poi-review/metadata.json` (photos refs [1, 22, 24, 28, 30, 32, 35]).
- proposal: Add 2-3 glazed shopfront atlas variants (wide display window, door + sidelight, transom) with emissive interior/display texture and simple poster/garment shapes, chosen deterministically for OSM shop/amenity buildings or content overrides; keep atlas pages bounded and day/night consistent.
- acceptance: Fixture atlas test checks new variants exist in loaded atlas and are selected only for shop POIs; negative control residential building keeps old front; screenshot pair.
- workaround meanwhile: Content palette/styleMix only; no shopfront textures (R13 no hand-editing).

## ER-010 Pedestrian paving classes: fan cobble, small setts, slabs and asphalt
- status: done   <!-- open | accepted | done | rejected -->
- priority: P1   <!-- P0 high impact/quick win | P1 | P2 nice-to-have -->
- from: lindau (direct-request POI streetscape review, 2026-12-30)
- problem: The ground mesh uses one grey paving material; references clearly distinguish fan-pattern cobbles on old-town squares, small rectangular setts in lanes, larger slabs/pavement and asphalt carriageways, plus colour variation. Evidence: `cities/lindau/qa/poi-review/REPORT.md` prop #9 / `research/poi-review/metadata.json` (photos refs [1, 6, 7, 18, 22, 24, 25, 36]).
- proposal: Refine ER-001(a): add paving classes selected from OSM `surface`/`highway=pedestrian|pedestrian_zone|plaza|living_street` plus optional content map; atlas rows for fan cobble, small setts, slabs, asphalt; subtle per-tile tint variation and carriageway/pedestrian split. Deterministic hashing, no per-tile geometry blow-up.
- acceptance: Fixture test with tagged plaza/footway selects the expected texture row; negative road keeps asphalt; screenshot comparison on fixture.
- workaround meanwhile: None; ER-001(a) already asks for a coarser version.

## ER-011 Paving details: manhole covers, drain grates and stone gutter bands
- status: done   <!-- open | accepted | done | rejected -->
- priority: P1   <!-- P0 high impact/quick win | P1 | P2 nice-to-have -->
- from: lindau (direct-request POI streetscape review, 2026-12-30)
- problem: Reference ground close-ups show round manhole/utility covers and stone gutter or border bands breaking up the paving; the present ground is a flat repeating texture with no covers or gutter strips. Evidence: `cities/lindau/qa/poi-review/REPORT.md` prop #10 / `research/poi-review/metadata.json` (photos refs [16, 22, 24, 36]).
- proposal: Add lightweight deterministic ground decals or instanced discs along road/plaza meshes: manhole covers (round/square), drain gratings near kerbs, and optional stone gutter/border band along carriageway edges. Use seeded placement and skip water/buildings.
- acceptance: Fixture test verifies cover instances stay on paved ground, deterministic count, and absence when ground type is asphalt-only unless seeded; screenshot.
- workaround meanwhile: None.

## ER-012 Projecting hanging shop signs on wall brackets
- status: done   <!-- open | accepted | done | rejected -->
- priority: P1   <!-- P0 high impact/quick win | P1 | P2 nice-to-have -->
- from: lindau (direct-request POI streetscape review, 2026-12-30)
- problem: Beside fascia signs, the references show small perpendicular hanging signs and bracket signs (pharmacy, guild/inn signs) projecting from the wall; current signs are coplanar with facades and cannot face along the street. Evidence: `cities/lindau/qa/poi-review/REPORT.md` prop #11 / `research/poi-review/metadata.json` (photos refs [3, 6, 27, 32, 35]).
- proposal: Add `hanging`/projecting sign variant: wrought-iron bracket arm and double-sided board perpendicular to the wall, 0.5-0.8 m projection, bottom clearance >=2.4 m, same texture/colour options as wall signs. Content-selectable per business.
- acceptance: Test checks orientation normal along wall tangent, clearance and double-sided face; fallback to painted_board otherwise; fixture screenshot.
- workaround meanwhile: None (existing hanging_shingle style still lies flat on the wall).

## ER-013 Bicycle racks and parked bicycles (use existing OSM bicycle_parking)
- status: done   <!-- open | accepted | done | rejected -->
- priority: P1   <!-- P0 high impact/quick win | P1 | P2 nice-to-have -->
- from: lindau (direct-request POI streetscape review, 2026-12-30)
- problem: Built chunks already contain 43 `bicycle_parking` prop rows, but the renderer omits the type entirely; reference photos show bikes leaning at walls, rack stands and parked bicycles around shops and squares. Evidence: `cities/lindau/qa/poi-review/REPORT.md` prop #12 / `research/poi-review/metadata.json` (photos refs [1, 17, 27, 35, 37, 38]).
- proposal: Render existing `bicycle_parking` rows as hoop/stand racks and add 2-4 simplified instanced parked bicycles per rack or seeded near café/shop POIs (single low-poly bike mesh with colour variants, static, simple collider). Do not use dynamic vehicle physics.
- acceptance: Hermetic fixture test: OSM bicycle_parking row produces rendered rack mesh + deterministic bikes; negative chunk without rows adds none; fixture screenshot.
- workaround meanwhile: None (props are generated but not drawn).

## ER-014 Render existing OSM waste_basket props
- status: done   <!-- open | accepted | done | rejected -->
- priority: P1   <!-- P0 high impact/quick win | P1 | P2 nice-to-have -->
- from: lindau (direct-request POI streetscape review, 2026-12-30)
- problem: Props data contains 231 `waste_basket` instances across built chunks, but `RENDERED` in the prop layer excludes the type, so mapped bins are invisible. Evidence: `cities/lindau/qa/poi-review/REPORT.md` prop #13 / `research/poi-review/metadata.json` (photos refs [8, 16, 24]).
- proposal: Add a simple cylindrical/panel waste-basket mesh (1-2 colour variants) and include `waste_basket` in the prop renderer with a small collider. No new data needed.
- acceptance: Fixture prop test asserts a waste_basket row creates a mesh; screenshot fixture; count check that all generated rows render.
- workaround meanwhile: None (data present, renderer missing).

## ER-015 Render existing OSM bollards with old-town variants
- status: done   <!-- open | accepted | done | rejected -->
- priority: P1   <!-- P0 high impact/quick win | P1 | P2 nice-to-have -->
- from: lindau (direct-request POI streetscape review, 2026-12-30)
- problem: Built props contain 48 `bollard` rows, but the renderer excludes them; references show stone/iron bollards and posts at pedestrian-zone edges and street corners. Evidence: `cities/lindau/qa/poi-review/REPORT.md` prop #14 / `research/poi-review/metadata.json` (photos refs [8, 19, 24, 28]).
- proposal: Render `bollard` rows with 2-3 deterministic variants (cast-iron, stone, wood) and small colliders; keep pipeline placement unchanged.
- acceptance: Fixture test for bollard row -> mesh; negative empty chunk; screenshot.
- workaround meanwhile: None.

## ER-016 Render existing vending_machine and post_box props
- status: done   <!-- open | accepted | done | rejected -->
- priority: P2   <!-- P0 high impact/quick win | P1 | P2 nice-to-have -->
- from: lindau (direct-request POI streetscape review, 2026-12-30)
- problem: Props data also includes 30 `vending_machine` and 5 `post_box` rows that the renderer drops, so mapped street furniture is missing. Evidence: `cities/lindau/qa/poi-review/REPORT.md` prop #15 / `research/poi-review/metadata.json` (built props data).
- proposal: Add simple vending machine (box with lit front panel) and post box meshes and include both types in the prop renderer; deterministic colour variants, small collider.
- acceptance: Fixture tests for both types; screenshot; no regression in existing rendered prop types.
- workaround meanwhile: None.

## ER-017 Beer-garden long tables with benches
- status: done   <!-- open | accepted | done | rejected -->
- priority: P1   <!-- P0 high impact/quick win | P1 | P2 nice-to-have -->
- from: lindau (direct-request POI streetscape review, 2026-12-30)
- problem: The existing `bench` prop is a single park bench; reference beer gardens and squares use long wooden tables flanked by benches under trees. Evidence: `cities/lindau/qa/poi-review/REPORT.md` prop #16 / `research/poi-review/metadata.json` (photos refs [14, 23, 33]).
- proposal: Add `beer_table_set` prop (table ~2.2 m plus two benches, weathered wood colours, deterministic slight rotation) placed from content lists or seeded for `amenity=biergarten`/restaurants with outdoor seating; collider approximates table and bench outlines.
- acceptance: Fixture test emits sets only for opted-in/tagged POIs; negative plain park keeps single benches; screenshot.
- workaround meanwhile: None (could use many bench instances but no table).

## ER-018 Outdoor café/bar stall canopy with bar tables and stools
- status: done   <!-- open | accepted | done | rejected -->
- priority: P1   <!-- P0 high impact/quick win | P1 | P2 nice-to-have -->
- from: lindau (direct-request POI streetscape review, 2026-12-30)
- problem: Square-side café stalls in the references are timber-framed canopies with striped fabric awning, counter and tall bar stools; the prop set lacks any canopy/kiosk structure. Evidence: `cities/lindau/qa/poi-review/REPORT.md` prop #17 / `research/poi-review/metadata.json` (photos refs [28, 37]).
- proposal: Add `cafe_canopy_stall` prop: 3 x 2.5 m timber posts, pitched/striped fabric roof, counter block and 2-4 high stools; content-placed keyed to a POI/offset; deterministic fabric stripes and wood tones; collider on posts/counter; optional content label board.
- acceptance: Fixture test places one stall at a valid plaza POI with collision, negative without content; screenshot on fixture square.
- workaround meanwhile: None.

## ER-019 Street and pedestrian-zone sign posts
- status: done   <!-- open | accepted | done | rejected -->
- priority: P1   <!-- P0 high impact/quick win | P1 | P2 nice-to-have -->
- from: lindau (direct-request POI streetscape review, 2026-12-30)
- problem: Reference streets show sign posts for pedestrian zones, no-entry, parking and direction arrows; the world renders no street signs except road geometry, leaving junctions visually bare. Evidence: `cities/lindau/qa/poi-review/REPORT.md` prop #18 / `research/poi-review/metadata.json` (photos refs [6, 18, 19, 23, 25, 35]).
- proposal: Add a `traffic_sign` prop: pole + one or two face plates with standard icon textures (pedestrian zone, no entry, parking, arrow, speed) selected from OSM `traffic_sign`/`highway=pedestrian` boundaries or a content list; deterministic, small collider, texture atlas bounded.
- acceptance: Fixture test for sign selection/placement and missing-data fallback; screenshot.
- workaround meanwhile: None.

## ER-020 Multi-tenant directory pylon / shop totem sign
- status: done   <!-- open | accepted | done | rejected -->
- priority: P2   <!-- P0 high impact/quick win | P1 | P2 nice-to-have -->
- from: lindau (direct-request POI streetscape review, 2026-12-30)
- problem: A commercial-centre entrance in the references is marked by a tall multi-panel directory totem with arrow rows; current signs only sit on buildings so off-street/shopping entrances are unmarked. Evidence: `cities/lindau/qa/poi-review/REPORT.md` prop #19 / `research/poi-review/metadata.json` (photos refs [25]).
- proposal: Add `directory_pylon` prop: 2-3 m pole/totem with 3-5 stacked coloured arrow panels (generic text or blank blocks, no real logos), content-placed keyed to an entrance POI; deterministic colours; collider.
- acceptance: Fixture test for panel count/height and content gating; screenshot.
- workaround meanwhile: None.

## ER-021 Old-town wall lanterns and decorative lamp-head variants
- status: done   <!-- open | accepted | done | rejected -->
- priority: P2   <!-- P0 high impact/quick win | P1 | P2 nice-to-have -->
- from: lindau (direct-request POI streetscape review, 2026-12-30)
- problem: Historic lanes show bracket-mounted wall lanterns and decorative lamp heads; the renderer has one generic street-lamp mesh placed from roads, with no wall-lantern option for narrow pedestrian lanes. Evidence: `cities/lindau/qa/poi-review/REPORT.md` prop #20 / `research/poi-review/metadata.json` (photos refs [15, 16, 17]).
- proposal: Add `wall_lantern` prop (bracket + emissive glass housing, no dynamic light) placed seeded on old-town facades/pedestrian lanes, and 1-2 decorative lamp-head variants for existing `lamp_street` props; emissive-only for performance.
- acceptance: Fixture test for lantern mounting height/outward offset and lamp variant selection; screenshot.
- workaround meanwhile: None.

## ER-022 Tree-pit surrounds and tree guards on paved ground
- status: done   <!-- open | accepted | done | rejected -->
- priority: P2   <!-- P0 high impact/quick win | P1 | P2 nice-to-have -->
- from: lindau (direct-request POI streetscape review, 2026-12-30)
- problem: Street trees already render (841 instances), but on cobbled/slab squares and lanes they stand directly in paving without a pit ring, grate or guard, unlike the references. Evidence: `cities/lindau/qa/poi-review/REPORT.md` prop #21 / `research/poi-review/metadata.json` (photos refs [1, 16, 28, 36]).
- proposal: At each tree prop on paved ground, emit a deterministic tree-pit surround: square/circular ring of stone or metal grate (0.9-1.4 m) and optional low guard posts/tube; skip on soil/grass surfaces. Instanced geometry, negligible collider.
- acceptance: Fixture test checks pit surround appears only for trees on paved ground and stays out of water; screenshot.
- workaround meanwhile: None.

## ER-023 Facade window flower boxes and hanging baskets
- status: done   <!-- open | accepted | done | rejected -->
- priority: P2   <!-- P0 high impact/quick win | P1 | P2 nice-to-have -->
- from: lindau (direct-request POI streetscape review, 2026-12-30)
- problem: Reference facades and street photos show flower boxes under windows and planters/hanging baskets adding colour on upper floors; facade atlases/building meshes currently have no facade-mounted planting. Evidence: `cities/lindau/qa/poi-review/REPORT.md` prop #22 / `research/poi-review/metadata.json` (photos refs [1, 18, 28]).
- proposal: Add optional flower-box geometry or atlas overlay under a seeded subset of upper-floor windows (boxes with green foliage + colour blooms) and bracket-mounted hanging baskets on selected shop facades; bounded palette, no per-frame cost; content/seed toggle.
- acceptance: Fixture test checks deterministic subset and no boxes on non-window walls; screenshot.
- workaround meanwhile: None.

## ER-024 Café terrace barriers / planter windbreak screens
- status: done   <!-- open | accepted | done | rejected -->
- priority: P2   <!-- P0 high impact/quick win | P1 | P2 nice-to-have -->
- from: lindau (direct-request POI streetscape review, 2026-12-30)
- problem: Terrace areas in the references are bounded by low planter troughs, wooden/glass screens or railings (and a stone planter/stall edge), while current parasol clusters have no footprint boundary. Evidence: `cities/lindau/qa/poi-review/REPORT.md` prop #23 / `research/poi-review/metadata.json` (photos refs [1, 28]).
- proposal: Add `terrace_barrier` prop segments (wood slat, planter trough, glass panel, ~1.2 m wide, 0.8-1.0 m high) generated around the perimeter of an `outdoor_seating=yes` cluster with a seeded entrance gap; content override for custom terraces; collider per segment.
- acceptance: Fixture test ensures barrier loop stays on walkable ground, leaves an opening and is omitted when disabled; screenshot.
- workaround meanwhile: None.

## ER-025 Wall-mounted menu display cases
- status: done   <!-- open | accepted | done | rejected -->
- priority: P2   <!-- P0 high impact/quick win | P1 | P2 nice-to-have -->
- from: lindau (direct-request POI streetscape review, 2026-12-30)
- problem: Cafés/restaurants in the references mount small glass menu boxes or frames beside entrances; current sign layer only offers large name boards. Evidence: `cities/lindau/qa/poi-review/REPORT.md` prop #24 / `research/poi-review/metadata.json` (photos refs [32]).
- proposal: Add `menu_case` prop/business-sign variant: shallow wall-mounted glass frame (~0.5 x 0.8 m) with paper/menu texture (content text or generic lines), placed next to opted-in restaurant/café POIs at ~1.4-1.7 m; deterministic, no collider.
- acceptance: Fixture test for content gating and mounting height; screenshot.
- workaround meanwhile: None.
