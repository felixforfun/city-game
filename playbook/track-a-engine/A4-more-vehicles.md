# A4 — Boats, bikes, aircraft, sling loads, parachute

Each vehicle class is a controller module behind the common vehicle interface (A3.4), with JSON definitions, headless tests and a feel-form pass. A pilot needs walking, the car and at most one city-specific vehicle (the boat for lake and river towns). Everything else here is an optional capability: build it when a city's activities or story need it (MA2), never as a prerequisite for producing a city.

### A4.1 Boat  🔴
Do: dynamic body with 4–6 floater points; each applies `k × submersion − c × v_y` towards the water level (from the water body under the point; none on land). Thrust along forward, rudder yaw torque ∝ speed, high lateral drag (keel), bow lift at speed, small wave bobbing (sum of sines, seeded). Collision with lakebed via the terrain heightfield (shallow water stops boats naturally), quay walls and piers via colliders. Wake particles. Definitions: `boat_hire` (slow, forgiving), `boat_speed`, `ferry` (kinematic route follower for scenery and missions).
Headless targets (`boat_speed`): 0 → 40 km/h in 5–8 s; turning circle at 20 km/h 20–40 m; never capsizes in a full-lock turn; driving at a beach stops within 3 m of the waterline.

### A4.2 Bicycle and cargo bike  🟡
Do: reuse the character controller with a bike pose: speed 6–9 m/s, gentle acceleration, lean visual proportional to turn rate, bell on a key. Cargo bike variant for deliveries (slower, cargo slot).
Targets: 10 s pedalling covers 70–90 m; climbs a 10 % slope at ≥ 3 m/s.

### A4.3 Motorbike and soapbox  🔴
Motorbike: raycast vehicle with 2 wheels plus an upright-stabilising torque and visual lean; tests: no tip-over at standstill, 0 → 100 km/h in 4–6 s. Soapbox: car controller with zero engine force, low mass, strong brakes; Ruhrside has a downhill soapbox race. Beer bike: very slow car definition with steering delay for comedy.

### A4.4 Fixed-wing aircraft  🔴
Do: arcade model: thrust; lift = `kL × v² × f(angle of attack)`; drag; pitch/roll/yaw rates scaled by airspeed; stall below `v_stall` (lift collapses, nose drops); optional auto-level assist; gear contact via 3 raycasts; runways from `aeroway=runway` (or a grass strip / water for seaplanes). Definitions: `biplane`, `seaplane`, `jet` (arcade, fast, wide turns).
Targets (`biplane`): takeoff at 90–120 km/h within ≤ 400 m; with assist, holds level flight hands-off for 30 s (altitude ± 20 m); recovers from a stall within 150 m of height loss.

### A4.5 Helicopter and sling loads  🔴
Do: collective (vertical thrust), cyclic (tilt → horizontal acceleration), yaw; hover assist that cancels drift. Sling: a rope joint (check the installed Rapier for `JointData.rope`; else a short chain of spherical joints) between the hook and a cargo rigid body; attach when the hook is within 2 m of a cargo's attach point and below 2 m/s relative speed; release on key. Cargo definitions (shed, cow statue, car, crate) with mass and drag.
Targets: hands-off hover drift < 1 m/s with assist; lifts a 1,000 kg load; a swinging load damps to < 0.5 m amplitude within 10 s of steady hover.

### A4.6 Parachute and skydive  🟡
Do: free-fall state (terminal velocity ~55 m/s, steer by body lean), deploy at will (high drag, glide 8–10 m/s forward, turns), flare before landing; landing grade by speed. Exit from aircraft or start in the air for activities (Ruhrside has a 1,200 m skydive through rings).
Targets: deploy at 300 m → landing vertical speed ≤ 5 m/s.

### Symptom table additions

| Vehicle | Symptom | Change |
|---|---|---|
| boat | sticks to water like rails | lateral drag − |
| boat | spins too easily | yaw damping +, rudder torque − |
| boat | porpoises/bounces | floater damping +, k − |
| plane | too twitchy | control rates −, add rate smoothing |
| plane | can't take off | lift kL +, thrust +, v_stall − |
| heli | drifts in hover | assist gain + |
| heli | load swings forever | rope damping +, cargo linear damping + |

Done when (A4): each built class passes its headless targets and one feel-form pass at ≥ 3.5/5 average.
