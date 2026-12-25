"""Cross-file content checks added by A7.1.

Keep this module separate from validate_lib.py: the shared validator is close
to the repository's 400-line limit.
"""

from __future__ import annotations

import json
import warnings
import xml.etree.ElementTree as ET
from pathlib import Path
from typing import Any

from jsonschema import Draft202012Validator

from validate_common import Error, ROOT, SCHEMAS, jp


def validate_content(
    city_dir: Path,
    city_config: Any = None,
    *,
    repo_root: Path = ROOT,
    schema_root: Path = SCHEMAS,
) -> list[Error]:
    """Run the A7.1 cross-file checks for one city pack."""
    errors: list[Error] = []
    errors.extend(validate_ledger_completeness(city_dir, repo_root=repo_root))
    errors.extend(validate_i18n_coverage(city_dir))
    errors.extend(validate_fact_verification(city_dir))
    errors.extend(validate_business_names(city_dir, city_config, repo_root=repo_root))
    errors.extend(validate_archetype_params(city_dir, schema_root=schema_root))
    errors.extend(validate_step_params(city_dir))
    return errors


def _read_json(path: Path) -> Any | None:
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, UnicodeError, json.JSONDecodeError):
        # The main validator reports parse/schema errors. These checks should
        # not obscure those diagnostics with a second JSON parsing traceback.
        return None


def _ledger_file_paths(ledger_path: Path) -> set[str]:
    data = _read_json(ledger_path)
    if not isinstance(data, dict) or not isinstance(data.get("assets"), list):
        return set()

    paths: set[str] = set()
    for asset in data["assets"]:
        if not isinstance(asset, dict) or not isinstance(asset.get("files"), list):
            continue
        for raw_path in asset["files"]:
            if isinstance(raw_path, str) and raw_path:
                normalized = raw_path.replace("\\", "/")
                while normalized.startswith("./"):
                    normalized = normalized[2:]
                paths.add(normalized)
    return paths


def _check_ledger_scope(
    scan_root: Path,
    ledger_path: Path,
    relative_root: Path,
    errors: list[Error],
    *,
    engine_assets: bool = False,
) -> None:
    if not scan_root.is_dir():
        return

    candidates = []
    for path in sorted(scan_root.rglob("*")):
        if not path.is_file() or path.suffix.lower() == ".json" or path.name == ".gitkeep":
            continue
        # This is documentation about the vehicle JSON definitions, not an
        # imported/used engine asset. Empty-directory .gitkeep files are
        # likewise repository scaffolding rather than content.
        if engine_assets and path.name.lower() == "readme.md":
            continue
        candidates.append(path)

    if not candidates:
        return

    ledger_paths = _ledger_file_paths(ledger_path)
    for path in candidates:
        relative = path.relative_to(relative_root).as_posix()
        if relative not in ledger_paths:
            if ledger_path.is_file():
                reason = "no matching asset.files entry in ledger.json"
            else:
                reason = "matching ledger.json is missing"
            errors.append(Error(path, "$", reason))


def validate_ledger_completeness(city_dir: Path, *, repo_root: Path = ROOT) -> list[Error]:
    """Require each non-JSON payload to appear in its matching asset ledger."""
    errors: list[Error] = []
    engine_assets = repo_root / "engine" / "assets"
    _check_ledger_scope(
        engine_assets,
        engine_assets / "ledger.json",
        engine_assets,
        errors,
        engine_assets=True,
    )
    _check_ledger_scope(
        city_dir / "content",
        city_dir / "ledger.json",
        city_dir,
        errors,
    )
    return errors


def _leaf_keys(value: Any, prefix: tuple[str, ...] = ()) -> set[str]:
    """Return dotted paths to leaves, supporting both nested and flat locales."""
    if isinstance(value, dict):
        keys: set[str] = set()
        for key, child in value.items():
            keys.update(_leaf_keys(child, (*prefix, str(key))))
        return keys
    if not prefix:
        return set()
    return {".".join(prefix)}


def validate_i18n_coverage(city_dir: Path) -> list[Error]:
    """Every locale must contain the same leaf keys, regardless of nesting."""
    errors: list[Error] = []
    locale_dir = city_dir / "content" / "i18n"
    if not locale_dir.is_dir():
        return errors

    locale_data: dict[str, tuple[Path, set[str]]] = {}
    for path in sorted(locale_dir.glob("*.json")):
        data = _read_json(path)
        if isinstance(data, dict):
            locale_data[path.stem] = (path, _leaf_keys(data))

    all_keys: set[str] = set()
    for _path, keys in locale_data.values():
        all_keys.update(keys)

    for locale, (path, keys) in sorted(locale_data.items()):
        for missing in sorted(all_keys - keys):
            errors.append(
                Error(path, missing, f"key '{missing}' missing in locale '{locale}'")
            )
    return errors


