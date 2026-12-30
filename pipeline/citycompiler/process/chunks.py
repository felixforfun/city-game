"""A1.12 chunk export and manifest: per-chunk GLBs, props, size report, licence.

Geometry sources:
- roads: work/roads/meshes.npz + index.json (global verts/tris, per-mesh
  i0/nverts and triangle counts). Triangles are assigned to chunks by their
  centroid (verts duplicated at chunk borders is fine; the engine renders
  whole chunks). Road kinds map to the conventions mesh names.
- buildings: work/buildings/{buildings.npz,index.json} (LoD2) and
  buildings_osm.npz + index_osm.json. Each entry carries l0 {i0, it0,
  nverts, ntris} and l2 {i0, it2, nverts, ntris} slices. l0 triangles are
  split by surface kind (wall vs roof; normal-sign fallback); l2 prisms ship
  as mesh `walls` with recomputed flat normals and no UVs.
- landmark-replaced buildings (bid null) are skipped: the engine builds
  them from the landmark kit.
- buildings whose footprint spans more than one chunk go to build/large/
  (b_<bid>_l{0,2}.glb) and are excluded from chunk GLBs.

Per chunk: l0.glb (l0 geometry + roads), l1.glb (same content — the
surrounding tier differs only in shader), l2.glb (prisms), props.json
({"instances": {catalog: [[x, y, z, headingDeg, scale, variant?], ...]}}), meta.json
(as written by the pois stage; landmark key renamed to landmarkAnchors).

build/manifest.json per the 02-conventions shape, build/LICENSE-DATA.txt
(ODbL notice + city source licences), and work/chunks/size.json. If
`gltf-transform` is on PATH, GLBs are optimized (meshopt); otherwise a
warning is printed (card A1.12).
"""

from __future__ import annotations

import json
import math
import shutil
import subprocess
from datetime import date
from pathlib import Path

import numpy as np
from pygltflib import (GLTF2, Accessor, Attributes, Buffer, BufferView,
                       Mesh, Node, Primitive, Scene)
from shapely import wkt as shp_wkt

MESH_KIND = {"road": "roads", "sidewalk": "sidewalks", "plaza": "plazas",
             "road_marking": "road_markings",
             "bridge_deck": "bridges", "railing": "bridges", "rail": "rail",
             "platform": "plazas", "pier": "piers"}


def _flat_normals(verts: np.ndarray, tris: np.ndarray) -> np.ndarray:
    """Per-vertex normals accumulated from face normals."""
    n = np.zeros_like(verts)
    v0, v1, v2 = (verts[tris[:, i]] for i in range(3))
    fn = np.cross(v1 - v0, v2 - v0)
    norm = np.linalg.norm(fn, axis=1, keepdims=True)
    fn = fn / np.where(norm < 1e-12, 1.0, norm)
    for i in range(3):
        np.add.at(n, tris[:, i], fn)
    length = np.linalg.norm(n, axis=1, keepdims=True)
    return n / np.where(length < 1e-12, 1.0, length)


