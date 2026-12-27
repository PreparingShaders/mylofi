"""Habit insights: deterministic patterns, wording guards, cooldowns and lifecycle."""

import json
import uuid
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

import pytest
from sqlalchemy import select

from app.models import Meal, MealStatus, NutritionHabitInsight, User
from app.prompts.text import count_sentences
from app.services import food_insights
from app.services.day_completeness import empty_day_bucket
from app.services.food_insights import (
    FORBIDDEN_PHRASES,
    build_evidence_lines,
    detect_patterns,
    estimate_next_insight_date,
    fallback_insight_text,
    latest_resolved_insight,
    react_to_insight,
    refresh_user_insights,
    select_candidate,
    serialize_insight,
    serve_active_insight,
    validate_insight_result,
)

TODAY = date(2026, 12, 27)
NOW = datetime(2026, 12, 27, 12, 0, tzinfo=timezone.utc)
TARGETS = {
    "target_calories": 2000,
    "target_protein_g": 120,
    "target_fat_g": 70,
    "target_carbs_g": 220,
}


def _day_bucket(meals=4, calories=1900.0, protein=130.0, fat=65.0, carbs=200.0):
    bucket = empty_day_bucket()
    bucket.update(
        meals_count=meals,
        calories=calories,
        protein_g=protein,
        fat_g=fat,
        carbs_g=carbs,
        fiber_g=20.0,
        sugar_g=20.0,
        sodium_mg=1800.0,
    )
    return bucket


def _meal_fact(
    day: date,
    *,
    hour: int = 9,
    meal_type: str = "breakfast",
    attrs: dict | None = None,
    kcal: float = 200.0,
    protein: float = 10.0,
    fat: float = 8.0,
    carbs: float = 20.0,
    sugar: float = 0.0,
    dish: str = "Блюдо",
    dish_key: str = "блюдо",
    tags: list[str] | None = None,
):
    return {
        "id": None,
        "day": day,
        "hour": hour,
        "meal_type": meal_type,
        "dish_key": dish_key,
        "dish_name": dish,
        "tags": tags or [],
        "attrs": attrs or {},
        "calories": kcal,
        "protein_g": protein,
        "fat_g": fat,
        "carbs_g": carbs,
        "sugar_g": sugar,
    }


def _base_window():
    """14 full days ending yesterday (2026-12-26), each with 4 meals."""
    window_end = TODAY - timedelta(days=1)
    window_start = window_end - timedelta(days=13)
    daily_stats = {}
    meals = []
    cursor = window_start
    while cursor <= window_end:
        daily_stats[cursor] = _day_bucket()
        meals.extend(
            [
                _meal_fact(cursor, hour=9, meal_type="breakfast", kcal=350, protein=15, fat=8, carbs=50,
                           attrs={"whole_grain": True, "protein_source": "dairy", "processed": False}, dish="Овсянка с ягодами", dish_key="овсянка"),
                _meal_fact(cursor, hour=13, meal_type="lunch", kcal=600, protein=45, fat=20, carbs=60,
                           attrs={"protein_source": "poultry", "vegetables": True}, dish="Курица с рисом", dish_key="курица с рисом"),
                _meal_fact(cursor, hour=16, meal_type="snack", kcal=250, protein=20, fat=8, carbs=25, dish="Творог", dish_key="творог"),
                _meal_fact(cursor, hour=19, meal_type="dinner", kcal=700, protein=50, fat=29, carbs=65,
                           attrs={"protein_source": "poultry", "vegetables": True, "processed": False},
                           dish="Курица на пару с гречкой и салатом", dish_key="курица на пару с гречкой и салатом"),
            ]
        )
        cursor += timedelta(days=1)
    return window_start, window_end, daily_stats, meals


def _detect(meals, daily_stats, excluded_days=None, logged_days_count=14):
    return detect_patterns(
        meals=meals,
        daily_stats=daily_stats,
        excluded_days=excluded_days or set(),
        targets=TARGETS,
        today=TODAY,
        first_meal_day=TODAY - timedelta(days=30),
        logged_days_count=logged_days_count,
    )


def _by_key(candidates):
    return {candidate["pattern_key"]: candidate for candidate in candidates}


def test_positive_patterns_detected_with_evidence():
    window_start, window_end, daily_stats, meals = _base_window()
    candidates = _by_key(_detect(meals, daily_stats))
    assert "dinner_lean_protein_veg" in candidates
    dinner = candidates["dinner_lean_protein_veg"]
    assert dinner["kind"] == "positive"
    assert dinner["evidence"]["occurrences"] == 14
    assert dinner["evidence"]["avg_protein_g"] == 50
    assert dinner["evidence"]["dish_name"] == "Курица на пару с гречкой и салатом"
    assert "protein_target_days" in candidates
    assert candidates["protein_target_days"]["evidence"]["occurrences"] == 7
    assert "fiber_breakfast" in candidates
    assert "whole_foods_week" in candidates
    whole = candidates["whole_foods_week"]["evidence"]
    assert whole["occurrences"] == 28
    assert whole["total_meals"] == 56
    assert whole["share_pct"] == 50
    assert whole["balanced_days"] == 14
    assert whole["evaluated_days"] == 14
    assert "28 из 56 приёмов пищи (50%)" in " ".join(
        build_evidence_lines(candidates["whole_foods_week"])
    )
    assert "В 14 из 14 полных дней калории и жиры были в пределах нормы" in " ".join(
        build_evidence_lines(candidates["whole_foods_week"])
    )
    assert "logging_streak" in candidates
    assert candidates["logging_streak"]["evidence"]["occurrences"] == 14


def test_whole_foods_requires_the_majority_of_meals():
    window_start, window_end, daily_stats, meals = _base_window()
    # 28 whole-food meals out of 56 is exactly half; 30 extra processed snacks
    # drop the share below the threshold and the praise must not fire.
    junk = []
    for offset in range(10):
        day = window_end - timedelta(days=offset)
        for hour in (15, 16, 17):
            junk.append(
                _meal_fact(
                    day, hour=hour, meal_type="snack", kcal=250, protein=5, fat=12, carbs=30,
                    attrs={"processed": True}, dish="Печенье", dish_key="печенье",
                )
            )
    candidates = _by_key(_detect(meals + junk, daily_stats))
    assert "whole_foods_week" not in candidates


