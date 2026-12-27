# Vehicle definitions

One JSON file per vehicle, loaded by `tests/vehicle-variants.test.ts` (every file is tested automatically against its own `tests` block) and by `src/vehicles/driving.ts` (the world spawn spot chooses the starting vehicle; `porsche_911` is the Lindau default, `cybertruck` exists only as a definition until placed). Types: `src/vehicles/vehicle-def.ts`; physics: `src/vehicles/car.ts`.

| File | Mass | Role | 0→ (km/h) s | Top km/h | Notes |
|---|---|---|---|---|---|
| `car_compact` | 1100 | default car | 0→100: 7.3 | ~146 | reference definition; the other files derive from it |
| `taxi` | 1350 | sedan | 0→100: 9.2 | ~147 | |
| `van` | 2200 | delivery | 0→100: 14.7 | ~116 | more roll resistance |
| `classic_car` | 950 | old car | 0→100: 12.2 | ~112 | VW Golf GTI GLB (CC BY-NC-SA 4.0, non-commercial); soft suspension, more body roll allowed |
| `bus` | 9000 | city bus | 0→50: 7.5 | ~77 | wide turning circle (23 m at 15 km/h), steer lock 0.5 rad |
| `tractor` | 3500 | slow, high torque | 0→30: 5.0 | ~38 | wide front lock, 0.55 m wheels |
| `porsche_911` | 1280 | starting car + parked sports car | 0→100: 4.0 | ~218 | Porsche 911 GLB (CC BY-SA 4.0, branding kept for testing only); replaced `sports_car` in `PARKED_CAR_MIX` and ambient sports-car traffic |
| `sports_car` | 1280 | legacy sports-car ID | 0→100: 4.0 | ~218 | now identical to `porsche_911` (same Porsche GLB, wheels, tuning and `flat6` audio) |
| `camper_van` | 2400 | parked camper van | 0→100: 28.7 | ~103 | VW Kombi Micro Bus GLB (CC BY 4.0); replaces the old Grab3D camper van role |
| `cybertruck` | 3100 | test electric truck | 0→100: 4.0 | ~181 | Tesla Cybertruck GLB (Sketchfab Free Standard, test only); EV audio, not in parked mix |

(Numbers measured on the headless rig; they will drift when physics parameters change, the windows in each file's `tests` block are what the test enforces. Several windows were set close to what the first measurement gave, so treat them as regression bounds, not as calibrated design truth. Final values come from the human's feel form, A3.5.)

## Fields that need explaining
- `engine.forceCurve`: `[speed m/s, total engine force N]`, ascending speed, split over `wheels.driven`. The top speed is where the curve meets drag (`aero.dragK·v² + rollingResistance`) or at `topSpeedCap` (hard limit).
- `engine.brakeDecelG` / `handbrakeDecelG`: **peak deceleration in g**, not a force. Rapier's wheel brake is not friction limited and its units depend on mass; the controller converts with `BRAKE_UNITS_PER_G = 6.6` (measured, linear up to ~1.4 g, then it saturates). A brake value above ~1.4 g does nothing more.
- `wheels.frictionSlipFront/Rear`: **not** a friction coefficient. Rapier's default (~10) gives 3–6 g of cornering and a car that flips instead of sliding. 1.5/1.3 gives ~1.2–1.6 g for the compact car; heavy vehicles use 1.2–1.4. Lower = slides earlier.
- `wheels.suspensionStiffness`: Rapier scales the force by mass, so the same value works for 1 t and 9 t; `maxSuspensionForce` does **not** scale: it must exceed the static wheel load (mass·g/4) by a wide margin (bus: 450 kN).
- `steering.speedSensitivity` removes that fraction of the lock at `fullSensitivitySpeed` m/s.
- `assists.antiRoll`: torque about the forward axis, proportional to roll. The sign is fixed in code (`ROLL_SIGN`) and covered by a test (in the air, right sign restores, reversed sign amplifies).
- `damage.impulsePerHealth`: N·s of collision impulse above `thresholdN` per health point.
- `tests`: the numeric targets. Keys: `accelKmh`+`accelS` (or the legacy `zeroTo100s`), `topSpeedKmh`, `brakeFromKmh`+`brakeMaxM` (or `brake100mMax`), `turnAtKmh`+`turnCircleM`, `rollMaxDeg`, `settleS`, `lateralG60` (car_compact only).
- `audio`: optional engine profile. `sample` names a loop in `ENGINE_SAMPLE_URLS` (`src/audio/driving-audio.ts`), `samplePitchHz` is that loop's native dominant frequency, `sampleMix` (0..1) is the sample share over the synthesized fallback, and `ev: true` marks electric drivetrains (low standstill gain). Profiles without `sample` stay synth-only.
- `wheels.staticSagM`: measured static suspension sag; the model is lifted by this amount so wheels touch y=0 in gameplay. Parked-mix cars define it (`bus`, the no-GLB negative control, deliberately omits it).

## Adding a vehicle
1. Copy the closest file, change `id`, mass, dimensions, `wheels.positions` (4 wheels: front pair has the lower index) and the force curve (peak force ≈ mass × 4.5 for a car-like start, less for heavy vehicles).
2. Write the `tests` block **from the design intent before** running anything.
3. `npm --prefix engine test`. Fix the definition, not the window, unless the intent was wrong (then say why in the commit).
4. Symptom → parameter table: `playbook/track-a-engine/A3-player-physics-car.md` §A3.5.

## Known limits
- One wheel radius per definition (a real tractor has big rear wheels).
- Only `Car` (raycast vehicle) exists; boats/bikes/aircraft implement the same `VehicleController` interface in A4.
- Feel (steering weight, sound, camera) is **unverified**: no browser was available. The human's feel form decides.
