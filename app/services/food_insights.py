"""Habit insights: deterministic pattern detection + gentle wording.

Pattern detection is pure Python over completed meals, dish attributes,
per-day totals and user targets. The LLM never decides whether a pattern
exists - it only phrases one already-computed insight in the user's tone, with
a deterministic template fallback so the insight still appears when the model
cascade is unavailable.

Delivery rules live here too: one insight per day, one corrective per week,
per-pattern cooldowns, reactions (acted / dismissed / snoozed) and expiry after
two ignored showings.
"""

from __future__ import annotations

import json
import logging
import math
import re
from datetime import date, datetime, timedelta, timezone
from statistics import mean
from typing import Any, Optional

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.timeutils import as_utc_optional, utcnow
from app.db.session import async_session_maker
from app.models import BackgroundJob, Meal, MealStatus, NutritionHabitInsight, User
from app.prompts.common import user_ai_style
from app.prompts.nutrition import build_insight_prompt
from app.prompts.versions import HABIT_INSIGHT_PROMPT_VERSION
from app.services.ai_text import strip_emojis
from app.services.ai_vision import clamp_sentences, count_sentences, normalize_persona, run_text_cascade
from app.services.day_completeness import (
    EXCLUDED_FROM_STATS,
    classify_days,
    load_day_marks,
    load_day_stats,
    summarize_week_completeness,
)
from app.services.food_habits import ATTRIBUTE_TITLES, ATTRIBUTE_VALUE_LABELS
from app.services.habit_events import record_habit_event

logger = logging.getLogger(__name__)

WINDOW_DAYS = 14
PROTEIN_TARGET_WINDOW_DAYS = 7
MIN_LOGGED_DAYS = 7
MIN_HISTORY_SPAN_DAYS = 14

# Positive thresholds
POSITIVE_DINNER_DAYS = 3
POSITIVE_FIBER_BREAKFAST_DAYS = 3
POSITIVE_WHOLE_FOOD_MEALS = 5
POSITIVE_WHOLE_FOOD_SHARE = 0.5
POSITIVE_PROTEIN_DAYS = 5
POSITIVE_PROTEIN_EVALUATED_DAYS = 5
POSITIVE_LOGGING_STREAK = 5
# Corrective thresholds
# A corrective "habit" must repeat across different days: several rows on one
# evening (e.g. one pizza logged as four photos) are one occasion, not a
# pattern. Every corrective detector enforces this day floor.
CORRECTIVE_MIN_DAYS = 3
CORRECTIVE_DEEP_FRIED_MEALS = 4
CORRECTIVE_SUGARY_DRINKS = 4
CORRECTIVE_LOW_PROTEIN_DINNERS = 4
# A repeated dish/product is treated as the cause of a fat or calorie overage
# only when the data shows a causal contrast:
#   * it repeats across at least CORRECTIVE_MIN_DAYS complete days;
#   * the day is over target on at least half of days with it, and clearly more
#     often than on days without it (where overage is rare or absent);
#   * on most of those days the dish's own contribution covers the excess, so
#     without it the day would fit the target.
# A product eaten on a light day, present on every day, or merely coinciding
# with hard days must not be blamed. Nothing here names specific nutrients or
# products: the detector only groups meals by dish_key and compares days.
CORRECTIVE_WITHOUT_MIN_DAYS = 2
CORRECTIVE_OVERAGE_MIN_RATE = 0.5
CORRECTIVE_OVERAGE_MAX_WITHOUT_RATE = 0.25
CORRECTIVE_OVERAGE_MIN_CONTRAST = 0.3
CORRECTIVE_OVERAGE_COVER_RATE = 0.5
# For a gain goal a repeated shortfall of calories and carbs in a week is as
# actionable as an overage: the user wants to grow but does not eat enough.
CORRECTIVE_SHORTFALL_DAYS = 5
CORRECTIVE_LATE_HEAVY_MEALS = 3
LATE_HEAVY_HOUR = 21
LATE_HEAVY_KCAL = 700.0
LOW_PROTEIN_DINNER_G = 20.0

# Delivery rules
PATTERN_COOLDOWN_DAYS = 14
DISMISS_COOLDOWN_DAYS = 90
SNOOZE_COOLDOWN_DAYS = 14
ACTED_COOLDOWN_DAYS = 30
EXPIRED_COOLDOWN_DAYS = 30
CORRECTIVE_WEEK_LIMIT_DAYS = 7
POSITIVE_WEEK_LIMIT = 2
IGNORED_EXPIRY_DAYS = 7
MAX_INSIGHTS_PER_DAY = 1

INSIGHT_TEXT_MAX_CHARS = 400
INSIGHT_SWAP_MAX_CHARS = 240

FORBIDDEN_PHRASES = (
    "ты ленишься",
    "ты объедаешься",
    "ты сорвался",
    "я вижу, тебе нравится",
    "я вижу что тебе нравится",
    "ты любишь",
    "вредная еда",
    "вредный продукт",
    "плохой продукт",
    "сжигание жира",
    "исключи навсегда",
    "больше так не делай",
    "случайность",
    "заменим",
    "попробуем заменить",
    "мусорная еда",
)

_LEAN_PROTEIN = {"poultry", "fish", "lean_meat", "legumes", "dairy", "eggs"}
_MEAL_TYPE_LABELS = {
    "breakfast": "завтрак",
    "lunch": "обед",
    "dinner": "ужин",
    "snack": "перекус",
}
_DRINK_KEYWORDS = (
    "напиток", "кофе", "чай", "сок", "газиров", "кола", "лимонад", "компот",
    "морс", "смузи", "энергетик", "латте", "капучино", "раф",
)
_FIBER_BREAKFAST_KEYWORDS = ("ягод", "фрукт", "овсян", "каша", "яблок", "банан")


# ---------------------------------------------------------------------------
# Data preparation
# ---------------------------------------------------------------------------


def parse_meal_attributes(meal: Meal) -> dict[str, Any]:
    """Effective attributes: model-inferred overridden by user-confirmed."""
    payload = meal.dish_attributes if isinstance(getattr(meal, "dish_attributes", None), dict) else {}
    model = payload.get("model") if isinstance(payload.get("model"), dict) else {}
    confirmed = payload.get("confirmed") if isinstance(payload.get("confirmed"), dict) else {}
    merged = {**model, **confirmed}
    return merged if isinstance(merged, dict) else {}


def parse_meal_tags(meal: Meal) -> list[str]:
    raw = getattr(meal, "tags", None)
    if not raw:
        return []
    try:
        parsed = json.loads(raw) if isinstance(raw, str) else raw
    except (TypeError, ValueError):
        return []
    if not isinstance(parsed, list):
        return []
    return [str(tag).lower() for tag in parsed if isinstance(tag, (str, int, float))]


def _meal_fact(meal: Meal, tz_offset_minutes: int) -> dict[str, Any]:
    eaten = as_utc_optional(meal.eaten_at) or utcnow()
    local = eaten - timedelta(minutes=tz_offset_minutes)
    hour = local.hour
    meal_type = (meal.meal_type or "").lower() or None
    if meal_type not in ("breakfast", "lunch", "dinner", "snack"):
        if 5 <= hour < 11:
            meal_type = "breakfast"
        elif 11 <= hour < 16:
            meal_type = "lunch"
        elif 17 <= hour < 23:
            meal_type = "dinner"
        else:
            meal_type = "snack"
    return {
        "id": meal.id,
        "day": local.date(),
        "hour": hour,
        "meal_type": meal_type,
        "dish_key": meal.dish_key or "",
        "dish_name": " ".join(str(meal.dish_name or "").split())[:120],
        "tags": parse_meal_tags(meal),
        "attrs": parse_meal_attributes(meal),
        "calories": float(meal.calories or 0.0),
        "protein_g": float(meal.protein_g or 0.0),
        "fat_g": float(meal.fat_g or 0.0),
        "carbs_g": float(meal.carbs_g or 0.0),
        "fiber_g": float(meal.fiber_g or 0.0),
        "sugar_g": float(meal.sugar_g or 0.0),
    }


def _is_breakfast(meal: dict[str, Any]) -> bool:
    return meal.get("meal_type") == "breakfast"


def _is_dinner(meal: dict[str, Any]) -> bool:
    return meal.get("meal_type") == "dinner"


def _top_dish_name(meals: list[dict[str, Any]]) -> str:
    counts: dict[str, int] = {}
    for meal in meals:
        name = meal.get("dish_name") or meal.get("dish_key") or ""
        if not name:
            continue
        counts[name] = counts.get(name, 0) + 1
    if not counts:
        return ""
    return max(counts, key=lambda name: counts[name])


def _meals_of_dish(meals: list[dict[str, Any]], dish_name: str) -> list[dict[str, Any]]:
    """Meals of the most common dish, so the profile describes one product."""
    if not dish_name:
        return meals
    matched = [
        meal
        for meal in meals
        if (meal.get("dish_name") or meal.get("dish_key") or "") == dish_name
    ]
    return matched or meals


def _most_common(values: list[Any]) -> Any:
    counts: dict[Any, int] = {}
    for value in values:
        if value is None or isinstance(value, (dict, list)):
            continue
        counts[value] = counts.get(value, 0) + 1
    if not counts:
        return None
    return max(counts, key=lambda key: counts[key])


