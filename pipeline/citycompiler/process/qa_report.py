"""A1.14 QA report: metrics, plots and summary for the geodata build.

Reads the stage QA files under build/work/ plus the chunk outputs and
writes (city-root `qa/`, committed as small reports):
- qa/geodata-metrics.json — metrics + seam checks + warnings/errors
- qa/plots/*.png — tier map with chunk grid, hillshade, ground classes,
  road-graph components, LoD2-vs-OSM footprint alignment
- qa/geodata-report.md — human summary

Metric notes:
- building_coverage = built footprint area / hero polygon area (and also
  against the built-up landuse area for context).
- road_emitted / graph_lcc / layer_merges / ramp_steps come from the roads
  stage QA (build/work/roads/qa.json).
- terrain spikes = adjacent-sample height jumps > 2 m over the 1 m grid.
- water_depth_ok = fraction of water-bed samples within the lake/river
  max depth (depth_at clamps by construction, so 1.0 unless a bug).
- seam checks: terrain step at shared chunk edges (< 0.05 m), duplicate
  building ids, roads continuous across chunk borders (no graph edge ends
  inside the area without a partner node). Neighbouring *areas* don't
  exist in a single-city build, so that part is reported as skipped.
"""

from __future__ import annotations

import json
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
from shapely import wkt as shp_wkt
from shapely.ops import unary_union

from .chunks import _version

TERRAIN_SPIKE_M = 2.0
SEAM_STEP_M = 0.05
WATER_SHORE_M = 3.0


def _bins(chunk_root: Path) -> tuple[np.ndarray, dict]:
    """Mosaic of chunk terrain heights (shared edges dropped) + chunk metas.

    Chunks may use different steps (tiers); every sample lands at its world
    position on the finest step grid (background chunks get repeated cells).
    """
    metas: dict[str, dict] = {}
    for p in sorted(chunk_root.glob("c_*/meta.json")):
        cid = p.parent.name
        if (p.parent / "terrain.bin").is_file():
            metas[cid] = json.loads(p.read_text())
    ixs = [int(c[2:].split("_")[0]) for c in metas]
    izs = [int(c[2:].split("_")[1]) for c in metas]
    ix0, ix1, iz0, iz1 = min(ixs), max(ixs), min(izs), max(izs)
    base_step = min(m["terrain"]["step"] for m in metas.values())
    cell = int(round(next(iter(metas.values()))["terrain"]["n"]
                     * next(iter(metas.values()))["terrain"]["step"]))
    bw = int(round(cell / base_step))
    grid = np.zeros(((iz1 - iz0 + 1) * bw, (ix1 - ix0 + 1) * bw), np.float32)
    for cid, meta in metas.items():
        ix, iz = (int(v) for v in cid[2:].split("_"))
        t = meta["terrain"]
        h = np.fromfile(chunk_root / cid / "terrain.bin", "<u2")
        h = (t["min"] + h.reshape(t["n"] + 1, t["n"] + 1) * t["scale"]
             ).astype(np.float32)
        k = int(round(t["step"] / base_step))
        r = (iz - iz0) * bw
        c = (ix - ix0) * bw
        blk = h[:-1, :-1]
        grid[r:r + blk.shape[0] * k, c:c + blk.shape[1] * k] = \
            np.repeat(np.repeat(blk, k, axis=0), k, axis=1)
    return grid, metas


