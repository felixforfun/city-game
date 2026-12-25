# A2 — Runtime world (three.js)

Goal: `http://localhost:5173/?city=<c>` streams the city around the player at the profile's budget, looks like a place (facades, roofs, ground, water, trees, sky), and exposes debug and test hooks.
Inputs: `02-conventions.md` (chunk files), `04-gates-scorecards-budgets.md` (budgets), `cities/_fixture/build/` (from A1).

### A2.1 App shell and profiles  🟡
Do: parse URL params `city spawn mode activity mission shot bench probe debug profile lang time weather seed`. Profiles in `core/profiles.ts`:

| setting | desktop | tablet |
|---|---|---|
| pixel ratio cap | 1.8 | 1.5 |
| shadow map | 2048 | 1024 |
| L0 / L1 distance | 300 / 1000 m | 220 / 700 m |
| far plane / fog end | 4000 m | 2500 m |
| prop density | 1.0 | 0.6 |
| antialias | true | false (rely on pixel ratio) |
| crowd: pedestrians per 100 m of footway, max animated within 60 m | 1.5, 120 | 1.0, 60 |

Renderer: port legacy settings (ACES filmic, sRGB output, PCF soft shadows). Loop: fixed-step physics accumulator at 60 Hz (max 5 steps per frame), render every animation frame; pause on hidden tab; resize handling; WebGL failure panel.
Check: `?profile=tablet` changes the settings (visible in the debug overlay).

### A2.2 Pack loader and chunk streamer  🔴
Do: `CityPack.load(city)` fetches `build/manifest.json`, `content/**` index, i18n. `ChunkStreamer.update(pos, vel)`:
1. Desired LOD per chunk by distance to the player (profile thresholds) and chunk tier (a background chunk never loads L0). Entries in `manifest.large` are handled like chunks, using the distance to their bounding box.
2. Priority = distance − 0.5 × (velocity · direction-to-chunk) × 2 s lookahead.
3. At most 4 concurrent fetches; GLB via `GLTFLoader` + `MeshoptDecoder`; terrain decoded in a worker.
4. Swap LODs without popping holes: keep the old LOD until the new one is in the scene.
5. LRU cache of recently unloaded chunks (cache key = chunk id **and** lod, otherwise a cached L0 is returned for an L1 request) (default 12); dispose geometry, materials and textures; assert with `renderer.info.memory` in debug.
6. Emit events `chunk:loaded`, `chunk:unloaded` (physics colliders subscribe, A3.1).
Check: e2e: fly a 3 km straight line on the fixture at 30 m/s; no frame > 50 ms caused by loading (bench overlay), memory returns to within 10 % after flying back.

Version note (first execution): three r188 has no `PCFSoftShadowMap`, and the default shadow-camera far plane (500 m) clips a city-scale sun; use near 50 / far 2000 and `normalBias` 0.5. Verify removed APIs against the installed version (R8).

### A2.3 Terrain  🟡
Do: grid geometry from `terrain.bin` (+ 2 m skirts on all edges), normals from the heightfield; ground material samples `ground.png` (nearest) with blending at class borders; one CC0 texture set per class (Poly Haven/ambientCG, ledgered in `engine/assets/ledger.json`); world-scale UVs; slope-based rock blend above 35°.
Check: shot sheet on fixture: hill, river valley, park lawn, plaza visible; no cracks between LODs.

