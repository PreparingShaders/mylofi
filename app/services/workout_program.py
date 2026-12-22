"""Workout programs: manual plans, preferences, blueprint and AI validation.

The AI pipeline lives in ``ai_workout_program_service.py``; this module owns the
deterministic parts: the split blueprint, catalog filtering, answer validation,
fallback assembly, CRUD and progress calculation.
"""
from __future__ import annotations

import json
import logging
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, Iterable, List, Optional, Sequence, Tuple

from sqlalchemy import func, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.models import (
    BodyMeasurement,
    ExerciseCatalog,
    User,
    UserWorkoutPreferences,
    WorkoutProgram,
    WorkoutSession,
    WorkoutSessionExercise,
    WorkoutSessionStatus,
    WorkoutTemplate,
    WorkoutTemplateExercise,
)
from app.schemas import (
    ProgramDayExerciseResponse,
    ProgramDayResponse,
    ProgramLimitations,
    ProgramPreferencesPayload,
    ProgramProgress,
    WorkoutHistoryHints,
    WorkoutProfileHints,
    WorkoutProgramCreateRequest,
    WorkoutProgramDayCreate,
    WorkoutProgramResponse,
)
from app.services.limits import can_generate_workout_program
from app.services.workout_restrictions import (
    filter_exercises_by_limitations,
    restriction_warnings,
)

logger = logging.getLogger(__name__)

PROGRAM_GOAL_LABELS = {
    "strength": "сила",
    "hypertrophy": "набор мышц",
    "fat_loss": "похудение и тонус",
    "endurance": "выносливость",
    "general": "тонус и общая форма",
}

SPLIT_LABELS = {
    "full_body": "всё тело",
    "upper_lower": "верх / низ",
    "ppl": "тяни / толкай / ноги",
    "bro": "сплит",
    "custom": "свой набор дней",
}

FOCUS_MUSCLE_MAP = {
    "chest": {"chest"},
    "back": {"back"},
    "shoulders": {"shoulders"},
    "arms": {"biceps", "triceps"},
    "abs": {"abs"},
    "glutes": {"glutes"},
    "legs": {"quadriceps", "hamstrings", "calves"},
    "cardio": {"cardio"},
}

SLOT_TEMPLATES: Dict[str, List[Dict[str, Any]]] = {
    "full_body": [
        {"key": "squat", "label": "Приседание или выпад", "muscle_groups": ["quadriceps", "glutes", "full_body"], "compound": True},
        {"key": "hinge", "label": "Тяга бедра / ягодицы", "muscle_groups": ["hamstrings", "glutes", "back"], "compound": True},
        {"key": "horizontal_push", "label": "Жим горизонтальный", "muscle_groups": ["chest", "full_body"], "compound": True},
        {"key": "vertical_pull", "label": "Тяга вертикальная", "muscle_groups": ["back"], "compound": True},
        {"key": "shoulders", "label": "Плечи", "muscle_groups": ["shoulders"], "compound": False},
        {"key": "core", "label": "Кор", "muscle_groups": ["abs"], "compound": False},
    ],
    "upper": [
        {"key": "horizontal_push", "label": "Жим горизонтальный", "muscle_groups": ["chest"], "compound": True},
        {"key": "vertical_push", "label": "Жим вертикальный", "muscle_groups": ["shoulders"], "compound": True},
        {"key": "vertical_pull", "label": "Тяга вертикальная", "muscle_groups": ["back"], "compound": True},
        {"key": "horizontal_pull", "label": "Тяга горизонтальная", "muscle_groups": ["back"], "compound": True},
        {"key": "arms", "label": "Плечи / руки (изоляция)", "muscle_groups": ["shoulders", "biceps", "triceps"], "compound": False},
        {"key": "core", "label": "Кор", "muscle_groups": ["abs"], "compound": False},
    ],
    "lower": [
        {"key": "quad", "label": "Квадрицепс (компаунд)", "muscle_groups": ["quadriceps"], "compound": True},
        {"key": "ham", "label": "Бицепс бедра (компаунд)", "muscle_groups": ["hamstrings"], "compound": True},
        {"key": "glutes", "label": "Ягодицы", "muscle_groups": ["glutes"], "compound": False},
        {"key": "calves", "label": "Икры", "muscle_groups": ["calves"], "compound": False},
        {"key": "core", "label": "Кор", "muscle_groups": ["abs"], "compound": False},
    ],
    "push": [
        {"key": "chest_press", "label": "Жим на грудь", "muscle_groups": ["chest"], "compound": True},
        {"key": "shoulder_press", "label": "Жим на плечи", "muscle_groups": ["shoulders"], "compound": True},
        {"key": "chest_iso", "label": "Грудь (изоляция)", "muscle_groups": ["chest"], "compound": False},
        {"key": "triceps", "label": "Трицепс", "muscle_groups": ["triceps"], "compound": False},
        {"key": "core", "label": "Кор", "muscle_groups": ["abs"], "compound": False},
    ],
    "pull": [
        {"key": "vertical_pull", "label": "Тяга вертикальная", "muscle_groups": ["back"], "compound": True},
        {"key": "horizontal_pull", "label": "Тяга горизонтальная", "muscle_groups": ["back"], "compound": True},
        {"key": "rear_delt", "label": "Задняя дельта", "muscle_groups": ["shoulders"], "compound": False},
        {"key": "biceps", "label": "Бицепс", "muscle_groups": ["biceps"], "compound": False},
        {"key": "core", "label": "Кор", "muscle_groups": ["abs"], "compound": False},
    ],
    "legs": [
        {"key": "quad", "label": "Квадрицепс (компаунд)", "muscle_groups": ["quadriceps"], "compound": True},
        {"key": "ham", "label": "Бицепс бедра (компаунд)", "muscle_groups": ["hamstrings"], "compound": True},
        {"key": "glutes", "label": "Ягодицы", "muscle_groups": ["glutes"], "compound": True},
        {"key": "calves", "label": "Икры", "muscle_groups": ["calves"], "compound": False},
        {"key": "core", "label": "Кор", "muscle_groups": ["abs"], "compound": False},
    ],
    "accessory": [
        {"key": "accessory_chest", "label": "Дополнительно: грудь", "muscle_groups": ["chest"], "compound": False},
        {"key": "accessory_back", "label": "Дополнительно: спина", "muscle_groups": ["back"], "compound": False},
        {"key": "accessory_shoulders", "label": "Дополнительно: плечи", "muscle_groups": ["shoulders"], "compound": False},
        {"key": "accessory_arms", "label": "Дополнительно: руки", "muscle_groups": ["biceps", "triceps"], "compound": False},
        {"key": "accessory_glutes", "label": "Дополнительно: ягодицы", "muscle_groups": ["glutes"], "compound": False},
    ],
}

CARDIO_SLOT = {
    "key": "cardio",
    "label": "Кардио",
    "muscle_groups": ["cardio"],
    "compound": False,
}

# Extra slots beyond the base template must stay consistent with the split day:
# a pull day should never receive a "chest accessory" slot.
ACCESSORY_BY_KIND = {
    "full_body": ("accessory_shoulders", "accessory_arms", "accessory_glutes", "accessory_back", "accessory_chest"),
    "upper": ("accessory_shoulders", "accessory_arms", "accessory_back", "accessory_chest"),
    "lower": ("accessory_glutes", "accessory_shoulders", "accessory_arms"),
    "push": ("accessory_chest", "accessory_shoulders", "accessory_arms"),
    "pull": ("accessory_back", "accessory_shoulders", "accessory_arms"),
    "legs": ("accessory_glutes", "accessory_shoulders", "accessory_arms"),
}