def validate_fact_verification(city_dir: Path) -> list[Error]:
    """Apply A7.1 source-quality rules on top of the facts schema."""
    errors: list[Error] = []
    path = city_dir / "content" / "facts.json"
    data = _read_json(path)
    if not isinstance(data, dict) or not isinstance(data.get("facts"), list):
        return errors

    for index, fact in enumerate(data["facts"]):
        if not isinstance(fact, dict):
            continue
        sources = fact.get("sources")
        if not isinstance(sources, list):
            continue
        qualities = [
            source.get("quality")
            for source in sources
            if isinstance(source, dict) and isinstance(source.get("quality"), str)
        ]
        used_in = fact.get("used_in")
        is_used = isinstance(used_in, list) and bool(used_in)
        if is_used and fact.get("sensitivity") != "none" and "A" not in qualities:
            errors.append(
                Error(
                    path,
                    f"facts.{index}.sources",
                    "fact with non-none sensitivity requires at least one quality-A source",
                )
            )
        if qualities and all(quality == "C" for quality in qualities):
            if fact.get("verified") is not False:
                errors.append(
                    Error(
                        path,
                        f"facts.{index}.verified",
                        "verified fact needs a quality A/B source; facts with only quality-C sources must set verified=false",
                    )
                )
    return errors


def _configured_osm_extract(city_config: Any) -> Path | None:
    if not isinstance(city_config, dict):
        return None
    sources = city_config.get("sources")
    osm = sources.get("osm") if isinstance(sources, dict) else None
    extract = osm.get("extract") if isinstance(osm, dict) else None
    return Path(extract) if isinstance(extract, str) and extract else None


def _osm_xml_files(city_dir: Path, city_config: Any) -> tuple[list[Path], bool]:
    candidates: set[Path] = set()
    configured = _configured_osm_extract(city_config)
    if configured is not None:
        configured_path = configured if configured.is_absolute() else city_dir / configured
        if configured_path.is_file() and (
            configured_path.name.endswith(".osm") or configured_path.name.endswith(".osm.xml")
        ):
            candidates.add(configured_path)

    cache_dir = city_dir / "cache"
    has_pbf = False
    if cache_dir.is_dir():
        for path in cache_dir.rglob("*"):
            if not path.is_file():
                continue
            if path.name.endswith(".osm") or path.name.endswith(".osm.xml"):
                candidates.add(path)
            elif path.name.endswith(".pbf"):
                has_pbf = True
    return sorted(candidates), has_pbf


def _read_osm_names(paths: list[Path], errors: list[Error]) -> dict[str, str]:
    names: dict[str, str] = {}
    for path in paths:
        try:
            for _event, element in ET.iterparse(path, events=("end",)):
                if element.tag == "tag" and element.attrib.get("k") == "name":
                    value = element.attrib.get("v", "").strip()
                    if value:
                        names.setdefault(value.casefold(), value)
                element.clear()
        except (OSError, ET.ParseError) as exc:
            errors.append(Error(path, "$", f"cannot read cached OSM XML: {exc}"))
    return names


def _brand_names(brands_path: Path, errors: list[Error]) -> dict[str, str]:
    try:
        lines = brands_path.read_text(encoding="utf-8").splitlines()
    except OSError as exc:
        errors.append(Error(brands_path, "$", f"cannot read brand denylist: {exc}"))
        return {}

    brands: dict[str, str] = {}
    for line in lines:
        value = line.split("#", 1)[0].strip()
        if value:
            brands.setdefault(value.casefold(), value)
    return brands


def validate_business_names(
    city_dir: Path,
    city_config: Any = None,
    *,
    repo_root: Path = ROOT,
) -> list[Error]:
    """Reject business names that reuse OSM names or the maintained brand list."""
    errors: list[Error] = []
    path = city_dir / "content" / "businesses.json"
    if not path.is_file():
        return errors

    data = _read_json(path)
    if not isinstance(data, dict) or not isinstance(data.get("businesses"), list):
        return errors
    named_businesses = [
        (index, business, business.get("name", "").strip())
        for index, business in enumerate(data["businesses"])
        if isinstance(business, dict) and isinstance(business.get("name"), str)
        and business.get("name", "").strip()
    ]
    if not named_businesses:
        return errors

    brands = _brand_names(repo_root / "tools" / "data" / "brands.txt", errors)
    osm_files, has_pbf = _osm_xml_files(city_dir, city_config)
    if osm_files:
        osm_names = _read_osm_names(osm_files, errors)
    else:
        osm_names = {}
        if has_pbf:
            reason = "cached OSM extract is PBF; OSM-name collision check requires XML and was skipped"
        else:
            reason = "no cached OSM XML extract found; OSM-name collision check was skipped"
        warnings.warn(f"{city_dir}: {reason}", RuntimeWarning, stacklevel=2)

    for index, business, name in named_businesses:
        normalized = name.casefold()
        if normalized in brands:
            errors.append(
                Error(
                    path,
                    f"businesses.{index}.name",
                    f"business name '{name}' matches brand denylist entry '{brands[normalized]}'",
                )
            )
        if normalized in osm_names:
            errors.append(
                Error(
                    path,
                    f"businesses.{index}.name",
                    f"business name '{name}' matches OSM name '{osm_names[normalized]}'",
                )
            )
    return errors


