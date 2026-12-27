# Landmark asset package prompt

Create a drop-in game asset package for **<landmark name>** in **<city / location>** as a single binary glTF 2.0 file (`.glb`) for a browser three.js game. A recognisable game-scale reconstruction is the goal, not a survey-accurate BIM model.

## Reference and scope

- Real-world subject: **<landmark name and short description>**.
- Approximate real-world dimensions: **<length × width × height in metres>**; footprint shape and orientation: **<describe or give measured footprint>**.
- Required visible features: **<roof shape/material, facade rhythm, windows, entrance and steps, forecourt, tower/clock/lantern, signs, colours, distinctive details>**.
- Reference material: **<reference images or URLs, or "use your knowledge and state assumptions">**. Do not copy photo textures or third-party artwork.
- Keep it readable from gameplay camera distance: silhouette, proportions, roof colour and the two or three strongest identity cues matter more than tiny ornament.

## Coordinate and runtime contract

- Units: metres, real-world scale 1:1.
- Coordinate system: glTF-standard Y-up, right-handed.
- Origin: centre of the main building footprint at ground level.
- Lowest vertex Y = 0; no geometry below ground.
- Main entrance and any forecourt or steps face local **+Z**.
- Asset bounds: approximately **<x min..max, y 0..height, z min..max>**; state the measured bounds in the README.
- All transforms baked; every node has an identity transform.
- Static geometry only: no cameras, lights, animations, rigging, collision meshes or hidden objects.
- Keep the asset self-contained and lightweight for mobile browsers.

## Materials and geometry

- One GLB with embedded geometry, materials and vertex colours only.
- Every primitive must have an explicit material and `NORMAL`; no missing assignments.
- Use PBR metallic-roughness materials with sensible roughness/metalness.
- Windows and glazing must be a separate `BLEND` material (alpha around 0.3–0.4, double-sided) and must not turn the whole building transparent.
- If using `COLOR_0`, keep colours linear and readable; verify the material/base colour factor does not multiply them to near-black. Separate materials are fine for distinct colours such as copper, stone, glass and lettering.
- Correct winding and outward-facing normals; validate that no visible triangles are back-facing/inverted.
- No external URIs, textures, fonts, cameras, lights, extensions or animations. If lettering is required, build readable lettering from mesh geometry rather than a font texture; state the exact wording and placement.
- No third-party photo textures, scans, logos, icons or fonts. Everything must be original or unambiguously licensed for reuse.

## Provenance and licence

- Author: **<author name>**.
- Licence: **<CC0-1.0 or other permissive licence>**.
- Disclose AI assistance explicitly in the README if used (for example: "original model created by the author with ChatGPT assistance").
- State that no third-party photo textures, fonts or logos were used.

## Deliverables

Produce a versioned zip package `<asset_name>_asset_package_v<N>.zip` containing:

- `<asset_name>.glb` — the final asset.
- `build.py` — reproducible generation script using only documented dependencies; no machine-specific absolute paths. It must also run the post-export validation.
- `preview.png` — rendered preview showing the asset from a gameplay-like angle.
- `README.txt` — author, licence, AI-assistance disclosure, coordinate contract, measured dimensions/bounds, named parts, and any deviations or assumptions.
- `validation.txt` (or JSON) — actual output from the validation script.

## Mandatory post-export validation

The build script must load the exported GLB and print actual results, not assumed ones:

- file size in bytes; node, mesh, primitive and triangle counts;
- world-space bounds min/max and dimensions in metres;
- every node has an identity transform;
- every primitive has a material and `NORMAL`;
- no external URIs, textures, extensions, cameras, lights or animations;
- glass material uses `BLEND` with the intended alpha and double-sided setting;
- no degenerate/NaN geometry, no inverted winding on visible faces;
- triangle count and file size are within **<triangle/byte budget, e.g. 15,000 triangles and 1.5 MB>**.

If a requirement cannot be met, say which one and why in the README rather than silently approximating. Return the zip package and summarise the validation results.
