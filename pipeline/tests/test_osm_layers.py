"""A1.2: fixture OSM counts must equal cities/_fixture/README.md."""

from pathlib import Path

import pytest

from citycompiler import config
from citycompiler.frame import Frame
from citycompiler.sources import adapters
from citycompiler.sources import osm_parse

ROOT = Path(__file__).resolve().parents[2]
EXTRACT = ROOT / "cities/_fixture/cache/manual/osm/fixture.osm"


@pytest.fixture(scope="module")
def layers():
    city = config.load("_fixture")
    frame = Frame(city["frame"])
    osm = osm_parse.parse_osm(EXTRACT)
    return osm_parse.to_layers(osm, frame)


def test_extract_exists() -> None:
    assert EXTRACT.is_file()


def test_counts_per_readme(layers) -> None:
    c = osm_parse.counts(layers)
    # README "Roads and paths": 4 streets + 1 bridge deck + 2 footways + 2 park paths
    assert len(layers.highways) == 9
    assert len(layers.plazas) == 1
    # water: pond + river
    assert len(layers.water) == 2
    assert len(layers.waterways) == 0
    # green: 1 park (paths are highways); furniture separate
    assert len(layers.landuse) == 1
    # buildings: 12 + 1 building:part
    assert len(layers.buildings) == 12
    assert len(layers.building_parts) == 1
    # pois: 5 shops + fountain + 2 benches + parking lot
    assert len(layers.pois) == 9
    assert sum(1 for p in layers.pois if p["tags"].get("amenity") == "bench") == 2
    assert sum(1 for p in layers.pois if p["id"] in
               {"n/100001", "n/100002", "n/100010", "n/100011", "n/100012"}) == 5
    # entrances 2, trees 20, tree row 1
    assert len(layers.entrances) == 2
    assert len(layers.trees) == 20
    assert len(layers.tree_rows) == 1
    # man_made pier 1; rail + platform 2; admin relations 3
    assert len(layers.man_made) == 1
    assert len(layers.railways) == 2
    assert len(layers.admin) == 3
    assert len(layers.aeroways) == 0
    assert len(layers.barriers) == 0
    assert len(layers.planters) == 0
    assert len(layers.traffic_signs) == 0
    unused = {k: v for k, v in c.items() if k not in (
        "highways", "plazas", "water", "waterways", "landuse", "buildings", "building_parts",
        "pois", "entrances", "trees", "tree_rows", "man_made", "railways", "admin", "aeroways",
        "barriers", "planters", "traffic_signs")}
    assert not unused


def test_contract_positions(layers) -> None:
    def centroid(rec):
        xs = [p[0] for p in rec["points"]]
        zs = [p[1] for p in rec["points"]]
        return sum(xs) / len(xs), sum(zs) / len(zs)

    tower = next(b for b in layers.buildings if b["id"] == "w/200030")
    assert all(abs(v - e) < 0.5 for v, e in zip(centroid(tower), (235.0, -210.0)))
    pier = next(r for r in layers.man_made if r["id"] == "w/200010")
    pts = pier["points"]
    assert pts[0] == pytest.approx([360.0, -360.0], abs=0.5)
    assert pts[-1] == pytest.approx([360.0, -378.0], abs=0.5)
    square = layers.plazas[0]
    assert square["id"] == "w/200020"
    assert square["tags"]["name"] == "Marktplatz"
    pond = next(r for r in layers.water if r["id"] == "w/200040")
    assert len(pond["points"]) == 16


def test_admin_relation_rings(layers) -> None:
    oldtown = next(r for r in layers.admin if r["id"] == "r/300001")
    assert oldtown["tags"]["name"].startswith("Oldtown")
    (ring,) = oldtown["rings"]["outer"]
    xs = [p[0] for p in ring]
    assert min(xs) == pytest.approx(0, abs=0.5) and max(xs) == pytest.approx(300, abs=0.5)


def test_overpass_licence_and_parser() -> None:
    info = adapters.OsmOverpass({}).licence()
    assert info.attribution and info.url and info.id
    xml = ('<osm version="0.6"><node id="1" lat="47.85" lon="9.00">'
           '<tag k="amenity" v="cafe"/></node>'
           '<way id="2"><nd ref="1"/><nd ref="1"/><tag k="building" v="yes"/></way></osm>')
    osm = osm_parse.parse_osm(xml)
    assert osm.nodes[1] == (47.85, 9.00)
    assert osm.way_tags[2]["building"] == "yes"


def test_pick_extract_smallest_containing() -> None:
    index = {"features": [
        {"properties": {"name": "Bayern", "urls": {"pbf": "https://x/bayern-latest.osm.pbf"}},
         "geometry": {"type": "Polygon", "coordinates": [[[9, 47], [13, 47], [13, 51], [9, 51], [9, 47]]]}},
        {"properties": {"name": "Schwaben", "urls": {"pbf": "https://x/schwaben-latest.osm.pbf"}},
         "geometry": {"type": "Polygon", "coordinates": [[[9, 47], [11, 47], [11, 49], [9, 49], [9, 47]]]}},
        {"properties": {"name": "Hessen", "urls": {"pbf": "https://x/hessen-latest.osm.pbf"}},
         "geometry": {"type": "MultiPolygon",
                      "coordinates": [[[[8, 49], [10, 49], [10, 51], [8, 51], [8, 49]]]]}},
    ]}
    name, url = adapters.pick_extract(index, (47.8, 9.6))
    assert name == "Schwaben" and url.endswith("schwaben-latest.osm.pbf")
    name, url = adapters.pick_extract(index, (50.0, 8.5))
    assert name == "Hessen"
    with pytest.raises(adapters.SourceError):
        adapters.pick_extract(index, (60.0, 20.0))


def test_pbf_path_requires_pyosmium(tmp_path: Path) -> None:
    pbf = tmp_path / "x.osm.pbf"
    pbf.write_bytes(b"")
    try:
        import osmium  # noqa: F401

        pytest.skip("pyosmium installed")
    except ImportError:
        pass
    with pytest.raises(adapters.SourceError, match="pyosmium"):
        adapters.read_pbf(pbf)