_PLACE_SCHEMA: dict[str, Any] = {
    "type": "object",
    "oneOf": [
        {"required": ["poi"]},
        {"required": ["osm"]},
        {"required": ["landmark"]},
        {"required": ["entrance"]},
        {"required": ["pos", "src"]},
    ],
    "properties": {
        "poi": {"type": "string", "pattern": "^poi_[a-z0-9_]+$"},
        "osm": {"type": "string", "pattern": "^[nwr]/[0-9]+$"},
        "landmark": {"type": "string", "pattern": "^lm_[a-z0-9_]+$"},
        "entrance": {"type": "string", "pattern": "^ent_[a-z0-9_]+$"},
        "pos": {
            "type": "array",
            "items": {"type": "number"},
            "minItems": 2,
            "maxItems": 2,
        },
        "src": {"type": "string", "pattern": "^(picker|tool):"},
        "offset": {
            "type": "array",
            "items": {"type": "number"},
            "minItems": 2,
            "maxItems": 2,
        },
        "y": {"type": ["number", "null"]},
    },
    "additionalProperties": False,
}
_TARGET_SCHEMA: dict[str, Any] = {
    "type": "object",
    "oneOf": [{"required": ["landmark"]}, {"required": ["poi"]}],
    "properties": {
        "landmark": {"type": "string", "pattern": "^lm_[a-z0-9_]+$"},
        "poi": {"type": "string", "pattern": "^poi_[a-z0-9_]+$"},
    },
    "additionalProperties": False,
}
_STRING = {"type": "string", "minLength": 1}
_POSITIVE_NUMBER = {"type": "number", "exclusiveMinimum": 0}
_STEP_ID = {"type": "string", "pattern": "^s[0-9]+[a-z]?$"}


def _params_schema(
    required: list[str], properties: dict[str, Any], *, extra: bool = False
) -> dict[str, Any]:
    return {
        "type": "object",
        "required": required,
        "properties": properties,
        "additionalProperties": extra,
    }


STEP_PARAM_SCHEMAS: dict[str, dict[str, Any]] = {
    "go_to": _params_schema(
        ["target"],
        {
            "target": _PLACE_SCHEMA,
            "radius": _POSITIVE_NUMBER,
            "mode": {"enum": ["any", "on_foot", "vehicle"]},
        },
    ),
    "enter_vehicle": _params_schema(["vehicle"], {"vehicle": _STRING}),
    "exit_vehicle": _params_schema([], {}),
    "checkpoints": _params_schema(
        ["points"],
        {
            "points": {"type": "array", "items": _PLACE_SCHEMA, "minItems": 1},
            "ordered": {"type": "boolean"},
            "radius": _POSITIVE_NUMBER,
        },
    ),
    "deliver": _params_schema(
        ["item", "from", "to"],
        {
            "item": _STRING,
            "from": _PLACE_SCHEMA,
            "to": _PLACE_SCHEMA,
            "fragile": {"type": "boolean"},
        },
    ),
    "collect": {
        "type": "object",
        "required": ["count"],
        "properties": {
            "items": {"type": "array", "items": _PLACE_SCHEMA, "minItems": 1},
            "set": {"type": "string", "pattern": "^cs_[a-z0-9_]+$"},
            "count": {"type": "integer", "minimum": 1},
        },
        "oneOf": [{"required": ["items"]}, {"required": ["set"]}],
        "additionalProperties": False,
    },
    "talk": _params_schema(
        ["character", "dialogue"],
        {
            "character": {"type": "string", "pattern": "^ch_[a-z0-9_]+$"},
            "dialogue": {"type": "string", "pattern": "^dlg_[a-z0-9_]+$"},
        },
    ),
    "interact": _params_schema(
        ["target", "label_key"],
        {"target": _PLACE_SCHEMA, "label_key": _STRING},
    ),
    "photo": _params_schema(
        ["target"],
        {
            "target": _TARGET_SCHEMA,
            "min_screen_frac": {
                "type": "number",
                "minimum": 0,
                "maximum": 1,
            },
        },
    ),
    "park": _params_schema(
        ["spot", "heading_deg"],
        {
            "spot": _PLACE_SCHEMA,
            "heading_deg": {"type": "number", "minimum": 0, "exclusiveMaximum": 360},
            "pos_tol": {"type": "number", "minimum": 0},
            "yaw_tol": {"type": "number", "minimum": 0},
            "speed_max": {"type": "number", "minimum": 0},
        },
    ),
    "wait": _params_schema(["seconds"], {"seconds": _POSITIVE_NUMBER}),
    "activity": _params_schema(
        ["activity"],
        {
            "activity": {"type": "string", "pattern": "^act_[a-z0-9_]+$"},
            "min_medal": {"enum": ["bronze", "silver", "gold"]},
        },
    ),
    "cutscene": _params_schema(
        ["shots"],
        {
            "shots": {
                "type": "array",
                "minItems": 1,
                "items": _params_schema(
                    ["place", "look_at", "seconds"],
                    {
                        "place": _PLACE_SCHEMA,
                        "look_at": _PLACE_SCHEMA,
                        "seconds": _POSITIVE_NUMBER,
                    },
                ),
            },
            "dialogue": {"type": "string", "pattern": "^dlg_[a-z0-9_]+$"},
        },
    ),
    "spawn": _params_schema(
        ["entity", "at", "id"],
        {
            "entity": _STRING,
            "at": _PLACE_SCHEMA,
            "id": _STRING,
            "heading_deg": {
                "type": "number",
                "minimum": 0,
                "exclusiveMaximum": 360,
            },
        },
    ),
    "set_flag": _params_schema(["flag", "value"], {"flag": _STRING, "value": {}}),
    "if_flag": _params_schema(
        ["flag", "then"],
        {
            "flag": _STRING,
            "then": {"type": "array", "items": _STEP_ID},
            "else": {"type": "array", "items": _STEP_ID},
        },
    ),
}


