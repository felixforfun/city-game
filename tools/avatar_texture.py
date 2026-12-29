"""Rasterise the head UV islands into 3D position/normal maps, repaint them
at 1024 px via avatar_paint, dilate seams and keep the body atlas upscaled."""
from __future__ import annotations

import numpy as np
from PIL import Image

from avatar_noise import smooth
from avatar_paint import paint_texels


def tex_paint(p, nrm, uv, tri, joints, weights, names, orig_tex):
    """Return a 1024x1024 float RGB atlas with the head/neck redrawn in 3D."""
    S = 1024
    base = np.asarray(Image.fromarray((orig_tex * 255).astype(np.uint8)).resize((S, S), Image.LANCZOS),
                      dtype=np.float64) / 255.0

    def w_of(name):
        idx = names.index(name)
        return (weights * (joints == idx)).sum(axis=1)

    w_head = w_of("Head") + w_of("neck")
    cent = p[tri].mean(axis=1)
    v_head = w_head[tri].mean(axis=1)
    sel = (v_head > 0.45) & (cent[:, 1] > 1.445)
    htris = tri[sel]

    pos_map = np.zeros((S, S, 3))
    nrm_map = np.zeros((S, S, 3))
    covered = np.zeros((S, S), dtype=bool)

    def raster_tri(t, on_pixel=None):
        u = uv[t] * S  # pixel coordinates (u right, v down)
        x0 = max(0, int(np.floor(u[:, 0].min())))
        x1 = min(S - 1, int(np.ceil(u[:, 0].max())))
        y0 = max(0, int(np.floor(u[:, 1].min())))
        y1 = min(S - 1, int(np.ceil(u[:, 1].max())))
        if x1 < x0 or y1 < y0:
            return
        den = (u[1, 1] - u[2, 1]) * (u[0, 0] - u[2, 0]) + (u[2, 0] - u[1, 0]) * (u[0, 1] - u[2, 1])
        if abs(den) < 1e-9:
            return
        xs = np.arange(x0, x1 + 1) + 0.5
        ys = np.arange(y0, y1 + 1) + 0.5
        gx, gy = np.meshgrid(xs, ys)
        l0 = ((u[1, 1] - u[2, 1]) * (gx - u[2, 0]) + (u[2, 0] - u[1, 0]) * (gy - u[2, 1])) / den
        l1 = ((u[2, 1] - u[0, 1]) * (gx - u[2, 0]) + (u[0, 0] - u[2, 0]) * (gy - u[2, 1])) / den
        l2 = 1.0 - l0 - l1
        m = (l0 >= -1e-5) & (l1 >= -1e-5) & (l2 >= -1e-5)
        if not m.any():
            return
        if on_pixel:
            on_pixel(t, l0, l1, l2, m, x0, x1, y0, y1)

    def head_pixel(t, l0, l1, l2, m, x0, x1, y0, y1):
        covered[y0:y1 + 1, x0:x1 + 1][m] = True
        pm = (l0[..., None] * p[t[0]] + l1[..., None] * p[t[1]] + l2[..., None] * p[t[2]])
        nm = (l0[..., None] * nrm[t[0]] + l1[..., None] * nrm[t[1]] + l2[..., None] * nrm[t[2]])
        pos_map[y0:y1 + 1, x0:x1 + 1][m] = pm[m]
        nrm_map[y0:y1 + 1, x0:x1 + 1][m] = nm[m]

    for t in htris:
        raster_tri(t, head_pixel)
    P = pos_map[covered]
    Nn = nrm_map[covered]
    Nn = Nn / np.maximum(np.linalg.norm(Nn, axis=1, keepdims=True), 1e-9)
    col = paint_texels(P, Nn)
    out = base.copy()
    out[covered] = col

    # Dilation: push the painted colour a few texels outside the UV islands so
    # bilinear filtering at ig seams never pulls in an unrelated body pixel.
    painted = covered.copy()
    colmap = np.zeros((S, S, 3))
    colmap[covered] = col
    for _ in range(2):
        acc = np.zeros_like(colmap)
        cnt = np.zeros((S, S))
        for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1), (1, 1), (-1, -1), (1, -1), (-1, 1)):
            sh = np.roll(np.roll(colmap, dy, axis=0), dx, axis=1)
            sm = np.roll(np.roll(painted, dy, axis=0), dx, axis=1)
            acc += sh * sm[..., None]
            cnt += sm
        grow = (~painted) & (cnt > 0)
        if not grow.any():
            break
        colmap[grow] = acc[grow] / cnt[grow][:, None]
        painted |= grow
    out[painted & ~covered] = colmap[painted & ~covered]
    return np.clip(out, 0.0, 1.0)
