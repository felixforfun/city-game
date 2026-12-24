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


def check() -> int:
    """A0.8: run the ordered repo checks, stopping at the first failure."""
    py = venv_python()
    steps: list[list[str]] = [
        [py, "tools/guard_engine.py"],
        [py, "tools/validate.py", "--self-test"],
        [py, "tools/validate.py"],  # no city id -> validate every city
        [py, "-m", "pytest", "pipeline", "-q"],
        *([*npm_cmd(), "--prefix", "engine", "run", "typecheck"],
          [*npm_cmd(), "--prefix", "engine", "test"],
          [*npm_cmd(), "--prefix", "engine", "run", "lint"]),
    ]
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
    "scorecard",
    "release",
]


def not_implemented(target: str) -> int:
    print(f"{target}: not implemented")
    return 0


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
    dev.set_defaults(func=lambda _args: not_implemented("dev"))

    city = sub.add_parser("city")
    city.add_argument("--city", default="", help="city id")
    city.add_argument("--area", default="", help="area/box selector")
    city.set_defaults(func=lambda _args: not_implemented("city"))

    shots = sub.add_parser("shots")
    shots.add_argument("--city", default="", help="city id")
    shots.add_argument("--set", dest="shot_set", default="", help="shot set name")
    shots.set_defaults(func=lambda _args: not_implemented("shots"))

    for name in ("bench", "probe", "scorecard"):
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
