# 01 — Architecture

## The one rule
**The engine knows nothing about any city.** A new city means new data and new content, never engine edits.
Enforced by: AGENTS.md R5; every engine test runs on the synthetic fixture city `cities/_fixture`; `tools/guard_engine.py` (part of `make check`) fails if any city id other than `_fixture` appears in `engine/`, `pipeline/` or `tools/`.

## Three parts

```
                 OFFLINE (Python)                                   BROWSER (TypeScript)
 open data ──► citycompiler                         build/  ──►  engine
 OSM, LoD2,    fetch → terrain → roads → water →    (chunks,      streams chunks, renders, physics,
 DEM, Wiki…    buildings → ground → props → POIs →   graph,       player, vehicles, missions,
               chunks → minimap → QA                 minimap)     activities, UI, audio
               research: scout, landmarks, refs                        ▲
                         ▲                                             │
                         └──── cities/<city>/city.yaml + content/ ─────┘
                               (the "city pack": config + authored content)
```

- **Pipeline** (`pipeline/`, Python): deterministic, cached, idempotent. Converts open data into chunk files.
- **Engine** (`engine/`, TypeScript + three.js + Rapier): generic runtime. Reads `build/manifest.json` plus `content/**`.
- **City pack** (`cities/<city>/`): `city.yaml`, research, content JSON, ledgers, QA reports. Generated `build/` and `cache/` are not committed.

Three kinds of work, with different failure modes and different checks:

| System | Nature | Typical failure | Caught by |
|---|---|---|---|
| World compiler (`pipeline/`) | deterministic: data → geometry | misaligned or broken geometry | geodata QA, probes, shot sheets (G1) |
| City intelligence (`research/`, `content/`) | research, curation, creative writing | wrong fact, unrecognisable landmark, boring mission | fact-ledger rules, blind test (G2), playtests (GS, G3, G5) |
| Game runtime (`engine/`) | generic code | bugs, bad feel, slow frames | unit and headless physics tests, flow tests, bench, feel forms |

The research tools ship inside the `citycompiler` package for convenience, but their results reach the world build only through committed, validated content files (`content/landmarks.json`, `content/identity.json`). A world build must be reproducible from `sources.lock.json` plus the committed content; live API results (Wikidata, Commons) are dated snapshots under `research/`.

## Repository layout

```
<repo>/
  AGENTS.md  STATUS.md  DECISIONS.md  ENGINE_REQUESTS.md  PLAYBOOK_FEEDBACK.md
  playbook/                     this playbook (read-only for agents)
  schemas/                      JSON Schemas (copied from playbook/schemas in A0, extended by Track A)
    archetypes/<id>.json        parameter schema per activity archetype (A6)
  tools/                        task.py, validate.py, spatial_check.py, scorecard.py, palette.py, names.py, credits.py, effort.py, shots.py, drive.py, guard_engine.py
  pipeline/citycompiler/        the city compiler (A1)
  engine/                       Vite + TS app (A2–A8)
    src/{core,world,physics,player,vehicles,gameplay,activities,npc,ui,audio,debug,landmarks}/
    assets/                     generic CC0 assets: catalog.json, facades/, textures/, models/, audio/
    tests/                      vitest (unit, headless physics), e2e/ (Playwright)
  cities/
    _fixture/                   synthetic offline test city (A0.7)
    <city>/
      city.yaml  districts.json  ledger.json  sources.lock.json  RETRO.md
      research/                 dossier.md, memories.md, district-scores.json, pilot-proposal.md, refs/, sources/
      content/                  landmarks.json, landmarks/*.spec.json, activities/*.json, missions/*.json,
                                story/*.json, facts.json, collectibles.json, world.json, identity.json,
                                businesses.json, i18n/<lang>.json
      qa/                       shots.json, bench-path.json, reports, plots, sheets (small files only)
      build/                    GENERATED, not committed: manifest.json, chunks/, roads.graph.json, minimap/
      cache/                    downloads, not committed; cache/manual/<source-id>/ for manual downloads
  legacy/                       old prototypes, read-only
```

