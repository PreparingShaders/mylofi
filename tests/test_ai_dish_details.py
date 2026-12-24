"""PR-2 checks for the structured dish contract and the reversible photo quota.

The prompt and the validator are exercised without a network or a database: the
model answer is a fixed dictionary, exactly like the other AI rule tests. The
quota helpers are pure object mutations, so the reserve/commit/release lifecycle
is tested without an HTTP round trip.
"""

from datetime import date

import pytest

from app.models import Meal, User
from app.services.ai_vision import _sanitize_dish_text, _validate_analysis
from app.services.limits import (
    commit_meal_ai,
    release_meal_ai,
    reserve_meal_ai,
)

TODAY = date(2026, 12, 11)


def _new_payload(**overrides):
    payload = {
        "dish_name": "Куриная грудка с рисом и овощами",
        "dish_summary": "Сбалансированный обед с белком, рисом и овощами.",
        "dish_description": (
            "Порция около 400 г: куриная грудка, рис, морковь и зелёный горошек, "
            "умеренное количество масла."
        ),
        "calories": 520.0,
        "protein_g": 38.0,
        "fat_g": 14.0,
        "carbs_g": 58.0,
        "fiber_g": 6.0,
        "sugar_g": 7.0,
        "sodium_mg": 620.0,
        "tags": ["обед", "курица", "рис"],
        "quality_score": 8.2,
        "quality_metrics": [
            {"label": "Белок", "score": 9.0},
            {"label": "Клетчатка", "score": 7.0},
            {"label": "Обработка", "score": 8.0},
        ],
        "recommendation": "Добавьте больше овощей и не заправляйте соусом.",
    }
    payload.update(overrides)
    return payload


# --- validator: new contract ---------------------------------------------------


def test_new_contract_builds_the_legacy_verdict():
    result = _validate_analysis(_new_payload())

    assert result["dish_summary"] == "Сбалансированный обед с белком, рисом и овощами."
    assert result["recommendation"] == "Добавьте больше овощей и не заправляйте соусом."
    assert result["ai_verdict"] == (
        "Сбалансированный обед с белком, рисом и овощами. "
        "Добавьте больше овощей и не заправляйте соусом."
    )
    # the numeric payload is untouched
    assert result["calories"] == 520.0
    assert result["quality_score"] == 8.2


def test_model_supplied_verdict_is_kept_when_present():
    result = _validate_analysis(
        _new_payload(ai_verdict="Модель написала свой вердикт. И даже совет.")
    )
    assert result["ai_verdict"] == "Модель написала свой вердикт. И даже совет."
    assert result["dish_summary"].startswith("Сбалансированный")


def test_emoji_and_macro_numbers_are_removed_from_the_structured_text():
    result = _validate_analysis(
        _new_payload(
            dish_summary="🥗 Сытное блюдо на 520 ккал.",
            recommendation="Добавьте 100 г овощей. 🥦",
        )
    )

    assert "🥗" not in result["dish_summary"]
    assert "520" not in result["dish_summary"]
    assert "100" not in result["recommendation"]
    assert "🥦" not in result["recommendation"]
    # a portion in grams is allowed in the description and is kept there
    assert "400 г" in result["dish_description"]


def test_sentence_budgets_are_enforced():
    result = _validate_analysis(
        _new_payload(
            dish_summary="Первое предложение. Второе лишнее.",
            recommendation="Совет один. Совет два. Совет три.",
        )
    )

    assert result["dish_summary"] == "Первое предложение."
    assert result["recommendation"] == "Совет один."


def test_description_can_explain_the_verdict_in_three_sentences():
    result = _validate_analysis(
        _new_payload(
            dish_description=(
                "Большая порция включает два бургера, жареную курицу, картофель фри и газировку. "
                "Высокая степень переработки и много лишних жиров. "
                "Газировка добавляет сахар, а жарка во фритюре — соль. "
                "Четвёртое предложение лишнее."
            )
        )
    )

    assert result["dish_description"] == (
        "Большая порция включает два бургера, жареную курицу, картофель фри и газировку. "
        "Высокая степень переработки и много лишних жиров. "
        "Газировка добавляет сахар, а жарка во фритюре — соль."
    )


def test_quality_metrics_are_capped_to_three_criteria():
    result = _validate_analysis(
        _new_payload(
            quality_metrics=[
                {"label": "Белок", "score": 9.0},
                {"label": "Клетчатка", "score": 7.0},
                {"label": "Обработка", "score": 8.0},
                {"label": "Лишний критерий", "score": 5.0},
            ]
        )
    )

    assert [item["label"] for item in result["quality_metrics"]] == [
        "Белок",
        "Клетчатка",
        "Обработка",
    ]


