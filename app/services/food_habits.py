"""Compact per-user food habits: aggregation, confirmed attributes and prompt prior.

The habit profile is a derived cache over ``meals``: one row per canonical
``dish_key`` (``user_food_habits``). Frequency is a recency-weighted counter
with a 45-day half-life; typical portion/macros are the median of the last
seven observations. Only **user-confirmed** hidden attributes (clarification
answers, manual macro edits for typical values) are ever stored as habits -
model guesses never are, otherwise the model would confirm its own guess on the
next photo.
"""

from __future__ import annotations

import json
import logging
import math
import re
from datetime import datetime
from statistics import median
from typing import Any, Iterable, Optional

from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.timeutils import as_utc_optional, utcnow
from app.models import Meal, MealStatus, UserFoodHabit

logger = logging.getLogger(__name__)

# Recency half-life of the frequency counter (days).
HALF_LIFE_DAYS = 45.0
# A dish becomes a habit once it has been seen at least twice and its
# effective score is at least 1.5.
HABIT_MIN_EFFECTIVE_SCORE = 1.5
HABIT_MIN_SEEN_COUNT = 2
# An attribute counts as a strong prior worth skipping a question for only
# after two confirmations that are not older than 120 days.
HABIT_STRONG_CONFIRMATIONS = 2
HABIT_CONFIRMATION_MAX_AGE_DAYS = 120
# Older confirmations stay in history but no longer count as confidence.
HABIT_ATTRIBUTE_STALE_DAYS = 180
HABIT_TOP_LIMIT = 20
HABIT_PROMPT_TOP_LIMIT = 10
HABIT_PROMPT_LINE_LIMIT = 10
# Weekly compaction threshold: rows below this effective score and last seen
# longer than the retention window are dropped.
HABIT_PRUNE_EFFECTIVE_SCORE = 0.5
HABIT_PRUNE_RETENTION_DAYS = 120
RECENT_OBSERVATIONS_LIMIT = 7
MAX_DISPLAY_NAME_CHARS = 120

DISH_KEY_RE = re.compile(r"^[а-яё][а-яё0-9 -]{1,48}$")
_DISH_KEY_CLEAN_RE = re.compile(r"[^а-яё0-9 -]+")

# Controlled vocabulary of hidden attributes. Keys not in this map are dropped
# by ``sanitize_attributes``; extend here and cover the change with tests.
ATTRIBUTE_ENUMS: dict[str, tuple[str, ...]] = {
    "cooking": (
        "deep_fried",
        "pan_fried",
        "air_fried",
        "baked",
        "boiled",
        "steamed",
        "grilled",
        "raw",
    ),
    "hidden_fat": ("none", "oil", "butter", "mayonnaise", "cheese", "sauce"),
    "added_sugar": ("none", "low", "regular"),
    "sauce": ("none", "oil", "mayonnaise", "yogurt", "cheese", "other"),
    "protein_source": (
        "poultry",
        "fish",
        "lean_meat",
        "processed_meat",
        "legumes",
        "dairy",
        "eggs",
        "none",
    ),
}
# Numeric attribute with an allowed range.
FAT_PCT_KEY = "fat_pct"
FAT_PCT_RANGE = (0.0, 82.0)
# Boolean attributes.
ATTRIBUTE_BOOLS = ("vegetables", "whole_grain", "processed")
# Attributes that make sense as a personal default and are shown in the prompt.
PROMPT_ATTRIBUTE_KEYS = ("fat_pct", "cooking", "hidden_fat", "added_sugar", "sauce")

ATTRIBUTE_TITLES: dict[str, str] = {
    "fat_pct": "Жирность",
    "cooking": "Способ приготовления",
    "hidden_fat": "Скрытый жир",
    "added_sugar": "Сахар",
    "sauce": "Заправка",
    "protein_source": "Источник белка",
    "vegetables": "Овощи",
    "whole_grain": "Цельные злаки",
    "processed": "Переработка",
}

