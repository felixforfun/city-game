# geodata QA report — lindau

version `9ebed56-2026-12-26`, generated 2026-12-26T08:43:08+00:00, area `box:slice`

## Metrics

| metric | value |
|---|---|
| building_coverage | 4.4385 |
| road_emitted (roads qa) | 0.99 |
| graph_lcc | 0.038 |
| layer_merges | 0 |
| ramp_steps | 0 |
| terrain min/max (m) | -11.71 / 17.03 |
| terrain spikes > 2 m (land / water-carve) | 122 / 16347 |
| water_depth_ok | 1.0 |
| props | 17600 |
| chunks total (MB) | 18.3 |
| largest chunk | c_0_-1 (4762 kB) |
| terrain seam step (m) | 0.01 |
| duplicate buildings | 0 |

## Warnings
- r/12150116: lake level from DEM median 8.53 m (QA warning per card)
- r/15510201: lake level from DEM median 3.18 m (QA warning per card)
- r/15510202: lake level from DEM median 2.86 m (QA warning per card)
- w/36894981: lake level from DEM median 7.31 m (QA warning per card)
- w/40115141: lake level from DEM median -0.07 m (QA warning per card)
- w/51260943: lake level from DEM median 16.84 m (QA warning per card)
- w/115831483: lake level from DEM median 16.92 m (QA warning per card)
- w/205611648: lake level from DEM median 16.92 m (QA warning per card)
- w/206384211: lake level from DEM median 6.56 m (QA warning per card)
- w/206635624: lake level from DEM median 16.92 m (QA warning per card)
- w/208417827: lake level from DEM median -0.11 m (QA warning per card)
- w/377129129: lake level from DEM median 3.16 m (QA warning per card)
- w/385873417: lake level from DEM median 16.92 m (QA warning per card)
- w/486873217: lake level from DEM median 16.92 m (QA warning per card)
- w/749612571: lake level from DEM median 16.92 m (QA warning per card)
- w/1124606303: lake level from DEM median 16.92 m (QA warning per card)
- w/1147727980: lake level from DEM median 0.67 m (QA warning per card)
- w/1147727981: lake level from DEM median 3.16 m (QA warning per card)
- w/1147727982: lake level from DEM median 3.11 m (QA warning per card)
- w/1147728014: lake level from DEM median 0.04 m (QA warning per card)
- w/1147733311: lake level from DEM median 11.54 m (QA warning per card)
- w/1193401633: lake level from DEM median 4.00 m (QA warning per card)
- w/1237833341: lake level from DEM median 16.92 m (QA warning per card)
- w/1237833342: lake level from DEM median 16.92 m (QA warning per card)
- w/1237833343: lake level from DEM median 16.92 m (QA warning per card)
- road graph largest component only 0.038
- 122 terrain spikes > 2 m on land (16347 more at water-carve shorelines)

Verdict: no errors, 27 warnings.