KIND_TITLES = {
    "full_body": "Всё тело",
    "upper": "Верх тела",
    "lower": "Низ тела",
    "push": "Толкай: грудь и плечи",
    "pull": "Тяни: спина и руки",
    "legs": "Ноги и ягодицы",
}

KIND_FOCUS = {
    "full_body": "Грудь, спина, ноги, кор",
    "upper": "Грудь, спина, плечи, руки",
    "lower": "Ноги, ягодицы, кор",
    "push": "Грудь, плечи, трицепс",
    "pull": "Спина, бицепс, задняя дельта",
    "legs": "Ноги, ягодицы, икры",
}

GOAL_DESCRIPTIONS = {
    "strength": "План на силу: базовые движения и низкие повторы.",
    "hypertrophy": "План на набор мышц: объёмная работа и контроль техники.",
    "fat_loss": "План на похудение и тонус: силовая работа и умеренное кардио.",
    "endurance": "План на выносливость: больше повторов и короткий отдых.",
    "general": "План для тонуса и общей формы: простая и сбалансированная нагрузка.",
}


def _json_list(raw: Optional[str]) -> list:
    if not raw:
        return []
    try:
        value = json.loads(raw)
    except (TypeError, ValueError):
        return []
    return value if isinstance(value, list) else []


def _json_dict(raw: Optional[str]) -> dict:
    if not raw:
        return {}
    try:
        value = json.loads(raw)
    except (TypeError, ValueError):
        return {}
    return value if isinstance(value, dict) else {}


def _clamp_int(value: Any, low: int, high: int, default: int) -> int:
    try:
        number = int(round(float(value)))
    except (TypeError, ValueError):
        number = default
    return max(low, min(high, number))


def _clamp_float(value: Any, low: float, high: float) -> Optional[float]:
    if value is None or value == "":
        return None
    try:
        number = float(value)
    except (TypeError, ValueError):
        return None
    if number != number:  # NaN
        return None
    return max(low, min(high, number))


def _clean_text(value: Any, limit: int) -> str:
    return " ".join(str(value or "").split())[:limit]


def _catalog_attr(ex, name: str, default=None):
    if isinstance(ex, dict):
        return ex.get(name, default)
    return getattr(ex, name, default)


# ---------------------------------------------------------------------------
# Split blueprint
# ---------------------------------------------------------------------------

def resolve_split_type(
    days_per_week: int,
    experience: str,
    split_preference: str = "auto",
) -> Tuple[str, List[str]]:
    """Pick the stored split type and the ordered list of day kinds."""
    days = max(1, min(6, int(days_per_week or 3)))
    exp = experience or "novice"
    pref = split_preference or "auto"
    novice_like = exp in ("novice", "returning")

    def ppl_kinds(count: int) -> List[str]:
        cycle = ["push", "pull", "legs"]
        return [cycle[i % 3] for i in range(count)]

    if pref == "auto":
        if days == 1:
            return "full_body", ["full_body"]
        if days == 2:
            if novice_like:
                return "full_body", ["full_body", "full_body"]
            return "upper_lower", ["upper", "lower"]
        if days == 3:
            if novice_like:
                return "full_body", ["full_body", "full_body", "full_body"]
            return "ppl", ["push", "pull", "legs"]
        if days == 4:
            return "upper_lower", ["upper", "lower", "upper", "lower"]
        if days == 5:
            return "ppl", ["push", "pull", "legs", "upper", "lower"]
        return "ppl", ppl_kinds(6)

    if pref == "full_body":
        if days <= 4:
            return "full_body", ["full_body"] * days
        # 5-6 full-body sessions are not offered; normalise to a split.
        if days == 5:
            return "ppl", ["push", "pull", "legs", "upper", "lower"]
        return "ppl", ppl_kinds(6)

    if pref == "ppl":
        if days == 1:
            return "full_body", ["full_body"]
        if days == 2:
            return "upper_lower", ["upper", "lower"]
        return "ppl", ppl_kinds(days)

    if pref == "split":
        if days == 1:
            return "full_body", ["full_body"]
        if days == 2:
            return "upper_lower", ["upper", "lower"]
        if days == 3:
            if novice_like:
                return "upper_lower", ["upper", "lower", "full_body"]
            return "ppl", ["push", "pull", "legs"]
        if days == 4:
            return "upper_lower", ["upper", "lower", "upper", "lower"]
        if days == 5:
            return "ppl", ["push", "pull", "legs", "upper", "lower"]
        return "ppl", ppl_kinds(6)

    return "full_body", ["full_body"] * min(days, 4)


def count_limits(duration_minutes: int, experience: str) -> Dict[str, int]:
    """Exercise and working-set bounds derived from duration and experience."""
    duration = int(duration_minutes or 45)
    if duration <= 30:
        base_exercises = 4
        duration_sets = 10
    elif duration <= 45:
        base_exercises = 5
        duration_sets = 14
    elif duration <= 60:
        base_exercises = 6
        duration_sets = 17
    elif duration <= 75:
        base_exercises = 7
        duration_sets = 20
    else:
        base_exercises = 8
        duration_sets = 24

    exp = experience or "novice"
    exp_exercise_cap = {
        "novice": 6,
        "returning": 7,
        "intermediate": 8,
        "advanced": 9,
    }.get(exp, 6)
    exp_sets_cap = {
        "novice": 14,
        "returning": 16,
        "intermediate": 20,
        "advanced": 24,
    }.get(exp, 14)

    target = max(3, min(base_exercises, exp_exercise_cap))
    max_exercises = min(exp_exercise_cap, max(target, target + 1))
    min_exercises = max(2, target - 2)
    max_sets = max(6, min(duration_sets, exp_sets_cap))
    return {
        "target_exercises": target,
        "min_exercises": min_exercises,
        "max_exercises": max_exercises,
        "max_sets": max_sets,
    }


def goal_param_defaults(goal: str, experience: str) -> Dict[str, int]:
    """Default sets / reps / rest by goal and experience."""
    exp = experience or "novice"
    novice_like = exp in ("novice", "returning")
    if goal == "strength":
        return {"sets": 3 if novice_like else 4, "reps": 5, "rest": 150}
    if goal == "hypertrophy":
        return {"sets": 4 if exp == "advanced" else 3, "reps": 10, "rest": 90}
    if goal == "endurance":
        return {"sets": 2 if novice_like else 3, "reps": 15, "rest": 45}
    if goal == "fat_loss":
        return {"sets": 3, "reps": 12, "rest": 60}
    return {"sets": 3 if exp != "novice" else 2, "reps": 12, "rest": 60}


def _slot_candidates(exercises: Sequence, slot: Dict[str, Any]) -> List:
    groups = set(slot.get("muscle_groups") or [])
    matches = []
    for ex in exercises:
        group = _catalog_attr(ex, "muscle_group")
        if group in groups:
            matches.append(ex)
    if not matches:
        return []
    want_compound = bool(slot.get("compound"))
    preferred = [ex for ex in matches if bool(_catalog_attr(ex, "is_compound", True)) == want_compound]
    return preferred or matches


