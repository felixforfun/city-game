#!/usr/bin/env python3
"""Build the personalised player avatar (player_me.glb) from the CC0 Grab3D
man_tshirt.glb base. The base file is never modified: the script edits only
the bind-pose geometry, recomputes normals, repaints the head/neck area of the
texture atlas at 2048 px and appends that texture into a fresh GLB.

Usage:
    python3 tools/build_player_avatar.py [source.glb] [output.glb]

Deterministic (fixed masks and hash-based noise); no reference photo pixels
are read or embedded. Helper modules live next to this script (avatar_*.py).
"""
from __future__ import annotations

import io
import sys
from pathlib import Path

import numpy as np
from PIL import Image

from avatar_geometry import build_geometry
from avatar_glb import read_glb, write_modified_glb
from avatar_texture import tex_paint

ROOT = Path(__file__).resolve().parents[1]
SRC = ROOT / "engine/assets/models/characters/man_tshirt.glb"
OUT = ROOT / "engine/assets/models/characters/player_me.glb"


def main():
    src = Path(sys.argv[1]) if len(sys.argv) > 1 else SRC
    out = Path(sys.argv[2]) if len(sys.argv) > 2 else OUT
    doc, blob = read_glb(src)
    prim = doc["meshes"][0]["primitives"][0]
    # original texture
    tex_idx = doc["materials"][0]["pbrMetallicRoughness"]["baseColorTexture"]["index"]
    img_idx = doc["textures"][tex_idx]["source"]
    bv = doc["bufferViews"][doc["images"][img_idx]["bufferView"]]
    img_bytes = blob[bv.get("byteOffset", 0):bv.get("byteOffset", 0) + bv["byteLength"]]
    orig_tex = np.asarray(Image.open(io.BytesIO(img_bytes)).convert("RGB"), dtype=np.float64) / 255.0

    pos, nrm, uv, tri, names, joints, weights, moved = build_geometry(doc, blob)
    atlas = tex_paint(pos, nrm, uv, tri, joints, weights, names, orig_tex)
    bio = io.BytesIO()
    Image.fromarray((atlas * 255 + 0.5).astype(np.uint8)).save(bio, format="JPEG", quality=93, subsampling=1, optimize=True)
    jpeg = bio.getvalue()
    write_modified_glb(doc, blob, out, pos, nrm, prim["attributes"], jpeg)
    print(f"wrote {out} ({out.stat().st_size / 1024:.0f} KB), moved vertices {int(moved.sum())}, atlas JPEG {len(jpeg) / 1024:.0f} KB")
    print("bounds min", np.round(pos.min(axis=0), 3), "max", np.round(pos.max(axis=0), 3))


if __name__ == "__main__":
    main()