def _add_repeated_dish(meals, daily_stats, days, *, dish="Бутерброд с колбасой и майонезом",
                       dish_key="бутерброд с колбасой", meal_type="breakfast", hour=9,
                       kcal=430.0, protein=14.0, fat=28.0, carbs=35.0, attrs=None,
                       tags=None, day_kwargs=None, replace=True):
    """Replace one meal on each day with a repeated dish and set the day totals."""
    for day in days:
        if replace:
            meals = [m for m in meals if not (m["day"] == day and m["meal_type"] == meal_type)]
        meals.append(
            _meal_fact(
                day, hour=hour, meal_type=meal_type, kcal=kcal, protein=protein, fat=fat,
                carbs=carbs, attrs=attrs or {}, dish=dish, dish_key=dish_key, tags=tags,
            )
        )
        if day_kwargs is not None:
            daily_stats[day] = _day_bucket(**day_kwargs)
    return meals


def test_dish_overage_source_with_contrast_and_excluded_day():
    _, window_end, daily_stats, meals = _base_window()
    window_days = [window_end - timedelta(days=offset) for offset in range(14)]
    pattern_days = window_days[:6]
    excluded = {pattern_days[-1]}  # one pattern day is partial -> not evaluated
    meals = _add_repeated_dish(
        meals, daily_stats, pattern_days,
        attrs={
            "protein_source": "processed_meat", "hidden_fat": "mayonnaise",
            "sauce": "mayonnaise", "processed": True,
        },
        tags=["завтрак", "бутерброд"],
        day_kwargs={"calories": 2000, "protein": 110, "fat": 85, "carbs": 190},
    )
    candidates = _by_key(_detect(meals, daily_stats, excluded_days=excluded))
    assert "dish_overage_source" in candidates
    item = candidates["dish_overage_source"]
    assert item["kind"] == "corrective"
    evidence = item["evidence"]
    assert evidence["dimension"] == "fat"
    assert evidence["target_value"] == 70
    assert evidence["occurrences"] == 5
    assert evidence["days"] == 5
    assert evidence["with_days"] == 5
    assert evidence["with_over_days"] == 5
    assert evidence["without_days"] == 8
    assert evidence["without_over_days"] == 0
    assert evidence["cover_days"] == 5
    assert evidence["with_avg_value"] == 85
    assert evidence["without_avg_value"] == 65
    assert evidence["dish_name"] == "Бутерброд с колбасой и майонезом"
    assert "swap" not in evidence
    profile = evidence["profile"]
    assert profile["calories"] == 430
    assert profile["fat_g"] == 28
    assert profile["fat_share_pct"] == 59
    assert profile["protein_g"] == 14
    assert profile["attributes"]["processed"] is True
    assert profile["attributes"]["hidden_fat"] == "mayonnaise"
    assert profile["attributes"]["protein_source"] == "processed_meat"
    assert profile["meal_types"] == ["breakfast"]
    assert profile["tags"] == ["завтрак", "бутерброд"]

    lines = build_evidence_lines(item)
    joined = " ".join(lines)
    assert "в 5 полных днях" in joined
    assert "в 5 из 5 дней" in joined
    assert "превышений не было (0 из 8" in joined
    assert "Средняя порция: 430 ккал, 28 г жиров (59% калорий)" in joined
    assert "Свойства блюда по данным анализа:" in joined
    assert "скрытый жир — майонез" in joined
    assert "Теги блюда: завтрак, бутерброд." in joined
    assert "Замена:" not in joined

    # Fallback wording stays generic: no product names and no hard-coded swap.
    fallback_text, fallback_swap = fallback_insight_text(item)
    combined = f"{fallback_text} {fallback_swap or ''}".casefold()
    assert "бутерброд с колбасой и майонезом" in fallback_text.casefold()
    assert "0 из 8" in fallback_text
    for product in ("индейк", "цельнозерн", "йогурт", "горчиц", "аэрогрил"):
        assert product not in combined


def test_dish_overage_source_requires_contrast_not_just_coincidence():
    _, window_end, _, _ = _base_window()
    days = [window_end - timedelta(days=offset) for offset in range(6)]

    # 1) Days with the dish stay within the fat target -> no overage, no blame.
    meals_window = _base_window()[3]
    stats_window = _base_window()[2]
    meals_within = _add_repeated_dish(
        meals_window, stats_window, days,
        attrs={"protein_source": "processed_meat"}, day_kwargs={"fat": 66},
    )
    assert "dish_overage_source" not in _by_key(_detect(meals_within, stats_window))

    # 2) Without a fat target, calories stay within target -> not asserted either.
    no_fat_target = {**TARGETS, "target_fat_g": None}
    meals_no_fat = _add_repeated_dish(
        _base_window()[3], stats_window, days,
        attrs={"protein_source": "processed_meat"}, day_kwargs={"fat": 85, "calories": 1900},
    )
    candidates = detect_patterns(
        meals=meals_no_fat, daily_stats=stats_window, excluded_days=set(), targets=no_fat_target,
        today=TODAY, first_meal_day=TODAY - timedelta(days=30), logged_days_count=14,
    )
    assert "dish_overage_source" not in _by_key(candidates)

    # 3) Overage is frequent both with and without the dish (no contrast) -> no blame.
    stats_all_over = _base_window()[2]
    for bucket in stats_all_over.values():
        bucket["fat_g"] = 85.0
    meals_mundane = _add_repeated_dish(
        _base_window()[3], stats_all_over, days,
        attrs={"protein_source": "processed_meat"}, day_kwargs={"fat": 85},
    )
    assert "dish_overage_source" not in _by_key(_detect(meals_mundane, stats_all_over))

    # 4) The dish is on the days, but its own fat cannot cover the excess:
    #    a light side dish must not take the blame for the rest of the day.
    stats_heavy = _base_window()[2]
    meals_toast = _add_repeated_dish(
        _base_window()[3], stats_heavy, days,
        dish="Тост", dish_key="тост", kcal=260, protein=10, fat=6, carbs=40,
        attrs={"whole_grain": True, "processed": False}, day_kwargs={"fat": 95},
    )
    assert "dish_overage_source" not in _by_key(_detect(meals_toast, stats_heavy))

    # 5) Dish eaten on every day leaves no "without" days to compare against.
    all_days = [window_end - timedelta(days=offset) for offset in range(14)]
    stats_daily = _base_window()[2]
    meals_daily = _add_repeated_dish(
        _base_window()[3], stats_daily, all_days,
        attrs={"protein_source": "processed_meat"}, day_kwargs={"fat": 85},
    )
    assert "dish_overage_source" not in _by_key(_detect(meals_daily, stats_daily))


