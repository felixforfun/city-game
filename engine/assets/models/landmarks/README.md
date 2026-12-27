# Landmark model packages

Original CC0-1.0 models by Felix Motzko, created with declared ChatGPT
assistance. No third-party photo textures, fonts or logos. All files are
glTF 2.0 binary, Y-up, metres 1:1, identity transforms, lowest vertex at
Y=0, origin at the footprint centre/ground, entrance or front along +Z.
Every primitive has an explicit PBR material and NORMAL attribute.

| File | Triangles | Bytes | Bounds (x × y × z, m) | Notes |
| --- | ---: | ---: | --- | --- |
| `hall_copper_roof.glb` | 10,972 | 728,992 | 86.0 × 14.444 × 65.64 | 4 primitives; opaque body, BLEND glass, mesh lettering |
| `harbor_lighthouse.glb` | 11,304 | 888,324 | 10.3 × 30.29 × 10.3 | 2 primitives; opaque body, BLEND glazing |
| `lion_monument.glb` | 12,276 | 373,532 | 9.71 × 17.47 × 9.71 | 1 primitive; opaque body |
| `rail_station.glb` | 7,508 | 217,260 | 84.18 × 19.55 × 35.9 | 9 primitives; opaque body, BLEND double-sided glazing, mesh lettering |

No external URIs, cameras, animations or glTF extensions. `rail_station.glb`
is a user-supplied CC0-1.0 asset package by Felix Motzko with declared ChatGPT
assistance, interpreted as a multi-wing railway station reception building;
tracks, platforms and canopies are excluded. The lighthouse and lion models
are rebuildable from `tools/asset_models/build_harbor_landmarks.py`
(validation re-imports each exported GLB and asserts the bounds, triangle
and byte limits, material/NORMAL presence, identity nodes and glass flags).
Provenance and licences are recorded in `engine/assets/ledger.json`.
