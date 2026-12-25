# A3 — Physics, on-foot player, cameras, input, car

Goal: walking and driving that feel good, verified by headless tests with numeric targets first and by the human's feel form second.
Inputs: Rapier docs for the installed version (R8: check `node_modules/@dimforge/rapier3d-compat/package.json` and its `.d.ts`), `cities/_fixture`.

### A3.1 Physics world and colliders  🟡
Known defect (0.21.0): `ColliderDesc.heightfield` makes dynamic bodies fall through any non-flat field (repro in PLAYBOOK_FEEDBACK); terrain colliders are therefore a decimated trimesh until the library is fixed.
Do: one Rapier world, gravity −9.81. Per chunk within 300 m of the player: terrain heightfield collider from `terrain.bin`; buildings as static trimesh colliders from the L1 mesh (walls + roofs); bridges and piers as trimesh; props by catalog collider shape (cylinder for lamps and trees, cuboid for benches). Remove colliders on `chunk:unloaded`. Collision groups: world, player, vehicles, cargo, triggers.
Check: headless test in Node builds colliders for a fixture chunk; a dropped sphere comes to rest on the terrain at the expected height ± 0.05 m.

### A3.2 On-foot controller and input  🟡
Do: `KinematicCharacterController` with a capsule (radius 0.35, half-height 0.55), autostep 0.35 m, snap-to-ground 0.5 m, max climb slope 45°, slide above 50°. Speeds from the legacy build: walk 4.15 m/s, run 7.4 m/s; jump apex ≈ 1.1 m. Input layer maps keyboard/mouse (pointer lock), gamepad (standard mapping) and touch (port legacy joystick + right-half look + buttons) to one action set: move, look, run, jump, interact (E), enter/exit (F), camera (C), map (M), pause (Esc).
Check (headless): walking 10 s on flat covers 41.5 ± 1 m; climbs a 0.3 m step; stops sliding on 30°; slides on 55°.

### A3.3 Cameras  🟡
Do: third-person spring arm (4.5 m, collision ray, smoothing), first-person option, vehicle chase camera (distance 5.5→8 m and FOV 70→82 with speed), driver's-seat camera (Ruhrside has one), cinematic camera for cutscenes (path of places + durations).
Check: e2e: camera never ends up inside a building wall in a scripted walk along the fixture's narrowest street.

### A3.4 Car  🔴
Do:
0. The common `VehicleController` interface that every vehicle class implements (the car here; boat, bike and aircraft later in A4): `spawn(def, place, headingDeg)`, `setInput({throttle, brake, steer, handbrake, aux})`, `update(dt)`, `state()` (speed, damage, grounded or afloat), `seat()`, `dispose()`. Enter/exit, damage, safety respawn, cameras and the HUD talk only to this interface.
1. Vehicle definitions in `engine/assets/vehicles/*.json`: mass, chassis half-extents, centre-of-mass offset, wheel positions, radius, suspension rest length, stiffness, compression/relaxation damping, friction slip (front, rear), max steer angle, steer speed sensitivity, engine force curve (by speed), brake force, handbrake rear-grip factor, downforce k, top speed cap, model path, seat position, sound set.
2. Rapier raycast vehicle: `world.createVehicleController(chassis)`, `addWheel(...)`, per-wheel tuning setters, `setWheelEngineForce`, `setWheelSteering`, `setWheelBrake`, `updateVehicle(dt, ...)` (names checked against the installed `.d.ts`, R8).
3. Arcade assists: downforce ∝ v², speed-sensitive steering (`maxSteer × (1 − k × min(1, v/30))`), yaw damping, anti-roll torque, auto-right after 2 s upside down (or key R), handbrake drift via rear friction slip.
4. Enter/exit: nearest vehicle within 3 m; exit to the free side (shape cast).
5. Damage: health 100 reduced by contact force events above a threshold; 70 % light smoke, 30 % heavy smoke and reduced power, 0 % engine dead with a small cartoon flame puff; repair at spawn/garage. Comedic, never graphic.
6. Safety: if the player or a vehicle is NaN or more than 5 m below terrain, teleport to the last safe position (recorded every 2 s while grounded).
7. Vehicle spots: vehicles appear at `content/world.json vehicle_spots` and spawns, not by taking parked cars (keeps it family-friendly).