def _meal_profile(meals: list[dict[str, Any]]) -> dict[str, Any]:
    """Per-serving facts about a repeated dish handed to the wording model.

    The code deliberately does not label a product as good/bad or pick a
    replacement product: it only reports the realised macros, the controlled
    attributes and the meal slots, so the model can reason about the product
    and invent a close alternative for this user's goal itself.
    """
    if not meals:
        return {}
    calories = int(round(mean(float(m.get("calories") or 0.0) for m in meals)))
    protein = int(round(mean(float(m.get("protein_g") or 0.0) for m in meals)))
    fat = int(round(mean(float(m.get("fat_g") or 0.0) for m in meals)))
    carbs = int(round(mean(float(m.get("carbs_g") or 0.0) for m in meals)))
    sugar_values = [float(m.get("sugar_g") or 0.0) for m in meals]
    sugar = int(round(mean(sugar_values))) if any(value > 0 for value in sugar_values) else 0
    fiber_values = [float(m.get("fiber_g") or 0.0) for m in meals]
    fiber = int(round(mean(fiber_values))) if any(value > 0 for value in fiber_values) else 0
    fat_share_pct = int(round(fat * 9 / calories * 100)) if calories > 0 else 0

    attributes: dict[str, Any] = {}
    attr_maps = [m.get("attrs") or {} for m in meals]
    for bool_key in ("vegetables", "whole_grain", "processed"):
        values = [a.get(bool_key) for a in attr_maps if isinstance(a.get(bool_key), bool)]
        if values:
            attributes[bool_key] = sum(1 for value in values if value) * 2 >= len(values)
    for key in ("cooking", "hidden_fat", "sauce", "protein_source", "added_sugar"):
        value = _most_common([a.get(key) for a in attr_maps])
        if value is not None:
            attributes[key] = value
    fat_pct = _most_common(
        [a.get("fat_pct") for a in attr_maps if isinstance(a.get("fat_pct"), (int, float))]
    )
    if isinstance(fat_pct, (int, float)):
        attributes["fat_pct"] = fat_pct

    meal_types = sorted({m.get("meal_type") for m in meals if m.get("meal_type")})
    tags: list[str] = []
    for meal in meals:
        for tag in meal.get("tags") or []:
            if tag not in tags:
                tags.append(tag)
    profile: dict[str, Any] = {
        "calories": calories,
        "protein_g": protein,
        "fat_g": fat,
        "carbs_g": carbs,
        "fat_share_pct": fat_share_pct,
        "attributes": attributes,
        "meal_types": meal_types,
    }
    if sugar > 0:
        profile["sugar_g"] = sugar
    if fiber > 0:
        profile["fiber_g"] = fiber
    if tags:
        profile["tags"] = tags[:8]
    return profile


def _format_profile_attributes(attrs: dict[str, Any]) -> str:
    if not isinstance(attrs, dict):
        return ""
    parts: list[str] = []
    if attrs.get("processed") is True:
        parts.append("переработанный продукт")
    if attrs.get("vegetables") is True:
        parts.append("овощи")
    if attrs.get("whole_grain") is True:
        parts.append("цельные злаки")
    for key in ("cooking", "hidden_fat", "sauce", "protein_source"):
        value = attrs.get(key)
        if not value or value == "none":
            continue
        label = ATTRIBUTE_VALUE_LABELS.get(key, {}).get(str(value), str(value))
        title = ATTRIBUTE_TITLES.get(key, key).casefold()
        parts.append(f"{title} — {label}")
    sugar = attrs.get("added_sugar")
    if sugar == "regular":
        parts.append("много добавленного сахара")
    elif sugar == "low":
        parts.append("немного добавленного сахара")
    fat_pct = attrs.get("fat_pct")
    if isinstance(fat_pct, (int, float)) and fat_pct > 0:
        value_text = int(fat_pct) if float(fat_pct).is_integer() else fat_pct
        parts.append(f"жирность — {value_text}%")
    return ", ".join(parts)


def _format_profile_macros(profile: dict[str, Any]) -> str:
    parts: list[str] = []
    if profile.get("calories") is not None:
        parts.append(f"{profile['calories']} ккал")
    if profile.get("fat_g") is not None:
        fat_text = f"{profile['fat_g']} г жиров"
        share = profile.get("fat_share_pct")
        if isinstance(share, (int, float)) and share > 0:
            fat_text += f" ({int(share)}% калорий)"
        parts.append(fat_text)
    if profile.get("protein_g") is not None:
        parts.append(f"{profile['protein_g']} г белка")
    if profile.get("carbs_g") is not None:
        parts.append(f"{profile['carbs_g']} г углеводов")
    if profile.get("sugar_g"):
        parts.append(f"{profile['sugar_g']} г сахара")
    if profile.get("fiber_g"):
        parts.append(f"{profile['fiber_g']} г клетчатки")
    return ", ".join(parts)


def _profile_evidence_lines(profile: Any) -> list[str]:
    if not isinstance(profile, dict) or not profile:
        return []
    lines: list[str] = []
    macros = _format_profile_macros(profile)
    if macros:
        lines.append(f"Средняя порция: {macros}.")
    attrs = _format_profile_attributes(profile.get("attributes") or {})
    if attrs:
        lines.append(f"Свойства блюда по данным анализа: {attrs}.")
    meal_types = [
        str(value) for value in (profile.get("meal_types") or []) if value in _MEAL_TYPE_LABELS
    ]
    if len(meal_types) == 1:
        lines.append(f"Приём пищи: {_MEAL_TYPE_LABELS[meal_types[0]]}.")
    elif meal_types:
        labels = ", ".join(_MEAL_TYPE_LABELS[value] for value in meal_types)
        lines.append(f"Приёмы пищи: {labels}.")
    tags = [str(tag) for tag in (profile.get("tags") or []) if str(tag).strip()]
    if tags:
        lines.append(f"Теги блюда: {', '.join(tags)}.")
    return lines


_OVERAGE_METRIC_KEYS = {
    "fat": ("fat_g", "жиры", "жира", "г"),
    "calories": ("calories", "калории", "калорий", "ккал"),
}


def _overage_contrast(
    item_days: set[date],
    item_metric_by_day: dict[date, float],
    full_days: list[date],
    daily_stats: dict[date, dict[str, Any]],
    target: float,
    dimension: str,
) -> dict[str, Any]:
    """Compare overage on complete days with the item and without it.

    ``cover_days`` counts days where the item's own contribution is at least
    the excess over target: removing the item would bring that day back within
    the limit. This is the causal part of the trigger - a dish that merely
    happens to be eaten on hard days without covering the excess is not blamed.
    """
    metric_key = _OVERAGE_METRIC_KEYS[dimension][0]
    full_set = set(full_days)
    with_days = sorted(item_days & full_set)
    without_days = sorted(full_set - item_days)

    def day_metric(day: date) -> float:
        return float((daily_stats.get(day) or {}).get(metric_key) or 0.0)

    with_over = [day for day in with_days if day_metric(day) > float(target)]
    without_over = [day for day in without_days if day_metric(day) > float(target)]
    cover_days = sum(
        1
        for day in with_over
        if float(item_metric_by_day.get(day) or 0.0) >= day_metric(day) - float(target)
    )
    item_total = sum(float(item_metric_by_day.get(day) or 0.0) for day in with_over)
    with_sum = sum(day_metric(day) for day in with_over)
    return {
        "with_days": len(with_days),
        "with_over_days": len(with_over),
        "without_days": len(without_days),
        "without_over_days": len(without_over),
        "cover_days": cover_days,
        "with_avg": int(round(mean(day_metric(day) for day in with_days))) if with_days else 0,
        "without_avg": int(round(mean(day_metric(day) for day in without_days)))
        if without_days
        else 0,
        "share_pct": int(round(item_total / with_sum * 100)) if with_sum > 0 else 0,
    }


def _numeric_numbers(value: Any, out: set[float]) -> None:
    if isinstance(value, bool) or value is None:
        return
    if isinstance(value, (int, float)):
        if math.isfinite(float(value)):
            out.add(round(abs(float(value)), 1))
    elif isinstance(value, str):
        for match in re.finditer(r"\d+(?:[.,]\d+)?", value):
            try:
                out.add(round(abs(float(match.group(0).replace(",", "."))), 1))
            except ValueError:
                pass
    elif isinstance(value, dict):
        for item in value.values():
            _numeric_numbers(item, out)
    elif isinstance(value, (list, tuple)):
        for item in value:
            _numeric_numbers(item, out)


def _counts_as_number(number: float, allowed: set[float]) -> bool:
    for candidate in allowed:
        if abs(number - candidate) <= 0.6:
            return True
    return False


# ---------------------------------------------------------------------------
# Pattern detection (pure)
# ---------------------------------------------------------------------------


def _day_meets_kbju(bucket: dict[str, Any], targets: dict[str, Any]) -> bool:
    """True when a complete day stays inside calories/fat and hits protein."""
    if not bucket or int(bucket.get("meals_count") or 0) <= 0:
        return False
    if not isinstance(targets, dict):
        return False
    checked = False
    target_calories = targets.get("target_calories")
    if isinstance(target_calories, (int, float)) and target_calories > 0:
        checked = True
        if float(bucket.get("calories") or 0.0) > float(target_calories):
            return False
    target_protein = targets.get("target_protein_g")
    if isinstance(target_protein, (int, float)) and target_protein > 0:
        checked = True
        if float(bucket.get("protein_g") or 0.0) < float(target_protein):
            return False
    target_fat = targets.get("target_fat_g")
    if isinstance(target_fat, (int, float)) and target_fat > 0:
        checked = True
        if float(bucket.get("fat_g") or 0.0) > float(target_fat):
            return False
    return checked


def _recent_full_days(
    daily_stats: dict[date, dict[str, Any]],
    excluded_days: set[date],
    start: date,
    end: date,
) -> list[date]:
    days = []
    cursor = start
    while cursor <= end:
        bucket = daily_stats.get(cursor) or {}
        if int(bucket.get("meals_count") or 0) > 0 and cursor not in excluded_days:
            days.append(cursor)
        cursor += timedelta(days=1)
    return days