## Tech stack (pinned defaults)

| Area | Choice | Why | Change only via |
|---|---|---|---|
| Runtime language | TypeScript, `strict: true` | the compiler catches agent mistakes before runtime | DECISIONS.md |
| Bundler / dev server | Vite | standard, fast, WASM-friendly | DECISIONS.md |
| Rendering | three.js `WebGLRenderer` (WebGL2) | most training data for models; works on desktop and iPad Safari | Engine Request |
| Physics | Rapier (`@dimforge/rapier3d-compat`) | fast WASM; raycast vehicle and kinematic character controllers; runs headless in Node for tests | Engine Request |
| UI | plain DOM + CSS overlays; `lil-gui` for debug only | no framework churn | DECISIONS.md |
| Tests | vitest (unit + headless physics), Playwright (e2e, screenshots, bench) | | |
| Pipeline | Python ≥ 3.11: pyproj, shapely ≥ 2, numpy, rasterio, lxml, mapbox-earcut, trimesh, pygltflib, osmium (pyosmium), Pillow, matplotlib, jsonschema, pyyaml, requests | | |
| CLI tools | `osmium-tool`, `@gltf-transform/cli` (meshopt compression) | | |
| Content format | JSON + JSON Schema (draft 2020-12); `city.yaml` is the only YAML | validators everywhere | |
| Hosting | any static host or CDN | no server runtime | |

WebGPU (which Ruhrside uses) is a later option behind an Engine Request; WebGL2 is the safer default for agent-written shaders and for tablets.

## Engine modules

| Module | Responsibility | Main export |
|---|---|---|
| `core/app` | boot, URL params, profile, fixed-step loop (physics 60 Hz, render per frame) | `startApp()` |
| `core/pack` | load manifest, content, i18n for `?city=` | `CityPack` |
| `world/streamer` | load/unload chunks by distance and tier | `ChunkStreamer` |
| `world/terrain` `world/buildings` `world/roads` `world/water` `world/props` | chunk layers | `*Layer` |
| `world/environment` | sun, sky, fog, time of day, weather, night lights | `Environment` |
| `landmarks` | build landmarks from kit specs or load GLB | `LandmarkLayer` |
| `physics` | Rapier world, colliders per chunk, probes | `Physics` |
| `player` | on-foot controller, cameras, input (keyboard, mouse, gamepad, touch) | `Player` |
| `vehicles` | vehicle definitions, controllers per class, enter/exit, damage | `VehicleSystem` |
| `gameplay` | event bus, zones, timers, mission runner, progress/save | `Events`, `MissionRunner`, `Progress` |
| `activities` | archetype registry and lifecycle, medals | `ActivityHost` |
| `npc` | ambient pedestrians, talkers, doorbells | `Crowd` |
| `ui` | HUD, minimap, map, menus, dialogue, arcade cards | `UI` |
| `audio` | ambience beds, positional emitters, engine loops | `AudioMix` |
| `debug` | overlays, position picker, teleport, `window.__game` test API | `Debug` |

## Contracts (where they are defined)
- `city.yaml` → `schemas/city.schema.json`
- `build/manifest.json` and chunk files → `02-conventions.md` §Chunk files
- `content/**` → `schemas/*.schema.json` (+ `schemas/archetypes/*.json` for activity params)
- The engine reads only `build/` and `content/` through `CityPack`. It never reads `research/`.

## Scale strategy
Three detail tiers (hero, surrounding, background) and 250 m streaming chunks keep the pilot small and let the same pack grow to a whole city. A district's tier can be raised later; chunk ids never change because the frame is frozen. Budgets: `04-gates-scorecards-budgets.md`.

## Deliberately not in v1
Interiors (except 1–2 small hand-built rooms if a mission needs them), traffic-rule simulation, multiplayer, destructible buildings, procedurally generated quests, voice acting, server-side leaderboards.
