Generated data files are committed here so the build runs out of the box:
- osm-buildings.json
- osm-scene.json
- lod2-buildings.json
- terrain-grid.json

Raw source binaries are NOT committed (the git push carries text only) and are
rebuilt from authoritative sources:
- textures/*.jpg — Poly Haven 1k JPGs (CC0): python3 scripts/fetch_binary_assets.py
- ../references/commons/*.jpg — Wikimedia Commons: python3 scripts/fetch_public_data.py
- ../data/lod2/*.gml — Bavarian LDBV LoD2 (CC BY 4.0), see ../data/lod2/README.txt