def _slot_payload(slot: Dict[str, Any], allowed_exercises: Sequence) -> Dict[str, Any]:
    candidates = _slot_candidates(allowed_exercises, slot)
    ids = [int(_catalog_attr(ex, "id")) for ex in candidates if _catalog_attr(ex, "id") is not None]
    return {
        "key": slot["key"],
        "label": slot["label"],
        "muscle_groups": list(slot.get("muscle_groups") or []),
        "compound": bool(slot.get("compound")),
        "allowed_ids": ids,
    }


def _day_slots(
    kind: str,
    target_exercises: int,
    allowed_exercises: Sequence,
    *,
    include_cardio: bool,
    separate_cardio_day: bool,
    is_last_day: bool,
) -> List[Dict[str, Any]]:
    base = list(SLOT_TEMPLATES.get(kind) or SLOT_TEMPLATES["full_body"])
    if target_exercises > len(base):
        by_key = {slot["key"]: slot for slot in SLOT_TEMPLATES["accessory"]}
        keys = ACCESSORY_BY_KIND.get(kind, tuple(by_key))
        for i in range(target_exercises - len(base)):
            key = keys[i % len(keys)]
            base.append(by_key[key])
    elif target_exercises < len(base):
        # Keep the last slot for core when shortening so every day has balance.
        core = [s for s in base if s["key"] == "core"]
        head = [s for s in base if s["key"] != "core"][: max(1, target_exercises - len(core))]
        base = head + core[:1]
        base = base[: max(2, target_exercises)]

    # With separate_days the cardio block gets its own day added by
    # build_program_blueprint instead of being appended to a strength day.
    if include_cardio and not separate_cardio_day:
        base.append(CARDIO_SLOT)
    return [_slot_payload(slot, allowed_exercises) for slot in base]


def _has_cardio_inventory(available_equipment: Iterable[str]) -> bool:
    cardio = {"treadmill", "bike", "elliptical", "rower", "stair_climber", "jump_rope", "outdoor", "air_bike", "ski_erg", "skillmill"}
    return any(eq in cardio for eq in available_equipment or [])


def build_program_blueprint(
    preferences: ProgramPreferencesPayload,
    allowed_exercises: Sequence,
) -> Dict[str, Any]:
    """Deterministic structure for a plan: split, days, slots and bounds."""
    split_type, kinds = resolve_split_type(
        preferences.days_per_week,
        preferences.experience,
        preferences.split_preference,
    )
    limits = count_limits(preferences.duration_minutes, preferences.experience)
    cardio_allowed = any(
        _catalog_attr(ex, "muscle_group") == "cardio" and _catalog_attr(ex, "exercise_type", "weight_reps") != "weight_reps"
        for ex in allowed_exercises
    ) and _has_cardio_inventory(preferences.available_equipment)
    goal_needs_cardio = preferences.goal in ("fat_loss", "endurance")
    pref = preferences.cardio_preference or "auto"
    include_cardio = bool(
        cardio_allowed
        and pref != "none"
        and (pref in ("after_strength", "separate_days") or goal_needs_cardio)
    )
    separate_cardio_day = pref == "separate_days"

    counts: Dict[str, int] = {}
    days: List[Dict[str, Any]] = []
    for index, kind in enumerate(kinds):
        counts[kind] = counts.get(kind, 0) + 1
        letter = chr(ord("A") + counts[kind] - 1) if counts[kind] <= 26 else str(counts[kind])
        title = f"{KIND_TITLES.get(kind, 'Тренировка')} {letter}"
        slots = _day_slots(
            kind,
            limits["target_exercises"],
            allowed_exercises,
            include_cardio=include_cardio,
            separate_cardio_day=separate_cardio_day,
            is_last_day=index == len(kinds) - 1,
        )
        max_exercises = max(limits["max_exercises"], min(limits["target_exercises"] + 1, len(slots)))
        max_exercises = min(
            limits["max_exercises"] + (1 if include_cardio and not separate_cardio_day else 0),
            len(slots),
        )
        min_exercises = min(limits["min_exercises"], max_exercises)
        days.append(
            {
                "index": index,
                "kind": kind,
                "title": title,
                "focus": KIND_FOCUS.get(kind, ""),
                "slots": slots,
                "min_exercises": max(2, min_exercises),
                "max_exercises": max(2, max_exercises),
                "max_sets": limits["max_sets"],
            }
        )

    if include_cardio and separate_cardio_day:
        cardio_slot = _slot_payload(CARDIO_SLOT, allowed_exercises)
        if cardio_slot["allowed_ids"]:
            days.append(
                {
                    "index": len(days),
                    "kind": "cardio",
                    "title": "Кардио",
                    "focus": "Отдельная кардио-сессия",
                    "slots": [cardio_slot],
                    "min_exercises": 1,
                    "max_exercises": min(3, len(cardio_slot["allowed_ids"])),
                    "max_sets": 3,
                }
            )

    warnings: List[str] = []
    if preferences.days_per_week >= 5 and preferences.experience in ("novice", "returning"):
        warnings.append("Рекомендуем 3 тренировки в неделю, но можно продолжить с выбранным графиком.")
    limitations = preferences.limitations or ProgramLimitations()
    warnings.extend(restriction_warnings(limitations.tags, limitations.note))

    return {
        "split_type": split_type,
        "goal": preferences.goal,
        "experience": preferences.experience,
        "days": days,
        "limits": limits,
        "warnings": warnings,
        "cardio_included": include_cardio,
        "limitations": list(limitations.tags or ["none"]),
    }


# ---------------------------------------------------------------------------
# Catalog filtering
# ---------------------------------------------------------------------------

async def filter_allowed_exercises(
    db: AsyncSession,
    user_id: int,
    preferences: ProgramPreferencesPayload,
) -> List[ExerciseCatalog]:
    """Active catalog rows that match equipment, exclusions and limitations."""
    result = await db.execute(
        select(ExerciseCatalog)
        .where(
            or_(
                (ExerciseCatalog.user_id.is_(None)) & (ExerciseCatalog.is_active.is_(True)),
                ExerciseCatalog.user_id == user_id,
            )
        )
        .options(selectinload(ExerciseCatalog.muscle_targets))
        .order_by(ExerciseCatalog.muscle_group, ExerciseCatalog.name)
    )
    rows = list(result.scalars().all())
    equipment = set(preferences.available_equipment or ["bodyweight"])
    excluded = set(preferences.excluded_exercise_ids or [])
    allowed = []
    for row in rows:
        if row.equipment not in equipment:
            continue
        if row.id in excluded:
            continue
        allowed.append(row)
    allowed = filter_exercises_by_limitations(allowed, preferences.limitations.tags)
    return allowed


def catalog_to_prompt_dicts(exercises: Sequence) -> List[Dict[str, Any]]:
    return [
        {
            "catalog_id": int(_catalog_attr(ex, "id")),
            "name": _catalog_attr(ex, "name"),
            "muscle_group": _catalog_attr(ex, "muscle_group"),
            "equipment": _catalog_attr(ex, "equipment"),
            "is_compound": bool(_catalog_attr(ex, "is_compound", True)),
            "exercise_type": _catalog_attr(ex, "exercise_type", "weight_reps") or "weight_reps",
        }
        for ex in exercises
    ]


# ---------------------------------------------------------------------------
# Model answer validation & fallback
# ---------------------------------------------------------------------------