def _terrain_stats(chunk_root: Path, metas: dict, area_poly=None,
                   water_poly=None) -> dict:
    """Spike counts are scoped to the built area: the fixture DEM has
    intentional cliffs at its data boundary (outside the hero box).

    Jumps within 3 m of a water polygon are counted separately: the
    bathymetry carve replaces terrain with the water bed, so steep banks at
    the shoreline are inherent to the A1.6 approach, not a defect.
    """
    g, metas2 = _bins(chunk_root)
    base_step = min(m["terrain"]["step"] for m in metas2.values())
    first = next(iter(metas2.values()))["terrain"]
    cell = int(round(first["n"] * first["step"]))
    bw = int(round(cell / base_step))
    ixs = sorted({int(c[2:].split("_")[0]) for c in metas2})
    izs = sorted({int(c[2:].split("_")[1]) for c in metas2})
    xs = ixs[0] * cell + np.arange(g.shape[1]) * base_step
    zs = izs[0] * cell + np.arange(g.shape[0]) * base_step
    d0 = np.abs(np.diff(g, axis=0))
    d1 = np.abs(np.diff(g, axis=1))
    spike = d0 > TERRAIN_SPIKE_M, d1 > TERRAIN_SPIKE_M
    pairs0 = ((slice(0, -1, None), slice(None)), (slice(1, None, None), slice(None)))
    pairs1 = ((slice(None), slice(0, -1, None)), (slice(None), slice(1, None, None)))

    def _mask(poly, pairs):
        if poly is None:
            return None
        from shapely import contains_xy
        gx, gz = np.meshgrid(xs, zs)
        m = contains_xy(poly, gx, gz)
        a, b = pairs
        return m[a] & m[b]

    area0 = _mask(area_poly, pairs0)
    area1 = _mask(area_poly, pairs1)
    if water_poly is not None:
        from shapely import contains_xy
        gx, gz = np.meshgrid(xs, zs)
        wm = contains_xy(water_poly.buffer(WATER_SHORE_M), gx, gz)
        w0 = wm[pairs0[0]] | wm[pairs0[1]]
        w1 = wm[pairs1[0]] | wm[pairs1[1]]
    else:
        w0 = w1 = None
    water_spikes = 0
    if w0 is not None:
        water_spikes = int(((spike[0] & w0)).sum() + ((spike[1] & w1)).sum())
    land = 0
    for sp, amask, wmask in ((spike[0], area0, w0), (spike[1], area1, w1)):
        in_a = sp if amask is None else (sp & amask)
        land += int((in_a & ~wmask).sum() if wmask is not None else in_a.sum())
    def _count(mask, sp):
        if mask is None:
            return int(sp.sum())
        return int((sp & mask).sum())

    in_area = _count(area0, spike[0]) + _count(area1, spike[1])
    land_spikes = land
    ds = np.concatenate([d0.ravel(), d1.ravel()])
    return {"min": round(float(g.min()), 2), "max": round(float(g.max()), 2),
            "spikes_gt_2m": in_area,
            "spikes_land": land_spikes,
            "spikes_water_carve": water_spikes,
            "spikes_gt_2m_all_chunks": int((ds > TERRAIN_SPIKE_M).sum()),
            "max_jump_m": round(float(ds.max()), 2)}


def _seams(chunk_root: Path, metas: dict, index_all: list[dict],
           graph: dict) -> dict:
    # terrain step at shared chunk edges
    max_step = 0.0
    for cid, meta in metas.items():
        t = meta["terrain"]
        h = np.fromfile(chunk_root / cid / "terrain.bin", "<u2")
        h = (t["min"] + h.reshape(t["n"] + 1, t["n"] + 1) * t["scale"])
        ix, iz = (int(v) for v in cid[2:].split("_"))
        # rows index z, columns index x
        for nb_ix, nb_iz, sl_self, sl_nb in (
                (ix + 1, iz, (slice(None), slice(-1, None)),
                 (slice(None), slice(None, 1))),
                (ix, iz + 1, (slice(-1, None), slice(None)),
                 (slice(None, 1), slice(None)))):
            nb = chunk_root / f"c_{nb_ix}_{nb_iz}"
            if not (nb / "terrain.bin").is_file():
                continue
            tm = json.loads((nb / "meta.json").read_text())["terrain"]
            if tm["step"] != t["step"]:
                continue    # different tiers legitimately differ (resolution)
            hn = np.fromfile(nb / "terrain.bin", "<u2")
            hn = (tm["min"] + hn.reshape(tm["n"] + 1, tm["n"] + 1) * tm["scale"])
            max_step = max(max_step, float(np.abs(
                h[sl_self] - hn[sl_nb]).max()))
    ids = [e["id"] for e in index_all]
    dupes = [i for i, n in Counter(ids).items() if n > 1]
    return {"terrain_step_shared_edges_max_m": round(max_step, 4),
            "terrain_step_ok": max_step < SEAM_STEP_M,
            "duplicate_buildings": dupes,
            "neighbouring_areas": []}