ATTRIBUTE_VALUE_LABELS: dict[str, dict[str, str]] = {
    "cooking": {
        "deep_fried": "во фритюре",
        "pan_fried": "на сковороде",
        "air_fried": "в аэрогриле",
        "baked": "в духовке",
        "boiled": "варёное",
        "steamed": "на пару",
        "grilled": "на гриле",
        "raw": "сырое",
    },
    "hidden_fat": {
        "none": "без скрытого жира",
        "oil": "масло",
        "butter": "сливочное масло",
        "mayonnaise": "майонез",
        "cheese": "сыр",
        "sauce": "соус",
    },
    "added_sugar": {
        "none": "без сахара",
        "low": "немного сахара",
        "regular": "с сахаром",
    },
    "sauce": {
        "none": "без заправки",
        "oil": "масло",
        "mayonnaise": "майонез",
        "yogurt": "йогуртовая заправка",
        "cheese": "сырный соус",
        "other": "другая заправка",
    },
    "protein_source": {
        "poultry": "птица",
        "fish": "рыба",
        "lean_meat": "нежирное мясо",
        "processed_meat": "переработанное мясо",
        "legumes": "бобовые",
        "dairy": "молочный белок",
        "eggs": "яйца",
        "none": "без белка",
    },
}


def _now_aware(now: Optional[datetime]) -> datetime:
    value = as_utc_optional(now)
    return value or utcnow()


def normalize_dish_key(raw: Any, dish_name: Optional[str] = None) -> Optional[str]:
    """Canonical habit key: lowercase, 1-3 words, no punctuation, <= 48 chars.

    Prefers the model-provided ``dish_key``; when it is missing or malformed
    (Latin brand names, punctuation, too long) falls back to a conservative
    lowercase cleanup of ``dish_name``. Returns ``None`` when nothing usable is
    left, in which case the meal simply does not enter the habit profile.
    """
    candidates = [raw, dish_name]
    for candidate in candidates:
        if not isinstance(candidate, str):
            continue
        text = candidate.strip().lower().replace("ё", "ё")
        text = text.replace("–", "-").replace("—", "-")
        text = re.sub(r"\s+", " ", text).strip(" -")
        if not text:
            continue
        if DISH_KEY_RE.match(text) and len(text) <= 48:
            return text
        cleaned = _DISH_KEY_CLEAN_RE.sub(" ", text)
        cleaned = re.sub(r"\s+", " ", cleaned).strip(" -")
        if len(cleaned) > 48:
            cleaned = cleaned[:48].rsplit(" ", 1)[0].strip(" -")
        if cleaned and DISH_KEY_RE.match(cleaned):
            return cleaned
    return None


def sanitize_attributes(raw: Any) -> dict[str, Any]:
    """Keep only whitelisted attributes with valid values; drop the rest."""
    if not isinstance(raw, dict):
        return {}
    cleaned: dict[str, Any] = {}
    for key, value in raw.items():
        if not isinstance(key, str):
            continue
        if key in ATTRIBUTE_ENUMS:
            if isinstance(value, str) and value in ATTRIBUTE_ENUMS[key]:
                cleaned[key] = value
        elif key == FAT_PCT_KEY:
            if isinstance(value, bool):
                continue
            try:
                number = float(value)
            except (TypeError, ValueError):
                continue
            if math.isfinite(number) and FAT_PCT_RANGE[0] <= number <= FAT_PCT_RANGE[1]:
                cleaned[key] = int(number) if number.is_integer() else round(number, 1)
        elif key in ATTRIBUTE_BOOLS:
            if isinstance(value, bool):
                cleaned[key] = value
    return cleaned


def format_attribute_text(key: str, value: Any) -> str:
    """Human-readable value used in the habits API and UI labels."""
    if key == "fat_pct":
        return f"{value}%"
    if key in ATTRIBUTE_VALUE_LABELS and isinstance(value, str):
        return ATTRIBUTE_VALUE_LABELS[key].get(value, value)
    if isinstance(value, bool):
        return "да" if value else "нет"
    return str(value)


def format_attribute_label(key: str, value: Any) -> str:
    title = ATTRIBUTE_TITLES.get(key, key)
    return f"{title}: {format_attribute_text(key, value)}"