def test_dish_overage_source_is_data_driven_for_any_product():
    """The same trigger fires for any repeated dish, with no product hard-coding."""
    _, window_end, daily_stats, meals = _base_window()
    days = [window_end - timedelta(days=offset) for offset in range(5)]
    # Salty crackers: no meat, no sauce, no milk - just repeated and over the fat target.
    meals = _add_repeated_dish(
        meals, daily_stats, days,
        dish="Сухарики с сыром", dish_key="сухарики", meal_type="snack", hour=16,
        kcal=320, protein=5, fat=22, carbs=28,
        attrs={"processed": True, "cooking": "baked"},
        day_kwargs={"fat": 80},
    )
    candidate = _by_key(_detect(meals, daily_stats)).get("dish_overage_source")
    assert candidate is not None
    evidence = candidate["evidence"]
    assert evidence["dish_name"] == "Сухарики с сыром"
    assert evidence["with_days"] == 5
    assert evidence["with_over_days"] == 5
    assert evidence["without_over_days"] == 0
    assert evidence["cover_days"] == 5
    assert evidence["profile"]["attributes"]["processed"] is True
    assert "profile" in evidence
    assert "swap" not in evidence
    joined = " ".join(build_evidence_lines(candidate))
    assert "Сухарики с сыром" in joined
    assert "майонез" not in joined.casefold()
    assert "колбас" not in joined.casefold()


def test_under_target_carbs_for_gain_goal():
    _, window_end, daily_stats, meals = _base_window()
    gain_targets = {
        "target_calories": 2800,
        "target_protein_g": 120,
        "target_fat_g": 90,
        "target_carbs_g": 350,
    }
    candidates = _by_key(
        detect_patterns(
            meals=meals,
            daily_stats=daily_stats,
            excluded_days=set(),
            targets=gain_targets,
            today=TODAY,
            first_meal_day=TODAY - timedelta(days=30),
            logged_days_count=14,
            goal="gain",
        )
    )
    assert "under_target_carbs" in candidates
    item = candidates["under_target_carbs"]
    assert item["kind"] == "corrective"
    evidence = item["evidence"]
    assert evidence["occurrences"] == 7
    assert evidence["days"] == 7
    assert evidence["window_days"] == 7
    assert evidence["target_calories"] == 2800
    assert evidence["avg_calories"] == 1900
    assert evidence["calorie_gap"] == 900
    assert evidence["under_calorie_days"] == 7
    assert evidence["target_carbs_g"] == 350
    assert evidence["avg_carbs_g"] == 200
    assert evidence["carbs_gap"] == 150
    assert evidence["under_carbs_days"] == 7
    assert evidence["target_protein_g"] == 120
    assert evidence["protein_hit_days"] == 7
    lines = " ".join(build_evidence_lines(item))
    assert "калории были ниже цели (2800 ккал) в 7 из 7 полных дней" in lines
    assert "в среднем 1900 ккал в день (не хватает 900 ккал)" in lines
    assert "Углеводы были ниже цели (350 г) в 7 из 7 полных дней" in lines
    assert "в среднем 200 г в день (не хватает 150 г)" in lines
    assert "Белок: в среднем 130 г при цели 120 г; цель достигнута в 7 из 7 дней." in lines
    text, swap_text = fallback_insight_text(item)
    assert "Для набора массы этого не хватает." in text
    assert swap_text.startswith("Как вариант — ")
    allowed = food_insights._allowed_numbers_for_candidate(item)
    validate_insight_result({"text": text, "swap_text": swap_text}, allowed)

    # Same data on a fat-loss goal is not a shortfall: being under target is
    # the whole point of a deficit, so the corrective must not fire.
    for goal in ("lose", None):
        no_goal = detect_patterns(
            meals=meals,
            daily_stats=daily_stats,
            excluded_days=set(),
            targets=TARGETS,
            today=TODAY,
            first_meal_day=TODAY - timedelta(days=30),
            logged_days_count=14,
            goal=goal,
        )
        assert "under_target_carbs" not in _by_key(no_goal)

    # Four days below target out of seven is not a repeated pattern yet.
    generous = {**gain_targets}
    for offset in range(3):
        daily_stats[window_end - timedelta(days=offset)] = _day_bucket(
            calories=3000, protein=140, fat=90, carbs=380
        )
    still_short = _by_key(
        detect_patterns(
            meals=meals,
            daily_stats=daily_stats,
            excluded_days=set(),
            targets=generous,
            today=TODAY,
            first_meal_day=TODAY - timedelta(days=30),
            logged_days_count=14,
            goal="gain",
        )
    )
    assert "under_target_carbs" not in still_short


