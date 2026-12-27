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
POSITIVE_PROTEIN_DAYS = 5
POSITIVE_PROTEIN_EVALUATED_DAYS = 5
POSITIVE_LOGGING_STREAK = 5
# Corrective thresholds
CORRECTIVE_BREAKFAST_DAYS = 4
CORRECTIVE_BREAKFAST_AVG_FAT_G = 20.0
CORRECTIVE_BREAKFAST_OVER_SHARE = 0.5
CORRECTIVE_DEEP_FRIED_MEALS = 4
CORRECTIVE_SUGARY_DRINKS = 4
CORRECTIVE_LOW_PROTEIN_DINNERS = 4
CORRECTIVE_FAT_SOURCE_OCCURRENCES = 3
CORRECTIVE_FAT_SOURCE_SHARE = 0.30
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
)

_LEAN_PROTEIN = {"poultry", "fish", "lean_meat", "legumes", "dairy", "eggs"}
_BREAKFAST_PROCESSED = {"processed_meat"}
_DRINK_KEYWORDS = (
    "напиток", "кофе", "чай", "сок", "газиров", "кола", "лимонад", "компот",
    "морс", "смузи", "энергетик", "латте", "капучино", "раф",
)
_FIBER_BREAKFAST_KEYWORDS = ("ягод", "фрукт", "овсян", "каша", "яблок", "банан")
_VEGETABLE_KEYWORDS = ("салат", "овощ", "брокколи", "капуст", "помидор", "огурец", "шпинат", "зелен")
_PROTEIN_KEYWORDS = ("куриц", "курин", "индейк", "рыб", "творог", "яйц", "говядин", "телятин")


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


