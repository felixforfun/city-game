"""A7.2-thin road graph helpers for the spatial check (pure data, no CLI)."""

from __future__ import annotations

import heapq
import json
import math
from pathlib import Path
from typing import Any

WALK_EXCLUDED = {"construction"}
CAR_EXCLUDED = {
    "footway", "path", "steps", "pedestrian", "cycleway", "construction",
}
BIKE_EXCLUDED = {"construction", "steps"}


def read_json(path: Path) -> Any:
    return json.loads(path.read_text(encoding="utf-8"))


class RoadGraph:
    def __init__(self, path: Path, bounds: tuple[float, float, float, float]):
        self.bounds = bounds
        self.nodes: dict[str, tuple[float, float]] = {}
        self.edges: list[dict[str, Any]] = []
        if path.is_file():
            data = read_json(path)
            raw_nodes = data.get("nodes", {})
            if isinstance(raw_nodes, dict):
                for key, val in raw_nodes.items():
                    if isinstance(val, (list, tuple)) and len(val) >= 2:
                        self.nodes[str(key)] = (float(val[0]), float(val[1]))
            elif isinstance(raw_nodes, list):
                for idx, val in enumerate(raw_nodes):
                    if isinstance(val, (list, tuple)) and len(val) >= 2:
                        self.nodes[str(idx)] = (float(val[0]), float(val[1]))
            raw_edges = data.get("edges", [])
            if isinstance(raw_edges, list):
                for raw in raw_edges:
                    edge = parse_edge(raw, self.nodes)
                    if edge is None:
                        continue
                    pts = edge["points"]
                    if not all(in_box(x, z, bounds) for x, z in pts):
                        continue
                    self.edges.append(edge)
        self._adj: dict[str, dict[str, list[tuple[str, float, dict[str, Any]]]]] = {}

    def allowed(self, edge: dict[str, Any], mode: str) -> bool:
        cls = str(edge.get("class") or "")
        if mode == "on_foot":
            return cls not in WALK_EXCLUDED
        if mode in ("car", "boat"):
            if mode == "boat":
                return False
            car_flag = edge.get("car")
            if isinstance(car_flag, bool):
                return car_flag and cls not in CAR_EXCLUDED
            return cls not in CAR_EXCLUDED
        if mode == "bicycle":
            if cls in BIKE_EXCLUDED:
                return False
            return bool(edge.get("car")) or cls in {
                "cycleway", "footway", "path", "pedestrian", "living_street",
                "residential", "service", "track", "tertiary", "unclassified",
                "secondary", "secondary_link", "pedestrian",
            }
        return False

    def adjacency(self, mode: str) -> dict[str, list[tuple[str, float, dict[str, Any]]]]:
        if mode in self._adj:
            return self._adj[mode]
        adj: dict[str, list[tuple[str, float, dict[str, Any]]]] = {}
        for edge in self.edges:
            if not self.allowed(edge, mode):
                continue
            a, b = edge["a"], edge["b"]
            if a not in self.nodes or b not in self.nodes:
                continue
            length = edge["length"]
            adj.setdefault(a, []).append((b, length, edge))
            adj.setdefault(b, []).append((a, length, edge))
        self._adj[mode] = adj
        return adj

    def nearest(self, mode: str, x: float, z: float) -> tuple[float, str] | None:
        adj = self.adjacency(mode)
        best: tuple[float, str] | None = None
        for node in adj:
            nx, nz = self.nodes[node]
            d = math.hypot(nx - x, nz - z)
            if best is None or d < best[0]:
                best = (d, node)
        return best

    def route(self, mode: str, a: tuple[float, float], b: tuple[float, float], snap_tol: float) -> dict[str, Any]:
        if math.hypot(a[0] - b[0], a[1] - b[1]) < 1.0:
            return {"ok": True, "length": 0.0, "snap": [0.0, 0.0], "graph": 0.0}
        na = self.nearest(mode, *a)
        nb = self.nearest(mode, *b)
        if na is None or nb is None:
            return {"ok": False, "reason": f"no {mode} graph nodes in slice"}
        if na[0] > snap_tol or nb[0] > snap_tol:
            return {
                "ok": False,
                "reason": f"endpoint off {mode} graph (snap {na[0]:.1f} m, {nb[0]:.1f} m > {snap_tol:.0f} m)",
                "snap": [na[0], nb[0]],
            }
        adj = self.adjacency(mode)
        src, dst = na[1], nb[1]
        dist: dict[str, float] = {src: 0.0}
        pq: list[tuple[float, str]] = [(0.0, src)]
        while pq:
            d, u = heapq.heappop(pq)
            if d > dist.get(u, math.inf):
                continue
            if u == dst:
                break
            for v, w, _edge in adj[u]:
                nd = d + w
                if nd < dist.get(v, math.inf):
                    dist[v] = nd
                    heapq.heappush(pq, (nd, v))
        if dst not in dist:
            return {"ok": False, "reason": "no connected route", "snap": [na[0], nb[0]]}
        total = na[0] + dist[dst] + nb[0]
        return {
            "ok": True,
            "length": round(total, 2),
            "snap": [round(na[0], 2), round(nb[0], 2)],
            "graph": round(dist[dst], 2),
        }


def in_box(x: float, z: float, box: tuple[float, float, float, float]) -> bool:
    return box[0] - 0.01 <= x <= box[2] + 0.01 and box[1] - 0.01 <= z <= box[3] + 0.01


def parse_edge(raw: Any, nodes: dict[str, tuple[float, float]]) -> dict[str, Any] | None:
    if isinstance(raw, dict):
        a = str(raw.get("a"))
        b = str(raw.get("b"))
        points = raw.get("points")
        if not (isinstance(points, list) and points):
            if a in nodes and b in nodes:
                points = [list(nodes[a]), list(nodes[b])]
            else:
                return None
        pts = [(float(p[0]), float(p[1])) for p in points if isinstance(p, (list, tuple)) and len(p) >= 2]
        if len(pts) < 2:
            return None
        length = raw.get("length")
        if not isinstance(length, (int, float)):
            length = sum(math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]) for i in range(1, len(pts)))
        return {"a": a, "b": b, "class": raw.get("class"), "car": raw.get("car"), "points": pts, "length": float(length)}
    if isinstance(raw, list) and len(raw) >= 4:
        a, b = str(raw[0]), str(raw[1])
        if a not in nodes or b not in nodes:
            return None
        return {
            "a": a, "b": b, "class": raw[3], "car": raw[6] if len(raw) > 6 else None,
            "points": [list(nodes[a]), list(nodes[b])], "length": float(raw[2]),
        }
    return None


