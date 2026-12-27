#!/usr/bin/env python3
"""Build the two original harbor landmark GLBs (lighthouse and lion monument).

Usage: python tools/asset_models/build_harbor_landmarks.py [--preview-dir DIR]

Both assets are original procedural models (CC0-1.0, no photo textures or
fonts) authored in metres, glTF Y-up, identity transforms, lowest vertex at
Y=0. They are written to engine/assets/models/landmarks/.
"""

from __future__ import annotations

import argparse
import json
import math
import struct
from pathlib import Path

import numpy as np
import trimesh

ROOT = Path(__file__).resolve().parents[2]
OUT_DIR = ROOT / "engine" / "assets" / "models" / "landmarks"


def srgb_linear(rgba: np.ndarray) -> np.ndarray:
    a = np.asarray(rgba, dtype=float) / 255.0
    rgb = a[..., :3]
    lin = np.where(rgb <= 0.04045, rgb / 12.92, ((rgb + 0.055) / 1.055) ** 2.4)
    return np.concatenate([lin, a[..., 3:4]], axis=-1) if a.shape[-1] == 4 else lin


def _icosphere(subdiv: int):
    m = trimesh.creation.icosphere(subdivisions=subdiv)
    v = np.asarray(m.vertices, dtype=float)
    f = np.asarray(m.faces, dtype=np.int64)
    return v, f


_ICO = {1: _icosphere(1), 2: _icosphere(2), 3: _icosphere(3)}


def euler_matrix(rx: float = 0.0, ry: float = 0.0, rz: float = 0.0) -> np.ndarray:
    cx, sx = math.cos(rx), math.sin(rx)
    cy, sy = math.cos(ry), math.sin(ry)
    cz, sz = math.cos(rz), math.sin(rz)
    mx = np.array([[1, 0, 0], [0, cx, -sx], [0, sx, cx]])
    my = np.array([[cy, 0, sy], [0, 1, 0], [-sy, 0, cy]])
    mz = np.array([[cz, -sz, 0], [sz, cz, 0], [0, 0, 1]])
    return mz @ my @ mx


