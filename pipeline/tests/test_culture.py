"""A1.R4 culture seed tests against the fixture city (offline)."""

import shutil
from pathlib import Path

import pytest

from citycompiler import config
from citycompiler.process import culture

ROOT = Path(__file__).resolve().parents[2]
CITY = ROOT / "cities" / "_fixture"


@pytest.fixture()
def city(tmp_path):
    import yaml as yaml_mod

    from citycompiler.config import City

    pack = tmp_path / "_fixture"
    shutil.copytree(CITY, pack, ignore=shutil.ignore_patterns(
        "build", "cache", "qa", "research"))
    c = City("_fixture", yaml_mod.safe_load((CITY / "city.yaml").read_text()))
    c.dir = pack
    return c


def test_placeholder_sources_written(city) -> None:
    files = culture.run(city)
    names = {f.name for f in files}
    # locales [de, en] + en fallback: 2 sites x 2 languages
    assert names == {"wikipedia-de.md", "wikipedia-en.md",
                     "wikivoyage-de.md", "wikivoyage-en.md"}
    for f in files:
        text = f.read_text()
        assert "Licence: CC BY-SA 4.0" in text
        assert "Revision:" in text
        assert "Researcher input only" in text


def test_run_is_idempotent(city) -> None:
    culture.run(city)
    before = (city.dir / "research/sources/wikipedia-de.md").read_text()
    culture.run(city)
    # placeholder content is deterministic; timestamps differ by design,
    # so check the body (after the --- separator) is stable
    assert before.split("---\n")[1] == \
        (city.dir / "research/sources/wikipedia-de.md").read_text().split("---\n")[1]


def test_pack_fixture_untouched() -> None:
    """The committed fixture pack keeps its research/ as-is."""
    assert (CITY / "research/sources/wikipedia-de.md").is_file()
