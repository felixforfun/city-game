"""A7.2-thin build loader and place resolver for the spatial check."""

from __future__ import annotations

import json
import math
from pathlib import Path
from typing import Any

import numpy as np
import trimesh
from shapely import wkt
from shapely.geometry import Point

from spatial_graph import RoadGraph


def read_json(path: Path) -> Any:
    return json.loads(path.read_text(encoding="utf-8"))


def city_bounds(config: dict[str, Any], manifest: dict[str, Any]) -> tuple[float, float, float, float]:
    boxes = config.get("boxes") or {}
    box = boxes.get("slice") if isinstance(boxes, dict) else None
    if isinstance(box, dict) and isinstance(box.get("frame_bbox"), list) and len(box["frame_bbox"]) == 4:
        vals = [float(v) for v in box["frame_bbox"]]
        return vals[0], vals[1], vals[2], vals[3]
    size = float(manifest["chunkSize"])
    chunks = manifest.get("chunks") or []
    if not chunks:
        raise ValueError("no boxes and no manifest chunks")
    return (
        min(int(c["ix"]) * size for c in chunks),
        min(int(c["iz"]) * size for c in chunks),
        max((int(c["ix"]) + 1) * size for c in chunks),
        max((int(c["iz"]) + 1) * size for c in chunks),
    )


