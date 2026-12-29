"""Minimal GLB read/write and interleaved-accessor helpers for the player
avatar build (stdlib + numpy; no Blender or glTF tooling required)."""
from __future__ import annotations

import json
import struct
from pathlib import Path

import numpy as np

COMP = {5120: np.int8, 5121: np.uint8, 5122: np.int16, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}
NCOMP = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4, "MAT2": 4, "MAT3": 9, "MAT4": 16}


def read_glb(path: Path):
    raw = path.read_bytes()
    magic, version, total = struct.unpack_from("<4sII", raw, 0)
    assert magic == b"glTF" and version == 2, "not a GLB v2 file"
    off = 12
    doc = None
    blob = None
    while off < total:
        clen, ctype = struct.unpack_from("<II", raw, off)
        off += 8
        data = raw[off:off + clen]
        off += clen
        if ctype == 0x4E4F534A:
            doc = json.loads(data)
        elif ctype == 0x004E4942:
            blob = data
    assert doc is not None and blob is not None
    return doc, blob


def write_glb(path: Path, doc, blob: bytes):
    jb = json.dumps(doc, separators=(",", ":")).encode("utf-8")
    jb += b" " * ((4 - len(jb) % 4) % 4)
    bb = blob + b"\x00" * ((4 - len(blob) % 4) % 4)
    total = 12 + 8 + len(jb) + 8 + len(bb)
    with open(path, "wb") as f:
        f.write(struct.pack("<4sII", b"glTF", 2, total))
        f.write(struct.pack("<II", len(jb), 0x4E4F534A))
        f.write(jb)
        f.write(struct.pack("<II", len(bb), 0x004E4942))
        f.write(bb)


def read_accessor(doc, blob, idx):
    a = doc["accessors"][idx]
    bv = doc["bufferViews"][a["bufferView"]]
    n = NCOMP[a["type"]]
    dt = np.dtype(COMP[a["componentType"]])
    start = bv.get("byteOffset", 0) + a.get("byteOffset", 0)
    stride = bv.get("byteStride", 0) or dt.itemsize * n
    out = np.zeros((a["count"], n), dtype=np.float64)
    for i in range(a["count"]):
        out[i] = np.frombuffer(blob, dtype=dt, count=n, offset=start + i * stride)
    if a.get("normalized"):
        out /= {5121: 255.0, 5123: 65535.0, 5120: 127.0, 5122: 32767.0}[a["componentType"]]
    return out


def write_modified_glb(doc, blob, out_path, pos, nrm, prim_idx, atlas_jpeg):
    j = json.loads(json.dumps(doc))
    buf = bytearray(blob)
    # patch interleaved POSITION and NORMAL in bufferView 6 (byteStride 52)
    bv = j["bufferViews"][j["accessors"][prim_idx["POSITION"]]["bufferView"]]
    stride = bv["byteStride"]
    pos_off = bv.get("byteOffset", 0) + j["accessors"][prim_idx["POSITION"]].get("byteOffset", 0)
    nrm_off = bv.get("byteOffset", 0) + j["accessors"][prim_idx["NORMAL"]].get("byteOffset", 0)
    for i in range(len(pos)):
        struct.pack_into("<3f", buf, pos_off + i * stride, *pos[i].astype(np.float32))
        struct.pack_into("<3f", buf, nrm_off + i * stride, *nrm[i].astype(np.float32))
    # accessor bounds
    a = j["accessors"][prim_idx["POSITION"]]
    a["min"] = [float(v) for v in pos.min(axis=0)]
    a["max"] = [float(v) for v in pos.max(axis=0)]
    # append new basecolor image
    while len(buf) % 4:
        buf.append(0)
    offset = len(buf)
    buf.extend(atlas_jpeg)
    bvid = len(j["bufferViews"])
    j["bufferViews"].append({"buffer": 0, "byteOffset": offset, "byteLength": len(atlas_jpeg)})
    # baseColor is texture 0 -> image 1 (rig_basecolor)
    tex_idx = j["materials"][0]["pbrMetallicRoughness"]["baseColorTexture"]["index"]
    img_idx = j["textures"][tex_idx]["source"]
    j["images"][img_idx]["bufferView"] = bvid
    j["images"][img_idx]["mimeType"] = "image/jpeg"
    j["images"][img_idx].pop("uri", None)
    j["buffers"][0]["byteLength"] = len(buf)
    # provenance extras
    for node in j["nodes"]:
        if node.get("name") == "Armature":
            ex = node.setdefault("extras", {})
            ex["player_avatar"] = "derived from Grab3D CC0 man_tshirt.glb; broader athletic build, broader face, fuller hair and beard; reference photos used only as visual guidance"
            ex["base_model"] = "man_tshirt.glb (CC0-1.0, Grab3D)"
    out_path.parent.mkdir(parents=True, exist_ok=True)
    write_glb(out_path, j, bytes(buf))
