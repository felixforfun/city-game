# A6 — Activity archetypes (reusable minigames)

An **archetype** is engine code; an **activity** is a city JSON file that instantiates an archetype with places, parameters and local flavour. Ruhrside's long activity list is the model: many activities, fewer mechanics. Build archetypes once; reskin them per city.

## Contract
```ts
export interface ArchetypeModule<P> {
  id: string;                               // 'checkpoint_race'
  version: number;
  paramsSchemaPath: string;                 // schemas/archetypes/<id>.json (also used by tools/validate.py)
  requirements(params: P): Requirement[];   // also implemented in tools/spatial_check.py
  create(ctx: ActivityContext, params: P): ActivityRun;
}
export interface ActivityRun {
  start(): void; update(dt: number): void;
  status(): 'running' | 'success' | 'fail';
  metric(): number;                         // matches medals.metric in the activity file
  hud(): HudState; dispose(): void;
}
```
Placement requirement vocabulary (shared by engine and `spatial_check.py`): `on_road{class_min}`, `on_footway`, `on_water{min_depth}`, `water_path{min_depth, step_m}`, `open_ground{radius, max_slope}`, `descent{min_avg_grade, min_len}`, `air{min_alt}`, `in_district{id}`, `near{category, max_dist}`, `route{mode, min_len, max_len}`, `clear{radius}`.

Each archetype task: write the module, its params schema, its requirements, a fixture activity, a flow test (headless or e2e via `window.__game`), and a "how to reskin" note in `engine/src/activities/<id>/README.md`.

## Catalog

| # | id | What | Ruhrside analogue | Size | Tier |
|---|---|---|---|---|---|
| 1 | `checkpoint_race` | race through checkpoints by car, bike, boat, plane, heli, soapbox, parachute or on foot | soapbox downhill, skydive rings | S | 🟡 |
| 2 | `delivery_run` | pick up at A, deliver to B (one or many stops), optional fragile cargo and timer | parcel delivery by car | S | 🟡 |
| 3 | `photo_hunt` | photograph listed landmarks or details with a camera mode | | S | 🟡 |
| 4 | `collect_hunt` | find N hidden items in an area with a hot/cold radar | | S | 🟢 |
| 5 | `quiz_tour` | walk/ride to landmarks and answer questions built from verified facts | | S | 🟢 |
| 6 | `precision_park` | park, dock or land inside tolerance (pos, heading, speed) | | S | 🟡 |
| 7 | `stunt_jump` | hit a ramp, land in a zone; score distance and air time | | S | 🟢 |
| 8 | `taxi_fare` | pick up a passenger, drive to the destination; speed and comfort score | taxis | M | 🟡 |
| 9 | `sliding_block_puzzle` | untangle a jammed car park (Rush-Hour style grid) | jammed car park | M | 🟡 |
| 10 | `food_stand` | serve a queue of customers local food under time pressure | currywurst stand | M | 🟡 |
| 11 | `spray_clean` | paint away a mask texture with a spray (graffiti, hull, statue, snow) | blast graffiti off a wall | M | 🟡 |
| 12 | `extinguish` | spray variant against spreading fires | put out a fire | M | 🟡 |
| 13 | `throw_targets` | throw items to moving targets (crowd, doors, baskets) | fling sausages to a crowd | M | 🟡 |
| 14 | `minigolf` | putting course built from parts | minigolf record | M | 🟡 |
| 15 | `escort_follow` | follow or tail a vehicle inside a distance band | | M | 🟡 |
| 16 | `crane_stack` | operate a crane, stack containers on a barge that tilts | harbour crane | L | 🔴 |
| 17 | `sling_load` | carry a load under a helicopter to a target | garden shed by helicopter | L | 🔴 |
| 18 | `moving_platform_run` | run and jump along a moving train (or ferry) | train roofs | L | 🔴 |

Implementation order: 1, 2, 3 (MA1) → 4, 5, 6, 7 → 10, 9, 11, 13, 14 → 8, 12, 15 → 16, 17, 18.

## Archetype specs (key parameters, requirements, scoring)

**checkpoint_race**: `vehicle`, `checkpoints` (places) *or* `route` {from, to, mode} (auto checkpoints every 120–250 m along the road graph), `laps`, `radius_m`, `ghost` (bool). Requirements by vehicle: car/bike → `on_road` for every checkpoint and a `route`; boat → `on_water{min_depth: 1.5}` + `water_path`; soapbox → `descent{min_avg_grade: 0.03, min_len: 400}`; plane/heli/parachute → `air{min_alt: 30}`. Metric `time_s`, lower is better.