def _detect_overage_source(
    *,
    window_meals: list[dict[str, Any]],
    daily_stats: dict[date, dict[str, Any]],
    excluded_days: set[date],
    targets: dict[str, Any],
    window_start: date,
    window_end: date,
) -> Optional[dict[str, Any]]:
    """Find a repeated dish that causally explains fat or calorie overage.

    Groups meals by dish key and compares complete days with the dish against
    complete days without it. Only the day-level data and the dish profile are
    used; no nutrient attribute or product name is special-cased, so the same
    trigger works for any repeated food.
    """
    full_days = _recent_full_days(daily_stats, excluded_days, window_start, window_end)
    if len(full_days) < CORRECTIVE_MIN_DAYS + CORRECTIVE_WITHOUT_MIN_DAYS:
        return None

    target_fat = targets.get("target_fat_g") if isinstance(targets, dict) else None
    target_calories = targets.get("target_calories") if isinstance(targets, dict) else None
    dimensions: list[tuple[str, float]] = []
    if isinstance(target_fat, (int, float)) and target_fat > 0:
        dimensions.append(("fat", float(target_fat)))
    if isinstance(target_calories, (int, float)) and target_calories > 0:
        dimensions.append(("calories", float(target_calories)))
    if not dimensions:
        return None
    full_set = set(full_days)

    items: dict[str, dict[str, Any]] = {}
    for meal in window_meals:
        key = meal.get("dish_key") or (meal.get("dish_name") or "").casefold().strip()
        if not key:
            continue
        slot = items.setdefault(key, {"meals": [], "days": set()})
        slot["meals"].append(meal)
        slot["days"].add(meal["day"])

    best: Optional[tuple[float, dict[str, Any]]] = None
    for key, item in items.items():
        item_days: set[date] = item["days"]
        evaluated_item_days = item_days & full_set
        if len(evaluated_item_days) < CORRECTIVE_MIN_DAYS:
            continue
        item_meals = [meal for meal in item["meals"] if meal["day"] in evaluated_item_days]
        dish_name = _top_dish_name(item_meals) or str(key)
        profile = _meal_profile(item_meals)
        for dimension, target in dimensions:
            metric_key = _OVERAGE_METRIC_KEYS[dimension][0]
            item_metric_by_day: dict[date, float] = {}
            for meal in item_meals:
                day = meal["day"]
                item_metric_by_day[day] = item_metric_by_day.get(day, 0.0) + float(
                    meal.get(metric_key) or 0.0
                )
            contrast = _overage_contrast(
                item_days, item_metric_by_day, full_days, daily_stats, target, dimension
            )
            with_days = contrast["with_days"]
            without_days = contrast["without_days"]
            if with_days < CORRECTIVE_MIN_DAYS or without_days < CORRECTIVE_WITHOUT_MIN_DAYS:
                continue
            with_rate = contrast["with_over_days"] / with_days
            without_rate = contrast["without_over_days"] / without_days
            if with_rate < CORRECTIVE_OVERAGE_MIN_RATE:
                continue
            if without_rate > CORRECTIVE_OVERAGE_MAX_WITHOUT_RATE:
                continue
            if with_rate - without_rate < CORRECTIVE_OVERAGE_MIN_CONTRAST:
                continue
            if contrast["cover_days"] / with_days < CORRECTIVE_OVERAGE_COVER_RATE:
                continue
            # A side dish that merely shares the same days must not take the
            # blame: the dish itself has to be a visible part of the day.
            if contrast["share_pct"] < 20:
                continue
            evidence: dict[str, Any] = {
                "occurrences": len(evaluated_item_days),
                "days": len(evaluated_item_days),
                "window_days": WINDOW_DAYS,
                "meals_count": len(item_meals),
                "dish_name": dish_name,
                "dimension": dimension,
                "target_value": int(round(target)),
                "with_days": with_days,
                "with_over_days": contrast["with_over_days"],
                "without_days": without_days,
                "without_over_days": contrast["without_over_days"],
                "cover_days": contrast["cover_days"],
                "share_pct": contrast["share_pct"],
                "with_avg_value": contrast["with_avg"],
                "without_avg_value": contrast["without_avg"],
                "profile": profile,
            }
            impact = (
                18.0
                + contrast["with_over_days"] * 3.0
                + with_rate * 8.0
                + contrast["share_pct"] * 0.1
                + float(profile.get("fat_g") or 0.0) * 0.1
            )
            candidate = {
                "pattern_key": "dish_overage_source",
                "kind": "corrective",
                "impact": impact,
                "evidence": evidence,
            }
            if best is None or impact > best[0]:
                best = (impact, candidate)
    return best[1] if best else None


