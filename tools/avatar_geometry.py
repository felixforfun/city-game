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

    # --- torso: wider chest/shoulders/back, slight waist taper ----------------
    m_chest = smooth(y, 1.10, 1.30) * (1.0 - smooth(y, 1.46, 1.55)) * body
    m_depth = smooth(y, 1.16, 1.29) * (1.0 - smooth(y, 1.45, 1.54)) * body
    m_waist = smooth(y, 0.98, 1.07) * (1.0 - smooth(y, 1.18, 1.27)) * body

    x = x * (1.0 + 0.100 * m_chest - 0.035 * m_waist)
    zc = -0.025
    z = zc + (z - zc) * (1.0 + 0.150 * m_depth - 0.015 * m_waist)

    # Deltoid caps: push the shoulder corners outward/up a little.
    m_delt = (smooth(y, 1.35, 1.42) * (1.0 - smooth(y, 1.47, 1.52))
              * smooth(ax, 0.15, 0.22) * (1.0 - smooth(ax, 0.30, 0.37)))
    x = x + np.sign(x) * 0.013 * m_delt
    y = y + 0.005 * m_delt

    # Neck slightly thicker so it carries the broader head.
    m_neck = (smooth(y, 1.43, 1.465) * (1.0 - smooth(y, 1.50, 1.54))
              * np.clip(w_of("neck") + w_of("Head"), 0.0, 1.0))
    x = x * (1.0 + 0.065 * m_neck)
    z = -0.055 + (z + 0.055) * (1.0 + 0.065 * m_neck)

    p = np.stack([x, y, z], axis=1)

    # --- arms: thicker biceps/triceps and forearms about the bone axes -------
    # Joint rest positions in mesh space (metres), derived from the rig.
    arm_axes = {
        "Left": (np.array([0.196, 1.378, -0.060]), np.array([0.311, 1.151, -0.072]),
                 np.array([0.472, 0.948, -0.038])),
        "Right": (np.array([-0.196, 1.378, -0.060]), np.array([-0.330, 1.147, -0.072]),
                  np.array([-0.476, 0.948, -0.039])),
    }
    for side, (shoulder, elbow, wrist) in arm_axes.items():
        for bone, a, b, amount in (
            (f"{side}Arm", shoulder, elbow, 0.155),
            (f"{side}ForeArm", elbow, wrist, 0.090),
        ):
            w = w_of(bone)
            axis = b - a
            length2 = float(axis @ axis)
            u = np.clip(((p0 - a) @ axis) / length2, 0.0, 1.0)
            # Skipping vertices that the bone barely moves keeps elbow blends soft.
            bell = np.clip(np.sin(np.pi * u), 0.0, 1.0) ** 0.8
            f = (amount + 0.015) * bell * np.clip(w * 1.25, 0.0, 1.0)
            center = a + u[:, None] * axis
            radial = p - center
            p = center + radial * (1.0 + f)[:, None]

    # --- head: broader face, stronger jaw, straighter/broader nose ------------
    hw = smooth(y, 1.49, 1.52) * (1.0 - smooth(y, 1.775, 1.80))
    x = p[:, 0]
    y = p[:, 1]
    z = p[:, 2]
    ax = np.abs(x)
    front = smooth(z, 0.015, 0.055)

    jaw = gauss(y, 1.565, 0.050)
    forehead = gauss(y, 1.705, 0.045)
    face_w = 0.060 + 0.030 * jaw + 0.005 * forehead
    x = x * (1.0 + face_w * hw)
    # fuller cheeks / jaw and a touch more forward chin
    cheek = np.exp(-((ax - 0.052) / 0.028) ** 2) * gauss(y, 1.600, 0.030) * front
    chin = np.exp(-(x / 0.036) ** 2) * gauss(y, 1.512, 0.032) * front
    z = z + (0.0035 * cheek + 0.0045 * chin) * hw
    # nose: broaden the bridge/tip and pull the hooked tip back slightly
    nose = np.exp(-(x / 0.030) ** 2) * smooth(y, 1.565, 1.585) * (1.0 - smooth(y, 1.635, 1.655)) * front
    x = x + x * 0.105 * nose
    nose_tip = np.exp(-(x / 0.024) ** 2) * gauss(y, 1.602, 0.026) * front
    z = z - 0.0085 * nose_tip
    # brow ridge slightly forward
    brow = np.exp(-(x / 0.060) ** 2) * gauss(y, 1.676, 0.018) * front
    z = z + 0.0020 * brow
    # tiny closed-mouth smile: lift the mouth corners
    corner = np.exp(-((ax - 0.029) / 0.010) ** 2) * gauss(y, 1.557, 0.014) * front
    y = y + 0.0030 * corner
    z = z + 0.0015 * corner
    p = np.stack([x, y, z], axis=1)

    # --- hair: fuller swept-back volume around the hair cap ------------------
    x, y, z = p[:, 0], p[:, 1], p[:, 2]
    ax = np.abs(x)
    front = smooth(z, 0.005, 0.05)
    back = 1.0 - front
    # old/new hairline (slightly lower than the painted hair edge on top)
    y_front = 1.733 - 0.012 * smooth(ax, 0.020, 0.042) - 0.020 * smooth(ax, 0.042, 0.070)
    y_back = 1.655 - 0.060 * smooth(-z, 0.010, 0.100)
    y_line = y_front * front + y_back * back
    ear = ((smooth(ax, 0.080, 0.088) * smooth(y, 1.596, 1.610) * (1.0 - smooth(y, 1.660, 1.675))
            * smooth(z, -0.038, -0.026) * (1.0 - smooth(z, 0.035, 0.050))))
    hair = smooth(y, y_line - 0.006, y_line + 0.012) * (1.0 - ear)
    hair = hair * smooth(y, 1.58, 1.61) * np.clip(w_head * 2.0, 0.0, 1.0)
    c = np.array([0.0, 1.675, -0.015])
    d = p - c
    d = d / np.maximum(np.linalg.norm(d, axis=1, keepdims=True), 1e-9)
    # taper the sides, add the volume on top for a swept-back shape
    p = p + d * ((0.0035 + 0.0040 * smooth(y, 1.715, 1.765)) * hair)[:, None]
    # quiff: top/front lifts and sweeps backwards
    top = hair * smooth(y, 1.700, 1.755) * smooth(z, -0.055, 0.045)
    p[:, 1] += 0.0145 * top
    p[:, 2] -= 0.0060 * top
    # a little extra side fullness just above the ears, not at the cheeks
    side = hair * smooth(ax, 0.070, 0.092) * smooth(y, 1.675, 1.720)
    p[:, 0] += np.sign(p[:, 0]) * 0.0020 * side
    # back of head: slightly fuller
    backmask = hair * smooth(-z, 0.03, 0.09) * smooth(y, 1.64, 1.70)
    p[:, 2] -= 0.005 * backmask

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
