#!/usr/bin/env python3
"""A7.3-thin physics probe: 200 seeded drop probes over the city box.

Runs the engine's own Rapier collider builder headlessly (Node + Vite SSR
loader uses the TypeScript `ChunkColliders`), writes
`cities/<city>/qa/probe-report.json`, and exits non-zero on fall-throughs
or collider/visual height mismatches above 0.2 m.
"""

from __future__ import annotations

import argparse
import json
import subprocess
import sys
from pathlib import Path
from typing import Any

import yaml

ROOT = Path(__file__).resolve().parents[1]


def fail(message: str) -> int:
    print(f"A7.3 probe: {message}", file=sys.stderr)
    return 2


def city_bounds(base: Path, config: dict[str, Any]) -> tuple[float, float, float, float]:
    """Prefer the `slice` box, else the first city box, else manifest chunks."""
    boxes = config.get("boxes") or {}
    box = boxes.get("slice") if isinstance(boxes, dict) else None
    if not isinstance(box, dict) and isinstance(boxes, dict) and boxes:
        box = next(iter(boxes.values()))
    if isinstance(box, dict) and isinstance(box.get("frame_bbox"), list) \
            and len(box["frame_bbox"]) == 4:
        vals = [float(v) for v in box["frame_bbox"]]
        return vals[0], vals[1], vals[2], vals[3]
    manifest_path = base / "build" / "manifest.json"
    if not manifest_path.is_file():
        raise ValueError("no city box and no build/manifest.json")
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    size = float(manifest["chunkSize"])
    chunks = manifest.get("chunks") or []
    if not chunks:
        raise ValueError("manifest has no chunks")
    xs0 = min(int(c["ix"]) * size for c in chunks)
    zs0 = min(int(c["iz"]) * size for c in chunks)
    xs1 = max((int(c["ix"]) + 1) * size for c in chunks)
    zs1 = max((int(c["iz"]) + 1) * size for c in chunks)
    return xs0, zs0, xs1, zs1


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("city", help="city pack id")
    parser.add_argument("--count", type=int, default=200)
    parser.add_argument("--seed", type=int, default=20261225)
    args = parser.parse_args(argv)

    base = (ROOT / "cities" / args.city).resolve()
    if not base.is_relative_to(ROOT / "cities") or not base.is_dir():
        return fail(f"unknown city pack: {args.city}")
    config_path = base / "city.yaml"
    manifest_path = base / "build" / "manifest.json"
    if not config_path.is_file() or not manifest_path.is_file():
        return fail(f"{args.city}: missing city.yaml or build/manifest.json")
    try:
        config = yaml.safe_load(config_path.read_text(encoding="utf-8")) or {}
        bounds = city_bounds(base, config)
    except Exception as exc:  # noqa: BLE001
        return fail(str(exc))
    if args.count <= 0:
        return fail("--count must be positive")

    bounds_arg = ",".join(f"{v:.6f}" for v in bounds)
    script = ROOT / "engine" / "scripts" / "run-probe.mjs"
    cmd = ["node", str(script), str(base), bounds_arg,
           str(args.count), str(args.seed)]
    proc = subprocess.run(cmd, cwd=ROOT, capture_output=True, text=True)
    if proc.stderr:
        # Vite/Three warnings can be chatty; only surface on failure.
        pass
    try:
        report = json.loads(proc.stdout)
    except Exception:  # noqa: BLE001
        sys.stderr.write(proc.stdout)
        sys.stderr.write(proc.stderr)
        return fail(f"probe runner exited {proc.returncode} without JSON report")

    report["city"] = args.city
    out = base / "qa" / "probe-report.json"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    print(
        f"probe {args.city}: {report['count']} drops, pass={report['pass']} "
        f"failures={report['failures']} fall_throughs={report['fallThroughs']} "
        f"terrain_hits={report['terrainHits']} mesh_hits={report['meshHits']} "
        f"max_delta={report['maxAbsDeltaM']:.3f} m"
    )
    if not report["pass"]:
        for f in report["failuresSample"][:5]:
            print(
                f"  #{f['index']} ({f['x']:.2f},{f['z']:.2f}) {f['reason']} "
                f"collider={f['colliderY']} terrain={f['terrainY']:.3f} "
                f"visual={f['visualY']} delta={f['deltaM']}",
                file=sys.stderr,
            )
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