def detect_patterns(
    *,
    meals: list[dict[str, Any]],
    daily_stats: dict[date, dict[str, Any]],
    excluded_days: set[date],
    targets: dict[str, Any],
    today: date,
    first_meal_day: Optional[date],
    logged_days_count: int,
    goal: Optional[str] = None,
) -> list[dict[str, Any]]:
    """All pattern candidates with evidence and a deterministic impact score."""
    candidates: list[dict[str, Any]] = []
    window_end = today - timedelta(days=1)
    window_start = window_end - timedelta(days=WINDOW_DAYS - 1)
    window_meals = [
        meal for meal in meals if window_start <= meal["day"] <= window_end
    ]
    if not window_meals:
        return []

    # --- positive patterns ---------------------------------------------------
    lean_dinners = [
        meal
        for meal in window_meals
        if _is_dinner(meal)
        and meal["attrs"].get("protein_source") in _LEAN_PROTEIN
        and meal["attrs"].get("vegetables") is True
        and meal["protein_g"] >= 20.0
    ]
    lean_dinner_days = {meal["day"] for meal in lean_dinners}
    if len(lean_dinner_days) >= POSITIVE_DINNER_DAYS:
        top_name = _top_dish_name(lean_dinners)
        candidates.append(
            {
                "pattern_key": "dinner_lean_protein_veg",
                "kind": "positive",
                "impact": 10.0 + len(lean_dinner_days) * 0.5,
                "evidence": {
                    "occurrences": len(lean_dinner_days),
                    "days": len(lean_dinner_days),
                    "window_days": WINDOW_DAYS,
                    "dish_name": top_name,
                    "avg_protein_g": int(round(mean(m["protein_g"] for m in lean_dinners))),
                    "avg_calories": int(round(mean(m["calories"] for m in lean_dinners))),
                },
            }
        )

    target_protein = targets.get("target_protein_g") if isinstance(targets, dict) else None
    if isinstance(target_protein, (int, float)) and target_protein > 0:
        p_start = window_end - timedelta(days=PROTEIN_TARGET_WINDOW_DAYS - 1)
        full_days = _recent_full_days(daily_stats, excluded_days, p_start, window_end)
        hit_days = [
            day
            for day in full_days
            if float((daily_stats.get(day) or {}).get("protein_g") or 0.0) >= float(target_protein)
        ]
        if (
            len(full_days) >= POSITIVE_PROTEIN_EVALUATED_DAYS
            and len(hit_days) >= POSITIVE_PROTEIN_DAYS
        ):
            candidates.append(
                {
                    "pattern_key": "protein_target_days",
                    "kind": "positive",
                    "impact": 9.0 + len(hit_days) * 0.4,
                    "evidence": {
                        "occurrences": len(hit_days),
                        "days": len(full_days),
                        "window_days": PROTEIN_TARGET_WINDOW_DAYS,
                        "target_protein_g": int(round(float(target_protein))),
                    },
                }
            )

    fiber_breakfasts = []
    for meal in window_meals:
        if not _is_breakfast(meal):
            continue
        attrs = meal["attrs"]
        has_fiber = bool(attrs.get("vegetables")) or bool(attrs.get("whole_grain"))
        if not has_fiber:
            name = (meal.get("dish_name") or "").lower()
            has_fiber = any(word in name for word in _FIBER_BREAKFAST_KEYWORDS)
        if has_fiber:
            fiber_breakfasts.append(meal)
    fiber_breakfast_days = {meal["day"] for meal in fiber_breakfasts}
    if len(fiber_breakfast_days) >= POSITIVE_FIBER_BREAKFAST_DAYS:
        top_name = _top_dish_name(fiber_breakfasts)
        candidates.append(
            {
                "pattern_key": "fiber_breakfast",
                "kind": "positive",
                "impact": 8.0 + len(fiber_breakfast_days) * 0.4,
                "evidence": {
                    "occurrences": len(fiber_breakfast_days),
                    "days": len(fiber_breakfast_days),
                    "window_days": WINDOW_DAYS,
                    "dish_name": top_name,
                },
            }
        )

    whole_food_meals = [
        meal
        for meal in window_meals
        if meal["attrs"].get("processed") is False
        and meal["attrs"].get("cooking") != "deep_fried"
        and (meal["attrs"].get("vegetables") is True or meal["attrs"].get("whole_grain") is True)
    ]
    whole_food_days = {meal["day"] for meal in whole_food_meals}
    whole_food_share = len(whole_food_meals) / len(window_meals) if window_meals else 0.0
    if (
        len(whole_food_meals) >= POSITIVE_WHOLE_FOOD_MEALS
        and len(whole_food_days) >= 3
        and whole_food_share >= POSITIVE_WHOLE_FOOD_SHARE
    ):
        full_whole_days = sorted(whole_food_days - excluded_days)
        balanced_days = sum(
            1
            for day in full_whole_days
            if _day_meets_kbju(daily_stats.get(day) or {}, targets)
        )
        candidates.append(
            {
                "pattern_key": "whole_foods_week",
                "kind": "positive",
                "impact": 7.0 + len(whole_food_meals) * 0.3,
                "evidence": {
                    "occurrences": len(whole_food_meals),
                    "days": len(whole_food_days),
                    "window_days": WINDOW_DAYS,
                    "total_meals": len(window_meals),
                    "share_pct": int(round(whole_food_share * 100)),
                    "evaluated_days": len(full_whole_days),
                    "balanced_days": balanced_days,
                },
            }
        )

    streak = 0
    cursor = window_end
    while cursor >= window_start:
        bucket = daily_stats.get(cursor) or {}
        is_full = int(bucket.get("meals_count") or 0) > 0 and cursor not in excluded_days
        if not is_full:
            break
        streak += 1
        cursor -= timedelta(days=1)
    if streak >= POSITIVE_LOGGING_STREAK:
        candidates.append(
            {
                "pattern_key": "logging_streak",
                "kind": "positive",
                "impact": 6.0 + min(streak, 14) * 0.3,
                "evidence": {
                    "occurrences": streak,
                    "days": streak,
                    "window_days": WINDOW_DAYS,
                },
            }
        )

    # --- corrective patterns -------------------------------------------------
    overage_source = _detect_overage_source(
        window_meals=window_meals,
        daily_stats=daily_stats,
        excluded_days=excluded_days,
        targets=targets,
        window_start=window_start,
        window_end=window_end,
    )
    if overage_source is not None:
        candidates.append(overage_source)

    if goal == "gain":
        target_calories = targets.get("target_calories") if isinstance(targets, dict) else None
        target_carbs = targets.get("target_carbs_g") if isinstance(targets, dict) else None
        target_protein = targets.get("target_protein_g") if isinstance(targets, dict) else None
        has_gain_targets = (
            isinstance(target_calories, (int, float)) and target_calories > 0
            and isinstance(target_carbs, (int, float)) and target_carbs > 0
        )
        if has_gain_targets:
            shortfall_start = window_end - timedelta(days=PROTEIN_TARGET_WINDOW_DAYS - 1)
            full_shortfall_days = _recent_full_days(
                daily_stats, excluded_days, shortfall_start, window_end
            )
            under_calorie_days = [
                day
                for day in full_shortfall_days
                if float((daily_stats.get(day) or {}).get("calories") or 0.0) < float(target_calories)
            ]
            under_carbs_days = [
                day
                for day in full_shortfall_days
                if float((daily_stats.get(day) or {}).get("carbs_g") or 0.0) < float(target_carbs)
            ]
            if (
                len(full_shortfall_days) >= CORRECTIVE_SHORTFALL_DAYS
                and len(under_calorie_days) >= CORRECTIVE_SHORTFALL_DAYS
                and len(under_carbs_days) >= CORRECTIVE_SHORTFALL_DAYS
            ):
                avg_calories = mean(
                    float((daily_stats.get(day) or {}).get("calories") or 0.0)
                    for day in full_shortfall_days
                )
                avg_carbs = mean(
                    float((daily_stats.get(day) or {}).get("carbs_g") or 0.0)
                    for day in full_shortfall_days
                )
                avg_protein = mean(
                    float((daily_stats.get(day) or {}).get("protein_g") or 0.0)
                    for day in full_shortfall_days
                )
                protein_hit_days = 0
                has_protein_target = isinstance(target_protein, (int, float)) and target_protein > 0
                if has_protein_target:
                    protein_hit_days = sum(
                        1
                        for day in full_shortfall_days
                        if float((daily_stats.get(day) or {}).get("protein_g") or 0.0)
                        >= float(target_protein)
                    )
                carbs_ratio = max(0.0, min(1.0, (float(target_carbs) - avg_carbs) / float(target_carbs)))
                evidence: dict[str, Any] = {
                    "occurrences": len(full_shortfall_days),
                    "days": len(full_shortfall_days),
                    "window_days": PROTEIN_TARGET_WINDOW_DAYS,
                    "target_calories": int(round(float(target_calories))),
                    "avg_calories": int(round(avg_calories)),
                    "calorie_gap": int(round(float(target_calories) - avg_calories)),
                    "under_calorie_days": len(under_calorie_days),
                    "target_carbs_g": int(round(float(target_carbs))),
                    "avg_carbs_g": int(round(avg_carbs)),
                    "carbs_gap": int(round(float(target_carbs) - avg_carbs)),
                    "under_carbs_days": len(under_carbs_days),
                    "avg_protein_g": int(round(avg_protein)),
                }
                if has_protein_target:
                    evidence.update(
                        {
                            "target_protein_g": int(round(float(target_protein))),
                            "protein_hit_days": protein_hit_days,
                        }
                    )
                candidates.append(
                    {
                        "pattern_key": "under_target_carbs",
                        "kind": "corrective",
                        "impact": (
                            22.0
                            + len(under_carbs_days) * 2.0
                            + carbs_ratio * 10.0
                        ),
                        "evidence": evidence,
                    }
                )

    deep_fried = [meal for meal in window_meals if meal["attrs"].get("cooking") == "deep_fried"]
    deep_fried_days = {meal["day"] for meal in deep_fried}
    if len(deep_fried) >= CORRECTIVE_DEEP_FRIED_MEALS and len(deep_fried_days) >= CORRECTIVE_MIN_DAYS:
        avg_kcal = mean(m["calories"] for m in deep_fried)
        avg_fat = mean(m["fat_g"] for m in deep_fried)
        top_name = _top_dish_name(deep_fried)
        candidates.append(
            {
                "pattern_key": "deep_fried_frequent",
                "kind": "corrective",
                "impact": 16.0 + len(deep_fried) * 2.0,
                "evidence": {
                    "occurrences": len(deep_fried),
                    "days": len(deep_fried_days),
                    "window_days": WINDOW_DAYS,
                    "avg_calories": int(round(avg_kcal)),
                    "avg_fat_g": int(round(avg_fat)),
                    "dish_name": top_name,
                    "top_dish_count": len(_meals_of_dish(deep_fried, top_name)),
                    "profile": _meal_profile(_meals_of_dish(deep_fried, top_name)),
                },
            }
        )

    sugary_drinks = []
    for meal in window_meals:
        if meal["attrs"].get("added_sugar") != "regular":
            continue
        name = (meal.get("dish_name") or "").lower()
        key = (meal.get("dish_key") or "").lower()
        tags = " ".join(meal.get("tags") or [])
        haystack = f"{name} {key} {tags}"
        if any(word in haystack for word in _DRINK_KEYWORDS):
            sugary_drinks.append(meal)
    sugary_days = {meal["day"] for meal in sugary_drinks}
    if (
        len(sugary_drinks) >= CORRECTIVE_SUGARY_DRINKS
        and len(sugary_days) >= CORRECTIVE_MIN_DAYS
    ):
        total_sugar = mean(m["sugar_g"] for m in sugary_drinks)
        top_name = _top_dish_name(sugary_drinks)
        candidates.append(
            {
                "pattern_key": "sugary_drinks",
                "kind": "corrective",
                "impact": 14.0 + len(sugary_drinks) * 2.0 + float(total_sugar),
                "evidence": {
                    "occurrences": len(sugary_drinks),
                    "days": len(sugary_days),
                    "window_days": WINDOW_DAYS,
                    "avg_sugar_g": int(round(float(total_sugar))),
                    "dish_name": top_name,
                    "top_dish_count": len(_meals_of_dish(sugary_drinks, top_name)),
                    "profile": _meal_profile(_meals_of_dish(sugary_drinks, top_name)),
                },
            }
        )

    # A dinner is the whole evening meal, not one photo row: several dishes
    # logged at dinner on the same day add their protein together, and a day
    # already marked as half-logged cannot be judged as "low protein".
    dinner_by_day: dict[date, list[dict[str, Any]]] = {}
    for meal in window_meals:
        if _is_dinner(meal):
            dinner_by_day.setdefault(meal["day"], []).append(meal)
    low_protein_dinners_by_day = {
        day: items
        for day, items in dinner_by_day.items()
        if day not in excluded_days
        and sum(item["protein_g"] for item in items) < LOW_PROTEIN_DINNER_G
    }
    if len(low_protein_dinners_by_day) >= CORRECTIVE_LOW_PROTEIN_DINNERS:
        day_dinners = sorted(low_protein_dinners_by_day.items())
        low_protein_meals = [
            item for _, items in day_dinners for item in items
        ]
        day_totals = [
            sum(item["protein_g"] for item in items) for _, items in day_dinners
        ]
        top_name = _top_dish_name(low_protein_meals)
        occurrences = len(day_dinners)
        candidates.append(
            {
                "pattern_key": "low_protein_dinner",
                "kind": "corrective",
                "impact": 12.0 + occurrences * 1.5,
                "evidence": {
                    "occurrences": occurrences,
                    "days": occurrences,
                    "window_days": WINDOW_DAYS,
                    "avg_protein_g": int(round(mean(day_totals))),
                    "dish_name": top_name,
                    "profile": _meal_profile(_meals_of_dish(low_protein_meals, top_name)),
                },
            }
        )

    late_heavy = [
        meal
        for meal in window_meals
        if meal["hour"] >= LATE_HEAVY_HOUR and meal["calories"] >= LATE_HEAVY_KCAL
    ]
    late_heavy_days = {meal["day"] for meal in late_heavy}
    if (
        len(late_heavy) >= CORRECTIVE_LATE_HEAVY_MEALS
        and len(late_heavy_days) >= CORRECTIVE_MIN_DAYS
    ):
        avg_kcal = mean(m["calories"] for m in late_heavy)
        top_name = _top_dish_name(late_heavy)
        candidates.append(
            {
                "pattern_key": "late_heavy_meal",
                "kind": "corrective",
                "impact": 10.0 + len(late_heavy) * 1.5,
                "evidence": {
                    "occurrences": len(late_heavy),
                    "days": len(late_heavy_days),
                    "window_days": WINDOW_DAYS,
                    "avg_calories": int(round(avg_kcal)),
                    "dish_name": top_name,
                    "top_dish_count": len(_meals_of_dish(late_heavy, top_name)),
                    "profile": _meal_profile(_meals_of_dish(late_heavy, top_name)),
                },
            }
        )

    return candidates