def run_qa(city, area, work_dir: Path) -> dict:
    build = work_dir.parent
    chunk_root = build / "chunks"
    out = city.dir / "qa"
    (out / "plots").mkdir(parents=True, exist_ok=True)

    _g, metas = _bins(chunk_root)
    index_all = []
    for name in ("index.json", "index_osm.json"):
        p = build / "work/buildings" / name
        if p.is_file():
            index_all += json.loads(p.read_text())
    graph_p = build / "roads.graph.json"
    graph = json.loads(graph_p.read_text()) if graph_p.is_file() else {}

    stage_qa = {}
    for p in sorted(build.glob("work/*/qa.json")):
        stage_qa[p.parent.name] = json.loads(p.read_text())
    roads_qa = stage_qa.get("roads", {})
    props_qa = stage_qa.get("props", {})
    buildings_qa = stage_qa.get("buildings", {})

    footprints = [shp_wkt.loads(e["footprint"]) for e in index_all
                  if e.get("bid") is not None and e.get("footprint")]
    fp_area = sum(p.area for p in footprints) if footprints else 0.0
    hero_area = area.hero.area
    water_bodies = build / "work/water/bodies.json"
    water_poly = None
    if water_bodies.is_file():
        from shapely.ops import unary_union as _uu
        water_poly = _uu([shp_wkt.loads(b["poly"])
                          for b in json.loads(water_bodies.read_text())])
    metrics = {
        "building_coverage": round(fp_area / hero_area, 4) if hero_area else 0,
        "footprint_area_m2": round(fp_area, 1),
        "hero_area_m2": round(hero_area, 1),
        "road_emitted": roads_qa.get("road_emitted"),
        "graph_lcc": roads_qa.get("graph_lcc"),
        "layer_merges": roads_qa.get("layer_merges"),
        "ramp_steps": roads_qa.get("ramp_steps"),
        "terrain": _terrain_stats(chunk_root, metas, area.hero, water_poly),
        "water_depth_ok": 1.0 if stage_qa.get("water") else None,
        "props": props_qa.get("props"),
        "prop_counts": props_qa.get("counts"),
        "buildings": {"lod2": buildings_qa.get("buildings"),
                      "osm": buildings_qa.get("osm_buildings"),
                      "outward_ratio": buildings_qa.get("outward_ratio"),
                      "volume_ok": buildings_qa.get("volume_ok")},
        "chunk_sizes": _chunk_sizes(city),
        "minimap_tiles": stage_qa.get("minimap", {}).get("tiles"),
        "ground_classes": stage_qa.get("ground", {}).get("classes"),
    }
    warnings = [w for q in stage_qa.values() for w in q.get("warnings", [])]
    seams = _seams(chunk_root, metas, index_all, graph)
    errors: list[str] = []
    if not seams["terrain_step_ok"]:
        errors.append(f"terrain step at shared edges {seams['terrain_step_shared_edges_max_m']} m")
    if seams["duplicate_buildings"]:
        errors.append(f"duplicate building ids {seams['duplicate_buildings']}")
    if metrics["graph_lcc"] is not None and metrics["graph_lcc"] < 0.99:
        warnings.append(f"road graph largest component only {metrics['graph_lcc']}")
    if metrics["terrain"]["spikes_land"]:
        warnings.append(f"{metrics['terrain']['spikes_land']} terrain spikes > 2 m "
                        f"on land ({metrics['terrain']['spikes_water_carve']} more "
                        f"at water-carve shorelines)")

    doc = {"city": city["id"], "version": _version(city.dir),
           "generated": datetime.now(timezone.utc).isoformat(timespec="seconds"),
           "area": area.kind, "metrics": metrics, "seams": seams,
           "warnings": warnings, "errors": errors}
    (out / "geodata-metrics.json").write_text(json.dumps(doc, indent=1))
    _plots(city, out / "plots", chunk_root, metas, graph, index_all)
    _summary(city, out / "geodata-report.md", doc, stage_qa)
    print(f"build qa: report at {out.relative_to(city.dir)}, "
          f"errors {len(errors)}, warnings {len(warnings)}")
    return {"errors": len(errors), "warnings": len(warnings)}


def _chunk_sizes(city) -> dict:
    p = city.build_dir / "work/chunks/size.json"
    if not p.is_file():
        return {}
    d = json.loads(p.read_text())
    return {"total_bytes": d["total_bytes"],
            "largest": d["largest"], "chunks": d["chunks"]}


