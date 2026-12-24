"""City pack validation: schemas, references, i18n and fact rules."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from jsonschema import Draft202012Validator

from validate_common import (
    FACT_REF_RE,
    GLOBS,
    ROOT,
    SCHEMAS,
    Error,
    build_ids,
    check_duplicates,
    ids_from,
    is_place,
    jp,
    load_data,
    schema_validate,
    walk,
)

def validate_city(city_dir: Path) -> tuple[list[Error], int]:
    errors: list[Error] = []
    if not (city_dir / "city.yaml").exists():
        errors.append(Error(city_dir / "city.yaml", "$", "city.yaml is missing"))
        return errors, 0

    files: list[tuple[Path, str]] = []
    for pattern, schema_name in GLOBS:
        for path in sorted(city_dir.glob(pattern)):
            if path.is_file():
                files.append((path, schema_name))

    docs: dict[Path, Any] = {}
    for path, schema_name in files:
        data = load_data(path, errors)
        if data is None:
            continue
        docs[path] = data
        schema_validate(data, schema_name, path, errors)

    def by_schema(name: str) -> list[tuple[Path, Any]]:
        return [(path, docs[path]) for path, schema in files if schema == name and path in docs]

    data_sets = {
        "landmark": set(),
        "activity": set(),
        "mission": set(),
        "character": set(),
        "dialogue": set(),
        "fact": set(),
        "asset": set(),
        "district": set(),
        "spawn": set(),
        "vehicle_spot": set(),
        "collectible_set": set(),
        "collectible": set(),
        "easter_egg": set(),
    }

    city_path = city_dir / "city.yaml"
    city_doc = docs.get(city_path, {})
    locales: list[str] = []
    if isinstance(city_doc, dict) and isinstance(city_doc.get("locales"), list):
        locales = [str(x) for x in city_doc["locales"]]
    for path, data in by_schema("districts"):
        ids = ids_from(data, "districts")
        check_duplicates(ids, path, "districts.id", errors)
        data_sets["district"].update(ids)
    for path, data in by_schema("landmarks"):
        ids = ids_from(data, "landmarks")
        check_duplicates(ids, path, "landmarks.id", errors)
        data_sets["landmark"].update(ids)
    for path, data in by_schema("activity"):
        if isinstance(data, dict) and isinstance(data.get("id"), str):
            data_sets["activity"].add(data["id"])
    for path, data in by_schema("mission"):
        if isinstance(data, dict) and isinstance(data.get("id"), str):
            data_sets["mission"].add(data["id"])
    for path, data in by_schema("story"):
        if not isinstance(data, dict):
            continue
        check_duplicates(ids_from(data, "characters"), path, "characters.id", errors)
        data_sets["character"].update(ids_from(data, "characters"))
        check_duplicates(ids_from(data, "dialogues"), path, "dialogues.id", errors)
        data_sets["dialogue"].update(ids_from(data, "dialogues"))
    for path, data in by_schema("facts"):
        ids = ids_from(data, "facts")
        check_duplicates(ids, path, "facts.id", errors)
        data_sets["fact"].update(ids)
    for path, data in by_schema("ledger"):
        ids = ids_from(data, "assets")
        check_duplicates(ids, path, "assets.id", errors)
        data_sets["asset"].update(ids)
    for path, data in by_schema("world"):
        if not isinstance(data, dict):
            continue
        for key, set_key in (("spawns", "spawn"), ("vehicle_spots", "vehicle_spot"), ("easter_eggs", "easter_egg")):
            ids = ids_from(data, key)
            check_duplicates(ids, path, f"{key}.id", errors)
            data_sets[set_key].update(ids)
    for path, data in by_schema("collectibles"):
        if not isinstance(data, dict):
            continue
        check_duplicates(ids_from(data, "sets"), path, "sets.id", errors)
        data_sets["collectible_set"].update(ids_from(data, "sets"))
        for s_idx, collectible_set in enumerate(data.get("sets", [])):
            if not isinstance(collectible_set, dict):
                continue
            item_ids = ids_from(collectible_set, "items")
            check_duplicates(item_ids, path, f"sets.{s_idx}.items.id", errors)
            data_sets["collectible"].update(item_ids)

    build = build_ids(city_dir)

    # i18n referenced keys and locale completeness
    locales_dir = city_dir / "content" / "i18n"
    locale_keys: dict[str, set[str]] = {}
    for locale in locales:
        lpath = locales_dir / f"{locale}.json"
        if not lpath.exists():
            errors.append(Error(lpath, "$", f"missing locale file for '{locale}'"))
            continue
        if isinstance(docs.get(lpath), dict):
            locale_keys[locale] = set(docs[lpath].keys())
    for path in sorted(locales_dir.glob("*.json")) if locales_dir.is_dir() else []:
        locale = path.stem
        if locale not in locales and path in docs and isinstance(docs[path], dict):
            locale_keys[locale] = set(docs[path].keys())
    all_locale_keys = set().union(*locale_keys.values()) if locale_keys else set()
    for path in sorted(locales_dir.glob("*.json")) if locales_dir.is_dir() else []:
        locale = path.stem
        if locale in locale_keys:
            for key in sorted(all_locale_keys - locale_keys[locale]):
                errors.append(Error(path, key, f"key missing in locale '{locale}'"))

    referenced_keys: list[tuple[Path, str, str]] = []
    fact_refs: list[tuple[Path, str, str]] = []
    used_in_refs: list[tuple[Path, str, str]] = []
    known_id_map = {
        "lm_": "landmark",
        "act_": "activity",
        "ms_": "mission",
        "ch_": "character",
        "dlg_": "dialogue",
        "fact_": "fact",
        "asset_": "asset",
        "cs_": "collectible_set",
        "col_": "collectible",
        "sp_": "spawn",
        "vs_": "vehicle_spot",
        "egg_": "easter_egg",
    }

    def check_id(kind: str, value: str, file: Path, path: str) -> None:
        if kind == "poi":
            if build is not None and value not in build["poi"]:
                errors.append(Error(file, path, f"unknown POI '{value}'"))
            return
        if kind == "entrance":
            if build is not None and value not in build["entrance"]:
                errors.append(Error(file, path, f"unknown entrance '{value}'"))
            return
        if value not in data_sets[kind]:
            errors.append(Error(file, path, f"unknown {kind} '{value}'"))

    for path, schema_name in files:
        if schema_name == "i18n" or path not in docs:
            continue
        data = docs[path]
        for node_path, node in walk(data):
            if isinstance(node, dict):
                if schema_name in ("story", "world") and isinstance(node.get("key"), str):
                    referenced_keys.append((path, jp(node_path, "key"), node["key"]))
                if isinstance(node.get("fact"), str) and node["fact"].startswith("fact_"):
                    fact_refs.append((path, jp(node_path, "fact"), node["fact"]))
                if isinstance(node.get("facts"), list):
                    for idx, fact_id in enumerate(node["facts"]):
                        if isinstance(fact_id, str):
                            fact_refs.append((path, jp(node_path, "facts", idx), fact_id))
                for key, value in node.items():
                    if key.endswith("_key") and isinstance(value, str):
                        referenced_keys.append((path, jp(node_path, key), value))
                if is_place(node):
                    for kind in ("poi", "landmark", "entrance"):
                        if isinstance(node.get(kind), str):
                            check_id(kind, node[kind], path, jp(node_path, kind))
                if isinstance(node.get("district"), str):
                    check_id("district", node["district"], path, jp(node_path, "district"))

        if schema_name == "city" and isinstance(data, dict):
            for wb_idx, water in enumerate(data.get("water_bodies", []) or []):
                if not isinstance(water, dict):
                    continue
                source = water.get("level_source")
                if isinstance(source, str) and source.startswith("gauge:"):
                    fact_refs.append(
                        (path, jp("water_bodies", wb_idx, "level_source"), source.split(":", 1)[1])
                    )
        if schema_name == "landmarks" and isinstance(data, dict):
            for l_idx, lm in enumerate(data.get("landmarks", [])):
                if not isinstance(lm, dict):
                    continue
                base = f"landmarks.{l_idx}"
                for r_idx, asset_id in enumerate(lm.get("references", []) or []):
                    if isinstance(asset_id, str):
                        check_id("asset", asset_id, path, jp(base, "references", r_idx))
                for h_idx, mission_id in enumerate(lm.get("mission_hooks", []) or []):
                    if isinstance(mission_id, str):
                        check_id("mission", mission_id, path, jp(base, "mission_hooks", h_idx))
                model = lm.get("model")
                if isinstance(model, dict) and isinstance(model.get("spec"), str):
                    spec_path = city_dir / "content" / model["spec"]
                    if not spec_path.is_file():
                        errors.append(Error(path, jp(base, "model.spec"), f"spec file not found: {model['spec']}"))
        if schema_name == "activity" and isinstance(data, dict):
            medals = data.get("medals")
            if isinstance(medals, dict):
                b, s, g = medals.get("bronze"), medals.get("silver"), medals.get("gold")
                if all(isinstance(x, (int, float)) for x in (b, s, g)):
                    ok = b > s > g if medals.get("better") == "lower" else b < s < g
                    if not ok:
                        errors.append(Error(path, "medals", "medals are not ordered bronze/silver/gold"))
            archetype = data.get("archetype")
            params_path = SCHEMAS / "archetypes" / f"{archetype}.json"
            if isinstance(archetype, str) and params_path.exists():
                schema = json.loads(params_path.read_text(encoding="utf-8"))
                for err in Draft202012Validator(schema).iter_errors(data.get("params")):
                    errors.append(Error(path, jp("params", *err.absolute_path) or "params", err.message))
            for idx, req in enumerate(data.get("requires", []) or []):
                if isinstance(req, str):
                    kind = "mission" if req.startswith("ms_") else "activity"
                    check_id(kind, req, path, f"requires.{idx}")
        if schema_name == "mission" and isinstance(data, dict):
            if isinstance(data.get("giver"), str):
                check_id("character", data["giver"], path, "giver")
            for idx, req in enumerate(data.get("requires", []) or []):
                if isinstance(req, str):
                    kind = "mission" if req.startswith("ms_") else "activity"
                    check_id(kind, req, path, f"requires.{idx}")
            rewards = data.get("rewards", {})
            unlock = rewards.get("unlock", {}) if isinstance(rewards, dict) else {}
            if isinstance(unlock, dict):
                for idx, act_id in enumerate(unlock.get("activities", []) or []):
                    check_id("activity", str(act_id), path, f"rewards.unlock.activities.{idx}")
                for idx, spawn_id in enumerate(unlock.get("spawns", []) or []):
                    check_id("spawn", str(spawn_id), path, f"rewards.unlock.spawns.{idx}")
                for idx, dist_id in enumerate(unlock.get("districts", []) or []):
                    check_id("district", str(dist_id), path, f"rewards.unlock.districts.{idx}")
            for s_idx, step in enumerate(data.get("steps", []) or []):
                if not isinstance(step, dict) or not isinstance(step.get("params"), dict):
                    continue
                params = step["params"]
                for p_idx, node in walk(params, f"steps.{s_idx}.params"):
                    if not isinstance(node, dict):
                        continue
                    for key, kind in (
                        ("character", "character"),
                        ("dialogue", "dialogue"),
                        ("activity", "activity"),
                        ("set", "collectible_set"),
                    ):
                        if isinstance(node.get(key), str):
                            check_id(kind, node[key], path, jp(p_idx, key))
        if schema_name == "story" and isinstance(data, dict):
            for c_idx, character in enumerate(data.get("characters", []) or []):
                if isinstance(character, dict) and isinstance(character.get("portrait"), str):
                    check_id("asset", character["portrait"], path, f"characters.{c_idx}.portrait")
            for d_idx, dialogue in enumerate(data.get("dialogues", []) or []):
                if not isinstance(dialogue, dict):
                    continue
                for l_idx, line in enumerate(dialogue.get("lines", []) or []):
                    if isinstance(line, dict) and isinstance(line.get("speaker"), str):
                        speaker = line["speaker"]
                        if speaker.startswith("ch_"):
                            check_id("character", speaker, path, f"dialogues.{d_idx}.lines.{l_idx}.speaker")
                for c_idx, choice in enumerate(dialogue.get("choices", []) or []):
                    if isinstance(choice, dict) and isinstance(choice.get("next"), str):
                        if choice["next"].startswith("dlg_"):
                            check_id("dialogue", choice["next"], path, f"dialogues.{d_idx}.choices.{c_idx}.next")
        if schema_name == "businesses" and isinstance(data, dict):
            for b_idx, business in enumerate(data.get("businesses", []) or []):
                if isinstance(business, dict) and isinstance(business.get("poi"), str):
                    check_id("poi", business["poi"], path, f"businesses.{b_idx}.poi")
        if schema_name == "facts" and isinstance(data, dict):
            for f_idx, fact in enumerate(data.get("facts", []) or []):
                if not isinstance(fact, dict):
                    continue
                if fact.get("verified") is True:
                    sources = fact.get("sources", []) if isinstance(fact.get("sources"), list) else []
                    qualities = [s.get("quality") for s in sources if isinstance(s, dict)]
                    ab = sum(1 for q in qualities if q in ("A", "B"))
                    c = sum(1 for q in qualities if q == "C")
                    if ab < 1 and c < 2:
                        errors.append(Error(path, f"facts.{f_idx}.sources", "verified fact needs a quality A/B source or at least two quality C sources"))
                for u_idx, used in enumerate(fact.get("used_in", []) or []):
                    if isinstance(used, str):
                        used_in_refs.append((path, f"facts.{f_idx}.used_in.{u_idx}", used))

    # Resolve i18n keys in every locale
    for path, key_path, key in referenced_keys:
        for locale in locales:
            if locale in locale_keys and key not in locale_keys[locale]:
                errors.append(Error(path, key_path, f"i18n key '{key}' missing in locale '{locale}'"))

    # Resolve facts
    facts_by_id: dict[str, tuple[Path, int, dict]] = {}
    for path, data in by_schema("facts"):
        if isinstance(data, dict):
            for f_idx, fact in enumerate(data.get("facts", []) or []):
                if isinstance(fact, dict) and isinstance(fact.get("id"), str):
                    facts_by_id[fact["id"]] = (path, f_idx, fact)
    for path, ref_path, fact_id in fact_refs:
        if fact_id not in data_sets["fact"]:
            errors.append(Error(path, ref_path, f"unknown fact '{fact_id}'"))
        elif facts_by_id.get(fact_id, (None, 0, {}))[2].get("verified") is not True:
            errors.append(Error(path, ref_path, f"fact '{fact_id}' is not verified"))

    # Resolve fact used_in references
    for path, ref_path, used in used_in_refs:
        if used.startswith("world."):
            continue
        kind = None
        for prefix, map_kind in known_id_map.items():
            if used.startswith(prefix):
                kind = map_kind
                break
        if used.startswith("poi_"):
            kind = "poi"
        elif used.startswith("ent_"):
            kind = "entrance"
        if kind:
            if kind == "poi" or kind == "entrance":
                check_id(kind, used, path, ref_path)
            elif used not in data_sets[kind]:
                errors.append(Error(path, ref_path, f"unknown {kind} '{used}'"))

    # Markdown fact citations
    md_files = sorted((city_dir / "research").glob("*.md")) if (city_dir / "research").is_dir() else []
    bible = city_dir / "content" / "story" / "bible.md"
    if bible.is_file():
        md_files.append(bible)
    for md in md_files:
        try:
            text = md.read_text(encoding="utf-8")
        except Exception as exc:  # noqa: BLE001
            errors.append(Error(md, "$", f"cannot read markdown: {exc}"))
            continue
        for match in FACT_REF_RE.finditer(text):
            fact_id = match.group(1)
            if fact_id not in data_sets["fact"]:
                line = text.count("\n", 0, match.start()) + 1
                errors.append(Error(md, f"line {line}", f"unknown fact '{fact_id}'"))

    return errors, len(files)


