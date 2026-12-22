"""Regression tests for the 2026-12-22 audit fixes (backend batch 1)."""

from datetime import datetime, timedelta, timezone

import pytest
from pydantic import ValidationError

from app.core.config import Settings
from app.models import RefreshToken, RotatedRefreshToken
from app.schemas import (
    AnthropometricsUpdate,
    CreateSetRequest,
    MealUpdate,
    UserUpdate,
)
from app.services.auth import hash_token, revoke_refresh_token
from app.services.ai_vision import _validate_analysis
from app.services.ai_synergy_service import _fix_text_units, _synergy_score_ceiling
from app.services.nutrition_targets import (
    MIN_CALORIES,
    calculate_macro_targets,
    calculate_reference_nutrient_targets,
)


def test_env_example_placeholder_secret_is_rejected():
    with pytest.raises(ValidationError):
        Settings(
            DATABASE_URL="postgresql+asyncpg://u:p@localhost/db",
            SECRET_KEY="CHANGE_ME-generate-a-real-secret-with-secrets-token_urlsafe-48",
            _env_file=None,
        )


def test_user_update_rejects_nan_and_out_of_range_values():
    with pytest.raises(ValidationError):
        UserUpdate(target_protein_g=float("nan"))
    with pytest.raises(ValidationError):
        UserUpdate(height_cm=99999)
    with pytest.raises(ValidationError):
        UserUpdate(target_calories=-999)
    with pytest.raises(ValidationError):
        UserUpdate(age=10)
    assert UserUpdate(goal="gain", gender="female", target_calories=2500).goal == "gain"


def test_meal_update_rejects_negative_and_absurd_values():
    with pytest.raises(ValidationError):
        MealUpdate(calories=-5000)
    with pytest.raises(ValidationError):
        MealUpdate(fat_g=99999)
    with pytest.raises(ValidationError):
        MealUpdate(quality_score=999)


def test_create_set_rejects_negative_weight_and_accepts_rpe():
    with pytest.raises(ValidationError):
        CreateSetRequest(exercise_id=1, weight_kg=-50)
    with pytest.raises(ValidationError):
        CreateSetRequest(exercise_id=1, weight_kg=float("inf"))
    payload = CreateSetRequest(exercise_id=1, weight_kg=60, reps=8, rpe=8.5)
    assert payload.rpe == 8.5


def test_manual_targets_must_be_coherent_and_positive():
    with pytest.raises(ValidationError):
        AnthropometricsUpdate(
            manual_targets=True,
            target_calories=500,
            target_protein_g=1000,
            target_fat_g=1000,
            target_carbs_g=1500,
        )
    with pytest.raises(ValidationError):
        AnthropometricsUpdate(
            manual_targets=True,
            target_calories=2000,
            target_protein_g=0,
            target_fat_g=0,
            target_carbs_g=0,
        )
    ok = AnthropometricsUpdate(
        manual_targets=True,
        target_calories=2600,
        target_protein_g=170,
        target_fat_g=75,
        target_carbs_g=300,
    )
    assert ok.target_calories == 2600


def test_formula_has_safe_floor_and_coherent_macros():
    extreme = calculate_macro_targets(30, 100, 100, "female", "sedentary", "lose")
    assert extreme is not None
    assert extreme.calories >= MIN_CALORIES
    macros = extreme.protein_g * 4 + extreme.fat_g * 9 + extreme.carbs_g * 4
    assert abs(macros - extreme.calories) <= 25

    heavy = calculate_macro_targets(300, 250, 100, "male", "athlete", "gain")
    assert heavy is not None
    macros = heavy.protein_g * 4 + heavy.fat_g * 9 + heavy.carbs_g * 4
    assert abs(macros - heavy.calories) <= 25


def test_reference_targets_ignore_nan_and_infinity():
    for bad in (float("nan"), float("inf"), float("-inf")):
        target = calculate_reference_nutrient_targets(bad)
        assert target.fiber_g is None
        assert target.sugar_g is None
        assert target.sodium_mg == 2000.0