class Builder:
    """Collects opaque / glass / metal triangle groups with vertex colours."""

    def __init__(self) -> None:
        # material name -> lists of expanded verts, normals, colors, faces
        self.groups: dict[str, dict] = {}

    def _group(self, material: str) -> dict:
        return self.groups.setdefault(
            material, {"v": [], "n": [], "c": [], "f": [], "count": 0}
        )

    def add_flat(self, mesh: trimesh.Trimesh, color, material: str = "opaque",
                 face_colors=None) -> None:
        g = self._group(material)
        faces = np.asarray(mesh.faces, dtype=np.int64)
        verts = np.asarray(mesh.vertices, dtype=float)
        if len(faces) == 0:
            return
        normals = np.asarray(mesh.face_normals, dtype=float)
        if face_colors is None:
            col = np.asarray(color if np.ndim(color) else [color], dtype=float)
            if col.ndim == 1:
                col = col.reshape(1, 4)
            if len(col) == 1:
                col = np.tile(col, (len(faces), 1))
        else:
            col = np.asarray(face_colors, dtype=float)
        lin = srgb_linear(col)
        tri = verts[faces].reshape(-1, 3)
        nrm = np.repeat(normals, 3, axis=0)
        c = np.repeat(lin, 3, axis=0)
        base = g["count"]
        g["v"].append(tri)
        g["n"].append(nrm)
        g["c"].append(c)
        g["f"].append(np.arange(base, base + len(tri), dtype=np.int64).reshape(-1, 3))
        g["count"] += len(tri)

    def add_smooth(self, verts, faces, normals, color, material: str = "opaque",
                   vertex_colors=None) -> None:
        g = self._group(material)
        verts = np.asarray(verts, dtype=float)
        faces = np.asarray(faces, dtype=np.int64)
        normals = np.asarray(normals, dtype=float)
        if len(faces) == 0:
            return
        if vertex_colors is None:
            col = np.asarray(color, dtype=float).reshape(1, 4)
            col = np.tile(col, (len(verts), 1))
        else:
            col = np.asarray(vertex_colors, dtype=float)
        lin = srgb_linear(col)
        base = g["count"]
        g["v"].append(verts)
        g["n"].append(normals)
        g["c"].append(lin)
        g["f"].append(faces + base)
        g["count"] += len(verts)

    def box(self, ext, pos, color, material="opaque", rx=0.0, ry=0.0, rz=0.0) -> None:
        m = trimesh.creation.box(extents=ext)
        T = np.eye(4)
        T[:3, :3] = euler_matrix(rx, ry, rz)
        T[:3, 3] = pos
        m.apply_transform(T)
        self.add_flat(m, color, material)

    def cylinder(self, p0, p1, radius, color, sections=16, material="opaque",
                 smooth=True) -> None:
        p0 = np.asarray(p0, float)
        p1 = np.asarray(p1, float)
        if np.linalg.norm(p1 - p0) < 1e-6:
            return
        m = trimesh.creation.cylinder(segment=(p0, p1), radius=radius,
                                     sections=sections)
        if smooth:
            self.add_smooth(m.vertices, m.faces, m.vertex_normals, color, material)
        else:
            self.add_flat(m, color, material)

    def ellipsoid(self, center, radii, color, material="opaque", subdiv=2,
                  rx=0.0, ry=0.0, rz=0.0) -> None:
        uv, uf = _ICO[subdiv]
        R = euler_matrix(rx, ry, rz)
        rad = np.asarray(radii, float)
        center = np.asarray(center, float)
        norm_local = uv / rad
        norm_world = (R @ norm_local.T).T
        norm_world /= np.maximum(1e-9, np.linalg.norm(norm_world, axis=1, keepdims=True))
        verts = (R @ (uv * rad).T).T + center
        self.add_smooth(verts, uf, norm_world, color, material)

    def lathe(self, profile, sections, color, material="opaque", phase=0.0,
              smooth=True, cap_top=False, cap_bottom=False) -> None:
        """Surface of revolution around Y from a list of (radius, y)."""
        prof = [(float(r), float(y)) for r, y in profile]
        n = len(prof)
        if n < 2:
            return
        # smooth radial normals from profile tangent (dr, dy) -> (dy, -dr)
        pn = []
        for i in range(n):
            if i == 0:
                dr = prof[1][0] - prof[0][0]
                dy = prof[1][1] - prof[0][1]
            elif i == n - 1:
                dr = prof[-1][0] - prof[-2][0]
                dy = prof[-1][1] - prof[-2][1]
            else:
                dr = prof[i + 1][0] - prof[i - 1][0]
                dy = prof[i + 1][1] - prof[i - 1][1]
            ln = math.hypot(dr, dy) or 1.0
            pn.append((dy / ln, -dr / ln))
        angles = [phase + 2 * math.pi * k / sections for k in range(sections)]
        verts = []
        norms = []
        for (r, y), (nr, ny) in zip(prof, pn):
            for a in angles:
                sa, ca = math.sin(a), math.cos(a)
                verts.append((r * sa, y, r * ca))
                norms.append((nr * sa, ny, nr * ca))
        faces = []
        for i in range(n - 1):
            for k in range(sections):
                k2 = (k + 1) % sections
                a = i * sections + k
                b = i * sections + k2
                c = (i + 1) * sections + k
                d = (i + 1) * sections + k2
                faces.append((a, c, b))
                faces.append((b, c, d))
        if smooth:
            self.add_smooth(verts, faces, norms, color, material)
        else:
            m = trimesh.Trimesh(vertices=np.asarray(verts), faces=np.asarray(faces),
                                process=False)
            self.add_flat(m, color, material)
        if cap_top and prof[-1][0] > 1e-6:
            self.disc(prof[-1][0], 0.0, (0, prof[-1][1], 0), color, material,
                      sections=sections, phase=phase)
        if cap_bottom and prof[0][0] > 1e-6:
            self.disc(prof[0][0], 0.0, (0, prof[0][1], 0), color, material,
                      sections=sections, phase=phase, down=True)

    def disc(self, radius, thickness, center, color, material="opaque",
             sections=32, phase=0.0, down=False) -> None:
        """Horizontal disc / flat cylinder (thickness 0 = single plane cap)."""
        if thickness <= 1e-6:
            angles = [phase + 2 * math.pi * k / sections for k in range(sections)]
            ring = [(radius * math.sin(a), center[1], radius * math.cos(a))
                    for a in angles]
            verts = [(center[0], center[1], center[2])] + ring
            faces = []
            for k in range(sections):
                k2 = (k + 1) % sections
                if down:
                    faces.append((0, 1 + k, 1 + k2))
                else:
                    faces.append((0, 1 + k2, 1 + k))
            m = trimesh.Trimesh(vertices=np.asarray(verts), faces=np.asarray(faces),
                                process=False)
            self.add_flat(m, color, material)
            return
        # trimesh cylinders are Z-axis; rotate to vertical Y.
        m = trimesh.creation.cylinder(radius=radius, height=thickness,
                                     sections=sections)
        T = np.eye(4)
        T[:3, :3] = euler_matrix(math.pi / 2, 0.0, 0.0)
        T[:3, 3] = center
        m.apply_transform(T)
        self.add_flat(m, color, material)

    def finish_scene(self) -> trimesh.Scene:
        materials = {
            "opaque": trimesh.visual.material.PBRMaterial(
                name="Landmark_opaque_vertex_colour",
                baseColorFactor=[255, 255, 255, 255],
                metallicFactor=0.0,
                roughnessFactor=0.85,
                alphaMode="OPAQUE",
            ),
            "glass": trimesh.visual.material.PBRMaterial(
                name="Landmark_glazing",
                baseColorFactor=[255, 255, 255, 255],
                metallicFactor=0.0,
                roughnessFactor=0.22,
                alphaMode="BLEND",
                doubleSided=True,
            ),
        }
        scene = trimesh.Scene()
        for mat_name, g in self.groups.items():
            if not g["v"]:
                continue
            V = np.concatenate(g["v"])
            N = np.concatenate(g["n"])
            C = np.concatenate(g["c"])
            F = np.concatenate(g["f"])
            # verbatim per-part expansion keeps hard edges for flat parts and
            # analytic smooth normals for curved parts; no vertex merging
            mesh = trimesh.Trimesh(vertices=V, faces=F, process=False)
            mesh.vertex_normals = N
            col_u8 = np.clip(np.round(C * 255), 0, 255).astype(np.uint8)
            mesh.visual = trimesh.visual.ColorVisuals(mesh=mesh, vertex_colors=col_u8)
            mesh.visual.material = materials[mat_name]
            mesh.metadata["name"] = f"Landmark_{mat_name}"
            scene.add_geometry(mesh, geom_name=f"Landmark_{mat_name}",
                               node_name=f"Landmark_{mat_name}")
        return scene


