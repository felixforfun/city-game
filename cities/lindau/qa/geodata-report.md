# geodata QA report — lindau

version `fcbb7b8-2026-12-26`, generated 2026-12-26T23:53:33+00:00, area `box:slice`

## Metrics

| metric | value |
|---|---|
| building_coverage | 0.6302 |
| road_emitted (roads qa) | 0.993 |
| graph_lcc | 0.939 |
| layer_merges | 0 |
| ramp_steps | 0 |
| terrain min/max (m) | -11.71 / 17.28 |
| terrain spikes > 2 m (land / water-carve) | 786 / 9106 |
| water_depth_ok | 1.0 |
| props | 23738 |
| chunks total (MB) | 49.0 |
| largest chunk | c_0_-1 (4334 kB) |
| terrain seam step (m) | 0.05 |
| duplicate buildings | 0 |

## Errors
- terrain step at shared edges 0.05 m

## Warnings
- r/2777385: lake level from DEM median 3.80 m (QA warning per card)
- r/12150116: lake level from DEM median 3.86 m (QA warning per card)
- r/15510201: lake level from DEM median -0.05 m (QA warning per card)
- r/15510202: lake level from DEM median -0.05 m (QA warning per card)
- w/17653323: lake level from DEM median 5.67 m (QA warning per card)
- w/17676442: lake level from DEM median 4.51 m (QA warning per card)
- w/36894981: lake level from DEM median -0.11 m (QA warning per card)
- w/40115141: lake level from DEM median -0.11 m (QA warning per card)
- w/51260943: lake level from DEM median 4.50 m (QA warning per card)
- w/54419700: lake level from DEM median 4.51 m (QA warning per card)
- w/115831483: lake level from DEM median 4.59 m (QA warning per card)
- w/126125925: lake level from DEM median 3.83 m (QA warning per card)
- w/126129409: lake level from DEM median 4.59 m (QA warning per card)
- w/201111119: lake level from DEM median 4.59 m (QA warning per card)
- w/205611648: lake level from DEM median 3.76 m (QA warning per card)
- w/206384211: lake level from DEM median 3.03 m (QA warning per card)
- w/206635624: lake level from DEM median 4.21 m (QA warning per card)
- w/206637000: lake level from DEM median 3.83 m (QA warning per card)
- w/208417827: lake level from DEM median -0.11 m (QA warning per card)
- w/371272761: lake level from DEM median 2.75 m (QA warning per card)
- w/371537603: lake level from DEM median 4.59 m (QA warning per card)
- w/377129129: lake level from DEM median 2.88 m (QA warning per card)
- w/385873417: lake level from DEM median 4.59 m (QA warning per card)
- w/486873217: lake level from DEM median 4.59 m (QA warning per card)
- w/749612571: lake level from DEM median 4.59 m (QA warning per card)
- w/1124606303: lake level from DEM median 4.59 m (QA warning per card)
- w/1124606309: lake level from DEM median 4.60 m (QA warning per card)
- w/1147727980: lake level from DEM median -0.05 m (QA warning per card)
- w/1147727981: lake level from DEM median -0.05 m (QA warning per card)
- w/1147727982: lake level from DEM median -0.05 m (QA warning per card)
- w/1147728014: lake level from DEM median 0.68 m (QA warning per card)
- w/1147733311: lake level from DEM median 4.63 m (QA warning per card)
- w/1193401633: lake level from DEM median 3.97 m (QA warning per card)
- w/1237833341: lake level from DEM median 5.90 m (QA warning per card)
- w/1237833342: lake level from DEM median 4.13 m (QA warning per card)
- w/1237833343: lake level from DEM median 4.96 m (QA warning per card)
- w/1245003305: lake level from DEM median 4.59 m (QA warning per card)
- w/1309216281: lake level from DEM median 4.51 m (QA warning per card)
- road graph largest component only 0.939
- 786 terrain spikes > 2 m on land (9106 more at water-carve shorelines)

Verdict: 1 ERRORS, 40 warnings.
