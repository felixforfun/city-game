#!/usr/bin/env python3
"""A7.2-thin spatial checks for city activities.

Loads the built city pack (manifest, chunk metadata, road graph, building
footprints, water meshes), resolves content `place` references using the
same rules as the engine, and checks activity placement requirements.
Writes `cities/<city>/qa/spatial-report.json` and exits non-zero when a
strict activity check fails.

Thin scope (AS.3): activity requirements, start/stops safety and the route
chain are strict. World spawns, vehicle spots and collectibles are reported
as advisory checks until the full A7.2 card.
"""

from __future__ import annotations

import argparse
import json
import math
import sys
from pathlib import Path
from typing import Any

import yaml

from spatial_build import CityBuild, city_bounds, read_json

ROOT = Path(__file__).resolve().parents[1]


def fail(message: str) -> int:
    print(f"A7.2 spatial: {message}", file=sys.stderr)
    return 2


def delivery_requirements(params: Any) -> list[dict[str, Any]]:
    if not isinstance(params, dict):
        raise ValueError("params must be an object")
    stops = params.get("stops")
    if not isinstance(stops, list) or not stops:
        raise ValueError("delivery_run: stops must be a non-empty array")
    mode = params.get("vehicle")
    if mode not in ("on_foot", "car", "bicycle", "boat"):
        raise ValueError(f"delivery_run: unknown vehicle mode '{mode}'")
    reqs = []
    for idx, stop in enumerate(stops):
        if not isinstance(stop, dict):
            raise ValueError(f"delivery_run: stop {idx} must be an object")
        reqs.append({
            "type": "route", "mode": mode,
            "from": stop.get("pickup"), "to": stop.get("dropoff"),
            "stop": idx,
        })
    return reqs


def mode_safety(build: CityBuild, mode: str, place: dict[str, Any]) -> list[str]:
    problems: list[str] = []
    x, z = place["x"], place["z"]
    if not build.in_bounds(x, z):
        problems.append("outside the city slice bounds")
    if mode == "boat":
        if not build.in_water(x, z):
            problems.append("not on water")
        return problems
    bld = build.in_building(x, z)
    if bld is not None:
        problems.append(f"inside building {bld.get('bid', '?')}")
    if mode in ("on_foot", "car", "bicycle") and build.in_water(x, z):
        problems.append("inside water")
    return problems


def check_route(build: CityBuild, mode: str, from_place: dict[str, Any], to_place: dict[str, Any],
                snap_tol: float) -> tuple[bool, dict[str, Any]]:
    if mode == "boat":
        if not build.in_water(from_place["x"], from_place["z"]) or not build.in_water(to_place["x"], to_place["z"]):
            return False, {"reason": "boat route endpoint not on water"}
        steps = max(2, int(math.hypot(to_place["x"] - from_place["x"], to_place["z"] - from_place["z"]) / 5))
        for i in range(steps + 1):
            t = i / steps
            x = from_place["x"] + (to_place["x"] - from_place["x"]) * t
            z = from_place["z"] + (to_place["z"] - from_place["z"]) * t
            if not build.in_water(x, z):
                return False, {"reason": f"boat route crosses land at ({x:.1f}, {z:.1f})"}
        return True, {"length": round(math.hypot(to_place["x"] - from_place["x"], to_place["z"] - from_place["z"]), 2)}
    result = build.road_graph.route(mode, (from_place["x"], from_place["z"]),
                                    (to_place["x"], to_place["z"]), snap_tol)
    return bool(result.get("ok")), result