def test_deep_fried_sugary_drinks_low_protein_dinner_and_fat_source():
    window_start, window_end, daily_stats, meals = _base_window()
    days = [window_end - timedelta(days=offset) for offset in range(5)]
    for day in days:
        meals.append(
            _meal_fact(day, hour=14, meal_type="lunch", kcal=650, protein=20, fat=35, carbs=50,
                       attrs={"cooking": "deep_fried"}, dish="Картофель фри", dish_key="картофель фри")
        )
        meals.append(
            _meal_fact(day, hour=17, meal_type="snack", kcal=180, protein=0, fat=0, carbs=45, sugar=20,
                       attrs={"added_sugar": "regular"}, dish="Кола", dish_key="кола", tags=["напиток"])
        )
        # Low-protein dinner replaces the normal one on 4 of these days.
        meals = [m for m in meals if not (m["day"] == day and m["meal_type"] == "dinner")]
        meals.append(
            _meal_fact(day, hour=20, meal_type="dinner", kcal=500, protein=8, fat=20, carbs=60,
                       dish="Овощной суп", dish_key="овощной суп")
        )
        daily_stats[day] = _day_bucket(calories=2100, protein=80, fat=95, carbs=230)

    candidates = _by_key(_detect(meals, daily_stats))
    assert "deep_fried_frequent" in candidates
    assert candidates["deep_fried_frequent"]["evidence"]["occurrences"] == 5
    assert candidates["deep_fried_frequent"]["evidence"]["avg_fat_g"] == 35
    assert "sugary_drinks" in candidates
    assert candidates["sugary_drinks"]["evidence"]["avg_sugar_g"] == 20
    assert "low_protein_dinner" in candidates
    assert candidates["low_protein_dinner"]["evidence"]["occurrences"] == 5
    assert "dish_overage_source" in candidates
    source = candidates["dish_overage_source"]
    assert source["evidence"]["dish_name"] == "Картофель фри"
    assert source["evidence"]["occurrences"] == 5
    assert source["evidence"]["with_over_days"] == 5
    assert source["evidence"]["without_over_days"] == 0
    assert source["evidence"]["cover_days"] == 5
    assert 0 < source["evidence"]["share_pct"] <= 100
    assert "swap" not in source["evidence"]
    assert source["evidence"]["profile"]["attributes"]["cooking"] == "deep_fried"
    # Late heavy meal pattern: dinner at 20:00 is not late; add 3 late meals.
    for day in days[:3]:
        meals.append(
            _meal_fact(day, hour=22, meal_type="snack", kcal=800, protein=10, fat=30, carbs=90,
                       dish="Пицца", dish_key="пицца")
        )
    late = _by_key(_detect(meals, daily_stats))
    assert "late_heavy_meal" in late
    assert late["late_heavy_meal"]["evidence"]["occurrences"] == 3


def test_no_hardcoded_products_or_swaps_in_detector_module():
    """Products and alternatives are reasoned about by the model, not mapped here."""
    source = Path(food_insights.__file__).read_text(encoding="utf-8").casefold()
    for hardcoded in ("майонез", "колбас", "индейк", "цельнозерн", "йогурт", "горчиц", "аэрогрил"):
        assert hardcoded not in source, hardcoded
    assert not hasattr(food_insights, "_fat_source_swap")
    assert not hasattr(food_insights, "format_swap_line")

    meals = [
        _meal_fact(
            TODAY, meal_type="breakfast", kcal=430, protein=14, fat=28, carbs=35,
            sugar=4, attrs={
                "protein_source": "processed_meat",
                "sauce": "mayonnaise",
                "hidden_fat": "mayonnaise",
                "processed": True,
            }, dish="Бутерброд с колбасой и майонезом", tags=["завтрак", "бутерброд"],
        )
    ]
    profile = food_insights._meal_profile(meals)
    assert profile["calories"] == 430
    assert profile["fat_g"] == 28
    assert profile["fat_share_pct"] == 59
    assert profile["sugar_g"] == 4
    assert profile["attributes"]["sauce"] == "mayonnaise"
    assert profile["attributes"]["processed"] is True
    assert profile["tags"] == ["завтрак", "бутерброд"]


def test_low_protein_dinner_counts_whole_evening_dinners_on_separate_days():
    window_start, window_end, daily_stats, meals = _base_window()
    dinner_days = [window_end - timedelta(days=offset) for offset in range(4)]
    for day in dinner_days:
        meals = [m for m in meals if not (m["day"] == day and m["meal_type"] == "dinner")]

    # Four slices logged on one evening are one dinner: 4 x 18 g = 72 g protein.
    same_day = dinner_days[0]
    for _ in range(4):
        meals.append(
            _meal_fact(same_day, hour=22, meal_type="dinner", kcal=480, protein=18,
                       dish="Кусок мясной пиццы", dish_key="пицца")
        )
    assert "low_protein_dinner" not in _by_key(_detect(meals, daily_stats))

    # Even a genuinely small dinner on a single evening is not a repeating pattern.
    meals = [m for m in meals if not (m["day"] == same_day and m["meal_type"] == "dinner")]
    for _ in range(4):
        meals.append(
            _meal_fact(same_day, hour=22, meal_type="dinner", kcal=300, protein=5,
                       dish="Овощной суп", dish_key="суп")
        )
    assert "low_protein_dinner" not in _by_key(_detect(meals, daily_stats))

    # Four separate evenings with a <20 g dinner add up to a pattern (one per day).
    meals = [m for m in meals if not (m["day"] == same_day and m["meal_type"] == "dinner")]
    for day in dinner_days:
        meals.append(
            _meal_fact(day, hour=20, meal_type="dinner", kcal=300, protein=8,
                       dish="Овощной суп", dish_key="суп")
        )
    candidates = _by_key(_detect(meals, daily_stats))
    item = candidates["low_protein_dinner"]
    assert item["evidence"]["occurrences"] == 4
    assert item["evidence"]["days"] == 4
    assert item["evidence"]["avg_protein_g"] == 8
    lines = " ".join(build_evidence_lines(item))
    assert "4 ужина с белком меньше 20 г" in lines
    assert "4 ужинов" not in lines
    assert "1 днях" not in lines


