# POI streetscape review — representative POIs on Lindau island

Date: 2026-12-30 · Requested by owner: review a representative POI selection against web + Mapillary + Panoramax references, rank missing props/assets, file top requests in `ENGINE_REQUESTS.md`, and switch signs to real POI names/branding for demo use (with public-release warning).

## Coverage

- **39 POIs sampled** from built chunk `meta.json` across categories: café/restaurant/bar/ice-cream/bakery/fast-food (19), retail & services (15), culture/public/harbor/market (5). See `research/poi-review/sample.json`.
- **70 candidate Mapillary/Panoramax photos reviewed** (within 70 m, ranked by distance + heading toward POI); **36 best frames curated** into 3 contact sheets (`qa/poi-review/contact-sheet-1..3.jpg`, see metadata for per-tile source URL/author/date/licence). Three POIs had no photo within 70 m: Seehafen Café Graf, Netto City, Löwendenkmal.
- **Web check**: Wikimedia Commons API + web search. Commons thumbs were rate-limited after the Marktplatz results, so 3 Marktplatz photos were downloaded (CC BY-SA 3.0 / CC BY 3.0) and 7 official/tourism pages recorded in `research/poi-review/metadata.json` (`web_sources`) for Löwendenkmal, promenade cafés, outdoor dining and Maximilianstraße.
- **Evidence quality limits**: some nearby frames show the wrong subject (Café Mokka and Großstadt share a wall-art frame; Osiander/Café Mokka share a square shot; one Lindauer Bräustube and one Marktplatz frame is an interior/church shot). Those are marked `poor`/`context` and were not used for prop claims. Photos are daytime and mostly spring/autumn; night lighting, heaters and seasonal furniture are under-sampled. All photos are `reference_only`; real brands/people are context only.

## What the references show (recurring patterns)

1. **Furnished terraces are the #1 visual signal.** Almost every café/restaurant with outdoor seating has tables (square bistro or round) + 2-4 chairs each, often wicker/rattan or simple dark bistro chairs, grouped around parasols. The built world only has 76 `cafe_umbrella` instances (from OSM `outdoor_seating=yes`) and no tables/chairs; many parasols are closed outside service hours and come in cream, dark green, beige and burgundy, not only cream.
2. **Shop signage is mounted, not floating.** Real shopfronts use wide horizontal fascia bands above the doorway/window (black, red, cream) plus smaller perpendicular hanging signs on brackets. Current signs float at ~3.45 m with a visible gap.
3. **Shopfronts are active.** Reference ground floors have fabric awnings (red/burgundy/cream/striped, some retractable), wide glazed display windows with mullions/transoms, warm interior light, posters and door displays. Built shopfronts are uniform dark openings.
4. **The pavement is used.** A-frame chalkboard/menu boards appear at most cafés and ice-cream shops; clothing rails, postcard spinners and plant displays sit outside shops; planters/troughs, square tree boxes and large round topiary tubs define terrace edges.
5. **Paving carries much of the old-town character.** Fan-pattern cobbles in squares and lanes, small rectangular setts, larger slabs/pavement, asphalt carriageways, stone gutter/kerb strips, manhole covers and drain grates show clearly in close-ups. Current ground is one grey cracked/stone texture.
6. **Mapped street furniture exists in data but is invisible.** Built chunks contain `waste_basket` 231, `bollard` 48, `bicycle_parking` 43, `vending_machine` 30, `post_box` 5 — `props-layer.ts` only renders `tree` (841), `lamp_street` (433), `bench` (174), `wall` (563), `fountain` (11), `cafe_umbrella` (76). `car_parked` (775) is handled by a separate parked-cars layer. Bikes leaning/parked, racks, bins, bollards and signposts are visibly frequent in the references.
7. **Squares and gardens need group furniture/stalls.** Beer-garden long tables + benches under trees; timber-framed café/market stalls with striped awnings, counters and bar stools; traffic/pedestrian-zone signs; tree pits/guards; wall lanterns.

## Ranked requests (top 24) — filed as ER-002..ER-025 in `ENGINE_REQUESTS.md`