# ---------------------------------------------------------------------------
# Evidence text, swaps and fallback wording
# ---------------------------------------------------------------------------


def _plural_ru(n: int, one: str, few: str, many: str) -> str:
    """Russian plural form for a count (1 ужин, 2 ужина, 5 ужинов)."""
    value = abs(int(n))
    if value % 10 == 1 and value % 100 != 11:
        return one
    if 2 <= value % 10 <= 4 and not 12 <= value % 100 <= 14:
        return few
    return many


def build_evidence_lines(candidate: dict[str, Any]) -> list[str]:
    evidence = candidate.get("evidence") or {}
    key = candidate.get("pattern_key")
    window = int(evidence.get("window_days") or WINDOW_DAYS)
    occurrences = int(evidence.get("occurrences") or 0)
    days = int(evidence.get("days") or 0)
    dish = evidence.get("dish_name") or ""
    lines: list[str] = []
    if key == "dinner_lean_protein_veg":
        lines.append(
            f"За последние {window} дней — {occurrences} "
            f"{_plural_ru(occurrences, 'ужин', 'ужина', 'ужинов')} с нежирным белком и овощами "
            f"(в {days} {_plural_ru(days, 'дне', 'днях', 'днях')}): в среднем "
            f"{evidence.get('avg_protein_g')} г белка и {evidence.get('avg_calories')} ккал."
        )
        if dish:
            lines.append(f"Чаще всего это блюдо: «{dish}».")
    elif key == "protein_target_days":
        lines.append(
            f"За последние {window} дней белок закрыт в {occurrences} из {days} полных дней "
            f"(цель {evidence.get('target_protein_g')} г)."
        )
    elif key == "fiber_breakfast":
        lines.append(
            f"За последние {window} дней — {occurrences} "
            f"{_plural_ru(occurrences, 'завтрак', 'завтрака', 'завтраков')} с клетчаткой "
            f"(овощи, цельные злаки, ягоды или фрукты) в {days} "
            f"{_plural_ru(days, 'дне', 'днях', 'днях')}."
        )
        if dish:
            lines.append(f"Чаще всего это: «{dish}».")
    elif key == "whole_foods_week":
        total_meals = evidence.get("total_meals")
        if total_meals:
            lines.append(
                f"За последние {window} дней — {occurrences} из {total_meals} "
                f"приёмов пищи ({evidence.get('share_pct')}%) с цельными продуктами "
                f"(овощи или цельные злаки, без глубокой переработки и фритюра) в {days} "
                f"{_plural_ru(days, 'дне', 'днях', 'днях')}."
            )
        else:
            lines.append(
                f"За последние {window} дней — {occurrences} "
                f"{_plural_ru(occurrences, 'приём пищи', 'приёма пищи', 'приёмов пищи')} "
                f"с цельными продуктами (овощи или цельные злаки, без сильной переработки) в {days} "
                f"{_plural_ru(days, 'дне', 'днях', 'днях')}."
            )
        evaluated_days = int(evidence.get("evaluated_days") or 0)
        balanced_days = int(evidence.get("balanced_days") or 0)
        if evaluated_days and balanced_days * 2 >= evaluated_days:
            lines.append(
                f"В {balanced_days} из {evaluated_days} полных дней калории и жиры были "
                "в пределах нормы, а белок — не ниже цели."
            )
    elif key == "logging_streak":
        lines.append(
            f"Пользователь ведёт дневник питания {occurrences} "
            f"{_plural_ru(occurrences, 'день', 'дня', 'дней')} подряд без пропусков."
        )
    elif key == "dish_overage_source":
        dimension = evidence.get("dimension") or "fat"
        metric_word, genitive, target_unit = (
            ("жиры", "жира", "г") if dimension == "fat" else ("калории", "калорий", "ккал")
        )
        target_value = evidence.get("target_value")
        with_days = int(evidence.get("with_days") or 0)
        with_over = int(evidence.get("with_over_days") or 0)
        without_days = int(evidence.get("without_days") or 0)
        without_over = int(evidence.get("without_over_days") or 0)
        cover_days = int(evidence.get("cover_days") or 0)
        meals_count = int(evidence.get("meals_count") or occurrences)
        subject = f"блюдо «{dish}»" if dish else "это блюдо"
        lines.append(
            f"За последние {window} дней {subject} встречалось в {days} "
            f"{_plural_ru(days, 'полном дне', 'полных днях', 'полных днях')} "
            f"({meals_count} {_plural_ru(meals_count, 'приём пищи', 'приёма пищи', 'приёмов пищи')}) — "
            f"на него пришлось {evidence.get('share_pct')}% {genitive} в эти дни, "
            f"и в {cover_days} из {with_days} дней его вклада хватало, чтобы превысить норму."
        )
        if without_over == 0:
            without_part = (
                f"а в дни без него превышений не было (0 из {without_days}, "
                f"в среднем {evidence.get('without_avg_value')} {target_unit})"
            )
        else:
            without_part = (
                f"а в дни без него — в {without_over} из {without_days} дней "
                f"(в среднем {evidence.get('without_avg_value')} {target_unit})"
            )
        lines.append(
            f"В дни с ним {metric_word} были выше нормы ({target_value} {target_unit}) "
            f"в {with_over} из {with_days} дней (в среднем {evidence.get('with_avg_value')} {target_unit}), "
            f"{without_part}."
        )
        lines.extend(_profile_evidence_lines(evidence.get("profile")))
    elif key == "under_target_carbs":
        lines.append(
            f"За последние {window} дней калории были ниже цели ({evidence.get('target_calories')} ккал) "
            f"в {evidence.get('under_calorie_days')} из {days} полных дней: в среднем "
            f"{evidence.get('avg_calories')} ккал в день (не хватает {evidence.get('calorie_gap')} ккал)."
        )
        lines.append(
            f"Углеводы были ниже цели ({evidence.get('target_carbs_g')} г) в "
            f"{evidence.get('under_carbs_days')} из {days} полных дней: в среднем "
            f"{evidence.get('avg_carbs_g')} г в день (не хватает {evidence.get('carbs_gap')} г)."
        )
        if evidence.get("target_protein_g"):
            lines.append(
                f"Белок: в среднем {evidence.get('avg_protein_g')} г при цели "
                f"{evidence.get('target_protein_g')} г; цель достигнута в "
                f"{evidence.get('protein_hit_days')} из {days} дней."
            )
    elif key == "deep_fried_frequent":
        lines.append(
            f"За последние {window} дней — {occurrences} "
            f"{_plural_ru(occurrences, 'приём пищи', 'приёма пищи', 'приёмов пищи')} во фритюре в {days} "
            f"{_plural_ru(days, 'дне', 'днях', 'днях')}."
        )
        lines.append(
            f"В среднем это {evidence.get('avg_calories')} ккал и {evidence.get('avg_fat_g')} г жиров на приём."
        )
        if dish:
            top_count = evidence.get("top_dish_count")
            suffix = f" ({top_count} из {occurrences})" if top_count else ""
            lines.append(f"Чаще всего во фритюре: «{dish}»{suffix}.")
        lines.extend(_profile_evidence_lines(evidence.get("profile")))
    elif key == "sugary_drinks":
        lines.append(
            f"За последние {window} дней — {occurrences} "
            f"{_plural_ru(occurrences, 'сладкий напиток', 'сладких напитка', 'сладких напитков')} в {days} "
            f"{_plural_ru(days, 'дне', 'днях', 'днях')}."
        )
        lines.append(
            f"В среднем это около {evidence.get('avg_sugar_g')} г добавленного сахара на напиток."
        )
        if dish:
            top_count = evidence.get("top_dish_count")
            suffix = f" ({top_count} из {occurrences})" if top_count else ""
            lines.append(f"Чаще всего это: «{dish}»{suffix}.")
        lines.extend(_profile_evidence_lines(evidence.get("profile")))
    elif key == "low_protein_dinner":
        lines.append(
            f"За последние {window} дней — {occurrences} "
            f"{_plural_ru(occurrences, 'ужин', 'ужина', 'ужинов')} с белком меньше 20 г "
            f"(в среднем {evidence.get('avg_protein_g')} г белка за ужин)."
        )
        if dish:
            lines.append(f"Чаще всего это: «{dish}».")
        lines.extend(_profile_evidence_lines(evidence.get("profile")))
    elif key == "late_heavy_meal":
        lines.append(
            f"За последние {window} дней — {occurrences} "
            f"{_plural_ru(occurrences, 'поздний приём пищи', 'поздних приёма пищи', 'поздних приёмов пищи')} "
            f"после 21:00 калорийнее 700 ккал в {days} {_plural_ru(days, 'дне', 'днях', 'днях')}."
        )
        lines.append(f"В среднем такой приём даёт {evidence.get('avg_calories')} ккал.")
        if dish:
            top_count = evidence.get("top_dish_count")
            suffix = f" ({top_count} из {occurrences})" if top_count else ""
            lines.append(f"Чаще всего это: «{dish}»{suffix}.")
        lines.extend(_profile_evidence_lines(evidence.get("profile")))
    else:
        lines.append(f"За последние {window} дней: {json.dumps(evidence, ensure_ascii=False)}")
    return lines


_FALLBACK_SWAP_BY_PATTERN = {
    "under_target_carbs": (
        "Как вариант — добавить к приёмам пищи порцию гарнира или калорийный перекус."
    ),
    "dish_overage_source": (
        "Как вариант — похожая версия привычного блюда с более лёгким составом или меньшей порцией."
    ),
    "deep_fried_frequent": (
        "Как вариант — приготовить то же блюдо с меньшим количеством масла."
    ),
    "sugary_drinks": (
        "Как вариант — тот же напиток без сахара или порция поменьше."
    ),
    "low_protein_dinner": "Как вариант — добавить к ужину порцию белка.",
    "late_heavy_meal": (
        "Как вариант — уменьшить порцию или перенести часть еды на более раннее время."
    ),
}


