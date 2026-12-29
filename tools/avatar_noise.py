"""Deterministic value noise and shaping helpers for the avatar build."""
from __future__ import annotations

import numpy as np

def smooth(x, a, b):
    x = np.asarray(x, dtype=np.float64)
    den = np.asarray(b - a, dtype=np.float64)
    num = x - a
    t = np.where(den != 0.0, num / np.where(den != 0.0, den, 1.0), (x >= b).astype(np.float64))
    t = np.clip(t, 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def gauss(x, mu, sigma):
    return np.exp(-0.5 * ((x - mu) / sigma) ** 2)


def _hash3(ix, iy, iz, seed):
    n = (ix.astype(np.int64) * 374761393 + iy.astype(np.int64) * 668265263
         + iz.astype(np.int64) * 1274126177 + seed * 1442695041) & 0xFFFFFFFF
    n = ((n ^ (n >> 13)) * 1274126177) & 0xFFFFFFFF
    n = n ^ (n >> 16)
    return (n & 0xFFFF).astype(np.float64) / 65535.0


def noise3(x, y, z, seed=0):
    ix = np.floor(x).astype(np.int64)
    iy = np.floor(y).astype(np.int64)
    iz = np.floor(z).astype(np.int64)
    fx, fy, fz = x - ix, y - iy, z - iz
    ux, uy, uz = fx * fx * (3 - 2 * fx), fy * fy * (3 - 2 * fy), fz * fz * (3 - 2 * fz)
    c000 = _hash3(ix, iy, iz, seed)
    c100 = _hash3(ix + 1, iy, iz, seed)
    c010 = _hash3(ix, iy + 1, iz, seed)
    c110 = _hash3(ix + 1, iy + 1, iz, seed)
    c001 = _hash3(ix, iy, iz + 1, seed)
    c101 = _hash3(ix + 1, iy, iz + 1, seed)
    c011 = _hash3(ix, iy + 1, iz + 1, seed)
    c111 = _hash3(ix + 1, iy + 1, iz + 1, seed)
    x00 = c000 * (1 - ux) + c100 * ux
    x10 = c010 * (1 - ux) + c110 * ux
    x01 = c001 * (1 - ux) + c101 * ux
    x11 = c011 * (1 - ux) + c111 * ux
    y0 = x00 * (1 - uy) + x10 * uy
    y1 = x01 * (1 - uy) + x11 * uy
    return y0 * (1 - uz) + y1 * uz


def fbm(x, y, z, seed=0, octaves=3):
    total = np.zeros_like(x, dtype=np.float64)
    amp = 0.5
    norm = 0.0
    for k in range(octaves):
        f = 2.0 ** k
        total += amp * noise3(x * f, y * f, z * f, seed + k * 17)
        norm += amp
        amp *= 0.5
    return total / norm
