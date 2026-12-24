# Maximilianstraße — Lindau street reconstruction (Three.js)

A browser-native, first-person 3D walkthrough of a 230 m section of Maximilianstraße, Lindau. The primary build is **Three.js** (`index-three.html`) on **WebGL** for predictable support in iPad Safari — see `agents/decisions/rendering-engine-threejs.md` in the homelab repo for the decision record. The older **Babylon.js 9.40.0** build (`index.html`) is kept frozen as a reference; do not develop against it.

## Georeferencing frame (important)

All imported datasets share one frame, defined in `scripts/geoframe.py`:

- Origin: midpoint of the mapped Maximilianstraße pedestrian section (OpenStreetMap way 54613401), UTM32N E 551462.5 / N 5266103.6. The earlier per-converter origin (47.54705, 9.68545) was ~115 m east and ~83 m north of the street and has been replaced.
- Rotation: the street's principal axis (bearing 70.61° clockwise from north, fitted to the way geometry) becomes the game Z axis; X is perpendicular. The real street deviates from this straight axis by up to ~9 m — imported LoD2 geometry keeps the true curvature.
- Vertical datum: shared median ground elevation 401.210 m (DHHN2016), reused by both the LoD2 and DGM1 converters.

Measured from the imported LoD2 ground surfaces: building face-to-face street width has a median of 15.1 m but varies ~9–20 m along the section. Re-run all three importers after any change to `geoframe.py`, then `scripts/validate_import.py` for the top-down QA plot in `references/validation/`.

## Run it

From this folder:

```bash
python -m http.server 8000
```

Open `http://localhost:8000/index-three.html` on the same machine. To test on an iPad on the same Wi-Fi, open `http://<computer-LAN-IP>:8000/index-three.html` in Safari. The Three.js runtime is loaded from a CDN, so the browser needs internet access on first load. No server-side game runtime is required.

### iPad controls

- Left thumb joystick: walk.
- Drag on the right half of the screen: look around.
- Hold **RUN**: move faster.
- **RESET VIEW**: return to the start.

Desktop: WASD / arrow keys, mouse drag, Shift to run.

## Current state (Three.js build)

- **Measured geometry:** 176 Bavarian LoD2 buildings with enforced outward winding (converter-level fix; signed-volume verified), DGM1 terrain grid, OSM road/places/trees.
- **Windows:** ~2400 PIP-validated recesses (street walls and cross-street gables) with an 8-variant interior atlas (curtains, blinds, lit rooms), white surrounds, lintels, sills, granite plinth bands.
- **Street life (`src/streetlife.js`):** OSM-driven shop signs, storefronts with lit interiors and cream cloth awnings, geranium boxes under street sills, benches/planters/parasols/trees, OSM fountains.
- **Materials:** Poly Haven PBR textures (CC0) with world-scale UVs; saturated roughcast palette.
- **Lighting:** warm late-afternoon directional sun with PCF shadows, hemisphere fill, sky-gradient dome, ACES tone mapping.
- **Perf:** merged box batches, non-casting detail geometry, automatic quality downgrade on slow devices.

## Import real-world data

The project runs without imported datasets, but its buildings are then a detailed procedural approximation. To use actual building footprints and heights, import public data below.

### 1. OpenStreetMap footprints and street context

```bash
python -m pip install requests
python scripts/fetch_public_data.py
```

This queries public Overpass servers and writes:

- `assets/osm-buildings.json` — mapped building outlines and OSM height/level tags where present.
- `assets/osm-scene.json` — road/path geometry and mapped places.
- `references/commons/` — reference photos from Wikimedia Commons, with a licence/author manifest. These are references only; they are not automatically used as textures.

The game uses OSM polygons instead of its procedural building row when the file is present. If a building has no recorded height, its height is estimated from storeys or a conservative default.

### 2. Bavarian LoD2 3D buildings

