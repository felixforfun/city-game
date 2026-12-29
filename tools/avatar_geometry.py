"""Bind-pose reshaping of the Grab3D man_tshirt mesh: athletic torso/arms,
broader jaw/face and fuller swept-back hair, leaving rig, UVs and weights."""
from __future__ import annotations

import numpy as np

from avatar_glb import read_accessor
from avatar_noise import gauss, smooth


def build_geometry(doc, blob):
    j = doc
    prim = j["meshes"][0]["primitives"][0]
    pos = read_accessor(j, blob, prim["attributes"]["POSITION"])
    nrm = read_accessor(j, blob, prim["attributes"]["NORMAL"])
    uv = read_accessor(j, blob, prim["attributes"]["TEXCOORD_0"])
    joints = read_accessor(j, blob, prim["attributes"]["JOINTS_0"]).astype(int)
    weights = read_accessor(j, blob, prim["attributes"]["WEIGHTS_0"])
    indices = read_accessor(j, blob, prim["indices"]).astype(np.int64).reshape(-1, 3)

    names = [j["nodes"][i]["name"] for i in j["skins"][0]["joints"]]

    def w_of(name):
        idx = names.index(name)
        return (weights * (joints == idx)).sum(axis=1)

    p0 = pos.copy()
    x, y, z = p0[:, 0], p0[:, 1], p0[:, 2]
    ax = np.abs(x)

    w_head = w_of("Head") + 0.5 * w_of("neck")
    head_soft = np.clip(w_head, 0.0, 1.0)
    body = 1.0 - smooth(y, 1.45, 1.53) * head_soft

    # --- torso: lean swimmer build, broad chest tapering to the waist --------
    m_chest = smooth(y, 1.08, 1.26) * (1.0 - smooth(y, 1.46, 1.55)) * body
    m_depth = smooth(y, 1.12, 1.28) * (1.0 - smooth(y, 1.45, 1.54)) * body
    m_waist = smooth(y, 0.96, 1.06) * (1.0 - smooth(y, 1.18, 1.28)) * body
    m_lat = smooth(y, 1.18, 1.30) * (1.0 - smooth(y, 1.38, 1.46)) * body

    x = x * (1.0 + 0.080 * m_chest + 0.022 * m_lat - 0.022 * m_waist)
    zc = -0.025
    z = zc + (z - zc) * (1.0 + 0.105 * m_depth - 0.012 * m_waist)
    # chest/pecs project forward slightly, upper back thicker
    frontc = smooth(z, 0.020, 0.085)
    z = z + 0.006 * frontc * gauss(y, 1.315, 0.055) * smooth(ax, 0.0, 0.10) * body
    z = z - 0.004 * (1.0 - frontc) * gauss(y, 1.315, 0.060) * body

    # Neck a touch thicker.
    m_neck = (smooth(y, 1.43, 1.465) * (1.0 - smooth(y, 1.50, 1.54))
              * np.clip(w_of("neck") + w_of("Head"), 0.0, 1.0))
    x = x * (1.0 + 0.050 * m_neck)
    z = -0.055 + (z + 0.055) * (1.0 + 0.050 * m_neck)

    p = np.stack([x, y, z], axis=1)

    # --- arms: a little more biceps/triceps and forearm ------------------------
    # Joint rest positions in mesh space (metres), derived from the rig.
    arm_axes = {
        "Left": (np.array([0.196, 1.378, -0.060]), np.array([0.311, 1.151, -0.072]),
                 np.array([0.472, 0.948, -0.038])),
        "Right": (np.array([-0.196, 1.378, -0.060]), np.array([-0.330, 1.147, -0.072]),
                  np.array([-0.476, 0.948, -0.039])),
    }
    for side, (shoulder, elbow, wrist) in arm_axes.items():
        for bone, a, b, amount in (
            (f"{side}Arm", shoulder, elbow, 0.115),
            (f"{side}ForeArm", elbow, wrist, 0.070),
        ):
            w = w_of(bone)
            axis = b - a
            length2 = float(axis @ axis)
            u = np.clip(((p0 - a) @ axis) / length2, 0.0, 1.0)
            # Skipping vertices that the bone barely moves keeps elbow blends soft.
            bell = np.clip(np.sin(np.pi * u), 0.0, 1.0) ** 0.8
            f = (amount + 0.008) * bell * np.clip(w * 1.25, 0.0, 1.0)
            center = a + u[:, None] * axis
            radial = p - center
            p = center + radial * (1.0 + f)[:, None]

    # --- head: longer oval face, broad forehead, defined but not blocky jaw ----
    hm = smooth(y, 1.47, 1.505) * (1.0 - smooth(y, 1.79, 1.82))
    hm = hm * np.clip(w_of("Head") + w_of("neck"), 0.0, 1.0)
    x = p[:, 0]
    y = p[:, 1]
    z = p[:, 2]
    ax = np.abs(x)
    front = smooth(z, 0.015, 0.060)
    sidefront = smooth(z, -0.085, -0.015)

    # Ears keep their size; the face inside them widens moderately.
    ear = (smooth(ax, 0.074, 0.084) * smooth(y, 1.585, 1.605)
           * (1.0 - smooth(y, 1.665, 1.682)) * smooth(z, -0.050, -0.032)
           * (1.0 - smooth(z, 0.040, 0.058)))
    jaw = gauss(y, 1.568, 0.046)
    cheek_w = gauss(y, 1.625, 0.048)
    forehead = gauss(y, 1.705, 0.048)
    width = (0.048 * jaw + 0.028 * cheek_w + 0.038 * forehead) * sidefront * hm
    width = width * (1.0 - 0.82 * ear)
    x = x * (1.0 + width)

    # Gentle chin projection and a straight, moderately broad nose. Keep the
    # offsets broad and soft so the low-poly cheeks do not crease.
    chin = np.exp(-(x / 0.050) ** 2) * gauss(y, 1.515, 0.040) * front * hm
    z = z + 0.0040 * chin
    x = x * (1.0 - 0.06 * ear)
    nose = (np.exp(-(x / 0.036) ** 2) * smooth(y, 1.570, 1.590)
            * (1.0 - smooth(y, 1.632, 1.652)) * front * hm)
    x = x * (1.0 + 0.050 * nose)
    nose_tip = np.exp(-(x / 0.032) ** 2) * gauss(y, 1.603, 0.032) * front * hm
    z = z - 0.0055 * nose_tip
    # brow ridge slightly forward
    brow = np.exp(-(x / 0.068) ** 2) * gauss(y, 1.670, 0.020) * front * hm
    z = z + 0.0012 * brow
    # broad closed-mouth smile: corners lift a little
    corner = (np.exp(-((ax - 0.033) / 0.012) ** 2) * gauss(y, 1.564, 0.016)
              * front * hm)
    y = y + 0.0032 * corner
    z = z + 0.0010 * corner
    p = np.stack([x, y, z], axis=1)

    # --- hair: swept-back wavy brown volume, high hairline, short sides --------
    x, y, z = p[:, 0], p[:, 1], p[:, 2]
    ax = np.abs(x)
    front = smooth(z, 0.000, 0.050)
    back = 1.0 - front
    # high forehead; temples recede slightly upward, sideburns drop in front of ears
    y_front = (1.737 + 0.012 * smooth(ax, 0.028, 0.062)
               - 0.030 * smooth(ax, 0.062, 0.088))
    y_back = 1.662 - 0.052 * smooth(-z, 0.015, 0.105)
    y_line = y_front * front + y_back * back
    ear_h = (smooth(ax, 0.079, 0.088) * smooth(y, 1.590, 1.606)
             * (1.0 - smooth(y, 1.660, 1.678)) * smooth(z, -0.038, -0.026)
             * (1.0 - smooth(z, 0.035, 0.052)))
    hair = smooth(y, y_line - 0.010, y_line + 0.010) * (1.0 - ear_h)
    hair = hair * smooth(y, 1.575, 1.605) * np.clip(w_head * 2.0, 0.0, 1.0)
    # volume grows out of the scalp: nearly zero at the hairline so the hair
    # meets the forehead without a hat-like brim
    grow = 0.22 + 0.78 * smooth(y, y_line + 0.002, y_line + 0.030)
    # subtle deterministic waves in the shell silhouette
    wave = (1.0 + 0.07 * np.sin(x * 88.0 + 1.4 * np.sin((y - 1.66) * 38.0) + z * 44.0)
            + 0.04 * np.sin(x * 175.0 - y * 34.0 + 0.7))
    c = np.array([0.0, 1.680, -0.012])
    d = p - c
    d = d / np.maximum(np.linalg.norm(d, axis=1, keepdims=True), 1e-9)
    # rounded volume: fuller on top/back, shorter on the sides
    topv = smooth(y, 1.690, 1.760)
    sidev = smooth(ax, 0.055, 0.090)
    base_vol = (0.0052 + 0.0068 * topv * (1.0 - 0.50 * sidev)) * hair * grow
    p = p + d * (base_vol * wave)[:, None]
    # gentle swept-back lift, slightly asymmetric so the top is tousled
    lift = (hair * grow * topv * smooth(z, -0.075, 0.020)
            * (1.0 + 0.28 * np.sin(x * 48.0 + 1.6) + 0.14 * np.sin(x * 105.0 - 0.4)))
    p[:, 1] += 0.0065 * lift
    p[:, 2] -= 0.0030 * lift
    # front rolls up off the forehead instead of sitting flat
    fr = (hair * grow * smooth(y, 1.720, 1.760) * (1.0 - smooth(y, 1.770, 1.795))
          * smooth(z, 0.000, 0.055))
    p[:, 2] += 0.0035 * fr
    p[:, 1] += 0.0025 * fr
    # fuller back of the head, slight wave
    backmask = hair * smooth(-z, 0.025, 0.090) * smooth(y, 1.620, 1.690)
    p[:, 2] -= 0.0030 * backmask
    p[:, 0] += 0.0022 * hair * topv * np.sin(z * 46.0 + 0.5)

    # --- recompute smooth normals for the moved vertices ----------------------
    moved = np.linalg.norm(p - p0, axis=1) > 1e-7
    # cluster vertices by position (UV seams duplicate positions)
    keys = np.round(p, 5)
    _, inv = np.unique(keys, axis=0, return_inverse=True)
    tri = indices
    a, b, c3 = p[tri[:, 0]], p[tri[:, 1]], p[tri[:, 2]]
    fn = np.cross(b - a, c3 - a)  # area-weighted
    acc = np.zeros((inv.max() + 1, 3))
    for k in range(3):
        np.add.at(acc, inv[tri[:, k]], fn)
    # make sure orientation agrees with the original normals
    if np.sum(acc[inv] * nrm) < 0:
        acc = -acc
    ln = np.linalg.norm(acc, axis=1, keepdims=True)
    acc = acc / np.maximum(ln, 1e-12)
    new_nrm = nrm.copy()
    new_nrm[moved] = acc[inv[moved]]
    # normalize blend
    new_nrm /= np.maximum(np.linalg.norm(new_nrm, axis=1, keepdims=True), 1e-12)

    return p, new_nrm, uv, tri, names, joints, weights, moved
