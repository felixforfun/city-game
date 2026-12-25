import os
import subprocess
import sys
from pathlib import Path

PIPELINE_DIR = Path(__file__).resolve().parents[1]
COMMANDS = ["init", "scout", "box", "research", "fetch", "build", "qa"]


def run_cli(*args: str) -> subprocess.CompletedProcess[str]:
    env = os.environ.copy()
    env["PYTHONPATH"] = str(PIPELINE_DIR) + os.pathsep + env.get("PYTHONPATH", "")
    return subprocess.run(
        [sys.executable, "-m", "citycompiler", *args],
        cwd=PIPELINE_DIR,
        env=env,
        text=True,
        capture_output=True,
    )


def test_help_lists_subcommands() -> None:
    result = run_cli("--help")
    assert result.returncode == 0
    for command in COMMANDS:
        assert command in result.stdout


def test_stub_subcommands_print_not_implemented_and_exit_2() -> None:
    # fetch and qa are real commands now (see test_fetch.py); unknown cities fail cleanly
    for command in ("fetch", "qa"):
        result = run_cli(command, "somecity")
        assert result.returncode != 0, command
    result = run_cli("_fixture", "research", "no_such_action")   # stub action
    assert result.returncode == 2
    assert "not implemented" in result.stdout
    result = run_cli("_fixture", "research", "refs", "lm_nope")
    assert result.returncode == 1  # real action, unknown landmark
    assert "unknown landmark" in result.stderr
    result = run_cli("_fixture", "build", "--area", "box:test", "--stage", "unimplemented")
    assert result.returncode == 2  # real build: stage not implemented yet
    assert "not implemented" in result.stdout
    result = run_cli("_fixture", "scout", "--step", "nonsense")
    assert result.returncode == 2  # scout --step other than the known ones
    assert "not implemented" in result.stdout


def test_no_subcommand_shows_help_and_exits_2() -> None:
    result = run_cli()
    assert result.returncode == 2
    assert "usage:" in result.stderr