@pytest.mark.asyncio
async def test_logout_revokes_rotation_grace_record(db_session, normal_user):
    now = datetime.now(timezone.utc)
    refresh = "refresh-token-to-revoke"
    old_refresh_hash = hash_token("previous-rotated-token")
    db_session.add(
        RefreshToken(
            user_id=normal_user.id,
            token_hash=hash_token(refresh),
            expires_at=now + timedelta(days=30),
        )
    )
    # A predecessor token's grace record must be dropped too: replaying it
    # after logout of the successor used to mint a fresh session.
    db_session.add(
        RotatedRefreshToken(
            user_id=normal_user.id,
            old_token_hash=old_refresh_hash,
            expires_at=now + timedelta(seconds=10),
        )
    )
    db_session.add(
        RotatedRefreshToken(
            user_id=normal_user.id,
            old_token_hash=hash_token(refresh),
            expires_at=now + timedelta(seconds=10),
        )
    )
    await db_session.flush()

    assert await revoke_refresh_token(db_session, refresh) is True

    remaining = await db_session.execute(
        RotatedRefreshToken.__table__.select().where(
            RotatedRefreshToken.user_id == normal_user.id
        )
    )
    assert remaining.first() is None


def _valid_analysis(**overrides):
    payload = {
        "dish_name": "Овсянка",
        "calories": 350.0,
        "protein_g": 12.0,
        "fat_g": 6.0,
        "carbs_g": 58.0,
        "fiber_g": 5.0,
        "sugar_g": 5.0,
        "sodium_mg": 120.0,
        "tags": ["каша"],
        "quality_score": 8.0,
        "quality_metrics": [{"label": "Белок", "score": 8.0}],
        "dish_summary": "Хорошая каша.",
        "dish_description": "Овсянка с ягодами.",
        "recommendation": "Добавьте белок.",
    }
    payload.update(overrides)
    return payload


@pytest.mark.parametrize(
    "overrides",
    [
        {"calories": -100.0},
        {"protein_g": None},
        {"protein_g": "12 г"},
        {"fat_g": float("nan")},
        {"sodium_mg": 10_000_000.0},
        {"calories": 1500.0},  # macros are only ~370 kcal
    ],
)
def test_ai_analysis_validation_rejects_bad_numbers(overrides):
    with pytest.raises(ValueError):
        _validate_analysis(_valid_analysis(**overrides))


def test_ai_analysis_validation_normalises_numeric_strings():
    result = _validate_analysis(_valid_analysis(calories="350", protein_g="12"))
    assert result["calories"] == 350.0
    assert result["protein_g"] == 12.0


def test_protein_uses_target_weight_when_set():
    targets = calculate_macro_targets(150, 180, 35, "male", "light", "lose", 90)
    assert targets is not None
    assert targets.protein_g == 180.0  # 90 kg * 2.0


def test_synergy_ceiling_penalises_excess_and_allows_target_protein():
    def agg(calories, protein):
        return {
            "user_profile": {"goal": "gain", "weight_kg": 80, "target_calories": 2800},
            "period_summary": {
                "days_analyzed": 14,
                "nutrition": {
                    "avg_daily_calories": calories,
                    "avg_daily_protein_g": protein,
                },
                "workouts": {"valid_workouts": 4, "tonnage_trend_pct": 5.0},
                "lifestyle": {"avg_sleep_hours": 8},
            },
        }

    assert _synergy_score_ceiling(agg(4500, 170)) == 2
    # 1.8 g/kg is the app's own target and must not be stuck at 6.
    assert _synergy_score_ceiling(agg(2800, 144)) == 7


def test_synergy_units_are_normalised():
    fixed = _fix_text_units({"text": "цель 2000 кГц"})
    assert fixed["text"] == "цель 2000 ккал"