def test_sugary_drinks_and_late_meals_require_multiple_days():
    window_start, window_end, daily_stats, meals = _base_window()
    day = window_end
    for _ in range(4):
        meals.append(
            _meal_fact(day, hour=15, meal_type="snack", kcal=180, protein=0, fat=0, carbs=45,
                       sugar=20, attrs={"added_sugar": "regular"}, dish="Кола",
                       dish_key="кола", tags=["напиток"])
        )
    for hour in (21, 22, 23):
        meals.append(
            _meal_fact(day, hour=hour, meal_type="snack", kcal=800, protein=10, fat=30, carbs=90,
                       dish="Пицца", dish_key="пицца")
        )
    candidates = _by_key(_detect(meals, daily_stats))
    assert "sugary_drinks" not in candidates
    assert "late_heavy_meal" not in candidates

    # The same repeats spread over three different days are a habit.
    for offset in (1, 2):
        other = window_end - timedelta(days=offset)
        meals.append(
            _meal_fact(other, hour=15, meal_type="snack", kcal=180, protein=0, fat=0, carbs=45,
                       sugar=20, attrs={"added_sugar": "regular"}, dish="Кола",
                       dish_key="кола", tags=["напиток"])
        )
        meals.append(
            _meal_fact(other, hour=22, meal_type="snack", kcal=800, protein=10, fat=30, carbs=90,
                       dish="Пицца", dish_key="пицца")
        )
    candidates = _by_key(_detect(meals, daily_stats))
    assert candidates["sugary_drinks"]["evidence"]["occurrences"] == 6
    assert candidates["sugary_drinks"]["evidence"]["days"] == 3
    sugary_lines = " ".join(build_evidence_lines(candidates["sugary_drinks"]))
    assert "6 сладких напитков в 3 днях" in sugary_lines
    assert candidates["late_heavy_meal"]["evidence"]["days"] == 3
    late_lines = " ".join(build_evidence_lines(candidates["late_heavy_meal"]))
    assert "5 поздних приёмов пищи" in late_lines


def test_insufficient_history_returns_no_patterns():
    window_start, window_end, daily_stats, meals = _base_window()
    # Only 3 meals on one day in the window: no pattern reaches its threshold
    window_end = TODAY - timedelta(days=1)
    tiny_stats = {window_end: _day_bucket(meals=3, calories=1200)}
    assert _detect(meals[:3], tiny_stats, logged_days_count=1) == []
    # No meals at all
    assert _detect([], {}, logged_days_count=0) == []


def test_fallback_texts_are_safe_and_contain_no_forbidden_phrases():
    window_start, window_end, daily_stats, meals = _base_window()
    days = [window_end - timedelta(days=offset) for offset in range(6)]
    for day in days:
        meals = [m for m in meals if not (m["day"] == day and m["meal_type"] == "breakfast")]
        meals.append(
            _meal_fact(day, hour=9, meal_type="breakfast", kcal=430, protein=14, fat=28, carbs=35,
                       attrs={"protein_source": "processed_meat"}, dish="Бутерброд с колбасой")
        )
        daily_stats[day] = _day_bucket(fat=85, protein=110)
    candidates = _detect(meals, daily_stats)
    for candidate in candidates:
        text, swap = fallback_insight_text(candidate)
        assert text, candidate["pattern_key"]
        combined = f"{text} {swap or ''}".casefold()
        for phrase in FORBIDDEN_PHRASES:
            assert phrase not in combined
        assert "😀" not in combined
        # Praise / corrective text never praises undereating
        assert "дефицит" not in combined or candidate["kind"] == "corrective" or "цел" in combined


def test_all_fallback_templates_follow_fact_meaning_action_structure():
    profile_overage = {
        "calories": 430, "protein_g": 14, "fat_g": 28, "carbs_g": 35,
        "fat_share_pct": 59, "attributes": {"processed": True, "sauce": "mayonnaise"},
        "meal_types": ["breakfast"], "tags": ["завтрак"],
    }
    cases = [
        ("dinner_lean_protein_veg", "positive", {
            "occurrences": 4, "days": 4, "window_days": 14,
            "avg_protein_g": 34, "avg_calories": 510, "dish_name": "Курица с гречкой",
        }),
        ("protein_target_days", "positive", {
            "occurrences": 5, "days": 6, "window_days": 7, "target_protein_g": 120,
        }),
        ("fiber_breakfast", "positive", {
            "occurrences": 3, "days": 3, "window_days": 14, "dish_name": "Овсянка",
        }),
        ("whole_foods_week", "positive", {
            "occurrences": 6, "days": 4, "window_days": 14,
            "total_meals": 8, "share_pct": 75, "evaluated_days": 4, "balanced_days": 3,
        }),
        ("logging_streak", "positive", {
            "occurrences": 6, "days": 6, "window_days": 14,
        }),
        ("dish_overage_source", "corrective", {
            "occurrences": 5, "days": 5, "window_days": 14, "meals_count": 5,
            "dish_name": "Бутерброд с колбасой и майонезом",
            "dimension": "fat", "target_value": 70,
            "with_days": 5, "with_over_days": 5,
            "without_days": 8, "without_over_days": 0, "cover_days": 5,
            "share_pct": 32, "with_avg_value": 85, "without_avg_value": 65,
            "profile": profile_overage,
        }),
        ("under_target_carbs", "corrective", {
            "occurrences": 7, "days": 7, "window_days": 7,
            "target_calories": 2800, "avg_calories": 2150, "calorie_gap": 650,
            "under_calorie_days": 7, "target_carbs_g": 350, "avg_carbs_g": 195,
            "carbs_gap": 155, "under_carbs_days": 7, "avg_protein_g": 146,
            "target_protein_g": 140, "protein_hit_days": 7,
        }),
        ("deep_fried_frequent", "corrective", {
            "occurrences": 5, "days": 4, "window_days": 14,
            "avg_calories": 620, "avg_fat_g": 35, "dish_name": "Котлета по-киевски",
        }),
        ("sugary_drinks", "corrective", {
            "occurrences": 6, "days": 4, "window_days": 14,
            "avg_sugar_g": 20, "dish_name": "Кола",
        }),
        ("low_protein_dinner", "corrective", {
            "occurrences": 4, "days": 4, "window_days": 14,
            "avg_protein_g": 11, "dish_name": "Овощной суп",
        }),
        ("late_heavy_meal", "corrective", {
            "occurrences": 5, "days": 3, "window_days": 14,
            "avg_calories": 850, "dish_name": "Пицца",
        }),
    ]
    assert len({key for key, _, _ in cases}) == 11
    for key, kind, evidence in cases:
        candidate = {"pattern_key": key, "kind": kind, "evidence": evidence}
        text, swap_text = fallback_insight_text(candidate)
        assert text and text.endswith((".", "!", "?")), key
        assert 1 <= count_sentences(text) <= 2, (key, text)
        assert len(text.split()) <= 40, (key, len(text.split()), text)
        assert "случайность" not in text.casefold(), key
        if kind == "corrective":
            assert swap_text and swap_text.endswith("."), key
            assert swap_text.startswith("Как вариант — "), (key, swap_text)
            assert len(swap_text.split()) <= 25, (key, swap_text)
            # Fallback advice is generic, never a hard-coded product list.
            for product in ("индейк", "цельнозерн", "йогурт", "горчиц", "колбас", "майонез", "аэрогрил"):
                assert product not in swap_text.casefold(), (key, swap_text)
        else:
            assert swap_text is None, key
        allowed = food_insights._allowed_numbers_for_candidate(candidate)
        validate_insight_result({"text": text, "swap_text": swap_text or ""}, allowed)


