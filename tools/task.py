#!/usr/bin/env python3
"""Cross-platform task runner for the city-game repository.

A0.1 scaffold: every target prints "not implemented" until later tasks wire it up.
"""

import argparse
import os
import shutil
import subprocess
import sys
import venv
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def venv_python() -> str:
    """Python that has the pipeline dependencies (falls back to the running one)."""
    venv_dir = ROOT / "pipeline" / ".venv"
    candidate = venv_dir / ("Scripts/python.exe" if os.name == "nt" else "bin/python")
    return str(candidate) if candidate.exists() else sys.executable


def npm_cmd() -> list[str]:
    return ["npm.cmd"] if os.name == "nt" else ["npm"]


def run(cmd: list[str]) -> None:
    print("+", " ".join(cmd), flush=True)
    subprocess.run(cmd, cwd=ROOT, check=True)


def built_cities() -> list[str]:
    """City ids that currently have a generated build pack."""
    root = ROOT / "cities"
    if not root.is_dir():
        return []
    return sorted(
        p.name for p in root.iterdir()
        if (p / "build" / "manifest.json").is_file()
    )


def check() -> int:
    """A0.8: run the ordered repo checks, stopping at the first failure."""
    py = venv_python()
    steps: list[list[str]] = [
        [py, "tools/guard_engine.py"],
        [py, "tools/validate.py", "--self-test"],
        [py, "tools/validate.py"],  # no city id -> validate every city
        [py, "-m", "pytest", "pipeline", "-q"],
    ]
    # Spatial and flow checks need a generated build; `pytest` produces the
    # fixture build, and a real city build exists only after `make city`.
    for city_id in built_cities():
        steps.append([py, "tools/spatial_check.py", city_id])
        steps.append([py, "tools/flowtest.py", city_id])
    steps.extend([
        [*npm_cmd(), "--prefix", "engine", "run", "typecheck"],
        [*npm_cmd(), "--prefix", "engine", "test"],
        [*npm_cmd(), "--prefix", "engine", "run", "lint"],
    ])
    for cmd in steps:
        try:
            run(cmd)
        except subprocess.CalledProcessError as exc:
            print(f"check: FAILED at {' '.join(cmd)} (exit {exc.returncode})", file=sys.stderr)
            return exc.returncode
    print("check: all green")
    return 0


TARGETS = [
    "setup",
    "check",
    "dev",
    "city",
    "shots",
    "bench",
    "probe",
    "spatial",
    "flowtest",
    "scorecard",
    "release",
]


NOT_IMPLEMENTED_CARD = {
    "shots": "A7.4", "bench": "A7.6", "scorecard": "A7.7", "release": "B10.6",
}


def not_implemented(target: str) -> int:
    """Exit 2 (not 0): a stub must never look like a passing step to a driver script."""
    card = NOT_IMPLEMENTED_CARD.get(target, "?")
    print(f"{target}: not implemented yet (card {card})", file=sys.stderr)
    return 2


def city(city_id: str, area: str) -> int:
    """`make city CITY=x AREA=y`: fetch -> build -> qa. Exit 3 = manual download needed."""
    if not city_id or not area:
        print("city: need --city <id> and --area <pilot|district:<id>|all|box:<name>>", file=sys.stderr)
        return 2
    py = venv_python()
    base = [py, "-m", "citycompiler", city_id]
    for step in (["fetch", "--area", area], ["build", "--area", area], ["qa", "--area", area]):
        print("+", " ".join(step), flush=True)
        rc = subprocess.run([*base, *step], cwd=ROOT / "pipeline").returncode
        if rc != 0:
            print(f"city: `{step[0]}` exited {rc}"
                  + (" (manual download needed: see the list above)" if rc == 3 else ""), file=sys.stderr)
            return rc
    return 0


def dev(city_id: str) -> int:
    """`make dev CITY=x`: Vite dev server; open the printed URL."""
    cid = city_id or "_fixture"
    print(f"dev: http://localhost:5173/?city={cid}&debug=1", flush=True)
    return subprocess.run([*npm_cmd(), "--prefix", "engine", "run", "dev"], cwd=ROOT).returncode