class CityBuild:
    def __init__(self, base: Path, bounds: tuple[float, float, float, float]):
        self.base = base
        self.bounds = bounds
        self.build_dir = base / "build"
        self.manifest = read_json(self.build_dir / "manifest.json")
        self.pois: dict[str, dict[str, Any]] = {}
        self.entrances: dict[str, dict[str, Any]] = {}
        self.osm_places: dict[str, dict[str, Any]] = {}
        self.buildings: list[dict[str, Any]] = []
        self.polygons: list[Any] = []
        self.terrain: dict[tuple[int, int], tuple[dict[str, Any], np.ndarray]] = {}
        self._load_chunks()
        self.landmarks: dict[str, dict[str, Any]] = {}
        landmarks_doc = base / "content" / "landmarks.json"
        if landmarks_doc.is_file():
            data = read_json(landmarks_doc)
            for lm in data.get("landmarks", []) if isinstance(data, dict) else []:
                if isinstance(lm, dict) and isinstance(lm.get("id"), str):
                    self.landmarks[lm["id"]] = lm
        self.water_tris = self._load_water()
        self.road_graph = RoadGraph(self.build_dir / "roads.graph.json", bounds)

    def _load_chunks(self) -> None:
        for chunk in self.manifest.get("chunks", []):
            files = chunk.get("files", {})
            meta_rel = files.get("meta")
            if meta_rel:
                meta_path = self.build_dir / meta_rel
                if meta_path.is_file():
                    meta = read_json(meta_path)
                    for poi in meta.get("pois", []) or []:
                        if not isinstance(poi, dict):
                            continue
                        pos = poi.get("pos")
                        if not valid_pos(pos):
                            continue
                        if isinstance(poi.get("id"), str):
                            self.pois[poi["id"]] = poi
                        osm = poi.get("osm")
                        if isinstance(osm, str) and osm not in self.osm_places:
                            self.osm_places[osm] = {"pos": pos, "source": "poi"}
                    for ent in meta.get("entrances", []) or []:
                        if not isinstance(ent, dict):
                            continue
                        pos = ent.get("pos")
                        if not valid_pos(pos):
                            continue
                        if isinstance(ent.get("id"), str):
                            self.entrances[ent["id"]] = ent
                        osm = ent.get("osm")
                        if isinstance(osm, str) and osm not in self.osm_places:
                            self.osm_places[osm] = {"pos": pos, "source": "entrance"}
                    for bld in meta.get("buildings", []) or []:
                        if not isinstance(bld, dict):
                            continue
                        self.buildings.append(bld)
                        osm = bld.get("id")
                        centroid = bld.get("centroid")
                        if isinstance(osm, str) and valid_pos(centroid) and osm not in self.osm_places:
                            self.osm_places[osm] = {
                                "pos": [centroid[0], self._terrain_or_zero(centroid[0], centroid[1]), centroid[1]],
                                "source": "osm",
                            }
                        footprint = bld.get("footprint")
                        if isinstance(footprint, str) and footprint:
                            try:
                                poly = wkt.loads(footprint)
                                if not poly.is_empty:
                                    self.polygons.append((bld, poly))
                            except Exception:  # noqa: BLE001 - malformed generated WKT
                                pass
            terrain_rel = files.get("terrain")
            meta_terrain = None
            meta_path = self.build_dir / meta_rel if meta_rel else None
            if meta_path and meta_path.is_file():
                meta_terrain = read_json(meta_path).get("terrain")
            if terrain_rel and meta_terrain:
                tpath = self.build_dir / terrain_rel
                if tpath.is_file():
                    n = int(meta_terrain["n"])
                    raw = np.fromfile(tpath, dtype="<u2")
                    if raw.size >= (n + 1) * (n + 1):
                        heights = float(meta_terrain["min"]) + raw[: (n + 1) * (n + 1)].astype(float) * float(meta_terrain["scale"])
                        self.terrain[(int(chunk["ix"]), int(chunk["iz"]))] = (meta_terrain, heights.reshape((n + 1, n + 1)))

    def _terrain_or_zero(self, x: float, z: float) -> float:
        h = self.terrain_height(x, z)
        return 0.0 if h is None else h

    def terrain_height(self, x: float, z: float) -> float | None:
        if not self.terrain:
            return None
        size = float(self.manifest["chunkSize"])
        ix, iz = math.floor(x / size), math.floor(z / size)
        entry = self.terrain.get((ix, iz))
        if entry is None:
            return None
        meta, heights = entry
        step = float(meta["step"])
        n = int(meta["n"])
        x0, z0 = ix * size, iz * size
        fx = (x - x0) / step
        fz = (z - z0) / step
        if fx < 0 or fz < 0 or fx > n or fz > n:
            return None
        i = min(int(fx), n - 1)
        j = min(int(fz), n - 1)
        tx, tz = fx - i, fz - j
        h = heights
        return float(
            h[j, i] * (1 - tx) * (1 - tz) + h[j, i + 1] * tx * (1 - tz)
            + h[j + 1, i] * (1 - tx) * tz + h[j + 1, i + 1] * tx * tz
        )

    def _load_water(self) -> np.ndarray:
        tris: list[np.ndarray] = []
        for entry in self.manifest.get("water", []) or []:
            mesh_rel = entry.get("mesh") if isinstance(entry, dict) else None
            if not mesh_rel:
                continue
            path = self.build_dir / mesh_rel
            if not path.is_file():
                continue
            try:
                mesh = trimesh.load(str(path), force="mesh")
                vertices = np.asarray(mesh.vertices, dtype=float)
                faces = np.asarray(mesh.faces, dtype=int)
                if vertices.ndim == 2 and faces.ndim == 2 and len(faces):
                    t = vertices[faces][:, :, [0, 2]]
                    tris.append(t.astype(float))
            except Exception:  # noqa: BLE001 - unreadable water GLB
                continue
        if not tris:
            return np.zeros((0, 3, 2), dtype=float)
        return np.concatenate(tris, axis=0)

    def in_water(self, x: float, z: float) -> bool:
        if len(self.water_tris) == 0:
            return False
        tri = self.water_tris
        a = tri[:, 0]
        b = tri[:, 1]
        c = tri[:, 2]
        v0 = b - a
        v1 = c - a
        v2 = np.array([x, z], dtype=float) - a
        d00 = (v0 * v0).sum(axis=1)
        d01 = (v0 * v1).sum(axis=1)
        d11 = (v1 * v1).sum(axis=1)
        d20 = (v2 * v0).sum(axis=1)
        d21 = (v2 * v1).sum(axis=1)
        den = d00 * d11 - d01 * d01
        ok = np.abs(den) > 1e-12
        safe = np.where(ok, den, 1.0)
        u = np.where(ok, (d11 * d20 - d01 * d21) / safe, -1.0)
        v = np.where(ok, (d00 * d21 - d01 * d20) / safe, -1.0)
        return bool(np.any(ok & (u >= -1e-9) & (v >= -1e-9) & (u + v <= 1 + 1e-9)))

    def in_building(self, x: float, z: float) -> dict[str, Any] | None:
        point = Point(x, z)
        for bld, poly in self.polygons:
            minx, minz, maxx, maxz = poly.bounds
            if x < minx or x > maxx or z < minz or z > maxz:
                continue
            if poly.contains(point):
                return bld
        return None

    def in_bounds(self, x: float, z: float) -> bool:
        return self.bounds[0] <= x <= self.bounds[2] and self.bounds[1] <= z <= self.bounds[3]

    def resolve_place(self, place: Any) -> dict[str, Any]:
        if not isinstance(place, dict):
            raise ValueError("place must be an object")
        keys = [k for k in ("poi", "osm", "landmark", "entrance", "pos") if k in place]
        if len(keys) != 1:
            raise ValueError(f"place needs exactly one of poi/osm/landmark/entrance/pos (got {keys})")
        kind = keys[0]
        base: dict[str, Any]
        ref_id: str
        if kind == "poi":
            hit = self.pois.get(place["poi"])
            if not hit:
                raise ValueError(f"unknown POI '{place['poi']}'")
            base = {"x": float(hit["pos"][0]), "y": float(hit["pos"][1]), "z": float(hit["pos"][2]), "source": "poi"}
            ref_id = str(place["poi"])
        elif kind == "entrance":
            hit = self.entrances.get(place["entrance"])
            if not hit:
                raise ValueError(f"unknown entrance '{place['entrance']}'")
            base = {"x": float(hit["pos"][0]), "y": float(hit["pos"][1]), "z": float(hit["pos"][2]), "source": "entrance"}
            ref_id = str(place["entrance"])
        elif kind == "osm":
            hit = self.osm_places.get(place["osm"])
            if not hit:
                raise ValueError(f"unknown OSM place '{place['osm']}'")
            base = {"x": float(hit["pos"][0]), "y": float(hit["pos"][1]), "z": float(hit["pos"][2]), "source": hit["source"]}
            ref_id = str(place["osm"])
        elif kind == "landmark":
            lm = self.landmarks.get(place["landmark"])
            if not lm:
                raise ValueError(f"unknown landmark '{place['landmark']}'")
            osm = (lm.get("ref") or {}).get("osm")
            if not osm:
                raise ValueError(f"landmark '{place['landmark']}' has no place reference")
            hit = self.osm_places.get(osm)
            if not hit:
                raise ValueError(f"landmark '{place['landmark']}' reference '{osm}' is not in the build")
            base = {"x": float(hit["pos"][0]), "y": float(hit["pos"][1]), "z": float(hit["pos"][2]), "source": "landmark"}
            ref_id = str(place["landmark"])
        else:
            pos = place.get("pos")
            if not (isinstance(pos, list) and len(pos) == 2 and all(isinstance(v, (int, float)) for v in pos)):
                raise ValueError("place.pos must be [x, z]")
            y = place.get("y")
            if isinstance(y, (int, float)):
                yval = float(y)
            else:
                h = self.terrain_height(float(pos[0]), float(pos[1]))
                if h is None:
                    raise ValueError(f"place at {pos} has no y and no terrain height")
                yval = h
            base = {"x": float(pos[0]), "y": yval, "z": float(pos[1]), "source": "pos"}
            ref_id = "pos"
        offset = place.get("offset") or [0, 0]
        if not (isinstance(offset, list) and len(offset) == 2 and all(isinstance(v, (int, float)) for v in offset)):
            raise ValueError("place.offset must be [dx, dz]")
        x = base["x"] + float(offset[0])
        z = base["z"] + float(offset[1])
        y = float(place["y"]) if isinstance(place.get("y"), (int, float)) else base["y"]
        if place.get("y") is None and kind != "pos":
            h = self.terrain_height(x, z)
            if h is not None:
                y = h
        return {"x": x, "y": y, "z": z, "source": base["source"], "ref": ref_id}


def valid_pos(pos: Any) -> bool:
    return isinstance(pos, (list, tuple)) and len(pos) >= 3 and all(isinstance(v, (int, float)) for v in pos[:3])