def fallback_insight_text(candidate: dict[str, Any]) -> tuple[str, Optional[str]]:
    """Deterministic template used when the model cascade is unavailable."""
    evidence = candidate.get("evidence") or {}
    key = candidate.get("pattern_key")
    window = int(evidence.get("window_days") or WINDOW_DAYS)
    dish = evidence.get("dish_name") or "это блюдо"
    text = ""
    occurrences = int(evidence.get("occurrences") or 0)
    days = int(evidence.get("days") or 0)
    if key == "dinner_lean_protein_veg":
        text = (
            f"За последние {window} дней {occurrences} "
            f"{_plural_ru(occurrences, 'ужин был', 'ужина были', 'ужинов были')} с нежирным белком и овощами "
            f"(в среднем {evidence.get('avg_protein_g')} г белка). "
            "Это помогает закрыть белок и клетчатку и держаться цели."
        )
    elif key == "protein_target_days":
        text = (
            f"За последние {window} дней белок закрыт в {occurrences} "
            f"{_plural_ru(occurrences, 'дне', 'днях', 'днях')} из {days} полных дней. "
            "Это сильная сторона рациона: белок помогает сохранять мышцы и держаться цели."
        )
    elif key == "fiber_breakfast":
        text = (
            f"За последние {window} дней {occurrences} "
            f"{_plural_ru(occurrences, 'завтрак был', 'завтрака были', 'завтраков были')} с клетчаткой. "
            "Это даёт сытость с утра и помогает добрать дневную норму клетчатки."
        )
    elif key == "whole_foods_week":
        total_meals = int(evidence.get("total_meals") or 0)
        if total_meals > 0:
            text = (
                f"За последние {window} дней {occurrences} из {total_meals} "
                f"{_plural_ru(total_meals, 'приёма', 'приёмов', 'приёмов')} пищи "
                f"({evidence.get('share_pct')}%) — цельные продукты без глубокой переработки, "
                "с овощами или цельными злаками. "
            )
        else:
            text = (
                f"За последние {window} дней {occurrences} "
                f"{_plural_ru(occurrences, 'приём пищи был', 'приёма пищи были', 'приёмов пищи были')} "
                "из цельных продуктов с овощами или цельными злаками. "
            )
        evaluated_days = int(evidence.get("evaluated_days") or 0)
        balanced_days = int(evidence.get("balanced_days") or 0)
        if evaluated_days and balanced_days * 2 >= evaluated_days:
            text += (
                f"В {balanced_days} из {evaluated_days} полных дней КБЖУ укладывались в цель — "
                "это помогает держать дефицит и сохранять мышцы."
            )
        else:
            text += "Это хорошая основа рациона: больше сытости и меньше переработанной еды."
    elif key == "logging_streak":
        text = (
            f"Ты ведёшь дневник питания {occurrences} "
            f"{_plural_ru(occurrences, 'день', 'дня', 'дней')} подряд. "
            "Регулярность помогает видеть реальную картину и точнее держать цель."
        )
    elif key == "under_target_carbs":
        text = (
            f"За {window} дней калории и углеводы были ниже цели в {occurrences} из {days} полных дней: "
            f"в среднем {evidence.get('avg_calories')} ккал и {evidence.get('avg_carbs_g')} г углеводов "
            f"при целях {evidence.get('target_calories')} ккал и {evidence.get('target_carbs_g')} г. "
            "Для набора массы этого не хватает."
        )
    elif key == "deep_fried_frequent":
        text = (
            f"За последние {window} дней было {occurrences} "
            f"{_plural_ru(occurrences, 'приём пищи', 'приёма пищи', 'приёмов пищи')} во фритюре: "
            f"в среднем {evidence.get('avg_calories')} ккал и {evidence.get('avg_fat_g')} г жиров. "
            "Такой способ готовки добавляет жиров и калорий, поэтому удерживать цель сложнее."
        )
    elif key == "sugary_drinks":
        text = (
            f"За последние {window} дней было {occurrences} "
            f"{_plural_ru(occurrences, 'сладкий напиток', 'сладких напитка', 'сладких напитков')} — "
            f"в среднем около {evidence.get('avg_sugar_g')} г добавленного сахара на напиток. "
            "Такие калории не насыщают и усложняют удержание цели."
        )
    elif key == "low_protein_dinner":
        text = (
            f"За последние {window} дней {occurrences} "
            f"{_plural_ru(occurrences, 'ужин был', 'ужина были', 'ужинов были')} с белком меньше 20 г "
            f"(в среднем {evidence.get('avg_protein_g')} г за ужин). "
            "Белок на ужине помогает дольше оставаться сытым и поддерживает мышцы."
        )
    elif key == "dish_overage_source":
        dimension = evidence.get("dimension") or "fat"
        metric_word, target_unit = (
            ("жиры", "г") if dimension == "fat" else ("калории", "ккал")
        )
        with_days = int(evidence.get("with_days") or 0)
        with_over = int(evidence.get("with_over_days") or 0)
        without_days = int(evidence.get("without_days") or 0)
        without_over = int(evidence.get("without_over_days") or 0)
        target_value = evidence.get("target_value")
        text = (
            f"За {window} дней блюдо «{dish}» было в {with_days} полных днях: "
            f"{metric_word} выше нормы ({target_value} {target_unit}) в {with_over} из {with_days} дней. "
        )
        if without_over == 0:
            text += (
                f"В дни без него превышений не было (0 из {without_days}) — это мешает цели."
            )
        else:
            text += (
                f"В дни без него превышения были в {without_over} из {without_days} дней — "
                "блюдо мешает цели."
            )
    elif key == "late_heavy_meal":
        text = (
            f"За последние {window} дней было {occurrences} "
            f"{_plural_ru(occurrences, 'поздний приём пищи', 'поздних приёма пищи', 'поздних приёмов пищи')} "
            f"после 21:00 калорийнее 700 ккал (в среднем {evidence.get('avg_calories')} ккал). "
            "Такие приёмы поздно вечером добавляют калорий, и удержать дневную норму сложнее."
        )
    if not text:
        return "", None
    text = text.strip()
    if len(text) > INSIGHT_TEXT_MAX_CHARS:
        text = clamp_sentences(text, 2)[:INSIGHT_TEXT_MAX_CHARS]
    swap_text: Optional[str] = _FALLBACK_SWAP_BY_PATTERN.get(str(key))
    if swap_text and len(swap_text) > INSIGHT_SWAP_MAX_CHARS:
        swap_text = swap_text[:INSIGHT_SWAP_MAX_CHARS].rsplit(" ", 1)[0]
    return text, swap_text


def _sanitize_insight_text(value: Any, limit: int, max_sentences: int) -> str:
    if not isinstance(value, str):
        return ""
    text = strip_emojis(" ".join(value.split())).strip()
    if not text:
        return ""
    if count_sentences(text) > max_sentences:
        text = clamp_sentences(text, max_sentences)
    if len(text) > limit:
        cut = text[:limit]
        text = cut.rsplit(" ", 1)[0].rstrip(" ,.;:—-") if " " in cut else cut
    return text.strip()


_SENTENCE_END_RE = re.compile(r'[.!?…]["»)\]]?$')


def validate_insight_result(raw: Any, allowed_numbers: set[float]) -> dict[str, Any]:
    """Validate one LLM insight answer: text, swap_text, tone and figures."""
    if not isinstance(raw, dict):
        raise ValueError("Insight response must be a JSON object")
    text = _sanitize_insight_text(raw.get("text"), INSIGHT_TEXT_MAX_CHARS, 2)
    if not text:
        raise ValueError("Insight text is empty")
    if len(text.split()) > 40:
        raise ValueError("Insight text is too long")
    if not _SENTENCE_END_RE.search(text):
        # A model answer cut off mid-sentence (output limit, proxy cut) must
        # not be shown to the user as a broken phrase: let the cascade try the
        # next model instead, and fall back to the template if all fail.
        raise ValueError("Insight text looks truncated (no terminal punctuation)")
    swap_text = _sanitize_insight_text(
        raw.get("swap_text") or raw.get("swap") or "", INSIGHT_SWAP_MAX_CHARS, 1
    )
    if swap_text and len(swap_text.split()) > 25:
        raise ValueError("Insight swap_text is too long")
    if swap_text and not _SENTENCE_END_RE.search(swap_text):
        raise ValueError("Insight swap_text looks truncated")
    combined = f"{text} {swap_text}".casefold()
    for phrase in FORBIDDEN_PHRASES:
        if phrase in combined:
            raise ValueError(f"Forbidden phrase in insight text: {phrase}")
    numbers: set[float] = set()
    for match in re.finditer(r"\d+(?:[.,]\d+)?", f"{text} {swap_text}"):
        try:
            numbers.add(round(abs(float(match.group(0).replace(",", "."))), 1))
        except ValueError:
            continue
    for number in numbers:
        if not _counts_as_number(number, allowed_numbers):
            raise ValueError(f"Number {number} is not present in the evidence block")
    return {"text": text, "swap_text": swap_text or None}


def _allowed_numbers_for_candidate(candidate: dict[str, Any]) -> set[float]:
    allowed: set[float] = set()
    _numeric_numbers(candidate.get("evidence") or {}, allowed)
    _numeric_numbers(build_evidence_lines(candidate), allowed)
    allowed.add(20.0)  # "меньше 20 г белка" phrasing in evidence
    return allowed


