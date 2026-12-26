"""Per-component calorie breakdown for the meal card photo overlay.

The breakdown is optional: malformed or mismatched rows are dropped so the
analysis still succeeds, while valid rows are normalised to whole kcal and made
to sum to the dish total shown in the KBZhU ring.
"""

import json
from datetime import datetime, timezone

from app.models import Meal, MealStatus
from app.schemas import MealResponse
from app.services.ai_vision import _validate_analysis
from app.services.food_clarification import snapshot_analysis
from app.services.nutrition import _apply_analysis_to_meal, meal_to_response


def _payload(**overrides):
    payload = {
        "dish_name": "Котлета по-киевски с зелёным горошком",
        "dish_summary": "Сытное блюдо с заметным количеством жира.",
        "dish_description": "Котлета с масляной начинкой, горошек и хлеб.",
        "calories": 520.0,
        "protein_g": 32.0,
        "fat_g": 34.0,
        "carbs_g": 22.0,
        "fiber_g": 4.0,
        "sugar_g": 3.0,
        "sodium_mg": 680.0,
        "tags": ["котлета", "ужин"],
        "quality_score": 5.0,
        "quality_metrics": [
            {"label": "Белок", "score": 7.0},
            {"label": "Клетчатка", "score": 4.0},
            {"label": "Обработка", "score": 5.0},
        ],
        "recommendation": "Оставь котлету до лучших времён.",
        "components": [
            {"name": "Котлета по-киевски", "kcal": 410, "dominant": "fat"},
            {"name": "Зелёный горошек", "kcal": 70, "dominant": "carbs"},
            {"name": "Хлеб", "kcal": 40, "dominant": "carbs"},
        ],
    }
    payload.update(overrides)
    return payload


def test_valid_components_are_normalised_and_sum_to_calories():
    result = _validate_analysis(_payload())

    assert result["components"] == [
        {"name": "Котлета по-киевски", "kcal": 410.0, "dominant": "fat"},
        {"name": "Зелёный горошек", "kcal": 70.0, "dominant": "carbs"},
        {"name": "Хлеб", "kcal": 40.0, "dominant": "carbs"},
    ]
    assert sum(item["kcal"] for item in result["components"]) == round(result["calories"])


def test_small_residual_is_applied_to_the_largest_component():
    result = _validate_analysis(_payload(components=[
        {"name": "Котлета по-киевски", "kcal": 400, "dominant": "fat"},
        {"name": "Зелёный горошек", "kcal": 70, "dominant": "carbs"},
        {"name": "Хлеб", "kcal": 40, "dominant": "carbs"},
    ]))

    # 510 vs 520 is inside the tolerance band -> the largest row absorbs the 10 kcal.
    kcal = {item["name"]: item["kcal"] for item in result["components"]}
    assert kcal == {"Котлета по-киевски": 410.0, "Зелёный горошек": 70.0, "Хлеб": 40.0}
    assert sum(kcal.values()) == 520.0


def test_components_sum_far_from_calories_are_dropped_without_failing_analysis():
    result = _validate_analysis(_payload(components=[
        {"name": "Котлета по-киевски", "kcal": 300, "dominant": "fat"},
        {"name": "Зелёный горошек", "kcal": 100, "dominant": "carbs"},
    ]))

    assert result["components"] == []
    assert result["calories"] == 520.0


def test_malformed_components_are_dropped_not_rejected():
    for bad in (
        None,
        "Котлета: 400",
        [{"name": "Котлета", "kcal": 520}],
        [
            {"name": "Котлета", "kcal": "много"},
            {"name": "Хлеб", "kcal": 520},
        ],
        [
            {"name": "", "kcal": 400},
            {"name": "Хлеб", "kcal": 120},
        ],
        [
            {"name": "Котлета", "kcal": -400},
            {"name": "Хлеб", "kcal": 920},
        ],
    ):
        result = _validate_analysis(_payload(components=bad))
        assert result["components"] == []


def test_component_name_and_dominant_are_sanitised():
    result = _validate_analysis(_payload(components=[
        {"name": "  🍗 Котлета   по-киевски  ", "kcal": 400.4, "dominant": "Жиры"},
        {"name": "Хлеб", "kcal": 100, "dominant": "неизвестно"},
        {"name": "котлета по-киевски", "kcal": 100, "dominant": "fat"},  # duplicate
    ]))

    # The duplicate is ignored; the 20 kcal residual is absorbed by the largest row.
    assert result["components"] == [
        {"name": "Котлета по-киевски", "kcal": 420.0, "dominant": "fat"},
        {"name": "Хлеб", "kcal": 100.0, "dominant": "mixed"},
    ]
    assert sum(item["kcal"] for item in result["components"]) == 520.0


def test_components_stay_out_of_required_fields():
    payload = _payload()
    del payload["components"]
    result = _validate_analysis(payload)
    assert result["components"] == []


def test_refine_snapshot_keeps_components():
    snapshot = snapshot_analysis({
        "calories": 520.0,
        "components": [{"name": "Хлеб", "kcal": 40.0, "dominant": "carbs"}],
        "dish_name": "Котлета",
    })
    assert snapshot["components"] == [{"name": "Хлеб", "kcal": 40.0, "dominant": "carbs"}]


def test_meal_property_and_response_expose_components():
    details = {
        "summary": "Итог.",
        "components": [
            {"name": "Котлета", "kcal": 410.0, "dominant": "fat"},
            {"name": "Горошек", "kcal": 70.0, "dominant": "carbs"},
        ],
    }
    now = datetime(2026, 12, 26, 18, 30, tzinfo=timezone.utc)
    meal = Meal(
        id=7,
        user_id=1,
        status=MealStatus.COMPLETED,
        dish_name="Котлета по-киевски",
        calories=480.0,
        protein_g=30.0,
        fat_g=30.0,
        carbs_g=30.0,
        ai_details_json=json.dumps(details, ensure_ascii=False),
        eaten_at=now,
        created_at=now,
        updated_at=now,
    )

    assert meal.ai_components == [
        {"name": "Котлета", "kcal": 410.0, "dominant": "fat"},
        {"name": "Горошек", "kcal": 70.0, "dominant": "carbs"},
    ]
    response = meal_to_response(meal)
    assert isinstance(response, MealResponse)
    assert [item.model_dump() for item in response.ai_components] == meal.ai_components


def test_corrupt_components_json_never_break_the_response():
    now = datetime(2026, 12, 26, 18, 30, tzinfo=timezone.utc)
    meal = Meal(
        id=8,
        user_id=1,
        status=MealStatus.COMPLETED,
        ai_details_json=json.dumps({"components": [
            {"name": "", "kcal": 100},
            {"name": "Хлеб", "kcal": "abc"},
            {"name": "Горошек", "kcal": 70, "dominant": "weird"},
        ]}),
        eaten_at=now,
        created_at=now,
        updated_at=now,
    )

    assert meal.ai_components == [
        {"name": "Горошек", "kcal": 70.0, "dominant": "mixed"},
    ]
    assert meal_to_response(meal).ai_components[0].name == "Горошек"


def test_apply_analysis_stores_components_in_details():
    result = _validate_analysis(_payload())
    result["prompt_version"] = "dish-test"
    now = datetime(2026, 12, 26, 18, 30, tzinfo=timezone.utc)
    meal = Meal(eaten_at=now, created_at=now, updated_at=now)

    _apply_analysis_to_meal(meal, result, persona="sarcastic")

    details = json.loads(meal.ai_details_json)
    assert details["components"] == result["components"]
    assert meal.ai_components == result["components"]