# ---------------------------------------------------------------- lighthouse
def build_lighthouse() -> Builder:
    b = Builder()
    stone_dark = (124, 119, 107, 255)
    stone_mid = (151, 146, 133, 255)
    stone_base = (207, 200, 184, 255)
    trim = (221, 214, 196, 255)
    plaster = (233, 228, 214, 255)
    plaster_low = (222, 215, 198, 255)
    window_dark = (52, 63, 60, 255)
    door_col = (62, 76, 74, 255)
    red = (170, 61, 50, 255)
    red_dark = (139, 45, 38, 255)
    copper = (71, 112, 94, 255)
    copper_dark = (52, 84, 72, 255)
    metal = (42, 52, 50, 255)
    clock_face = (211, 226, 211, 255)
    clock_rim = (47, 74, 64, 255)
    clock_ink = (27, 40, 35, 255)
    glass = (178, 210, 196, 255)
    lamp = (242, 226, 168, 255)

    # Harbor quay / rock foundation: 0..4.2 m above waterline origin.
    b.lathe([(5.15, 0.0), (4.92, 2.2), (4.75, 3.7), (4.72, 4.05)],
            32, stone_dark, smooth=True)
    # Stone course bands and vertical buttress blocks around the quay wall.
    for y, col in ((1.15, stone_mid), (2.75, stone_mid)):
        b.lathe([(4.98, y - 0.09), (4.96, y + 0.09)], 32, col, smooth=True)
    for k in range(16):
        a = 2 * math.pi * k / 16 + 0.08
        r = 4.86
        b.box((0.52, 2.85, 0.34),
              (r * math.sin(a), 1.45, r * math.cos(a)), stone_mid,
              ry=a, rx=0.02)
    # Quay top surface and low rim blocks.
    b.disc(4.78, 0.18, (0, 4.14, 0), stone_base, sections=32)
    for k in range(24):
        a = 2 * math.pi * k / 24
        r = 4.58
        b.box((0.62, 0.42, 0.34),
              (r * math.sin(a), 4.34, r * math.cos(a)), trim, ry=a)

    # Octagonal stone base (4.2..8.9 m), faces centred on cardinal axes.
    b.lathe([(4.05, 4.2), (3.98, 8.55)], 8, stone_base, phase=-math.pi / 8,
            smooth=False)
    b.lathe([(3.98, 8.55), (4.16, 8.58), (4.16, 9.02), (3.52, 9.02),
             (3.34, 9.12)], 8, trim, phase=-math.pi / 8, smooth=False)
    # Octagon face panels: +Z door, seven tall windows.
    apo = 4.05 * math.cos(math.pi / 8) - 0.04
    for face in range(8):
        a = face * math.pi / 4
        dist = apo + 0.055
        cx, cz = dist * math.sin(a), dist * math.cos(a)
        if face == 0:
            # Entrance door with stone surround and small step.
            b.box((1.62, 2.58, 0.12), (cx, 5.56, cz), door_col, ry=a)
            b.box((0.72, 1.25, 0.14), (cx, 6.0, cz), window_dark, ry=a)
            for dx in (-0.93, 0.93):
                px = cx + dx * math.cos(a)
                pz = cz - dx * math.sin(a)
                b.box((0.18, 2.86, 0.16), (px, 5.57, pz), trim, ry=a)
            b.box((2.04, 0.22, 0.18), (cx, 7.08, cz), trim, ry=a)
            b.box((1.95, 0.16, 0.55),
                  ((dist + 0.2) * math.sin(a), 4.28, (dist + 0.2) * math.cos(a)),
                  stone_base, ry=a)
        else:
            b.box((1.16, 1.92, 0.10), (cx, 6.42, cz), window_dark, ry=a)
            for dx in (-0.70, 0.70):
                px = cx + dx * math.cos(a)
                pz = cz - dx * math.sin(a)
                b.box((0.15, 2.18, 0.14), (px, 6.42, pz), trim, ry=a)
            b.box((1.55, 0.16, 0.16), (cx, 7.50, cz), trim, ry=a)
            b.box((1.58, 0.16, 0.20), (cx, 5.38, cz), trim, ry=a)
            # Window mullion
            b.box((0.075, 1.9, 0.12), (cx, 6.42, cz), trim, ry=a)

    # Round tapered white shaft from the octagon cornice to the gallery.
    b.lathe([(3.24, 9.02), (3.18, 10.15)], 48, plaster_low)
    b.lathe([(3.18, 10.15), (2.74, 21.35)], 48, plaster)
    b.lathe([(2.74, 21.35), (2.82, 21.35), (2.82, 21.55), (2.74, 21.55)],
            48, trim)
    # Subtle vertical pilaster strips following the taper, 8 around.
    for k in range(8):
        a = k * math.pi / 4 + math.pi / 8
        for y0, y1 in ((9.3, 14.2), (14.8, 20.7)):
            r0 = 3.24 - (3.24 - 2.74) * (y0 - 9.02) / (21.35 - 9.02)
            r1 = 3.24 - (3.24 - 2.74) * (y1 - 9.02) / (21.35 - 9.02)
            mid = (y0 + y1) / 2
            rm = (r0 + r1) / 2 + 0.015
            tilt = math.atan2(r0 - r1, y1 - y0)
            b.box((0.17, y1 - y0, 0.10),
                  (rm * math.sin(a), mid, rm * math.cos(a)),
                  plaster_low, ry=a, rx=-tilt)

    def shaft_radius(y: float) -> float:
        if y <= 9.02:
            return 3.24
        if y >= 21.35:
            return 2.74
        return 3.18 - (3.18 - 2.74) * (y - 10.15) / (21.35 - 10.15)

    # Slit windows, staggered around the shaft.
    slit_specs = [(11.6, 0), (11.6, 2), (11.6, 4), (11.6, 6),
                  (14.6, 1), (14.6, 3), (14.6, 5), (14.6, 7)]
    for y, k in slit_specs:
        a = k * math.pi / 4
        r = shaft_radius(y) - 0.02
        b.box((0.34, 1.35, 0.12),
              (r * math.sin(a), y, r * math.cos(a)), window_dark, ry=a)
        b.box((0.52, 0.10, 0.15),
              ((r + 0.04) * math.sin(a), y - 0.74, (r + 0.04) * math.cos(a)),
              trim, ry=a)

    # Large clock faces on the four cardinal sides (y ~17.0).
    for k in (0, 2, 4, 6):
        a = k * math.pi / 4
        cy = 17.0
        r = shaft_radius(cy) + 0.02
        cx, cz = r * math.sin(a), r * math.cos(a)
        # rim and face discs (cylinder axis local +Z after yaw rotation)
        for rad, depth, col, off in ((0.99, 0.10, clock_rim, 0.0),
                                     (0.87, 0.12, clock_face, 0.01)):
            m = trimesh.creation.cylinder(radius=rad, height=depth, sections=32)
            T = np.eye(4)
            T[:3, :3] = euler_matrix(0, a, 0)
            offv = np.array([math.sin(a), 0, math.cos(a)]) * off
            T[:3, 3] = np.array([cx, cy, cz]) + offv
            m.apply_transform(T)
            b.add_flat(m, col)
        # 12 hour ticks on the face
        for h in range(12):
            ang = 2 * math.pi * h / 12
            # local face plane: x = sin(ang), y = cos(ang); transform yaw a
            lx, ly = math.sin(ang) * 0.69, math.cos(ang) * 0.69
            wx = cx + lx * math.cos(a) + 0.0
            wz = cz - lx * math.sin(a)
            b.box((0.07 if h % 3 else 0.10, 0.17 if h % 3 else 0.24, 0.035),
                  (wx, cy + ly, wz), clock_ink, ry=a, rz=-ang)
        # hands at 10:10-ish
        for ang, length, width in ((math.radians(-58), 0.43, 0.105),
                                   (math.radians(32), 0.64, 0.075)):
            lx, ly = math.sin(ang) * length / 2, math.cos(ang) * length / 2
            wx = cx + lx * math.cos(a)
            wz = cz - lx * math.sin(a)
            b.box((width, length, 0.035), (wx, cy + ly, wz),
                  clock_ink, ry=a, rz=-ang)
        b.ellipsoid((cx + 0.02 * math.sin(a), cy, cz + 0.02 * math.cos(a)),
                    (0.11, 0.11, 0.05), clock_ink, subdiv=1, ry=a)
        # Glazing over the clock face
        m = trimesh.creation.cylinder(radius=0.86, height=0.02, sections=32)
        T = np.eye(4)
        T[:3, :3] = euler_matrix(0, a, 0)
        T[:3, 3] = np.array([cx, cy, cz]) + np.array(
            [math.sin(a), 0, math.cos(a)]) * 0.07
        m.apply_transform(T)
        b.add_flat(m, (215, 235, 225, 70), material="glass")

    # Small portholes near the top of the shaft.
    for k in range(8):
        a = k * math.pi / 4 + math.pi / 8
        y = 20.25
        r = shaft_radius(y) + 0.01
        b.box((0.38, 0.38, 0.10),
              (r * math.sin(a), y, r * math.cos(a)), window_dark, ry=a)
        b.box((0.50, 0.50, 0.07),
              ((r - 0.02) * math.sin(a), y, (r - 0.02) * math.cos(a)),
              trim, ry=a)

    # Orbelled upper capital under the gallery.
    for k in range(20):
        a = 2 * math.pi * k / 20
        r = 3.02
        b.box((0.44, 0.80, 0.55),
              (r * math.sin(a), 21.60, r * math.cos(a)), trim, ry=a)
    b.lathe([(2.74, 21.85), (3.25, 21.85), (3.45, 22.05), (3.55, 22.32),
             (3.88, 22.32), (3.94, 22.46), (3.94, 22.66)],
            40, trim, smooth=False)
    b.disc(3.98, 0.10, (0, 22.70, 0), stone_base, sections=40)
    # Gallery deck fascia ring
    b.lathe([(3.98, 22.42), (4.02, 22.42), (4.02, 22.62), (3.98, 22.62)],
            40, trim, smooth=True)

    # Red gallery railing: posts, ring rails and decorative arched panels.
    rail_r = 3.82
    for k in range(24):
        a = 2 * math.pi * k / 24
        b.box((0.085, 1.28, 0.085),
              (rail_r * math.sin(a), 23.28, rail_r * math.cos(a)), red, ry=a)
    for y, thick in ((23.92, 0.10), (23.55, 0.07), (22.86, 0.07)):
        pts = [(rail_r * math.sin(2 * math.pi * k / 48), y,
                rail_r * math.cos(2 * math.pi * k / 48)) for k in range(49)]
        for p0, p1 in zip(pts, pts[1:]):
            # rail segments as short thin boxes oriented tangentially
            mid = ((p0[0] + p1[0]) / 2, y, (p0[2] + p1[2]) / 2)
            a = math.atan2(p0[0] + p1[0], p0[2] + p1[2])
            length = math.hypot(p1[0] - p0[0], p1[2] - p0[2]) + 0.02
            b.box((length, thick, thick), mid, red, ry=a)
    for k in range(24):
        a = 2 * math.pi * k / 24 + math.pi / 24
        b.box((0.62, 0.30, 0.06),
              (rail_r * math.sin(a), 23.23, rail_r * math.cos(a)),
              red_dark, ry=a)

    # Lantern pedestal, glazed lantern, mullions and copper cupola.
    b.lathe([(1.96, 22.74), (1.90, 23.10), (1.74, 23.30), (1.70, 23.62)],
            32, (196, 204, 194, 255), smooth=True)
    b.lathe([(1.74, 23.30), (1.90, 23.34), (1.90, 23.50), (1.74, 23.54)],
            32, metal)
    # Glass lantern cylinder
    b.lathe([(1.62, 23.58), (1.55, 26.12)], 32, glass, material="glass")
    # Inner beacon lamp and floor
    b.ellipsoid((0, 24.25, 0), (0.38, 0.45, 0.38), lamp, subdiv=1)
    b.disc(1.42, 0.10, (0, 23.66, 0), metal, sections=24)
    # Mullions and horizontal lantern rings
    for k in range(8):
        a = 2 * math.pi * k / 8
        r = 1.62
        b.box((0.11, 2.58, 0.11),
              (r * math.sin(a), 24.86, r * math.cos(a)), metal, ry=a)
    for y, r in ((23.60, 1.66), (26.10, 1.58)):
        pts = [(r * math.sin(2 * math.pi * k / 32), y,
                r * math.cos(2 * math.pi * k / 32)) for k in range(33)]
        for p0, p1 in zip(pts, pts[1:]):
            mid = ((p0[0] + p1[0]) / 2, y, (p0[2] + p1[2]) / 2)
            a = math.atan2(p0[0] + p1[0], p0[2] + p1[2])
            length = math.hypot(p1[0] - p0[0], p1[2] - p0[2]) + 0.02
            b.box((length, 0.13, 0.13), mid, metal, ry=a)

    # Copper roof: wide eave, bell-shaped dome, vent and spire.
    b.lathe([(1.55, 26.10), (2.10, 26.10), (2.16, 26.26), (2.06, 26.42)],
            32, copper_dark, smooth=True)
    b.lathe([(2.04, 26.40), (1.88, 26.68), (1.62, 27.28), (1.28, 27.78),
             (0.88, 28.10), (0.50, 28.26), (0.28, 28.34), (0.28, 28.62)],
            32, copper, smooth=True)
    b.disc(0.30, 0.08, (0, 28.66, 0), copper_dark, sections=20)
    b.cylinder((0, 28.62, 0), (0, 28.95, 0), 0.16, copper_dark, sections=16)
    b.ellipsoid((0, 29.10, 0), (0.23, 0.23, 0.23), copper, subdiv=2)
    b.cylinder((0, 29.28, 0), (0, 30.20, 0), 0.045, metal, sections=10)
    b.ellipsoid((0, 30.20, 0), (0.09, 0.09, 0.09), copper_dark, subdiv=1)
    return b


