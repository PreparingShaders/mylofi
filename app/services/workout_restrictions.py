"""Conservative exercise restrictions for reported limitations.

The rules are intentionally simple and conservative: they only remove
movements that are commonly flagged for a sensitive area and leave the rest of
the catalog available, so a plan always has safe alternatives. They are not a
diagnosis or medical advice; the UI shows a disclaimer next to the result.
"""
from typing import Iterable, List, Sequence

LIMITATION_TAGS = (
    "none",
    "knees",
    "lower_back",
    "shoulders",
    "elbows_wrists",
    "heart_pressure",
    "other",
)

LIMITATION_LABELS = {
    "none": "Нет",
    "knees": "Колени",
    "lower_back": "Нижняя часть спины",
    "shoulders": "Плечи",
    "elbows_wrists": "Локти / запястья",
    "heart_pressure": "Сердце / давление",
    "other": "Другое",
}

JUMP_IMPACT_KEYWORDS = (
    "бёрпи",
    "берпи",
    "прыж",
    "выпрыг",
    "скакалк",
    "джамп",
    "burpee",
    "jump",
)

# For a reported knee limitation we are deliberately stricter than the
# original "no jumping" list: loaded deep knee flexion (squats, lunges, leg
# presses, hack squats, leg extensions/curls), heavy axial hinges and running
# impact are all removed. Hip-dominant glute work on machines/floor and
# low-impact cardio stay available.
KNEE_RISK_KEYWORDS = JUMP_IMPACT_KEYWORDS + (
    "присед",
    "выпад",
    "болгар",
    "зашаг",
    "вышаг",
    "ступень",
    "пистолет",
    "жим ногами",
    "жим одной ногой",
    "жим ногой",
    "гакк",
    "разгибание ног",
    "разгибания ног",
    "сгибание ног",
    "сгибания ног",
    "подъем на носки",
    "подъём на носки",
    "подъемы на носки",
    "подъёмы на носки",
    "румынская тяга",
    "становая",
    "трастер",
    "манмейкер",
    "бег",
    "спринт",
)

LOWER_BACK_KEYWORDS = (
    "становая",
    "гиперэкстенз",
    "румынская тяга",
    "тяга штанги в наклоне",
    "тяга т-грифа",
    "наклоны вперёд",
    "наклоны вперед",
    "good morning",
)

SHOULDER_OVERHEAD_KEYWORDS = (
    "армейский жим",
    "жим стоя",
    "жим сидя",
    "жим гантелей сидя",
    "жим в смите сидя",
    "жим в хаммере на плечи",
    "жим арнольда",
    "протяжка со штангой",
    "жим гири одной рукой",
    "жим штанги лежа",
    "жим лежа широким",
    "разведение рук",
)

HIGH_INTENSITY_KEYWORDS = (
    "интервал",
    "спринт",
    "табата",
    "hiit",
    "высокоинтенсив",
    "бёрпи",
    "берпи",
    "прыж",
    "скакалк",
    "burpee",
    "jump",
)


def _name(ex) -> str:
    if isinstance(ex, dict):
        value = ex.get("name")
    else:
        value = getattr(ex, "name", "")
    return str(value or "").strip().lower()


def _equipment(ex) -> str:
    if isinstance(ex, dict):
        value = ex.get("equipment")
    else:
        value = getattr(ex, "equipment", "")
    return str(value or "").strip().lower()


def _group(ex) -> str:
    if isinstance(ex, dict):
        value = ex.get("muscle_group")
    else:
        value = getattr(ex, "muscle_group", "")
    return str(value or "").strip().lower()


def _contains(name: str, keywords: Sequence[str]) -> bool:
    return any(keyword in name for keyword in keywords)


def is_excluded_by_limitations(ex, tags: Iterable[str]) -> bool:
    """Whether one catalog row should be filtered out for the given tags."""
    active = {str(tag) for tag in tags or [] if tag and tag != "none"}
    if not active:
        return False

    name = _name(ex)
    equipment = _equipment(ex)
    group = _group(ex)

    if "knees" in active:
        if equipment == "jump_rope" or _contains(name, KNEE_RISK_KEYWORDS):
            return True
        # Quadriceps-dominant work is the most direct knee load in the
        # catalog (squats, lunges, leg presses, hack squats, extensions).
        if group == "quadriceps":
            return True

    if "lower_back" in active:
        if _contains(name, LOWER_BACK_KEYWORDS):
            return True
        # Heavy barbell bent-over rows load the lower back the same way.
        if equipment == "barbell" and "наклоне" in name and "тяга" in name:
            return True
        if "сумо" in name and "становая" in name:
            return True

    if "shoulders" in active:
        if group == "shoulders" and _contains(name, SHOULDER_OVERHEAD_KEYWORDS):
            return True
        if _contains(name, SHOULDER_OVERHEAD_KEYWORDS) and group in ("shoulders", "chest"):
            return True
        if group == "shoulders" and "жим" in name and "шраг" not in name:
            return True

    if "elbows_wrists" in active:
        if equipment == "ez_bar":
            return True
        if group == "biceps" and equipment == "barbell":
            return True
        if group == "triceps" and equipment == "barbell" and "французский" in name:
            return True
        if "сгибания рук со штангой" in name:
            return True

    if "heart_pressure" in active:
        if equipment == "jump_rope" or _contains(name, HIGH_INTENSITY_KEYWORDS):
            return True

    return False


def filter_exercises_by_limitations(exercises: Sequence, tags: Iterable[str]) -> List:
    """Keep only the exercises that pass every active conservative rule."""
    tag_list = [tag for tag in (tags or []) if tag and tag != "none"]
    if not tag_list:
        return list(exercises)
    return [ex for ex in exercises if not is_excluded_by_limitations(ex, tag_list)]


def restriction_warnings(tags: Iterable[str], note: str | None = None) -> List[str]:
    """Human-readable warnings shown on the program review screen."""
    active = [str(tag) for tag in tags or [] if tag and tag != "none"]
    warnings: List[str] = []
    if not active:
        return warnings
    labels = [LIMITATION_LABELS.get(tag, tag) for tag in active]
    warnings.append(
        "Учтены ограничения: " + ", ".join(labels)
        + ". Это не медицинская рекомендация — при боли или ухудшении самочувствия остановитесь и обратитесь к врачу."
    )
    if "knees" in active:
        warnings.append(
            "Для коленей исключены приседания, выпады, жим ногами, гакк-приседания, "
            "разгибания/сгибания ног, прыжки, бег и тяжёлые осевые тяги. "
            "Оставшиеся упражнения тоже выполняйте только без боли; при нестабильности "
            "колена обратитесь к врачу или инструктору ЛФК."
        )
    if "heart_pressure" in active:
        warnings.append(
            "Высокоинтенсивные упражнения исключены; отдых между подходами увеличен. "
            "Проверьте нагрузку с врачом."
        )
    if "other" in active:
        warnings.append(
            "Проверьте упражнения с врачом или тренером"
            + (f" (комментарий: {note})." if note else ".")
        )
    return warnings


__all__ = [
    "LIMITATION_TAGS",
    "LIMITATION_LABELS",
    "is_excluded_by_limitations",
    "filter_exercises_by_limitations",
    "restriction_warnings",
]
