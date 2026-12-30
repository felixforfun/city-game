# Asset sourcing for ER-002..ER-025 (research only, 2026-12-30)

Question: which requested props/textures in `ENGINE_REQUESTS.md` can be obtained from
known/available asset sources, which source fits a German old-town streetscape, and
where is procedural engine geometry the better route?

**No asset was downloaded into the repo and no ledger entry was changed for in-game
assets.** Only metadata, thumbnails, contact sheets and GLB downloads were fetched into
`/tmp/opencode/`. Integration waits for owner choices.

## Visuals (open these)
- **Selection page (use this to choose):** `cities/lindau/qa/asset-sourcing/selector.html`
  — self-contained interactive page with 289 options grouped by ER. Gold `PROPOSED` cards
  are the default bundle (45 picks); everything else is an alternative or an unearthed
  extra (12 procedural options have no thumbnail). Click cards to select, then click
  **Download asset-selection.json** (or Copy JSON) and send that file back. Choices are
  also autosaved in browser `localStorage`. Buttons: *Select proposed bundle*,
  *Select CC0-only bundle*, *Clear*. Filters: search, source, proposed-only,
  selected-only. Add any free-text preference in the notes field before exporting.
- **Read-only gallery:** `cities/lindau/qa/asset-sourcing/gallery.html` — self-contained
  page with 121 candidate thumbnails grouped by ER, licence badges, sizes/tris notes and
  clickable source pages. Open in any browser.
- **Contact sheets:** `cities/lindau/qa/asset-sourcing/sheet-1-furniture-shopfronts.jpg`,
  `sheet-2-cafe-garden-signs.jpg`, `sheet-3-street-furniture.jpg`,
  `sheet-4-paving-textures.jpg`. Ledger `asset_ref_asset_sourcing_*` (`reference_only`).
- Raw thumbnails are in `/tmp/opencode/{ph_model_thumbs,ph_tex_thumbs,g3d_thumbs,sf_thumbs,acg_thumbs,acg_thumbs2}`.
- Selection export schema (`asset-selection/v1`): `created_at`, `notes`,
  `selected_count`, `selected[]` (er, source, id, title, licence, kind, proposed, link,
  note) and `by_er{}`. It records choices; it does not download anything.

## Sketchfab token status (2026-12-30)
- A working `SKETCHFAB_API_TOKEN` was previously provided and lives in
  `/workspace/projects/handover-2026-12-29/city-game/.env`; it is now also appended to
  this repo's ignored `.env` (R14; value never printed/committed).
- Verified with `GET https://api.sketchfab.com/v3/models/<uid>/download` → HTTP 200 and
  by downloading 10 shortlisted GLBs to `/tmp/opencode/sf_models/` (not in repo):
  `beer_set_8240`, `german_post_box`, `red_white_bollard`, `street_lantern_2780`,
  `tree_grate_guard`, `projecting_shop_sign`, `bicycle_lowpoly_3k`, `two_bikes`,
  `parasol_open_close`, `beverage_vending_4650`. All parse as glTF 2.
- The download endpoint rate-limits bursts with HTTP 429; space calls ~2.5-5 s and
  retry with backoff. Metadata/search endpoints are not affected.

## Sources checked (licence verified 2026-12-30)

