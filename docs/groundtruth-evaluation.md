# Groundtruth (`satyamlohiya/groundtruth`) evaluation for city-game

Date: 2026-12-25. Decision status: **recommendation only — no adoption, no
irreversible or costly action taken while the human is away.**

## Verdict

Do not adopt Groundtruth wholesale. Borrow a small set of simulation ideas
(road-graph traffic routing and pedestrian placement), keep the existing
vanilla-three + Rapier architecture, and use procedural or clearly licensed
CC BY 4.0 assets. Three reasons block wholesale reuse: licensing, stack
mismatch, and asset/style consistency with the Lindau data pipeline.

## Evidence collected from the repository

- **Stack:** React Three Fiber (R3F) + three.js + Rapier. Our engine is
  vanilla three.js 0.188 with `rapier3d-compat` 0.21 and a custom streaming,
  facade, terrain and chunk pipeline (`engine/src/world/`). Porting would
  mean rewriting the scene graph and streaming layer for no measurable gain.
- **Content:** real OpenStreetMap road geometry, kinematic traffic cars
  following the road graph, pedestrians (Mixamo rigs and walk/run/idle
  clips), boats, trees and props.
- **Licences:**
  - Cars and props: mostly CC BY 4.0, but some cars are
    **CC BY-NC-SA 4.0** — non-commercial restriction, incompatible with a
    general game use unless removed.
  - People: **Adobe Mixamo** models and animations. Their licence and
    redistribution terms need a human review before shipping; default to
    not using them.
  - Mesh files observed: `cars/hatch-milano-95.glb` (~1.2 MB),
    `cars/sedan-bmw-e30.glb` (~1.0 MB), `people/remy.glb` (~3.1 MB),
    `people/ch07.glb` (~2.2 MB). Static car meshes; people carry skinned
    walk/run/idle clips.
- **Traffic logic:** cars choose edges via `nextEdge`, track
  nearest-edge/lane position and stop for obstacles. Useful as reference;
  the same idea is already implemented in our pure-TypeScript deterministic
  simulation (`engine/src/life/road-network.ts`, `traffic-sim.ts`,
  `pedestrian-sim.ts`) with instanced procedural meshes, no new assets.

## What to take, what to leave

| Item | Recommendation | Why |
|---|---|---|
| Traffic routing / lane / stopping behaviour | Take the ideas; already reimplemented deterministically | Fits streaming chunks and headless tests; no asset licence |
| Pedestrian placement along footways | Already reimplemented locally | Same |
| CC BY 4.0 car/prop models (if desired later) | Optional, with ledger + in-game attribution | Licence-compatible but adds asset pipeline work and download weight; current procedural cars are style-consistent |
| CC BY-NC-SA 4.0 cars | Do **not** use | Non-commercial restriction |
| Mixamo people | Do **not** use without a human licence review | Redistribution terms and instance count; procedural walkers already ship |
| R3F/Rapier app shell and content | Do **not** port | Stack mismatch; our pipeline already generates Lindau-specific geometry |

## Morning decisions for the human

1. Keep procedural traffic/pedestrians (recommended) or add a few CC BY 4.0
   GLB car models with attribution? Adding models costs load time and an
   asset ledger entry but may improve close-up looks.
2. Do you want any Mixamo or NC assets at all? Default: no.
3. Groundtruth is best treated as a design reference, not an asset or code
   dependency.