def detect_patterns(
    *,
    meals: list[dict[str, Any]],
    daily_stats: dict[date, dict[str, Any]],
    excluded_days: set[date],
    targets: dict[str, Any],
    today: date,
    first_meal_day: Optional[date],
    logged_days_count: int,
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
        and (meal["attrs"].get("vegetables") is True or meal["attrs"].get("whole_grain") is True)
    ]
    whole_food_days = {meal["day"] for meal in whole_food_meals}
    if len(whole_food_meals) >= POSITIVE_WHOLE_FOOD_MEALS and len(whole_food_days) >= 3:
        candidates.append(
            {
                "pattern_key": "whole_foods_week",
                "kind": "positive",
                "impact": 7.0 + len(whole_food_meals) * 0.3,
                "evidence": {
                    "occurrences": len(whole_food_meals),
                    "days": len(whole_food_days),
                    "window_days": WINDOW_DAYS,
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
    breakfasts = [meal for meal in window_meals if _is_breakfast(meal)]
    processed_breakfasts = [
        meal
        for meal in breakfasts
        if meal["attrs"].get("protein_source") in _BREAKFAST_PROCESSED
        or meal["attrs"].get("hidden_fat") == "mayonnaise"
        or meal["attrs"].get("sauce") == "mayonnaise"
    ]
    processed_days = {meal["day"] for meal in processed_breakfasts}
    target_fat = targets.get("target_fat_g") if isinstance(targets, dict) else None
    has_fat_target = isinstance(target_fat, (int, float)) and target_fat > 0
    if len(processed_days) >= CORRECTIVE_BREAKFAST_DAYS and breakfasts:
        avg_fat = mean(meal["fat_g"] for meal in processed_breakfasts)
        full_pattern_days = sorted(processed_days - excluded_days)
        over_days = 0
        if has_fat_target:
            over_days = sum(
                1
                for day in full_pattern_days
                if float((daily_stats.get(day) or {}).get("fat_g") or 0.0) > float(target_fat)
            )
        over_share = (over_days / len(full_pattern_days)) if full_pattern_days else 0.0
        if target_fat and avg_fat >= CORRECTIVE_BREAKFAST_AVG_FAT_G and over_share >= CORRECTIVE_BREAKFAST_OVER_SHARE:
            top_name = _top_dish_name(processed_breakfasts)
            avg_calories = int(round(mean(m["calories"] for m in processed_breakfasts)))
            swap = {
                "label": "индейка + цельнозерновой хлеб + йогуртовый соус",
                "calories": 280,
                "protein_g": 24,
                "fat_g": 8,
                "carbs_g": 30,
                "delta_calories": int(round(280 - avg_calories)),
                "delta_fat_g": int(round(8 - avg_fat)),
                "delta_protein_g": int(round(24 - mean(m["protein_g"] for m in processed_breakfasts))),
            }
            candidates.append(
                {
                    "pattern_key": "breakfast_processed_meat",
                    "kind": "corrective",
                    "impact": 20.0 + over_days * 3.0 + avg_fat,
                    "evidence": {
                        "occurrences": len(processed_days),
                        "days": len(processed_days),
                        "window_days": WINDOW_DAYS,
                        "total_breakfasts_days": len({m["day"] for m in breakfasts}),
                        "avg_fat_g": int(round(avg_fat)),
                        "avg_calories": avg_calories,
                        "over_days": over_days,
                        "evaluated_days": len(full_pattern_days),
                        "target_fat_g": int(round(float(target_fat))),
                        "dish_name": top_name,
                        "swap": swap,
                    },
                }
            )

    deep_fried = [meal for meal in window_meals if meal["attrs"].get("cooking") == "deep_fried"]
    deep_fried_days = {meal["day"] for meal in deep_fried}
    if len(deep_fried) >= CORRECTIVE_DEEP_FRIED_MEALS and len(deep_fried_days) >= 3:
        avg_kcal = mean(m["calories"] for m in deep_fried)
        avg_fat = mean(m["fat_g"] for m in deep_fried)
        top_name = _top_dish_name(deep_fried)
        swap = {
            "label": "то же блюдо в аэрогриле или духовке",
            "delta_calories": -int(round(avg_kcal * 0.30)),
            "delta_fat_g": -int(round(avg_fat * 0.55)),
        }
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
                    "swap": swap,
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
    if len(sugary_drinks) >= CORRECTIVE_SUGARY_DRINKS:
        total_sugar = mean(m["sugar_g"] for m in sugary_drinks)
        top_name = _top_dish_name(sugary_drinks)
        swap = {
            "label": "вода, чай без сахара или кофе без сахара",
            "delta_calories": -int(round(float(total_sugar) * 4)),
            "delta_sugar_g": -int(round(float(total_sugar))),
        }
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
                    "swap": swap,
                },
            }
        )

    low_protein_dinners = [
        meal for meal in window_meals if _is_dinner(meal) and meal["protein_g"] < LOW_PROTEIN_DINNER_G
    ]
    low_protein_days = {meal["day"] for meal in low_protein_dinners}
    if len(low_protein_dinners) >= CORRECTIVE_LOW_PROTEIN_DINNERS:
        top_name = _top_dish_name(low_protein_dinners)
        swap = {
            "label": "добавить порцию белка к ужину: куриная грудка, рыба, яйца или творог",
            "delta_protein_g": 20,
        }
        candidates.append(
            {
                "pattern_key": "low_protein_dinner",
                "kind": "corrective",
                "impact": 12.0 + len(low_protein_dinners) * 1.5,
                "evidence": {
                    "occurrences": len(low_protein_dinners),
                    "days": len(low_protein_days),
                    "window_days": WINDOW_DAYS,
                    "avg_protein_g": int(round(mean(m["protein_g"] for m in low_protein_dinners))),
                    "dish_name": top_name,
                    "swap": swap,
                },
            }
        )

    if has_fat_target:
        over_days_all = [
            day
            for day, bucket in daily_stats.items()
            if window_start <= day <= window_end
            and int(bucket.get("meals_count") or 0) > 0
            and day not in excluded_days
            and float(bucket.get("fat_g") or 0.0) > float(target_fat)
        ]
        over_day_set = set(over_days_all)
        fat_by_key: dict[str, dict[str, Any]] = {}
        fat_by_day: dict[date, float] = {}
        for meal in window_meals:
            day = meal["day"]
            if day not in over_day_set:
                continue
            fat_by_day[day] = fat_by_day.get(day, 0.0) + meal["fat_g"]
            key = meal["dish_key"] or meal["dish_name"].lower() or "блюдо"
            slot = fat_by_key.setdefault(
                key,
                {
                    "fat": 0.0,
                    "count": 0,
                    "days": set(),
                    "dish_name": meal["dish_name"] or key,
                },
            )
            slot["fat"] += meal["fat_g"]
            slot["count"] += 1
            slot["days"].add(day)
        total_fat = sum(fat_by_day.values())
        if over_days_all and total_fat > 0:
            key, top = max(fat_by_key.items(), key=lambda item: item[1]["fat"])
            share = top["fat"] / total_fat
            occurrences = len(top["days"])
            if occurrences >= CORRECTIVE_FAT_SOURCE_OCCURRENCES and share >= CORRECTIVE_FAT_SOURCE_SHARE:
                avg_fat_per_meal = top["fat"] / max(1, top["count"])
                swap = {
                    "label": "уменьшить порцию или заменить на менее жирный вариант",
                    "delta_fat_g": -int(round(avg_fat_per_meal * 0.5)),
                    "delta_calories": -int(round(avg_fat_per_meal * 0.5 * 9)),
                }
                candidates.append(
                    {
                        "pattern_key": "fat_overage_source",
                        "kind": "corrective",
                        "impact": 18.0 + len(over_days_all) * 2.0 + share * 10,
                        "evidence": {
                            "occurrences": occurrences,
                            "days": len(over_days_all),
                            "window_days": WINDOW_DAYS,
                            "dish_name": top["dish_name"],
                            "share_pct": int(round(share * 100)),
                            "over_days": len(over_days_all),
                            "dish_fat_g": int(round(avg_fat_per_meal)),
                            "target_fat_g": int(round(float(target_fat))),
                            "swap": swap,
                        },
                    }
                )

    late_heavy = [
        meal
        for meal in window_meals
        if meal["hour"] >= LATE_HEAVY_HOUR and meal["calories"] >= LATE_HEAVY_KCAL
    ]
    late_heavy_days = {meal["day"] for meal in late_heavy}
    if len(late_heavy) >= CORRECTIVE_LATE_HEAVY_MEALS:
        avg_kcal = mean(m["calories"] for m in late_heavy)
        top_name = _top_dish_name(late_heavy)
        swap = {
            "label": "перенести часть еды на более раннее время или уменьшить порцию",
            "delta_calories": -int(round(avg_kcal * 0.25)),
        }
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
                    "swap": swap,
                },
            }
        )

    return candidates


