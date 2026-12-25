"""Load-mode metadata for the exercise catalog.

Most catalog rows have exactly one load type (strength ``weight_reps`` or a
cardio duration type).  A few cardio machines are also a legitimate resistance
exercise: the rowing machine is the canonical example.  Instead of shipping a
second, unrelated catalog row for the same machine (which is how the old
"Гребной тренажёр" vs "Гребной тренажер" duplicate appeared), the catalog row
declares every mode it supports and the actual type is chosen per workout /
template exercise.

This module is dependency-free so both the Pydantic schemas and the workout
services can import it without creating a circular import.
"""

from __future__ import annotations

from typing import Any, Iterable, Optional

CARDIO_EXERCISE_TYPES = ("duration_only", "duration_distance")
STRENGTH_EXERCISE_TYPE = "weight_reps"
KNOWN_LOAD_TYPES = (STRENGTH_EXERCISE_TYPE, *CARDIO_EXERCISE_TYPES)

EXERCISE_TYPE_LABELS = {
    STRENGTH_EXERCISE_TYPE: "Сила",
    "duration_only": "Кардио",
    "duration_distance": "Кардио",
}


def is_cardio_type(exercise_type: Optional[str]) -> bool:
    return (exercise_type or STRENGTH_EXERCISE_TYPE) in CARDIO_EXERCISE_TYPES


def exercise_type_label(exercise_type: Optional[str]) -> str:
    return EXERCISE_TYPE_LABELS.get(
        exercise_type or STRENGTH_EXERCISE_TYPE,
        "Сила" if not is_cardio_type(exercise_type) else "Кардио",
    )


def normalize_catalog_name(name: Optional[str]) -> str:
    """Case-fold, collapse whitespace and fold ё → е for identity checks.

    ``Гребной тренажёр`` and ``Гребной тренажер`` are the same exercise; the
    letter ё is optional in Russian typing and legacy rows often omitted it.
    """
    text = str(name or "").casefold().replace("ё", "е")
    return " ".join(text.split())


# Cardio machines that also work as a resistance/strength exercise.  Targets
# are only used when the row is logged with ``weight_reps``; the cardio mode
# keeps its usual soft cardio-muscle contribution.
HYBRID_STRENGTH_PROFILES: dict[str, dict[str, Any]] = {
    "rower": {
        "targets": [
            {"muscle_group": "back", "region": None, "role": "primary"},
            {"muscle_group": "quadriceps", "region": "quadriceps_rectus", "role": "secondary"},
            {"muscle_group": "glutes", "region": "glute_maximus", "role": "secondary"},
            {"muscle_group": "hamstrings", "region": "hamstrings_mid", "role": "secondary"},
            {"muscle_group": "abs", "region": "rectus_abdominis", "role": "secondary"},
            {"muscle_group": "forearms", "region": "forearm_flexors", "role": "secondary"},
        ],
    },
}


def _value(row: Any, key: str, default: Any = None) -> Any:
    if isinstance(row, dict):
        return row.get(key, default)
    return getattr(row, key, default)


def is_hybrid_row(row: Any) -> bool:
    """True for a global cardio row that also supports a strength mode."""
    if row is None:
        return False
    if _value(row, "user_id") is not None:
        return False
    equipment = str(_value(row, "equipment") or "").strip().lower()
    if equipment not in HYBRID_STRENGTH_PROFILES:
        return False
    muscle_group = _value(row, "muscle_group")
    primary_type = _value(row, "exercise_type") or STRENGTH_EXERCISE_TYPE
    return muscle_group == "cardio" and is_cardio_type(primary_type)


def available_exercise_types(row: Any) -> tuple[str, ...]:
    """All load types this catalog row can be logged with, primary first."""
    if row is None:
        return (STRENGTH_EXERCISE_TYPE,)
    primary = _value(row, "exercise_type") or STRENGTH_EXERCISE_TYPE
    if is_hybrid_row(row):
        return (primary, STRENGTH_EXERCISE_TYPE)
    return (primary,)


