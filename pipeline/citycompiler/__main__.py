"""CLI entry point for the city compiler."""

from __future__ import annotations

import argparse
import json
import math
import shutil
import sys
from pathlib import Path

import yaml

from . import config
from .frame import Frame

COMMANDS = ["init", "scout", "box", "research", "fetch", "build", "qa"]
CITY_FIRST = {"scout", "box", "research", "fetch", "build", "qa"}  # `<city> <command>`
CONTENT_DIRS = ["activities", "i18n", "landmarks", "missions", "story"]


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="citycompiler",
        description="Offline city data compiler. Subcommands: " + ", ".join(COMMANDS),
    )
    sub = parser.add_subparsers(dest="command", metavar="<command>")

    init = sub.add_parser("init", help="create a city pack skeleton")
    init.add_argument("city")
    init.add_argument("--name", required=True)
    init.add_argument("--country", required=True, help="ISO 3166-1 alpha-2, e.g. DE")
    init.add_argument("--region", default="")
    init.add_argument("--crs", default="EPSG:25832")

    scout = sub.add_parser("scout", help="city research steps (write research/*)")
    scout.add_argument("city")
    scout.add_argument("--step", default="all",
                       help="resolve|districts|metrics|score|map|water|options|all|frame")

    box = sub.add_parser("box", help="define a named working box around a place")
    box.add_argument("city")
    box.add_argument("name")
    box.add_argument("--around", required=True, help="place name for Nominatim")
    box.add_argument("--size", type=float, required=True, help="square edge length in m")

    build = sub.add_parser("build", help="compile build/ from fetched sources")
    build.add_argument("city")
    build.add_argument("--area", required=True, help="pilot|district:<id>|all|box:<name>")
    build.add_argument("--stage", default="",
                       help="force a stage (and everything after it); default: all ready stages")

    research = sub.add_parser("research", help="research tools (landmarks, ...)")
    research.add_argument("city")
    research.add_argument("action", help="landmarks|culture-seed|refs|dims|find")
    research.add_argument("extra", nargs="*", default=[])
    research.add_argument("--area", default="city",
                          help="city|pilot|district:<id> (landmarks)")
    research.add_argument("--write", action="store_true",
                          help="merge into content/landmarks.json (landmarks)")
    research.add_argument("--n", type=int, default=20)

    qa = sub.add_parser("qa", help="geodata QA report (= build --stage qa)")
    qa.add_argument("city")
    qa.add_argument("--area", default="all", help="pilot|district:<id>|all|box:<name>")

    fetch = sub.add_parser("fetch", help="download source data into cities/<c>/cache/")
    fetch.add_argument("city")
    fetch.add_argument("--area", default="pilot", help="pilot|district:<id>|all|box:<name>")
    fetch.add_argument("--only", default="", choices=["", "osm", "buildings", "terrain"],
                       help="restrict to one source kind")
    return parser


# -- init ----------------------------------------------------------------------
# B0.3: default source adapters by country/region. Only registered adapters may appear
# here (a first version wrote the unregistered `osm_extrude`, which broke `fetch`).
DE_STATE_ADAPTERS = {"BY": ("lod2_de_by", "dgm1_de_by"), "NW": ("lod2_de_nw", "dgm1_de_nw"),
                     "HE": ("lod2_de_he", "dgm1_de_he")}
DEFAULT_LOCALE = {"DE": "de", "AT": "de", "CH": "de", "FR": "fr", "IT": "it", "ES": "es", "NL": "nl"}


def default_sources(country: str, region: str) -> dict:
    sources: dict = {"osm": {"method": "overpass"}}
    pair = DE_STATE_ADAPTERS.get(region.upper()) if country.upper() == "DE" else None
    if pair:
        sources["buildings"] = {"adapter": pair[0]}
        sources["terrain"] = {"adapter": pair[1]}
        sources["terrain_background"] = {"adapter": "copernicus_glo30"}
    else:
        # no automated 3D source known: manual folders until an adapter exists (Engine Request)
        sources["buildings"] = {"adapter": "lod2_manual", "params": {
            "folder": "cache/manual/lod2_manual", "fallback_osm": True,
            "licence": "TODO", "attribution": "TODO", "url": "TODO"}}
        sources["terrain"] = {"adapter": "copernicus_glo30"}
    return sources