# --- decay math ---------------------------------------------------------------


def _half_life_decay(delta_days: float) -> float:
    return 0.5 ** (max(0.0, float(delta_days)) / HALF_LIFE_DAYS)


def _days_between(later: datetime, earlier: Optional[datetime]) -> float:
    if earlier is None:
        return 0.0
    return max(0.0, (later - earlier).total_seconds() / 86400.0)


def decayed_score_on_observe(
    old_score: float, last_seen_at: Optional[datetime], now: datetime
) -> float:
    """New score after one more occurrence: decay old score, then add 1."""
    last_seen = as_utc_optional(last_seen_at)
    if last_seen is None:
        return float(old_score or 0.0) + 1.0
    return float(old_score or 0.0) * _half_life_decay(_days_between(now, last_seen)) + 1.0


def effective_score(
    decayed_score: float, last_seen_at: Optional[datetime], now: Optional[datetime] = None
) -> float:
    """Score decayed to ``now`` - what the ranking and thresholds compare."""
    now_dt = _now_aware(now)
    last_seen = as_utc_optional(last_seen_at)
    if last_seen is None:
        return float(decayed_score or 0.0)
    return float(decayed_score or 0.0) * _half_life_decay(_days_between(now_dt, last_seen))


# --- observations / typical values --------------------------------------------


def _observation_from_meal(meal: Meal) -> Optional[dict[str, Any]]:
    if meal is None or meal.calories is None:
        return None
    portion = None
    details = meal.ai_details if isinstance(getattr(meal, "ai_details", None), dict) else {}
    raw_portion = details.get("portion_g")
    if isinstance(raw_portion, (int, float)) and not isinstance(raw_portion, bool):
        number = float(raw_portion)
        if math.isfinite(number) and 0 < number <= 5000:
            portion = round(number, 1)
    return {
        "portion_g": portion,
        "calories": round(float(meal.calories or 0.0), 1),
        "protein_g": round(float(meal.protein_g or 0.0), 1),
        "fat_g": round(float(meal.fat_g or 0.0), 1),
        "carbs_g": round(float(meal.carbs_g or 0.0), 1),
        "observed_at": (as_utc_optional(meal.eaten_at) or utcnow()).isoformat(),
    }


def median_typical(recent: Iterable[dict[str, Any]]) -> dict[str, Optional[float]]:
    """Median of the rolling observations per metric (robust to outliers)."""
    rows = [row for row in recent if isinstance(row, dict)]
    out: dict[str, Optional[float]] = {}
    for field in ("portion_g", "calories", "protein_g", "fat_g", "carbs_g"):
        values = []
        for row in rows:
            value = row.get(field)
            if isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value):
                values.append(float(value))
        out[field] = round(float(median(values)), 1) if values else None
    return out


def _attribute_entries(habit: UserFoodHabit, now: datetime) -> list[dict[str, Any]]:
    """Decode stored attribute confirmations into a uniform list.

    ``active`` means the confirmation is fresh enough (<= 180 days) to be
    displayed; ``strong`` is the prior the clarification gate may rely on
    (>= 2 confirmations and <= 120 days old).
    """
    result: list[dict[str, Any]] = []
    for key, entry in (habit.attributes or {}).items():
        if not isinstance(entry, dict) or "value" not in entry:
            continue
        confirmed_at = None
        raw_at = entry.get("last_confirmed_at")
        if isinstance(raw_at, str):
            try:
                confirmed_at = datetime.fromisoformat(raw_at)
            except ValueError:
                confirmed_at = None
        confirmed_at = as_utc_optional(confirmed_at)
        age_days = _days_between(now, confirmed_at) if confirmed_at else float("inf")
        confirmations = int(entry.get("confirmations") or 1)
        result.append(
            {
                "key": key,
                "value": entry.get("value"),
                "confirmations": confirmations,
                "last_confirmed_at": confirmed_at,
                "source": entry.get("source"),
                "active": age_days <= HABIT_ATTRIBUTE_STALE_DAYS,
                "strong": (
                    confirmations >= HABIT_STRONG_CONFIRMATIONS
                    and age_days <= HABIT_CONFIRMATION_MAX_AGE_DAYS
                ),
            }
        )
    return result


