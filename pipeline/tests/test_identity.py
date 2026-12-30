"""B4/A2.4 identity assignment: style mix + wall tint from identity.json."""

import json
from types import SimpleNamespace

from citycompiler.process.identity import assign_identity


def test_without_identity_keeps_style_zero_white(tmp_path) -> None:
    city = SimpleNamespace(dir=tmp_path)
    style, tint = assign_identity(city, {"building": "house"}, 7)
    assert style == 0.0
    assert list(tint) == [1.0, 1.0, 1.0, 1.0]


def test_identity_assigns_varied_styles_and_tints(tmp_path) -> None:
    (tmp_path / "content").mkdir()
    (tmp_path / "content" / "identity.json").write_text(json.dumps({
        "version": 1,
        "palettes": {"walls": {"colors": ["#ffffff", "#000000"],
                               "weights": [1, 1]}},
        "styleMix": [
            {"style": "plaster_old_town", "weight": 0.5},
            {"style": "brick_industrial", "weight": 0.5},
        ],
    }))
    city = SimpleNamespace(dir=tmp_path)
    results = [assign_identity(city, {"building": "house"}, i)
               for i in range(40)]
    styles = {s for s, _ in results}
    tints = {tuple(round(float(c), 3) for c in t) for _, t in results}
    assert styles == {0.0, 5.0}                # both styles sampled
    assert len(tints) == 2                     # both palette colours sampled
    again = assign_identity(city, {"building": "house"}, 0)
    assert again[0] == results[0][0]           # deterministic per bid
    assert list(again[1]) == list(results[0][1])


def test_negative_control_missing_style_not_random(tmp_path) -> None:
    (tmp_path / "content").mkdir()
    (tmp_path / "content" / "identity.json").write_text(json.dumps({
        "version": 1,
        "palettes": {"walls": {"colors": ["#ffffff"]}},
        "styleMix": [{"style": "does_not_exist", "weight": 1}],
    }))
    city = SimpleNamespace(dir=tmp_path)
    assert assign_identity(city, {}, 3)[0] == 0.0


def test_shop_poi_gets_glazed_shopfront_variant(tmp_path) -> None:
    (tmp_path / "content").mkdir()
    (tmp_path / "content" / "identity.json").write_text(json.dumps({
        "version": 1,
        "palettes": {"walls": {"colors": ["#ffffff"]}},
        "styleMix": [{"style": "plaster_old_town", "weight": 1}],
    }))
    city = SimpleNamespace(dir=tmp_path)
    seen = set()
    for bid in range(30):
        style, _ = assign_identity(city, {"building": "retail", "shop": "bakery"}, bid)
        assert style - int(style) in (0.1, 0.2, 0.3)
        seen.add(round(style - int(style), 1))
    assert seen == {0.1, 0.2, 0.3}
    # Negative control: residential/plain building keeps an integer style.
    for bid in range(10):
        style, _ = assign_identity(city, {"building": "house"}, bid)
        assert style == 0.0
    # amenity café counts as a shopfront too.
    style, _ = assign_identity(city, {"amenity": "cafe"}, 4)
    assert style - int(style) in (0.1, 0.2, 0.3)
    # Deterministic per bid.
    a = assign_identity(city, {"shop": "books"}, 9)
    b = assign_identity(city, {"shop": "books"}, 9)
    assert a[0] == b[0] and list(a[1]) == list(b[1])