**delivery_run**: `vehicle`, `stops` [{pickup: place, dropoff: place (entrances preferred), item}], `fragile`, `damage_limit`, `time_limit_s`. Requirements: every stop reachable by the mode (`route`). Metric `time_s` or `score` (time bonus − damage).

**photo_hunt**: `targets` [landmark/poi ids], `time_limit_s`? Valid photo when the target's bounding box covers ≥ `min_screen_frac` of the frame, its centre is within the middle 60 %, and an occlusion ray hits it. Metric `count`/`time_s`.

**collect_hunt**: `items` (places), `area` (place + radius), `radar` (bool), `time_limit_s`. Requirements: each item `on_footway` or `open_ground`, `clear{radius: 1}`.

**quiz_tour**: `stops` [{place, question_key, answers_keys[4], correct, fact}]. Validator: every question references a verified fact.

**precision_park**: `vehicle`, `spot` {place, heading_deg}, `pos_tol`, `yaw_tol`, `speed_max`, `obstacles` (catalog props at places). Variants: parallel park, boat docking (requirement `on_water` + pier within 10 m), plane landing (runway length ≥ 300 m), heli pad.

**stunt_jump**: `ramp` {place, heading_deg}, `landing` (place + radius). Requirements: straight `on_road` run-up ≥ 80 m, `clear{radius: 25}` around landing.

**taxi_fare**: `fares` [{pickup, dropoff}], comfort penalties for collisions and hard braking. Requirement: `route` per fare.

**sliding_block_puzzle**: `grid` {w, h}, `levels` [{seed} or explicit layout], solver-verified (BFS) minimum moves for medals; placed on an `amenity=parking` area (`near{category: parking}`). Metric `moves`.

**food_stand**: `menu` [{item_key, ingredients[], fact}], `customers` {count, patience_s, spawn_every_s}, `stand` (place). The menu must reference verified food facts (R2). Metric `score` (served − complaints).

**spray_clean / extinguish**: `surface` {landmark or building wall ref, rect}, `mask_res` 512, `nozzle` {radius, rate}, `time_limit_s`; extinguish adds `fires` [{place, spread_s}]. Metric `percent`.

**throw_targets**: `projectile` (catalog id), `targets` {kind: crowd|doors|baskets, count, speed}, `ammo`. Requirement: `open_ground{radius: 30}` or a street segment for doors. Metric `score`.

**minigolf**: `holes` [{par, parts[] (tee, straight, curve, ramp, windmill, loop, local_obstacle), place}] on a `leisure=miniature_golf` area or a park lawn. Ball: Rapier sphere with CCD; check colliders sit exactly on the visual surface (a Ruhrside player reported a 10 cm offset bug). Metric `strokes`.

**escort_follow**: `target_vehicle`, `route`, `band` {min, max} metres, `lose_after_s`.

**crane_stack**: `crane` (place, reach), `barge` (place on water), `containers` [{mass}], barge tilt from mass distribution; fail on capsize. Controls: slew, trolley, hoist, grab.

**sling_load**: `cargo` (def id, place), `target` (place, radius), `time_limit_s`. Requirement: `air{min_alt: 40}` corridor between cargo and target (no tall buildings on the straight line above 40 m).

**moving_platform_run**: `train` {railway polyline from meta, speed, cars}, `obstacles` (bridges to duck, gaps to jump), `distance_m`. Character controller must inherit the platform velocity.

## Choosing archetypes for a city (used in B5 and B7)

| City feature (from scout metrics) | Good archetypes | Reskin idea |
|---|---|---|
| lake, river, harbour, marina | checkpoint_race (boat), precision_park (docking), delivery_run (boat), crane_stack | island lap, ferry pier docking |
| relief ≥ 30 m within 1 km | checkpoint_race (soapbox, bike downhill), delivery_run uphill | the town's steepest street |
| old town, pedestrian zone | delivery_run (cargo bike), photo_hunt, collect_hunt, quiz_tour | bakery run before market opens |
| market square, food culture | food_stand, throw_targets | the town's signature dish (verified fact) |
| railway line, station | moving_platform_run, delivery_run to the station | |
| airfield, open fields | precision_park (landing), checkpoint_race (air, parachute), sling_load | |
| industry, port | crane_stack, spray_clean, sliding_block_puzzle | |
| big car parks | sliding_block_puzzle, precision_park | |
| parks, mini-golf | minigolf, collect_hunt, throw_targets | |
| many landmarks | photo_hunt, quiz_tour | |

Score per candidate = 3 × feature strength (0–1) + 2 × local link (verified fact or memory item) + 1 × novelty (not yet used in the pack) − size cost (S 0, M 0.5, L 1.5). Pick the top N with diversity: at least one vehicle-based, one on-foot, one local-culture activity.