def _serialize_habit(habit: UserFoodHabit, now: datetime) -> dict[str, Any]:
    score = effective_score(habit.decayed_score, habit.last_seen_at, now)
    attributes = []
    for entry in _attribute_entries(habit, now):
        attributes.append(
            {
                "key": entry["key"],
                "label": format_attribute_label(entry["key"], entry["value"]),
                "value": entry["value"],
                "confirmations": entry["confirmations"],
                "last_confirmed_at": entry["last_confirmed_at"],
                "source": entry["source"],
                "strong": entry["strong"],
                "active": entry["active"],
            }
        )
    return {
        "dish_key": habit.dish_key,
        "display_name": habit.display_name,
        "seen_count": int(habit.seen_count or 0),
        "effective_score": round(score, 2),
        "last_seen_at": as_utc_optional(habit.last_seen_at),
        "attributes": attributes,
        "typical": median_typical(habit.recent),
    }


# --- writes -------------------------------------------------------------------


async def _get_or_create_habit(
    db: AsyncSession,
    meal: Meal,
    now: datetime,
    *,
    lock: bool = True,
) -> Optional[UserFoodHabit]:
    if not meal.user_id or not meal.dish_key:
        return None
    query = select(UserFoodHabit).where(
        UserFoodHabit.user_id == meal.user_id,
        UserFoodHabit.dish_key == meal.dish_key,
    )
    if lock:
        query = query.with_for_update()
    result = await db.execute(query)
    habit = result.scalar_one_or_none()
    if habit is not None:
        return habit
    display_name = " ".join(str(meal.dish_name or meal.dish_key).split())[:MAX_DISPLAY_NAME_CHARS]
    habit = UserFoodHabit(
        user_id=meal.user_id,
        dish_key=meal.dish_key,
        display_name=display_name or meal.dish_key,
        seen_count=0,
        decayed_score=0.0,
        recent_json="[]",
        attributes_json="{}",
        created_at=now,
        updated_at=now,
    )
    db.add(habit)
    await db.flush()
    return habit


async def record_meal_habit(
    db: AsyncSession,
    meal: Meal,
    *,
    now: Optional[datetime] = None,
) -> Optional[UserFoodHabit]:
    """Bump frequency + typical observation for a completed meal.

    Model-inferred attributes are deliberately ignored here: confirmed
    attributes only arrive through :func:`record_confirmed_attributes`.
    """
    if meal is None or not meal.dish_key or meal.user_id is None:
        return None
    if meal.status != MealStatus.COMPLETED or meal.calories is None:
        return None
    now_dt = _now_aware(now)
    habit = await _get_or_create_habit(db, meal, now_dt)
    if habit is None:
        return None
    observed_at = as_utc_optional(meal.eaten_at) or now_dt

    habit.decayed_score = decayed_score_on_observe(
        habit.decayed_score, habit.last_seen_at, now_dt
    )
    habit.seen_count = int(habit.seen_count or 0) + 1
    first_seen = as_utc_optional(habit.first_seen_at)
    habit.first_seen_at = min(first_seen, observed_at) if first_seen else observed_at
    habit.last_seen_at = now_dt
    if not habit.display_name:
        habit.display_name = " ".join(str(meal.dish_name or meal.dish_key).split())[:MAX_DISPLAY_NAME_CHARS]
    else:
        # Keep the freshest human wording bounded, but never blank.
        fresh_name = " ".join(str(meal.dish_name or "").split())[:MAX_DISPLAY_NAME_CHARS]
        if fresh_name:
            habit.display_name = fresh_name

    observation = _observation_from_meal(meal)
    if observation is not None:
        recent = list(habit.recent)
        recent.append(observation)
        habit.recent_json = json.dumps(recent[-RECENT_OBSERVATIONS_LIMIT:], ensure_ascii=False)
    habit.updated_at = now_dt
    await db.flush()
    return habit