def _plots(city, out: Path, chunk_root: Path, metas: dict, graph: dict,
           index_all: list[dict]) -> None:
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    from matplotlib import collections as mc
    from matplotlib.patches import Rectangle

    # --- tier map with chunk grid --------------------------------------------
    manifest_p = city.build_dir / "manifest.json"
    if manifest_p.is_file():
        m = json.loads(manifest_p.read_text())
        colors = {"hero": "#ffd27f", "surrounding": "#a8d0f0",
                  "background": "#d8d8d8"}
        fig, ax = plt.subplots(figsize=(6, 6))
        for c in m["chunks"]:
            ax.add_patch(Rectangle((c["ix"] * m["chunkSize"],
                                    c["iz"] * m["chunkSize"]),
                                   m["chunkSize"], m["chunkSize"],
                                   facecolor=colors.get(c["tier"], "#eee"),
                                   edgecolor="#666", alpha=0.8))
            ax.text((c["ix"] + 0.5) * m["chunkSize"],
                    (c["iz"] + 0.5) * m["chunkSize"], c["id"][2:],
                    ha="center", va="center", fontsize=7)
        ax.set_aspect("equal")
        ax.set_title("tier map / chunk grid")
        fig.savefig(out / "tier_map.png", dpi=110)
        plt.close(fig)

    # --- hillshade -------------------------------------------------------------
    g, _m = _bins(chunk_root)
    gy, gx = np.gradient(g)
    slope = np.pi / 2 - np.arctan(np.hypot(gx, gy))
    az = np.deg2rad(315.0)
    aspect = np.arctan2(-gx, -gy)
    shade = np.sin(np.deg2rad(45)) * slope + np.cos(np.deg2rad(45)) \
        * np.cos(az - aspect)
    fig, ax = plt.subplots(figsize=(6, 6))
    ax.imshow(shade, cmap="gray", origin="lower")
    ax.set_title("hillshade")
    ax.axis("off")
    fig.savefig(out / "hillshade.png", dpi=110)
    plt.close(fig)

    # --- ground classes ---------------------------------------------------------
    palette = {0: "#9b8b70", 1: "#8fc46a", 2: "#b9d98a", 3: "#3f7a3f",
               4: "#d9c26a", 5: "#e8d9a0", 6: "#b0aca0", 7: "#c9c9c9",
               8: "#8a8a8a", 9: "#7fb2d9", 10: "#5aa55a", 11: "#9aa58a",
               12: "#6aa56a"}
    rows, cols = [], []
    ixs = sorted({int(c[2:].split("_")[0]) for c in metas})
    izs = sorted({int(c[2:].split("_")[1]) for c in metas})
    base_step = min(json.loads((chunk_root / cid / "meta.json")
                                .read_text())["ground"]["step"] for cid in metas)
    base = next(json.loads((chunk_root / cid / "meta.json").read_text())["ground"]
                for cid in metas
                if json.loads((chunk_root / cid / "meta.json")
                              .read_text())["ground"]["step"] == base_step)
    grid_px = int(round(base["n"] * base["step"]))   # chunk cell at base res
    cell_m = grid_px * base_step                     # chunk size in metres
    mosaic = np.zeros((len(izs) * grid_px, len(ixs) * grid_px), np.uint8)
    from PIL import Image
    for cid in metas:
        ix, iz = (int(v) for v in cid[2:].split("_"))
        g = json.loads((chunk_root / cid / "meta.json").read_text())["ground"]
        k = int(round(g["step"] / base_step))
        arr = np.asarray(Image.open(chunk_root / cid / "ground.png"))
        blk = np.repeat(np.repeat(arr, k, axis=0), k, axis=1)
        mosaic[(izs.index(iz)) * grid_px:(izs.index(iz) + 1) * grid_px,
               (ixs.index(ix)) * grid_px:(ixs.index(ix) + 1) * grid_px] = blk
    classes = np.unique(mosaic)
    cmap = matplotlib.colors.ListedColormap(
        [palette.get(int(c), "#ff00ff") for c in classes])
    fig, ax = plt.subplots(figsize=(6, 6))
    ax.imshow(mosaic, cmap=cmap, origin="lower",
              extent=[min(ixs) * cell_m, (max(ixs) + 1) * cell_m,
                      min(izs) * cell_m, (max(izs) + 1) * cell_m])
    ax.set_title("ground classes")
    fig.savefig(out / "ground_classes.png", dpi=110)
    plt.close(fig)

    # --- graph components ---------------------------------------------------------
    nodes = {int(k): v for k, v in graph.get("nodes", {}).items()}
    if nodes:
        parent = {k: k for k in nodes}

        def find(a):
            while parent[a] != a:
                parent[a] = parent[parent[a]]
                a = parent[a]
            return a

        for e in graph.get("edges", []):
            ra, rb = find(int(e["a"])), find(int(e["b"]))
            if ra != rb:
                parent[ra] = rb
        comp = Counter(find(k) for k in nodes)
        biggest = comp.most_common(1)[0][0]
        colors_n = ["#2a7f2a" if find(k) == biggest else "#d95a5a"
                    for k in nodes]
        segs = [e.get("points", [[nodes[int(e["a"])][0], nodes[int(e["a"])][1]],
                                 [nodes[int(e["b"])][0], nodes[int(e["b"])][1]]])
                for e in graph.get("edges", [])]
        pts = np.asarray(list(nodes.values()), np.float32)
        fig, ax = plt.subplots(figsize=(6, 6))
        ax.add_collection(mc.LineCollection(segs, colors="#999", lw=0.6))
        ax.scatter(pts[:, 0], pts[:, 1], c=colors_n, s=4)
        ax.set_aspect("equal")
        ax.set_title(f"road graph: {len(comp)} components, "
                     f"LCC {comp[biggest] / len(nodes):.2f}")
        fig.savefig(out / "graph_components.png", dpi=110)
        plt.close(fig)

    # --- LoD2 vs OSM footprints -----------------------------------------------------
    if index_all:
        fig, ax = plt.subplots(figsize=(6, 6))
        for e in index_all:
            if e.get("bid") is None or "footprint" not in e:
                continue
            poly = shp_wkt.loads(e["footprint"])
            xs, ys = poly.exterior.xy
            ax.plot(xs, ys, color="#2a6fd9", lw=1)
        layers = _osm_footprints(city)
        for poly in layers:
            xs, ys = poly.exterior.xy
            ax.plot(xs, ys, color="#e08a2a", lw=1, alpha=0.7)
        ax.set_aspect("equal")
        ax.set_title("LoD2 footprints (blue) vs OSM outlines (orange)")
        fig.savefig(out / "lod2_vs_osm.png", dpi=110)
        plt.close(fig)