# ----------------------------------------------------------------- lion
def build_lion() -> Builder:
    b = Builder()
    rock = (137, 130, 117, 255)
    rock_dark = (116, 110, 99, 255)
    rock_band = (151, 144, 130, 255)
    step = (166, 159, 145, 255)
    podium = (180, 173, 159, 255)
    podium_hi = (194, 187, 173, 255)
    plaque = (109, 101, 89, 255)
    stone = (190, 183, 168, 255)
    stone_mid = (178, 171, 157, 255)
    stone_dark = (158, 151, 137, 255)
    mane_cols = [(194, 187, 172, 255), (184, 177, 163, 255),
                 (201, 194, 179, 255), (172, 165, 151, 255)]
    ink = (66, 60, 52, 255)
    mouth = (88, 79, 69, 255)

    # Rock bastion foundation rising out of the harbor water (0..4.05 m).
    b.lathe([(4.95, 0.0), (4.72, 2.35), (4.48, 3.85)],
            8, rock_dark, phase=-math.pi / 8, smooth=False)
    b.lathe([(4.48, 3.85), (4.56, 3.88), (4.56, 4.08), (4.38, 4.08)],
            8, rock_band, phase=-math.pi / 8, smooth=False)
    b.disc(4.45, 0.0, (0, 4.08, 0), rock, sections=8, phase=-math.pi / 8)
    # Rock buttress blocks around the bastion.
    for k in range(16):
        a = 2 * math.pi * k / 16 + math.pi / 16
        r = 4.66
        b.box((0.62, 2.55, 0.38),
              (r * math.sin(a), 1.55, r * math.cos(a)), rock, ry=a, rx=0.03)

    # Stepped Nagelfluh podium (4.08..5.65 m).
    b.box((6.15, 0.46, 7.15), (0, 4.31, 0), step)
    b.box((5.45, 0.42, 6.35), (0, 4.75, 0), podium)
    b.box((4.82, 0.40, 5.66), (0, 5.16, 0), podium_hi)
    b.box((4.45, 0.24, 5.25), (0, 5.48, 0), stone_dark)
    # Pedestal shaft with slightly battered faces.
    b.lathe([(2.07, 5.60), (1.90, 9.65)], 4, podium,
            phase=-math.pi / 4, smooth=False)
    # Square-ish shaft: the 4-gon lathe is diamond-oriented; use a box core
    # with chamfer strips to match the real faceted pedestal.
    b.box((3.72, 4.05, 4.55), (0, 7.63, 0), podium)
    for sx in (-1, 1):
        for sz in (-1, 1):
            b.box((0.38, 4.12, 0.38), (sx * 1.67, 7.62, sz * 2.08),
                  podium_hi)
    # Inscription / relief panel on the +Z front face and shallow side panels.
    b.box((2.30, 1.18, 0.10), (0, 7.55, 2.31), podium_hi)
    b.box((2.06, 0.92, 0.14), (0, 7.55, 2.33), plaque)
    for i in range(3):
        b.box((1.62 - i * 0.18, 0.10, 0.16), (0, 7.92 - i * 0.28, 2.36),
              podium_hi)
    # Small carved shield / crest above the panel.
    b.ellipsoid((0, 8.75, 2.36), (0.40, 0.45, 0.10), podium_hi, subdiv=1)
    b.box((0.48, 0.24, 0.10), (0, 9.04, 2.42), podium_hi)
    # Tall shallow recessed panels on the sides.
    for sz in (-1, 1):
        b.box((0.08, 2.6, 2.55), (0, 7.5, 0), podium)
        b.ellipsoid((0, 7.5, sz * 2.36), (1.45, 1.2, 0.07),
                    podium_hi, subdiv=1)
    # Pedestal cornice and cap slab.
    b.box((4.38, 0.34, 5.20), (0, 9.86, 0), podium_hi)
    b.box((4.64, 0.24, 5.46), (0, 10.14, 0), stone_dark)
    b.box((4.28, 0.34, 5.10), (0, 10.42, 0), podium_hi)
    b.box((4.10, 0.12, 4.92), (0, 10.66, 0), stone_dark)
    # Optional corbels under the cornice.
    for sx in (-1.0, -0.5, 0.0, 0.5, 1.0):
        for sz in (-1, 1):
            b.box((0.42, 0.32, 0.30), (sx * 1.85, 9.67, sz * 2.31),
                  podium_hi)

    L = 10.73  # top of pedestal slab -> lion stands here

    # Hindquarters, haunches, torso and chest.
    b.ellipsoid((0, L + 1.05, -0.78), (1.06, 1.26, 1.30), stone, subdiv=2)
    for side in (-1, 1):
        b.ellipsoid((side * 0.86, L + 0.95, -0.42),
                    (0.55, 1.02, 1.18), stone_mid, subdiv=2,
                    rx=-0.12, ry=side * 0.05)
        # folded hind leg and rear paw
        b.ellipsoid((side * 0.96, L + 0.93, 0.18),
                    (0.43, 0.62, 0.72), stone, subdiv=2, rx=0.55)
        b.ellipsoid((side * 0.95, L + 0.23, 0.34),
                    (0.36, 0.22, 0.68), stone, subdiv=1)
        for toe in (-0.20, 0.0, 0.20):
            b.ellipsoid((side * 0.95 + toe, L + 0.20, 0.92),
                        (0.12, 0.14, 0.16), stone_mid, subdiv=1)
    # Rising torso, chest and shoulders.
    b.ellipsoid((0, L + 2.36, -0.10), (0.92, 1.48, 1.04), stone, subdiv=2,
                rx=0.16)
    b.ellipsoid((0, L + 2.86, 0.48), (0.98, 1.04, 0.84), stone, subdiv=2)
    for side in (-1, 1):
        b.ellipsoid((side * 0.78, L + 2.62, 0.50),
                    (0.46, 0.78, 0.64), stone_mid, subdiv=1)
    # Front legs: upper/lower segments and paws with toes.
    for side in (-1, 1):
        b.ellipsoid((side * 0.80, L + 2.35, 0.58),
                    (0.35, 0.55, 0.42), stone, subdiv=1)
        b.cylinder((side * 0.64, L + 2.42, 0.62),
                   (side * 0.57, L + 1.28, 0.93), 0.29, stone, sections=16)
        b.ellipsoid((side * 0.57, L + 1.28, 0.93),
                    (0.30, 0.36, 0.34), stone, subdiv=1)
        b.cylinder((side * 0.57, L + 1.30, 0.93),
                   (side * 0.54, L + 0.46, 1.04), 0.24, stone_mid, sections=16)
        b.ellipsoid((side * 0.55, L + 0.38, 1.18),
                    (0.36, 0.22, 0.54), stone, subdiv=1)
        for toe in (-0.22, 0.0, 0.22):
            b.ellipsoid((side * 0.55 + toe, L + 0.22, 1.58),
                        (0.14, 0.15, 0.19), stone_mid, subdiv=1)
    # Tail curling from the right haunch forward along the slab.
    tail_pts = [
        (0.98, L + 0.72, -1.55, 0.17),
        (1.22, L + 0.48, -1.22, 0.16),
        (1.36, L + 0.36, -0.62, 0.15),
        (1.38, L + 0.30, 0.02, 0.14),
        (1.28, L + 0.26, 0.60, 0.13),
        (1.05, L + 0.22, 1.02, 0.12),
    ]
    for (x0, y0, z0, r0), (x1, y1, z1, r1) in zip(tail_pts, tail_pts[1:]):
        b.cylinder((x0, y0, z0), (x1, y1, z1), (r0 + r1) / 2, stone_mid,
                   sections=12)
        b.ellipsoid((x1, y1, z1), (r1, r1, r1), stone_mid, subdiv=1)
    b.ellipsoid((0.93, L + 0.30, 1.16), (0.20, 0.24, 0.34), stone_dark,
                subdiv=1, rx=-0.5)

    # Head core, muzzle, open mouth, nose, eyes and ears.
    hy = L + 5.30
    b.ellipsoid((0, hy, 0.62), (0.72, 0.76, 0.82), stone, subdiv=2)
    b.ellipsoid((0, hy - 0.34, 1.34), (0.50, 0.42, 0.52), stone, subdiv=1)
    b.ellipsoid((0, hy - 0.66, 1.30), (0.35, 0.19, 0.42), stone_mid,
                subdiv=1, rx=0.15)
    b.ellipsoid((0, hy - 0.48, 1.25), (0.28, 0.20, 0.24), mouth, subdiv=1)
    b.ellipsoid((0, hy - 0.14, 1.76), (0.22, 0.16, 0.16), ink, subdiv=1)
    b.ellipsoid((0, hy - 0.62, 1.66), (0.17, 0.09, 0.10), ink, subdiv=1)
    for side in (-1, 1):
        # brow ridge, eye, cheek and ear
        b.ellipsoid((side * 0.32, hy + 0.25, 1.23),
                    (0.27, 0.15, 0.22), stone_mid, subdiv=1, rz=side * 0.18)
        b.ellipsoid((side * 0.27, hy + 0.06, 1.34),
                    (0.10, 0.075, 0.08), ink, subdiv=1)
        b.ellipsoid((side * 0.44, hy - 0.30, 1.12),
                    (0.28, 0.34, 0.36), stone_mid, subdiv=1)
        # whisker pads
        for wz, wy in ((1.58, -0.36), (1.64, -0.48), (1.55, -0.52)):
            b.ellipsoid((side * 0.20, hy + wy, wz),
                        (0.11, 0.09, 0.10), stone_mid, subdiv=1)
        # ears (rounded, slightly pointed)
        b.ellipsoid((side * 0.48, hy + 0.82, 0.42),
                    (0.19, 0.26, 0.15), stone, subdiv=1,
                    rz=side * -0.18, rx=-0.2)
        b.ellipsoid((side * 0.48, hy + 0.80, 0.48),
                    (0.11, 0.16, 0.08), stone_dark, subdiv=1)

    # Massive mane mass behind and around the head.
    b.ellipsoid((0, L + 5.02, 0.16), (1.18, 1.30, 1.02), stone_mid, subdiv=2)
    b.ellipsoid((0, L + 4.08, 0.72), (1.06, 1.24, 0.62), stone_mid, subdiv=1)
    for side in (-1, 1):
        b.ellipsoid((side * 0.90, L + 4.78, 0.40),
                    (0.47, 0.98, 0.78), stone_mid, subdiv=1)
        b.ellipsoid((side * 0.76, L + 3.65, 0.72),
                    (0.48, 0.85, 0.48), stone_mid, subdiv=1)

    # Layered carved mane locks: rings around the face and cascading down
    # the chest. Alternating tones and outward tilts give a carved, wavy look.
    def lock(center, size, rot, col):
        b.ellipsoid(center, size, col, subdiv=1,
                    rx=rot[0], ry=rot[1], rz=rot[2])

    # crown locks above the forehead
    for i in range(5):
        t = (i / 4) * 2 - 1
        a = t * 1.05
        cx = math.sin(a) * 0.78
        cz = 0.30 + math.cos(a) * 0.28
        cy = hy + 0.88 - abs(t) * 0.12
        lock((cx, cy, cz), (0.24, 0.46 + 0.12 * (1 - abs(t)), 0.23),
             (-0.28, 0, -a * 0.75), mane_cols[i % 4])
    # side mane cascades (three rows each side)
    for side in (-1, 1):
        for row in range(3):
            y = hy - 0.15 - row * 0.62
            spread = 0.92 - row * 0.06
            for j in range(3):
                z = 0.94 - j * 0.36 - row * 0.03
                x = side * (spread - j * 0.10)
                col = mane_cols[(row + j + (0 if side > 0 else 1)) % 4]
                lock((x, y, z), (0.24, 0.48, 0.25),
                     (0.28, side * (0.25 + j * 0.12), side * -0.42),
                     col)
    # chest mane: overlapping rows descending the front
    for row in range(4):
        y = L + 4.15 - row * 0.62
        width = 0.92 - row * 0.06
        count = 4 if row < 3 else 3
        for j in range(count):
            t = (j / (count - 1)) * 2 - 1 if count > 1 else 0
            x = t * width
            z = 1.06 - abs(t) * 0.28 + row * 0.015
            col = mane_cols[(row + j) % 4]
            lock((x, y + 0.08 * math.cos(t * 2), z),
                 (0.25, 0.50 + 0.08 * (1 - abs(t)), 0.25),
                 (0.35, 0, -t * 0.35), col)
    # forehead fringe above the eyes
    for side in (-1, 1):
        for j in range(2):
            x = side * (0.20 + j * 0.30)
            lock((x, hy + 0.62 - j * 0.05, 1.10 - j * 0.15),
                 (0.18, 0.32, 0.20), (0.45, 0, side * 0.35),
                 mane_cols[j % 4])
    # cheek tufts
    for side in (-1, 1):
        for j in range(2):
            lock((side * (0.72 + j * 0.04), hy - 0.38 - j * 0.32, 0.92 - j * 0.14),
                 (0.20, 0.36, 0.22), (0.2, side * 0.3, side * -0.6),
                 mane_cols[(j + 1) % 4])
    return b