def new_city_yaml(args: argparse.Namespace) -> dict:
    local = DEFAULT_LOCALE.get(args.country.upper(), "en")
    return {
        "id": args.city,
        "name": args.name,
        "country": args.country.upper(),
        "region": args.region,
        "locales": [local] if local == "en" else [local, "en"],
        "profile": "desktop",
        "seed": 1,
        "frame": {
            "crs": args.crs,
            "origin_e": 0,
            "origin_n": 0,
            "h0": 0,
            "vertical_datum": "synthetic",
            "chunk_size_m": 250,
            "frozen": False,
        },
        "sources": default_sources(args.country, args.region),
        "districts": {"method": "osm_admin", "admin_levels": [10]},
        "pilot": {"selection": None, "ring_l1_m": 250, "ring_l2_m": 2500},
        "art": {"style": "stylized_real"},
        "defaults": {},
    }


def cmd_init(args: argparse.Namespace) -> int:
    import jsonschema

    pack = config.city_dir(args.city)
    if pack.exists() and any(pack.iterdir()):
        print(f"init: {pack} already exists", file=sys.stderr)
        return 1
    data = new_city_yaml(args)
    schema = json.loads((config.ROOT / "schemas" / "city.schema.json").read_text(encoding="utf-8"))
    jsonschema.Draft202012Validator(schema).validate(data)

    (pack / "content").mkdir(parents=True)
    for sub in CONTENT_DIRS:
        (pack / "content" / sub).mkdir()
    (pack / "content" / "facts.json").write_text(json.dumps({"facts": []}, indent=2) + "\n")
    for loc in data["locales"]:
        (pack / "content" / "i18n" / f"{loc}.json").write_text(json.dumps({}, indent=2) + "\n")
    (pack / "districts.json").write_text(json.dumps({"districts": []}, indent=2) + "\n")
    (pack / "ledger.json").write_text(json.dumps({"assets": []}, indent=2) + "\n")
    (pack / "city.yaml").write_text(yaml.safe_dump(data, sort_keys=False), encoding="utf-8")
    retro = config.ROOT / "playbook" / "templates" / "RETRO.md"
    if retro.is_file():
        shutil.copy(retro, pack / "RETRO.md")
    print(f"init: created {pack}")
    return 0