def test_validate_insight_result_blocks_invented_numbers_and_forbidden_phrases():
    candidate = {
        "pattern_key": "dish_overage_source",
        "kind": "corrective",
        "evidence": {
            "occurrences": 5, "days": 5, "window_days": 14, "meals_count": 5,
            "dish_name": "Бутерброд с колбасой и майонезом",
            "dimension": "fat", "target_value": 70,
            "with_days": 5, "with_over_days": 5,
            "without_days": 8, "without_over_days": 0, "cover_days": 5,
            "share_pct": 32, "with_avg_value": 85, "without_avg_value": 65,
            "profile": {"calories": 430, "fat_g": 28, "protein_g": 14, "carbs_g": 35},
        },
    }
    allowed = food_insights._allowed_numbers_for_candidate(candidate)
    ok = validate_insight_result(
        {"text": "За 14 дней блюдо было в 5 полных днях: жиры выше нормы в 5 из 5 дней "
                 "(в среднем 85 г), а в дни без него превышений не было. "
                 "Это мешает удерживать цель.",
         "swap_text": "Можно попробовать похожий вариант с меньшим количеством жира."},
        allowed,
    )
    assert ok["text"].startswith("За 14 дней")
    assert "похожий вариант" in ok["swap_text"]

    with pytest.raises(ValueError):
        validate_insight_result({"text": "Ты съедаешь лишние 900 ккал в день."}, allowed)
    with pytest.raises(ValueError):
        validate_insight_result({"text": "Ты ленишься завтракать нормально."}, allowed)
    with pytest.raises(ValueError):
        validate_insight_result(
            {"text": "Один такой завтрак — это просто случайность."}, allowed
        )
    # Promises that the app/user will replace the meal are rejected too.
    with pytest.raises(ValueError):
        validate_insight_result(
            {"text": "За 14 дней блюдо было в 5 полных днях.",
             "swap_text": "Хочешь, заменим на индейку?"},
            allowed,
        )
    with pytest.raises(ValueError):
        validate_insight_result(
            {"text": "За 14 дней блюдо было в 5 полных днях.",
             "swap_text": "Попробуем заменить на индейку?"},
            allowed,
        )
    # A model answer cut off mid-word/without terminal punctuation is rejected
    # so the cascade tries another model instead of showing a broken phrase.
    with pytest.raises(ValueError):
        validate_insight_result(
            {"text": "За 14 дней было 5 дней с этим блюдом, такими как овощи или зла"},
            allowed,
        )
    with pytest.raises(ValueError):
        validate_insight_result(
            {"text": "За 14 дней блюдо было в 5 полных днях.",
             "swap_text": "Можно попробовать вариант с"},
            allowed,
        )
    with pytest.raises(ValueError):
        validate_insight_result(
            {"text": " ".join(["слово"] * 41) + "."}, allowed
        )
    with pytest.raises(ValueError):
        validate_insight_result(
            {"text": "За 14 дней было 5 дней с этим блюдом.",
             "swap_text": " ".join(["слово"] * 26) + "."},
            allowed,
        )
    with pytest.raises(ValueError):
        validate_insight_result({"text": ""}, allowed)
    with pytest.raises(ValueError):
        validate_insight_result("not json", allowed)


def _candidate(key="dish_overage_source", kind="corrective", impact=30.0):
    return {"pattern_key": key, "kind": kind, "impact": impact, "evidence": {"window_days": 14}}


def _insight(pattern_key="dish_overage_source", kind="corrective", status="shown",
             age_days=1.0, resolved_days_ago=None, cooldown_days=None, shown_count=1):
    created = NOW - timedelta(days=age_days)
    return NutritionHabitInsight(
        id=1,
        user_id=1,
        pattern_key=pattern_key,
        kind=kind,
        status=status,
        created_at=created,
        resolved_at=(NOW - timedelta(days=resolved_days_ago)) if resolved_days_ago is not None else None,
        cooldown_until=(NOW + timedelta(days=cooldown_days)) if cooldown_days is not None else None,
        shown_count=shown_count,
    )


