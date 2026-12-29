"""3D-space painter for the head/neck texels: skin, swept-back hair, short
full beard, hazel eyes, brows and lips. Purely deterministic; no photo data."""
from __future__ import annotations

import numpy as np

from avatar_noise import fbm, gauss, noise3, smooth


def paint_texels(P, Nn):
    """3D-coordinate face/hair painter. P, Nn: (N,3) in metres / unit normals."""
    x, y, z = P[:, 0], P[:, 1], P[:, 2]
    ax = np.abs(x)
    # orientation masks
    front = smooth(z, 0.025, 0.075)
    side = smooth(z, -0.045, 0.0) * (1.0 - smooth(z, 0.02, 0.06))
    backm = 1.0 - smooth(z, -0.055, -0.005)

    # ---- base skin -----------------------------------------------------------
    grain = fbm(x * 90 + 5, y * 90 + 2, z * 90 + 7, seed=3, octaves=3)
    mott = fbm(x * 28, y * 28, z * 28, seed=9, octaves=2)
    skin = np.empty((len(P), 3))
    skin[:] = np.array([0.800, 0.595, 0.465])
    skin *= (0.94 + 0.09 * mott + 0.03 * grain)[:, None]
    # forehead lighter, cheeks rosier, jaw/neck slightly warmer
    skin += np.array([0.035, 0.025, 0.012]) * (gauss(y, 1.69, 0.04) * front)[:, None]
    skin += np.array([0.030, -0.010, -0.012]) * (
        (gauss(y, 1.610, 0.035) * smooth(ax, 0.018, 0.040) * (1 - smooth(ax, 0.070, 0.085)) * front))[:, None]
    # baked soft shading from face planes: under brow, side of nose, under lip,
    # under jaw
    shade = (0.030 * gauss(y, 1.663, 0.012) * front
             + 0.025 * gauss(y, 1.585, 0.015) * front
             + 0.020 * gauss(y, 1.522, 0.014) * front)
    under_jaw = smooth(y, 1.475, 1.515) * (1 - smooth(y, 1.515, 1.545)) * (1 - smooth(z, 0.03, 0.075))
    shade += 0.045 * under_jaw
    skin *= (1.0 - shade)[:, None]

    # ---- hair region ---------------------------------------------------------
    # painted hairline sits just below the geometric hair shell; rounded
    # temples instead of a straight bowl-cut edge
    y_hf = 1.740 - 0.010 * smooth(ax, 0.020, 0.042) - 0.022 * smooth(ax, 0.042, 0.070)
    y_hb = 1.668 - 0.072 * smooth(-z, 0.015, 0.105)
    hairline = y_hf * front + y_hb * (1.0 - front)
    # keep ears bare regardless of the hairline
    ear = (smooth(ax, 0.080, 0.089) * smooth(y, 1.590, 1.608) * (1.0 - smooth(y, 1.660, 1.680))
           * smooth(z, -0.040, -0.025) * (1.0 - smooth(z, 0.040, 0.058)))
    # sideburn: tapered wedge in front of the ear that melts into the beard
    sb_w = 0.004 + 0.004 * smooth(y, 1.650, 1.690)
    sideburn = (smooth(ax, 0.073 - sb_w, 0.073 + sb_w * 0.3)
                * (1.0 - smooth(ax, 0.080, 0.086))
                * smooth(z, 0.014, 0.028) * smooth(y, 1.632, 1.650)
                * (1.0 - smooth(y, 1.688, 1.706)))
    irregular = 0.0022 * (fbm(x * 170, y * 110, z * 170, seed=21, octaves=2) - 0.5)
    hair_a = smooth(y + irregular, hairline - 0.003, hairline + 0.003)
    hair_a = np.maximum(hair_a, sideburn)
    hair_a *= (1.0 - ear) * smooth(y, 1.585, 1.605)

    # hair colour: dark brown with swept strands and sparse grey
    hs1 = fbm(x * 260 + 2.2 * np.sin(z * 85 + y * 55), y * 70, z * 70, seed=31, octaves=2)
    hs2 = noise3(x * 620 + 3.0 * np.sin(y * 120 + z * 60), y * 45, z * 60, seed=37)
    sweep = 0.5 + 0.5 * np.sin(x * 330 + 2.4 * np.sin((y - 1.65) * 34 + z * 48) + 6.0 * (hs1 - 0.5))
    hair_col = np.empty((len(P), 3))
    base_h = np.array([0.195, 0.140, 0.098])
    hi_h = np.array([0.430, 0.320, 0.230])
    grey_h = np.array([0.440, 0.405, 0.365])
    hl = np.clip(0.18 + 0.52 * (sweep ** 2) + 0.34 * (hs2 - 0.5), 0.0, 0.85)
    hair_col[:] = base_h
    hair_col = hair_col * (1 - hl[:, None]) + hi_h * hl[:, None]
    # side hair darker; top hair lit a bit more
    hair_col *= (0.80 + 0.30 * smooth(y, 1.66, 1.76))[:, None]
    # sparse grey strands, mostly temples/top
    grey = smooth(noise3(x * 380, y * 90, z * 90, seed=41), 0.74, 0.92) * (0.25 + 0.35 * smooth(y, 1.68, 1.76))
    hair_col = hair_col * (1 - grey[:, None]) + grey_h * grey[:, None]
    # dark edge at hairline
    edge = 1.0 - smooth(y + irregular, hairline - 0.002, hairline + 0.010)
    hair_col *= (1.0 - 0.22 * edge)[:, None]
    col = skin * (1 - hair_a[:, None]) + hair_col * hair_a[:, None]

    # ---- beard / stubble -----------------------------------------------------
    # cheek line rises from the mouth corner toward the sideburn
    cheek_line = 1.580 + 0.42 * np.clip(ax - 0.028, 0.0, 0.050)
    beard_face = (1.0 - smooth(y, cheek_line - 0.004, cheek_line + 0.004))
    beard_face *= smooth(z, -0.070, -0.025)  # jaw sides and front, not the back of the neck
    # fade under the chin / onto the upper neck
    neckfade = smooth(y, 1.458, 1.492)
    beard_a = beard_face * neckfade * smooth(y, 1.470, 1.495)
    # slightly more dense on chin/moustache, lighter on cheeks
    dens = 0.44 + 0.26 * gauss(y, 1.525, 0.035) + 0.12 * (1 - smooth(ax, 0.030, 0.070))
    # moustache above the upper lip
    mu_upper = 1.5695 - 0.0018 * np.cos(np.clip(ax / 0.030, 0, 1) * np.pi)
    must = (smooth(y, mu_upper - 0.006, mu_upper - 0.002) * (1.0 - smooth(y, mu_upper + 0.006, mu_upper + 0.011))
            * (1.0 - smooth(ax, 0.024, 0.034)) * front)
    # corners of the moustache join the beard beside the mouth
    joins = (smooth(y, mu_upper - 0.020, mu_upper - 0.012) * (1.0 - smooth(y, mu_upper + 0.006, mu_upper + 0.011))
             * smooth(ax, 0.023, 0.029) * (1.0 - smooth(ax, 0.038, 0.048)) * front)
    # soul patch under the lower lip
    soul = (smooth(y, 1.534, 1.538) * (1.0 - smooth(y, 1.548, 1.552))
            * (1.0 - smooth(ax, 0.010, 0.018)) * front)
    beard_dens = np.maximum(beard_a * dens, np.maximum(must * 0.88, np.maximum(joins * 0.82, soul * 0.86)))
    beard_dens *= (1.0 - ear) * (1.0 - hair_a)
    # stubble: per-follicle noise + short jittered strokes
    fol = noise3(x * 1400, y * 1400, z * 1400, seed=51)
    fol2 = noise3(x * 760, y * 760, z * 760, seed=53)
    whisk = 0.5 + 0.5 * np.sin(x * 1000 + 3.0 * np.sin(z * 150 + y * 170) + 9.0 * (fol2 - 0.5))
    bcol = np.empty((len(P), 3))
    bcol[:] = np.array([0.205, 0.150, 0.108])
    bcol = bcol * (0.72 + 0.5 * fol2)[:, None]
    bcol = bcol * (1 - 0.22 * (1 - fol)[:, None])
    # salt-and-pepper flecks
    greyb = smooth(noise3(x * 900, y * 900, z * 900, seed=57), 0.80, 0.95)
    bcol = bcol * (1 - 0.45 * greyb[:, None]) + np.array([0.52, 0.49, 0.45]) * (0.45 * greyb[:, None])
    ba = np.clip(beard_dens * (0.62 + 0.42 * fol) * (0.87 + 0.13 * whisk), 0.0, 0.90)
    col = col * (1 - ba[:, None]) + bcol * ba[:, None]

    # ---- eyebrows ------------------------------------------------------------
    # centre line: gentle arch, slightly lower toward the nose, soft tapering
    for sgn in (-1.0, 1.0):
        bx = x * sgn
        u = np.clip((bx - 0.017) / 0.049, 0.0, 1.0)
        yc = 1.663 + 0.0042 * np.sin(np.pi * u) - 0.0038 * u
        thick = 0.0038 * (0.55 + 0.45 * np.sin(np.pi * u))
        edge = smooth(bx, 0.015, 0.023) * (1.0 - smooth(bx, 0.056, 0.067))
        brow_a = np.exp(-0.5 * ((y - yc) / thick) ** 2) * edge * front
        brow_a *= 0.62 + 0.38 * noise3(bx * 620, y * 700, z * 600, seed=61)
        brow_a = np.clip(brow_a * 0.90, 0, 0.88)
        bcolr = np.array([0.215, 0.150, 0.102]) * (0.78 + 0.35 * fol2)[:, None]
        col = col * (1 - brow_a[:, None]) + bcolr * brow_a[:, None]

    # ---- nose shading --------------------------------------------------------
    for sgn in (-1.0, 1.0):
        nx = x * sgn
        nostril = np.exp(-((nx - 0.0115) / 0.0050) ** 2) * np.exp(-0.5 * ((y - 1.582) / 0.0032) ** 2) * front
        wing = np.exp(-((nx - 0.0215) / 0.0035) ** 2) * np.exp(-0.5 * ((y - 1.590) / 0.012) ** 2) * front
        fold = np.exp(-((nx - (0.024 + 0.20 * (1.588 - y))) / 0.0030) ** 2) * (
            smooth(y, 1.555, 1.568) * (1 - smooth(y, 1.584, 1.594))) * front
        shadow = np.clip(0.48 * nostril + 0.16 * wing + 0.13 * fold, 0, 0.6)
        col *= (1 - shadow)[:, None]
    # nose bridge highlight
    hl_nose = np.exp(-(x / 0.0065) ** 2) * gauss(y, 1.620, 0.025) * front
    col += (np.array([0.035, 0.030, 0.024]) * hl_nose[:, None])
    # nose tip highlight
    tip = np.exp(-(x / 0.010) ** 2) * gauss(y, 1.600, 0.008) * front
    col += (np.array([0.030, 0.026, 0.020]) * tip[:, None])

    # ---- mouth ---------------------------------------------------------------
    mw = 0.031
    ux = np.clip(np.abs(x) / mw, 0.0, 1.0)
    mouth_line = 1.5548 + 0.0062 * ux ** 1.9
    cx = x / mw
    lens = np.sqrt(np.clip(1.0 - ux ** 2, 0.0, 1.0))
    up_h = 0.0052 * lens
    lo_h = 0.0062 * lens
    up_mask = smooth(y, mouth_line - 0.0008, mouth_line + 0.0004) * (1.0 - smooth(y, mouth_line + up_h - 0.0012, mouth_line + up_h + 0.0008))
    lo_mask = (1.0 - smooth(y, mouth_line - 0.0006, mouth_line + 0.0006)) * smooth(y, mouth_line - lo_h - 0.0008, mouth_line - lo_h + 0.0012)
    lip_m = np.clip(up_mask + lo_mask, 0, 1) * (ux < 1.0) * front
    lip_up = np.array([0.62, 0.38, 0.34])
    lip_lo = np.array([0.70, 0.45, 0.40])
    lip_col = np.where((y >= mouth_line)[:, None], lip_up, lip_lo)
    lip_col = lip_col * (0.93 + 0.10 * grain)[:, None]
    # mouth opening line
    line = np.exp(-((y - mouth_line) / 0.0011) ** 2) * (np.abs(x) < mw * 1.02) * front
    # corner creases
    cdot = np.exp(-((np.abs(x) - 0.032) / 0.0035) ** 2) * np.exp(-((y - 1.5625) / 0.0035) ** 2) * front
    col = col * (1 - lip_m[:, None] * 0.94) + lip_col * (lip_m[:, None] * 0.94)
    dark_line = np.clip(0.88 * line + 0.30 * cdot, 0, 0.92)
    col = col * (1 - dark_line[:, None]) + np.array([0.27, 0.15, 0.13]) * dark_line[:, None]
    # lower lip soft highlight
    lhl = np.exp(-(x / 0.014) ** 2) * gauss(y, 1.5490, 0.0022) * front
    col += np.array([0.055, 0.035, 0.030]) * lhl[:, None]
    # philtrum shadow
    ph = np.exp(-(x / 0.005) ** 2) * smooth(y, 1.570, 1.576) * (1 - smooth(y, 1.582, 1.589)) * front
    col *= (1 - 0.10 * ph)[:, None]

    # smile folds from nose wings toward the mouth corners
    for sgn in (-1.0, 1.0):
        fx = np.abs(x) - (0.020 + 0.00075 * (1.588 - y) * 1000 * 0.00075)
        fold = np.exp(-((np.abs(x) - (0.023 + 0.55 * np.clip(1.586 - y, 0, 0.032))) / 0.0028) ** 2)
        fold *= smooth(y, 1.556, 1.564) * (1 - smooth(y, 1.582, 1.590)) * front
        col *= (1 - 0.17 * fold)[:, None]

    # ---- eyes ----------------------------------------------------------------
    for sgn in (-1.0, 1.0):
        ex = 0.0390 * sgn
        ey = 1.6420
        dx = x - ex
        # squinting smile: narrowed opening, lower lid raised, outer corner up
        hw = 0.0135
        ue = np.clip(np.abs(dx) / hw, 0.0, 1.0)
        # upper and lower lid curves
        top = 0.0046 * np.sqrt(np.clip(1 - ue ** 2.2, 0, 1))
        bot = -0.0038 * np.sqrt(np.clip(1 - ue ** 2.2, 0, 1))
        # slightly tilt outer corner upward
        tilt = 0.0019 * (dx * sgn / hw)
        yc = ey + tilt
        inside = ((ue < 1.0) & (y < yc + top) & (y > yc + bot)).astype(float) * front
        # sclera: warm off-white, shaded at corners/upper lid
        scl = np.empty((len(P), 3))
        scl[:] = np.array([0.86, 0.83, 0.78])
        scl *= (1.0 - 0.18 * (ue ** 2))[:, None]
        scl *= (0.90 + 0.10 * smooth(y, yc + bot, yc + top))[:, None]
        # iris + pupil (both eyes look straight ahead)
        ix, iy = dx, y - (ey + 0.0001)
        ir = np.sqrt(ix ** 2 + iy ** 2)
        iris_r, pupil_r = 0.0054, 0.0021
        iris_m = (ir < iris_r).astype(float)
        t = np.clip(ir / iris_r, 0, 1)
        iris_col = np.empty((len(P), 3))
        inner = np.array([0.46, 0.325, 0.165])
        outer = np.array([0.25, 0.175, 0.095])
        iris_col[:] = inner * (1 - t[:, None]) + outer * t[:, None]
        # radial iris texture
        ang = np.arctan2(iy, ix)
        iris_col *= (0.90 + 0.18 * (0.5 + 0.5 * np.sin(ang * 17 + ir * 800)))[:, None]
        iris_col = np.where((t > 0.84)[:, None], np.array([0.10, 0.075, 0.050]), iris_col)
        scl = scl * (1 - iris_m[:, None]) + iris_col * iris_m[:, None]
        pup = (ir < pupil_r).astype(float)
        scl = scl * (1 - pup[:, None]) + np.array([0.025, 0.022, 0.020]) * pup[:, None]
        eye_col = scl * inside[:, None] + col * (1 - inside[:, None])
        # upper/lower lid line
        up_lid = np.exp(-((y - (yc + top)) / 0.00125) ** 2) * (np.abs(dx) < hw * 1.05) * front
        lo_lid = np.exp(-((y - (yc + bot)) / 0.0009) ** 2) * (np.abs(dx) < hw * 1.0) * front
        eye_col = eye_col * (1 - 0.80 * up_lid[:, None]) + np.array([0.20, 0.13, 0.095]) * (0.80 * up_lid[:, None])
        eye_col = eye_col * (1 - 0.42 * lo_lid[:, None]) + np.array([0.42, 0.27, 0.21]) * (0.42 * lo_lid[:, None])
        col = eye_col
        # small catchlight
        glint = np.exp(-(((dx + 0.0016 * sgn) / 0.0011) ** 2 + ((y - (ey + 0.0018)) / 0.0011) ** 2)) * inside
        col = col * (1 - 0.85 * glint[:, None]) + np.array([0.96, 0.94, 0.90]) * (0.85 * glint[:, None])
        # under-eye crease / slight bag
        bag = np.exp(-((y - (ey - 0.0095 + 0.4 * dx * sgn)) / 0.0015) ** 2) * smooth(np.abs(dx), 0.006, 0.011) * (1 - smooth(np.abs(dx), 0.015, 0.020)) * front
        col *= (1 - 0.14 * bag)[:, None]
        # crow's feet fanning outward at the outer corner
        outer_side = np.clip(dx * sgn - hw * 0.95, 0, 0.020)
        for k, ang in enumerate((-0.28, 0.0, 0.26)):
            ly = ey + 0.0008 + outer_side * np.tan(ang) + (0.0006 if k == 0 else 0.0) * outer_side / 0.01
            cf = np.exp(-((y - ly) / 0.0008) ** 2) * smooth(outer_side, 0.0, 0.004) * (1 - smooth(outer_side, 0.012, 0.020)) * front
            col *= (1 - 0.16 * cf)[:, None]
        # upper lid fold above the eye
        fold = np.exp(-((y - (yc + top + 0.0030)) / 0.0010) ** 2) * (ue < 0.95) * front
        col *= (1 - 0.15 * fold)[:, None]

    # ---- ears: inner concha shading, keep clean skin -------------------------
    ear_inner = ear * (1.0 - smooth(ax, 0.082, 0.094)) * smooth(y, 1.606, 1.625) * (1 - smooth(y, 1.645, 1.662))
    col *= (1 - 0.20 * ear_inner)[:, None]

    # ---- neck shadow under the jaw ------------------------------------------
    neck_sh = smooth(y, 1.465, 1.495) * (1 - smooth(y, 1.500, 1.525)) * smooth(z, 0.015, 0.07)
    col *= (1 - 0.10 * neck_sh)[:, None]

    # subtle overall paint grain
    col *= (0.985 + 0.030 * grain)[:, None]
    return np.clip(col, 0.0, 1.0)
