"""Re-download the binary assets that are NOT committed to the git repository
(the GitHub push carries text files only; binaries are rebuilt from their
authoritative sources).

Downloads:
  assets/textures/*.jpg  — Poly Haven 1k JPGs (CC0), exact files used by the build
                           (clay_plaster, clay_roof_tiles_03, cobblestone_01..05,
                           cobblestone_floor_03, damaged_plaster, grey_plaster_02,
                           grey_roof_tiles, painted_plaster_wall).

Not covered here:
  references/commons/*.jpg — run scripts/fetch_public_data.py (Wikimedia Commons
                             API; writes ATTRIBUTION.json alongside).
  data/lod2/*.gml          — Bavarian LDBV LoD2 source tile (CC BY 4.0); see
                             data/lod2/README.txt. Then run scripts/import_lod2_citygml.py
                             to regenerate assets/lod2-buildings.json.

Usage: python3 scripts/fetch_binary_assets.py [--force]
"""
import sys
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DEST = ROOT / "assets" / "textures"

# asset name -> maps present in assets/textures/ (diffuse stored as _diff)
ASSETS = {
    "clay_plaster": ["diff", "arm", "nor_gl"],
    "clay_roof_tiles_03": ["diff", "arm", "nor_gl"],
    "cobblestone_01": ["diff"],
    "cobblestone_02": ["diff", "arm", "nor_gl"],
    "cobblestone_03": ["diff", "arm", "nor_gl"],
    "cobblestone_04": ["diff"],
    "cobblestone_05": ["diff"],
    "cobblestone_floor_03": ["diff", "arm", "nor_gl"],
    "damaged_plaster": ["diff", "arm", "nor_gl"],
    "grey_plaster_02": ["diff", "arm", "nor_gl"],
    "grey_roof_tiles": ["diff", "arm", "nor_gl"],
    "painted_plaster_wall": ["diff", "arm", "nor_gl"],
}

URL = ("https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/"
       "{asset}/{asset}_{map_}_1k.jpg")

HEADERS = {"User-Agent": "lindau-mvp asset fetcher (homelab)"}


def fetch(url: str, dest: Path) -> None:
    req = urllib.request.Request(url, headers=HEADERS)
    with urllib.request.urlopen(req, timeout=60) as r, open(dest, "wb") as f:
        f.write(r.read())


def main() -> None:
    force = "--force" in sys.argv
    DEST.mkdir(parents=True, exist_ok=True)
    total = sum(len(m) for m in ASSETS.values())
    done = 0
    for asset, maps in ASSETS.items():
        for map_ in maps:
            dest = DEST / f"{asset}_{map_}.jpg"
            done += 1
            if dest.exists() and not force:
                print(f"[{done:02d}/{total}] {dest.name} exists, skip")
                continue
            url = URL.format(asset=asset, map_=map_)
            print(f"[{done:02d}/{total}] {url}")
            fetch(url, dest)
    print("Done. Textures in", DEST)


if __name__ == "__main__":
    main()