# ------------------------------------------------------------------ export
def validate_glb(path: Path, name: str, max_bytes=1_500_000,
                 max_tris=20_000) -> dict:
    raw = path.read_bytes()
    magic, version, total = struct.unpack_from("<4sII", raw, 0)
    assert magic == b"glTF" and version == 2 and total == len(raw), "bad GLB header"
    off = 12
    doc = None
    while off < len(raw):
        n, typ = struct.unpack_from("<I4s", raw, off)
        off += 8
        chunk = raw[off:off + n]
        off += n
        if typ == b"JSON":
            doc = json.loads(chunk.decode().rstrip("\x00 "))
    assert doc is not None
    loaded = trimesh.load(path, force="scene")
    meshes = [g for g in loaded.geometry.values() if isinstance(g, trimesh.Trimesh)]
    triangles = sum(len(g.faces) for g in meshes)
    vertices = np.vstack([g.vertices for g in meshes])
    mins, maxs = vertices.min(0), vertices.max(0)
    assert np.isfinite(vertices).all(), "NaN geometry"
    assert abs(mins[1]) < 1e-4, f"lowest Y is {mins[1]}"
    assert len(meshes) >= 1
    assert triangles <= max_tris, f"{triangles} triangles > {max_tris}"
    assert len(raw) <= max_bytes, f"{len(raw)} bytes > {max_bytes}"
    # identity transforms, materials + NORMAL, no external URIs/extensions/etc.
    for node in doc.get("nodes", []):
        assert not node.get("translation"), node
        assert not node.get("rotation"), node
        assert not node.get("scale"), node
        assert not node.get("matrix"), node
        assert "mesh" in node
    assert not doc.get("textures") and not doc.get("images")
    assert not doc.get("cameras") and not doc.get("animations")
    assert not doc.get("extensionsUsed") and not doc.get("extensionsRequired")
    assert not doc.get("buffers", [])[0].get("uri")
    for mesh in doc.get("meshes", []):
        for prim in mesh["primitives"]:
            assert "material" in prim and "NORMAL" in prim["attributes"], prim
            assert "uri" not in prim.get("attributes", {})
    # outward winding: face normals vs mesh centroid-ish upward for volume
    for mat in doc.get("materials", []):
        if "glass" in mat.get("name", "").lower():
            assert mat.get("alphaMode") == "BLEND"
            assert mat.get("doubleSided") is True
    return {
        "name": name,
        "bytes": len(raw),
        "nodes": len(doc.get("nodes", [])),
        "meshes": len(doc.get("meshes", [])),
        "primitives": sum(len(m["primitives"]) for m in doc.get("meshes", [])),
        "triangles": triangles,
        "bounds_min": [round(float(x), 3) for x in mins],
        "bounds_max": [round(float(x), 3) for x in maxs],
        "materials": [m.get("name") for m in doc.get("materials", [])],
    }


