"""3D-space painter for the head/neck texels: warm light-tan skin, medium brown
wavy hair swept back from a high hairline, short full stubble beard, straight
brows, warm hazel-brown eyes and a closed-mouth smile. Purely deterministic;
no photo pixels are read or embedded."""
from __future__ import annotations

import numpy as np

from avatar_noise import fbm, gauss, noise3, smooth


def paint_texels(P, Nn):
    """3D-coordinate face/hair painter. P, Nn: (N,3) in metres / unit normals."""
    x, y, z = P[:, 0], P[:, 1], P[:, 2]
    ax = np.abs(x)
    front = smooth(z, 0.010, 0.055)

    # ---- base skin: warm fair-tan --------------------------------------------
    grain = fbm(x * 110 + 5, y * 110 + 2, z * 110 + 7, seed=3, octaves=3)
    mott = fbm(x * 30, y * 30, z * 30, seed=9, octaves=2)
    skin = np.empty((len(P), 3))
    skin[:] = np.array([0.805, 0.612, 0.498])
    skin *= (0.945 + 0.080 * mott + 0.028 * grain)[:, None]
    # forehead and nose bridge lighter; cheeks and nose tip warmer
    skin += np.array([0.024, 0.018, 0.010]) * (gauss(y, 1.690, 0.040) * front)[:, None]
    cheeks = (gauss(y, 1.612, 0.038) * smooth(ax, 0.018, 0.040)
              * (1.0 - smooth(ax, 0.074, 0.090)) * front)
    skin += np.array([0.021, 0.000, -0.004]) * cheeks[:, None]
    # soft baked shading: eye sockets, under-nose and under-lip shadows only
    # where those features actually sit (keeps the cheeks free of bands)
    sock = (gauss(y, 1.650, 0.011) * smooth(ax, 0.020, 0.034)
            * (1.0 - smooth(ax, 0.066, 0.080)) * front)
    under_nose = np.exp(-(x / 0.026) ** 2) * gauss(y, 1.580, 0.010) * front
    under_lip = np.exp(-(x / 0.022) ** 2) * gauss(y, 1.537, 0.010) * front
    shade = 0.022 * sock + 0.026 * under_nose + 0.016 * under_lip
    under_jaw = smooth(y, 1.468, 1.498) * (1.0 - smooth(y, 1.505, 1.532)) * (1.0 - smooth(z, 0.03, 0.075))
    shade += 0.036 * under_jaw
    skin *= (1.0 - shade)[:, None]

    # ---- hair region ---------------------------------------------------------
    # same hairline curve as avatar_geometry: high forehead, slight temple
    # recession upward, sideburns dropping in front of the ears
    y_hf = (1.737 + 0.012 * smooth(ax, 0.028, 0.062)
            - 0.030 * smooth(ax, 0.062, 0.088))
    y_hb = 1.662 - 0.052 * smooth(-z, 0.015, 0.105)
    hairline = y_hf * front + y_hb * (1.0 - front)
    ear = (smooth(ax, 0.080, 0.091) * smooth(y, 1.588, 1.604)
           * (1.0 - smooth(y, 1.662, 1.680)) * smooth(z, -0.040, -0.025)
           * (1.0 - smooth(z, 0.042, 0.060)))
    irregular = 0.0040 * (fbm(x * 190, y * 120, z * 190, seed=21, octaves=2) - 0.5)
    hair_a = smooth(y + irregular, hairline - 0.0045, hairline + 0.0045)
    # sideburn strip in front of the ear joins the beard
    sideburn = (smooth(ax, 0.078, 0.081) * (1.0 - smooth(ax, 0.085, 0.091))
                * smooth(z, 0.006, 0.020)
                * smooth(y, 1.630, 1.644) * (1.0 - smooth(y, 1.680, 1.694)))
    hair_a = np.maximum(hair_a, sideburn)
    hair_a *= (1.0 - ear) * smooth(y, 1.580, 1.605)

    # hair colour: medium warm brown, wavy swept-back strands
    # wavy locked strands: a soft sine wave broken up by elongated fbm noise
    warp = 2.2 * np.sin((y - 1.66) * 44.0 + z * 36.0 + 1.4 * np.sin(x * 70.0))
    s1 = np.sin(x * 300.0 + warp + 4.5 * (fbm(x * 48, y * 30, z * 42, seed=31, octaves=2) - 0.5))
    ws = fbm(x * 560 + 26.0 * np.sin(z * 52.0), y * 140, z * 78, seed=33, octaves=2)
    wf = fbm(x * 1200, y * 180, z * 120, seed=34, octaves=1)
    clump = fbm(x * 38, y * 28, z * 32, seed=35, octaves=2)
    base_h = np.array([0.270, 0.195, 0.135])
    mid_h = np.array([0.430, 0.315, 0.215])
    hi_h = np.array([0.600, 0.465, 0.330])
    st = np.clip(0.18 + 0.20 * s1 + 0.52 * (ws - 0.15) + 0.16 * (wf - 0.5)
                 + 0.42 * (clump - 0.5), 0.0, 1.0)
    hair_col = base_h + (mid_h - base_h) * st[:, None]
    hl = np.clip((st - 0.58) / 0.38, 0.0, 1.0) ** 1.6
    hair_col = hair_col * (1.0 - hl[:, None]) + hi_h * hl[:, None]
    # top catches more light, sides/underside darker
    top_light = 0.84 + 0.24 * smooth(Nn[:, 1], -0.25, 0.75)
    hair_col *= (top_light * (0.92 + 0.16 * smooth(y, 1.665, 1.765)))[:, None]
    # soft dark root just at the hairline; wispy instead of a hard band
    edge = 1.0 - smooth(y + irregular, hairline - 0.002, hairline + 0.012)
    hair_col *= (1.0 - 0.10 * edge * (0.6 + 0.4 * wf))[:, None]
    col = skin * (1.0 - hair_a[:, None]) + hair_col * hair_a[:, None]

    # ---- short full stubble beard --------------------------------------------
    # cheek line runs from the mouth corner up toward the sideburn
    cheek_line = (1.577 + 0.31 * np.clip(ax - 0.030, 0.0, 0.050)
                  + 0.0045 * (fbm(x * 85, y * 85, z * 85, seed=41, octaves=2) - 0.5))
    beard_face = 1.0 - smooth(y, cheek_line - 0.004, cheek_line + 0.004)
    beard_face *= smooth(z, -0.085, -0.030)
    neckfade = smooth(y, 1.492, 1.516)
    # denser at chin/jaw, lighter mid-cheek; moustache + soul patch
    jaw_dens = 0.52 + 0.34 * gauss(y, 1.522, 0.038) + 0.16 * smooth(ax, 0.0, 0.045)
    # side patch joining the cheek stubble to the sideburn in front of the ear
    side_join = (smooth(ax, 0.062, 0.078) * (1.0 - smooth(ax, 0.086, 0.094))
                 * smooth(z, -0.032, 0.002)
                 * smooth(y, 1.588, 1.602) * (1.0 - smooth(y, 1.640, 1.662)))
    mu_upper = 1.5770 - 0.0022 * np.cos(np.clip(ax / 0.034, 0.0, 1.0) * np.pi)
    moustache = (smooth(y, mu_upper - 0.008, mu_upper - 0.003)
                 * (1.0 - smooth(y, mu_upper + 0.004, mu_upper + 0.009))
                 * (1.0 - smooth(ax, 0.032, 0.043)) * front)
    connectors = (smooth(y, mu_upper - 0.026, mu_upper - 0.015)
                  * (1.0 - smooth(y, mu_upper + 0.004, mu_upper + 0.009))
                  * smooth(ax, 0.030, 0.038) * (1.0 - smooth(ax, 0.048, 0.060)) * front)
    soul = (smooth(y, 1.539, 1.544) * (1.0 - smooth(y, 1.553, 1.558))
            * (1.0 - smooth(ax, 0.011, 0.021)) * front)
    mask = np.maximum(beard_face * neckfade * jaw_dens,
                      np.maximum(0.95 * moustache, np.maximum(0.85 * connectors, 0.80 * soul)))
    mask = np.maximum(mask, 0.72 * side_join)
    mask *= (1.0 - ear) * (1.0 - hair_a * 0.90)

    # short hair speckle: fine high-frequency density so the beard reads as
    # stubble rather than a smudge
    n1 = noise3(x * 1900, y * 1900, z * 1900, seed=51)
    n2 = noise3(x * 950, y * 950, z * 950, seed=53)
    n3 = noise3(x * 3800, y * 3800, z * 3800, seed=57)
    stroke = 0.5 + 0.5 * np.sin(x * 1400 + 4.0 * np.sin(z * 210 + y * 190) + 10.0 * (n2 - 0.5))
    speck = np.clip(0.55 * n1 + 0.30 * n2 + 0.25 * n3, 0.0, 1.0)
    b_dark = np.array([0.200, 0.140, 0.098])
    b_mid = np.array([0.325, 0.228, 0.158])
    b_light = np.array([0.445, 0.332, 0.232])
    bcol = b_dark + (b_mid - b_dark) * speck[:, None]
    bl = np.clip((speck * (0.55 + 0.45 * stroke) - 0.55) / 0.45, 0.0, 1.0)
    bcol = bcol * (1.0 - 0.55 * bl[:, None]) + b_light * (0.55 * bl[:, None])
    ba = np.clip(mask * (0.34 + 0.36 * speck + 0.17 * stroke) * (0.88 + 0.24 * n2), 0.0, 0.80)
    col = col * (1.0 - ba[:, None]) + bcol * ba[:, None]

    # ---- eyebrows: medium brown, fairly straight, soft outer taper -----------
    brow_col = np.array([0.205, 0.142, 0.095])
    for sgn in (-1.0, 1.0):
        bx = x * sgn
        u = np.clip((bx - 0.016) / 0.055, 0.0, 1.0)
        yc = 1.6605 + 0.0036 * np.sin(np.pi * u ** 0.8) - 0.0040 * u ** 1.6
        thick = 0.0046 * (0.55 + 0.45 * np.sin(np.pi * np.clip(u * 1.05, 0.0, 1.0)))
        edge = smooth(bx, 0.013, 0.024) * (1.0 - smooth(bx, 0.063, 0.078))
        brow_a = np.exp(-0.5 * ((y - yc) / thick) ** 2) * edge * front
        hairs = 0.62 + 0.38 * noise3(bx * 800, y * 900, z * 800, seed=61)
        brow_a = np.clip(brow_a * hairs * 1.05, 0.0, 0.88)
        bcolr = brow_col * (0.82 + 0.36 * speck)[:, None]
        col = col * (1.0 - brow_a[:, None]) + bcolr * brow_a[:, None]

    # ---- nose shading --------------------------------------------------------
    for sgn in (-1.0, 1.0):
        nx = x * sgn
        nostril = np.exp(-((nx - 0.0132) / 0.0054) ** 2) * np.exp(-0.5 * ((y - 1.5845) / 0.0034) ** 2) * front
        wing = np.exp(-((nx - 0.0250) / 0.0038) ** 2) * np.exp(-0.5 * ((y - 1.594) / 0.0135) ** 2) * front
        fold = np.exp(-((nx - (0.027 + 0.50 * np.clip(1.590 - y, 0.0, 0.032))) / 0.0030) ** 2)
        fold *= smooth(y, 1.560, 1.572) * (1.0 - smooth(y, 1.586, 1.597)) * front
        shadow = np.clip(0.44 * nostril + 0.15 * wing + 0.09 * fold, 0.0, 0.56)
        col *= (1.0 - shadow)[:, None]
    hl_nose = np.exp(-(x / 0.0070) ** 2) * gauss(y, 1.628, 0.024) * front
    col += np.array([0.024, 0.020, 0.015]) * hl_nose[:, None]
    tip = np.exp(-(x / 0.0110) ** 2) * gauss(y, 1.603, 0.009) * front
    col += np.array([0.026, 0.022, 0.016]) * tip[:, None]

    # ---- mouth: closed warm smile --------------------------------------------
    mw = 0.036
    ux = np.clip(np.abs(x) / mw, 0.0, 1.0)
    mouth_line = 1.5596 + 0.0062 * ux ** 1.9
    lens = np.sqrt(np.clip(1.0 - ux ** 2, 0.0, 1.0))
    up_h = 0.0050 * lens
    lo_h = 0.0064 * lens
    up_mask = (smooth(y, mouth_line - 0.0008, mouth_line + 0.0004)
               * (1.0 - smooth(y, mouth_line + up_h - 0.0012, mouth_line + up_h + 0.0008)))
    lo_mask = ((1.0 - smooth(y, mouth_line - 0.0006, mouth_line + 0.0006))
               * smooth(y, mouth_line - lo_h - 0.0008, mouth_line - lo_h + 0.0012))
    lip_m = np.clip(up_mask + lo_mask, 0.0, 1.0) * (ux < 1.0) * front
    lip_up = np.array([0.60, 0.38, 0.32])
    lip_lo = np.array([0.69, 0.46, 0.38])
    lip_col = np.where((y >= mouth_line)[:, None], lip_up, lip_lo)
    lip_col = lip_col * (0.94 + 0.10 * grain)[:, None]
    line = np.exp(-((y - mouth_line) / 0.0011) ** 2) * (np.abs(x) < mw * 1.02) * front
    cdot = (np.exp(-((np.abs(x) - 0.0365) / 0.0032) ** 2)
            * np.exp(-((y - 1.5675) / 0.0030) ** 2) * front)
    col = col * (1.0 - lip_m[:, None] * 0.82) + lip_col * (lip_m[:, None] * 0.82)
    dark_line = np.clip(0.82 * line + 0.20 * cdot, 0.0, 0.86)
    col = col * (1.0 - dark_line[:, None]) + np.array([0.27, 0.15, 0.125]) * dark_line[:, None]
    lhl = np.exp(-(x / 0.014) ** 2) * gauss(y, 1.5538, 0.0022) * front
    col += np.array([0.036, 0.024, 0.020]) * lhl[:, None]
    # philtrum shadow
    ph = (np.exp(-(x / 0.0055) ** 2) * smooth(y, 1.578, 1.585)
          * (1.0 - smooth(y, 1.594, 1.601)) * front)
    col *= (1.0 - 0.08 * ph)[:, None]
    # smile folds from nose wings toward mouth corners
    fold = np.exp(-((np.abs(x) - (0.028 + 0.50 * np.clip(1.588 - y, 0.0, 0.030))) / 0.0032) ** 2)
    fold *= smooth(y, 1.562, 1.571) * (1.0 - smooth(y, 1.584, 1.592)) * front
    col *= (1.0 - 0.10 * fold)[:, None]

    # ---- eyes: warm hazel-brown, slightly hooded with soft smile ------------
    for sgn in (-1.0, 1.0):
        ex = 0.0460 * sgn
        ey = 1.6425
        dx = x - ex
        hw = 0.0156
        ue = np.clip(np.abs(dx) / hw, 0.0, 1.0)
        shape = np.sqrt(np.clip(1.0 - ue ** 2.2, 0.0, 1.0))
        top = 0.0060 * shape
        bot = -0.0042 * shape
        tilt = 0.0012 * (dx * sgn / hw)
        yc = ey + tilt
        inside = ((ue < 1.0) & (y < yc + top) & (y > yc + bot)).astype(float) * front
        scl = np.empty((len(P), 3))
        scl[:] = np.array([0.91, 0.88, 0.83])
        scl *= (1.0 - 0.14 * (ue ** 2))[:, None]
        scl *= (0.90 + 0.10 * smooth(y, yc + bot, yc + top))[:, None]
        ix, iy = dx, y - (ey + 0.0002)
        ir = np.sqrt(ix ** 2 + iy ** 2)
        iris_r, pupil_r = 0.0063, 0.0024
        iris_m = (ir < iris_r).astype(float)
        t = np.clip(ir / iris_r, 0.0, 1.0)
        iris_col = np.empty((len(P), 3))
        inner = np.array([0.44, 0.31, 0.17])
        outer = np.array([0.30, 0.28, 0.17])
        iris_col[:] = inner * (1.0 - t[:, None]) + outer * t[:, None]
        ang = np.arctan2(iy, ix)
        iris_col *= (0.88 + 0.20 * (0.5 + 0.5 * np.sin(ang * 19 + ir * 900)))[:, None]
        limbal = t > 0.85
        iris_col = np.where(limbal[:, None], np.array([0.13, 0.12, 0.09]), iris_col)
        # dark upper-lid shadow across the top of the eyeball
        scl = scl * (1.0 - iris_m[:, None]) + iris_col * iris_m[:, None]
        pup = (ir < pupil_r).astype(float)
        scl = scl * (1.0 - pup[:, None]) + np.array([0.022, 0.020, 0.018]) * pup[:, None]
        eye_col = scl * inside[:, None] + col * (1.0 - inside[:, None])
        up_lid = (np.exp(-((y - (yc + top)) / 0.00125) ** 2)
                  * (np.abs(dx) < hw * 1.06) * front)
        # hooded eyelid fold above the lash line
        hood = (np.exp(-((y - (yc + top + 0.0032)) / 0.0016) ** 2)
                * (np.abs(dx) < hw * 1.05) * front)
        lo_lid = (np.exp(-((y - (yc + bot)) / 0.00095) ** 2)
                  * (np.abs(dx) < hw * 1.0) * front)
        eye_col = eye_col * (1.0 - 0.74 * up_lid[:, None]) + np.array([0.20, 0.145, 0.105]) * (0.74 * up_lid[:, None])
        eye_col = eye_col * (1.0 - 0.35 * lo_lid[:, None]) + np.array([0.43, 0.29, 0.23]) * (0.35 * lo_lid[:, None])
        col = eye_col
        col *= (1.0 - 0.10 * hood)[:, None]
        glint = np.exp(-(((dx + 0.0018 * sgn) / 0.0011) ** 2
                         + ((y - (ey + 0.0020)) / 0.0011) ** 2)) * inside
        col = col * (1.0 - 0.88 * glint[:, None]) + np.array([0.96, 0.94, 0.90]) * (0.88 * glint[:, None])
        # subtle under-eye crease and crow's feet at the outer corner
        bag = (np.exp(-((y - (ey - 0.0086 + 0.30 * dx * sgn)) / 0.0014) ** 2)
               * smooth(np.abs(dx), 0.006, 0.012) * (1.0 - smooth(np.abs(dx), 0.017, 0.023)) * front)
        col *= (1.0 - 0.06 * bag)[:, None]
        crow = (np.exp(-((y - (ey - 0.001 + 0.30 * (ax - 0.060))) / 0.0009) ** 2)
                * smooth(ax, 0.059, 0.063) * (1.0 - smooth(ax, 0.073, 0.080)) * front)
        col *= (1.0 - 0.12 * crow)[:, None]

    # ---- ears and neck: clean skin with soft inner shading -------------------
    ear_inner = (ear * (1.0 - smooth(ax, 0.084, 0.098)) * smooth(y, 1.606, 1.625)
                 * (1.0 - smooth(y, 1.646, 1.664)))
    col *= (1.0 - 0.18 * ear_inner)[:, None]
    neck_sh = (smooth(y, 1.465, 1.495) * (1.0 - smooth(y, 1.500, 1.522))
               * smooth(z, 0.015, 0.07))
    col *= (1.0 - 0.08 * neck_sh)[:, None]

    # subtle paint grain
    col *= (0.985 + 0.030 * grain)[:, None]
    return np.clip(col, 0.0, 1.0)