def setup() -> int:
    venv_dir = ROOT / "pipeline" / ".venv"
    if not venv_dir.exists():
        print(f"creating virtualenv at {venv_dir}", flush=True)
        venv.EnvBuilder(with_pip=True).create(venv_dir)
    py = venv_dir / ("Scripts/python.exe" if os.name == "nt" else "bin/python")
    run([str(py), "-m", "pip", "install", "--disable-pip-version-check", "-e", "pipeline[dev]"])
    run(["npm", "--prefix", "engine", "ci"])
    run(["npx", "--prefix", "engine", "playwright", "install", "chromium"])
    if not shutil.which("osmium"):
        print(
            "warning: osmium-tool (osmium) not found on PATH; install it to parse OSM data",
            file=sys.stderr,
        )
    return 0


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="task.py",
        description="city-game task runner. Targets: " + ", ".join(TARGETS),
    )
    sub = parser.add_subparsers(dest="target", metavar="<target>")

    setup_cmd = sub.add_parser("setup")
    setup_cmd.set_defaults(func=lambda _args: setup())

    check_cmd = sub.add_parser("check")
    check_cmd.set_defaults(func=lambda _args: check())

    sub.add_parser("release").set_defaults(func=lambda _args: not_implemented("release"))

    dev = sub.add_parser("dev")
    dev.add_argument("--city", default="", help="city id")
    dev.set_defaults(func=lambda args: dev(args.city))

    city_cmd = sub.add_parser("city")
    city_cmd.add_argument("--city", default="", help="city id")
    city_cmd.add_argument("--area", default="", help="area/box selector")
    city_cmd.set_defaults(func=lambda args: city(args.city, args.area))

    shots = sub.add_parser("shots")
    shots.add_argument("--city", default="", help="city id")
    shots.add_argument("--set", dest="shot_set", default="", help="shot set name")
    shots.set_defaults(func=lambda args: subprocess.run(
        [venv_python(), "tools/shots.py", args.city, "--set", args.shot_set],
        cwd=ROOT,
    ).returncode if args.city and args.shot_set else
        (print("shots: need --city <id> and --set <name>", file=sys.stderr) or 2))

    probe = sub.add_parser("probe")
    probe.add_argument("--city", default="", help="city id")
    probe.add_argument("--count", type=int, default=200, help="probe point count")
    probe.add_argument("--seed", type=int, default=20261225, help="PRNG seed")
    probe.set_defaults(func=lambda args: subprocess.run(
        [venv_python(), "tools/probe.py", args.city,
         "--count", str(args.count), "--seed", str(args.seed)],
        cwd=ROOT,
    ).returncode if args.city else
        (print("probe: need --city <id>", file=sys.stderr) or 2))

    spatial = sub.add_parser("spatial")
    spatial.add_argument("--city", default="", help="city id")
    spatial.set_defaults(func=lambda args: subprocess.run(
        [venv_python(), "tools/spatial_check.py", args.city],
        cwd=ROOT,
    ).returncode if args.city else
        (print("spatial: need --city <id>", file=sys.stderr) or 2))

    flowtest = sub.add_parser("flowtest")
    flowtest.add_argument("--city", default="", help="city id")
    flowtest.set_defaults(func=lambda args: subprocess.run(
        [venv_python(), "tools/flowtest.py", args.city],
        cwd=ROOT,
    ).returncode if args.city else
        (print("flowtest: need --city <id>", file=sys.stderr) or 2))

    for name in ("bench", "scorecard"):
        p = sub.add_parser(name)
        p.add_argument("--city", default="", help="city id")
        if name == "scorecard":
            p.add_argument("--area", default="", help="area selector")
        p.set_defaults(func=lambda _args, n=name: not_implemented(n))

    return parser


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    if not getattr(args, "func", None):
        parser.print_help(sys.stderr)
        return 2
    return args.func(args)


if __name__ == "__main__":
    raise SystemExit(main())
