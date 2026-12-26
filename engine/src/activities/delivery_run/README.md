# `delivery_run` archetype

Pick up an item at a stop's pickup place, then drop it off at its dropoff
place. Stops are completed in order. Optional `fragile`, `damage_limit` and
`time_limit_s`. Metric is `time_s` (lower is better) or `score` (higher is
better; `max(0, 1000 - elapsed*4) - damage*5`).

Params schema: `schemas/archetypes/delivery_run.json`.

## Module surface

- `deliveryRun` / `deliveryRunModule()` in `index.ts`
- `requirements(params)` returns one `route{mode}` per stop between its
  pickup and dropoff; mirror this in `tools/spatial_graph.py` /
  `tools/spatial_check.py` when adding a mode.
- `create(ctx, params)` uses the shared A5.1 `events`, `timers` and place
  resolver from `ActivityContext`.
- `vehicle` classes: `on_foot`, `car`, `bicycle`, `boat`. `on_foot` requires
  the player to be on foot and uses the player position. The other classes
  require an active vehicle (`ctx.isInVehicle()`) and use its position.
- `fragile: true` without `damage_limit` fails above 30 damage; an explicit
  `damage_limit` always wins. Damage is `ctx.getVehicle().damage`.
- Pickup and dropoff radii are 5 m (`PICKUP_RADIUS_M`, `DROPOFF_RADIUS_M`).
- HUD objective keys are `act.<activity id>.objective.pickup` and
  `act.<activity id>.objective.dropoff`; supply both in every locale.

## How to reskin

1. Copy the shape of `cities/<city>/content/activities/<id>.json`: one
   `stops` entry per parcel with `pickup`, `dropoff` (prefer an `entrance`
   place) and an `item` id.
2. Pick places a tool produced: `poi`, `landmark`, `entrance` or a
   `pos`/`src` pair. Use `on_foot` for pedestrian old towns and `car` for
   drivable streets; verify with `python tools/spatial_check.py <city>`.
3. Compute medals from the spatial route length: for `time_s` use
   `t_ref = route_m / 4` (on foot), then gold `1.10×`, silver `1.30×`,
   bronze `1.60×`.
4. Add the title, description and two objective keys to every locale.
5. Link local flavour to verified facts in `facts` (for example regional
   produce or a landmark's history). Never invent business names.
6. Add `time_limit_s` (or a vehicle `damage_limit`) so the flow test can
   exercise a real fail path.
