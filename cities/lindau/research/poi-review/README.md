# POI reference review — Lindau island (reference only)

Collected 2026-12-30 for the POI streetscape review requested by the owner. 39 representative named POIs from the built chunks were sampled (`sample.json`); Mapillary and Panoramax candidates within 70 m were reviewed (70 candidates on exploratory sheets, best frame per POI curated). 36 of 39 POIs had usable photo coverage; Seehafen Café Graf, Netto City and Löwendenkmal had none within 70 m. Wikimedia Commons and official web pages filled some context gaps (`metadata.json` → `web_references`, `web_sources`).

All external files are `reference_only` (see `../../ledger.json`); they must never be used as in-game textures, decals or portraits. Contact sheets live under `qa/poi-review/` and are CC-BY-SA-4.0 compilations of Mapillary/Panoramax photos (resized/compiled = adapted); Wikimedia Commons images keep their own licences.

**Demo branding warning:** the real OSM names/brand wordmark colours now present in `../../content/businesses.json` are for internal streetscape evaluation only (`demo_real_branding: true`). They must be replaced with invented names/colours before any public release (AGENTS.md R3). No logo image files were added; only text and hex colours.

## Files

- `metadata.json` — full method, per-photo source URL, author, capture date, heading/distance, evidence quality and observed props; web references/sources.
- `sample.json` — sampled POIs with OSM tags, chunk, coordinates and ranked photo candidates.
- `props-ranking.json` — ranked prop/asset requests mirrored into `ENGINE_REQUESTS.md` (ER-002..ER-025).
- `photos/web_marktplatz_1..3.jpg` — Wikimedia Commons context photos of Marktplatz.
- `../../qa/poi-review/contact-sheet-1..3.jpg` — curated Mapillary/Panoramax contact sheets.
- `../../qa/poi-review/REPORT.md` — findings, inventory gaps and ranked list.

## Curated photo index

