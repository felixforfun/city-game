# A3 — Physics, on-foot player, cameras, input, car

Goal: walking and driving that feel good, verified by headless tests with numeric targets first and by the human's feel form second.
Inputs: Rapier docs for the installed version (R8: check `node_modules/@dimforge/rapier3d-compat/package.json` and its `.d.ts`), `cities/_fixture`.

### A3.1 Physics world and colliders  🟡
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

Headless tests (vitest, flat test world) for the default `car_compact`:

| Test | Target |
|---|---|
| full throttle 0 → 100 km/h | 6–9 s |
| top speed after 30 s | 140–170 km/h |
| full brake 100 → 0 | ≤ 40 m |
| turning circle at 15 km/h, full lock | 9–13 m diameter |
| 50 km/h full lock for 3 s | max roll < 20°, no wheel lifted > 0.5 s |
| drop from 1.5 m | settles < 1.5 s, ≤ 2 bounces |
| 60 km/h off a 10 m ramp | lands on wheels, yaw change < 15° |
| handbrake on 20 % slope | creep < 0.1 m in 5 s |
| idle 10 s on flat | drift < 0.05 m |

Check: all tests green; then human feel form at the tuning track (A3.5).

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
Do: derive `taxi`, `van`, `classic_car`, `bus` (low top speed, wide turning) and `tractor` from `car_compact` by changing definitions only. Each passes the headless test table with its own target column (document targets in the JSON file's `tests` block).
Check: all variant tests green.

Done when (A3): fixture city walkable and drivable; headless tests green; the human has filled one feel form for on-foot and car with average ≥ 3.5/5 (record in DECISIONS.md).
