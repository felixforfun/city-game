# CHANGELOG

## v1.1 — after external review
- **Vertical slice before MA1** (`track-a-engine/AS-vertical-slice.md`): milestones MA0.5 "world in the browser", MA0.7 "walk and drive", MA0.8 "one activity" on a 500 m box of the first city, built on the final contracts with thin internals. It ends with gate **GS** (fun check) and a model calibration record (`templates/MODEL_CALIBRATION.md`).
- **City order made explicit**: Lindau is the reference city (pilot: the island; migration task M3 happens inside the slice). Wiesbaden is the portability test, milestone **MP**: its pilot must reach G3 without unplanned engine changes.
- **Scorecard**: re-weighted to World 25 / Identity 20 / Play 35 / Tech 20. Every category must reach 70 % of its points. New human items for replay value, undirected discovery and a town that feels alive. A pass/fail **fun gate**: you want to keep playing, and a stranger test with someone new to the project.
- **Landmarks judged from the player's view**: the viewer and shot sheets use eye-height approach views, the chase camera and a boat view first; G2 adds a blind recognition test.
- **Engine guard**: whole-word matching of city ids and explicit `guard_terms`, in executable source and engine data only, with an allowlist.
- **Roads**: polygons are merged per layer and per bridge/tunnel group, so a bridge no longer fuses with the road below; graph junctions only at shared OSM nodes; new QA metrics `layer_merges` and `ramp_steps`.
- **Oversize features** (bigger than a chunk) go to `build/large/` and stream by bounding box.
- **Vehicles**: the pilot needs walking, a car and one city-specific vehicle; everything else in A4 is an optional capability (MA2).
- **Budgets**: estimated GPU texture memory lowered to 512 MB desktop / 300 MB tablet and measured through a texture registry; the bench runs crowds at the profile's density.
- **Daily challenge**: a modifier pool with eligibility rules (A5.7b) and per-activity opt-outs.
- Smaller: a visual fidelity ladder (A–D) in the conventions; the three systems and their failure modes in the architecture; the B1 known-city shortcut; an optional real-bathymetry adapter; optional service-worker caching; collectibles placed off the main routes.

## v1.0
First complete playbook: foundations, Track A (A0–A8), Track B (B0–B10), schemas, templates, fixture example pack.
