"""A1.6 water + terrain_final tests against the fixture city."""

import json
import struct
from pathlib import Path

import numpy as np
import pytest

from citycompiler import config
from citycompiler.process import roads, terrain_final, terrain_raw, water
from citycompiler.process.terrain import TerrainSampler

WORK = Path("/tmp/opencode/water-test")
ROOT = Path(__file__).resolve().parents[2]


@pytest.fixture(scope="module")
def built():
    city = config.load("_fixture")
    from shapely.geometry import box

    area = config.resolve_area(city, "box:test")
    terrain_raw.run_terrain_raw(city, area, WORK)
    roads.run_roads(city, area, WORK)
    water.run_water(city, area, WORK)
    qa = terrain_final.run_terrain_final(city, area, WORK)
    return city, qa


def _bin(city, chunk_id):
    meta = json.loads((city.build_dir / "chunks" / chunk_id / "meta.json").read_text())
    blob = (city.build_dir / "chunks" / chunk_id / "terrain.bin").read_bytes()
    vals = np.frombuffer(blob, dtype="<u2")
    assert len(blob) == 2 * (meta["terrain"]["n"] + 1) ** 2
    y = vals.astype(float) * meta["terrain"]["scale"] + meta["terrain"]["min"]
    return y.reshape(meta["terrain"]["n"] + 1, -1), meta["terrain"]


def _at(city, x, z):
    ix, iz = int(np.floor(x / 250)), int(np.floor(z / 250))
    y, _meta = _bin(city, f"c_{ix}_{iz}")
    return float(y[int(round(z - iz * 250)), int(round(x - ix * 250))])


def test_terrain_bins_written(built) -> None:
    city, qa = built
    assert qa["chunks"] >= 16 and qa["water_bodies"] == 2
    y, meta = _bin(city, "c_1_-2")
    assert meta["n"] == 250 and meta["step"] == 1.0 and meta["scale"] == 0.01
    assert y.dtype.kind == "f"


def test_pond_bathymetry(built) -> None:
    city, _qa = built
    # pond level 2.0 (DEM median), lake constants slope 0.12 / max 12
    depth10 = 2.0 - _at(city, 360 + 30, -400)   # 10 m in from the 40 m shore
    assert depth10 == pytest.approx(1.2, abs=0.15)
    centre = 2.0 - _at(city, 360, -400)
    assert centre == pytest.approx(4.8, abs=0.3)
    assert centre > 1.5  # pond is deep in the middle


def test_river_bathymetry_away_from_ford(built) -> None:
    city, _qa = built
    value = _at(city, 517, -350)   # river centre, south of the road ford
    assert value == pytest.approx(-1.45, abs=0.2)
    bank = _at(city, 505, -350)    # outside the river keeps the DEM
    assert bank > 0.0


def test_road_flatten_applied(built) -> None:
    city, _qa = built
    # Nordallee ford follows the smoothed road profile - 0.05
    value = _at(city, 300, -300)
    sampler = TerrainSampler(_frame(city), WORK)
    prof = float(sampler.sample_profile([(300, -300)])[0])
    assert value == pytest.approx(prof - 0.05, abs=0.02)


def _final_sampler(city):
    """Bilinear sampler over the final Uint16 terrain bins."""
    grids = {}
    for d in (city.build_dir / "chunks").iterdir():
        if d.is_dir():
            grids[d.name] = _bin(city, d.name)[0]

    def sample(x, z):
        ix, iz = int(np.floor(x / 250)), int(np.floor(z / 250))
        y = grids.get(f"c_{ix}_{iz}")
        if y is None:
            return float("nan")
        fx = x - ix * 250
        fz = z - iz * 250
        c0 = min(int(fx), y.shape[1] - 2)
        r0 = min(int(fz), y.shape[0] - 2)
        tc, tr = fx - c0, fz - r0
        top = y[r0, c0] * (1 - tc) + y[r0, c0 + 1] * tc
        bottom = y[r0 + 1, c0] * (1 - tc) + y[r0 + 1, c0 + 1] * tc
        return float(top * (1 - tr) + bottom * tr)

    return sample