Quirks found in the first execution (Rapier rapier3d-compat 0.21.0, all measured):
- Axle `+x` makes positive engine force drive toward local −z (three.js forward). A positive wheel steering angle turns **left**; negate player input.
- `frictionSlip` is not a friction coefficient: the Rapier default (~10) gives 3–6 g lateral, a car on rails that flips at 110 km/h with full lock. Arcade-plausible lateral grip (1.2–1.6 g, no flip at 150 km/h) is **front 1.5 / rear 1.3**.
- The wheel brake is **not friction-limited**: it stops a car from 100 km/h in 13 m (3 g), and above ~1.4 g it saturates. Decelerations are linear below that: g ≈ 6.6 × total brake / mass. Definitions therefore specify `brakeDecelG` / `handbrakeDecelG` and the controller converts (`BRAKE_UNITS_PER_G`).
- Holding brake at standstill reverses (arcade mapping). A test that waits for `speedMs < 0.2` never ends; measure stops on `forwardSpeed`.
- The brake leaves a slow creep (0.04 m/s) on slopes whatever its force; the handbrake therefore also damps horizontal chassis velocity below 1 m/s (parking lock).
- Rapier's query pipeline only sees colliders added **before the last `world.step()`**: step once after adding blockers in tests, or exit/camera/ground rays miss them.
- Exit-spot ground probing must start just above the chassis floor, not 2.5 m up, or the ray lands on a wall top and the player "exits" onto it.

Headless tests (vitest, flat test world) for the default `car_compact`; targets live in the definition's `tests` block (A3.6):

| Test | Target |
|---|---|
| full throttle 0 → 100 km/h | 6–9 s |
| top speed after 30 s | 140–170 km/h |
| full brake 100 → 0 | ≤ 40 m, and not harder than 1.6 g |
| turning circle at 15 km/h, full lock | 9–13 m diameter |
| 50 km/h full lock for 3 s | max roll < 20°, no wheel lifted > 0.5 s |
| 60 / 150 km/h full lock | never upside down at 150 km/h (grip limit works) |
| lateral grip at 60 km/h full lock | 0.9–2.0 g (anchor against regressions) |
| anti-roll sign | in the air, a rolled body returns upright; reversed sign amplifies |
| drop from 1.5 m | settles < 1.5 s, ≤ 2 bounces |
| 60 km/h off a 10 m ramp | lands on wheels, yaw change < 15° |
| handbrake on 20 % slope | creep < 0.1 m in 5 s **and** > 5 m without the handbrake (negative control) |
| idle 10 s on flat | drift < 0.05 m |

Enter/exit, driver input mapping and the cameras: `vehicles/vehicle-system.ts` (nearest chassis within 3 m; exit to the driver side, then passenger, behind, in front, each needing ground within 0.8 m of the car's and a free capsule; roof as last resort) and `vehicles/vehicle-camera.ts` (chase 5.5→8 m, FOV 70→82 with speed, collision ray; seat camera). Wiring lives in `vehicles/driving.ts`, not in `main.ts`.

Check: all tests green (`npm --prefix engine test`); then the human feel form at the tuning track (A3.5).

### A3.5 Tuning track and telemetry  🟡
Do: `?scene=testtrack` builds a generated scene (flat pad, 5/10/20 % slopes, curbs, a ramp, a slalom, cobble patch, water edge). Telemetry overlay (speed, steer, slip per wheel, suspension, roll). lil-gui sliders bound to the vehicle definition, with "copy JSON" to paste back into the definition file.

Symptom → parameter table (change one group per iteration, re-run headless tests):

| Symptom (feel form) | Change |
|---|---|
| sluggish off the line | engine force at low speed +15 %, or mass −10 % |
| top speed too low | engine force at high speed +, drag −, cap + |
| won't turn (understeer) | front friction slip +, max steer +, CoM forward |
| spins out (oversteer) | rear friction slip +, steer sensitivity at speed + |
| rolls in corners | CoM down, anti-roll +, suspension stiffness + |
| bouncy, floaty | damping +, vehicle gravity scale up to 1.5, downforce + |
| twitchy at speed | steer speed sensitivity +, steer rate − |
| brakes weak | brake force + |
| drift too hard / too easy | handbrake rear-grip factor + / − |

### A3.6 Vehicle variants  🟢
Do (`tests/vehicle-variants.test.ts` runs the table for every file in `engine/assets/vehicles/` against that file's own `tests` block; windows are design intent, set before measuring; `accelKmh`/`accelS`, `brakeFromKmh`/`brakeMaxM`, `turnAtKmh`/`turnCircleM`, `topSpeedKmh`, `rollMaxDeg`, `settleS` generalise the car's keys): derive `taxi`, `van`, `classic_car`, `bus` (low top speed, wide turning) and `tractor` from `car_compact` by changing definitions only. Each passes the headless test table with its own target column (document targets in the JSON file's `tests` block).
Check: all variant tests green.

Done when (A3): fixture city walkable and drivable; headless tests green; the human has filled one feel form for on-foot and car with average ≥ 3.5/5 (record in DECISIONS.md).