def write_preview(scene: trimesh.Scene, out: Path, title: str) -> None:
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    from mpl_toolkits.mplot3d.art3d import Poly3DCollection

    all_v = np.vstack([m.vertices for m in scene.geometry.values()])
    mins, maxs = all_v.min(0), all_v.max(0)
    center = (mins + maxs) / 2
    span = max(maxs - mins)
    fig = plt.figure(figsize=(11, 12), dpi=120)
    ax = fig.add_subplot(111, projection="3d")
    for m in scene.geometry.values():
        faces = m.faces
        poly = m.vertices[faces]
        vc = np.asarray(m.visual.vertex_colors, dtype=float)
        if vc.ndim == 2 and len(vc) == len(m.vertices):
            fc = vc[faces].mean(axis=1) / 255.0
            # exported vertex colors are linear; approximate sRGB for preview
            fc = np.clip(fc, 0, 1) ** (1 / 2.2)
        else:
            fc = np.tile([0.7, 0.7, 0.7], (len(faces), 1))
        ax.add_collection3d(Poly3DCollection(
            poly, facecolors=fc, edgecolors="none", linewidths=0))
    lim = span / 2
    ax.set_xlim(center[0] - lim, center[0] + lim)
    ax.set_ylim(center[1] - lim, center[1] + lim)
    ax.set_zlim(center[2] - lim, center[2] + lim)
    ax.set_box_aspect((1, 1, 1))
    ax.view_init(elev=10, azim=62)
    ax.set_axis_off()
    fig.patch.set_facecolor("#dce3e5")
    ax.set_facecolor("#dce3e5")
    ax.set_title(title, weight="bold")
    plt.tight_layout()
    out.parent.mkdir(parents=True, exist_ok=True)
    fig.savefig(out, bbox_inches="tight")
    plt.close(fig)


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--preview-dir", default="")
    args = ap.parse_args()
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    pdir = Path(args.preview_dir) if args.preview_dir else None

    jobs = [
        ("harbor_lighthouse", "HARBOR LIGHTHOUSE", build_lighthouse, 30_000),
        ("lion_monument", "LION MONUMENT", build_lion, 20_000),
    ]
    results = []
    for name, title, fn, max_tris in jobs:
        builder = fn()
        scene = builder.finish_scene()
        path = OUT_DIR / f"{name}.glb"
        scene.export(path, file_type="glb")
        info = validate_glb(path, name, max_tris=max_tris)
        results.append(info)
        print(json.dumps(info, indent=1))
        if pdir:
            write_preview(scene, pdir / f"{name}_preview.png", title)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