async def record_confirmed_attributes(
    db: AsyncSession,
    meal: Meal,
    attributes: dict[str, Any],
    *,
    source: str = "clarification",
    now: Optional[datetime] = None,
) -> Optional[UserFoodHabit]:
    """Merge user-confirmed attributes into the dish habit.

    Counts per value are kept so a repeated answer wins over a one-off, and a
    tie is resolved in favour of the freshest answer. A single dissent never
    wipes out a stable prior.
    """
    if meal is None or not meal.dish_key or meal.user_id is None:
        return None
    cleaned = sanitize_attributes(attributes)
    if not cleaned:
        return None
    now_dt = _now_aware(now)
    habit = await _get_or_create_habit(db, meal, now_dt)
    if habit is None:
        return None
    # A meal that appeared only through a clarification still counts as seen.
    if int(habit.seen_count or 0) == 0:
        habit.seen_count = 1
        habit.decayed_score = max(float(habit.decayed_score or 0.0), 1.0)
        habit.last_seen_at = now_dt
        habit.first_seen_at = as_utc_optional(meal.eaten_at) or now_dt
        observation = _observation_from_meal(meal)
        if observation is not None:
            habit.recent_json = json.dumps([observation], ensure_ascii=False)

    attributes_map = dict(habit.attributes or {})
    stamp = now_dt.isoformat()
    for key, value in cleaned.items():
        entry = attributes_map.get(key)
        entry = dict(entry) if isinstance(entry, dict) else {}
        counts = entry.get("counts")
        counts = dict(counts) if isinstance(counts, dict) else {}
        value_key = json.dumps(value, ensure_ascii=False)
        counts[value_key] = int(counts.get(value_key, 0)) + 1
        current_key = json.dumps(entry.get("value"), ensure_ascii=False) if "value" in entry else None
        # Most frequent value wins; a tie goes to the freshly confirmed value.
        best_key = max(
            counts,
            key=lambda candidate: (int(counts[candidate]), candidate == value_key),
        )
        current_count = int(counts.get(current_key, 0)) if current_key is not None else -1
        if best_key == value_key and (current_key != value_key and int(counts[value_key]) >= current_count):
            entry["value"] = value
            current_key = value_key
        elif "value" not in entry:
            entry["value"] = value
            current_key = value_key
        entry["confirmations"] = int(counts.get(current_key, 1))
        entry["counts"] = counts
        entry["last_confirmed_at"] = stamp
        entry["source"] = source
        attributes_map[key] = entry

    habit.attributes_json = json.dumps(attributes_map, ensure_ascii=False)
    habit.updated_at = now_dt
    await db.flush()
    return habit


async def record_manual_edit(
    db: AsyncSession,
    meal: Meal,
    changed_fields: set[str],
    *,
    now: Optional[datetime] = None,
) -> Optional[UserFoodHabit]:
    """User hand-edited macros/portion: refresh typical values of the habit.

    Semantic hidden attributes cannot be inferred reliably from a number edit,
    so only the rolling observation is updated and ``seen_count`` is untouched.
    """
    relevant = {"calories", "protein_g", "fat_g", "carbs_g"}
    if meal is None or not meal.dish_key or not (set(changed_fields) & relevant):
        return None
    if meal.status != MealStatus.COMPLETED:
        return None
    now_dt = _now_aware(now)
    result = await db.execute(
        select(UserFoodHabit)
        .where(UserFoodHabit.user_id == meal.user_id, UserFoodHabit.dish_key == meal.dish_key)
        .with_for_update()
    )
    habit = result.scalar_one_or_none()
    if habit is None:
        return None
    observation = _observation_from_meal(meal)
    if observation is None:
        return None
    observation["source"] = "manual_edit"
    recent = list(habit.recent)
    recent.append(observation)
    habit.recent_json = json.dumps(recent[-RECENT_OBSERVATIONS_LIMIT:], ensure_ascii=False)
    habit.updated_at = now_dt
    await db.flush()
    return habit


# --- reads --------------------------------------------------------------------


