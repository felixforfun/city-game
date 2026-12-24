"""Cross-chunk terrain sampling for build stages (A1.5+).

Reads the float32 height grids written by terrain_raw (y above h0) and offers
bilinear sampling anywhere in the frame, interpolating across chunk borders.
"""

from __future__ import annotations

import json
from pathlib import Path

import numpy as np

from ..frame import Frame


class TerrainSampler:
    def __init__(self, frame: Frame, work_dir: Path) -> None:
        self.frame = frame
        self.chunks: dict[tuple[int, int], np.ndarray] = {}
        meta_path = work_dir / "terrain_raw" / "steps.json"
        self.steps: dict[tuple[int, int], float] = {}
        if meta_path.is_file():
            for key, step in json.loads(meta_path.read_text()).items():
                self.steps[self._key(key)] = float(step)
        for path in sorted((work_dir / "terrain_raw").glob("c_*.npy")):
            key = self._key(path.stem)
            self.chunks[key] = np.load(path)

    @staticmethod
    def _key(chunk_id: str) -> tuple[int, int]:
        _c, ix, iz = chunk_id.split("_")
        return int(ix), int(iz)

    def __bool__(self) -> bool:
        return bool(self.chunks)

    def sample(self, x: float, z: float) -> float:
        """Bilinear height (y above h0) at frame coords; NaN outside coverage."""
        ix, iz = int(np.floor(x / self.frame.chunk_size)), int(np.floor(z / self.frame.chunk_size))
        grid = self.chunks.get((ix, iz))
        step = self.steps.get((ix, iz), self.frame.chunk_size)
        if grid is None:
            return float("nan")
        x0, z0, x1, _z1 = self.frame.chunk_bounds(ix, iz)
        n = grid.shape[0] - 1
        fc = (x - x0) / (x1 - x0) * n
        fr = (z - z0) / (x1 - x0) * n
        c0 = min(int(np.floor(fc)), n - 1)
        r0 = min(int(np.floor(fr)), n - 1)
        tc, tr = fc - c0, fr - r0
        top = grid[r0, c0] * (1 - tc) + grid[r0, c0 + 1] * tc
        bottom = grid[r0 + 1, c0] * (1 - tc) + grid[r0 + 1, c0 + 1] * tc
        return float(top * (1 - tr) + bottom * tr)

    def sample_profile(self, pts: list[tuple[float, float]]) -> np.ndarray:
        """Heights along an (x, z) polyline; NaN gaps filled by linear interp."""
        heights = np.array([self.sample(x, z) for x, z in pts], dtype=float)
        if np.isnan(heights).all():
            return heights
        if np.isnan(heights).any():
            good = np.isfinite(heights)
            heights = np.interp(np.arange(len(heights)), np.flatnonzero(good),
                                heights[good])
        return heights

    def moving_average(self, heights: np.ndarray, spacing_m: float,
                       window_m: float = 10.0) -> np.ndarray:
        """Centred moving average over ~window_m metres of the profile."""
        half = max(1, int(round(window_m / spacing_m / 2)))
        if len(heights) < 2 * half + 1:
            return heights
        kernel = np.ones(2 * half + 1)
        kernel /= kernel.sum()
        padded = np.pad(heights, half, mode="edge")
        return np.convolve(padded, kernel, mode="valid")
