# Asset package prompts

Copy-paste prompts for commissioning game-ready GLB packages:

- [`landmark.md`](landmark.md) — static landmark/building replacement (`external_glb`)
- [`car.md`](car.md) — drivable or parked road vehicle
- [`boat.md`](boat.md) — harbor vessel / ferry / steamer

Replace every `<...>` placeholder before sending. The landmark prompt matches
the contract used for the Lindau Inselhalle v6 package. Cars and boats share
the same modelling, provenance and validation rules but differ in origin,
axes and named moving parts because the runtime places and animates them
differently.

After a package arrives, check the GLB and README against the prompt, add it
to `engine/assets/ledger.json`, and integrate it through content data rather
than hard-coding city identifiers in the engine.
