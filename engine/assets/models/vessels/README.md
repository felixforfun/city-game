# Harbor vessel models

| File | Triangles | Bytes | Bounds (x × y × z, m) | Notes |
| --- | ---: | ---: | --- | --- |
| `paddle_steamer.glb` | 21,146 | 563,208 | 13.0 × 15.802 × 56.84 | 22 primitives; 16 PBR materials; BLEND glass and port glazing; separate paddle-wheel nodes |

`paddle_steamer.glb` is an original CC0-1.0 procedural asset created with
ChatGPT assistance at the user's direction and supplied as an asset package
under a neutral filename. No third-party photo textures, fonts, logos, meshes
or artwork are included. It is glTF 2.0 binary, Y-up, metres 1:1, with baked
identity transforms, origin at the design waterline and bow along +Z. The
paddle wheels are separate nodes (`paddle-wheel:port` and
`paddle-wheel:starboard`) whose origins mark the axle centres for runtime
rotation about local X. The asset was rebuilt to correct mirrored starboard
name lettering and restore repeated glyphs that duplicate mesh names had
dropped. Provenance and licence details are recorded in
`engine/assets/ledger.json`.