1. Open the official [Bavarian LoD2 OpenData page](https://geodaten.bayern.de/opengeodata/OpenDataDetail.html?pn=lod2).
2. Download the CityGML tile(s) covering the Maximilianstraße corridor. The product is CityGML in EPSG:25832 and is published under CC BY 4.0.
3. Unpack `.gml` / `.xml` files into `data/lod2/`.
4. Run:

```bash
python -m pip install pyproj
python scripts/import_lod2_citygml.py
```

The converter keeps wall, roof and ground surfaces and subtracts the median ground-surface elevation from all heights. This prevents the previous problem where buildings could float at their absolute elevation (roughly hundreds of metres above the game origin). The lightweight converter uses a triangle fan and ignores interior rings; unusual concave polygons may need repair in a GIS tool.

### 3. Bavarian DGM1 terrain

1. Open the official [Bavarian DGM1 OpenData page](https://geodaten.bayern.de/opengeodata/OpenDataDetail.html?pn=dgm1).
2. Download the 1 km GeoTIFF tile(s) covering the street and place them in `data/dgm1/`.
3. Convert them:

```bash
python -m pip install rasterio numpy pyproj
python scripts/import_dgm1_geotiff.py
```

This writes `assets/terrain-grid.json` using a 2 m sample grid. Run the LoD2 converter first when possible: the DGM converter then reuses the LoD2 vertical offset so the terrain and building surfaces share a common elevation reference. DGM1 is a bare-earth terrain model; it does not include buildings or trees.

## Data sources and attribution

**Repository contents:** git carries text files only (source, scripts, generated
JSONs, photo attribution). The binary assets are rebuilt from their authoritative
sources: `python3 scripts/fetch_binary_assets.py` (Poly Haven 1k textures, CC0)
and `python3 scripts/fetch_public_data.py` (Commons photos + ATTRIBUTION.json).
The 50 MB LoD2 source tile (`data/lod2/*.gml`) stays out of git — see
`data/lod2/README.txt`; `scripts/import_lod2_citygml.py` regenerates
`assets/lod2-buildings.json` from it.

- **OpenStreetMap:** © OpenStreetMap contributors, ODbL 1.0. https://www.openstreetmap.org/copyright
- **Bavarian LDBV LoD2:** CC BY 4.0. © Bayerische Vermessungsverwaltung (LDBV). https://geodaten.bayern.de/opengeodata/OpenDataDetail.html?pn=lod2
- **Bavarian LDBV DGM1:** CC BY 4.0. © Bayerische Vermessungsverwaltung (LDBV). DGM1 is distributed in EPSG:25832 GeoTIFF tiles and uses DHHN2016 heights. https://geodaten.bayern.de/opengeodata/OpenDataDetail.html?pn=dgm1
- **Wikimedia Commons references:** each downloaded file has its own author/licence/source record in `references/commons/ATTRIBUTION.json`. Do not redistribute or texture with an image without checking its licence.
- **Poly Haven textures (`assets/textures/`):** CC0 (public domain). `damaged_plaster`, `clay_roof_tiles_03`, `cobblestone_floor_03` (diffuse/normal/ARM, 1k JPG) from https://polyhaven.com/a/. No attribution required; recorded here anyway. Used by the Three.js build (`index-three.html`); the Babylon reference build keeps its procedural textures.

## Street-life module (Three.js build only, `src/streetlife.js`)

Everything on the street is data-driven or photo-grounded — no invented content:

- **Shop signs** use real OSM POI names/positions (40 named POIs in the corridor; 15 have a matchable street-facing LoD2 wall). All sign faces render from one canvas atlas → one draw call. Unmatched POIs are on side streets, frontage gaps, or ambiguous on-street nodes and are deliberately skipped rather than force-placed on the wrong building.
- **Trees** come from real OSM `natural=tree` nodes (`assets/osm-trees.json`, fetched by `scripts/fetch_public_data.py`).
- **Fountains** are the named OSM fountains (Trommlerbrunnen, Maximilianstraße 20).
- **Furniture** (white-globe lamps, slat benches, stone planters with red flowers, steel bin trio, café parasols) is styled after the licensed reference photos in `references/commons/` but placed on a regular layout, not from surveyed positions.

## Accuracy and remaining limitations

This version is a materially better browser prototype, not a survey-grade digital twin. The procedural fallback now has the right overall street proportions, but its individual parcels and facades are still invented approximations. The most meaningful accuracy gain comes after importing OSM and LoD2: footprints and roof/building massing then come from real mapped/geospatial data. DGM1 improves the ground slope.

Still not implemented: building-specific photogrammetric facades, interior spaces, real pedestrian/vehicle simulation, traffic rules, weather/time-of-day controls, complete adjacent blocks, detailed vegetation and a full island-scale world. Actual facade realism requires licensed street-level imagery or manually modelled buildings one by one. The browser build is tuned for a high-end iPad but performance will vary with device generation, browser tab memory and the size of imported CityGML tiles.

## Technical notes

- Engine: Three.js via CDN in `index-three.html`; Babylon.js 9.40.0 pinned in `index.html` (frozen reference).
- Rendering: WebGL baseline. Neither build requires WebGPU, for iPad Safari compatibility.
- No Node build step, backend or user account required.
- CDN use is suitable for this experimental prototype. For a public production deployment, self-host the runtime package rather than depending on a third-party CDN.
