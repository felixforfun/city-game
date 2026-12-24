# B2 — Geodata build for the pilot

Goal: the pilot area as streamed chunks that match reality, approved at G1. Requires MA1 and a frozen frame.

### B2.1 Fetch  🟢
Do: `python -m citycompiler <c> fetch --area pilot`. Exit code 3 means manual downloads: copy the printed file list into STATUS.md under `WAITING FOR HUMAN: manual download` and stop; resume when the files are in `cities/<c>/cache/manual/<source-id>/`.
Check: `jq '.entries[] | {source, licence, files: (.files | length)}' sources.lock.json` lists OSM, buildings and terrain, each with a licence.

### B2.2 Build  🟢
Do: `make city CITY=<c> AREA=pilot` (fetch + build + qa; logs in `qa/logs/`). Builds can take a while; read only `tail -n 40` of the log (R9).
Check: exit code 0; `build/manifest.json` exists.

### B2.3 Read the QA metrics  🟢
Do: `jq . qa/geodata-metrics.json` and compare:

| Metric | Target |
|---|---|
| `building_coverage` | ≥ 0.97 |
| `road_emitted` | ≥ 0.98 |
| `graph_lcc` | ≥ 0.95 |
| `terrain_spikes` | 0 |
| `water_depth_ok` | ≥ 0.8 (if the area has water) |
| `warnings` | each one fixed (B2.4) or explained in STATUS.md |

### B2.4 Fix with configuration only  🟢/🟡
One change at a time, rebuild the named stage, re-check B2.3, one STATUS line per fix.

| Symptom | Allowed fix in `city.yaml` | Re-run |
|---|---|---|
| water level wrong | `water_bodies[].level_m` with a gauge fact | `build --area pilot --stage water` |
| lake too shallow or too steep | `water_bodies[].bathymetry` | `--stage water` |
| buildings missing (no 3D tile) | fetch the missing tile, or `sources.buildings.params.fallback_osm: true` | `--stage buildings` |
| a road class too narrow or wide | `defaults.road_widths.<class>` | `--stage roads` |
| wrong roofs on OSM-only buildings | `defaults.roof` | `--stage buildings` |
| too many or too few props | `defaults.props.<type>` density factor | `--stage props` |
| bumpy terrain from a surface model | `sources.terrain.params.smooth_sigma` | `--stage terrain_raw` |
| anything else | Engine Request with metrics, plot paths and shot ids | — |

### B2.5 Shots and bench  🟢
Do: `python tools/shots.py <c> --generate pilot` (12 aerial and 8 street-level views at the top landmark candidates and POIs, plus `qa/bench-path.json`), then `make shots CITY=<c> SET=pilot-aerial`, `make shots CITY=<c> SET=pilot-street`, `make bench CITY=<c>`.
Check: both sheets exist; the bench JSON shows pass or fail per budget metric.

### B2.6 Gate G1  🟢 👁
Packet: `qa/geodata-report.md`, `qa/plots/`, `qa/sheets/pilot-aerial.png`, `qa/sheets/pilot-street.png`, the bench JSON. Questions for the human: streets where you expect them? heights plausible? water right? anything floating or sunk? edges acceptable? Write `WAITING FOR GATE G1`.
Gate-independent while waiting: B3.1–B3.3, B4.1–B4.2.
After G1: apply the requested fixes (B2.4) or record the approval in DECISIONS.md.