def test_legacy_answer_is_split_into_summary_and_advice():
    payload = _new_payload()
    del payload["dish_summary"]
    del payload["dish_description"]
    del payload["recommendation"]
    payload["ai_verdict"] = (
        "Плотный обед с белком и рисом. "
        "Добавьте овощи и уменьшите соус."
    )

    result = _validate_analysis(payload)

    assert result["dish_summary"] == "Плотный обед с белком и рисом."
    assert result["recommendation"] == "Добавьте овощи и уменьшите соус."
    assert result["dish_description"] is None
    assert result["ai_verdict"].startswith("Плотный обед")


def test_non_string_fields_are_ignored_not_stored():
    result = _validate_analysis(
        _new_payload(dish_description={"unexpected": "object"})
    )
    assert result["dish_description"] is None


def test_single_sentence_legacy_verdict_stays_usable():
    payload = _new_payload()
    del payload["dish_summary"]
    del payload["dish_description"]
    del payload["recommendation"]
    payload["ai_verdict"] = "Отличное блюдо для сытного обеда."

    result = _validate_analysis(payload)

    assert result["dish_summary"] == "Отличное блюдо для сытного обеда."
    assert result["recommendation"] is None
    assert result["ai_verdict"] == "Отличное блюдо для сытного обеда."


# --- meal properties -----------------------------------------------------------


def test_meal_properties_read_the_structured_json():
    meal = Meal(
        ai_insight="legacy verdict",
        ai_details_json=(
            '{"summary": "Итог.", "description": "Описание.", '
            '"recommendation": "Совет.", "prompt_version": "dish-test.1"}'
        ),
    )

    assert meal.ai_summary == "Итог."
    assert meal.ai_description == "Описание."
    assert meal.ai_recommendation == "Совет."
    assert meal.ai_prompt_version == "dish-test.1"


def test_old_meal_falls_back_to_ai_insight():
    meal = Meal(ai_insight="Старый вердикт.")

    assert meal.ai_summary is None
    assert meal.ai_description is None
    assert meal.ai_recommendation == "Старый вердикт."
    assert meal.ai_prompt_version is None


def test_broken_details_json_does_not_break_the_card():
    meal = Meal(ai_insight="Фолбэк.", ai_details_json="{not json")

    assert meal.ai_details == {}
    assert meal.ai_summary is None
    assert meal.ai_recommendation == "Фолбэк."


# --- quota lifecycle -----------------------------------------------------------


def _user(count=0, total=0):
    return User(
        meal_ai_daily_count=count,
        last_meal_ai_date=TODAY,
        total_ai_requests=total,
    )


def test_reserve_does_not_count_the_generation_yet():
    user = _user()
    reserve_meal_ai(user, TODAY)

    assert user.meal_ai_daily_count == 1
    assert user.total_ai_requests == 0


def test_commit_counts_once_and_clears_the_reservation():
    user = _user(count=1)
    meal = Meal(ai_quota_reserved=True)

    assert commit_meal_ai(user, meal) is True
    assert meal.ai_quota_reserved is False
    assert user.meal_ai_daily_count == 1
    assert user.total_ai_requests == 1

    # a duplicate success is a no-op
    assert commit_meal_ai(user, meal) is False
    assert user.total_ai_requests == 1


def test_release_refunds_once_and_never_goes_below_zero():
    user = _user(count=1)
    meal = Meal(ai_quota_reserved=True)

    assert release_meal_ai(user, meal) is True
    assert meal.ai_quota_reserved is False
    assert user.meal_ai_daily_count == 0
    assert user.total_ai_requests == 0

    # a double failure path cannot refund the same attempt twice
    assert release_meal_ai(user, meal) is False
    assert user.meal_ai_daily_count == 0


def test_commit_and_release_are_mutually_exclusive():
    user = _user(count=1)
    meal = Meal(ai_quota_reserved=True)

    assert commit_meal_ai(user, meal) is True
    assert release_meal_ai(user, meal) is False
    assert user.meal_ai_daily_count == 1
    assert user.total_ai_requests == 1


# --- sanitizer unit checks -----------------------------------------------------


@pytest.mark.parametrize(
    "raw, expected",
    [
        ("Блюдо без цифр.", "Блюдо без цифр."),
        ("Сытное блюдо на 520 ккал.", "Сытное блюдо на."),
        ("Добавьте 100 г овощей.", "Добавьте овощей."),
    ],
)
def test_sanitize_dish_text_only_fights_contract_violations(raw, expected):
    assert _sanitize_dish_text(raw, max_sentences=2) == expected
