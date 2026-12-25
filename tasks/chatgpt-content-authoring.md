# Task brief: author the Lindau slice content files

You are working in the `city-game` repository. Your task: author the four
missing content files for the Lindau slice, plus their i18n strings, and
make the repo's validator pass. This is a content-authoring task — do not
touch engine code, pipeline code, or anything under `cities/lindau/build/`
(never hand-edit build outputs, R13).

## Deliverables

1. `cities/lindau/content/world.json`
2. `cities/lindau/content/landmarks.json`
3. `cities/lindau/content/collectibles.json`
4. `cities/lindau/content/businesses.json`
5. Additions to `cities/lindau/content/i18n/de.json` and `i18n/en.json`
   (every key you introduce must exist in BOTH locales — the validator
   enforces identical leaf-key sets).
6. Only if a landmark's `discovery.facts` needs a fact that doesn't exist
   yet: append new facts to `cities/lindau/content/facts.json` following
   the existing entries' exact shape (sources with URL, publisher,
   accessed date, quality A/B/C; `verified` and `sensitivity` rules below).

## What already exists (read these first)

- **`cities/lindau/research/content-kit.json`** — your primary data
  source, exported from the build specifically for this task. Contains:
  - `slice_bbox` and `frame` (game-frame coords),
  - `districts` — ids/names for the `district` fields,
  - `pois` — 310 POIs with stable `poi_osm_*` ids, category, name
    (61 named), and frame-space `pos` (the build already resolved them;
    these are the ids your `place` refs and business POIs must use),
  - `landmark_candidates` — 135 named landmark-ish OSM features inside
    the slice, with `osm` (convert `node/123` → `"n/123"`,
    `way/456` → `"w/456"` for the `ref.osm` field), tags and
    `wikidata` where present,
  - `osm_names_to_avoid` — 1,328 real OSM names; your business names
    must not collide with any of them (the local validator
    cross-checks this exact list plus `tools/data/brands.txt`).
- `cities/lindau/content/facts.json` — 30 authored facts with real
  sources. Reuse these `fact_*` ids instead of inventing new ones.
- `cities/lindau/content/i18n/de.json` / `en.json` — currently empty
  (`{}`); you create all keys in both files, mirroring each other
  exactly.
- `schemas/*.schema.json` — the binding contracts: `world.schema.json`,
  `landmarks.schema.json`, `collectibles.schema.json`,
  `businesses.schema.json`, `facts.schema.json`, `i18n.schema.json`.
- `playbook/foundations/02-conventions.md` — id prefixes and the `place`
  object rules.
- `cities/lindau/city.yaml` — frame (origin EPSG:25832 [551500, 5266100],
  h0 395.0) and the frozen frame bbox.

Note: `cities/*/build/` and `cities/*/cache/` are gitignored, so you
cannot see them — everything you need from them is exported into the
content kit above. Do not ask for the raw files.

## Slice scope

Everything must fit the slice box: frame x ∈ [-290, 210], z ∈ [-257, 243]
(about 500 × 500 m of Lindau island: harbor with lighthouse and lion,
old town, Reutin edge). This is the playable slice, not the whole city.

## Hard rules (validator-enforced)

- **Schema-valid JSON**, draft 2020-12. Required fields per schema; ids
  follow the prefix conventions (`lm_`, `col_`, `cs_`, `sp_`, `vs_`,
  `fact_`, `poi_`).
- **`place` objects** — in order of preference:
  1. `{"poi": "poi_osm_n123"}` — ids from chunk `meta.json` pois arrays;
  2. `{"osm": "w/456"}` — tools resolve the centroid;
  3. `{"landmark": "lm_x", "offset": [dx, dz]}`;
  4. `{"entrance": "ent_syn_b31"}`;
  5. `{"pos": [x, z], "src": "picker:2026-12-25"}` — coordinates only from
     a tool output (R1: never type coordinates you did not get from a
     tool). The `src` tag records provenance.
- **Businesses are fictional.** Schema: `"fictional": true` is a const.
  A business name must NOT collide with any entry in the kit's
  `osm_names_to_avoid` or `tools/data/brands.txt` (the validator
  cross-checks both case-insensitively). Invent plausible
  Bavarian-Swabian shop names; `notes` should say what kind of shop it
  is and which POI it decorates. Map each business to a real POI id
  from the kit's `pois` list (bakery, bookshop, cafés, and so on) —
  they render as shop signs on the ground floors. Aim for 20–40.
- **Facts:** non-`none` sensitivity requires at least one quality-A
  source; `verified: true` requires an A or B source. Landmark
  `discovery.facts` reference existing fact ids only.
- **i18n:** every locale file must have exactly the same leaf keys.
  German first (the game's home locale), English mirror.
- **No city-name leakage:** never write "lindau" (or the city's other
  guard terms) in engine or pipeline code files — content JSON is fine.

## Content targets (slice-sized, quality over quantity)

- **world.json** — 4–6 spawns (`sp_*`): harbor promenade (on_foot), old
  town market square (on_foot), a car spot near the harbor ring road,
  a bicycle spot. One `vehicle_spots` per spawn that grants a vehicle.
  `heading_deg` roughly facing the interesting view. `place_sign` and
  `plate` (Lindau's license plate code is "LI") if the schema slots fit
  naturally; each needs a backing fact id from `facts.json` (it already
  contains an LI registration fact — check before adding new facts).
- **landmarks.json** — 10–15 landmarks, tier A for the harbor trio
  (lighthouse/Mangturm, Bavarian lion — OSM `w/969599437`
  "Löwendenkmal", Mangturm — OSM `n/13031040740`) plus old town hall
  (`n/184295043`) and the Minster/St. Mang church; tier B/C for the
  rest. Pick from the kit's `landmark_candidates` (convert `node/…` →
  `n/…`, `way/…` → `w/…` for `ref.osm`). Every landmark: real `ref.osm`
  and `ref.wikidata` where the kit or your knowledge gives a confident
  Q-id; `discovery.radius_m` 15–40; `blurb_key` into i18n; facts reused
  from `facts.json` (check before adding new facts). The buildings come
  from Bavarian LoD2 data, but the lighthouse and lion are NOT real 3D
  in the build yet — set `model.strategy: "lod2_only"` and keep
  `status: "candidate"` for anything without a kit; be honest in
  `notes`.
- **collectibles.json** — 2–3 sets (`cs_*`), 5–10 items each, all inside
  the slice box. Theme ideas that fit the existing facts: Lindau lindens
  (linden-tree spots), harbor walking tour, old-town gates and towers.
  Set rewards modest (coins 25–100).
- **businesses.json** — as above; category strings free-form lowercase.

## Verification

You cannot run the repo's Python validator (no local checkout of the
ignored data, no environment). Instead:

1. Validate every JSON file against its schema yourself as far as your
   environment allows (jsonschema against `schemas/*.schema.json` — the
   schemas and your authored files are the only inputs needed for the
   pure-schema part).
2. Leave the changes uncommitted (a patch, or files listed in your
   report — per your constraints). The local agent runs
   `tools/validate.py lindau` on them and will send back any errors for
   you to fix in the next round.

## Reporting

End your task with: files produced, counts (spawns/landmarks/sets/
businesses/facts added/i18n keys added), any schema-validation output,
and every place where you guessed (missing wikidata id, uncertain
position). Do not commit or push.