| # | ER | Request | Priority | Evidence photos (POI idx) |
|---|---|---|---|---|
| 1 | ER-002 | Café terrace tables and chairs (with existing outdoor-seating parasols) | P0 | 1, 7, 17, 22, 23, 28, 32, 33, 37 |
| 2 | ER-003 | Ground-floor shop fascia sign bands | P0 | 6, 10, 18, 22, 23, 32, 35 |
| 3 | ER-004 | A-frame sandwich boards / chalk menu stands | P0 | 1, 6, 7, 22, 23, 33 |
| 4 | ER-005 | Fabric shop awnings on ground-floor shopfronts | P0 | 6, 18, 22, 23, 24, 35 |
| 5 | ER-006 | Planter boxes, troughs and topiary tubs | P0 | 1, 18, 19, 28, 32, 35 |
| 6 | ER-007 | Café parasol variants: colours and open/closed states | P1 | 1, 2, 6, 17, 28, 30, 31, 37 |
| 7 | ER-008 | Outdoor display racks: clothes rails, postcard spinners, bucket stands | P1 | 3, 17, 22, 30, 33 |
| 8 | ER-009 | Display shop windows with mullions, lit interior and posters | P1 | 1, 22, 24, 28, 30, 32, 35 |
| 9 | ER-010 | Pedestrian paving classes: fan cobble, small setts, slabs and asphalt | P1 | 1, 6, 7, 18, 22, 24, 25, 36 |
| 10 | ER-011 | Paving details: manhole covers, drain grates and stone gutter bands | P1 | 16, 22, 24, 36 |
| 11 | ER-012 | Projecting hanging shop signs on wall brackets | P1 | 3, 6, 27, 32, 35 |
| 12 | ER-013 | Bicycle racks and parked bicycles (use existing OSM bicycle_parking) | P1 | 1, 17, 27, 35, 37, 38 |
| 13 | ER-014 | Render existing OSM waste_basket props | P1 | 8, 16, 24 |
| 14 | ER-015 | Render existing OSM bollards with old-town variants | P1 | 8, 19, 24, 28 |
| 15 | ER-016 | Render existing vending_machine and post_box props | P2 | built props data |
| 16 | ER-017 | Beer-garden long tables with benches | P1 | 14, 23, 33 |
| 17 | ER-018 | Outdoor café/bar stall canopy with bar tables and stools | P1 | 28, 37 |
| 18 | ER-019 | Street and pedestrian-zone sign posts | P1 | 6, 18, 19, 23, 25, 35 |
| 19 | ER-020 | Multi-tenant directory pylon / shop totem sign | P2 | 25 |
| 20 | ER-021 | Old-town wall lanterns and decorative lamp-head variants | P2 | 15, 16, 17 |
| 21 | ER-022 | Tree-pit surrounds and tree guards on paved ground | P2 | 1, 16, 28, 36 |
| 22 | ER-023 | Facade window flower boxes and hanging baskets | P2 | 1, 18, 28 |
| 23 | ER-024 | Café terrace barriers / planter windbreak screens | P2 | 1, 28 |
| 24 | ER-025 | Wall-mounted menu display cases | P2 | 32 |

Priority = impact on streetscape fidelity × how often it appears in the sample × feasibility/data readiness (P0 first). ER-001 already covered the coarse paving/shopfront/planter/bike-rack gap from the Maximilianstraße comparison; ER-010/ER-005/ER-006/ER-013 refine those with concrete variants and measurements from this larger sample.

## Real names / brandings for demo

`content/businesses.json` now uses real OSM POI names and brand trade-dress sign colours through an explicit `demo_real_branding: true` opt-in (schema, engine parser/renderer and validator support): 63 entries (all 42 existing entries replaced + 21 named POIs from this review sample); names verified against the cached OSM XML (one truncated to the 40-char sign limit), colours/fonts/styles approximated from OSM tags and the reference photos. 34 of the 63 entries place onto a facade in the current build; the other 29 are skipped by the existing placement rule (linked building has no wall metadata, or unlinked POI more than 5 m from a wall). Runtime content only — no rebuild needed and no third-party logo image files are used, only text and hex colours. **This is DEMO ONLY.** Real brand names, wordmarks and trade-dress colours have unknown trademark/logo licensing for redistribution and must be replaced with invented names/colours before any public release (AGENTS.md R3); `.json` carries a top-level notice, the engine logs `console.warn`, and `tools/validate.py` emits a `RuntimeWarning`. Details and removal steps: `DECISIONS.md` and `PLAYBOOK_FEEDBACK.md`.

## Reproduction

`pipeline/.venv/bin/python tools/validate.py lindau` · `pipeline/.venv/bin/python tools/guard_engine.py` · `python3 tools/task.py check`. Capture/candidate scripts were ad-hoc under `/tmp` and are summarized in `research/poi-review/metadata.json` (method).
