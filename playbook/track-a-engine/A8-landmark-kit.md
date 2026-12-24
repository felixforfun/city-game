# A8 — Landmark kit

Goal: recognisable hero landmarks without a 3D artist. A landmark is a JSON spec of parametric parts (`schemas/landmark-spec.schema.json`) built by the engine at load time, checked against measured dimensions, and reviewed on a sheet next to reference photos. Ruhrside's maker had Claude model a small number of landmarks from free photos while most buildings stayed procedural; this kit is the repeatable version of that.

## Strategies per landmark (`landmarks.json → model.strategy`)
| Strategy | When | Effort |
|---|---|---|
| `lod2_only` | Tier C: correct massing is enough; gets a unique tint, a name label in the map, a discovery trigger | minutes |
| `lod2_plus_kit` | Tier B: keep the LoD2 mesh, add 1–5 signature parts (clock, spire, arcade, statue proxy, special roof material) | ~1 h agent |
| `kit_replace` | Tier A: replace the LoD2 building by a full kit model (pipeline skips it, A1.7 step 8) | 2–6 h agent + review |
| `external_glb` | the human or a stronger model modelled it in Blender | n/a |

## Spec format (see `playbook/examples/_fixture/content/landmarks/lm_fixture_tower.spec.json`)
- `anchor`: a place (OSM/LoD2 footprint preferred). Local axes = frame axes, origin at the anchor centroid on the ground.
- `measured`: width, depth, height and source (from `research dims`); the validator compares the built bounding box: footprint within ± max(0.5 m, 5 %), height within ± max(1 m, 3 %).
- `materials`: named materials from the engine material library (`plaster`, `stone`, `brick`, `timber`, `tiles_red`, `tiles_glazed`, `slate`, `copper_green`, `gold`, `glass`, `wood`, `metal_dark`, `painted`) with `tint` hex.
- `parts[]`: `type` plus params, `pos` [x, y, z], `rot_y_deg`, `material`:
  - solids: `box` {w, d, h}, `prism` {sides, r, h}, `cylinder` {r, h, segments}, `cone` {r, h}, `pyramid` {w, d, h}, `footprint_extrude` {h} (uses the anchor footprint), `lathe` {profile: [[r, y], …]}
  - roofs: `roof` {shape: gable|hip|pyramid|dome|onion|helm|cone|mansard|flat, w, d, h, overhang}
  - details: `window_grid` {face: N|E|S|W|angle, rows, cols, w, h, inset, style}, `door` {face, w, h, style}, `arch_row` {face, count, w, h, depth}, `column_row` {count, r, h, spacing}, `clock` {face, d, y}, `balcony`, `railing`, `stairs`, `cornice` {h, depth}, `flag`, `light` {color, intensity}
  - art: `statue` {asset (ledger id of a CC0/MIT model) or proxy: lathe/box composition}, `decal` {asset (ledger id, licence must allow shipping), face, rect [u0, v0, u1, v1]}
  - `group` {children[]} with its own pos/rot for repeated assemblies
- Details (`window_grid`, `door`, `arch_row`, `clock`, `balcony`, `decal`) snap onto the outermost solid surface on their `face` at height `y`; `pos` shifts them along the face. `cornice` wraps the outline of the solids just below its `y`. `clock.d` is the diameter.
- `bells: true` makes A5.10 ring bells on the hour.

### A8.1 Builder  🟡
Do: `engine/src/landmarks/builder.ts` turns a spec into merged meshes per material (one draw call per material per landmark), with UVs in metres so facade-style materials still work. Unknown part types fail loudly.
Check: unit tests build every part type; the example spec builds.

### A8.2 Validator  🟡
Do: `tools/validate.py` checks spec schema; a Node script `engine/tools/landmark-bbox.ts` builds the spec headless and writes its bounding box; `validate.py` compares it with `measured` and fails outside tolerance.
Check: the example passes; scaling its tower by 1.2 fails.

### A8.3 Viewer and sheets  🟡
Do: `engine/tools/landmark-viewer.html?city=<c>&id=<lm>` renders the landmark in place with its surroundings, primarily from **gameplay cameras**: eye height (1.7 m) at three approach points 30–80 m away on the footway/road graph with line of sight, chosen for angular spread (≥ 60° apart, higher road classes preferred); the car chase camera on the nearest drivable road; a boat view for landmarks within 150 m of navigable water. Secondary views: N, E, S, W at 45° and top. Reference photos sit beside the matching views. `make shots CITY=<c> SET=landmarks` produces `qa/landmarks/<id>/sheet.png`; `SET=landmarks-blind` produces one unlabelled, shuffled, numbered gameplay view per Tier A/B landmark for the G2 blind test, with the answer key in `qa/landmarks/blind-key.json`.
Check: fixture sheet generated.

### A8.4 Authoring guide (for B3)  🟢
Write `engine/src/landmarks/README.md` with: the recognisability order to follow (1 silhouette and proportions, 2 roof shape and colour, 3 wall colour and material, 4 openings rhythm, 5 one or two signature details, 6 everything else), a worked example from the fixture, and the self-review checklist used in B3.6.

### A8.5 Optional: external models  🔴
Document an `external_glb` path: Blender 4.x, scripted with `bpy` from the same spec as a starting point, export glTF, ≤ 30k triangles, materials from the library names, ledger entry. Image-to-3D generators may help for small props or statues; check each model's licence and territorial restrictions before use.

Done when (A8): the fixture landmark passes validation and shows on a sheet; the README exists.
