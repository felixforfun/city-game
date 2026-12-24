"""A1.R4 culture seed: Wikipedia + Wikivoyage plain text -> research/sources/.

`research culture-seed` fetches the city's Wikipedia article for every
locale plus English, and the Wikivoyage article (English + first
locale), via the MediaWiki API (prop=extracts, explaintext) and writes
`research/sources/<site>-<lang>.md` with a provenance header (URL,
revision, licence, retrieved date) followed by the plain text.

These files are Researcher inputs only — never game text (B1.4).

For the synthetic fixture city no articles exist; offline runs write a
placeholder header so the step is deterministic and idempotent.
"""

from __future__ import annotations

from datetime import date

WIKI_LICENCE = ("CC BY-SA 4.0", "https://creativecommons.org/licenses/by-sa/4.0/")


def _article(site: str, lang: str, title: str, timeout: int = 60) -> dict:
    """Plain text extract + revision + url from the MediaWiki API."""
    import requests

    from ..sources import osm_overpass

    host = f"{lang}.wikivoyage.org" if site == "wikivoyage" \
        else f"{lang}.wikipedia.org"
    resp = requests.get(f"https://{host}/w/api.php", params={
        "action": "query", "format": "json", "prop": "extracts|info",
        "explaintext": 1, "inprop": "url", "redirects": 1,
        "titles": title,
    }, headers={"User-Agent": osm_overpass.user_agent()}, timeout=timeout)
    resp.raise_for_status()
    pages = resp.json().get("query", {}).get("pages", {})
    page = next(iter(pages.values()), None)
    if not page or "extract" not in page or page.get("missing"):
        return {}
    return {"extract": page["extract"], "url": page["fullurl"],
            "revid": page["lastrevid"], "title": page["title"]}


def _write_source(path, site: str, lang: str, title: str, doc: dict,
                  offline_note: str = "") -> None:
    licence, licence_url = WIKI_LICENCE
    header = [
        f"Source: {site} article “{title}” (language: {lang})",
        f"URL: {doc.get('url') or '(offline run — see note)'}",
        f"Revision: {doc.get('revid') or 'n/a'}",
        f"Licence: {licence} <{licence_url}>",
        f"Retrieved: {date.today().isoformat()}",
    ]
    if offline_note:
        header.append(f"Note: {offline_note}")
    header += ["", "Researcher input only — never game text (B1.4).",
               "Paraphrase facts with [fact_*] citations; never copy sentences.",
               "", "---", ""]
    path.write_text("\n".join(header) + (doc.get("extract") or "")
                    + "\n", encoding="utf-8")


def run(city) -> list:
    out_dir = city.dir / "research" / "sources"
    out_dir.mkdir(parents=True, exist_ok=True)
    name = city["name"]
    offline = city["sources"].get("osm", {}).get("method") == "fixture"
    langs = list(dict.fromkeys([*city.get("locales", ["en"]), "en"]))
    written = []
    plan = [("wikipedia", lang, name) for lang in langs]
    plan += [("wikivoyage", lang, name) for lang in
             list(dict.fromkeys(["en", *(city.get("locales") or [])]))]
    for site, lang, title in plan:
        path = out_dir / f"{site}-{lang}.md"
        if offline:
            note = ("Synthetic fixture city — no real article exists. "
                    "For real cities this file carries the API extract.")
            _write_source(path, site, lang, title, {}, note)
            written.append(path)
            continue
        doc = _article(site, lang, title)
        if not doc:
            print(f"culture seed: no {site} article “{title}” ({lang})")
            continue
        _write_source(path, site, lang, doc["title"], doc)
        written.append(path)
        print(f"culture seed: {site}-{lang}.md (rev {doc['revid']})")
    if offline:
        print(f"culture seed: {len(written)} placeholder sources "
              f"(fixture: offline)")
    return written