def _validate_with_schema(
    path: Path,
    instance: Any,
    schema: dict[str, Any],
    prefix: str,
) -> list[Error]:
    errors: list[Error] = []
    try:
        validator = Draft202012Validator(schema)
        validation_errors = validator.iter_errors(instance)
        for error in sorted(
            validation_errors,
            key=lambda item: [str(part) for part in item.absolute_path],
        ):
            errors.append(
                Error(path, jp(prefix, *error.absolute_path) or prefix, error.message)
            )
    except Exception as exc:  # noqa: BLE001 - malformed hand-authored schema
        errors.append(Error(path, prefix, f"invalid params schema: {exc}"))
    return errors


def validate_archetype_params(
    city_dir: Path, *, schema_root: Path = SCHEMAS
) -> list[Error]:
    """Validate activity params whenever their archetype schema is available."""
    errors: list[Error] = []
    activity_dir = city_dir / "content" / "activities"
    if not activity_dir.is_dir():
        return errors

    for path in sorted(activity_dir.glob("*.json")):
        data = _read_json(path)
        if not isinstance(data, dict):
            continue
        archetype = data.get("archetype")
        if not isinstance(archetype, str) or "params" not in data:
            continue
        schema_path = schema_root / "archetypes" / f"{archetype}.json"
        if not schema_path.is_file():
            continue
        try:
            schema = json.loads(schema_path.read_text(encoding="utf-8"))
        except (OSError, UnicodeError, json.JSONDecodeError) as exc:
            errors.append(
                Error(schema_path, "$", f"cannot read archetype params schema: {exc}")
            )
            continue
        errors.extend(_validate_with_schema(path, data["params"], schema, "params"))
    return errors


def validate_step_params(city_dir: Path) -> list[Error]:
    """Validate mission/activity step params against the A5.2 step vocabulary."""
    errors: list[Error] = []
    for content_type in ("missions", "activities"):
        content_dir = city_dir / "content" / content_type
        if not content_dir.is_dir():
            continue
        for path in sorted(content_dir.glob("*.json")):
            data = _read_json(path)
            if not isinstance(data, dict) or not isinstance(data.get("steps"), list):
                continue
            for index, step in enumerate(data["steps"]):
                if not isinstance(step, dict):
                    continue
                step_type = step.get("type")
                step_path = f"steps.{index}.params"
                if not isinstance(step_type, str) or step_type not in STEP_PARAM_SCHEMAS:
                    errors.append(
                        Error(path, f"steps.{index}.type", f"unknown step type '{step_type}'")
                    )
                    continue
                params = step.get("params")
                if not isinstance(params, dict):
                    errors.append(Error(path, step_path, "step params must be an object"))
                    continue
                errors.extend(
                    _validate_with_schema(
                        path, params, STEP_PARAM_SCHEMAS[step_type], step_path
                    )
                )
    return errors