# ---------------------------------------------------------------------------
# Evidence text, swaps and fallback wording
# ---------------------------------------------------------------------------


def build_evidence_lines(candidate: dict[str, Any]) -> list[str]:
    evidence = candidate.get("evidence") or {}
    key = candidate.get("pattern_key")
    window = int(evidence.get("window_days") or WINDOW_DAYS)
    occurrences = evidence.get("occurrences")
    days = evidence.get("days")
    dish = evidence.get("dish_name") or ""
    lines: list[str] = []
    if key == "dinner_lean_protein_veg":
        lines.append(
            f"За последние {window} дней было {occurrences} таких ужинов (в {days} днях): "
            f"нежирный белок и овощи, в среднем {evidence.get('avg_protein_g')} г белка "
            f"и {evidence.get('avg_calories')} ккал."
        )
        if dish:
            lines.append(f"Чаще всего это блюдо: «{dish}».")
    elif key == "protein_target_days":
        lines.append(
            f"За последние {window} дней из {days} полных дней с дневником белок закрыт "
            f"в {occurrences} днях (цель {evidence.get('target_protein_g')} г)."
        )
    elif key == "fiber_breakfast":
        lines.append(
            f"За последние {window} дней было {occurrences} завтраков с клетчаткой "
            f"(овощи, цельные злаки, ягоды или фрукты) в {days} днях."
        )
        if dish:
            lines.append(f"Чаще всего это: «{dish}».")
    elif key == "whole_foods_week":
        lines.append(
            f"За последние {window} дней было {occurrences} приёмов пищи с цельными продуктами "
            f"(овощи или цельные злаки, без сильной переработки) в {days} днях."
        )
    elif key == "logging_streak":
        lines.append(
            f"Пользователь ведёт дневник питания {occurrences} дней подряд без пропусков."
        )
    elif key == "breakfast_processed_meat":
        lines.append(
            f"За последние {window} дней завтрак с колбасой/переработанным мясом или майонезом "
            f"был в {days} днях из {evidence.get('total_breakfasts_days')} дней с завтраком."
        )
        lines.append(
            f"В среднем такой завтрак даёт {evidence.get('avg_calories')} ккал и "
            f"{evidence.get('avg_fat_g')} г жиров."
        )
        lines.append(
            f"В {evidence.get('over_days')} из {evidence.get('evaluated_days')} полных дней "
            f"с таким завтраком жиры за день были выше нормы ({evidence.get('target_fat_g')} г)."
        )
        if dish:
            lines.append(f"Чаще всего это было: «{dish}».")
    elif key == "deep_fried_frequent":
        lines.append(
            f"За последние {window} дней было {occurrences} приёмов пищи во фритюре в {days} днях."
        )
        lines.append(
            f"В среднем это {evidence.get('avg_calories')} ккал и {evidence.get('avg_fat_g')} г жиров на приём."
        )
        if dish:
            lines.append(f"Чаще всего во фритюре: «{dish}».")
    elif key == "sugary_drinks":
        lines.append(
            f"За последние {window} дней было {occurrences} сладких напитков в {days} днях."
        )
        lines.append(
            f"В среднем это около {evidence.get('avg_sugar_g')} г добавленного сахара на напиток."
        )
        if dish:
            lines.append(f"Чаще всего это: «{dish}».")
    elif key == "low_protein_dinner":
        lines.append(
            f"За последние {window} дней было {occurrences} ужинов с белком меньше 20 г в {days} днях."
        )
        lines.append(f"В среднем в таком ужине всего {evidence.get('avg_protein_g')} г белка.")
        if dish:
            lines.append(f"Чаще всего это: «{dish}».")
    elif key == "fat_overage_source":
        lines.append(
            f"За последние {window} дней жиры были выше нормы ({evidence.get('target_fat_g')} г) "
            f"в {evidence.get('over_days')} полных днях."
        )
        lines.append(
            f"Блюдо «{dish}» встречалось в такие дни {occurrences} раз и дало "
            f"{evidence.get('share_pct')}% всего жира в эти дни (в среднем {evidence.get('dish_fat_g')} г жира за порцию)."
        )
    elif key == "late_heavy_meal":
        lines.append(
            f"За последние {window} дней было {occurrences} поздних приёмов пищи после 21:00 "
            f"калорийнее 700 ккал в {days} днях."
        )
        lines.append(f"В среднем такой приём даёт {evidence.get('avg_calories')} ккал.")
        if dish:
            lines.append(f"Чаще всего это: «{dish}».")
    else:
        lines.append(f"За последние {window} дней: {json.dumps(evidence, ensure_ascii=False)}")
    return lines