def check_activity(build: CityBuild, path: Path, snap_tol: float) -> dict[str, Any]:
    data = read_json(path)
    activity_id = data.get("id", path.stem)
    archetype = data.get("archetype")
    report: dict[str, Any] = {
        "id": activity_id,
        "file": path.relative_to(build.base).as_posix(),
        "archetype": archetype,
        "pass": True,
        "places": [],
        "checks": [],
        "failures": [],
        "warnings": [],
    }
    if archetype != "delivery_run":
        report["skipped"] = f"archetype '{archetype}' not implemented in thin spatial check"
        return report
    try:
        reqs = delivery_requirements(data.get("params"))
    except Exception as exc:  # noqa: BLE001
        report["pass"] = False
        report["failures"].append({"check": "params", "message": str(exc)})
        return report
    params = data.get("params") or {}
    mode = params.get("vehicle")
    resolved: dict[str, dict[str, Any]] = {}
    try:
        resolved["start"] = build.resolve_place(data.get("start"))
    except Exception as exc:  # noqa: BLE001
        report["pass"] = False
        report["failures"].append({"check": "start", "message": str(exc)})
        return report
    stops = params.get("stops") or []
    for idx, stop in enumerate(stops):
        for key in ("pickup", "dropoff"):
            try:
                resolved[f"stop{idx}.{key}"] = build.resolve_place(stop.get(key))
            except Exception as exc:  # noqa: BLE001
                report["pass"] = False
                report["failures"].append({"check": f"stop{idx}.{key}", "message": str(exc)})
    if not report["pass"]:
        return report

    def add_place_check(label: str, place: dict[str, Any]) -> None:
        problems = mode_safety(build, str(mode), place)
        report["places"].append({
            "label": label, "ref": place["ref"], "source": place["source"],
            "x": round(place["x"], 2), "y": round(place["y"], 2), "z": round(place["z"], 2),
            "inside_water": build.in_water(place["x"], place["z"]),
            "problems": problems,
        })
        if problems:
            report["pass"] = False
            report["failures"].append({"check": f"place:{label}", "message": "; ".join(problems)})

    add_place_check("start", resolved["start"])
    for idx, stop in enumerate(stops):
        add_place_check(f"stop{idx}.pickup", resolved[f"stop{idx}.pickup"])
        add_place_check(f"stop{idx}.dropoff", resolved[f"stop{idx}.dropoff"])

    # A6 requirements: one route per stop pickup -> dropoff.
    route_lengths = []
    for req in reqs:
        idx = req["stop"]
        from_place = resolved[f"stop{idx}.pickup"]
        to_place = resolved[f"stop{idx}.dropoff"]
        ok, detail = check_route(build, mode, from_place, to_place, snap_tol)
        entry = {
            "check": "requirement:route", "stop": idx, "mode": mode,
            "from": from_place["ref"], "to": to_place["ref"], "ok": ok, **detail,
        }
        report["checks"].append(entry)
        if not ok:
            report["pass"] = False
            report["failures"].append({"check": f"requirement:route:{idx}", "message": detail.get("reason", "route failed")})
        elif isinstance(detail.get("length"), (int, float)):
            route_lengths.append(detail["length"])

    # Completeness chain: start -> pickup0 -> dropoff0 -> pickup1 -> ...
    chain = [("start", resolved["start"])]
    for idx in range(len(stops)):
        chain.append((f"stop{idx}.pickup", resolved[f"stop{idx}.pickup"]))
        chain.append((f"stop{idx}.dropoff", resolved[f"stop{idx}.dropoff"]))
    total_chain = 0.0
    for (a_label, a), (b_label, b) in zip(chain, chain[1:]):
        ok, detail = check_route(build, mode, a, b, snap_tol)
        report["checks"].append({
            "check": "chain_route", "mode": mode, "from": a_label, "to": b_label,
            "from_ref": a["ref"], "to_ref": b["ref"], "ok": ok, **detail,
        })
        if not ok:
            report["pass"] = False
            report["failures"].append({"check": f"chain:{a_label}->{b_label}", "message": detail.get("reason", "route failed")})
        elif isinstance(detail.get("length"), (int, float)):
            total_chain += detail["length"]
    report["chain_length_m"] = round(total_chain, 1)
    report["required_route_length_m"] = round(sum(route_lengths), 1)
    return report