| Sheet / file | POI | Source ID | Author | Date | Quality |
|---|---|---|---|---|---|
| `contact-sheet-1.jpg` | 01 Kunst Café | mapillary `29841676` | aceini | 2018-10-26 | clear |
| `contact-sheet-1.jpg` | 02 Café Mokka | panoramax `fdbc5578` | Moosh | 2026-05-01 | context |
| `contact-sheet-1.jpg` | 03 Sünfzen | mapillary `92108314` | aceini | 2018-10-26 | clear |
| `contact-sheet-1.jpg` | 04 Zum Alten Rathaus | mapillary `20082557` | maturion | 2017-03-03 | context |
| `contact-sheet-1.jpg` | 05 Engelstube | panoramax `fdbc5578` | Moosh | 2026-05-01 | context |
| `contact-sheet-1.jpg` | 06 Boto Sushi | mapillary `48521705` | maturion | 2017-03-03 | clear |
| `contact-sheet-1.jpg` | 07 Dolce Vita | mapillary `48470068` | maturion | 2017-03-03 | clear |
| `contact-sheet-1.jpg` | 08 Nordsee | mapillary `39117507` | VIA_KK | 2024-01-01 | context |
| `contact-sheet-1.jpg` | 09 Lindauer Bräustube | panoramax `3039909f` | Moosh | 2026-05-01 | context |
| `contact-sheet-1.jpg` | 10 Lindauer Hof | mapillary `31113911` | elch | 2016-03-26 | context |
| `contact-sheet-1.jpg` | 12 Bayerischer Hof | panoramax `3cf5feff` | Moosh | 2026-05-01 | context |
| `contact-sheet-1.jpg` | 13 Alte Werft | mapillary `50369936` | meskalin | 2019-05-28 | context |
| `contact-sheet-2.jpg` | 14 Biergarten "Zur Alten Werft" | mapillary `24986337` | meskalin | 2019-05-28 | clear |
| `contact-sheet-2.jpg` | 15 Matze's Hafenkiosk | mapillary `15357384` | meskalin | 2019-05-28 | context |
| `contact-sheet-2.jpg` | 16 Seaside Bar | mapillary `20082557` | maturion | 2017-03-03 | context |
| `contact-sheet-2.jpg` | 17 Kaffee Laden | mapillary `92108314` | aceini | 2018-10-26 | clear |
| `contact-sheet-2.jpg` | 18 Hamma Schmiedgasse | mapillary `33573545` | thmunichways | 2021-09-28 | context |
| `contact-sheet-2.jpg` | 19 Eiscafé Cristallo | mapillary `14127650` | VIA_KK | 2024-01-01 | context |
| `contact-sheet-2.jpg` | 20 Cafe/Bar/Restaurant Großstadt | panoramax `42692808` | rouelibre1 | 2025-05-09 | poor |
| `contact-sheet-2.jpg` | 21 s.Oliver | mapillary `57977496` | maturion | 2017-03-03 | context |
| `contact-sheet-2.jpg` | 22 Cecil | mapillary `28876552` | maturion | 2017-03-03 | clear |
| `contact-sheet-2.jpg` | 23 Street One | mapillary `27569626` | maturion | 2017-03-03 | clear |
| `contact-sheet-2.jpg` | 24 NKD | mapillary `51080286` | elch | 2016-03-27 | clear |
| `contact-sheet-2.jpg` | 25 REWE City | mapillary `77742437` | maturion | 2017-03-03 | context |
| `contact-sheet-3.jpg` | 26 Osiander | panoramax `fdbc5578` | Moosh | 2026-05-01 | context |
| `contact-sheet-3.jpg` | 27 Insel Apotheke | mapillary `33815888` | maturion | 2017-03-03 | clear |
| `contact-sheet-3.jpg` | 28 Schiesser Outlet Store | mapillary `59190074` | thmunichways | 2021-09-28 | clear |
| `contact-sheet-3.jpg` | 29 Tom Tailor | mapillary `39117507` | VIA_KK | 2024-01-01 | context |
| `contact-sheet-3.jpg` | 30 BONITA | panoramax `c9ff523e` | Moosh | 2026-05-01 | clear |
| `contact-sheet-3.jpg` | 31 Telekom Shop | panoramax `c9ff523e` | Moosh | 2026-05-01 | clear |
| `contact-sheet-3.jpg` | 32 TINTO Kaffeeröster | mapillary `41053570` | thmunichways | 2021-09-28 | clear |
| `contact-sheet-3.jpg` | 33 Geschenke & Souvenirs | mapillary `27569626` | maturion | 2017-03-03 | clear |
| `contact-sheet-3.jpg` | 35 Radinsel Lindau | mapillary `13071168` | maturion | 2017-03-03 | clear |
| `contact-sheet-3.jpg` | 36 Marktplatz Lindau | panoramax `3039909f` | Moosh | 2026-05-01 | clear |
| `contact-sheet-3.jpg` | 37 Cavazzen Museum | panoramax `99aaedd6` | Moosh | 2026-05-01 | clear |
| `contact-sheet-3.jpg` | 38 Neues Rathaus | panoramax `fdbc5578` | Moosh | 2026-05-01 | context |
| `web_marktplatz_1.jpg` | Web Marktplatz | Wikimedia Commons | Tilman2007 | — | CC BY-SA 3.0 |
| `web_marktplatz_2.jpg` | Web Marktplatz | Wikimedia Commons | Tilman2007 | — | CC BY-SA 3.0 |
| `web_marktplatz_3.jpg` | Web Marktplatz | Wikimedia Commons | Dguendel | — | CC BY 3.0 |

## Attribution

Mapillary and Panoramax photos: © Moosh, VIA_KK, aceini, elch, maturion, meskalin, rouelibre1, thmunichways / Mapillary & Panoramax contributors, CC BY-SA 4.0 (https://creativecommons.org/licenses/by-sa/4.0/). Contact-sheet compilation/resizing is a share-alike adaptation; per-tile credits are in `metadata.json`.
Wikimedia Commons: © Tilman2007, CC BY-SA 3.0; © Dguendel, CC BY 3.0. See `metadata.json`.
Real brands, logos, shop names and people visible in reference photos are contextual only; no photo pixels are used in-game.