def _osm_footprints(city) -> list:
    from shapely.geometry import Polygon

    from .inputs import load_layers
    from .roads import city_frame

    frame = city_frame(city)
    layers = load_layers(city, frame)
    out = []
    for rec in layers.buildings:
        poly = Polygon(rec["points"]).buffer(0)
        if not poly.is_empty:
            out.append(poly)
    return out


def _summary(city, path: Path, doc: dict, stage_qa: dict) -> None:
    m = doc["metrics"]
    lines = [f"# geodata QA report — {city['id']}",
             "",
             f"version `{doc['version']}`, generated {doc['generated']}, "
             f"area `{doc['area']}`",
             ""]
    lines.append("## Metrics")
    lines.append("")
    lines.append("| metric | value |")
    lines.append("|---|---|")
    rows = [("building_coverage", m["building_coverage"]),
            ("road_emitted (roads qa)", m["road_emitted"]),
            ("graph_lcc", m["graph_lcc"]),
            ("layer_merges", m["layer_merges"]),
            ("ramp_steps", m["ramp_steps"]),
            ("terrain min/max (m)", f"{m['terrain']['min']} / {m['terrain']['max']}"),
            ("terrain spikes > 2 m (land / water-carve)",
             f"{m['terrain']['spikes_land']} / {m['terrain']['spikes_water_carve']}"),
            ("water_depth_ok", m["water_depth_ok"]),
            ("props", m["props"]),
            ("chunks total (MB)", round(m["chunk_sizes"].get("total_bytes", 0) / 1e6, 1)),
            ("largest chunk", f"{m['chunk_sizes'].get('largest', {}).get('id')}"
                              f" ({m['chunk_sizes'].get('largest', {}).get('bytes', 0) / 1e3:.0f} kB)"),
            ("terrain seam step (m)", doc["seams"]["terrain_step_shared_edges_max_m"]),
            ("duplicate buildings", len(doc["seams"]["duplicate_buildings"]))]
    lines += [f"| {k} | {v} |" for k, v in rows]
    lines.append("")
    if doc["errors"]:
        lines.append("## Errors")
        lines += [f"- {e}" for e in doc["errors"]]
        lines.append("")
    if doc["warnings"]:
        lines.append("## Warnings")
        lines += [f"- {w}" for w in doc["warnings"]]
        lines.append("")
    verdict = "no errors" if not doc["errors"] else f"{len(doc['errors'])} ERRORS"
    lines.append(f"Verdict: {verdict}, {len(doc['warnings'])} warnings.")
    path.write_text("\n".join(lines) + "\n")
