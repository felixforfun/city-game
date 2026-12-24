"""A1.R2 reference images for landmarks.

`research refs <lm_id>`:
- Live cities: P18 image + up to N files from the landmark's Commons
  category (Wikidata claims via wbgetclaims, Commons API categorymembers),
  downloaded at <= 1600 px into research/refs/<lm_id>/; ledger entries
  (usage reference_only, licence/author from Commons metadata).
- Fixture (offline): the pack carries canned ledger entries pointing at
  research/refs/<lm_id>/*.png; missing files are rendered as synthetic
  stand-ins from the landmark's measured massing (matplotlib, Agg).
  Ledger entries are kept as-is (idempotent).

Mapillary needs an app token; deferred (see PLAYBOOK_FEEDBACK.md).
"""

from __future__ import annotations

import json
import re
from datetime import date
from pathlib import Path

COMMAS_URL = "https://commons.wikimedia.org/w/api.php"
MAX_SIDE = 1600


def _ledger(city) -> dict:
    path = city.dir / "ledger.json"
    return json.loads(path.read_text()) if path.is_file() else {"assets": []}


def _landmark(city, lm_id: str) -> dict | None:
    path = city.dir / "content" / "landmarks.json"
    if not path.is_file():
        return None
    for e in json.loads(path.read_text()).get("landmarks", []):
        if e["id"] == lm_id:
            return e
    return None


def run(city, lm_id: str) -> list[Path]:
    entry = _landmark(city, lm_id)
    if entry is None:
        raise SystemExit(f"research refs: unknown landmark {lm_id!r}")
    out_dir = city.dir / "research" / "refs" / lm_id
    out_dir.mkdir(parents=True, exist_ok=True)
    live = city["sources"].get("osm", {}).get("method") != "fixture"
    if live:
        files = _fetch_commons(city, entry, out_dir)
    else:
        files = _stand_ins(city, entry, out_dir)
    for f in files:
        print(f"research refs: {f.relative_to(city.dir)}")
    if not files:
        print(f"research refs: nothing to fetch for {lm_id}")
    return files


# -- offline stand-ins ---------------------------------------------------------
def _stand_ins(city, entry: dict, out_dir: Path) -> list[Path]:
    """Render synthetic reference images for ledger files that don't exist."""
    ledger = _ledger(city)
    wanted: dict[str, dict] = {}
    for asset in ledger.get("assets", []):
        for f in asset.get("files", []):
            if f.startswith(f"research/refs/{entry['id']}/"):
                wanted[f] = asset
    out = []
    for rel, asset in sorted(wanted.items()):
        path = city.dir / rel
        if path.is_file():
            continue
        label = Path(rel).stem
        _render(entry, label, path)
        out.append(path)
    return out


def _render(entry: dict, label: str, path: Path) -> None:
    import matplotlib

    matplotlib.use("Agg")
    import matplotlib.patches as mp
    import matplotlib.pyplot as plt

    measured = entry.get("measured") or {}
    w = float(measured.get("w") or measured.get("d") or 10)
    h = float(measured.get("h") or 12)
    roof = str(measured.get("roof") or "flat")
    fig, ax = plt.subplots(figsize=(4, 5))
    body_h = h * (0.8 if roof != "flat" else 0.97)
    ax.add_patch(mp.Rectangle((0, 0), w, body_h, facecolor="#b9b2a7",
                              edgecolor="#4a453d"))
    if roof == "pyramid":
        ax.add_patch(mp.Polygon([(0, body_h), (w / 2, h), (w, body_h)],
                                closed=True, facecolor="#7a8d6d",
                                edgecolor="#4a453d"))
    elif roof == "gabled":
        ax.add_patch(mp.Polygon([(0, body_h), (w / 2, h), (w, body_h)],
                                closed=True, facecolor="#8d6d55",
                                edgecolor="#4a453d"))
    ax.plot([0, w], [0, 0], color="#4a453d")
    ax.set_xlim(-w * 0.2, w * 1.2)
    ax.set_ylim(-1, h * 1.15)
    ax.set_aspect("equal")
    ax.axis("off")
    ax.set_title(f"{entry['name']} — {label} (synthetic reference stand-in)",
                 fontsize=8)
    fig.savefig(path, dpi=100)
    plt.close(fig)


