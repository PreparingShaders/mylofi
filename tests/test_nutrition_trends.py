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
from app.services.nutrition import (
    get_daily_nutrition_summary,
    get_meals_for_date,
    get_period_nutrition_summary,
    load_nutrition_trends,
)

TARGET_DATE = date(2026, 12, 13)


def _meal(
    user_id,
    day,
    *,
    calories,
    protein_g,
    fat_g,
    carbs_g,
    fiber_g=0,
    sugar_g=0,
    sodium_mg=0,
    status=MealStatus.COMPLETED,
):
    return Meal(
        user_id=user_id,
        dish_name="Тест",
        calories=calories,
        protein_g=protein_g,
        fat_g=fat_g,
        carbs_g=carbs_g,
        fiber_g=fiber_g,
        sugar_g=sugar_g,
        sodium_mg=sodium_mg,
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
    assert "avg_fiber_g" in week
    assert "avg_sugar_g" in week
    assert "avg_sodium_mg" in week
    assert "days_over_sugar" in week
    assert "days_over_sodium" in week
    assert "days_under_fiber" in week
    assert week["days_over_fat"] == 1
    assert week["days_over_calories"] == 0
    assert week["days_over_carbs"] == 1
    assert week["days_under_protein"] == 2

    # The 14-day window adds the third active day (5 Dec) without touching the
    # shorter week that classifies today's overrun as repeated or first-time.
    fortnight = trends["windows"][14]
    assert fortnight["days_with_meals"] == 3
    assert fortnight["avg_calories"] == 2100
    assert fortnight["avg_fat_g"] == 97
    assert fortnight["days_over_fat"] == 2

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


def test_dish_prompt_passes_remaining_targets_and_todays_meals():
    prompt = build_dish_prompt(
        user_goal="lose",
        targets={
            "target_calories": 2000,
            "target_protein_g": 150,
            "target_fat_g": 80,
            "target_carbs_g": 200,
            "target_fiber_g": 28,
            "target_sugar_g": 22,
            "target_sodium_mg": 2000,
        },
        current_balance={
            "calories": 1800,
            "protein_g": 100,
            "fat_g": 70,
            "carbs_g": 150,
            "fiber_g": 12,
            "sugar_g": 10,
            "sodium_mg": 1500,
        },
        today_meals=[
            {
                "time": "08:30",
                "dish_name": "Овсянка с ягодами",
                "calories": 350,
                "protein_g": 12,
                "fat_g": 6,
                "carbs_g": 58,
            },
            {
                "time": "13:10",
                "dish_name": "Куриная грудка с рисом",
                "calories": 520,
                "protein_g": 45,
                "fat_g": 12,
                "carbs_g": 60,
            },
        ],
    )

    assert "Остаток до дневных норм перед этим приёмом" in prompt
    assert "жиры 10 г" in prompt
    assert "калории 200 ккал" in prompt
    assert "Сегодня уже съедено до этого блюда" in prompt
    assert "- 08:30: Овсянка с ягодами (350 ккал, белки 12 г, жиры 6 г, углеводы 58 г)" in prompt
    assert "- 13:10: Куриная грудка с рисом" in prompt
    assert "18. СЕГОДНЯШНИЙ РАЦИОН И РЕШЕНИЕ О ПРИЁМЕ ПИЩИ" in prompt
    assert "Не пиши «запас почти закончился», «почти лимит» или «близко к норме»" in prompt
    # The context is internal: the no-macro-digits rule stays in force.
    assert "НОЛЬ ЦИФР МАКРОСОВ" in prompt


def test_dish_prompt_limits_todays_meal_list_and_keeps_the_newest():
    meals = [
        {"time": f"{8 + i:02d}:00", "dish_name": f"Блюдо {i}", "calories": 100}
        for i in range(20)
    ]
    prompt = build_dish_prompt(today_meals=meals)

    assert "Блюдо 0" not in prompt
    assert "Блюдо 19" in prompt
    assert "показаны последние 12 из 20 приёмов" in prompt


def test_trend_context_includes_two_weeks_and_new_nutrient_counts():
    prompt = build_dish_prompt(
        trends={
            "windows": {
                14: {
                    "days": 14,
                    "days_with_meals": 6,
                    "avg_calories": 2300,
                    "avg_protein_g": 110,
                    "avg_fat_g": 95,
                    "avg_carbs_g": 260,
                    "avg_fiber_g": 14,
                    "avg_sugar_g": 45,
                    "avg_sodium_mg": 2800,
                    "days_over_fat": 3,
                    "days_over_sugar": 2,
                    "days_over_sodium": 4,
                    "days_under_fiber": 5,
                }
            }
        }
    )

    assert "Средние за предыдущие 14 дней" in prompt
    assert "клетчатка 14 г" in prompt
    assert "свободный сахар 45 г" in prompt
    assert "натрий 2800 мг" in prompt
    assert "сахар - 2" in prompt
    assert "натрий - 4" in prompt
    assert "недобор клетчатки - 5" in prompt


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


# --- the dashboard footer reads the same sums --------------------------------

@pytest.mark.asyncio
async def test_daily_summary_carries_fibre_sugar_and_sodium(db_session, normal_user):
    db_session.add(
        _meal(
            normal_user.id,
            TARGET_DATE,
            calories=500,
            protein_g=20,
            fat_g=30,
            carbs_g=40,
            fiber_g=6,
            sugar_g=12,
            sodium_mg=800,
        )
    )
    await db_session.flush()

    summary = await get_daily_nutrition_summary(db_session, normal_user.id, TARGET_DATE, 0)

    assert summary["fiber_g"] == 6
    assert summary["sugar_g"] == 12
    assert summary["sodium_mg"] == 800


@pytest.mark.asyncio
async def test_day_log_payload_carries_fibre_sugar_and_sodium(db_session, normal_user):
    """The day view reads /nutrition/logs, which returns MealListResponse.

    Regression: the extras were added only to /nutrition/summary, so the day
    dashboard footer was empty while the 7-day view, which uses the period
    summary, already showed the figures.
    """
    db_session.add(
        _meal(
            normal_user.id,
            TARGET_DATE,
            calories=500,
            protein_g=20,
            fat_g=30,
            carbs_g=40,
            fiber_g=6,
            sugar_g=12,
            sodium_mg=800,
        )
    )
    await db_session.flush()

    payload = await get_meals_for_date(db_session, normal_user.id, TARGET_DATE, 0)

    assert payload.total_fiber_g == 6
    assert payload.total_sugar_g == 12
    assert payload.total_sodium_mg == 800


@pytest.mark.asyncio
async def test_day_log_payload_carries_reference_targets(db_session, normal_user):
    """The footer grades against server-derived limits, not a browser default."""
    normal_user.target_calories = 2200
    normal_user.target_protein_g = 120
    normal_user.target_fat_g = 80
    normal_user.target_carbs_g = 200
    db_session.add(
        _meal(
            normal_user.id,
            TARGET_DATE,
            calories=500,
            protein_g=20,
            fat_g=30,
            carbs_g=40,
        )
    )
    await db_session.flush()

    payload = await get_meals_for_date(db_session, normal_user.id, TARGET_DATE, 0)

    assert payload.target_fiber_g == 31
    assert payload.target_sugar_g == 55
    assert payload.target_sodium_mg == 2000


@pytest.mark.asyncio
async def test_period_summary_averages_fibre_sugar_and_sodium(db_session, normal_user):
    db_session.add_all(
        [
            _meal(
                normal_user.id,
                date(2026, 12, 12),
                calories=1000,
                protein_g=50,
                fat_g=40,
                carbs_g=100,
                fiber_g=10,
                sugar_g=5,
                sodium_mg=500,
            ),
            _meal(
                normal_user.id,
                date(2026, 12, 11),
                calories=1000,
                protein_g=50,
                fat_g=40,
                carbs_g=100,
                fiber_g=20,
                sugar_g=15,
                sodium_mg=1500,
            ),
        ]
    )
    await db_session.flush()

    summary = await get_period_nutrition_summary(
        db_session, normal_user.id, TARGET_DATE, "week", tz_offset_minutes=0
    )

    assert summary["total_fiber_g"] == 30
    assert summary["total_sugar_g"] == 20
    assert summary["total_sodium_mg"] == 2000
    assert summary["avg_fiber_g"] == 15
    assert summary["avg_sugar_g"] == 10
    assert summary["avg_sodium_mg"] == 1000
    # No calorie target on this profile: fibre and sugar stay unset so the
    # browser can use its legacy fallback, while sodium always has its ceiling.
    assert summary["target_fiber_g"] is None
    assert summary["target_sugar_g"] is None
    assert summary["target_sodium_mg"] == 2000

    by_day = {bucket["key"]: bucket for bucket in summary["series"]}
    assert by_day["2026-12-12"]["fiber_g"] == 10
    assert by_day["2026-12-11"]["sodium_mg"] == 1500


@pytest.mark.asyncio
async def test_day_logs_and_single_day_range_agree_on_fiber_sugar_sodium(db_session, normal_user):
    """The footer figures come from two endpoints; they must be the same numbers."""
    db_session.add_all([
        _meal(
            normal_user.id,
            TARGET_DATE,
            calories=420,
            protein_g=30,
            fat_g=12,
            carbs_g=48,
            fiber_g=8.5,
            sugar_g=0,
            sodium_mg=350,
        ),
        _meal(
            normal_user.id,
            TARGET_DATE,
            calories=520,
            protein_g=45,
            fat_g=15,
            carbs_g=52,
            fiber_g=6.5,
            sugar_g=12,
            sodium_mg=650,
        ),
    ])
    await db_session.flush()

    day = await get_meals_for_date(db_session, normal_user.id, TARGET_DATE, 0)
    rng = await get_period_nutrition_summary(
        db_session,
        normal_user.id,
        TARGET_DATE,
        "custom",
        start_date=TARGET_DATE,
        end_date=TARGET_DATE,
        tz_offset_minutes=0,
    )

    assert day.total_fiber_g == rng["total_fiber_g"] == rng["avg_fiber_g"] == 15.0
    assert day.total_sugar_g == rng["total_sugar_g"] == rng["avg_sugar_g"] == 12.0
    assert day.total_sodium_mg == rng["total_sodium_mg"] == rng["avg_sodium_mg"] == 1000.0