def test_select_candidate_respects_cooldowns_and_limits():
    candidates = [
        _candidate("dish_overage_source", "corrective", 30.0),
        _candidate("dinner_lean_protein_veg", "positive", 15.0),
    ]
    # No history -> best corrective wins
    chosen = select_candidate(candidates, [], NOW)
    assert chosen["pattern_key"] == "dish_overage_source"

    # One insight already created today blocks everything else today
    today_insight = _insight("logging_streak", "positive", status="shown", age_days=0.1)
    assert select_candidate(candidates, [today_insight], NOW) is None

    # Corrective shown 3 days ago blocks correctives; a positive may be chosen
    recent_corrective = _insight("deep_fried_frequent", "corrective", status="acted", age_days=3.0, resolved_days_ago=3.0)
    chosen = select_candidate(candidates, [recent_corrective], NOW)
    assert chosen["pattern_key"] == "dinner_lean_protein_veg"

    # ...and two positives in a week block positives too
    positives = [
        _insight("fiber_breakfast", "positive", status="dismissed", age_days=2.0, resolved_days_ago=2.0),
        _insight("protein_target_days", "positive", status="acted", age_days=4.0, resolved_days_ago=4.0),
    ]
    assert select_candidate(candidates, [recent_corrective, *positives], NOW) is None

    # Same pattern still under 14-day cooldown after resolution -> blocked
    same_pattern = _insight("dish_overage_source", "corrective", status="snoozed", age_days=5.0, resolved_days_ago=1.0, cooldown_days=10)
    chosen = select_candidate([_candidate("dish_overage_source", "corrective", 30.0)], [same_pattern], NOW)
    assert chosen is None

    # Dismissed cooldown (90 days) still blocks after snooze window would have passed
    dismissed = _insight("dish_overage_source", "corrective", status="dismissed", age_days=20.0, resolved_days_ago=20.0)
    assert select_candidate([_candidate("dish_overage_source", "corrective", 30.0)], [dismissed], NOW) is None
    old_dismissed = _insight("dish_overage_source", "corrective", status="dismissed", age_days=100.0, resolved_days_ago=100.0)
    assert select_candidate([_candidate("dish_overage_source", "corrective", 30.0)], [old_dismissed], NOW) is not None

    # Active insight of another pattern does not block selection by itself
    active_other = _insight("low_protein_dinner", "corrective", status="shown", age_days=2.0)
    assert select_candidate([_candidate("logging_streak", "positive", 9.0)], [active_other], NOW) is not None


def test_estimate_next_insight_date_accounts_for_daily_and_weekly_caps():
    # An answered insight created today blocks a new one until the next UTC day.
    answered_today = _insight("logging_streak", "positive", status="acted", age_days=0.1, resolved_days_ago=0.05)
    assert estimate_next_insight_date([answered_today], now=NOW, tz_offset_minutes=0) == date(2026, 12, 28)
    # ...and an active insight means nothing is scheduled at all.
    active = _insight("logging_streak", "positive", status="shown", age_days=0.1)
    assert estimate_next_insight_date([active], now=NOW, tz_offset_minutes=0) is None
    # Only a corrective cooldown is active: a positive may arrive right away.
    older_corrective = _insight("deep_fried_frequent", "corrective", status="acted", age_days=3.0, resolved_days_ago=3.0)
    assert estimate_next_insight_date([older_corrective], now=NOW, tz_offset_minutes=0) == NOW.date()
    # Both kinds capped: the earliest is when the positive cap frees (3 days).
    positives = [
        _insight("fiber_breakfast", "positive", status="dismissed", age_days=2.0, resolved_days_ago=2.0),
        _insight("protein_target_days", "positive", status="acted", age_days=4.0, resolved_days_ago=4.0),
    ]
    assert estimate_next_insight_date(
        [older_corrective, *positives], now=NOW, tz_offset_minutes=0
    ) == date(2026, 12, 30)


def test_latest_resolved_insight_prefers_the_most_recently_answered():
    newest = _insight("fiber_breakfast", "positive", status="acted", age_days=3.0, resolved_days_ago=0.5)
    newest.id = 2
    older = _insight("deep_fried_frequent", "corrective", status="snoozed", age_days=2.0, resolved_days_ago=1.5)
    older.id = 3
    active = _insight("logging_streak", "positive", status="shown", age_days=0.1)
    assert latest_resolved_insight([active, older, newest]).id == 2
    assert latest_resolved_insight([active]) is None


def _user(db_session, **kwargs):
    user = User(
        email=f"test_insight_{uuid.uuid4().hex[:8]}@example.com",
        hashed_password="x",
        is_active=True,
        is_verified=True,
        goal="lose",
        target_calories=2000,
        target_protein_g=120,
        target_fat_g=70,
        target_carbs_g=220,
        **kwargs,
    )
    db_session.add(user)
    return user


def _meal_row(user_id, day, hour, meal_type, calories, protein, fat, carbs, attrs, dish="Блюдо"):
    eaten = datetime(day.year, day.month, day.day, hour, 0, tzinfo=timezone.utc)
    return Meal(
        user_id=user_id,
        eaten_at=eaten,
        calories=calories,
        protein_g=protein,
        fat_g=fat,
        carbs_g=carbs,
        dish_name=dish,
        dish_key=dish.lower()[:40],
        dish_attributes_json=json.dumps({"model": attrs, "confirmed": {}}),
        tags="[]",
        status=MealStatus.COMPLETED,
    )


async def _seed_bad_breakfasts(db_session, user, days_with_pattern=6, total_days=14):
    window_end = TODAY - timedelta(days=1)
    for offset in range(total_days):
        day = window_end - timedelta(days=offset)
        if offset < days_with_pattern:
            db_session.add(
                _meal_row(
                    user.id, day, 9, "breakfast", 430, 14, 28, 35,
                    {"protein_source": "processed_meat", "hidden_fat": "mayonnaise", "processed": True},
                    dish="Бутерброд с колбасой и майонезом",
                )
            )
            db_session.add(_meal_row(user.id, day, 13, "lunch", 600, 35, 25, 55,
                                     {"protein_source": "poultry", "vegetables": True}, dish="Курица с рисом"))
            db_session.add(_meal_row(user.id, day, 19, "dinner", 650, 30, 27, 55,
                                     {"protein_source": "poultry", "vegetables": True}, dish="Ужин"))
        else:
            db_session.add(_meal_row(user.id, day, 9, "breakfast", 350, 15, 8, 50,
                                     {"whole_grain": True, "protein_source": "dairy", "processed": False}, dish="Овсянка"))
            db_session.add(_meal_row(user.id, day, 13, "lunch", 600, 45, 20, 60,
                                     {"protein_source": "poultry", "vegetables": True}, dish="Курица с рисом"))
            db_session.add(_meal_row(user.id, day, 19, "dinner", 700, 50, 25, 65,
                                     {"protein_source": "poultry", "vegetables": True, "processed": False}, dish="Курица с гречкой"))
    await db_session.flush()