async def load_food_habits(
    db: AsyncSession,
    user_id: int,
    *,
    now: Optional[datetime] = None,
    min_score: Optional[float] = None,
    limit: int = HABIT_TOP_LIMIT,
) -> list[dict[str, Any]]:
    """Top habits with decayed effective score, attributes and typical macros."""
    now_dt = _now_aware(now)
    result = await db.execute(
        select(UserFoodHabit)
        .where(UserFoodHabit.user_id == user_id)
        .order_by(UserFoodHabit.decayed_score.desc())
        .limit(100)
    )
    habits = []
    for row in result.scalars().all():
        item = _serialize_habit(row, now_dt)
        if min_score is not None and item["effective_score"] < min_score:
            continue
        if min_score is not None and item["seen_count"] < HABIT_MIN_SEEN_COUNT:
            continue
        habits.append(item)
    habits.sort(key=lambda item: item["effective_score"], reverse=True)
    return habits[:limit]


async def load_habit_profiles_map(
    db: AsyncSession,
    user_id: int,
    *,
    now: Optional[datetime] = None,
) -> dict[str, dict[str, Any]]:
    """Map dish_key -> strong attributes + frequency for the clarification gate."""
    now_dt = _now_aware(now)
    result = await db.execute(
        select(UserFoodHabit)
        .where(UserFoodHabit.user_id == user_id)
        .order_by(UserFoodHabit.decayed_score.desc())
        .limit(100)
    )
    mapping: dict[str, dict[str, Any]] = {}
    for row in result.scalars().all():
        score = effective_score(row.decayed_score, row.last_seen_at, now_dt)
        if row.seen_count < HABIT_MIN_SEEN_COUNT or score < HABIT_MIN_EFFECTIVE_SCORE:
            continue
        attrs: dict[str, dict[str, Any]] = {}
        for entry in _attribute_entries(row, now_dt):
            if not entry["active"]:
                continue
            attrs[entry["key"]] = {
                "value": entry["value"],
                "confirmations": entry["confirmations"],
                "strong": entry["strong"],
                "last_confirmed_at": entry["last_confirmed_at"].isoformat()
                if entry["last_confirmed_at"]
                else None,
            }
        if attrs:
            mapping[row.dish_key] = {
                "effective_score": round(score, 2),
                "seen_count": int(row.seen_count or 0),
                "attributes": attrs,
            }
    return mapping


def build_habit_prompt_block(habits: list[dict[str, Any]]) -> str:
    """Compact prompt block: <= 10 lines with confirmed hidden attributes only.

    Deliberately contains no typical portions or macros: a habit is a default
    for hidden properties, never a reason to argue with the photo's scale.
    """
    lines: list[str] = []
    for habit in habits:
        if len(lines) >= HABIT_PROMPT_LINE_LIMIT:
            break
        fragments: list[str] = []
        max_confirmations = 0
        for attribute in habit.get("attributes") or []:
            if not isinstance(attribute, dict):
                continue
            key = attribute.get("key")
            if key not in PROMPT_ATTRIBUTE_KEYS:
                continue
            if not attribute.get("active", True):
                continue
            value = attribute.get("value")
            fragments.append(
                f"{ATTRIBUTE_TITLES.get(key, key).lower()} — {format_attribute_text(key, value)}"
            )
            max_confirmations = max(max_confirmations, int(attribute.get("confirmations") or 0))
        if not fragments:
            continue
        name = " ".join(str(habit.get("display_name") or habit.get("dish_key") or "").split())[:80]
        if not name:
            continue
        lines.append(
            f"- {name} — обычно {', '.join(fragments)} (подтверждено {max_confirmations} раз)"
        )
    if not lines:
        return ""
    return (
        "Привычные продукты пользователя (по подтверждённой истории; используй только как "
        "допущение по умолчанию для скрытых свойств — фото и комментарий пользователя "
        "приоритетнее, и если привычка относится к другому блюду — не применяй её):\n"
        + "\n".join(lines)
    )


async def clear_food_habits(db: AsyncSession, user_id: int) -> int:
    """Delete the whole habit profile of one user; returns removed rows."""
    result = await db.execute(
        delete(UserFoodHabit).where(UserFoodHabit.user_id == user_id)
    )
    await db.commit()
    return int(result.rowcount or 0)


