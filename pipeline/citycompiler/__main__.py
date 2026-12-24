"""CLI entry point for the city compiler."""

import argparse
import sys

COMMANDS = ["init", "scout", "research", "fetch", "build", "qa"]


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="citycompiler",
        description="Offline city data compiler. Subcommands: " + ", ".join(COMMANDS),
    )
    sub = parser.add_subparsers(dest="command", metavar="<command>")
    for name in COMMANDS:
        sub.add_parser(name, help=f"{name} (not implemented yet)")
    return parser


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    if not args.command:
        parser.print_help(sys.stderr)
        return 2
    print(f"{args.command}: not implemented")
    return 2


if __name__ == "__main__":
    raise SystemExit(main())