def exercise_type_is_available(row: Any, exercise_type: Optional[str]) -> bool:
    return (exercise_type or STRENGTH_EXERCISE_TYPE) in available_exercise_types(row)


def resolve_exercise_type(row: Any, requested: Optional[str]) -> str:
    """Pick the effective type for a catalog row.

    - no request → the row's own type;
    - requested type is one of the row's modes → keep it;
    - legacy payload carrying the column default ``weight_reps`` for a cardio
      row → resolve to the row's cardio type (pre-hybrid behaviour);
    - other known types that the row does not support → readable ValueError.
    """
    if row is None:
        return requested or STRENGTH_EXERCISE_TYPE
    allowed = available_exercise_types(row)
    primary = allowed[0]
    if not requested:
        return primary
    if requested in allowed:
        return requested
    if requested == STRENGTH_EXERCISE_TYPE and is_cardio_type(primary):
        return primary
    if requested in KNOWN_LOAD_TYPES:
        raise ValueError("Этот тип нагрузки недоступен для этого упражнения")
    return requested


def _plain_target(target: Any) -> Optional[dict]:
    if isinstance(target, dict):
        group = target.get("muscle_group")
        region = target.get("region") or None
        role = target.get("role") or "primary"
    else:
        group = getattr(target, "muscle_group", None)
        region = getattr(target, "region", None) or None
        role = getattr(target, "role", None) or "primary"
    if not group:
        return None
    if region == "chest_pectoral":
        region = "chest_sternocostal"
    return {"muscle_group": group, "region": region, "role": role}


def mode_targets_for_row(row: Any, exercise_type: Optional[str]) -> list[dict]:
    """Muscle targets to snapshot for a row logged with ``exercise_type``.

    Cardio modes carry no strength targets.  A hybrid row logged as strength
    gets the curated profile for its machine; ordinary rows keep their stored
    catalog targets.
    """
    if row is None:
        return []
    requested = resolve_exercise_type(row, exercise_type)
    if is_cardio_type(requested):
        return []
    if _value(row, "muscle_group") == "cardio":
        equipment = str(_value(row, "equipment") or "").strip().lower()
        profile = HYBRID_STRENGTH_PROFILES.get(equipment) or {}
        return [dict(item) for item in (profile.get("targets") or [])]
    raw_targets = _value(row, "muscle_targets") or []
    return [item for item in (_plain_target(target) for target in raw_targets) if item]


def load_modes_for_row(row: Any) -> list[dict]:
    """Serialisable mode list for API clients (catalog picker / builder)."""
    modes: list[dict] = []
    for exercise_type in available_exercise_types(row):
        modes.append(
            {
                "exercise_type": exercise_type,
                "label": exercise_type_label(exercise_type),
                "muscle_targets": mode_targets_for_row(row, exercise_type),
            }
        )
    return modes


def dedupe_catalog_rows(rows: Iterable[Any]) -> list[Any]:
    """Hide legacy rows that duplicate a hybrid catalog row.

    Before hybrid modes existed the same machine could exist as a cardio row
    and as a personal "strength" copy with the other ё/е spelling.  The hybrid
    row now owns both modes, so those duplicates must not appear in the
    picker.  Personal rows and history are never deleted; only the catalog
    listing is deduplicated.
    """
    items = list(rows)
    canonical: dict[str, Any] = {}
    for row in items:
        if is_hybrid_row(row):
            canonical.setdefault(normalize_catalog_name(_value(row, "name")), row)
    if not canonical:
        return items
    result: list[Any] = []
    for row in items:
        owner = canonical.get(normalize_catalog_name(_value(row, "name")))
        if owner is not None and row is not owner:
            row_type = _value(row, "exercise_type") or STRENGTH_EXERCISE_TYPE
            if row_type in available_exercise_types(owner):
                continue
        result.append(row)
    return result