async def rebuild_user_food_habits(
    db: AsyncSession,
    user_id: int,
    *,
    now: Optional[datetime] = None,
) -> int:
    """Rebuild frequency/typical cache from all completed meals.

    Confirmed attributes are preserved across the rebuild. Frequency is
    replayed in chronological order using each meal's ``eaten_at`` as the
    observation instant, so the result matches the incremental path.
    """
    now_dt = _now_aware(now)
    existing_result = await db.execute(
        select(UserFoodHabit).where(UserFoodHabit.user_id == user_id)
    )
    existing_rows = list(existing_result.scalars().all())
    preserved_attrs = {
        row.dish_key: row.attributes_json for row in existing_rows if row.attributes_json
    }
    await db.execute(delete(UserFoodHabit).where(UserFoodHabit.user_id == user_id))
    await db.flush()

    meals_result = await db.execute(
        select(Meal)
        .where(
            Meal.user_id == user_id,
            Meal.status == MealStatus.COMPLETED,
            Meal.dish_key.is_not(None),
            Meal.calories.is_not(None),
        )
        .order_by(Meal.eaten_at.asc())
    )
    aggregates: dict[str, dict[str, Any]] = {}
    for meal in meals_result.scalars().all():
        key = meal.dish_key
        if not key:
            continue
        observed_at = as_utc_optional(meal.eaten_at) or now_dt
        aggregate = aggregates.get(key)
        if aggregate is None:
            aggregate = {
                "display_name": " ".join(str(meal.dish_name or key).split())[:MAX_DISPLAY_NAME_CHARS],
                "seen_count": 0,
                "decayed_score": 0.0,
                "first_seen_at": observed_at,
                "last_seen_at": observed_at,
                "recent": [],
            }
            aggregates[key] = aggregate
        aggregate["decayed_score"] = (
            float(aggregate["decayed_score"])
            * _half_life_decay(_days_between(observed_at, aggregate["last_seen_at"]))
            + 1.0
        )
        aggregate["seen_count"] += 1
        aggregate["last_seen_at"] = observed_at
        fresh_name = " ".join(str(meal.dish_name or "").split())[:MAX_DISPLAY_NAME_CHARS]
        if fresh_name:
            aggregate["display_name"] = fresh_name
        observation = _observation_from_meal(meal)
        if observation is not None:
            aggregate["recent"].append(observation)
            aggregate["recent"] = aggregate["recent"][-RECENT_OBSERVATIONS_LIMIT:]

    created = 0
    for key, aggregate in aggregates.items():
        db.add(
            UserFoodHabit(
                user_id=user_id,
                dish_key=key,
                display_name=aggregate["display_name"] or key,
                seen_count=aggregate["seen_count"],
                decayed_score=round(float(aggregate["decayed_score"]), 6),
                first_seen_at=aggregate["first_seen_at"],
                last_seen_at=aggregate["last_seen_at"],
                recent_json=json.dumps(aggregate["recent"], ensure_ascii=False),
                attributes_json=preserved_attrs.get(key, "{}"),
                created_at=now_dt,
                updated_at=now_dt,
            )
        )
        created += 1
    await db.commit()
    return created


async def prune_food_habits(
    db: AsyncSession,
    *,
    now: Optional[datetime] = None,
) -> int:
    """Drop stale rows: effective score < 0.5 and not seen for 120+ days."""
    now_dt = _now_aware(now)
    result = await db.execute(select(UserFoodHabit))
    removed = 0
    for habit in result.scalars().all():
        last_seen = as_utc_optional(habit.last_seen_at)
        score = effective_score(habit.decayed_score, last_seen, now_dt)
        age_days = _days_between(now_dt, last_seen) if last_seen else float("inf")
        if score < HABIT_PRUNE_EFFECTIVE_SCORE and age_days > HABIT_PRUNE_RETENTION_DAYS:
            await db.delete(habit)
            removed += 1
    await db.commit()
    return removed