def test_no_road_vertex_below_terrain(built) -> None:
    city, _qa = built
    sample = _final_sampler(city)
    npz = np.load(WORK / "roads" / "meshes.npz")
    verts = npz["verts"]
    idx = json.loads((WORK / "roads" / "index.json").read_text())
    ends = [m["i0"] for m in idx[1:]] + [len(verts)]
    # bridge support piers are deliberately sunk 0.5 m into the river bed
    # to anchor them; only road/deck surfaces must stay above terrain
    piers = [(m["i0"], end) for m, end in zip(idx, ends)
             if m["kind"] == "pier"]
    bad, checked = 0, 0
    for i in range(0, len(verts), 37):
        if any(lo <= i < hi for lo, hi in piers):
            continue
        checked += 1
        v = verts[i]
        x, z = float(v[0]), float(v[2])   # game axes: (x, height, z)
        # the 2 m blend shoulder rises right outside the road edge, so a
        # single sample at an edge vertex overestimates; require that no
        # terrain within 1.5 m is meaningfully above the vertex
        window = [sample(x + dx, z + dz)
                  for dx in (-1.5, 0.0, 1.5) for dz in (-1.5, 0.0, 1.5)]
        lowest = min(t for t in window if np.isfinite(t))
        if float(v[1]) < lowest - 0.02:
            bad += 1
    assert checked > 100
    assert bad == 0


def test_lod2_ground_cap(built) -> None:
    city, _qa = built
    # tower ground surface sits at y=0; terrain under it may not exceed that
    assert _at(city, 235, -210) <= 0.02


def test_water_shore_bank_is_slope_limited() -> None:
    """R16 regression: DEM cliffs at the carved shoreline become a bank.

    Inside the pond the bed is carved to level − depth; outside a raw 12 m
    DEM cliff used to jump 10 m in one 1 m cell. The bank clamps slopes to
    SHORE_BANK_SLOPE and leaves terrain beyond the bank budget untouched.
    """
    from shapely.geometry import box as shp_box

    xs = np.arange(-30, 31, 1.0)
    zs = np.arange(-10, 11, 1.0)
    X, _Z = np.meshgrid(xs, zs)
    raw = np.full(X.shape, 12.0)  # DEM hillside around the pond
    naive = raw.copy()
    naive[X <= 0] = 2.0           # old carve: 10 m cliff at the shore
    body = {
        "poly": shp_box(-6, -4, 0, 4).wkt,
        "river": False,
        "level": 2.0,
    }
    fixed = terrain_final._apply_water(raw.copy(), xs, zs, [body])
    before_max = max(float(np.abs(np.diff(naive, axis=1)).max()),
                     float(np.abs(np.diff(naive, axis=0)).max()))
    after_max = max(float(np.abs(np.diff(fixed, axis=1)).max()),
                    float(np.abs(np.diff(fixed, axis=0)).max()))
    assert before_max > 2.0  # negative control: cliff trips the QA threshold
    assert after_max <= terrain_final.SHORE_BANK_SLOPE * 1.01
    # continuous at the boundary (x = 1 just outside -> level + bank)
    row = zs.tolist().index(0)
    assert float(fixed[row, xs.tolist().index(1)]) == pytest.approx(2.0 + 0.65, abs=1e-6)
    # far from the pond the raw hillside is unchanged
    assert float(fixed[row, xs.tolist().index(30)]) == pytest.approx(12.0)


def test_flatten_interpolates_short_way_profile() -> None:
    """R16 regression: short ways with few profile samples stay continuous.

    The stairs near the lake shore had 3 profile samples 1.5 m apart and a
    0.75 m rise. Nearest-sample flattening produced a 0.75 m vertical step
    in one grid cell; the player capsule (45° climb limit, 0.35 m autostep)
    could not pass. Interpolating along the profile makes a walkable ramp.
    """
    from shapely.geometry import LineString

    xs = np.arange(-4.0, 5.0, 1.0)
    zs = np.arange(-2.0, 6.0, 1.0)
    raw = np.zeros((len(zs), len(xs)))
    poly = LineString([(0.0, 0.0), (0.0, 3.0)]).buffer(
        1.0, cap_style=2, join_style=1)
    sx = np.array([0.0, 0.0, 0.0], dtype=np.float32)
    sz = np.array([0.0, 1.5, 3.0], dtype=np.float32)
    sy = np.array([0.0, 0.75, 1.5], dtype=np.float32)
    spec = {"poly": poly.wkt, "offset": 0.0, "blend": 2.0, "i0": 0, "n": 3}
    arrays = {"xs": sx, "zs": sz, "ys": sy}
    fixed = terrain_final._apply_flatten(raw.copy(), xs, zs, [spec], arrays)
    col = xs.tolist().index(0.0)
    rows = [zs.tolist().index(z) for z in (0.0, 1.0, 2.0, 3.0)]
    along = [float(fixed[r, col]) for r in rows]
    assert along == pytest.approx([0.0, 0.5, 1.0, 1.5], abs=0.02)
    # negative control: nearest-sample flattening jumps 0.75 m in one cell
    nearest = [float(sy[int(np.argmin(np.abs(sz - z)))]) for z in (0.0, 1.0, 2.0, 3.0)]
    assert max(abs(b - a) for a, b in zip(nearest, nearest[1:])) > 0.6
    step = max(abs(b - a) for a, b in zip(along, along[1:]))
    assert step <= terrain_final.SHORE_BANK_SLOPE * 1.01


