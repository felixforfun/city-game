"""A1.14 QA report tests against the fixture city."""

import json
from pathlib import Path

import pytest
from shapely.ops import unary_union
from shapely import wkt as shp_wkt

from citycompiler import config
from citycompiler.process import qa_report as qr

CITY_ROOT = Path(__file__).resolve().parents[2] / "cities" / "_fixture"


@pytest.fixture(scope="module")
def report():
    city = config.load("_fixture")
    area = config.resolve_area(city, "box:test")
    out = qr.run_qa(city, area, city.build_dir / "work")
    doc = json.loads((CITY_ROOT / "qa" / "geodata-metrics.json").read_text())
    return city, area, out, doc


def test_report_clean(report) -> None:
    _city, _area, _out, doc = report
    assert doc["errors"] == []
    # the fixture's one card-mandated warning: lake level from DEM median
    assert all("lake level" in w or "spikes" in w for w in doc["warnings"])


def test_metrics_present(report) -> None:
    _city, _area, _out, doc = report
    m = doc["metrics"]
    for key in ("building_coverage", "road_emitted", "graph_lcc",
                "layer_merges", "ramp_steps", "terrain", "water_depth_ok",
                "props", "chunk_sizes"):
        assert key in m, key
    assert m["road_emitted"] == pytest.approx(1.0)
    assert m["graph_lcc"] == pytest.approx(1.0)
    assert m["water_depth_ok"] == pytest.approx(1.0)


def test_seam_step_below_threshold(report) -> None:
    _city, _area, _out, doc = report
    seams = doc["seams"]
    assert seams["terrain_step_ok"], seams
    assert seams["duplicate_buildings"] == []
    assert seams["terrain_step_shared_edges_max_m"] < qr.SEAM_STEP_M


def test_land_spikes_are_zero(report) -> None:
    """Bathymetry carve cliffs sit at shorelines; walkable land has none."""
    _city, _area, _out, doc = report
    assert doc["metrics"]["terrain"]["spikes_land"] == 0
    assert doc["metrics"]["terrain"]["spikes_water_carve"] > 0


def test_plots_and_summary_written(report) -> None:
    _city, area, _out, _doc = report
    for name in ("tier_map", "hillshade", "ground_classes",
                 "graph_components", "lod2_vs_osm"):
        p = CITY_ROOT / "qa" / "plots" / f"{name}.png"
        assert p.is_file() and p.stat().st_size > 1000, p
    text = (CITY_ROOT / "qa" / "geodata-report.md").read_text()
    assert "no errors" in text


def test_building_coverage_matches_index(report) -> None:
    _city, area, _out, doc = report
    idx = json.loads((CITY_ROOT / "build/work/buildings/index.json").read_text())
    idx += json.loads((CITY_ROOT / "build/work/buildings/index_osm.json").read_text())
    fp = unary_union([shp_wkt.loads(e["footprint"]) for e in idx
                      if e.get("bid") is not None and e.get("footprint")])
    want = fp.area / area.hero.area
    assert doc["metrics"]["building_coverage"] == pytest.approx(want, abs=1e-3)