# -- live Commons --------------------------------------------------------------
def _claims(qid: str, timeout: int = 60) -> dict:
    import requests

    from ..sources import osm_overpass

    resp = requests.get("https://www.wikidata.org/w/api.php",
                        params={"action": "wbgetclaims", "format": "json",
                                "entity": qid, "props": ""},
                        headers={"User-Agent": osm_overpass.user_agent()},
                        timeout=timeout)
    resp.raise_for_status()
    return resp.json().get("claims", {})


def _category_files(category: str, limit: int,
                    timeout: int = 60) -> list[dict]:
    """Commons files in a category with width-capped thumb URLs + metadata."""
    import requests

    from ..sources import osm_overpass

    resp = requests.get(COMMAS_URL, params={
        "action": "query", "format": "json", "generator": "categorymembers",
        "gcmtitle": f"Category:{category}", "gcmtype": "file", "gcmlimit": limit,
        "prop": "imageinfo", "iiprop": "url|extmetadata|user|size|mime",
        "iiurlwidth": MAX_SIDE,
    }, headers={"User-Agent": osm_overpass.user_agent()}, timeout=timeout)
    resp.raise_for_status()
    out = []
    for page in resp.json().get("query", {}).get("pages", {}).values():
        ii = (page.get("imageinfo") or [{}])[0]
        if ii.get("mime") not in (None, "image/jpeg", "image/png"):
            continue
        meta = ii.get("extmetadata") or {}
        out.append({
            "title": page.get("title", ""),
            "thumb": ii.get("thumburl") or ii.get("url"),
            "page": ii.get("descriptionurl"),
            "author": _strip_html((meta.get("Artist") or {}).get("value")
                                  or ii.get("user") or "unknown"),
            "licence": (meta.get("LicenseShortName") or {}).get("value")
            or "see file page",
            "licence_url": (meta.get("LicenseUrl") or {}).get("value") or "",
        })
    return out


def _strip_html(text: str) -> str:
    return re.sub(r"\s+", " ", re.sub(r"<[^>]+>", "", str(text))).strip()


def _fetch_commons(city, entry: dict, out_dir: Path,
                   limit: int = 8) -> list[Path]:
    import requests

    from ..sources import osm_overpass

    qid = (entry.get("ref") or {}).get("wikidata")
    files: list[dict] = []
    if qid:
        claims = _claims(qid)
        for claim in claims.get("P18", [])[:1]:
            title = "File:" + claim["mainsnak"]["datavalue"]["value"]
            files += _category_files(title.removeprefix("Category:"), 1) \
                or [{"title": title, "thumb": None, "page": "", "author":
                     "unknown", "licence": "see file page", "licence_url": ""}]
            files[-1]["title"] = title
        cat = (claims.get("P373") or [{}])[0].get("mainsnak", {}) \
            .get("datavalue", {}).get("value")
        if cat:
            files += _category_files(cat, limit)
    if not files:
        print(f"research refs: no Commons sources for {entry['id']}")
        return []

    headers = {"User-Agent": osm_overpass.user_agent()}
    today = date.today().isoformat()
    ledger = _ledger(city)
    used = {a["id"] for a in ledger.get("assets", [])}
    saved: list[Path] = []
    for n, f in enumerate(files, 1):
        if not f.get("thumb"):
            continue
        ext = ".png" if f["thumb"].lower().endswith(".png") else ".jpg"
        path = out_dir / f"commons_{n:02d}{ext}"
        resp = requests.get(f["thumb"], headers=headers, timeout=120)
        resp.raise_for_status()
        path.write_bytes(resp.content)
        saved.append(path)
        aid = f"asset_{entry['id'].removeprefix('lm_')}_ref_{n:02d}"
        if aid in used:
            continue
        ledger.setdefault("assets", []).append({
            "id": aid, "kind": "photo", "title": f["title"],
            "author": f["author"], "url": f.get("page") or f["thumb"],
            "licence": f["licence"],
            **({"licence_url": f["licence_url"]} if f["licence_url"] else {}),
            "usage": "reference_only",
            "files": [str(path.relative_to(city.dir))],
            "retrieved": today})
    if saved:
        (city.dir / "ledger.json").write_text(
            json.dumps(ledger, indent=1) + "\n")
        print(f"research refs: +{len(saved)} ledger entries")
    return saved