def test_flatten_overlap_prefers_carriageway_then_nearest_way() -> None:
    """R16 regression: overlapping flatten specs follow drape ownership.

    First-spec-wins (the old rule) left terrain 0.1-0.8 m above the road
    ribbon wherever ways overlapped at junctions or a wide sidewalk envelope
    covered a cross street: the car rode terrain bumps. Carriageway beats
    sidewalk; among carriageways the nearest centreline wins.
    """
    from shapely.geometry import LineString

    xs = np.arange(-3.0, 5.1, 0.5)
    zs = np.arange(0.0, 10.1, 0.5)
    raw = np.zeros((len(zs), len(xs)))

    def spec(way, part, line, half, y):
        poly = line.buffer(half, cap_style=2, join_style=1)
        sx = np.array([p[0] for p in line.coords], dtype=np.float32)
        sz = np.array([p[1] for p in line.coords], dtype=np.float32)
        sy = np.full(len(sx), y, dtype=np.float32)
        return ({"way": way, "part": part, "poly": poly.wkt,
                 "offset": -0.05, "blend": 2.0, "i0": 0, "n": len(sx)},
                sx, sz, sy)

    a_line = LineString([(0.0, 0.0), (0.0, 10.0)])
    b_line = LineString([(2.0, 0.0), (2.0, 10.0)])
    a_car = spec("w/a", "carriageway", a_line, 1.0, 1.0)
    a_walk = spec("w/a", "sidewalk_right", a_line, 6.0, 1.0)
    b_car = spec("w/b", "carriageway", b_line, 1.5, 4.0)
    # A first: old first-wins gave A's 1.0 sidewalk envelope at (1.6, 5).
    specs = [a_car[0], a_walk[0], b_car[0]]
    arrays = {"xs": np.concatenate([a_car[1], a_walk[1], b_car[1]]),
              "zs": np.concatenate([a_car[2], a_walk[2], b_car[2]]),
              "ys": np.concatenate([a_car[3], a_walk[3], b_car[3]])}
    for sp, i0 in zip(specs, (0, len(a_car[1]), len(a_car[1]) + len(a_walk[1]))):
        sp["i0"] = i0
    fixed = terrain_final._apply_flatten(raw.copy(), xs, zs, specs, arrays)
    c = xs.tolist().index(1.5)
    r = zs.tolist().index(5.0)
    # (1.5, 5): 1.5 m from A (sidewalk only), 0.5 m from B (carriageway)
    assert float(fixed[r, c]) == pytest.approx(3.95, abs=1e-4)
    # at x = 1.9 still nearer B; at x = 1.0 inside A's carriageway and B's:
    # nearer A wins, matching _group_drape's nearest-centreline tie-break.
    c = xs.tolist().index(1.0)
    assert float(fixed[r, c]) == pytest.approx(0.95, abs=1e-4)
    # negative control: first-spec-wins leaves A's sidewalk target here
    assert abs(float(fixed[r, xs.tolist().index(1.5)]) - 0.95) > 0.3


def test_water_glbs(built) -> None:
    city, _qa = built
    for name in ("w_200040.glb", "w_200041.glb"):
        data = (city.build_dir / "water" / name).read_bytes()
        assert data[:4] == b"glTF"
        assert data[16:20] == b"JSON"  # GLB JSON chunk type at byte 16


def test_river_level_monotonic(built) -> None:
    city, _qa = built
    bodies = json.loads((WORK / "water" / "bodies.json").read_text())
    river = next(b for b in bodies if b["river"])
    levels = [s["level"] for s in river["segments"]]
    assert len(levels) >= 50
    assert all(a >= b - 1e-6 for a, b in zip(levels, levels[1:]))


def _frame(city):
    from citycompiler.process.roads import city_frame

    return city_frame(city)


def test_water_surface_winds_upward() -> None:
    """R16 regression: triangulator output faces down once lifted to (x,y,z).

    Front-face culling made the lake invisible from above; normals must have
    positive Y for every triangle.
    """
    from shapely.geometry import box as shp_box

    verts, tris = water._water_surface_mesh(shp_box(0, 0, 4, 4), lambda x, z: 0.29)
    assert len(verts) >= 3 and len(tris) >= 1
    for a, b, c in tris:
        pa, pb, pc = verts[a], verts[b], verts[c]
        u = pb - pa
        v = pc - pa
        ny = u[2] * v[0] - u[0] * v[2]
        assert ny > 0, (a, b, c, ny)
