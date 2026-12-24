# 03 — Data sources, licences, attribution

Rule: every dataset used goes into `cities/<c>/sources.lock.json` (written by the pipeline: url, retrieved, sha256, CRS, vertical datum, licence id, exact attribution text, `modified: true`). Every non-data asset goes into `cities/<c>/ledger.json` or the engine's `engine/assets/ledger.json` (R4). Verify licence and required attribution wording **on the product page at download time** and copy it exactly; the tables below tell you where to look, not what to paste.

## Decision tree per city

1. **Base vectors: OpenStreetMap (always).**
   - Area ≤ 4 km² and quick iteration: Overpass API (cache responses; respect fair use; try the fallback endpoints).
   - Anything larger: the smallest Geofabrik extract containing the area (select automatically from `https://download.geofabrik.de/index-v1.json`), then `osmium extract -p area.geojson`.
2. **3D buildings.**
   - Germany: state LoD2 CityGML (all 16 states publish it free; see table).
   - Other countries with open CityGML/CityJSON LoD2 (e.g. Netherlands 3DBAG, Switzerland swissBUILDINGS3D, Japan PLATEAU, Vienna, Poland, Luxembourg): generic CityGML/CityJSON adapter. Discovery list: `https://github.com/OloOcki/awesome-citygml`.
   - Otherwise: OSM footprints with `height`, `building:levels`, `roof:*`; fill missing heights from Overture Maps buildings (ODbL); then defaults by building type (A1.8).
3. **Terrain.**
   - Germany: DGM1 (1 m) from the state (all states publish it free).
   - Other national DTMs where open (e.g. swissALTI3D, AHN, IGN RGE ALTI, England's EA LIDAR DTM, USGS 3DEP).
   - Fallback: Copernicus DEM GLO-30 (global, ~30 m). It is a surface model (includes buildings and trees): A1.4 masks buildings and smooths. FABDEM removes buildings but is non-commercial (CC BY-NC-SA); avoid it if you may ever publish commercially.
   - Background tier across borders (e.g. Alps behind Lake Constance): GLO-30 is fine.
4. **Land cover gaps**: OSM landuse/natural first; ESA WorldCover 10 m (CC BY 4.0) only where OSM is empty.
5. **Water levels**: an official gauge (Germany: pegelonline.wsv.de for federal waterways, state gauge services for lakes) recorded as a fact; otherwise the DEM median inside the water polygon, flagged as estimated.
6. **Landmarks and culture**: Wikidata (CC0; SPARQL), Wikipedia (CC BY-SA; facts with citations, never copy text into the game beyond a few words), Wikivoyage (CC BY-SA; "See/Do/Eat" sections are gold for activities), heritage lists, the official city and tourism sites (facts only).
7. **Reference photos**: Wikimedia Commons (licence per file), Mapillary (CC BY-SA 4.0, free token), Panoramax (licence per instance), your own photos (best). Default usage `reference_only`: used to model, never shipped. If a photo becomes a texture or decal, its licence must allow it and the ledger records the derivative.
8. **Generic assets** (engine-level, reused by all cities): textures Poly Haven and ambientCG (CC0); models Kenney and Quaternius (CC0); characters Microsoft Rocketbox (MIT) and Quaternius (CC0) — the two people sources Ruhrside credits; Poly Pizza (licence per model); audio Kenney (CC0), Freesound (prefer CC0; CC BY needs credit); fonts Google Fonts (OFL).

## Germany: state data

All 16 states publish LoD2 CityGML free of charge and allow commercial use, but delivery and licences differ. Per a September 2026 survey (deukos.de/blog/lod2-gebaeudemodelle-deutschland): tiles in NRW, Niedersachsen, Schleswig-Holstein, Brandenburg, Bayern, Thüringen, Rheinland-Pfalz, Sachsen; county packages in Hessen; one state-wide ZIP in Hamburg. Licences are dl-de/zero-2-0 (NRW, Berlin), dl-de/by-2-0 (nine states) or CC BY 4.0 (five states); the attribution licences also require noting that the data was modified. Brandenburg, Berlin, Sachsen and Mecklenburg-Vorpommern deliver UTM 33 (EPSG:25833); mixing that with UTM 32 data without reprojection silently loses buildings. DGM1 is open in all states.

| State | LoD2 / DGM1 entry point | Notes |
|---|---|---|
| Bayern (BY) | geodaten.bayern.de/opengeodata (products `lod2`, `dgm1`) | CC BY 4.0; LoD2 2 km tiles, DGM1 1 km GeoTIFF; EPSG:25832, DHHN2016. Lindau prototype used these. |
| Nordrhein-Westfalen (NW) | opengeodata.nrw.de/produkte/geobasis/3dg/lod2_gml/ and …/hm/ (DGM1) | dl-de/zero-2-0; 1 km tiles in plain directory listings (easy to automate). Ruhrside used NRW data. |
| Hessen (HE) | gds.hessen.de → Downloadcenter (3D-Gebäudemodelle LoD2, DGM1) | free since Feb 2022; LoD2 as county packages (Wiesbaden is a county-free city: check its package); Datenlizenz Deutschland (verify which variant on the product page). Likely a manual download. |
| Baden-Württemberg (BW) | lgl-bw.de → Produkte → 3D-Gebäudemodelle | open data; verify licence and download path. |
| other states | adv-online.de → Produkte → 3D-Gebäudemodell (links every state product) | check CRS (UTM 33 states) and licence. |

Adapters that cannot be automated use manual mode (A1 adapter interface): the CLI prints exactly which files to download and where to put them (`cities/<c>/cache/manual/<source-id>/`); the agent writes `WAITING FOR HUMAN: manual download` in STATUS.

## API etiquette (put in every adapter)
- Send a descriptive `User-Agent` with a contact address (from `.env`), cache every response, retry with backoff.
- Nominatim: at most 1 request per second, only for geocoding a handful of names.
- Overpass: at most 2 concurrent queries, timeouts ≤ 180 s, fall back to other public endpoints, prefer Geofabrik for big areas.
- Wikidata SPARQL: ≤ 1 query per second, keep queries bounded (box or radius).
- Commons / Wikipedia API: use `maxlag`, batch titles, cache.
- Mapillary: token in `.env` (R14), small radius queries only.

## Licence obligations (practical summary, not legal advice)

| Licence | You must | Where |
|---|---|---|
| ODbL (OSM, Overture buildings) | show "© OpenStreetMap contributors" in the game (map corner and credits); if you publish derived *data* files (e.g. POI/road JSON in the build), make them available under ODbL | credits, map UI, `build/LICENSE-DATA.txt` |
| CC BY 4.0, dl-de/by-2-0 | exact attribution text, licence link, note that data was modified | credits, `sources.lock.json` |
| dl-de/zero-2-0, CC0 | nothing required; credit anyway | credits |
| CC BY-SA (Commons, Mapillary, Wikipedia text) | reference-only use: nothing ships; a shipped derivative (texture, decal, quoted text) must be attributed and shared alike | ledger `usage` |
| MIT (Rocketbox) | include the licence text | credits |
| OFL (fonts) | include the licence | credits |

`tools/credits.py` generates the credits screen and `ATTRIBUTION.md` from `sources.lock.json` and the ledgers (A7.8). A build with a ledger gap fails `make check`.