@pytest.mark.asyncio
async def test_insight_lifecycle_refresh_serve_react(db_session, monkeypatch):
    user = _user(db_session)
    await db_session.flush()
    await _seed_bad_breakfasts(db_session, user)
    await db_session.commit()

    async def fake_generate(candidate, _user_obj):
        evidence = candidate["evidence"]
        if candidate["kind"] == "positive":
            return (
                f"Хорошая привычка: {evidence.get('occurrences')} повторов за {evidence.get('window_days', 14)} дней.",
                None,
                "habit-insight-2026-12-27.1",
            )
        return (
            (
                f"За 14 дней блюдо было в {evidence['with_days']} полных днях: жиры выше нормы "
                f"в {evidence['with_over_days']} из {evidence['with_days']} дней, а без него превышений "
                f"не было (0 из {evidence['without_days']})."
            ),
            "Можно попробовать похожий вариант с меньшим количеством жира.",
            "habit-insight-2026-12-27.3",
        )

    monkeypatch.setattr(food_insights, "generate_insight_text", fake_generate)

    insight = await refresh_user_insights(
        db_session, user.id, today=TODAY, tz_offset_minutes=0, now=NOW
    )
    assert insight is not None
    assert insight.pattern_key == "dish_overage_source"
    assert insight.kind == "corrective"
    assert insight.status == "new"
    assert "6 полных днях" in insight.text
    serialized_evidence = serialize_insight(insight)["evidence"]
    assert serialized_evidence["with_over_days"] == 6
    assert serialized_evidence["without_over_days"] == 0
    assert serialized_evidence["profile"]["fat_g"] == 28
    assert "swap" not in serialized_evidence
    assert "_last_shown_on" not in serialized_evidence

    # Second refresh on the same day returns the same active insight, no duplicate
    again = await refresh_user_insights(
        db_session, user.id, today=TODAY, tz_offset_minutes=0, now=NOW
    )
    assert again.id == insight.id
    rows = (
        await db_session.execute(
            select(NutritionHabitInsight).where(NutritionHabitInsight.user_id == user.id)
        )
    ).scalars().all()
    assert len(rows) == 1

    # First serving marks it shown with a 14-day cooldown
    served = await serve_active_insight(db_session, user.id, now=NOW)
    assert served is not None
    assert served.status == "shown"
    assert served.shown_count == 1
    assert served.cooldown_until is not None

    # Same-day reload does not bump shown_count
    served_again = await serve_active_insight(db_session, user.id, now=NOW + timedelta(hours=2))
    assert served_again.shown_count == 1

    # Reaction "acted" resolves it and sets a 30-day cooldown
    reacted = await react_to_insight(db_session, user.id, insight.id, "acted", now=NOW + timedelta(hours=3))
    assert reacted.status == "acted"
    assert reacted.resolved_at is not None
    with pytest.raises(ValueError):
        await react_to_insight(db_session, user.id, insight.id, "dismissed", now=NOW)
    with pytest.raises(LookupError):
        await react_to_insight(db_session, user.id + 999, insight.id, "acted", now=NOW)

    # Right after acting, the same pattern is blocked for 30 days; another
    # (e.g. a positive) insight may be produced instead.
    next_insight = await refresh_user_insights(
        db_session, user.id, today=TODAY, tz_offset_minutes=0, now=NOW + timedelta(days=1)
    )
    assert next_insight is None or next_insight.pattern_key != "dish_overage_source"


@pytest.mark.asyncio
async def test_second_ignored_showing_delivers_once_then_expires(db_session, monkeypatch):
    user = _user(db_session)
    await db_session.flush()
    await _seed_bad_breakfasts(db_session, user)
    await db_session.commit()

    async def fake_generate(candidate, _user_obj):
        return "Текст инсайта про завтрак.", None, None

    monkeypatch.setattr(food_insights, "generate_insight_text", fake_generate)
    insight = await refresh_user_insights(
        db_session, user.id, today=TODAY, tz_offset_minutes=0, now=NOW
    )
    assert insight is not None
    await serve_active_insight(db_session, user.id, now=NOW)  # first show
    next_day = NOW + timedelta(days=1)
    second = await serve_active_insight(db_session, user.id, now=next_day)
    assert second is not None
    assert second.shown_count == 2
    assert second.status == "expired"
    # After expiry nothing is active, and the pattern stays blocked for 30 days
    assert await serve_active_insight(db_session, user.id, now=next_day + timedelta(hours=1)) is None
    next_insight = await refresh_user_insights(
        db_session, user.id, today=TODAY + timedelta(days=1), tz_offset_minutes=0,
        now=next_day + timedelta(days=1),
    )
    assert next_insight is None or next_insight.pattern_key != "dish_overage_source"


@pytest.mark.asyncio
async def test_positive_praise_for_healthy_dinner(db_session, monkeypatch):
    user = _user(db_session)
    await db_session.flush()
    window_end = TODAY - timedelta(days=1)
    # Healthy pattern only: no corrective triggers (no fat overage, protein hit).
    for offset in range(14):
        day = window_end - timedelta(days=offset)
        db_session.add(_meal_row(user.id, day, 9, "breakfast", 350, 15, 8, 50,
                                 {"whole_grain": True, "protein_source": "dairy", "processed": False}, dish="Овсянка с ягодами"))
        db_session.add(_meal_row(user.id, day, 13, "lunch", 600, 45, 20, 60,
                                 {"protein_source": "poultry", "vegetables": True}, dish="Курица с рисом"))
        db_session.add(_meal_row(user.id, day, 19, "dinner", 620, 48, 18, 55,
                                 {"protein_source": "poultry", "vegetables": True, "processed": False},
                                 dish="Курица на пару с гречкой и салатом"))
    await db_session.commit()

    async def fake_generate(candidate, _user_obj):
        return "Отличная привычка: 14 ужинов с белком и овощами.", "", None

    monkeypatch.setattr(food_insights, "generate_insight_text", fake_generate)
    insight = await refresh_user_insights(
        db_session, user.id, today=TODAY, tz_offset_minutes=0, now=NOW
    )
    assert insight is not None
    assert insight.kind == "positive"
    assert insight.pattern_key in {"dinner_lean_protein_veg", "protein_target_days", "fiber_breakfast", "whole_foods_week", "logging_streak"}
