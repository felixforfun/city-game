# Car asset package prompt

Create a drop-in game asset package for **<vehicle name/type>** as a single binary glTF 2.0 file (`.glb`) for a browser three.js driving game. It should read clearly as that kind of car from the chase and close gameplay cameras, not be a survey-accurate CAD model.

## Reference and scope

- Vehicle: **<make/model or generic type, era, body style>**.
- Real-world dimensions: length **<L m>**, width **<W m>**, height **<H m>**, wheelbase **<m>**, track **<m>**, wheel radius **<m>**.
- Required visible features: **<body silhouette, roof, windows, lights, grille, bumpers, mirrors, trim, wheels/tyres, paint and accent colours>**.
- Branding: **<use generic or own-design badges/lettering; do not copy trademarked logos unless explicitly licensed>**. Self-authored mesh lettering is fine; no font/texture files.
- Reference material: **<reference images or URLs, or "use your knowledge and state assumptions">**. Do not copy photo textures or third-party artwork.
- Keep the exterior convincing at driving distance; a detailed interior is not required unless it is visible through the glass.

## Coordinate and runtime contract

- Units: metres, real-world scale 1:1.
- Coordinate system: glTF-standard Y-up, right-handed.
- Origin: ground level on the vehicle centreline, midway between the front and rear axles.
- Front of the vehicle faces local **+Z**; left/right use ±X.
- Lowest tyre point rests at Y = 0 at rest; no geometry dips below the ground plane.
- All transforms baked for static parts; every node has an identity transform.
- Wheels must be separate mesh nodes named exactly:
  - `wheel_fl` (front left)
  - `wheel_fr` (front right)
  - `wheel_rl` (rear left)
  - `wheel_rr` (rear right)
- Each wheel node's pivot must be at its wheel centre (axle centre), with the wheel symmetric about that pivot so the runtime can spin it about local X and steer the front wheels about local Y. Author wheels straight, at neutral steering and rest suspension; do not bake steering, camber or suspension compression.
- Wheel centres must match: front axle Z = **<+/- value m>**, rear axle Z = **<+/- value m>**, half-track X = **<value m>**, wheel centre height Y = **<wheel radius m>**.
- The body mesh should fit within the given length/width/height and not be wider than the track/tyres by more than a small margin.
- Static geometry only: no cameras, lights, animations, armatures or physics/collision meshes.
- Keep the asset lightweight for mobile browsers.

## Materials and geometry

- One GLB with embedded geometry, materials and vertex colours only.
- Every primitive must have an explicit material and `NORMAL`; no missing assignments.
- Use PBR metallic-roughness materials with sensible roughness/metalness for paint, rubber, glass, chrome and lights.
- Windows/glazing must be a separate `BLEND` material (alpha around 0.3–0.5, double-sided where needed), not opaque black unless intentionally stylised; keep the body readable through it.
- If using `COLOR_0`, keep colours linear and readable and ensure the material/base colour factor does not multiply them to near-black.
- Headlights/taillights may use emissive material values, but do not include actual light objects.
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
- `preview.png` — rendered preview from a 3/4 gameplay-like angle plus a side elevation if practical.
- `README.txt` — author, licence, AI-assistance disclosure, coordinate contract, measured dimensions, node names, wheel-centre positions and radii, and any deviations or assumptions.
- `validation.txt` (or JSON) — actual output from the validation script.

## Mandatory post-export validation

The build script must load the exported GLB and print actual results, not assumed ones:

- file size in bytes; node, mesh, primitive and triangle counts;
- world-space bounds min/max and dimensions in metres; confirm tyres sit on Y = 0;
- every node has an identity transform;
- the four wheel nodes exist with the exact names, with pivots at the stated wheel centres and radii matching the tyre geometry;
- every primitive has a material and `NORMAL`;
- no external URIs, textures, extensions, cameras, lights or animations;
- glass material uses `BLEND` with the intended alpha;
- no NaN/degenerate geometry and no inverted winding on visible faces;
- triangle count and file size are within **<triangle/byte budget, e.g. 15,000 triangles and 1.5 MB>**.

If a requirement cannot be met, say which one and why in the README rather than silently approximating. Return the zip package and summarise the validation results.