class _Glb:
    """Minimal GLB writer with the 02-conventions attribute set."""

    def __init__(self) -> None:
        self.gltf = GLTF2(scene=0, scenes=[Scene(nodes=[])], nodes=[],
                          meshes=[], accessors=[])
        self.buf = Buffer(byteLength=0)
        self.bvs: list[BufferView] = []
        self.blobs: list[bytes] = []

    def add(self, data: np.ndarray, target: int) -> int:
        blob = np.ascontiguousarray(data).tobytes()
        pad = (4 - len(blob) % 4) % 4
        self.bvs.append(BufferView(buffer=0, byteLength=len(blob),
                                   byteOffset=self.buf.byteLength,
                                   target=target))
        self.buf.byteLength += len(blob) + pad
        self.blobs.append(blob + b"\x00" * pad)
        return len(self.bvs) - 1

    def acc(self, vi: int, comp: int, typ: str, count: int,
            mn=None, mx=None) -> int:
        a = Accessor(bufferView=vi, componentType=comp, count=count, type=typ)
        if mn is not None:
            a.min = [float(v) for v in mn]
            a.max = [float(v) for v in mx]
        self.gltf.accessors.append(a)
        return len(self.gltf.accessors) - 1

    def mesh(self, name: str, prims: list[dict]) -> None:
        mesh = Mesh(name=name, primitives=[])
        for p in prims:
            verts = np.asarray(p["verts"], np.float32)
            tris = np.asarray(p["tris"], np.uint32)
            attrs: dict[str, int] = {}
            vi = self.add(verts, 34962)
            attrs["POSITION"] = self.acc(vi, 5126, "VEC3", len(verts),
                                         verts.min(axis=0), verts.max(axis=0))
            norm = p.get("norm")
            if norm is None:
                norm = _flat_normals(verts, tris)
            ni = self.add(np.asarray(norm, np.float32), 34962)
            attrs["NORMAL"] = self.acc(ni, 5126, "VEC3", len(verts))
            for key, arr in (("TEXCOORD_0", p.get("uv0")),
                             ("TEXCOORD_1", p.get("uv1"))):
                if arr is not None:
                    ai = self.add(np.asarray(arr, np.float32), 34962)
                    attrs[key] = self.acc(ai, 5126, "VEC2", len(verts))
            if p.get("color") is not None:
                ci = self.add(np.asarray(p["color"], np.float32), 34962)
                attrs["COLOR_0"] = self.acc(ci, 5126, "VEC4", len(verts))
            for key, arr in (("_STYLE", p.get("style")), ("_BID", p.get("bid"))):
                if arr is not None:
                    si = self.add(np.asarray(arr, np.float32), 34962)
                    attrs[key] = self.acc(si, 5126, "SCALAR", len(verts))
            ii = self.add(tris, 34963)
            attrs_idx = self.acc(ii, 5125, "SCALAR", len(tris) * 3)
            extras = {"surface": p["surface"]} if p.get("surface") else None
            mesh.primitives.append(Primitive(attributes=Attributes(**attrs),
                                             indices=attrs_idx, mode=4,
                                             extras=extras))
        self.gltf.meshes.append(mesh)
        self.gltf.nodes.append(Node(mesh=len(self.gltf.meshes) - 1))
        self.gltf.scenes[0].nodes.append(len(self.gltf.nodes) - 1)

    def save(self, path: Path) -> None:
        self.gltf.buffers = [self.buf]
        self.gltf.bufferViews = self.bvs
        self.gltf.set_binary_blob(b"".join(self.blobs))
        self.gltf.save(str(path))


def split_surface_tris(
    tris: np.ndarray,
    kinds: np.ndarray | None,
    normals: np.ndarray,
) -> tuple[np.ndarray, np.ndarray]:
    """Split building triangles into (walls, roofs); drop ground caps.

    Semantic CityGML/OSM surface kinds win when present: LiDAR LoD2 roofs
    are often steep (|ny| < 0.5) and a normal threshold used to drape them
    with the facade window shader. Ground caps (kind 0) sit at the base and
    are never rendered: emitting them as roofs produced overlapping planes
    at street level. Legacy arrays without ``kind0`` fall back to the
    upward-normal heuristic.
    """
    if kinds is not None:
        k = kinds[tris[:, 0]]
        walls = np.abs(k - 1.0) < 0.5
        roofs = np.abs(k - 2.0) < 0.5
        return tris[walls], tris[roofs]
    ny = normals[tris[:, 0], 1]
    return tris[ny <= 0.08], tris[ny > 0.08]


def _remap(verts: np.ndarray, tris_slice: np.ndarray) -> dict:
    """Extract the used verts for triangle rows and rebuild local indices."""
    used, local = np.unique(tris_slice.reshape(-1), return_inverse=True)
    return {"verts": verts[used],
            "tris": local.reshape(-1, 3).astype(np.uint32),
            "used": used}