def validate_workout_program(
    result: Dict[str, Any],
    blueprint: Dict[str, Any],
    allowed_by_id: Dict[int, Any],
) -> Dict[str, Any]:
    """Validate a model answer against the blueprint and the closed catalog.

    Extra days are dropped; too few days or a day with fewer than its minimum
    of valid exercises raises ValueError so the caller can ask for one repair
    and fall back deterministically.
    """
    if not isinstance(result, dict):
        raise ValueError("Ответ должен быть JSON-объектом")
    raw_days = result.get("days")
    if not isinstance(raw_days, list):
        raise ValueError("В ответе нет списка дней")

    plan_days = blueprint.get("days") or []
    if len(raw_days) < len(plan_days):
        raise ValueError(
            f"Нужно ровно {len(plan_days)} дн., получено {len(raw_days)}"
        )

    goal = blueprint.get("goal") or "general"
    experience = blueprint.get("experience") or "novice"
    defaults = goal_param_defaults(goal, experience)
    limitations_tags = set(blueprint.get("limitations") or [])
    heart_pressure = "heart_pressure" in limitations_tags
    normalized_days: List[Dict[str, Any]] = []

    for day_index, blueprint_day in enumerate(plan_days):
        raw_day = raw_days[day_index]
        if not isinstance(raw_day, dict):
            raise ValueError(f"День {day_index + 1} должен быть объектом")
        raw_exercises = raw_day.get("exercises")
        if not isinstance(raw_exercises, list):
            raise ValueError(f"В дне {day_index + 1} нет списка упражнений")

        max_exercises = int(blueprint_day.get("max_exercises") or 6)
        configured_min = int(blueprint_day.get("min_exercises") or 2)
        min_exercises = configured_min if configured_min == 1 else max(2, configured_min)
        max_sets = int(blueprint_day.get("max_sets") or 0)
        allowed_slot_ids = {
            int(ex_id)
            for slot in (blueprint_day.get("slots") or [])
            for ex_id in (slot.get("allowed_ids") or [])
        }
        cleaned: List[Dict[str, Any]] = []
        seen_ids: set[int] = set()

        for raw_ex in raw_exercises:
            if not isinstance(raw_ex, dict):
                continue
            try:
                catalog_id = int(raw_ex.get("catalog_id"))
            except (TypeError, ValueError):
                continue
            catalog_row = allowed_by_id.get(catalog_id)
            if catalog_row is None:
                continue
            # The model may only choose exercises belonging to this day's
            # planned movement slots (push day cannot get a pull slot, etc.).
            if allowed_slot_ids and catalog_id not in allowed_slot_ids:
                continue
            if catalog_id in seen_ids:
                continue
            seen_ids.add(catalog_id)
            ex_type = (_catalog_attr(catalog_row, "exercise_type", "weight_reps") or "weight_reps")
            note = _clean_text(raw_ex.get("note"), 160) or None
            if ex_type in ("duration_only", "duration_distance"):
                duration = raw_ex.get("duration_seconds")
                if duration is None:
                    minutes = raw_ex.get("minutes")
                    if minutes is not None:
                        duration = float(minutes) * 60
                if ex_type == "duration_only":
                    duration_seconds = _clamp_int(duration, 20, 600, 60)
                else:
                    duration_seconds = _clamp_int(duration, 300, 5400, 600)
                distance_m = None
                if ex_type == "duration_distance":
                    distance_m = _clamp_float(raw_ex.get("distance_m"), 200.0, 30000.0)
                    if distance_m is None:
                        km = _clamp_float(raw_ex.get("distance_km"), 0.2, 30.0)
                        distance_m = km * 1000.0 if km is not None else None
                cleaned.append(
                    {
                        "catalog_id": catalog_id,
                        "sets": 1,
                        "reps": None,
                        "rest_seconds": 0,
                        "duration_seconds": duration_seconds,
                        "distance_m": round(distance_m, 1) if distance_m is not None else None,
                        "note": note,
                    }
                )
            else:
                sets = _clamp_int(raw_ex.get("sets"), 1, 8, defaults["sets"])
                reps = _clamp_int(raw_ex.get("reps"), 1, 30, defaults["reps"])
                rest = _clamp_int(raw_ex.get("rest_seconds"), 30, 300, defaults["rest"])
                if heart_pressure:
                    sets = min(sets, 3)
                    rest = min(300, rest + 30)
                cleaned.append(
                    {
                        "catalog_id": catalog_id,
                        "sets": sets,
                        "reps": reps,
                        "rest_seconds": rest,
                        "duration_seconds": None,
                        "distance_m": None,
                        "note": note,
                    }
                )
            if len(cleaned) >= max_exercises:
                break

        # Keep the day's total working sets within the blueprint budget: trim
        # the largest exercises first, never below one set each.
        if max_sets > 0:
            while sum(item["sets"] for item in cleaned) > max_sets:
                largest = max(cleaned, key=lambda item: item["sets"])
                if largest["sets"] <= 1:
                    break
                largest["sets"] -= 1

        if len(cleaned) < min_exercises or (min_exercises >= 2 and len(cleaned) < 2):
            raise ValueError(
                f"В дне {day_index + 1} осталось {len(cleaned)} допустимых упражнений, "
                f"нужно минимум {min_exercises}"
            )

        title = _clean_text(raw_day.get("title"), 120) or blueprint_day.get("title") or f"День {day_index + 1}"
        focus = _clean_text(raw_day.get("focus"), 200) or blueprint_day.get("focus") or ""
        normalized_days.append(
            {
                "title": title,
                "focus": focus,
                "exercises": cleaned,
            }
        )

    warnings_raw = result.get("warnings")
    warnings = []
    if isinstance(warnings_raw, list):
        for item in warnings_raw:
            text = _clean_text(item, 200)
            if text and text not in warnings:
                warnings.append(text)
            if len(warnings) >= 5:
                break

    return {
        "name": _clean_text(result.get("name"), 255) or "Мой план тренировок",
        "description": _clean_text(result.get("description"), 500) or None,
        "days": normalized_days,
        "warnings": warnings,
    }


def _fallback_score(
    ex,
    slot: Dict[str, Any],
    preferred_ids: set[int],
    used_ids: set[int],
    focus_groups: set[str],
) -> int:
    ex_id = int(_catalog_attr(ex, "id"))
    group = _catalog_attr(ex, "muscle_group")
    score = 0
    if ex_id in preferred_ids:
        score += 1000
    if group in focus_groups:
        score += 80
    if group in (slot.get("muscle_groups") or []):
        score += 40
    if bool(_catalog_attr(ex, "is_compound", True)) == bool(slot.get("compound")):
        score += 20
    if ex_id in used_ids:
        score -= 500
    # Deterministic tie-breaker: smaller catalog id first.
    return score * 10000 - ex_id


def default_exercise_params(
    ex,
    goal: str,
    experience: str,
    *,
    limitations_tags: Optional[Sequence[str]] = None,
) -> Dict[str, Any]:
    ex_type = _catalog_attr(ex, "exercise_type", "weight_reps") or "weight_reps"
    if ex_type in ("duration_only", "duration_distance"):
        if ex_type == "duration_only":
            duration = 60
        else:
            duration = 900 if goal in ("fat_loss", "endurance") else 600
        return {
            "sets": 1,
            "reps": None,
            "rest_seconds": 0,
            "duration_seconds": duration,
            "distance_m": 3000.0 if ex_type == "duration_distance" else None,
            "note": None,
        }
    params = goal_param_defaults(goal, experience)
    sets = params["sets"]
    rest = params["rest"]
    tags = set(limitations_tags or [])
    if "heart_pressure" in tags:
        rest = min(300, rest + 30)
        sets = min(sets, 3)
    return {
        "sets": sets,
        "reps": params["reps"],
        "rest_seconds": rest,
        "duration_seconds": None,
        "distance_m": None,
        "note": None,
    }


