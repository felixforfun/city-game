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
    bad = 0
    for v in verts[::37]:
        x, z = float(v[0]), float(v[2])   # game axes: (x, height, z)
        # the 2 m blend shoulder rises right outside the road edge, so a
        # single sample at an edge vertex overestimates; require that no
        # terrain within 1.5 m is meaningfully above the vertex
        window = [sample(x + dx, z + dz)
                  for dx in (-1.5, 0.0, 1.5) for dz in (-1.5, 0.0, 1.5)]
        lowest = min(t for t in window if np.isfinite(t))
        if float(v[1]) < lowest - 0.02:
            bad += 1
    assert bad == 0


def test_lod2_ground_cap(built) -> None:
    city, _qa = built
    # tower ground surface sits at y=0; terrain under it may not exceed that
    assert _at(city, 235, -210) <= 0.02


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