def format_swap_line(candidate: dict[str, Any]) -> Optional[str]:
    evidence = candidate.get("evidence") or {}
    swap = evidence.get("swap")
    if not isinstance(swap, dict) or not swap.get("label"):
        return None
    parts: list[str] = []
    delta_cal = swap.get("delta_calories")
    if isinstance(delta_cal, (int, float)) and delta_cal != 0:
        parts.append(f"{int(round(delta_cal))} ккал")
    delta_fat = swap.get("delta_fat_g")
    if isinstance(delta_fat, (int, float)) and delta_fat != 0:
        parts.append(f"{int(round(delta_fat))} г жира")
    delta_protein = swap.get("delta_protein_g")
    if isinstance(delta_protein, (int, float)) and delta_protein != 0:
        sign = "+" if delta_protein > 0 else ""
        parts.append(f"{sign}{int(round(delta_protein))} г белка")
    delta_sugar = swap.get("delta_sugar_g")
    if isinstance(delta_sugar, (int, float)) and delta_sugar != 0:
        parts.append(f"{int(round(delta_sugar))} г сахара")
    detail = f" ({', '.join(parts)})" if parts else ""
    return f"Замена: {swap['label']}{detail}."


def fallback_insight_text(candidate: dict[str, Any]) -> tuple[str, Optional[str]]:
    """Deterministic template used when the model cascade is unavailable."""
    evidence = candidate.get("evidence") or {}
    key = candidate.get("pattern_key")
    window = int(evidence.get("window_days") or WINDOW_DAYS)
    dish = evidence.get("dish_name") or "это блюдо"
    text = ""
    if key == "dinner_lean_protein_veg":
        text = (
            f"Отличная привычка: за последние {window} дней {evidence.get('occurrences')} ужина "
            f"были с нежирным белком и овощами (в среднем {evidence.get('avg_protein_g')} г белка). "
            "Это хорошо закрывает белок и клетчатку и работает на твою цель."
        )
    elif key == "protein_target_days":
        text = (
            f"За последние {window} дней белок закрыт в {evidence.get('occurrences')} днях из "
            f"{evidence.get('days')} — это сильная сторона твоего рациона, так держать."
        )
    elif key == "fiber_breakfast":
        text = (
            f"За последние {window} дней {evidence.get('occurrences')} завтрака были с клетчаткой — "
            "это даёт сытость с утра и помогает дневной норме клетчатки."
        )
    elif key == "whole_foods_week":
        text = (
            f"За последние {window} дней {evidence.get('occurrences')} приёма пищи были из цельных "
            "продуктов с овощами или цельными злаками — хорошая основа рациона."
        )
    elif key == "logging_streak":
        text = (
            f"Ты ведёшь дневник питания {evidence.get('occurrences')} дней подряд — "
            "именно регулярность помогает видеть реальную картину и держать цель."
        )
    elif key == "breakfast_processed_meat":
        text = (
            f"За последние {window} дней завтрак с колбасой или майонезом был в {evidence.get('days')} днях "
            f"из {evidence.get('total_breakfasts_days')} дней с завтраком: в среднем "
            f"{evidence.get('avg_calories')} ккал и {evidence.get('avg_fat_g')} г жиров. "
            f"В {evidence.get('over_days')} из {evidence.get('evaluated_days')} полных дней с таким завтраком "
            "жиры выходили за норму — одно утро не проблема, но как привычка это тормозит цель."
        )
    elif key == "deep_fried_frequent":
        text = (
            f"За последние {window} дней было {evidence.get('occurrences')} приёмов пищи во фритюре: "
            f"в среднем {evidence.get('avg_calories')} ккал и {evidence.get('avg_fat_g')} г жиров. "
            "Если готовить то же блюдо в аэрогриле или духовке, жиров и калорий будет заметно меньше."
        )
    elif key == "sugary_drinks":
        text = (
            f"За последние {window} дней было {evidence.get('occurrences')} сладких напитков — "
            f"в среднем около {evidence.get('avg_sugar_g')} г добавленного сахара на напиток. "
            "Такие калории не насыщают и усложняют дефицит."
        )
    elif key == "low_protein_dinner":
        text = (
            f"За последние {window} дней {evidence.get('occurrences')} ужина были почти без белка "
            f"(в среднем {evidence.get('avg_protein_g')} г). Белок на ужине помогает сытости до утра."
        )
    elif key == "fat_overage_source":
        text = (
            f"В {evidence.get('over_days')} полных днях за последние {window} дней жиры были выше нормы "
            f"({evidence.get('target_fat_g')} г). Блюдо «{dish}» встречалось в такие дни "
            f"{evidence.get('occurrences')} раз и дало {evidence.get('share_pct')}% всего жира в эти дни."
        )
    elif key == "late_heavy_meal":
        text = (
            f"За последние {window} дней было {evidence.get('occurrences')} поздних приёмов пищи после 21:00 "
            f"калорийнее 700 ккал (в среднем {evidence.get('avg_calories')} ккал). "
            "Если перенести часть еды на более раннее время, дневную норму будет проще удержать."
        )
    if not text:
        return "", None
    text = text.strip()
    if len(text) > INSIGHT_TEXT_MAX_CHARS:
        text = clamp_sentences(text, 2)[:INSIGHT_TEXT_MAX_CHARS]
    swap_text: Optional[str] = None
    evidence_swap = evidence.get("swap")
    if isinstance(evidence_swap, dict) and evidence_swap.get("label"):
        swap_text = f"Хочешь, попробуем вариант попроще: {evidence_swap['label']}?"
        if len(swap_text) > INSIGHT_SWAP_MAX_CHARS:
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
    if not _SENTENCE_END_RE.search(text):
        # A model answer cut off mid-sentence (output limit, proxy cut) must
        # not be shown to the user as a broken phrase: let the cascade try the
        # next model instead, and fall back to the template if all fail.
        raise ValueError("Insight text looks truncated (no terminal punctuation)")
    swap_text = _sanitize_insight_text(
        raw.get("swap_text") or raw.get("swap") or "", INSIGHT_SWAP_MAX_CHARS, 1
    )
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
    swap_line = format_swap_line(candidate)
    if swap_line:
        _numeric_numbers(swap_line, allowed)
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
    swap_line = format_swap_line(candidate)
    prompt = build_insight_prompt(
        kind=candidate["kind"],
        evidence_lines=evidence_lines,
        swap_line=swap_line,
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
    return {
        "meals": meals,
        "daily_stats": daily_stats,
        "excluded_days": excluded_days,
        "targets": targets,
        "today": today,
        "first_meal_day": first_meal_day,
        "logged_days_count": len(logged_days),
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
