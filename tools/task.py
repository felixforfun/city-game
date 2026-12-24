#!/usr/bin/env python3
"""Cross-platform task entry point; implementations are added by later A0 tasks."""

from __future__ import annotations

import argparse
import sys


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="task.py",
        description="City-game development task runner.",
    )
    subparsers = parser.add_subparsers(dest="target", required=True)

    for target in (
        "setup",
        "check",
        "dev",
        "city",
        "shots",
        "bench",
        "probe",
        "scorecard",
        "release",
    ):
        command = subparsers.add_parser(target, help=f"{target} (implementation pending)")
        if target in {"dev", "city", "shots", "bench", "probe", "scorecard"}:
            command.add_argument("--city", help="City pack id")
        if target in {"city", "scorecard"}:
            command.add_argument("--area", help="Area to process")
        if target == "shots":
            command.add_argument("--set", dest="shot_set", help="Screenshot set id")
    return parser


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    print(f"{args.target}: not implemented yet")
    return 2


if __name__ == "__main__":
    sys.exit(main())