# -- scout ---------------------------------------------------------------------
def _median_in_polygon(grid, polygon) -> float:
    """Median of DEM samples inside polygon (absolute CRS coords); coarse stride."""
    samples: list[float] = []
    stride = max(1, min(grid.rows, grid.cols) // 200)
    for r in range(0, grid.rows, stride):
        for c in range(0, grid.cols, stride):
            if polygon is None or polygon.covers(Point(grid.easting(c), grid.northing(r))):
                samples.append(grid.value(r, c))
    samples.sort()
    if not samples:
        return 0.0
    mid = len(samples) // 2
    return samples[mid] if len(samples) % 2 else (samples[mid - 1] + samples[mid]) / 2


def cmd_research(args: argparse.Namespace) -> int:
    from .process import landmarks as landmarks_mod
    from .process import refs as refs_mod

    if args.action == "landmarks":
        landmarks_mod.run(config.load(args.city), args.area,
                          write=args.write)
        return 0
    if args.action == "refs":
        lm_id = args.extra[0] if args.extra else ""
        if not lm_id:
            print("research refs: landmark id required "
                  "(research refs <lm_id>)")
            return 2
        refs_mod.run(config.load(args.city), lm_id)
        return 0
    if args.action == "find":
        name = " ".join(args.extra) if args.extra else ""
        if not name:
            print('research find: name required (research find "<name>")')
            return 2
        from .process import find as find_mod

        find_mod.run(config.load(args.city), name)
        return 0
    if args.action == "culture-seed":
        from .process import culture as culture_mod

        written = culture_mod.run(config.load(args.city))
        return 0
    if args.action == "dims":
        lm_id = args.extra[0] if args.extra else ""
        if not lm_id:
            print("research dims: landmark id required "
                  "(research dims <lm_id>)")
            return 2
        from .process import dims as dims_mod

        dims_mod.run(config.load(args.city), lm_id, write=args.write)
        return 0
    print(f"research: {args.action!r} not implemented yet")
    return 2


def cmd_scout(args: argparse.Namespace) -> int:
    city = config.load(args.city)
    frame = Frame(city["frame"])
    terrain = city["sources"].get("terrain", {})
    folder = (terrain.get("params") or {}).get("folder")
    from .process import scout as scout_mod

    steps = ("resolve", "districts", "metrics", "score", "map", "water",
             "options", "all", "frame")
    if args.step not in steps:
        print(f"scout: step {args.step!r} not implemented yet")
        return 2
    if args.step in ("all", "resolve"):
        scout_mod.resolve(city)
    if args.step in ("all", "districts"):
        scout_mod.districts(city)
    if args.step in ("all", "metrics"):
        scout_mod.metrics(city)
    if args.step in ("all", "score"):
        scout_mod.score(city)
    if args.step in ("all", "map"):
        scout_mod.map_step(city)
    if args.step in ("all", "water"):
        scout_mod.water_step(city)
    if args.step in ("all", "options"):
        scout_mod.options(city)
    if args.step == "all":
        return 0
    if args.step != "frame":
        return 0
    if not folder:
        print("scout frame: city.yaml sources.terrain has no params.folder; nothing to read")
        return 2

    from shapely.geometry import Point
    from shapely.ops import transform as shp_transform

    from .util import geotiff

    dems = sorted((city.dir / folder).glob("*.tif"))
    if not dems:
        print(f"scout frame: no GeoTIFF in {city.dir / folder}", file=sys.stderr)
        return 2
    grid = geotiff.read(dems[0])
    min_e, min_n, max_e, max_n = grid.extent()
    centre_e, centre_n = (min_e + max_e) / 2, (min_n + max_n) / 2

    hero = config.hero_polygons(city)
    if hero is not None:
        # district geometry is in frame coords -> absolute CRS for the DEM
        hero_abs = shp_transform(lambda x, y, z=None: frame.from_frame(x, 0.0, z)[:2], hero)
        centre = hero_abs.centroid
        centre_e, centre_n = centre.x, centre.y
        in_frame = shp_transform(
            lambda e, n, z=None: frame.to_frame(e, n, frame.h0)[:2], hero_abs)
        h0 = _median_in_polygon(grid, in_frame)
    else:
        h0 = _median_in_polygon(grid, None)

    print(f"scout frame: DEM {dems[0].name} epsg:{grid.epsg} "
          f"extent E {min_e:.0f}..{max_e:.0f} N {min_n:.0f}..{max_n:.0f}")
    print(f"scout frame: suggested origin_e {round(centre_e, -2):.0f}, "
          f"origin_n {round(centre_n, -2):.0f}, h0 {round(h0):.0f}")
    print("scout frame: nothing written (frame values are frozen at G0; edit city.yaml manually)")
    return 0


# -- box -----------------------------------------------------------------------
def _haversine(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 6371000.0 * 2 * math.asin(math.sqrt(a))


CAR_CLASSES = {"motorway", "trunk", "primary", "secondary", "tertiary", "residential",
               "unclassified", "living_street", "service", "road",
               "motorway_link", "trunk_link", "primary_link", "secondary_link", "tertiary_link"}
LM_TAGS = ("tourism", "historic", "man_made", "memorial", "monument")


def resolve_place(place: str) -> tuple[float, float]:
    import requests

    from .sources import osm_overpass

    resp = requests.get(
        "https://nominatim.openstreetmap.org/search",
        params={"q": place, "format": "json", "limit": 1},
        headers={"User-Agent": osm_overpass.user_agent()}, timeout=30)
    resp.raise_for_status()
    rows = resp.json()
    if not rows:
        raise SystemExit(f"box: place not found: {place!r}")
    return float(rows[0]["lat"]), float(rows[0]["lon"])


def cmd_box(args: argparse.Namespace) -> int:
    city = config.load(args.city)
    frame = Frame(city["frame"])
    lat, lon = resolve_place(args.around)
    cx, cz = frame.ll_to_frame(lat, lon)
    half = args.size / 2
    bbox = [cx - half, cz - half, cx + half, cz + half]

    city.data.setdefault("boxes", {})[args.name] = {"frame_bbox": bbox, "src": "tool:box"}
    schema = json.loads((config.ROOT / "schemas" / "city.schema.json").read_text(encoding="utf-8"))
    import jsonschema

    jsonschema.Draft202012Validator(schema).validate(city.data)
    (city.dir / "city.yaml").write_text(yaml.safe_dump(city.data, sort_keys=False), encoding="utf-8")
    print(f"box: {args.name} frame_bbox {bbox} (centre {cx:.0f},{cz:.0f}) -> city.yaml")

    lat0, lon0 = frame.frame_to_ll(bbox[0], bbox[1])
    lat1, lon1 = frame.frame_to_ll(bbox[2], bbox[3])
    s, w, n, e = min(lat0, lat1), min(lon0, lon1), max(lat0, lat1), max(lon0, lon1)
    from .sources import osm_overpass

    body = osm_overpass.query(
        f"[out:json][timeout:60];(way[highway]({s},{w},{n},{e});"
        f'way["man_made"~"^(pier|quay|tower|lighthouse|water_tower)$"]({s},{w},{n},{e});'
        f'nwr["tourism"]({s},{w},{n},{e});nwr["historic"]({s},{w},{n},{e}););out tags geom;')
    features = json.loads(body).get("elements", [])
    road_m = 0.0
    candidates: list[str] = []
    for el in features:
        tags = el.get("tags", {})
        if "highway" in tags and el.get("geometry"):
            pts = el["geometry"]
            dist = sum(_haversine(a["lat"], a["lon"], b["lat"], b["lon"])
                       for a, b in zip(pts, pts[1:]))
            if tags["highway"] in CAR_CLASSES:
                road_m += dist
        elif any(t in tags for t in LM_TAGS):
            name = tags.get("name", f"osm_{el['type']}/{el['id']}")
            label = next((f"{k}={tags[k]}" for k in LM_TAGS if k in tags), "")
            candidates.append(f"{name} ({label})")
    print(f"box: car-road {road_m / 1000:.1f} km, {len(candidates)} landmark candidates")
    for line in candidates[:15]:
        print(f"  - {line}")
    if len(candidates) > 15:
        print(f"  ... and {len(candidates) - 15} more")
    return 0


STAGES = ["terrain_raw", "roads", "water", "terrain_final", "buildings", "ground",
          "props", "pois", "chunks", "minimap", "qa"]
READY_STAGES = {"terrain_raw", "roads", "water", "terrain_final", "buildings",
                "ground", "props", "pois", "chunks", "minimap", "qa"}


def cmd_build(args: argparse.Namespace) -> int:
    city = config.load(args.city)
    if not args.area.startswith("box:") and not config.district_polygons(city):
        # hidden prerequisite found in review: districts must exist before any non-box build
        print("build: no district geometry yet - running `scout --step districts` first")
        rc = cmd_scout(argparse.Namespace(city=args.city, step="districts"))
        if rc != 0:
            return rc
        city = config.load(args.city)
    area = config.resolve_area(city, args.area)
    if args.stage and args.stage not in STAGES:
        print(f"build: stage {args.stage!r} not implemented yet")
        return 2
    stages = STAGES if not args.stage else STAGES[STAGES.index(args.stage):]
    for stage in stages:
        if stage not in READY_STAGES:
            if args.stage and stage == args.stage:
                print(f"build: stage {stage!r} not implemented yet")
                return 2
            break  # pipeline stops at the first stage that is not implemented yet
        if stage == "terrain_raw":
            from .process import terrain_raw

            out = terrain_raw.run_terrain_raw(city, area, city.build_dir / "work")
            print(f"build terrain_raw: {len(out)} chunk files in {city.build_dir / 'work' / 'terrain_raw'}")
        elif stage == "roads":
            from .process import roads

            counts = roads.run_roads(city, area, city.build_dir / "work")
            print(f"build roads: {counts['ways']} ways, road_emitted={counts['road_emitted']}, "
                  f"graph_lcc={counts['graph_lcc']}, ramp_steps={counts['ramp_steps']}")
        elif stage == "water":
            from .process import water

            meta = water.run_water(city, area, city.build_dir / "work")
            print(f"build water: {meta['bodies']} bodies, "
                  f"warnings={len(meta['warnings'])}")
        elif stage == "buildings":
            from .process import buildings

            qa = buildings.run_buildings(city, area, city.build_dir / "work")
            print(f"build buildings: {qa['buildings']} built, "
                  f"{qa['skipped_replaced']} replaced, {qa['matched_osm']} OSM-matched, "
                  f"outward={qa['outward_ratio']}, volume_ok={qa['volume_ok']}/{qa['buildings']}")
        elif stage == "ground":
            from .process import ground

            qa = ground.run_ground(city, area, city.build_dir / "work")
            print(f"build ground: {qa['chunks']} ground.png chunks, "
                  f"{qa['polys']} class polys, "
                  f"classes={qa['classes']}")
        elif stage == "props":
            from .process import props

            qa = props.run_props(city, area, city.build_dir / "work")
            print(f"build props: {qa['props']} props, counts={qa['counts']}, "
                  f"skipped={qa['skipped']}")
        elif stage == "pois":
            from .process import meta as meta_stage

            qa = meta_stage.run_pois(city, area, city.build_dir / "work")
            print(f"build pois: {qa['pois']} POIs, {qa['entrances']} entrances "
                  f"({qa['entrances_mapped']} mapped, "
                  f"{qa['entrances_synthetic']} synthetic), "
                  f"{qa['buildings']} building metas, "
                  f"{qa['landmarks']} landmark anchors")
        elif stage == "chunks":
            from .process import chunks

            qa = chunks.run_chunks(city, area, city.build_dir / "work")
            print(f"build chunks: {qa['chunks']} chunks, "
                  f"total {qa['total_bytes'] / 1e6:.1f} MB, "
                  f"largest {qa['largest']['id']} "
                  f"({qa['largest']['bytes'] / 1e3:.0f} kB)")
        elif stage == "minimap":
            from .process import minimap

            qa = minimap.run_minimap(city, area, city.build_dir / "work")
            print(f"build minimap: {qa['tiles']} tiles "
                  f"per zoom {qa['per_zoom']}, "
                  f"coverage {qa['coverage_bounds']}")
        elif stage == "qa":
            from .process import qa_report

            qa = qa_report.run_qa(city, area, city.build_dir / "work")
        elif stage == "terrain_final":
            from .process import terrain_final

            qa = terrain_final.run_terrain_final(city, area, city.build_dir / "work")
            print(f"build terrain_final: {qa['chunks']} terrain.bin chunks, "
                  f"{qa['water_bodies']} water bodies, {qa['flatten_specs']} flatten specs")
    return 0


def cmd_qa(args: argparse.Namespace) -> int:
    return cmd_build(argparse.Namespace(city=args.city, area=args.area, stage="qa"))


def cmd_fetch(args: argparse.Namespace) -> int:
    from .process import fetch

    return fetch.run_fetch(args.city, args.area, args.only)


def cmd_stub(args: argparse.Namespace) -> int:
    print(f"{args.command}: not implemented")
    return 2


def main(argv: list[str] | None = None) -> int:
    argv = list(sys.argv[1:] if argv is None else argv)
    # per-city commands are `<city> <command> ...` (A1 CLI contract)
    if argv and argv[0] not in COMMANDS and not argv[0].startswith("-") \
            and config.city_dir(argv[0]).is_dir():
        if len(argv) < 2 or argv[1] not in CITY_FIRST:
            print(f"error: unknown command for city {argv[0]!r}", file=sys.stderr)
            return 2
        argv = [argv[1], argv[0], *argv[2:]]

    parser = build_parser()
    args = parser.parse_args(argv)
    if not args.command:
        parser.print_help(sys.stderr)
        return 2
    handlers = {"init": cmd_init, "scout": cmd_scout, "box": cmd_box,
                "build": cmd_build, "research": cmd_research,
                "qa": cmd_qa, "fetch": cmd_fetch}
    try:
        return handlers.get(args.command, cmd_stub)(args)
    except config.ConfigError as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