### A2.4 Facade and roof materials  🔴
Do: extend `MeshStandardMaterial` via `onBeforeCompile` (keeps lighting and shadows):
1. Inputs: `uv` (metres along/up the wall), `uv1` (wall length, wall height), `_style` (style index), vertex colour (tint), uniforms (time of day, lit ratio).
2. Floor index = floor((v − groundFloorHeight) / floorHeight) + 1; bay = floor(u' / bayWidth) where u' centres the bays on the wall with margins (needs wall length).
3. Inside each cell draw window (glass + frame + optional shutters + sill) from a **style atlas**; ground floor uses door/shopfront variants when the building links to a shop.
4. Night: windows emissive when `hash(bid, floor, bay) < litRatio(time)`.
5. Style catalog `engine/assets/facades/styles.json`: generic styles (`plaster_old_town`, `gruenderzeit_stone`, `timber_frame`, `modern_render`, `postwar_block`, `brick_industrial`, `villa`, `glass_office`) with parameters (floor height, bay width, window w/h, frame colour, shutters, sill, plinth, cornice). The atlas is painted on a canvas at load from those parameters (port the legacy window-interior atlas idea).
6. Write `schemas/identity.schema.json`: palettes (hex lists), style mix rules (by building function/type, district, age), roof material rules, catalog variant mapping. City packs fill `content/identity.json` (B4).
7. Roofs: CC0 tile/slate/metal/bitumen textures with world UVs, tints from palette.
Check: fixture buildings show aligned window grids on all wall orientations (not just one axis), no windows across wall edges, lit windows at night; desktop budget holds with 2,000 buildings in view (synthetic stress scene).

### A2.5 Roads, sidewalks, plazas, rail  🟡
Do: materials per surface class (asphalt, sett/cobble — the legacy build found ~15 cm setts read right — paving, gravel), curbs as a darker band at sidewalk edges, rail ballast and steel. Lane markings optional (only if A1.5 emitted them).
Check: shot sheet.

### A2.6 Water  🟡
Do: water meshes from the build at their level; shader with two scrolling normal maps, fresnel towards sky colour, depth tint from terrain depth (pass the heightmap as a texture per chunk or sample a coarse depth texture baked by the pipeline), shoreline foam where depth < 0.5 m. No planar reflections on tablet; optional on desktop.
Check: fixture pond and river look like water from street and aerial views.

### A2.7 Props and vegetation  🟡
Do: `engine/assets/catalog.json` maps catalog id → model path, collider shape, LOD distances, castShadow, and per-city variant slots. One `InstancedMesh` per type per chunk. Trees: 3–6 CC0 models plus billboard impostors beyond 150 m (rendered at load). Parked cars use the vehicle models as static instances. Port the legacy batch helper for odd props.
Check: draw calls for a full fixture chunk ≤ 60.

### A2.8 Environment: time of day, weather, night  🟡
Do: three.js `Sky` addon; sun direction from time of day; hemisphere + directional light whose shadow camera follows the player (snap to texels to avoid shimmer); fog per weather; presets dawn, day, golden hour, dusk, night; rain (instanced streaks around the camera, darker and glossier roads); street lamps emissive at dusk with sprite glows, at most 8 real point lights near the player.
Check: `?time=21:30&weather=rain` renders a wet night street on the fixture.

### A2.9 Landmarks hook  🟡
Do: `LandmarkLayer` asks the A8 builder for each landmark in loaded chunks (spec → merged meshes) or loads `model.glb` for `external_glb` landmarks; places them at their anchor. Replaced LoD2 buildings are already absent from the build (A1.7 step 8).
Check: fixture landmark appears at its anchor; the replaced building is gone.

### A2.10 Minimap and map  🟡
Do: rotating minimap (radius 150 m; tiles from the build), full-screen map (pan, zoom, markers: activities, missions, discovered landmarks, spawns, collectible hints), GPS route on the road graph (A* by length, respecting oneway for cars) drawn on both maps and as a faint ground ribbon.
Check: route between two fixture POIs follows streets.

### A2.11 Quality scaler  🟢
Do: port the legacy auto-downgrade (measure 9 s windows; if average frame > 21 ms on tablet, reduce pixel ratio, then shadows, then prop density); settings menu override.
Check: forced slow mode (`?debug=1` throttle) triggers the downgrade.

### A2.12 Debug tools and test API  🟡
Do: `?debug=1` opens lil-gui: time, weather, teleport to POI/landmark/spawn, chunk borders, wireframe, collider view, free camera. **Position picker**: click → prints and copies a `place` JSON snippet in 02-conventions format (`{"pos":[x,z],"src":"picker:<date>"}` plus the nearest POI and entrance ids). `window.__game`: `ready()`, `teleport(place)`, `setCamera(shotId)`, `stats()`, `spawnVehicle(defId, place)`, `probe(points)`, `mission.completeStep()`, `activity.forceEnd(result)`.
Check: e2e calls each API on the fixture.

### A2.13 Shot and bench modes  🟡
Do: `?shot=<id>` reads `cities/<c>/qa/shots.json` (`{id, pos:[x,y,z], target:[x,y,z], fov, time, weather}`), waits until streaming is idle and 2 frames rendered, sets `document.title = "SHOT_READY"`. `?bench=1` flies `qa/bench-path.json` (list of places + durations) and posts results (fps p50/p95, max frame, draw calls, triangles, heap if available, load time, bytes) to `window.__benchResult`.
Check: A7.4 can capture a fixture shot sheet and a bench result.

Done when (A2): the fixture city streams, renders, and passes A7's shot and bench tasks within the desktop budget.
