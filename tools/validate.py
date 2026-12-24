#!/usr/bin/env python3
"""Validate city packs against schemas and cross-file references."""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

from validate_lib import Error, ROOT, validate_city


def resolve_city(arg: str) -> Path:
    candidate = Path(arg)
    if candidate.is_dir():
        return candidate
    return ROOT / "cities" / arg


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Validate city packs.")
    parser.add_argument("city", nargs="?", help="city id under cities/ or a city pack path")
    parser.add_argument("--self-test", action="store_true", help="validate the playbook example fixture")
    args = parser.parse_args(argv)

    targets: list[tuple[str, Path]]
    if args.self_test:
        targets = [("self-test", ROOT / "playbook" / "examples" / "_fixture")]
    elif args.city:
        targets = [(args.city, resolve_city(args.city))]
    else:
        cities = ROOT / "cities"
        targets = [
            (p.name, p)
            for p in sorted(cities.iterdir())
            if p.is_dir() and (p / "city.yaml").is_file()
        ] if cities.is_dir() else []
        if not targets:
            print("ok: no cities to validate")
            return 0

    failed = False
    for label, city_dir in targets:
        errors, file_count = validate_city(city_dir)
        if errors:
            failed = True
            for err in sorted(errors, key=lambda e: (str(e.file), e.path, e.message)):
                print(err.format(), file=sys.stderr)
            print(f"FAILED {label}: {len(errors)} error(s)", file=sys.stderr)
        else:
            print(f"ok: {label} ({file_count} files)")
    return 1 if failed else 0


if __name__ == "__main__":
    raise SystemExit(main())
