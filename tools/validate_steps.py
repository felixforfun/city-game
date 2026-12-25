"""A5.2 mission/activity step parameter schemas and validation."""

from __future__ import annotations

from pathlib import Path
from typing import Any

from validate_common import Error, jp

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
