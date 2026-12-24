# A5 — Gameplay framework

Goal: data-driven missions and activities, progression, HUD, menus, dialogue, i18n, ambient NPCs and audio. Cities only write JSON (schemas: `mission`, `activity`, `story`, `world`, `collectibles`, `i18n`).

### A5.1 Events, zones, timers  🟡
Do: typed event bus (`enterZone`, `exitZone`, `vehicleEnter`, `vehicleExit`, `interact`, `itemPicked`, `itemDropped`, `photoTaken`, `dialogueEnded`, `activityEnded`, `timerExpired`, `discovered`). Zones: sphere, box, polygon (prism) triggers resolved from `place` objects. Timers pausable with the game.
Check: unit tests for zone enter/exit with a moving test body.

### A5.2 Mission runner  🟡
Do: load `content/missions/*.json`; run `steps` sequentially; each step type is a small class with `start/update/isDone/fail`. Step vocabulary (validate params per type in `tools/validate.py` too):

| type | params | completes when |
|---|---|---|
| `go_to` | `target` (place), `radius` = 6, `mode` = any/on_foot/vehicle | player inside radius |
| `enter_vehicle` | `vehicle` (def id or `spawned:<id>`) | player seated |
| `exit_vehicle` | | on foot |
| `checkpoints` | `points` (places), `ordered` = true, `radius` = 8 | all passed |
| `deliver` | `item`, `from` (place), `to` (place), `fragile` = false | item dropped inside `to` |
| `collect` | `items` (places) or `set` (collectible set id), `count` | count reached |
| `talk` | `character`, `dialogue` | dialogue ended |
| `interact` | `target` (place/entrance), `label_key` | interact pressed in range |
| `photo` | `target` (landmark/poi), `min_screen_frac` = 0.15 | valid photo (A6 photo_hunt check) |
| `park` | `spot` (place), `heading_deg`, `pos_tol` = 0.7, `yaw_tol` = 10, `speed_max` = 0.5 | parked inside tolerance |
| `wait` | `seconds` | elapsed |
| `activity` | `activity` (id), `min_medal` = bronze | activity ended with medal |
| `cutscene` | `shots` (list of {place, look_at, seconds}), `dialogue`? | finished or skipped |
| `spawn` | `entity` (vehicle/prop/npc def), `at` (place), `id` | instantly |
| `set_flag` | `flag`, `value` | instantly |
| `if_flag` | `flag`, `then` (step ids), `else` | instantly (jumps) |

`fail_if` per step or mission: `timer` {seconds}, `vehicle_destroyed`, `item_damaged` {max}, `left_area` {area place, radius}. Failure → retry from the last step marked `checkpoint: true`. On success apply `rewards` and `unlocks`.
Check: the fixture mission `ms_fixture_prologue` (from `playbook/examples/_fixture/`) completes in an e2e test using `window.__game.mission.completeStep()` for player-dependent steps.

### A5.3 Interaction system  🟡
Do: interactables registered from content (entrances with `doorbell`, NPC talkers, vehicles, activity starts, collectibles): prompt when in range and in view, one key. Doorbells play a ring and show a random line from `world.json doorbell_lines` for that district (Ruhrside lets you ring doorbells and the neighbours answer).
Check: e2e rings a fixture doorbell.

### A5.4 Activity host  🟡
Do: implement the archetype contract from A6, an arcade "card" model (title, description, district, vehicle, est. minutes, best result, medal), start/restart/quit flow, countdown, results screen with medal thresholds from the activity file, best-result storage.
Check: fixture activity runs, ends, stores the best time.

### A5.5 Progress and save  🟡
Do: `localStorage["citygame:<city>:v1"]`: story progress and flags, unlocks, activity bests and medals, discovered landmarks, collectibles, settings, pack version. Export/import as a string (testing and support). Landmark discovery triggers when within `discovery.radius_m` and in view; shows the blurb (i18n key, facts).
Check: reload keeps progress; version mismatch shows a notice and migrates or resets.

### A5.6 HUD  🟡
Do: objective text and distance, waypoint arrow, minimap, timer, speed (km/h), damage indicator, interaction prompt, toasts (discovered, collected, medal), letterbox for cutscenes.

### A5.7 Menus and modes  🟡
Do: title screen (city name on a place-name-sign style card, slow flyover behind), **Story** (continue / chapter select after completion), **Arcade** (grid of cards, filters by district, vehicle and type, all unlocked by default like Ruhrside; config flag to lock), **Daily challenge** (rules in A5.7b; local best only), **Open City** (pick a start place from `world.json spawns`, choose vehicle from unlocked set), Settings (quality, language, controls, invert Y, volume), Credits (generated, A7.8), Pause (resume, map, restart activity, quit).
Check: e2e navigates every menu on the fixture.

### A5.7b Daily challenge rules  🟡
The date seed (YYYYMMDD) picks one eligible activity and one or two compatible modifiers.

| Modifier | Effect | Eligible when |
|---|---|---|
| `night` | 22:00, lamps on | the activity area has street lamps or the vehicle has lights |
| `rain` | rain, grip −15 % | the vehicle is not a plane or parachute |
| `fog` | visibility 120 m | the activity has a waypoint arrow or checkpoints |
| `mirrored` | checkpoint order reversed | `checkpoint_race` with ≥ 3 checkpoints whose reversed route passes the spatial check |
| `vehicle_swap` | another vehicle class | the activity's placement requirements still hold for that class (spatial check) |
| `time_attack` | gold time −15 % | metric `time_s` |
| `no_minimap` | minimap hidden | at most 2 stops or checkpoints, within 400 m of each other |
| `fragile` | cargo breaks at half the damage | `delivery_run` |

Rules: never the same activity within 14 days; never the same modifier pair within 7 days; at most 2 modifiers. Activities opt out with `daily.eligible: false` or exclude single modifiers with `daily.exclude_modifiers`. `tools/validate.py` precomputes the next 30 days per city and warns below 5 eligible activities; below 3, the menu hides the daily challenge for that city.
Check: a unit test over 365 seeded days finds no rule violation.

### A5.8 Dialogue and i18n  🟡
Do: dialogue box with speaker name and colour, line-by-line advance, optional choices that set flags; text from `content/i18n/<lang>.json`; language switch at runtime; fallback to the first locale with a console warning (validator prevents this in shipped packs).
Check: switching `?lang=en`/`de` changes all visible strings in the fixture.

### A5.9 Ambient crowd and talkers  🟡
Do: pedestrians walk a footway/sidewalk graph built from the road graph's pedestrian edges, density by area type and time of day; CC0/MIT characters (Quaternius, Microsoft Rocketbox) with walk and idle; animated within 60 m, hidden beyond; talk on interact → random district line from `world.json chatter`. No physics ragdolls; bumping makes them step aside.
Check: smoke test with 60 pedestrians on the fixture; the real check is the bench at the profile's crowd density across every loaded chunk (A7.6).

### A5.10 Audio  🟡
Do: ambience beds per area class (harbour, old town, park, road, forest), positional emitters (fountains, church bells on the hour for landmarks with `bells: true` in their spec), vehicle engine loops with pitch by speed, UI sounds, success and fail stingers. All CC0 or ledgered; MP3 for compatibility.

### A5.11 Optional: ambient traffic  🔴 (after MA1)
Do: cars follow road-graph lanes at class speeds, keep distance, yield at junctions by simple priority, despawn far from the player. No traffic lights logic in v1 beyond stopping at mapped signals randomly.

Done when (A5): the fixture city has a playable prologue, an arcade card, a daily challenge, Open City with 2 spawns, saves that survive reload, DE/EN switching.
