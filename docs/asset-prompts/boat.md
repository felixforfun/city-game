# Boat asset package prompt

Create a drop-in game asset package for **<vessel name/type>** as a single binary glTF 2.0 file (`.glb`) for a browser three.js harbor scene. It should be recognisable as that vessel type from shoreline and gameplay camera distances, not be a survey-accurate shipyard model.

## Reference and scope

- Vessel: **<name/type, e.g. historic paddle steamer, car ferry, small motorboat>**.
- Real-world dimensions: length **<L m>**, beam **<B m>**, height above waterline **<H m>**, draft/visible underwater hull **<D m>**.
- Required visible features: **<hull shape and colours, waterline/trim stripe, decks, cabin and windows, funnel(s), mast(s), paddle wheels if applicable, railings, lifeboats, ensign/name lettering>**.
- Name/label: **<exact wording, placement on bow/sides/stern>**; build it as self-authored mesh geometry or simple self-authored colour blocks, not a third-party font texture.
- Reference material: **<reference images or URLs, or "use your knowledge and state assumptions">**. Do not copy photo textures or third-party artwork.
- Keep the silhouette and superstructure proportions convincing from the harbor; interior spaces are not required.

## Coordinate and runtime contract

- Units: metres, real-world scale 1:1.
- Coordinate system: glTF-standard Y-up, right-handed.
- Origin: on the vessel centreline at the design waterline (`Y = 0` at the waterline).
- Bow faces local **+Z**; port/starboard use ±X; the hull may extend below `Y = 0` to show the draft.
- Waterline length should match the stated length, and maximum beam should match the stated beam; state measured bounds in the README.
- All transforms baked; every node has an identity transform for static parts.
- Static geometry only: no cameras, lights, animations, rigging or collision meshes. Do not bake bobbing, heel or wake; the runtime animates those.
- If paddle wheels should rotate, make each wheel a separate node named `paddle-wheel:port` and `paddle-wheel:starboard`, with its pivot at the axle centre; otherwise bake them at rest. State which choice was made in the README.
- Keep the asset lightweight for mobile browsers.

## Materials and geometry

- One GLB with embedded geometry, materials and vertex colours only.
- Every primitive must have an explicit material and `NORMAL`; no missing assignments.
- Use PBR metallic-roughness materials with sensible roughness/metalness for painted hull, wood deck, glass, metal and fabric.
- Windows/glazing must be a separate `BLEND` material (alpha around 0.3–0.5, double-sided where needed), not opaque black unless intentionally stylised.
- If using `COLOR_0`, keep colours linear and readable and ensure the material/base colour factor does not multiply them to near-black.
- Correct winding and outward-facing normals; validate that no visible triangles are back-facing/inverted.
- No external URIs, textures, fonts, cameras, lights, extensions or animations. No third-party images or logos.

## Provenance and licence

- Author: **<author name>**.
- Licence: **<CC0-1.0 or other permissive licence>**.
- Disclose AI assistance explicitly in the README if used (for example: "original model created by the author with ChatGPT assistance").
- State that no third-party photo textures, fonts or logos were used.

## Deliverables

Produce a versioned zip package `<asset_name>_asset_package_v<N>.zip` containing:

- `<asset_name>.glb` — the final asset.
- `build.py` — reproducible generation script using only documented dependencies; no machine-specific absolute paths. It must also run the post-export validation.
- `preview.png` — rendered preview from a shoreline/gameplay-like angle plus a side elevation if practical.
- `README.txt` — author, licence, AI-assistance disclosure, coordinate contract, measured dimensions/bounds, named moving parts (if any), and any deviations or assumptions.
- `validation.txt` (or JSON) — actual output from the validation script.

## Mandatory post-export validation

The build script must load the exported GLB and print actual results, not assumed ones:

- file size in bytes; node, mesh, primitive and triangle counts;
- world-space bounds min/max and dimensions in metres; confirm the design waterline is at Y = 0 and the bow points toward +Z;
- every static node has an identity transform; paddle-wheel nodes (if present) have pivots at their axle centres;
- every primitive has a material and `NORMAL`;
- no external URIs, textures, extensions, cameras, lights or animations;
- glass material uses `BLEND` with the intended alpha;
- no NaN/degenerate geometry and no inverted winding on visible faces;
- triangle count and file size are within **<triangle/byte budget, e.g. 20,000 triangles and 2 MB>**.

If a requirement cannot be met, say which one and why in the README rather than silently approximating. Return the zip package and summarise the validation results.
