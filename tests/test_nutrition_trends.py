"""The nutritionist has to see the goal, the rest of the day and the trend.

A dish is judged against three things: the user's goal, what has already been
eaten today (plus this dish) and the average of the previous week and month.
These tests pin both halves: the prompt states that comparison, and the server
computes the averages from SQL, excluding the day under review.
"""

from datetime import date, datetime, timezone

import pytest

from app.models import Meal, MealStatus
from app.prompts.nutrition import build_daily_summary_prompt, build_dish_prompt
from app.services.nutrition import load_nutrition_trends

TARGET_DATE = date(2026, 12, 13)


def _meal(user_id, day, *, calories, protein_g, fat_g, carbs_g, status=MealStatus.COMPLETED):
    return Meal(
        user_id=user_id,
        dish_name="Тест",
        calories=calories,
        protein_g=protein_g,
        fat_g=fat_g,
        carbs_g=carbs_g,
        eaten_at=datetime(day.year, day.month, day.day, 12, 0, tzinfo=timezone.utc),
        status=status,
    )


async def _seed(db_session, user):
    user.target_calories = 2200
    user.target_protein_g = 120
    user.target_fat_g = 80
    user.target_carbs_g = 200
    db_session.add_all(
        [
            # Inside the week: fat is over on one day, carbs and protein on the other.
            _meal(user.id, date(2026, 12, 12), calories=2000, protein_g=100, fat_g=100, carbs_g=200),
            _meal(user.id, date(2026, 12, 11), calories=1800, protein_g=90, fat_g=70, carbs_g=210),
            # Only in the month: the 7-day window must not see it.
            _meal(user.id, date(2026, 12, 5), calories=2500, protein_g=130, fat_g=120, carbs_g=250),
            # The day under review and a pending meal must never join the baseline.
            _meal(user.id, TARGET_DATE, calories=3000, protein_g=200, fat_g=150, carbs_g=400),
            _meal(user.id, date(2026, 12, 12), calories=9000, protein_g=900, fat_g=900,
                  carbs_g=900, status=MealStatus.PENDING),
        ]
    )
    await db_session.flush()


@pytest.mark.asyncio
async def test_trends_average_the_previous_week_and_month(db_session, normal_user):
    await _seed(db_session, normal_user)

    trends = await load_nutrition_trends(db_session, normal_user.id, TARGET_DATE, 0)

    week = trends["windows"][7]
    assert week["days_with_meals"] == 2
    assert week["avg_calories"] == 1900
    assert week["avg_protein_g"] == 95
    assert week["avg_fat_g"] == 85
    assert week["avg_carbs_g"] == 205
    assert week["days_over_fat"] == 1
    assert week["days_over_calories"] == 0
    assert week["days_over_carbs"] == 1
    assert week["days_under_protein"] == 2

    month = trends["windows"][30]
    assert month["days_with_meals"] == 3
    assert month["avg_calories"] == 2100
    assert month["avg_fat_g"] == 97
    assert month["days_over_fat"] == 2
    assert month["days_over_calories"] == 1


@pytest.mark.asyncio
async def test_trends_are_empty_without_history(db_session, normal_user):
    user = normal_user
    user.target_calories = 2200
    user.target_fat_g = 80
    db_session.add(
        _meal(user.id, TARGET_DATE, calories=3000, protein_g=200, fat_g=150, carbs_g=400)
    )
    await db_session.flush()

    assert await load_nutrition_trends(db_session, user.id, TARGET_DATE, 0) == {}


def test_dish_prompt_compares_with_the_goal_and_the_rest_of_the_day():
    prompt = build_dish_prompt(
        user_goal="lose",
        targets={"target_calories": 2200, "target_protein_g": 120,
                 "target_fat_g": 80, "target_carbs_g": 200},
        current_balance={"calories": 1800, "protein_g": 90, "fat_g": 100, "carbs_g": 150},
    )

    assert "14. ЦЕЛЬ И ОСТАТОК ДНЯ" in prompt
    assert "Сложи уже съеденное с этим блюдом" in prompt
    # Fat is an overrun like any other macro now, not only sugar/sodium/calories.
    assert "калории, жиры или углеводы выше нормы" in prompt
    assert '"пойдёт" при превышении запрещены' in prompt
    # The goal is present and rule 14 makes it part of the judgement.
    assert "дефицит калорий (похудение)" in prompt
    assert "15. СИСТЕМНОСТЬ" in prompt


def test_dish_prompt_renders_the_trend_context():
    prompt = build_dish_prompt(
        trends={
            "windows": {
                7: {
                    "days": 7,
                    "days_with_meals": 5,
                    "avg_calories": 2400,
                    "avg_protein_g": 132,
                    "avg_fat_g": 101,
                    "avg_carbs_g": 240,
                    "days_over_fat": 4,
                    "days_over_calories": 3,
                    "days_over_carbs": 0,
                    "days_under_protein": 2,
                }
            }
        }
    )

    assert "Средние за предыдущие 7 дней (дней с приёмами: 5)" in prompt
    assert "жиры 101 г" in prompt
    assert "жиры - 4" in prompt
    assert "недобор белка - 2" in prompt
    # Numbers are context for the internal check, not prose to copy.
    assert "НОЛЬ ЦИФР МАКРОСОВ" in prompt


def test_dish_prompt_without_trends_has_no_trend_block():
    prompt = build_dish_prompt()
    assert "Тренд питания по прошлым дням" not in prompt


def test_daily_summary_prompt_renders_the_trend_and_rule():
    prompt = build_daily_summary_prompt(
        user_goal="lose",
        targets_line="",
        totals_line="",
        meals_line="",
        trends={
            "windows": {
                7: {
                    "days": 7,
                    "days_with_meals": 4,
                    "avg_calories": 2300,
                    "avg_protein_g": 120,
                    "avg_fat_g": 95,
                    "avg_carbs_g": 250,
                    "days_over_fat": 3,
                    "days_over_calories": 2,
                    "days_over_carbs": 0,
                    "days_under_protein": 1,
                },
                30: {
                    "days": 30,
                    "days_with_meals": 18,
                    "avg_calories": 2100,
                    "avg_protein_g": 125,
                    "avg_fat_g": 88,
                    "avg_carbs_g": 240,
                    "days_over_fat": 8,
                    "days_over_calories": 3,
                    "days_over_carbs": 1,
                    "days_under_protein": 5,
                },
            }
        },
    )

    assert "10. ТРЕНД" in prompt
    assert "Средние за предыдущие 7 дней" in prompt
    assert "Средние за предыдущие 30 дней" in prompt
    assert "жиры выше нормы не первый день" in prompt
    assert '"пойдёт", если хотя бы один макрос выше нормы' in prompt