async def generate_insight_text(
    candidate: dict[str, Any], user: Optional[User]
) -> tuple[str, Optional[str], Optional[str]]:
    """Model wording with deterministic fallback; never raises."""
    fallback_text, fallback_swap = fallback_insight_text(candidate)
    style = user_ai_style(user) if user is not None else None
    persona = normalize_persona(style.persona if style else None)
    evidence_lines = build_evidence_lines(candidate)
    prompt = build_insight_prompt(
        kind=candidate["kind"],
        evidence_lines=evidence_lines,
        goal=user.goal if user is not None else None,
        persona=persona,
        persona_custom_text=style.persona_custom_text if style else None,
        address_style=style.address_style if style else None,
        response_length=style.response_length if style else None,
        humor_enabled=style.humor_enabled if style else None,
        user_name=style.user_name if style else None,
        tone_kindness=style.tone_kindness if style else None,
        tone_directness=style.tone_directness if style else None,
        tone_humor=style.tone_humor if style else None,
        tone_sarcasm=style.tone_sarcasm if style else None,
    )
    allowed_numbers = _allowed_numbers_for_candidate(candidate)
    try:
        result = await run_text_cascade(
            prompt,
            lambda raw: validate_insight_result(raw, allowed_numbers),
            log_prefix="[AI Insight]",
            timeout=45.0,
        )
        text = result["text"]
        swap_text = result.get("swap_text") or fallback_swap
        return text, swap_text, HABIT_INSIGHT_PROMPT_VERSION
    except Exception as exc:
        logger.info(
            "[AI Insight] LLM wording unavailable (%s), using fallback template",
            type(exc).__name__,
        )
        return fallback_text, fallback_swap, None


# ---------------------------------------------------------------------------
# Data loading + persistence
# ---------------------------------------------------------------------------


async def _load_pattern_inputs(
    db: AsyncSession,
    user_id: int,
    today: date,
    tz_offset_minutes: int,
    targets: Optional[dict[str, Any]] = None,
) -> Optional[dict[str, Any]]:
    from app.services.nutrition import day_bounds_utc, get_user_macro_targets

    if targets is None:
        targets = await get_user_macro_targets(db, user_id)
    window_end = today - timedelta(days=1)
    window_start = window_end - timedelta(days=WINDOW_DAYS - 1)
    history_start = window_start - timedelta(days=30)  # baseline for completeness

    # First meal date over the whole history (cheap aggregate).
    first_result = await db.execute(
        select(Meal.eaten_at)
        .where(Meal.user_id == user_id, Meal.status == MealStatus.COMPLETED)
        .order_by(Meal.eaten_at.asc())
        .limit(1)
    )
    first_eaten = first_result.scalar_one_or_none()
    first_meal_day = None
    if first_eaten is not None:
        first_local = (as_utc_optional(first_eaten) or utcnow()) - timedelta(
            minutes=tz_offset_minutes
        )
        first_meal_day = first_local.date()

    daily_stats = await load_day_stats(
        db, user_id, history_start, window_end, tz_offset_minutes
    )
    marks = await load_day_marks(db, user_id, history_start, window_end)
    classified = classify_days(daily_stats, marks, targets, today=today)
    excluded_days = {
        day for day, entry in classified.items() if entry["status"] in EXCLUDED_FROM_STATS
    }
    logged_days = [
        day
        for day, bucket in daily_stats.items()
        if int(bucket.get("meals_count") or 0) > 0
        and day >= today - timedelta(days=28)
        and day not in excluded_days
    ]
    if len(logged_days) < MIN_LOGGED_DAYS:
        return None
    if first_meal_day is None or (today - first_meal_day).days < MIN_HISTORY_SPAN_DAYS:
        return None

    start_dt, end_dt = day_bounds_utc(window_start, window_end, tz_offset_minutes)
    meals_result = await db.execute(
        select(Meal)
        .where(
            Meal.user_id == user_id,
            Meal.eaten_at >= start_dt,
            Meal.eaten_at <= end_dt,
            Meal.status == MealStatus.COMPLETED,
        )
        .order_by(Meal.eaten_at.asc())
    )
    meals = [_meal_fact(meal, tz_offset_minutes) for meal in meals_result.scalars().all()]
    goal_result = await db.execute(select(User.goal).where(User.id == user_id))
    goal = goal_result.scalar_one_or_none()
    return {
        "meals": meals,
        "daily_stats": daily_stats,
        "excluded_days": excluded_days,
        "targets": targets,
        "today": today,
        "first_meal_day": first_meal_day,
        "logged_days_count": len(logged_days),
        "goal": goal,
    }


def _pattern_blocked(
    pattern_key: str,
    insights: list[NutritionHabitInsight],
    now: datetime,
) -> bool:
    for insight in insights:
        if insight.pattern_key != pattern_key:
            continue
        created = as_utc_optional(insight.created_at) or now
        resolved = as_utc_optional(insight.resolved_at)
        cooldown = as_utc_optional(insight.cooldown_until)
        age_days = (now - created).total_seconds() / 86400.0
        state = insight.status
        if state in ("new", "shown"):
            # An active insight blocks any rerun of the same pattern until it
            # expires or is resolved (expiry marks it expired in serve step).
            return True
        if state == "dismissed":
            if resolved is None or (now - resolved).total_seconds() / 86400.0 < DISMISS_COOLDOWN_DAYS:
                return True
        if state == "snoozed":
            if cooldown is not None and cooldown > now:
                return True
        if state == "acted":
            if resolved is None or (now - resolved).total_seconds() / 86400.0 < ACTED_COOLDOWN_DAYS:
                return True
        if state == "expired":
            if resolved is None or (now - resolved).total_seconds() / 86400.0 < EXPIRED_COOLDOWN_DAYS:
                return True
        if age_days < PATTERN_COOLDOWN_DAYS:
            return True
    return False


def select_candidate(
    candidates: list[dict[str, Any]],
    insights: list[NutritionHabitInsight],
    now: datetime,
) -> Optional[dict[str, Any]]:
    """Pick at most one allowed insight given cooldowns and global limits."""
    today_utc = now.astimezone(timezone.utc).date()
    recent_corrective = False
    recent_positive_count = 0
    for insight in insights:
        created = as_utc_optional(insight.created_at) or now
        if created.astimezone(timezone.utc).date() == today_utc:
            # One insight per day, whatever kind.
            return None
        age_days = (now - created).total_seconds() / 86400.0
        if insight.kind == "corrective" and age_days < CORRECTIVE_WEEK_LIMIT_DAYS:
            recent_corrective = True
        if insight.kind == "positive" and age_days < 7.0:
            recent_positive_count += 1
    allowed = [
        candidate
        for candidate in candidates
        if not _pattern_blocked(candidate["pattern_key"], insights, now)
    ]
    if not allowed:
        return None
    correctives = sorted(
        (c for c in allowed if c["kind"] == "corrective"),
        key=lambda c: c["impact"],
        reverse=True,
    )
    positives = sorted(
        (c for c in allowed if c["kind"] == "positive"),
        key=lambda c: c["impact"],
        reverse=True,
    )
    if correctives and not recent_corrective:
        return correctives[0]
    if positives and recent_positive_count < POSITIVE_WEEK_LIMIT:
        return positives[0]
    return None


async def _load_recent_insights(
    db: AsyncSession, user_id: int, limit: int = 100
) -> list[NutritionHabitInsight]:
    result = await db.execute(
        select(NutritionHabitInsight)
        .where(NutritionHabitInsight.user_id == user_id)
        .order_by(NutritionHabitInsight.created_at.desc())
        .limit(limit)
    )
    return list(result.scalars().all())


async def load_insight_history(
    db: AsyncSession, user_id: int, limit: int = 100
) -> list[NutritionHabitInsight]:
    """Newest-first insight rows for the user (public wrapper for route/UI)."""
    return await _load_recent_insights(db, user_id, limit=limit)


RESOLVED_INSIGHT_STATUSES = ("acted", "dismissed", "snoozed", "expired")


def latest_resolved_insight(
    insights: list[NutritionHabitInsight],
) -> Optional[NutritionHabitInsight]:
    """The most recently resolved insight, or None when nothing was answered."""
    resolved = [i for i in insights if i.status in RESOLVED_INSIGHT_STATUSES]
    if not resolved:
        return None
    floor = datetime.min.replace(tzinfo=timezone.utc)

    def resolved_moment(insight: NutritionHabitInsight) -> datetime:
        return (
            as_utc_optional(insight.resolved_at)
            or as_utc_optional(insight.created_at)
            or floor
        )

    return max(resolved, key=resolved_moment)


def estimate_next_insight_date(
    insights: list[NutritionHabitInsight],
    *,
    now: Optional[datetime] = None,
    tz_offset_minutes: int = 0,
) -> Optional[date]:
    """Earliest local date a new insight can be selected under delivery rules.

    Accounts for the one-insight-per-UTC-day rule and the weekly caps
    (one corrective per 7 days, two positives per 7 days). Per-pattern
    cooldowns are intentionally ignored: they only block one pattern while
    another one may still be eligible, so the answer stays an honest
    "not earlier than" bound rather than a promise.
    """
    now_utc = as_utc_optional(now) or utcnow()
    if any(i.status in ("new", "shown") for i in insights):
        return None
    earliest = now_utc
    today_utc = now_utc.astimezone(timezone.utc).date()
    for insight in insights:
        created = as_utc_optional(insight.created_at)
        if created is not None and created.astimezone(timezone.utc).date() == today_utc:
            next_midnight = datetime.combine(
                today_utc + timedelta(days=1), datetime.min.time(), tzinfo=timezone.utc
            )
            if next_midnight > earliest:
                earliest = next_midnight
            break

    corrective_block_until: Optional[datetime] = None
    positive_times: list[datetime] = []
    for insight in insights:
        created = as_utc_optional(insight.created_at)
        if created is None:
            continue
        age_days = (now_utc - created).total_seconds() / 86400.0
        if age_days < 0:
            continue
        if insight.kind == "corrective" and age_days < CORRECTIVE_WEEK_LIMIT_DAYS:
            free_at = created + timedelta(days=CORRECTIVE_WEEK_LIMIT_DAYS)
            if corrective_block_until is None or free_at > corrective_block_until:
                corrective_block_until = free_at
        if insight.kind == "positive" and age_days < 7.0:
            positive_times.append(created)

    positive_block_until: Optional[datetime] = None
    if len(positive_times) >= POSITIVE_WEEK_LIMIT:
        positive_times.sort(reverse=True)
        positive_block_until = positive_times[POSITIVE_WEEK_LIMIT - 1] + timedelta(days=7)

    if corrective_block_until is not None and positive_block_until is not None:
        earliest = max(earliest, min(corrective_block_until, positive_block_until))
    return (earliest - timedelta(minutes=tz_offset_minutes)).date()