def _fallback_pick(
    slot: Dict[str, Any],
    allowed: Sequence,
    preferred_ids: set[int],
    used_ids: set[int],
    focus_groups: set[str],
    day_ids: set[int],
) -> Optional[Any]:
    candidates = [
        ex
        for ex in _slot_candidates(allowed, slot)
        if int(_catalog_attr(ex, "id")) not in day_ids
    ]
    if not candidates:
        # Relax compound preference but keep the slot's muscle targets.
        groups = set(slot.get("muscle_groups") or [])
        candidates = [
            ex for ex in allowed
            if _catalog_attr(ex, "muscle_group") in groups
            and int(_catalog_attr(ex, "id")) not in day_ids
        ]
    if not candidates:
        return None
    return max(
        candidates,
        key=lambda ex: _fallback_score(ex, slot, preferred_ids, used_ids, focus_groups),
    )


def build_fallback_program(
    blueprint: Dict[str, Any],
    allowed: Sequence,
    preferences: ProgramPreferencesPayload,
) -> Dict[str, Any]:
    """Deterministically assemble a complete plan from the allowed catalog."""
    if not allowed:
        raise ValueError(
            "Мало упражнений под выбранный инвентарь/ограничения. "
            "Добавьте инвентарь или снимите ограничение"
        )

    goal = preferences.goal
    experience = preferences.experience
    preferred_ids = set(preferences.preferred_exercise_ids or [])
    focus_groups: set[str] = set()
    for focus in preferences.focus_muscles or []:
        focus_groups.update(FOCUS_MUSCLE_MAP.get(focus, set()))
    tags = list(preferences.limitations.tags or [])

    used_program_ids: set[int] = set()
    days: List[Dict[str, Any]] = []
    for day in blueprint.get("days") or []:
        day_ids: set[int] = set()
        exercises: List[Dict[str, Any]] = []
        total_sets = 0
        max_sets = int(day.get("max_sets") or 16)
        min_exercises = max(2, int(day.get("min_exercises") or 2))
        max_exercises = max(min_exercises, int(day.get("max_exercises") or 6))

        slots = list(day.get("slots") or [])
        for slot in slots:
            if len(exercises) >= max_exercises:
                break
            picked = _fallback_pick(
                slot, allowed, preferred_ids, used_program_ids, focus_groups, day_ids
            )
            if picked is None:
                continue
            params = default_exercise_params(
                picked, goal, experience, limitations_tags=tags
            )
            if params["duration_seconds"] is None:
                remaining_exercises = max(1, max_exercises - len(exercises))
                allowed_sets = max(1, (max_sets - total_sets) // max(1, remaining_exercises))
                params["sets"] = max(1, min(params["sets"], allowed_sets))
                total_sets += params["sets"]
            exercises.append({"catalog_id": int(_catalog_attr(picked, "id")), **params})
            day_ids.add(int(_catalog_attr(picked, "id")))
            used_program_ids.add(int(_catalog_attr(picked, "id")))

        if len(exercises) < min_exercises:
            # Fill from the remaining allowed pool so a small catalog still works.
            for ex in allowed:
                if len(exercises) >= min_exercises:
                    break
                ex_id = int(_catalog_attr(ex, "id"))
                if ex_id in day_ids:
                    continue
                params = default_exercise_params(
                    ex, goal, experience, limitations_tags=tags
                )
                if params["duration_seconds"] is None:
                    allowed_sets = max(1, (max_sets - total_sets))
                    params["sets"] = max(1, min(params["sets"], allowed_sets))
                    total_sets += params["sets"]
                exercises.append({"catalog_id": ex_id, **params})
                day_ids.add(ex_id)
                used_program_ids.add(ex_id)

        if len(exercises) < 2:
            raise ValueError(
                "Мало упражнений под выбранный инвентарь/ограничения. "
                "Добавьте инвентарь или снимите ограничение"
            )
        days.append(
            {
                "title": day.get("title") or f"День {day.get('index', 0) + 1}",
                "focus": day.get("focus") or "",
                "exercises": exercises,
            }
        )

    split_label = SPLIT_LABELS.get(blueprint.get("split_type") or "custom", "план")
    return {
        "name": f"{PROGRAM_GOAL_LABELS.get(goal, 'План').capitalize()} · {len(days)} дн.",
        "description": GOAL_DESCRIPTIONS.get(goal, "") + f" Формат: {split_label}.",
        "days": days,
        "warnings": [],
    }


# ---------------------------------------------------------------------------
# Response building
# ---------------------------------------------------------------------------

def estimate_day_minutes(exercises: Sequence) -> int:
    seconds = 0.0
    for ex in exercises:
        sets = max(1, int(_catalog_attr(ex, "target_sets", 1) or 1))
        rest = _catalog_attr(ex, "rest_seconds", 90)
        rest = 0 if rest is None else float(rest)
        ex_type = _catalog_attr(ex, "exercise_type", "weight_reps") or "weight_reps"
        if ex_type != "weight_reps":
            duration = float(_catalog_attr(ex, "target_duration_seconds", 0) or 0)
            per_set = duration if duration > 0 else 600.0
            seconds += sets * per_set + max(0, sets - 1) * rest
        else:
            seconds += sets * (rest + 30.0)
    return max(5, int(round(seconds / 60.0 / 5.0) * 5))


def _program_goal_label(goal: Optional[str]) -> Optional[str]:
    mapping = {"gain": "набор мышц", "lose": "похудение", "maintain": "тонус"}
    return mapping.get(goal or "")


async def build_profile_hints(db: AsyncSession, user: User) -> WorkoutProfileHints:
    weight = user.weight_kg
    if weight is None:
        latest = await db.execute(
            select(BodyMeasurement.weight_kg)
            .where(
                BodyMeasurement.user_id == user.id,
                BodyMeasurement.weight_kg.is_not(None),
            )
            .order_by(BodyMeasurement.measured_on.desc())
            .limit(1)
        )
        weight = latest.scalar_one_or_none()
    age = user.age
    if age is None and user.birth_date is not None:
        try:
            birth = user.birth_date
            now = datetime.now(timezone.utc)
            age = now.year - birth.year - ((now.month, now.day) < (birth.month, birth.day))
        except Exception:
            age = None

    parts = []
    gender_label = {"male": "Мужчина", "female": "Женщина"}.get(user.gender or "")
    if gender_label:
        parts.append(gender_label)
    if age:
        parts.append(f"{age} лет")
    if user.height_cm:
        parts.append(f"{round(user.height_cm)} см")
    if weight:
        parts.append(f"{round(float(weight), 1)} кг")
    goal_text = _program_goal_label(user.goal)
    if goal_text:
        parts.append(f"цель — {goal_text}")
    if user.activity_level:
        activity = {
            "sedentary": "минимальная",
            "light": "низкая",
            "moderate": "средняя",
            "active": "высокая",
            "athlete": "очень высокая",
        }.get(user.activity_level, user.activity_level)
        parts.append(f"активность — {activity}")
    return WorkoutProfileHints(
        gender=user.gender,
        age=age,
        height_cm=user.height_cm,
        weight_kg=float(weight) if weight is not None else None,
        goal=user.goal,
        activity_level=user.activity_level,
        full_name=user.full_name,
        summary=", ".join(parts) if parts else None,
    )


async def build_history_hints(db: AsyncSession, user_id: int) -> WorkoutHistoryHints:
    now = datetime.now(timezone.utc)
    total_result = await db.execute(
        select(func.count(WorkoutSession.id)).where(
            WorkoutSession.user_id == user_id,
            WorkoutSession.status == WorkoutSessionStatus.COMPLETED,
        )
    )
    total = int(total_result.scalar() or 0)

    eight_weeks_ago = now - timedelta(days=56)
    recent_result = await db.execute(
        select(WorkoutSession.duration_seconds).where(
            WorkoutSession.user_id == user_id,
            WorkoutSession.status == WorkoutSessionStatus.COMPLETED,
            or_(
                WorkoutSession.completed_at >= eight_weeks_ago,
                (WorkoutSession.completed_at.is_(None)) & (WorkoutSession.started_at >= eight_weeks_ago),
            ),
        )
    )
    recent_sessions = list(recent_result.scalars().all())
    recent_count = len(recent_sessions)
    sessions_per_week = round(recent_count / 8.0, 1) if recent_count else None
    durations = [int(d) for d in recent_sessions if d and d > 0]
    avg_duration = round(sum(durations) / len(durations) / 60.0) if durations else None

    freq_result = await db.execute(
        select(
            WorkoutSessionExercise.catalog_id,
            WorkoutSessionExercise.name,
            func.count(WorkoutSessionExercise.id).label("cnt"),
        )
        .join(WorkoutSession, WorkoutSession.id == WorkoutSessionExercise.session_id)
        .where(
            WorkoutSession.user_id == user_id,
            WorkoutSession.status == WorkoutSessionStatus.COMPLETED,
        )
        .group_by(WorkoutSessionExercise.catalog_id, WorkoutSessionExercise.name)
        .order_by(func.count(WorkoutSessionExercise.id).desc(), WorkoutSessionExercise.name)
        .limit(5)
    )
    frequent = [
        {"catalog_id": row.catalog_id, "name": row.name, "count": int(row.cnt)}
        for row in freq_result.all()
    ]
    suggested_exp = "intermediate" if recent_count >= 8 else None
    return WorkoutHistoryHints(
        total_workouts=total,
        sessions_per_week=sessions_per_week,
        avg_duration_minutes=avg_duration,
        frequent_exercises=frequent,
        suggested_experience=suggested_exp,
    )


async def build_program_progress(
    db: AsyncSession,
    program: WorkoutProgram,
    days: Sequence[WorkoutTemplate],
) -> ProgramProgress:
    now = datetime.now(timezone.utc)
    cutoff = now - timedelta(days=7)
    count_result = await db.execute(
        select(func.count(WorkoutSession.id)).where(
            WorkoutSession.user_id == program.user_id,
            WorkoutSession.program_id == program.id,
            WorkoutSession.status == WorkoutSessionStatus.COMPLETED,
            or_(
                WorkoutSession.completed_at >= cutoff,
                (WorkoutSession.completed_at.is_(None)) & (WorkoutSession.started_at >= cutoff),
            ),
        )
    )
    completed_week = int(count_result.scalar() or 0)

    last_result = await db.execute(
        select(WorkoutSession.program_day_index)
        .where(
            WorkoutSession.user_id == program.user_id,
            WorkoutSession.program_id == program.id,
            WorkoutSession.status == WorkoutSessionStatus.COMPLETED,
        )
        .order_by(
            WorkoutSession.completed_at.desc().nullslast(),
            WorkoutSession.started_at.desc(),
        )
        .limit(1)
    )
    last_day_index = last_result.scalar_one_or_none()

    ordered = sorted(days, key=lambda d: (d.program_day_index if d.program_day_index is not None else 1_000_000, d.id))
    next_pos = 0
    if ordered and last_day_index is not None:
        positions = {day.program_day_index: pos for pos, day in enumerate(ordered)}
        if last_day_index in positions:
            next_pos = (positions[last_day_index] + 1) % len(ordered)
    next_day = ordered[next_pos] if ordered else None
    days_per_week = program.days_per_week or len(ordered) or 3
    return ProgramProgress(
        completed_this_week=completed_week,
        days_per_week=int(days_per_week),
        next_day_number=next_pos + 1,
        next_day_index=next_pos,
        next_day_template_id=next_day.id if next_day else None,
        next_day_name=next_day.name if next_day else None,
    )


def _day_response(day: WorkoutTemplate) -> ProgramDayResponse:
    exercises = sorted(day.exercises or [], key=lambda ex: (ex.order or 0, ex.id))
    return ProgramDayResponse(
        template_id=day.id,
        name=day.name,
        focus=day.description,
        description=day.description,
        source=day.source or "manual",
        program_day_index=day.program_day_index or 0,
        estimated_minutes=estimate_day_minutes(exercises),
        exercises=[
            ProgramDayExerciseResponse(
                id=ex.id,
                template_id=ex.template_id,
                name=ex.name,
                catalog_id=ex.catalog_id,
                order=ex.order or 0,
                target_sets=ex.target_sets or 1,
                target_reps=ex.target_reps,
                target_weight_kg=ex.target_weight_kg,
                target_duration_seconds=ex.target_duration_seconds,
                target_distance_m=ex.target_distance_m,
                exercise_type=ex.exercise_type or "weight_reps",
                rest_seconds=ex.rest_seconds if ex.rest_seconds is not None else 90,
                notes=ex.notes,
            )
            for ex in exercises
        ],
    )


async def build_program_response(
    db: AsyncSession, program: WorkoutProgram
) -> WorkoutProgramResponse:
    # Ensure days and their exercises are loaded.
    result = await db.execute(
        select(WorkoutProgram)
        .where(WorkoutProgram.id == program.id)
        .options(selectinload(WorkoutProgram.days).selectinload(WorkoutTemplate.exercises))
        .execution_options(populate_existing=True)
    )
    loaded = result.scalar_one_or_none() or program
    days = sorted(
        list(loaded.days or []),
        key=lambda d: (d.program_day_index if d.program_day_index is not None else 1_000_000, d.id),
    )
    progress = await build_program_progress(db, loaded, days)
    warnings = _json_list(loaded.warnings_json)
    return WorkoutProgramResponse(
        id=loaded.id,
        user_id=loaded.user_id,
        name=loaded.name,
        description=loaded.description,
        goal=loaded.goal or "general",
        split_type=loaded.split_type or "custom",
        days_per_week=loaded.days_per_week or len(days) or 3,
        duration_minutes=loaded.duration_minutes,
        source=loaded.source or "manual",
        status=loaded.status or "draft",
        ai_status=loaded.ai_status or "none",
        ai_error=loaded.ai_error,
        generation_mode=loaded.generation_mode,
        preferences=_json_dict(loaded.preferences_json),
        warnings=warnings if isinstance(warnings, list) else [],
        ai_prompt_version=loaded.ai_prompt_version,
        request_id=loaded.request_id,
        created_at=loaded.created_at,
        updated_at=loaded.updated_at,
        activated_at=loaded.activated_at,
        generated_at=loaded.generated_at,
        days=[_day_response(day) for day in days],
        progress=progress,
    )


# ---------------------------------------------------------------------------
# Preferences
# ---------------------------------------------------------------------------

async def get_preferences_row(
    db: AsyncSession, user_id: int
) -> Optional[UserWorkoutPreferences]:
    result = await db.execute(
        select(UserWorkoutPreferences).where(UserWorkoutPreferences.user_id == user_id)
    )
    return result.scalar_one_or_none()


def preferences_from_row(row: Optional[UserWorkoutPreferences]) -> Optional[ProgramPreferencesPayload]:
    if row is None:
        return None
    try:
        limitations_raw = _json_dict(row.limitations_json)
        return ProgramPreferencesPayload(
            goal=row.goal or "general",
            experience=row.experience or "novice",
            location=row.location or "gym",
            available_equipment=_json_list(row.equipment_json) or ["bodyweight"],
            days_per_week=row.days_per_week or 3,
            duration_minutes=row.duration_minutes or 45,
            split_preference=row.split_preference or "auto",
            limitations=ProgramLimitations(**limitations_raw) if limitations_raw else ProgramLimitations(),
            preferred_exercise_ids=_json_list(row.preferred_exercise_ids_json),
            excluded_exercise_ids=_json_list(row.excluded_exercise_ids_json),
            focus_muscles=_json_list(row.focus_muscles_json),
            cardio_preference=row.cardio_preference or "auto",
            notes=row.notes or "",
        )
    except Exception as exc:
        logger.warning("[WorkoutProgram] Broken saved preferences ignored: %s", exc)
        return None


async def save_user_preferences(
    db: AsyncSession,
    user_id: int,
    payload: ProgramPreferencesPayload,
) -> UserWorkoutPreferences:
    row = await get_preferences_row(db, user_id)
    if row is None:
        row = UserWorkoutPreferences(user_id=user_id)
        db.add(row)
    row.goal = payload.goal
    row.location = payload.location
    row.experience = payload.experience
    row.days_per_week = payload.days_per_week
    row.duration_minutes = payload.duration_minutes
    row.split_preference = payload.split_preference
    row.cardio_preference = payload.cardio_preference
    row.equipment_json = json.dumps(payload.available_equipment, ensure_ascii=False)
    row.limitations_json = json.dumps(
        payload.limitations.model_dump(), ensure_ascii=False
    )
    row.preferred_exercise_ids_json = json.dumps(payload.preferred_exercise_ids)
    row.excluded_exercise_ids_json = json.dumps(payload.excluded_exercise_ids)
    row.focus_muscles_json = json.dumps(payload.focus_muscles, ensure_ascii=False)
    row.notes = payload.notes or None
    row.updated_at = datetime.now(timezone.utc)
    await db.commit()
    await db.refresh(row)
    return row


async def build_preferences_response(
    db: AsyncSession, user: User
) -> dict:
    row = await get_preferences_row(db, user.id)
    saved = preferences_from_row(row)
    profile = await build_profile_hints(db, user)
    history = await build_history_hints(db, user.id)
    decision = can_generate_workout_program(user)
    return {
        "preferences": saved,
        "profile": profile,
        "history": history,
        "limit": {
            "allowed": decision.allowed,
            "used": decision.used,
            "limit": decision.limit,
            "remaining": decision.remaining,
            "percent_used": decision.percent_used,
            "message": decision.message,
            "resets_at": decision.resets_at,
        },
    }


def preferences_snapshot(payload: ProgramPreferencesPayload) -> str:
    return json.dumps(payload.model_dump(), ensure_ascii=False)


def load_program_preferences(program: WorkoutProgram) -> ProgramPreferencesPayload:
    raw = _json_dict(program.preferences_json)
    if raw:
        try:
            return ProgramPreferencesPayload(**raw)
        except Exception:
            pass
    return ProgramPreferencesPayload(
        goal=program.goal if program.goal in GOAL_DESCRIPTIONS else "general",
        days_per_week=program.days_per_week or 3,
        duration_minutes=program.duration_minutes or 45,
    )


# ---------------------------------------------------------------------------
# CRUD
# ---------------------------------------------------------------------------

async def get_program(
    db: AsyncSession,
    program_id: int,
    user_id: int,
) -> Optional[WorkoutProgram]:
    result = await db.execute(
        select(WorkoutProgram)
        .where(WorkoutProgram.id == program_id, WorkoutProgram.user_id == user_id)
        .options(selectinload(WorkoutProgram.days).selectinload(WorkoutTemplate.exercises))
        .execution_options(populate_existing=True)
    )
    return result.scalar_one_or_none()


async def list_programs(
    db: AsyncSession,
    user_id: int,
    status: Optional[str] = None,
) -> List[WorkoutProgram]:
    query = (
        select(WorkoutProgram)
        .where(WorkoutProgram.user_id == user_id)
        .options(selectinload(WorkoutProgram.days).selectinload(WorkoutTemplate.exercises))
        .order_by(WorkoutProgram.updated_at.desc(), WorkoutProgram.id.desc())
    )
    if status:
        query = query.where(WorkoutProgram.status == status)
    result = await db.execute(query)
    return list(result.scalars().all())


async def list_program_responses(
    db: AsyncSession,
    user_id: int,
    status: Optional[str] = None,
) -> List[WorkoutProgramResponse]:
    programs = await list_programs(db, user_id, status)
    return [await build_program_response(db, program) for program in programs]


async def get_program_response(
    db: AsyncSession,
    program_id: int,
    user_id: int,
) -> Optional[WorkoutProgramResponse]:
    program = await get_program(db, program_id, user_id)
    if program is None:
        return None
    return await build_program_response(db, program)


async def update_program(
    db: AsyncSession,
    program_id: int,
    user_id: int,
    name: Optional[str] = None,
    description: Optional[str] = None,
    status: Optional[str] = None,
) -> Optional[WorkoutProgram]:
    program = await get_program(db, program_id, user_id)
    if program is None:
        return None
    if name is not None:
        cleaned = _clean_text(name, 255)
        if not cleaned:
            raise ValueError("Название плана не может быть пустым")
        program.name = cleaned
    if description is not None:
        program.description = _clean_text(description, 2000) or None
    if status == "archived":
        program.status = "archived"
    program.updated_at = datetime.now(timezone.utc)
    await db.commit()
    return await get_program(db, program.id, user_id)


async def activate_program(
    db: AsyncSession,
    program_id: int,
    user_id: int,
) -> Optional[WorkoutProgram]:
    program = await get_program(db, program_id, user_id)
    if program is None:
        return None
    if program.ai_status == "pending":
        raise ValueError("План ещё готовится. Попробуйте через несколько секунд")
    if not program.days:
        raise ValueError("Добавьте хотя бы один день с упражнениями")
    for day in program.days:
        if not day.exercises:
            raise ValueError("В каждом дне должно быть хотя бы одно упражнение")

    await db.execute(
        update(WorkoutProgram)
        .where(
            WorkoutProgram.user_id == user_id,
            WorkoutProgram.status == "active",
            WorkoutProgram.id != program.id,
        )
        .values(status="archived", updated_at=datetime.now(timezone.utc))
    )
    await db.flush()
    program.status = "active"
    program.activated_at = datetime.now(timezone.utc)
    program.updated_at = datetime.now(timezone.utc)
    await db.commit()
    return await get_program(db, program.id, user_id)


async def delete_program(
    db: AsyncSession,
    program_id: int,
    user_id: int,
) -> bool:
    program = await get_program(db, program_id, user_id)
    if program is None:
        return False
    # Days stay in the Templates library with their provenance; only the link
    # to the deleted plan is cleared.
    await db.execute(
        update(WorkoutTemplate)
        .where(WorkoutTemplate.program_id == program.id)
        .values(program_id=None, program_day_index=None)
    )
    await db.execute(
        update(WorkoutSession)
        .where(WorkoutSession.program_id == program.id)
        .values(program_id=None)
    )
    await db.flush()
    await db.delete(program)
    await db.commit()
    return True


def _default_preset_days(preset: str) -> List[Tuple[str, str]]:
    if preset == "full_body_1":
        return [("Всё тело", "Грудь, спина, ноги, кор")]
    if preset == "full_body_3":
        return [
            ("Всё тело A", "Грудь, спина, ноги, кор"),
            ("Всё тело B", "Грудь, спина, ноги, кор"),
            ("Всё тело C", "Грудь, спина, ноги, кор"),
        ]
    if preset == "split_3":
        return [
            ("Верх тела", "Грудь, спина, плечи, руки"),
            ("Низ тела", "Ноги, ягодицы, кор"),
            ("Всё тело", "Грудь, спина, ноги, кор"),
        ]
    return []


async def create_manual_program(
    db: AsyncSession,
    user_id: int,
    data: WorkoutProgramCreateRequest,
) -> WorkoutProgram:
    preset = data.preset or "custom"
    day_specs = _default_preset_days(preset)
    default_names = {
        "full_body_1": "Мой план · 1 тренировка — всё тело",
        "full_body_3": "Мой план · 3 тренировки — всё тело",
        "split_3": "Мой план · 3 тренировки — сплит",
        "custom": "Мой план тренировок",
    }
    split_type = {
        "full_body_1": "full_body",
        "full_body_3": "full_body",
        "split_3": "upper_lower",
        "custom": "custom",
    }.get(preset, "custom")
    days_count = data.days_per_week or (len(day_specs) if day_specs else 3)
    program = WorkoutProgram(
        user_id=user_id,
        name=_clean_text(data.name, 255) or default_names.get(preset, "Мой план тренировок"),
        description=data.description,
        goal=data.goal or "general",
        split_type=split_type,
        days_per_week=max(1, min(6, int(days_count or 3))),
        duration_minutes=45,
        source="manual",
        status="draft",
        ai_status="none",
        preferences_json=preferences_snapshot(
            ProgramPreferencesPayload(
                goal=data.goal or "general",
                days_per_week=max(1, min(6, int(days_count or 3))),
            )
        ),
        warnings_json=json.dumps([], ensure_ascii=False),
    )
    db.add(program)
    await db.flush()

    for index, (name, focus) in enumerate(day_specs):
        template = WorkoutTemplate(
            user_id=user_id,
            name=name,
            description=focus,
            is_default=False,
            program_id=program.id,
            program_day_index=index,
            source="manual",
        )
        db.add(template)

    await db.commit()
    return await get_program(db, program.id, user_id)


async def reindex_program_days(db: AsyncSession, program_id: int) -> None:
    result = await db.execute(
        select(WorkoutTemplate)
        .where(WorkoutTemplate.program_id == program_id)
        .order_by(WorkoutTemplate.program_day_index, WorkoutTemplate.id)
    )
    days = list(result.scalars().all())
    # Two-phase update avoids colliding with the partial unique index.
    for offset, day in enumerate(days):
        day.program_day_index = -(offset + 1)
    await db.flush()
    for index, day in enumerate(days):
        day.program_day_index = index
    await db.flush()


async def add_program_day(
    db: AsyncSession,
    program_id: int,
    user_id: int,
    data: WorkoutProgramDayCreate,
) -> Optional[WorkoutTemplate]:
    program = await get_program(db, program_id, user_id)
    if program is None:
        return None
    existing = list(program.days or [])
    if len(existing) >= 6:
        raise ValueError("В плане может быть не больше 6 тренировочных дней")
    next_index = max(
        [day.program_day_index for day in existing if day.program_day_index is not None] or [-1]
    ) + 1
    template = WorkoutTemplate(
        user_id=user_id,
        name=_clean_text(data.name, 255) or f"День {next_index + 1}",
        description=_clean_text(data.description, 1000) or None,
        is_default=False,
        program_id=program.id,
        program_day_index=next_index,
        source="manual",
    )
    db.add(template)
    await db.flush()

    from app.services.exercise_muscles import resolve_session_catalog_row

    for i, exercise_data in enumerate(data.exercises):
        catalog_row = await resolve_session_catalog_row(
            db, user_id, exercise_data.catalog_id, exercise_data.name
        )
        db.add(
            WorkoutTemplateExercise(
                template_id=template.id,
                name=exercise_data.name,
                catalog_id=catalog_row.id if catalog_row else None,
                order=exercise_data.order or i,
                target_sets=exercise_data.target_sets,
                target_reps=exercise_data.target_reps,
                target_weight_kg=exercise_data.target_weight_kg,
                target_duration_seconds=exercise_data.target_duration_seconds,
                target_distance_m=exercise_data.target_distance_m,
                exercise_type=exercise_data.exercise_type or "weight_reps",
                rest_seconds=exercise_data.rest_seconds,
                superset_group=(
                    str(getattr(exercise_data, "superset_group", None)).strip().upper() or None
                    if getattr(exercise_data, "superset_group", None)
                    else None
                ),
                notes=exercise_data.notes,
            )
        )
    program.days_per_week = max(1, min(6, max(program.days_per_week or 1, next_index + 1)))
    program.updated_at = datetime.now(timezone.utc)
    await db.commit()
    return await _get_template_with_exercises(db, template.id, user_id)


async def _get_template_with_exercises(
    db: AsyncSession, template_id: int, user_id: int
) -> Optional[WorkoutTemplate]:
    result = await db.execute(
        select(WorkoutTemplate)
        .where(WorkoutTemplate.id == template_id, WorkoutTemplate.user_id == user_id)
        .options(selectinload(WorkoutTemplate.exercises))
        .execution_options(populate_existing=True)
    )
    return result.scalar_one_or_none()


async def reorder_program_days(
    db: AsyncSession,
    program_id: int,
    user_id: int,
    template_ids: Sequence[int],
) -> Optional[WorkoutProgram]:
    program = await get_program(db, program_id, user_id)
    if program is None:
        return None
    days = list(program.days or [])
    existing_ids = {day.id for day in days}
    if len(template_ids) != len(days) or set(template_ids) != existing_ids:
        raise ValueError("Список дней не совпадает с днями плана")
    by_id = {day.id: day for day in days}
    ordered = [by_id[tid] for tid in template_ids]
    for offset, day in enumerate(ordered):
        day.program_day_index = -(offset + 1)
    await db.flush()
    for index, day in enumerate(ordered):
        day.program_day_index = index
    program.updated_at = datetime.now(timezone.utc)
    await db.commit()
    return await get_program(db, program.id, user_id)


__all__ = [
    "resolve_split_type",
    "count_limits",
    "goal_param_defaults",
    "build_program_blueprint",
    "filter_allowed_exercises",
    "catalog_to_prompt_dicts",
    "validate_workout_program",
    "build_fallback_program",
    "default_exercise_params",
    "estimate_day_minutes",
    "build_profile_hints",
    "build_history_hints",
    "build_program_progress",
    "build_program_response",
    "get_preferences_row",
    "preferences_from_row",
    "save_user_preferences",
    "build_preferences_response",
    "preferences_snapshot",
    "load_program_preferences",
    "get_program",
    "list_programs",
    "list_program_responses",
    "get_program_response",
    "update_program",
    "activate_program",
    "delete_program",
    "create_manual_program",
    "add_program_day",
    "reorder_program_days",
    "reindex_program_days",
]
