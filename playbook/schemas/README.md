# Schemas

JSON Schema (draft 2020-12) for every city-pack file. A0.4 copies them into the repo's `schemas/`; `tools/validate.py` maps files to schemas:

| File | Schema |
|---|---|
| `cities/<c>/city.yaml` | `city.schema.json` |
| `cities/<c>/districts.json` | `districts.schema.json` |
| `cities/<c>/ledger.json`, `engine/assets/ledger.json` | `ledger.schema.json` |
| `content/landmarks.json` | `landmarks.schema.json` |
| `content/landmarks/*.spec.json` | `landmark-spec.schema.json` |
| `content/activities/*.json` | `activity.schema.json` (+ `archetypes/<id>.json` for `params`, written in A6) |
| `content/missions/*.json` | `mission.schema.json` (step params: A5.2 table) |
| `content/story/*.json` | `story.schema.json` |
| `content/facts.json` | `facts.schema.json` |
| `content/collectibles.json` | `collectibles.schema.json` |
| `content/world.json` | `world.schema.json` |
| `content/businesses.json` | `businesses.schema.json` |
| `content/identity.json` | `identity.schema.json` (written by Track A in A2.4) |
| `content/i18n/<lang>.json` | `i18n.schema.json` |

Schemas check shape. `tools/validate.py` also checks meaning: references resolve, i18n keys exist in every locale, medals are ordered, facts are verified where used, positions came from tools.
Tip for local models: pass the matching schema to your inference server's JSON-schema-constrained decoding when generating these files.