def _roads_by_chunk(npz, index: list[dict], chunk_of) -> dict:
    """(chunk, mesh-name) -> list of primitive dicts from the road meshes."""
    verts, tris = npz["verts"], npz["tris"]
    out: dict[tuple[str, str], list[dict]] = {}
    t0 = 0
    for m in index:
        name = MESH_KIND.get(m["kind"], "roads")
        rows = tris[t0:t0 + m["tris"]]
        t0 += m["tris"]
        cent = verts[rows].mean(axis=1)
        cells = {}
        for k, (x, _y, z) in enumerate(cent):
            cells.setdefault(chunk_of(x, z), []).append(rows[k])
        for chunk, tri_rows in cells.items():
            part = _remap(verts, np.asarray(tri_rows, np.int64))
            if m.get("surface"):
                part["surface"] = m["surface"]
            out.setdefault((chunk, name), []).append(part)
    return out


def _buildings(npz, index: list[dict], chunk_size: float) -> tuple[dict, list]:
    """Per-chunk l0/l2 building prims and the oversize (large) entries.

    The npz stores concatenated per-building blocks whose triangle indices
    are absolute (into the full array), so all per-vertex arrays stay full
    and the remap picks the used verts.
    """
    verts_all = npz["verts0"]
    norm_all = npz["norm0"]
    tris0_all = npz["tris0"]
    base_all = {k: npz[k] for k in ("uv0", "uv1", "color0", "style0", "bid0")}
    kind_all = npz["kind0"] if "kind0" in npz.files else None
    verts2_all = npz["verts2"]
    tris2_all = npz["tris2"]
    base2_all = {k: npz[k] for k in ("color2", "style2", "bid2")}
    per_chunk: dict[str, dict] = {}
    large: list[dict] = []

    for e in index:
        if e.get("bid") is None or "l0" not in e:
            continue
        l0, l2 = e["l0"], e["l2"]
        # NpzFile decompresses an array on every __getitem__, so read the
        # shared triangle pools once instead of once per building.
        tris0 = tris0_all[l0["it0"]:l0["it0"] + l0["ntris"]].astype(np.int64)
        wall_tris, roof_tris = split_surface_tris(
            tris0, kind_all, norm_all)
        tris2 = tris2_all[l2["it2"]:l2["it2"] + l2["ntris"]].astype(np.int64)

        poly = shp_wkt.loads(e["footprint"])
        minx, minz, maxx, maxz = poly.bounds
        spans = (int(maxx // chunk_size) != int(minx // chunk_size)
                 or int(maxz // chunk_size) != int(minz // chunk_size))
        if spans:
            l0_parts: dict[str, dict] = {}
            for name, tri_rows in (("walls", wall_tris),
                                   ("roofs", roof_tris)):
                if len(tri_rows) == 0:
                    continue
                part0 = _remap(verts_all, tri_rows)
                used = part0.pop("used")
                part0.update({"norm": norm_all[used],
                              "uv0": base_all["uv0"][used],
                              "uv1": base_all["uv1"][used],
                              "color": base_all["color0"][used],
                              "style": base_all["style0"][used],
                              "bid": base_all["bid0"][used]})
                l0_parts[name] = part0
            part2 = _remap(verts2_all, tris2)
            used2 = part2.pop("used")
            part2.update({"color": base2_all["color2"][used2],
                          "style": base2_all["style2"][used2],
                          "bid": base2_all["bid2"][used2]})
            large.append({"bid": e["bid"], "id": e["id"],
                          "bbox": [minx, minz, maxx, maxz],
                          "l0": l0_parts, "l2": part2})
            continue
        chunk = e["chunk"]
        slot = per_chunk.setdefault(chunk, {})
        for name, tri_rows in (("walls", wall_tris), ("roofs", roof_tris)):
            if len(tri_rows) == 0:
                continue
            part = _remap(verts_all, tri_rows)
            used = part.pop("used")
            part.update({"uv0": base_all["uv0"][used],
                         "uv1": base_all["uv1"][used],
                         "color": base_all["color0"][used],
                         "style": base_all["style0"][used],
                         "bid": base_all["bid0"][used]})
            slot.setdefault(("l0", name), []).append(part)
        part2 = _remap(verts2_all, tris2)
        used2 = part2.pop("used")
        part2.update({"color": base2_all["color2"][used2],
                      "style": base2_all["style2"][used2],
                      "bid": base2_all["bid2"][used2]})
        slot.setdefault(("l2", "walls"), []).append(part2)
    return per_chunk, large


def _version(city_dir: Path) -> str:
    try:
        root = city_dir.parents[1]
        h = subprocess.run(["git", "log", "-1", "--format=%h"], cwd=root,
                           capture_output=True, text=True,
                           timeout=10).stdout.strip()
    except Exception:
        h = ""
    return f"{h}-{date.today().isoformat()}" if h else date.today().isoformat()


def _tier(city, chunk_id: str) -> str:
    """Hero when districts carry no polygons; polygon lookup otherwise."""
    from shapely.geometry import Point

    dpath = city.dir / "districts.json"
    if dpath.is_file():
        data = json.loads(dpath.read_text())
        ix, iz = (int(v) for v in chunk_id[2:].split("_"))
        size = city["frame"]["chunk_size_m"]
        centre = Point((ix + 0.5) * size, (iz + 0.5) * size)
        for d in data.get("districts", []):
            wkt = d.get("polygon")
            if wkt and shp_wkt.loads(wkt).covers(centre):
                return d.get("tier", "hero")
    return "hero"


def large_in_area(large: list[dict], area) -> list[dict]:
    """Multi-chunk buildings whose footprint meets the built area.

    The buildings index covers the whole city; a slice build must not
    ship (or list in the manifest) large entries from chunks outside the
    area. Each entry keeps its frame-space bbox [x0, z0, x1, z1] so the
    engine can stream it by distance instead of collapsing it to (0, 0).
    """
    out = []
    for e in large:
        minx, minz, maxx, maxz = e["bbox"]
        if area.hero.intersects(shp_box_safe(minx, minz, maxx, maxz)):
            out.append(e)
    return out


def run_chunks(city, area, work_dir: Path) -> dict:
    from ..frame import Frame
    from .inputs import load_layers  # noqa: F401  (warms source caches)

    frame = Frame(city["frame"])
    build = work_dir.parent
    chunk_root = build / "chunks"
    chunk_size = frame.chunk_size

    # ---- geometry pools ------------------------------------------------------
    roads_npz = np.load(work_dir / "roads" / "meshes.npz")
    roads_idx = json.loads((work_dir / "roads" / "index.json").read_text())
    road_parts = _roads_by_chunk(roads_npz, roads_idx,
                                 lambda x, z: frame.chunk_of(x, z))
    bld_parts, large = {}, []
    for npz_name, idx_name in (("buildings.npz", "index.json"),
                               ("buildings_osm.npz", "index_osm.json")):
        parts, big = _buildings(np.load(work_dir / "buildings" / npz_name),
                                json.loads((work_dir / "buildings" / idx_name)
                                           .read_text()), chunk_size)
        for chunk, slot in parts.items():
            slot_all = bld_parts.setdefault(chunk, {})
            for key, prims in slot.items():
                slot_all.setdefault(key, []).extend(prims)
        large += big

    props_all = json.loads((work_dir / "props" / "props.json").read_text()) \
        if (work_dir / "props" / "props.json").is_file() else []
    props_by_chunk: dict[str, dict[str, list]] = {}
    for p in props_all:
        inst = props_by_chunk.setdefault(p["chunk"], {}).setdefault(
            p["catalog"], [])
        row = [p["pos"][0], p["pos"][1], p["pos"][2],
               round(p["rot"] * 180.0 / math.pi, 1),
               float(p.get("scale", 1.0))]
        if "variant" in p:
            v = p["variant"]
            row.append(int(v) if isinstance(v, int) and not isinstance(v, bool)
                       else round(float(v), 2))
        if isinstance(p.get("label"), str) and p["label"]:
            if len(row) < 6:
                row.append(0)              # placeholder variant before label
            row.append(p["label"])
        inst.append(row)

    # ---- per-chunk GLBs --------------------------------------------------------
    sizes: dict[str, int] = {}
    chunks_meta: list[dict] = []
    for chunk_dir in sorted(chunk_root.glob("c_*")):
        cid = chunk_dir.name
        if not (chunk_dir / "terrain.bin").is_file():
            continue
        ix, iz = (int(v) for v in cid[2:].split("_"))
        x0, z0, _x1, _z1 = frame.chunk_bounds(ix, iz)
        if not area.hero.buffer(0.01).intersects(shp_box_safe(
                x0, z0, x0 + chunk_size, z0 + chunk_size)):
            continue
        slot = bld_parts.get(cid, {})
        l0 = _Glb()
        for name in ("walls", "roofs", "roads", "road_markings", "sidewalks",
                     "plazas", "bridges", "rail", "piers"):
            prims = slot.get(("l0", name), []) + road_parts.get(
                (cid, name), [])
            if prims:
                l0.mesh(name, prims)
        l0.save(chunk_dir / "l0.glb")
        shutil.copyfile(chunk_dir / "l0.glb", chunk_dir / "l1.glb")
        l2 = _Glb()
        if slot.get(("l2", "walls")):
            l2.mesh("walls", slot[("l2", "walls")])
            l2.save(chunk_dir / "l2.glb")
        else:
            l2.save(chunk_dir / "l2.glb")   # valid empty GLB: no l2 content
        (chunk_dir / "props.json").write_text(json.dumps(
            {"instances": props_by_chunk.get(cid, {})}, indent=1))
        files = {"terrain": f"chunks/{cid}/terrain.bin",
                 "ground": f"chunks/{cid}/ground.png",
                 "l0": f"chunks/{cid}/l0.glb", "l1": f"chunks/{cid}/l1.glb",
                 "l2": f"chunks/{cid}/l2.glb",
                 "props": f"chunks/{cid}/props.json",
                 "meta": f"chunks/{cid}/meta.json"}
        total = sum((build / rel).stat().st_size for rel in files.values())
        sizes[cid] = total
        chunks_meta.append({"id": cid, "ix": ix, "iz": iz,
                            "tier": _tier(city, cid), "district": "",
                            "files": files, "bytes": total})

    _prune_stale_chunks(chunk_root, set(sizes))

    # ---- oversize features into build/large ------------------------------------
    large_entries: list[dict] = []
    for e in large_in_area(large, area):
        out = build / "large"
        out.mkdir(parents=True, exist_ok=True)
        files = {}
        for lod in ("l0", "l2"):
            g = _Glb()
            if lod == "l0":
                for name in ("walls", "roofs"):
                    if e["l0"].get(name):
                        g.mesh(name, [e["l0"][name]])
            else:
                g.mesh("walls", [e[lod]])
            rel = f"large/b_{e['bid']}_{lod}.glb"
            g.save(build / rel)
            files[lod] = rel
        large_entries.append({"id": f"b_{e['bid']}", "bbox": e["bbox"],
                              "files": files})
    _prune_stale_large(
        build, {rel for e in large_entries for rel in e["files"].values()})

    # ---- water meshes (already written by the water stage) ----------------------
    water = []
    bodies = work_dir / "water" / "bodies.json"
    if bodies.is_file():
        for body in json.loads(bodies.read_text()):
            mesh = f"water/{body['id'].replace('/', '_')}.glb"
            if (build / mesh).is_file():
                water.append({"id": body["id"], "level": body["level"],
                              "mesh": mesh})

    manifest = {
        "city": city["id"], "version": _version(city.dir),
        "frame": {"crs": city["frame"]["crs"],
                  "origin": [city["frame"]["origin_e"],
                             city["frame"]["origin_n"]],
                  "h0": city["frame"]["h0"]},
        "chunkSize": chunk_size,
        "chunks": chunks_meta,
        "roadGraph": "roads.graph.json",
        "large": large_entries,
        "water": water,
    }
    # The minimap stage adds its tile block to manifest.json after chunks.
    # Rebuilding chunks must not silently erase those tiles from the engine
    # (installMinimap returns a no-op without the block), so carry over any
    # valid existing minimap descriptor.
    manifest_p = build / "manifest.json"
    if manifest_p.is_file():
        try:
            old = json.loads(manifest_p.read_text())
        except (OSError, ValueError):
            old = {}
        mm = old.get("minimap") if isinstance(old, dict) else None
        if (isinstance(mm, dict) and isinstance(mm.get("tiles"), str)
                and isinstance(mm.get("zooms"), list)
                and isinstance(mm.get("metersPerPixel"), list)):
            manifest["minimap"] = mm
    manifest_p.write_text(json.dumps(manifest, indent=1))
    _licence(city, build)
    _maybe_optimize(build)

    total = sum(sizes.values())
    largest = max(sizes, key=sizes.get) if sizes else None
    qa = {"chunks": len(chunks_meta), "total_bytes": total,
          "largest": {"id": largest,
                      "bytes": sizes.get(largest, 0) if largest else 0},
          "gltf_optimized": shutil.which("gltf-transform") is not None}
    out_qa = work_dir / "chunks"
    out_qa.mkdir(parents=True, exist_ok=True)
    (out_qa / "size.json").write_text(json.dumps(qa, indent=1))
    return qa


def _prune_stale_chunks(chunk_root: Path, keep: set[str]) -> None:
    """Drop chunk directories left behind by earlier builds/areas.

    Stale terrain.bin files outside the current area made QA report false
    seam steps at edges where only one chunk was rebuilt (the old chunk
    carried a different flatten profile).
    """
    if not chunk_root.is_dir():
        return
    for p in chunk_root.glob("c_*"):
        if p.is_dir() and p.name not in keep:
            shutil.rmtree(p)


def _prune_stale_large(build: Path, keep: set[str]) -> None:
    """Drop large-building GLBs left behind by earlier builds/areas."""
    root = build / "large"
    if not root.is_dir():
        return
    for p in root.glob("*.glb"):
        if f"large/{p.name}" not in keep:
            p.unlink()


def shp_box_safe(x0: float, z0: float, x1: float, z1: float):
    from shapely.geometry import box

    return box(x0, z0, x1, z1)


def _licence(city, build: Path) -> None:
    lines = ["Data licences for build/ output", "=============================", ""]
    lines.append("OpenStreetMap-derived data (roads, buildings, water, landuse,")
    lines.append("POIs, props, districts): (c) OpenStreetMap contributors,")
    lines.append("ODbL 1.0 - https://www.openstreetmap.org/copyright")
    lines.append("")
    for name, src in (city.get("sources") or {}).items():
        params = src.get("params", src)
        licence = params.get("licence", "")
        attrib = params.get("attribution", "")
        if licence or attrib:
            lines.append(f"{name}: {attrib} ({licence})" if attrib
                         else f"{name}: {licence}")
    (build / "LICENSE-DATA.txt").write_text("\n".join(lines) + "\n")


def _maybe_optimize(build: Path) -> None:
    exe = shutil.which("gltf-transform")
    if exe is None:
        print("warn: gltf-transform not installed - GLBs left uncompressed")
        return
    for glb in list(build.rglob("*.glb")):
        subprocess.run([exe, "optimize", str(glb), str(glb),
                        "--compress", "meshopt"], check=False,
                       capture_output=True, timeout=120)