async def refresh_user_insights(
    db: AsyncSession,
    user_id: int,
    *,
    today: Optional[date] = None,
    tz_offset_minutes: int = 0,
    now: Optional[datetime] = None,
) -> Optional[NutritionHabitInsight]:
    """Create (if allowed) and return a fresh insight for the user."""
    now_dt = as_utc_optional(now) or utcnow()
    if today is None:
        today = (now_dt - timedelta(minutes=tz_offset_minutes)).date()
    insights = await _load_recent_insights(db, user_id)
    # An unresolved active insight is the one that keeps showing.
    for insight in insights:
        if insight.status in ("new", "shown"):
            return insight
    user_result = await db.execute(select(User).where(User.id == user_id))
    user = user_result.scalar_one_or_none()
    if user is None:
        return None
    inputs = await _load_pattern_inputs(db, user_id, today, tz_offset_minutes)
    if not inputs:
        return None
    candidates = detect_patterns(**inputs)
    candidate = select_candidate(candidates, insights, now_dt)
    if candidate is None:
        return None
    text, swap_text, prompt_version = await generate_insight_text(candidate, user)
    if not text:
        return None
    insights.append(
        NutritionHabitInsight(
            user_id=user_id,
            pattern_key=candidate["pattern_key"],
            kind=candidate["kind"],
            status="new",
            evidence_json=json.dumps(candidate["evidence"], ensure_ascii=False),
            text=text,
            swap_text=swap_text,
            prompt_version=prompt_version,
            shown_count=0,
            created_at=now_dt,
        )
    )
    row = insights[-1]
    db.add(row)
    await db.commit()
    await db.refresh(row)
    return row


async def refresh_user_insights_task(user_id: int, tz_offset_minutes: int = 0) -> None:
    """Background job entry point: never raises."""
    try:
        async with async_session_maker() as db:
            await refresh_user_insights(
                db, user_id, tz_offset_minutes=tz_offset_minutes
            )
    except Exception as exc:
        logger.warning("[AI Insight] Refresh job failed for user %s: %s", user_id, exc, exc_info=True)


async def has_active_insight_refresh_job(db: AsyncSession, user_id: int) -> bool:
    """Whether a pending/running insight refresh job already covers this user."""
    result = await db.execute(
        select(BackgroundJob.id, BackgroundJob.payload_json).where(
            BackgroundJob.kind == "habit_insights_refresh",
            BackgroundJob.status.in_(("pending", "running")),
        )
    )
    for _job_id, payload_json in result.all():
        try:
            payload = json.loads(payload_json or "{}")
        except (TypeError, ValueError):
            continue
        if not isinstance(payload, dict):
            continue
        try:
            if int(payload.get("user_id") or 0) == user_id:
                return True
        except (TypeError, ValueError):
            continue
    return False


async def should_schedule_refresh(
    db: AsyncSession,
    user_id: int,
    *,
    today: date,
    tz_offset_minutes: int = 0,
    now: Optional[datetime] = None,
) -> bool:
    """Cheap check whether a background insight refresh could produce anything."""
    now_dt = as_utc_optional(now) or utcnow()
    insights = await _load_recent_insights(db, user_id)
    if any(insight.status in ("new", "shown") for insight in insights):
        return False
    inputs = await _load_pattern_inputs(db, user_id, today, tz_offset_minutes)
    if not inputs:
        return False
    candidates = detect_patterns(**inputs)
    return select_candidate(candidates, insights, now_dt) is not None


def serialize_insight(insight: NutritionHabitInsight) -> dict[str, Any]:
    evidence = {
        key: value
        for key, value in (insight.evidence or {}).items()
        if not str(key).startswith("_")
    }
    created = as_utc_optional(insight.created_at) or utcnow()
    return {
        "id": insight.id,
        "pattern_key": insight.pattern_key,
        "kind": insight.kind,
        "status": insight.status,
        "text": insight.text or "",
        "swap_text": insight.swap_text,
        "evidence": evidence,
        "created_at": created.date().isoformat(),
    }


async def serve_active_insight(
    db: AsyncSession,
    user_id: int,
    *,
    now: Optional[datetime] = None,
) -> Optional[NutritionHabitInsight]:
    """Return the active insight, updating show counters/expiry on the way.

    * first delivery: status new -> shown, shown_count = 1, 14-day cooldown;
    * a later delivery on a new day increments shown_count; on the second
      ignored delivery the insight is returned once more and marked expired
      (so it will not be rebuilt for 30 days);
    * an insight left unanswered for 7 days expires without another showing.
    """
    now_dt = as_utc_optional(now) or utcnow()
    today_iso = now_dt.astimezone(timezone.utc).date().isoformat()
    result = await db.execute(
        select(NutritionHabitInsight)
        .where(
            NutritionHabitInsight.user_id == user_id,
            NutritionHabitInsight.status.in_(("new", "shown")),
        )
        .order_by(NutritionHabitInsight.created_at.desc())
        .limit(5)
    )
    active = list(result.scalars().all())
    if not active:
        return None
    insight = active[0]
    created = as_utc_optional(insight.created_at) or now_dt
    evidence = dict(insight.evidence or {})
    last_shown_on = evidence.get("_last_shown_on")
    delivered = None
    if insight.status == "new":
        insight.status = "shown"
        insight.shown_count = 1
        insight.cooldown_until = now_dt + timedelta(days=PATTERN_COOLDOWN_DAYS)
        evidence["_last_shown_on"] = today_iso
        insight.evidence_json = json.dumps(evidence, ensure_ascii=False)
        await record_habit_event(
            db,
            user_id,
            "insight_shown",
            payload={"insight_id": insight.id, "pattern_key": insight.pattern_key, "kind": insight.kind},
        )
        await db.commit()
        delivered = insight
    else:
        age_days = (now_dt - created).total_seconds() / 86400.0
        if age_days > IGNORED_EXPIRY_DAYS:
            insight.status = "expired"
            insight.resolved_at = now_dt
            await record_habit_event(
                db,
                user_id,
                "insight_ignored",
                payload={"insight_id": insight.id, "pattern_key": insight.pattern_key, "kind": insight.kind},
            )
            await db.commit()
            return None
        if last_shown_on and last_shown_on != today_iso:
            insight.shown_count = int(insight.shown_count or 1) + 1
            evidence["_last_shown_on"] = today_iso
            insight.evidence_json = json.dumps(evidence, ensure_ascii=False)
            if insight.shown_count >= 2:
                # Second ignored showing: deliver this one and expire the pattern.
                insight.status = "expired"
                insight.resolved_at = now_dt
                await record_habit_event(
                    db,
                    user_id,
                    "insight_ignored",
                    payload={"insight_id": insight.id, "pattern_key": insight.pattern_key, "kind": insight.kind},
                )
            await db.commit()
            delivered = insight
        else:
            delivered = insight
    await db.refresh(delivered)
    return delivered


async def react_to_insight(
    db: AsyncSession,
    user_id: int,
    insight_id: int,
    reaction: str,
    *,
    now: Optional[datetime] = None,
) -> NutritionHabitInsight:
    """Store the user's reaction (acted / dismissed / snoozed) with a cooldown."""
    now_dt = as_utc_optional(now) or utcnow()
    result = await db.execute(
        select(NutritionHabitInsight).where(
            NutritionHabitInsight.id == insight_id,
            NutritionHabitInsight.user_id == user_id,
        )
    )
    insight = result.scalar_one_or_none()
    if insight is None:
        raise LookupError("Insight not found")
    if insight.status not in ("new", "shown"):
        raise ValueError("Insight is already resolved")
    cooldown_days = {"acted": ACTED_COOLDOWN_DAYS, "dismissed": DISMISS_COOLDOWN_DAYS, "snoozed": SNOOZE_COOLDOWN_DAYS}[reaction]
    insight.status = reaction
    insight.resolved_at = now_dt
    insight.cooldown_until = now_dt + timedelta(days=cooldown_days)
    await record_habit_event(
        db,
        user_id,
        f"insight_{reaction}",
        payload={"insight_id": insight.id, "pattern_key": insight.pattern_key, "kind": insight.kind},
    )
    await db.commit()
    await db.refresh(insight)
    return insight


async def week_completeness_summary(
    db: AsyncSession,
    user_id: int,
    *,
    today: date,
    tz_offset_minutes: int = 0,
) -> dict[str, Any]:
    """Counts of complete/suspected/confirmed days over the last 7 finished days."""
    from app.services.day_completeness import load_completeness_for_range

    end = today - timedelta(days=1)
    start = end - timedelta(days=6)
    entries = await load_completeness_for_range(
        db, user_id, start, end, tz_offset_minutes, record_events=False
    )
    return summarize_week_completeness(entries)
