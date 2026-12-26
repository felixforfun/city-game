#!/usr/bin/env python3
"""A7.5-thin flow tests: run each activity through the real activity host
and archetype headlessly (Node + Vite SSR), checking success, fail and
wrong-order paths. Writes `cities/<city>/qa/flow-report.json` and exits
non-zero on failures.
"""

from __future__ import annotations

import argparse
import json
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def fail(message: str) -> int:
    print(f"A7.5 flowtest: {message}", file=sys.stderr)
    return 2


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("city", help="city pack id under cities/")
    args = parser.parse_args(argv)

    base = (ROOT / "cities" / args.city).resolve()
    if not base.is_relative_to(ROOT / "cities") or not base.is_dir():
        return fail(f"unknown city pack: {args.city}")
    if not (base / "build" / "manifest.json").is_file():
        return fail(f"{args.city}: missing build/manifest.json")

    script = ROOT / "engine" / "scripts" / "run-flow.mjs"
    proc = subprocess.run(
        ["node", str(script), str(base)],
        cwd=ROOT, capture_output=True, text=True,
    )
    try:
        report = json.loads(proc.stdout)
    except Exception:  # noqa: BLE001
        sys.stderr.write(proc.stdout)
        sys.stderr.write(proc.stderr)
        return fail(f"flow runner exited {proc.returncode} without JSON report")

    report["city"] = args.city
    out = base / "qa" / "flow-report.json"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    cases = sum(len(a.get("cases", [])) for a in report.get("activities", []))
    print(
        f"flowtest {args.city}: activities={len(report.get('activities', []))} "
        f"cases={cases} failures={len(report.get('failures', []))} "
        f"skipped={len(report.get('skipped', []))} pass={report.get('pass')}"
    )
    for act in report.get("activities", []):
        if act.get("skipped"):
            print(f"  {act['id']}: skipped ({act['skipped']})")
            continue
        case_summary = ", ".join(
            f"{case['name']}={'ok' if case['pass'] else 'FAIL'}"
            for case in act.get("cases", [])
        )
        print(f"  {act['id']}: pass={act['pass']} [{case_summary}]")
    if not report.get("pass"):
        for item in report.get("failures", [])[:10]:
            print(f"  FAIL {item['activity']}: {item['message']}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