def check_world_advisory(build: CityBuild, snap_tol: float) -> dict[str, Any]:
    result: dict[str, Any] = {"status": "advisory", "spawns": [], "vehicle_spots": [], "collectibles": [], "landmarks": []}
    world_path = build.base / "content" / "world.json"
    if world_path.is_file():
        world = read_json(world_path)
        for spawn in world.get("spawns", []) or []:
            if not isinstance(spawn, dict):
                continue
            entry: dict[str, Any] = {"id": spawn.get("id"), "problems": []}
            try:
                place = build.resolve_place(spawn.get("place"))
                entry["resolved"] = {"x": round(place["x"], 2), "z": round(place["z"], 2), "source": place["source"]}
                modes = spawn.get("modes") or ["on_foot"]
                for mode in modes:
                    if mode in ("on_foot", "car", "bicycle", "boat"):
                        entry["problems"].extend(f"{mode}: {p}" for p in mode_safety(build, mode, place))
                if "car" in modes:
                    near = build.road_graph.nearest("car", place["x"], place["z"])
                    if near is None or near[0] > 25:
                        entry["problems"].append("car spawn far from car road")
            except Exception as exc:  # noqa: BLE001
                entry["problems"].append(str(exc))
            entry["ok"] = not entry["problems"]
            result["spawns"].append(entry)
        for spot in world.get("vehicle_spots", []) or []:
            if not isinstance(spot, dict):
                continue
            entry = {"id": spot.get("id"), "vehicle": spot.get("vehicle"), "problems": []}
            try:
                place = build.resolve_place(spot.get("place"))
                entry["resolved"] = {"x": round(place["x"], 2), "z": round(place["z"], 2), "source": place["source"]}
                vehicle = str(spot.get("vehicle") or "")
                mode = "boat" if vehicle.startswith("boat") else "bicycle" if vehicle.startswith("bicycle") else "car"
                entry["problems"].extend(mode_safety(build, mode, place))
                if mode in ("car", "bicycle"):
                    near = build.road_graph.nearest(mode, place["x"], place["z"])
                    if near is None or near[0] > snap_tol:
                        entry["problems"].append(f"far from {mode} road")
            except Exception as exc:  # noqa: BLE001
                entry["problems"].append(str(exc))
            entry["ok"] = not entry["problems"]
            result["vehicle_spots"].append(entry)
    collect_path = build.base / "content" / "collectibles.json"
    if collect_path.is_file():
        data = read_json(collect_path)
        for cset in data.get("sets", []) if isinstance(data, dict) else []:
            for item in cset.get("items", []) if isinstance(cset, dict) else []:
                if not isinstance(item, dict):
                    continue
                entry = {"id": item.get("id"), "set": cset.get("id"), "problems": []}
                try:
                    place = build.resolve_place(item.get("place"))
                    entry["resolved"] = {"x": round(place["x"], 2), "z": round(place["z"], 2), "source": place["source"]}
                    entry["problems"].extend(mode_safety(build, "on_foot", place))
                    near = build.road_graph.nearest("on_foot", place["x"], place["z"])
                    if near is None or near[0] > snap_tol:
                        entry["problems"].append("far from on-foot graph")
                except Exception as exc:  # noqa: BLE001
                    entry["problems"].append(str(exc))
                entry["ok"] = not entry["problems"]
                result["collectibles"].append(entry)
    for lm_id, lm in sorted(build.landmarks.items()):
        ref = lm.get("ref") or {}
        osm = ref.get("osm")
        entry = {"id": lm_id, "osm": osm, "ok": False, "note": ""}
        if osm and osm in build.osm_places:
            entry["ok"] = True
        else:
            entry["note"] = "reference not present in slice build metadata"
        result["landmarks"].append(entry)
    return result


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("city", help="city pack id under cities/")
    parser.add_argument("--snap-tolerance", type=float, default=60.0,
                        help="max endpoint distance to the road graph in metres")
    args = parser.parse_args(argv)

    base = (ROOT / "cities" / args.city).resolve()
    if not base.is_relative_to(ROOT / "cities") or not base.is_dir():
        return fail(f"unknown city pack: {args.city}")
    config_path = base / "city.yaml"
    manifest_path = base / "build" / "manifest.json"
    if not config_path.is_file() or not manifest_path.is_file():
        return fail(f"{args.city}: missing city.yaml or build/manifest.json")
    config = yaml.safe_load(config_path.read_text(encoding="utf-8")) or {}
    manifest = read_json(manifest_path)
    try:
        bounds = city_bounds(config, manifest)
        build = CityBuild(base, bounds)
    except Exception as exc:  # noqa: BLE001
        return fail(str(exc))

    activity_dir = base / "content" / "activities"
    activity_reports: list[dict[str, Any]] = []
    for path in sorted(activity_dir.glob("*.json")) if activity_dir.is_dir() else []:
        activity_reports.append(check_activity(build, path, args.snap_tolerance))

    advisory = check_world_advisory(build, args.snap_tolerance)
    failures = [
        {"activity": act["id"], **failure}
        for act in activity_reports
        for failure in act.get("failures", [])
    ]
    warnings: list[str] = []
    for act in activity_reports:
        if act.get("skipped"):
            warnings.append(f"{act['id']}: {act['skipped']}")
    for section in ("spawns", "vehicle_spots", "collectibles"):
        for entry in advisory.get(section, []):
            if not entry.get("ok"):
                warnings.append(f"advisory {section} {entry.get('id')}: {'; '.join(entry.get('problems') or [])}")
    report = {
        "tool": "spatial_check",
        "version": 1,
        "scope": "thin (AS.3 activity checks; world/collectible checks advisory)",
        "city": args.city,
        "pass": not failures,
        "bounds": [round(v, 3) for v in bounds],
        "snap_tolerance_m": args.snap_tolerance,
        "summary": {
            "activities": len(activity_reports),
            "requirements": sum(len(act.get("checks", [])) for act in activity_reports),
            "failures": len(failures),
            "warnings": len(warnings),
            "buildings": len(build.polygons),
            "road_edges": len(build.road_graph.edges),
            "water_triangles": int(len(build.water_tris)),
        },
        "activities": activity_reports,
        "advisory": advisory,
        "failures": failures,
        "warnings": warnings,
    }
    out = base / "qa" / "spatial-report.json"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    print(
        f"spatial {args.city}: activities={len(activity_reports)} "
        f"checks={report['summary']['requirements']} failures={len(failures)} "
        f"warnings={len(warnings)} pass={report['pass']}"
    )
    for act in activity_reports:
        if act.get("skipped"):
            print(f"  {act['id']}: skipped ({act['skipped']})")
        else:
            print(
                f"  {act['id']}: pass={act['pass']} "
                f"required_route={act.get('required_route_length_m')} m "
                f"chain={act.get('chain_length_m')} m"
            )
    if failures:
        for failure in failures[:10]:
            print(f"  FAIL {failure['activity']} {failure['check']}: {failure['message']}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