| Source | Licence | Access | Fit for Lindau |
|---|---|---|---|
| Poly Haven | CC0 1.0 (https://polyhaven.com/license) | public API + direct glTF/GLB, needs User-Agent header (default urllib gets 403) | photoreal, European-leaning props; best geometry realism |
| Grab3D | CC0 1.0 (https://grab3d.com/license/) | public page + direct GLB `https://grab3d.com/dl/<slug>/<slug>.glb` (HEAD 200, valid glTF 2 verified on `trash-can` 1.02 MB, `market-stall` 1.70 MB); account not needed | "Lightweight Stylized", bright/saturated; 2K textures, 1K-4K; good shapes for missing props |
| Sketchfab | per-model; nearly all candidates are **CC Attribution** (credit required), some Free Standard | public search/metadata API works without auth; **downloads work with the owner's token (now in ignored `.env`; see token status above)** | a few strong authentic German finds (Biergarnitur, Post Box, bollards, street lantern, tree grate) |
| ambientCG | CC0 1.0 (https://ambientcg.com/license) | public API + direct ZIP; **not yet in `engine/assets/ledger.json`** | materials/decals only (no furniture props); best source for fan/arch paving and manhole decals |
| Kenney / Quaternius | CC0 | direct pack downloads | low-poly/stylized, not German-old-town specific; rejected as primary source |

Existing `engine/assets/ledger.json` already lists Poly Haven, Grab3D, Sketchfab,
OpenGameArt, Freesound. ambientCG must be added as a source entry before any of its
files are integrated (R4).

## Findings by request

### ER-002 Café terrace tables and chairs — P0
- **Grab3D** `cafe-table` (0.62x0.62x0.81 m, 18,432 tris) or `bistro-table`
  (0.60x0.61x0.74 m, 10,664) + `cafe-chair-bentwood` (Viennese bentwood chair,
  0.51x0.54x0.91 m, 7,904) — best European café silhouette. Combined set:
  `cafe-sidewalk-table-set` (2.01x2.01x2.39 m, 20,908 tris). URL:
  https://grab3d.com/models/furniture/cafe-chair-bentwood/ etc.
- **Poly Haven** photoreal: `outdoor_table_chair_set_01` (folding slatted table + 2
  chairs, 0.78x1.83x0.86 m, 9,828 tris), `round_wooden_table_02`
  (0.80x0.80x0.75 m, 4,254) + `painted_wooden_chair_01` (724) / `_02` (1,246);
  `bar_chair_round_01` (14,373), `metal_stool_01..03`, `painted_wooden_bench`.
- **Recommendation:** photoreal set = PH `round_wooden_table_02` +
  `painted_wooden_chair_01`; stylized set = G3D `cafe-table` +
  `cafe-chair-bentwood`. Style consistency with the chosen global prop look decides.

### ER-003 Ground-floor shop fascia sign bands — P0
- No suitable external mesh. G3D `shop-sign` is 3 blank pictogram boards
  (1.40x0.15x0.91 m, 2,946 tris), no text/fascia.
- **Recommendation:** procedural board mesh + existing canvas text renderer in
  `business-signs.ts`; colours already content-driven. No external asset needed.

### ER-004 A-frame sandwich boards — P0
- **Grab3D** `cafe-menu-chalkboard-blank` (0.61x0.56x0.98 m, 12,784 tris) and
  `tavern-menu-board-blank` (0.60x0.43x1.03 m, 13,496) — blank A-frame boards ready
  for a canvas texture; `tavern-menu-board-blank` is arched, the other is square.
- **Poly Haven** `standing_chalkboard_01` (0.92x0.76x1.51 m, 2,372 tris, photoreal
  wood A-frame) — taller; check whether baked chalk text can be overridden/removed.
- **Recommendation:** G3D blank board (canvas-friendly, correct 1 m height) or PH
  photoreal if its board texture can be replaced. Decision depends on photoreal vs
  stylized mix.

### ER-005 Fabric shop awnings — P0
- **Grab3D** `awning` (2.00x0.99x0.80 m, 2,080 tris, coral/cream scalloped striped)
  and `cafe-awning-front` (3.12x1.52x0.89 m, 15,872, cassette awning pink/brown).
  Stylized baked colours, but direct geometry and cheap.
- **Sketchfab** `awning_656` (656 faces; API licence says CC Attribution despite
  title "CC0 - Awning"), `shop_awning_466` (466), `shop_awning_assembly` (9,396) —
  would token available + credit; no strong German advantage.
- **Poly Haven** fabric textures (CC0): `rough_linen`, `hessian_230`,
  `cotton_jersey`, `fabric_pattern_05`/`_07` (checkered/plaid), plus wood textures.
- **Recommendation:** procedural awning mesh (ER asks seeded palette/stripes and
  per-POI variation) + PH fabric texture; G3D `awning` is a usable fallback template.

### ER-006 Planter boxes, troughs and topiary tubs — P0
- **Poly Haven** photoreal: `planter_box_01` (0.91x0.41x0.43 m, 8,094 tris),
  `planter_box_02` (1.25x0.47x0.45 m, 10,944), `planter_box_03` (slatted trough on
  legs with plants, 0.91x0.66x0.86 m, 13,112); `planter_pot_clay` (0.27 m, 3,080),
  `ceramic_pot` (0.66x0.50x0.37 m, 3,592), `potted_plant_01/02/04`, `shrub_01..04`,
  `wicker_basket_01/02`. Note `potted_plant_01` 96k tris, `shrub_01` 282k tris — too
  heavy for mass instancing without decimation; `shrub_03` 17k and `potted_plant_04`
  6k are reasonable.
- **Grab3D** `street-planter` (1.20x1.20x1.04 m concrete square with 2 clipped
  boxwood balls, 14,468 tris) fits the square tree box; `flower-planter`
  (1.22x0.42x0.78 m wood trough with soil, 14,398) fits the trough; `flower-pot`.
- **Recommendation:** PH `planter_box_02`/`_03` for troughs, PH `ceramic_pot` or
  `planter_pot_clay` + `shrub_03`/`potted_plant_04` for tubs, G3D `street-planter`
  for the square topiary box (or procedural box + PH foliage). No dedicated 1 m
  round topiary tub on PH; G3D or procedural box needed.

### ER-007 Café parasol variants — P1
- **Sketchfab** `parasol_open_close` (100,280 faces, CC Attribution, blue) shows
  open + closed states but is far too heavy and needs a token.
- No PH/G3D umbrella with open/closed states.
- **Recommendation:** procedural (engine already generates `cafe_umbrella`): add
  colour variants and closed-cone geometry; optionally PH fabric textures. No
  external mesh needed.

### ER-008 Outdoor display racks — P1
- **Grab3D** `clothes-rack` (oak rail with hangers + coat, 1.17x0.46x1.68 m, 16,244
  tris), `comic-book-spinner` (chrome wire spinner, 0.61x0.61x1.98 m, 15,320),
  `bookshop-sidewalk-cart` (1.68x0.86x1.96 m, 17,436).
- **Poly Haven** display dressing: `postcard_set_01` (6,772x5,450 mm plane, 2,720),
  `wooden_bucket_01`/`_02`, `plastic_crate_01..03`, `CoffeeCart_01` (27,659),
  `Shelf_01` (182), `worn_metal_rack` (6,372), `wooden_display_shelves_01`.
- **Sketchfab** alternatives: `clothes_rack_2970` (2,970, CC-BY), `clothes_rack_2853`
  (2,853) — token available.
- **Recommendation:** G3D `clothes-rack` + `comic-book-spinner` for the two main
  variants; PH buckets/crates for low bucket stand; procedural garment blocks can
  replace G3D's fixed clothes if colour variants are needed.

### ER-009 Display shop windows with mullions/lit interior — P1
- No off-the-shelf glazed shopfront atlas/mesh in any source. PH frames/shelves are
  optional interior dressing only.
- **Recommendation:** procedural facade atlas pages (emissive interior + poster
  shapes), matching existing facade atlas pipeline. No external asset.

### ER-010 Pedestrian paving classes — P1
- **ambientCG** (CC0, materials) European fan/arch candidates inspected via preview
  contact sheet (`/tmp/opencode/acg_paving_sheet.jpg`):
  - **fan cobble:** `PavingStones151` (radial fan pattern, beige/grey, "european /
    old / pedestrian") — closest to Lindau fan cobble; alternatives `PavingStones150`
    (beige rounded arcs), `PavingStones047`/`048`/`041` (dark grey fan/arch setts),
    `PavingStones050` (red/grey fan); `PavingStones138` / `131` (irregular medieval
    cobbles with moss) for old-town lanes; `PavingStones142` irregular beige setts.
  - **small setts:** `PavingStones119`, `033`, `115A`, `046`.
  - **slabs:** `PavingStones042` (long pale slabs), `PavingStones136` (large beige
    square slabs — more modern), `PavingStones140` (herringbone brick), `149`
    (patchwork slabs, too busy).
  - **asphalt:** use ambientCG `Asphalt*` or PH `asphalt_02`/`asphalt_07`.
  - View URLs: `https://ambientcg.com/view?id=PavingStones151` (1K/2K JPG ZIPs via
    API `https://ambientcg.com/api/v2/full_json?...`).
- **Poly Haven** alternatives: `cobblestone_floor_*`, `patterned_cobblestone`,
  `stone_pavers`, `square_pavers`, `slab_tiles`, `asphalt_02/07`.
- **Recommendation:** ambientCG `PavingStones151` (fan cobble), `PavingStones131`
  or `138` (medieval lane cobble), `PavingStones119` (small setts),
  `PavingStones042` (slabs); add source `ambientcg` to the ledger when integrated.

### ER-011 Manhole covers, drain grates, gutter bands — P1
- **Poly Haven** `water_manhole_cover` (round cast-iron cover with WATER text,
  0.69 m dia x 0.07 m, 6,301 tris) — photoreal single cover; `modular_metal_gutter`
  is a 2.27x1.52x1.84 m industrial piece, not a kerb band.
- **ambientCG** (CC0) `ManholeCover001..011` are flat **decals** (001-007, 010, 011
  gutter/manhole, 008 broken concrete, 009 asphalt; 010 cobblestone cast cover) —
  cheap ground quads, no 3D geometry; `Grate001`/`Grate002` are materials.
- **Grab3D** `manhole-cover` (0.80x0.80x0.05 m square diamond-plate cover, 15,094
  tris — modern/industrial), `storm-drain` (0.50x0.50x0.40 m slotted bar grate,
  3,258).
- **Recommendation:** ambientCG manhole decal(s) (e.g. `ManholeCover010` for
  cobble/stone, `ManholeCover004`/`005`) as instanced ground quads for mass
  placement, or PH `water_manhole_cover` as the hero mesh; G3D `storm-drain` only if
  kerb grates are wanted; stone gutter bands procedural/recoloured paving.

### ER-012 Projecting hanging shop signs — P1
- **Grab3D** `hanging-sign` (forged-iron bracket + oval sign, 0.09x0.84x1.05 m,
  9,964 tris), `hanging-tavern-sign` (wrought-iron bracket + green swinging sign,
  0.09x1.06x1.38 m, 8,644) — good bracket geometry, baked stylized boards.
- **Sketchfab** `projecting_shop_sign` (16,832 faces, CC Attribution, blank green
  enamel board on black bracket; description points to a CC0 original).
- **Recommendation:** procedural bracket + existing sign canvas texture (supports
  per-business text/colour and clearance control); G3D bracket can be reused if a
  richer wrought-iron silhouette is wanted. No token needed.

### ER-013 Bicycle racks and parked bicycles — P1
- **Grab3D** `bicycle-rack` (wave rack, 4 bent-tube loops, 2.08x0.15x0.90 m, 9,996
  tris), `bike-rack` (3 inverted-U stands on rails, 2.60x0.74x0.80 m, 13,092).
  `police-bike-rack` includes 3 bikes with police markings — avoid.
- **Sketchfab:** racks `bike_stand_528` (528 faces, CC-BY, "inspired by fixtures
  seen in cities like Berlin"), `bicycle_stand_7456` (7,456); parked bikes
  `two_bikes` (2 bikes on a rack photoscan, 20,553, CC-BY), `bicycle_lowpoly_3k`
  (3,050, CC-BY), `bicycle_lowpoly_15k` (15,274); `bicycle_collection` (200k) and
  `city_bicycle` (135k, Japanese city bike) too heavy. All need a Sketchfab token.
- **Poly Haven / ambientCG:** no bicycle or rack model.
- **Recommendation:** G3D `bicycle-rack` (or `bike-rack`) for racks; for parked
  bicycles either a simple procedural low-poly bike (ER only asks "simplified
  instanced parked bicycles", static, colour variants) or SF `bicycle_lowpoly_3k`
  if a Sketchfab token is supplied (CC-BY credit). Decision needed if SF route.

### ER-014 Render existing OSM waste_basket — P1
- **Grab3D** `trash-can` (octagonal dark-bronze bin with fluted panels and arched
  openings, 0.59x0.59x0.94 m, 5,064 tris) — best missing-section / German street-bin
  silhouette, but stylized.
- **Poly Haven** `metal_trash_can` (old rusty cylindrical lattice/panel bin, 13,960
  tris, photoreal) — metadata size 1846x556x906 mm (unusually long; verify scale
  before use, may be a two-unit pair).
- **Sketchfab** `abfalleimer` (280,592 faces photoscan) too heavy.
- **Recommendation:** DECISION: G3D `trash-can` (correct 1-bin dimensions/cheap,
  stylized) vs PH `metal_trash_can` (photoreal, verify odd 1.85 m width). Both are
  generic, no logos.

### ER-015 Render existing OSM bollards — P1
- **Grab3D** `bollard` (black steel with two white reflective bands on bolted base,
  0.20x0.20x1.00 m, 1,180 tris — modern German pedestrian-zone style);
  `dock-bollard` (cast-iron mushroom mooring bollard with rope, 1.22x0.73x0.70 m,
  6,652 — harbor fit).
- **Sketchfab:** `red_white_bollard` (19,260, CC-BY, "white and red coloured,
  german bollard"), `stone_bollard` (20,000 photoscan), `bollard_4772` (4,772),
  `concrete_bollard_scan` (4,092).
- **Recommendation:** G3D `bollard` + `dock-bollard` cover modern + harbor; stone and
  wood old-town variants are simple procedural cylinders/caps (ER asks 2-3
  deterministic variants: cast-iron, stone, wood) — combine G3D with procedural
  stone/wood. SF scans only if token available.

### ER-016 Render existing vending_machine and post_box — P2
- **Grab3D vending:** `vending-machine` (unbranded red drinks machine, glass front,
  0.91x0.85x1.85 m, 17,700 tris), `vending-machine-snack` (retro rounded red snack
  machine, 0.98x0.85x1.84 m, 20,236). Other G3D machines (mint/Asian) rejected.
- **Grab3D post box:** `mailbox` (dark fir-green generic street mailbox with curved
  roof, insert flap and locked door, 0.49x0.57x1.30 m, 3,298 tris — European
  silhouette, no brand/logo).
- **Sketchfab:** `german_post_box` (CC-BY, 24,992 faces, photoscan of an old German
  mailbox), `"Deutsche Post" Mailbox` (570 faces, CC-BY, yellow iconic Post box —
  carries Deutsche Post brand, conflicts with R3 brand rule); vending alternatives
  `beverage_vending_4650` (4,650, CC-BY), `drink_vending_1531` (1,531),
  `vending_21876` (21,876); `vending_cold_drinks_420` has English "COLD drinks"
  lettering, Japanese machines rejected.
- **Recommendation:** G3D `vending-machine` + G3D `mailbox` (no token, no branding).
  If a yellow German Post box is preferred, use SF `german_post_box` only if the
  user accepts CC-BY credit + Sketchfab token and confirms any visible Post horn/
  lettering is acceptable for the demo (otherwise keep generic G3D mailbox).
  Decision needed.

### ER-017 Beer-garden long tables with benches — P1
- **Sketchfab** `Biertischgarnitur, German Outdoor Beer Furniture` by
  BisschenHeller, CC Attribution, 8,240 faces — modelled to Wikipedia Biergarnitur
  dimensions: table 2.2x0.5x0.77 m, bench 2.2x0.25x0.475 m. Exact German Bierbank
  fit. https://sketchfab.com/3d-models/biertischgarnitur-german-outdoor-beer-furniture-045aa4a29cd7452fbe5d8b86ffb0c656
  Also `Biertisch Garnitur` by HACKI (CC-BY, 1,524 faces, 2.0 m). Both token available.
- **Grab3D** `tavern-table` (1.90x0.91x0.78 m, 8,172) + `tavern-bench`
  (1.70x0.37x0.46 m, 5,904) — sturdy wood set, CC0, direct GLB, but bench is shorter
  and wider than a true Bierbank; `picnic-table` (1.80x1.62x0.76, attached benches)
  and `roadside-picnic-table` (with parasol) are US-style picnic tables.
- **Poly Haven** `wooden_picnic_table` (2.24x3.02x0.75 m, 10,210 tris, attached
  benches) — photoreal but US picnic-table form rather than German Biergarnitur.
- **Recommendation:** DECISION: SF `Biertischgarnitur` is the only authentic German
  Biergarnitur and best match; requires Sketchfab token + CC-BY credit. Otherwise
  G3D `tavern-table` + 2x `tavern-bench` (CC0, no token) or PH `wooden_picnic_table`
  (photoreal but wrong cultural form).

### ER-018 Outdoor café/bar stall canopy with bar tables and stools — P1
- **Grab3D** `market-stall` (wooden stall with red/white striped canopy,
  3.64x2.66x2.65 m, 28,580 tris) — closest to the requested 3x2.5 m canopy stall
  with counter; `bar-counter` (1.56x0.66x1.23 m, 23,992); stools `tavern-stool`
  (0.39x0.39x0.46 m, 3,716) / `bar-stool` (0.50x0.50x0.79 m, 7,264); `christmas-
  market-stall` (snowy roof) and `bazaar-awning-stall` less German.
- **Poly Haven** photoreal stools `bar_chair_round_01` (14,373),
  `metal_stool_01..03`.
- **Sketchfab** `wooden_market_stall` (CC-BY, 2,272 faces, striped awning),
  `market_stall_21k` (CC-BY, 21,672).
- **Recommendation:** G3D `market-stall` + PH `bar_chair_round_01` (photoreal) or
  G3D `tavern-stool`; or procedural frame + stripe canvas if a generic per-POI label
  board is required. G3D stall is a complete ready model.

### ER-019 Street and pedestrian-zone sign posts — P1
- **Grab3D** `traffic-sign-set` (five European road signs on posts: yield, 30,
  pedestrian crossing, parking/bus?, no-entry; 5.52x0.11x2.91 m, 10,060 tris,
  CC0) — directly usable European set; `parking-meter` (0.30x0.23x1.30 m, 7,420).
  G3D `stop-sign` (US style) and `street-name-sign` (green crossed US style) are
  wrong for Germany — reject.
- **Sketchfab:** `european_road_signs` (1,968 faces, CC-BY), `road_signs_pack`
  (69,000, 14 European signs), `weathered_signs_26` (70,592, 26 Vienna Convention
  signs), `pedestrian_euro_sign` (328), `no_entry_sign_878` (878),
  `parking_sign_436` (436) — all token available.
- **Recommendation:** procedural sign posts + canvas icon atlas is the cleanest fit
  for ER-019 (select icons from OSM `traffic_sign`/pedestrian zone, bounded atlas,
  German StVO icon set); G3D `traffic-sign-set` is a quick CC0 alternative if only
  generic European signs are needed. No token.

### ER-020 Multi-tenant directory pylon / totem — P2
- No matching pylon model. **Grab3D** `metro-information-pylon` (sky-blue modern
  metro pylon, 0.70x0.42x2.20 m, 10,636) is modern transit and off-fit for old town.
- Bonus German street prop: G3D `advertising-column` (classic green Litfaßsäule,
  1.49x1.49x3.76 m, 8,128 tris, CC0) — not requested but a strong old-town fit if
  wanted later; SF `litfassaeule` (CC-BY, 152 faces).
- **Recommendation:** procedural pylon (2-3 m pole/totem with 3-5 coloured blank/
  text arrow panels) per ER proposal. No external asset.

### ER-021 Old-town wall lanterns and decorative lamp heads — P2
- **Poly Haven** photoreal: `Lantern_01` (bronze/glass wall lantern, 0.12x0.10x0.29
  m, 33,902 tris), `industrial_wall_sconce` (9,826), `industrial_wall_lamp`
  (4,446), `wooden_lantern_01` (8,321), `street_lamp_01` (3.87 m pole, 30,610),
  `street_lamp_02` (1.68 m, 20,338).
- **Grab3D** `harbor-lamp-post` (cast-iron harbor lamp post on granite plinth,
  3.60 m, 13,632 tris) — excellent Lindau harbor/old-town fit;
  `castle-wall-sconce` (gold shield + blue enamel, 0.42x0.24x0.50 m, 7,040, ornate),
  `garden-lantern` (stake lantern 1.21 m, 7,932), `lantern-post` (wood gallows post,
  1.88 m, 12,952).
- **Sketchfab:** `street_lantern_2780` (CC-BY, 2,780 faces, "european street lantern
  in classical style", 2K PBR incl. emission), `wall_lantern_892` (892),
  `wall_lantern_5150` (5,150), `old_street_lantern` (4,140), `victorian_wall_lantern`
  (18,590) — token needed.
- **Recommendation:** PH `Lantern_01` for wall lanterns (photoreal) or G3D
  `castle-wall-sconce` if stylized; G3D `harbor-lamp-post` for decorative lamp-post
  variant; SF `street_lantern_2780` is an ideal classical European lamp head but
  token available. Decision depending on photoreal vs stylized mix and SF access.

### ER-022 Tree-pit surrounds and tree guards — P2
- **Sketchfab** `tree_grate_guard` (CC-BY, 19,448 faces, "black round slotted cast
  iron tree grate with open central metal protective trunk cage"), `tree_grate`
  (13,123, CC-BY), `tree_planter_grate` (CC-BY, 2,158, low-poly tree planter with
  grate) — exact matches but token needed.
- **Grab3D / Poly Haven:** no tree grate/guard model. ambientCG `Grate001`/`002`
  materials, PH `modular_metal_gutter` (not suitable) / `metal_grate_rusty` texture.
- **Recommendation:** procedural instanced ring/grate quad + simple guard posts (ER
  asks 0.9-1.4 m ring, negligible collider) using PH/ACG metal texture; SF grate if
  a token is provided.

### ER-023 Facade window flower boxes and hanging baskets — P2
- **Grab3D** `hanging-basket` (terracotta basket with pink flowers on 3 brass chains
  + hook, 0.32x0.30x0.45 m, 14,968 tris) — direct fit for hanging baskets;
  `flower-planter` (wood trough with soil, 1.22x0.42x0.78 m, 14,398) and
  `flower-pot` (14,793).
- **Poly Haven** `planter_box_01` (0.91 m) / `_02` (1.25 m) troughs, `potted_plant_*`,
  `shrub_03`/`04` — photoreal foliage for window boxes; no dedicated window bracket.
- **Sketchfab:** `pflanzwerk_tub` (CC-BY, 1,796, modern anthracite tub),
  `pflanzwerk_divider` (220) — not window-box specific.
- **Recommendation:** G3D `hanging-basket` + PH `planter_box_01`/`_02` with foliage
  for window boxes (or procedural bracket/box + PH plants); facade atlas overlay
  still procedural.

### ER-024 Café terrace barriers / planter windbreak screens — P2
- No dedicated 1.2 x 0.9 m wood-slat / glass / planter barrier segment found.
  **Grab3D** `wooden-fence` (3.18x0.28x1.25 m post+rail, 2,144 — not a slat screen),
  `metal-fence` (2.16x0.16x1.35 m tall vertical bars, 11,244 — too tall/ornamental),
  `flower-planter` troughs (1.22x0.42x0.78 m) usable as planter-screen modules.
  **Sketchfab** `pflanzwerk_divider` (CC-BY, 220 faces, modern 92x80x30 cm planter
  divider) — not old-town.
- **Recommendation:** procedural segments (slatted wood, planter trough + PH shrub,
  glass panel in timber posts) with seeded entrance gap and per-segment collider;
  optionally reuse G3D `flower-planter` for the planter segment. No external asset
  delivers the requested set.

### ER-025 Wall-mounted menu display cases — P2
- No small wall glass menu case. **Grab3D** `museum-glass-display-case`
  (1.28x0.77x1.45 m brass-framed floor case, 17,976 — wrong size/type),
  `notice-board` (1.90x0.35x2.02 m outdoor, 5,712), `menu-board` (US diner 1.51 m).
  **Poly Haven** `hanging_picture_frame_01` (0.59x0.84 m frame, 2,586),
  `fancy_picture_frame_01/02`, `standing_picture_frame_02` — frames only, no glass
  case/paper.
- **Recommendation:** procedural shallow box + glass/paper canvas texture (0.5x0.8 m
  at 1.4-1.7 m, no collider) using content text or generic lines. No external asset.

## Cross-cutting notes
- **Style split:** Poly Haven = photoreal CC0, few street-furniture shapes; Grab3D
  = bright stylized CC0, broad prop coverage, direct GLB; Sketchfab = several best
  German authentic models (Biergarnitur, Post Box, red/white bollard, classical
  lantern, tree grate) but all are **CC Attribution** and downloads require a
  Sketchfab account/token; ambientCG = CC0 materials/decals only.
- **Mixing caveat:** do not mix photoreal PH props with saturated G3D props in the
  same cluster without a deliberate style decision; the engine currently renders
  Grab3D characters (readable/stylized) and Poly Haven textures, so either could
  work, but per ER a single family is cleaner.
- **Procedural-only ERs (no external mesh needed):** 003, 005 (or G3D/PH fabric),
  007, 009, 012 (bracket optional), 019 (optional G3D), 020, 022 (optional SF),
  024, 025.
- **Open questions for owner (see chat report):** style route (photoreal PH vs
  stylized G3D), Sketchfab token + CC-BY credits for the few authentic German
  gems, bin choice, post-box branding choice, beer-garden set choice, and which
  paving textures to integrate.
