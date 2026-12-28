"""Mock checks for the AI-Synergy cross-analysis rules in app/services/ai_synergy_service.py.

No network and no database: the prompt builder is pure text, so these assert
that the prompt states the rules for every persona, carries the custom persona
text for "custom", mandates causal analysis, and enforces the JSON contract
with strict tone adherence.
"""

import json
import sys
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from types import SimpleNamespace

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent))

from app.models import MealStatus, WorkoutSessionStatus  # noqa: E402
from app.services.ai_synergy_service import (  # noqa: E402
    DEFAULT_PERSONA,
    PERSONA_PROMPTS as SYNERGY_PERSONA_PROMPTS,
    REQUIRED_FIELDS,
    SYNERGY_RATE_LIMIT_DAYS,
    VALID_TONES,
    _calibrate_synergy_score,
    _check_synergy_rate_limit,
    _normalise_finding,
    _resolve_period_type,
    _synergy_score_ceiling,
    _validate_synergy,
    build_synergy_prompt,
)
from app.services.synergy_readiness import PeriodWindow  # noqa: E402
from app.services.ai_vision import (  # noqa: E402
    MAX_PERSONA_TEXT_CHARS,
    PERSONA_PROMPTS,
    normalize_persona,
)

CUSTOM_TEXT = "Разговаривай, как дед, который любит внуков, но всё равно доложи по цифрам."


def _user(**overrides):
    fields = {
        "id": 7,
        "goal": "gain",
        "activity_level": "moderate",
        "weight_kg": 80.0,
        "target_calories": 2800,
        "target_protein_g": 160.0,
        "ai_persona": "kind",
        "ai_persona_custom_text": None,
        "ai_address_style": None,
        "ai_response_length": None,
        "ai_humor_enabled": None,
        "full_name": None,
    }
    fields.update(overrides)
    return SimpleNamespace(**fields)


def _aggregated(days=14):
    return {
        "user_profile": {
            "goal": "gain",
            "activity_level": "moderate",
            "weight_kg": 80.0,
            "target_weight_kg": 84.0,
            "target_calories": 2800,
            "target_protein_g": 160.0,
        },
        "period_summary": {
            "days_analyzed": days,
            "nutrition": {
                "avg_daily_calories": 2600,
                "avg_daily_protein_g": 150,
                "avg_daily_carbs_g": 300,
                "avg_daily_fat_g": 90,
                "calorie_target_adherence_pct": 92.8,
                "protein_target_adherence_pct": 93.7,
                "avg_meal_quality_score": 7.5,
                "meals_logged_count": 60,
            },
            "workouts": {
                "total_workouts": 8,
                "avg_workout_duration_min": 65.0,
                "total_tonnage_kg": 12000,
                "tonnage_trend_pct": 3.5,
                "muscle_groups_hit": {"Грудь": 4, "Спина": 4},
                "avg_rpe": 7.2,
            },
            "lifestyle": {"avg_sleep_hours": 7.5},
        },
    }


def _prompt(persona, custom_text=None, aggregated=None, sleep=7.5):
    if aggregated is None:
        aggregated = _aggregated()
    return build_synergy_prompt(
        user=_user(
            ai_persona=persona,
            ai_persona_custom_text=custom_text,
        ),
        aggregated=aggregated,
        avg_sleep_hours=sleep,
    )


# --- prompt states the contract ----------------------------------------------

REQUIRED_PROMPT_SUBSTRINGS = [
    "verdict_headline",
    "overall_score",
    "key_findings",
    "growth_points",
    "risk_factors",
    "nutrition_adjustment",
    "workout_adjustment",
    "tone",
    "success",
    "warning",
    "risk",
    "JSON",
    "1–10",
    "10 слов",
]


def test_prompt_declares_all_required_fields():
    prompt = _prompt("kind")
    for field in REQUIRED_FIELDS:
        assert f'"{field}"' in prompt


def test_prompt_declares_strict_json_format():
    prompt = _prompt("kind")
    assert "Формат ответа (строго валидный JSON)" in prompt
    assert "Ответ должен быть только валидным JSON без комментариев" in prompt


@pytest.mark.parametrize("field", REQUIRED_PROMPT_SUBSTRINGS)
def test_prompt_contains_contract_keywords(field):
    prompt = _prompt("kind")
    assert field in prompt


def test_prompt_carries_the_score_instructions():
    prompt = _prompt("kind")
    assert "=== ИНСТРУКЦИИ ПО ОЦЕНКЕ (overall_score) ===" in prompt
    assert "1–2" in prompt
    assert "3–4" in prompt
    assert "5–6" in prompt
    assert "НИКОГДА не ставь 8–10" in prompt


def test_prompt_mandates_causal_analysis():
    prompt = _prompt("kind")
    assert "причинно-следственн" in prompt
    assert "тоннаж" in prompt
    assert "RPE" in prompt
    assert "2–4 недели" in prompt


def test_prompt_mentions_sleep_in_causal_analysis():
    prompt = _prompt("kind", sleep=6.5)
    assert "6.5 часов" in prompt


def test_prompt_references_days_analyzed():
    prompt = _prompt("kind", aggregated=_aggregated(days=21))
    assert "21 дней" in prompt


# --- persona handling --------------------------------------------------------

def test_prompt_carries_persona_for_every_known_persona():
    for persona_key in PERSONA_PROMPTS:
        prompt = _prompt(persona_key)
        assert SYNERGY_PERSONA_PROMPTS[persona_key] in prompt


def test_prompt_uses_custom_text_for_custom_persona():
    prompt = _prompt("custom", custom_text=CUSTOM_TEXT)
    assert "Пользовательский стиль" in prompt
    assert CUSTOM_TEXT in prompt


def test_prompt_does_not_inject_custom_text_for_non_custom_persona():
    prompt = _prompt("kind", custom_text=CUSTOM_TEXT)
    assert "Пользовательский стиль" not in prompt
    assert CUSTOM_TEXT not in prompt


def test_prompt_sanitizes_custom_text():
    messy = "  Разговаривай.\n\nКак  дед.   "
    prompt = _prompt("custom", custom_text=messy)
    assert "Пользовательский стиль" in prompt
    assert "Разговаривай. Как дед." in prompt


def test_prompt_truncates_oversized_custom_text():
    long_text = "A" * (MAX_PERSONA_TEXT_CHARS + 500)
    prompt = _prompt("custom", custom_text=long_text)
    assert "Пользовательский стиль" in prompt
    assert f'"{long_text}"' not in prompt


def test_prompt_falls_back_to_default_for_unknown_persona():
    prompt = _prompt("joke-mode-that-does-not-exist")
    assert SYNERGY_PERSONA_PROMPTS[DEFAULT_PERSONA] in prompt


def test_prompt_persona_line_explains_scope():
    prompt = _prompt("kind")
    assert "Персона влияет только на тон формулировок" in prompt
    assert "JSON-контракта" in prompt


def test_normalize_persona_returns_custom_key():
    assert normalize_persona("custom") == "custom"


def test_normalize_persona_falls_back_to_default():
    assert normalize_persona(None) == DEFAULT_PERSONA
    assert normalize_persona("") == DEFAULT_PERSONA
    assert normalize_persona("unknown") == DEFAULT_PERSONA


# --- tone validation ---------------------------------------------------------

def test_valid_tones_are_only_success_warning_risk():
    assert set(VALID_TONES) == {"success", "warning", "risk"}


def test_normalise_finding_strips_invalid_tone():
    item = {"text": "Finding", "tone": "info"}
    result = _normalise_finding(item)
    assert result["tone"] == "warning"
    assert result["text"] == "Finding"


def test_normalise_finding_lowercases_valid_tone():
    item = {"text": "Finding", "tone": "SUCCESS"}
    result = _normalise_finding(item)
    assert result["tone"] == "success"


def test_normalise_finding_handles_plain_string():
    result = _normalise_finding("Just a string")
    assert result["tone"] == "warning"
    assert result["text"] == "Just a string"


def test_normalise_finding_strips_emoji():
    result = _normalise_finding({"text": "Great 💪 lifting", "tone": "success"})
    assert "💪" not in result["text"]
    assert result["text"] == "Great lifting"


# --- validate synergy --------------------------------------------------------

def _valid_synergy_payload():
    return {
        "verdict_headline": "Good",
        "overall_score": 7.5,
        "key_findings": [],
        "growth_points": [],
        "risk_factors": [],
        "nutrition_adjustment": "Eat more.",
        "workout_adjustment": "Lift more.",
    }


def test_validate_synergy_accepts_valid_payload():
    result = _validate_synergy(_valid_synergy_payload())
    assert result["overall_score"] == 7.5
    assert result["verdict_headline"] == "Good"


def test_validate_synergy_rejects_missing_field():
    payload = _valid_synergy_payload()
    del payload["verdict_headline"]
    with pytest.raises(ValueError, match="Missing required field"):
        _validate_synergy(payload)


def test_validate_synergy_normalises_zero_to_one_score():
    payload = _valid_synergy_payload()
    payload["overall_score"] = 0.8
    result = _validate_synergy(payload)
    assert result["overall_score"] == pytest.approx(8.0)


def test_validate_synergy_strips_emoji_from_findings():
    payload = _valid_synergy_payload()
    payload["key_findings"] = [{"text": "Finding 🎉", "tone": "success"}]
    result = _validate_synergy(payload)
    assert "🎉" not in result["key_findings"][0]["text"]
    assert result["key_findings"][0]["text"] == "Finding"


def test_validate_synergy_normalises_invalid_tone_in_findings():
    payload = _valid_synergy_payload()
    payload["key_findings"] = [{"text": "Finding", "tone": "info"}]
    result = _validate_synergy(payload)
    assert result["key_findings"][0]["tone"] == "warning"


def test_validate_synergy_clamps_findings_to_ten():
    payload = _valid_synergy_payload()
    payload["key_findings"] = [{"text": f"Finding {i}", "tone": "success"} for i in range(15)]
    result = _validate_synergy(payload)
    assert len(result["key_findings"]) == 10


# --- rate limiting -----------------------------------------------------------

def test_rate_limit_is_seven_days():
    assert SYNERGY_RATE_LIMIT_DAYS == 7


def test_rate_limit_allows_when_disabled():
    now = datetime.now(timezone.utc)
    recent = SimpleNamespace(
        created_at=now - timedelta(days=3),
    )
    _check_synergy_rate_limit(recent)


def test_rate_limit_allows_when_no_prior_analysis():
    _check_synergy_rate_limit(None)


# --- period type resolution --------------------------------------------------

def test_resolve_period_type_week():
    assert _resolve_period_type(14, None, None) == "week"


def test_resolve_period_type_month():
    assert _resolve_period_type(30, None, None) == "month"


def test_resolve_period_type_custom_range():
    start = date(2026, 9, 1)
    end = date(2026, 10, 15)
    assert _resolve_period_type(None, start, end) == "custom"


def test_resolve_period_type_custom_month_range():
    # Any explicit range is its own "custom" bucket, even when the span is
    # 30 days: mapping it to "month" collided with the 30-day preset.
    start = date(2026, 9, 1)
    end = date(2026, 9, 30)
    assert _resolve_period_type(None, start, end) == "custom"


# --- score ceiling & calibration ---------------------------------------------

def test_score_ceiling_critical_deficit():
    agg = _aggregated()
    agg["user_profile"]["target_calories"] = 2800
    agg["period_summary"]["nutrition"]["avg_daily_calories"] = 1800  # ~36% deficit
    assert _synergy_score_ceiling(agg) == 2


def test_score_ceiling_strong_deficit():
    agg = _aggregated()
    agg["user_profile"]["target_calories"] = 2800
    agg["period_summary"]["nutrition"]["avg_daily_calories"] = 2100  # ~25% deficit
    assert _synergy_score_ceiling(agg) == 4


def test_score_ceiling_excellent():
    agg = _aggregated()
    agg["period_summary"]["nutrition"]["avg_daily_calories"] = 2800
    agg["period_summary"]["nutrition"]["avg_daily_protein_g"] = 170
    agg["period_summary"]["workouts"]["tonnage_trend_pct"] = 5.0
    agg["period_summary"]["lifestyle"]["avg_sleep_hours"] = 8
    assert _synergy_score_ceiling(agg) == 10


def test_score_ceiling_good_balance():
    agg = _aggregated()
    agg["period_summary"]["nutrition"]["avg_daily_calories"] = 2700  # ~3.6% deficit
    agg["period_summary"]["nutrition"]["avg_daily_protein_g"] = 170  # 2.125 g/kg
    agg["period_summary"]["workouts"]["tonnage_trend_pct"] = 2.0
    assert _synergy_score_ceiling(agg) == 7


def test_score_ceiling_hard_cap_on_gain_low_protein():
    agg = _aggregated()
    agg["period_summary"]["nutrition"]["avg_daily_protein_g"] = 100  # 1.25 g/kg for gain
    assert _synergy_score_ceiling(agg) <= 7


def test_calibrate_clamps_to_ceiling():
    agg = _aggregated()
    agg["user_profile"]["target_calories"] = 2800
    agg["period_summary"]["nutrition"]["avg_daily_calories"] = 1800  # critical deficit
    calibrated = _calibrate_synergy_score(9.5, agg)
    assert calibrated <= 2


def test_calibrate_allows_high_score_for_excellent():
    agg = _aggregated()
    agg["period_summary"]["nutrition"]["avg_daily_calories"] = 2800
    agg["period_summary"]["nutrition"]["avg_daily_protein_g"] = 170
    agg["period_summary"]["workouts"]["tonnage_trend_pct"] = 5.0
    agg["period_summary"]["lifestyle"]["avg_sleep_hours"] = 8
    calibrated = _calibrate_synergy_score(9.5, agg)
    assert calibrated == 9.5


# --- aggregation: per-day averages, real tonnage trend, no N+1 ----------------


class _Result:
    """Canned execute() result: a single row, or a list of rows."""

    def __init__(self, one_row=None, rows=None):
        self._one_row = one_row
        self._rows = rows if rows is not None else []

    def one(self):
        return self._one_row

    def scalar_one_or_none(self):
        if self._one_row is not None:
            return self._one_row
        return self._rows[0] if self._rows else None

    def scalars(self):
        return self

    def first(self):
        return self._rows[0] if self._rows else None

    def all(self):
        return self._rows


class _Session:
    """Async session stand-in that replays canned results and records statements."""

    def __init__(self, *results):
        self._results = list(results)
        self.statements = []

    async def execute(self, statement):
        self.statements.append(statement)
        return self._results.pop(0)

    async def rollback(self):
        pass

    async def commit(self):
        pass

    def add(self, obj):
        pass

    async def flush(self):
        pass

    async def refresh(self, obj):
        pass


def _agg_user():
    return SimpleNamespace(
        id=7,
        goal="gain",
        activity_level="moderate",
        weight_kg=80.0,
        target_weight_kg=84.0,
        target_calories=2800,
        target_protein_g=160.0,
        height_cm=None,
        age=None,
        gender=None,
        last_seen_at=None,
    )


def _meal(day, calories, protein=90.0):
    return SimpleNamespace(
        id=day,
        status=MealStatus.COMPLETED,
        calories=calories,
        protein_g=protein,
        carbs_g=150.0,
        fat_g=45.0,
        fiber_g=8.0,
        sugar_g=10.0,
        sodium_mg=700.0,
        quality_score=7.5,
        photo_path="photo.webp",
        eaten_at=datetime(2026, 1, day, 12, tzinfo=timezone.utc),
    )


def _workout(day, hour, name, weight, reps=10, warmup=None):
    def exercise(exercise_name, sets):
        return SimpleNamespace(
            name=exercise_name,
            exercise_type="weight_reps",
            sets=sets,
        )

    def workout_set(set_weight, set_reps, completed=True, rpe=7.0, set_type="normal"):
        return SimpleNamespace(
            weight_kg=set_weight,
            reps=set_reps,
            rpe=rpe,
            is_completed=completed,
            set_type=set_type,
        )

    sets = []
    if warmup is not None:
        sets.append(workout_set(warmup, reps, rpe=9.0, set_type="warmup"))
    sets += [workout_set(weight, reps)] + [
        workout_set(0.0, reps) for _ in range(5)
    ]
    return SimpleNamespace(
        id=day,
        name=name,
        template_id=None,
        status=WorkoutSessionStatus.COMPLETED,
        duration_seconds=3600,
        started_at=datetime(2026, 1, day, hour, tzinfo=timezone.utc),
        exercises=[
            exercise("Жим лёжа", sets),
            exercise("Тяга", []),
            exercise("Присед", []),
        ],
    )


@pytest.mark.asyncio
async def test_aggregate_uses_per_day_averages_and_real_tonnage_trend():
    from app.services.ai_synergy_service import _aggregate_period_data

    window = PeriodWindow(date(2026, 1, 1), date(2026, 1, 14), 14, 0)
    meals = [_meal(2, 1500.0), _meal(12, 1500.0)]
    first = _workout(2, 10, "День 1", 100.0)
    second = _workout(12, 10, "День 2", 150.0)
    ex_rows = [("Жим лёжа", "chest"), ("Тяга", "back"), ("Присед", "quadriceps")]

    session = _Session(
        _Result(rows=[]),                # events
        _Result(rows=meals),             # meals
        _Result(rows=[first, second]),   # workouts
        _Result(rows=ex_rows),           # exercise catalog
        _Result(rows=[]),                # body measurements
        _Result(rows=[]),                # daily summaries
    )

    agg = await _aggregate_period_data(session, _agg_user(), window)

    nut = agg["period_summary"]["nutrition"]
    assert nut["days_with_meals"] == 2
    # Per-day, not per-meal: 3000 kcal / 2 days, not / 2 meals.
    assert nut["avg_daily_calories"] == pytest.approx(1500.0)
    assert nut["avg_daily_protein_g"] == pytest.approx(90.0)
    assert nut["meals_logged_count"] == 2

    work = agg["period_summary"]["workouts"]
    assert work["valid_workouts"] == 2
    assert work["total_tonnage_kg"] == pytest.approx(2500.0)
    assert work["tonnage_trend_pct"] == pytest.approx(50.0)
    # Only the weighted set's exercise carries volume.
    assert work["muscle_groups_hit"] == {"Грудь": 2, "Спина": 2, "Квадрицепс": 2}
    # events + meals + workouts + catalog + measurements + daily summaries,
    # with no per-workout N+1.
    assert len(session.statements) == 6
    assert agg["daily_summaries"] == []
    assert agg["workout_summaries"] == []
    assert agg["summaries_used"] == {
        "daily": 0,
        "workouts": 0,
        "days_with_meals": 2,
        "valid_workouts": 2,
    }


@pytest.mark.asyncio
async def test_tonnage_trend_is_none_when_a_half_has_no_data():
    from app.services.ai_synergy_service import _aggregate_period_data

    window = PeriodWindow(date(2026, 1, 1), date(2026, 1, 14), 14, 0)
    first = _workout(2, 10, "День 1", 100.0)
    session = _Session(
        _Result(rows=[]),
        _Result(rows=[_meal(2, 500.0)]),
        _Result(rows=[first]),
        _Result(rows=[("Жим лёжа", "chest")]),
        _Result(rows=[]),
        _Result(rows=[]),
    )

    agg = await _aggregate_period_data(session, _agg_user(), window)

    assert agg["period_summary"]["workouts"]["tonnage_trend_pct"] is None


@pytest.mark.asyncio
async def test_aggregate_nutrition_full_day_average_and_fallback_quality():
    from app.services.ai_synergy_service import _aggregate_period_data

    window = PeriodWindow(date(2026, 1, 1), date(2026, 1, 14), 14, 0)
    meals = []
    for day in range(1, 11):
        for _ in range(3):
            meals.append(_meal(day, 600.0, protein=90.0))
    meals.append(_meal(11, 300.0, protein=20.0))
    meals.append(_meal(12, 200.0, protein=15.0))
    meals.append(_meal(12, 200.0, protein=15.0))
    measurements = [
        SimpleNamespace(
            id=1, measured_on=date(2026, 1, 1),
            measured_at=datetime(2026, 1, 1, 8, tzinfo=timezone.utc),
            weight_kg=80.0, direction=None, is_approximate=False, source="manual",
        ),
        SimpleNamespace(
            id=2, measured_on=date(2026, 1, 14),
            measured_at=datetime(2026, 1, 14, 8, tzinfo=timezone.utc),
            weight_kg=79.5, direction=None, is_approximate=False, source="manual",
        ),
    ]
    user = _agg_user()
    # Activity today, while the analysed window is in the past, still counts
    # as app_active in the fallback data_quality block.
    user.last_seen_at = datetime.now(timezone.utc)
    session = _Session(
        _Result(rows=[]),             # events
        _Result(rows=meals),          # meals
        _Result(rows=[]),             # workouts (no catalog query)
        _Result(rows=measurements),   # body measurements
        _Result(rows=[]),             # daily summaries
    )

    agg = await _aggregate_period_data(session, user, window)

    nut = agg["period_summary"]["nutrition"]
    assert nut["valid_days"] == 10
    assert nut["days_with_meals"] == 12
    assert nut["avg_period_calories"] == pytest.approx(18700.0 / 14, abs=0.01)
    assert nut["avg_logged_calories"] == pytest.approx(18700.0 / 12, abs=0.01)
    assert nut["avg_valid_day_calories"] == pytest.approx(1800.0)
    assert nut["avg_daily_calories"] == pytest.approx(1800.0)
    # Macros use the fully logged day basis: 3 x 90 g protein.
    assert nut["avg_daily_protein_g"] == pytest.approx(270.0)
    assert nut["calorie_target_adherence_pct"] == pytest.approx(
        round(1800.0 / 2800 * 100, 2)
    )

    expected_tdee = 1800.0 - (-0.5) * 7700 / 13
    weight = agg["period_summary"]["weight"]
    assert weight["adaptive_tdee"] == pytest.approx(round(expected_tdee, 2))

    dq = agg["period_summary"]["data_quality"]
    assert dq["app_active"] is True
    assert dq["nutrition_coverage"] == pytest.approx(0.71)
    assert dq["training_coverage"] == 0.0
    assert dq["suggested_checkin"] == "unlogged_workouts"


@pytest.mark.asyncio
async def test_aggregate_excludes_warmups_and_normalizes_tonnage_trend():
    from app.services.ai_synergy_service import _aggregate_period_data

    window = PeriodWindow(date(2026, 1, 1), date(2026, 1, 14), 14, 0)
    first = _workout(2, 10, "День 1", 100.0, warmup=200.0)
    second_a = _workout(9, 10, "День 2", 75.0, warmup=150.0)
    second_b = _workout(12, 10, "День 3", 75.0, warmup=150.0)
    invalid = _workout(6, 10, "Короткая", 50.0)
    invalid.duration_seconds = 300
    ex_rows = [
        ("Жим лёжа", "chest"),
        ("Тяга", "back"),
        ("Присед", "quadriceps"),
    ]
    session = _Session(
        _Result(rows=[]),
        _Result(rows=[_meal(2, 1500.0)]),
        _Result(rows=[first, second_a, second_b, invalid]),
        _Result(rows=ex_rows),
        _Result(rows=[]),
        _Result(rows=[]),
    )

    agg = await _aggregate_period_data(session, _agg_user(), window)

    work = agg["period_summary"]["workouts"]
    assert work["total_workouts"] == 4
    assert work["valid_workouts"] == 3
    # Warmup sets (200x10 and 150x10) are excluded from tonnage, set counts
    # and RPE.
    assert work["total_tonnage_kg"] == pytest.approx(2500.0)
    assert work["sets_per_muscle_group"] == {"Грудь": 18}
    assert work["avg_rpe"] == pytest.approx(7.0)
    # Per-session average: 750 kg vs 1000 kg = -25%, whereas raw sums would
    # report +50% growth just because the second half has two workouts.
    assert work["tonnage_trend_pct"] == pytest.approx(-25.0)


@pytest.mark.asyncio
async def test_get_latest_synergy_filters_by_exact_range():
    from app.services.ai_synergy_service import _get_latest_synergy

    session = _Session(_Result(rows=[]))
    await _get_latest_synergy(
        session, 7, "custom",
        start_date=date(2026, 1, 1), end_date=date(2026, 1, 31),
    )
    sql = str(session.statements[0]).lower()
    # The WHERE clause filters on the exact range, not just the column list.
    assert "start_date =" in sql
    assert "end_date =" in sql
    assert "period_type =" in sql

    # A preset lookup is keyed by period_days and has no date predicates.
    session2 = _Session(_Result(rows=[]))
    await _get_latest_synergy(session2, 7, "week", period_days=7)
    sql2 = str(session2.statements[0]).lower()
    assert "start_date =" not in sql2
    assert "end_date =" not in sql2
    assert "period_days =" in sql2


@pytest.mark.asyncio
async def test_run_ai_synergy_force_bypasses_cooldown(monkeypatch):
    from app.services import ai_synergy_service as svc

    # One day old: inside the 7-day cooldown, but older than the 5-minute force
    # floor, so a forced run is allowed through while a plain run stays cached.
    recent = SimpleNamespace(
        created_at=datetime.now(timezone.utc) - timedelta(days=1),
        payload_json=json.dumps({"cached": True}),
    )

    ready = SimpleNamespace(
        status="ready",
        readiness=100,
        confidence=90,
        data_quality={},
    )

    async def fake_get_latest(
        db, user_id, period_type, period_days=None, start_date=None, end_date=None
    ):
        return recent

    async def fake_readiness(*args, **kwargs):
        return ready

    async def fake_aggregate(*args, **kwargs):
        return _aggregated()

    async def fake_cascade(*args, **kwargs):
        return _valid_synergy_payload()

    async def fake_persist(*args, **kwargs):
        return None

    monkeypatch.setattr(svc, "_get_latest_synergy", fake_get_latest)
    monkeypatch.setattr(svc, "compute_synergy_readiness", fake_readiness)
    monkeypatch.setattr(svc, "_aggregate_period_data", fake_aggregate)
    monkeypatch.setattr(svc, "run_text_cascade", fake_cascade)
    monkeypatch.setattr(svc, "_persist_synergy", fake_persist)

    db = _Session()
    user = _user()

    # force=True skips the cooldown and runs a fresh analysis.
    fresh = await svc.run_ai_synergy(db, user, force=True)
    assert fresh.get("success") is True
    assert "verdict" in fresh
    # Legacy/aggregate payloads without valid_workouts fall back to total.
    assert fresh["metrics_snapshot"]["valid_workouts"] == 8
    assert "total_workouts" not in fresh["metrics_snapshot"]

    # force=False returns the cached report within the cooldown window.
    cached = await svc.run_ai_synergy(db, user, force=False)
    assert cached == {"cached": True}


@pytest.mark.asyncio
async def test_run_ai_synergy_metrics_snapshot_uses_valid_workouts(monkeypatch):
    from app.services import ai_synergy_service as svc

    ready = SimpleNamespace(
        status="ready",
        readiness=100,
        confidence=90,
        data_quality={},
    )
    aggregate = _aggregated()
    aggregate["period_summary"]["workouts"]["total_workouts"] = 6
    aggregate["period_summary"]["workouts"]["valid_workouts"] = 3
    aggregate["period_summary"]["workouts"]["tonnage_trend_pct"] = -12.34

    async def fake_get_latest(*args, **kwargs):
        return None

    async def fake_readiness(*args, **kwargs):
        return ready

    async def fake_aggregate(*args, **kwargs):
        return aggregate

    async def fake_cascade(*args, **kwargs):
        return _valid_synergy_payload()

    async def fake_persist(*args, **kwargs):
        return None

    monkeypatch.setattr(svc, "_get_latest_synergy", fake_get_latest)
    monkeypatch.setattr(svc, "compute_synergy_readiness", fake_readiness)
    monkeypatch.setattr(svc, "_aggregate_period_data", fake_aggregate)
    monkeypatch.setattr(svc, "run_text_cascade", fake_cascade)
    monkeypatch.setattr(svc, "_persist_synergy", fake_persist)

    result = await svc.run_ai_synergy(_Session(), _user(), force=True)
    assert result["metrics_snapshot"] == {
        "avg_calories": 2600,
        "avg_protein": 150,
        "valid_workouts": 3,
        "tonnage_trend": "-12.3%",
    }


@pytest.mark.asyncio
async def test_run_ai_synergy_force_throttled_when_recent(monkeypatch):
    from app.services import ai_synergy_service as svc

    just_now = SimpleNamespace(
        created_at=datetime.now(timezone.utc),
        payload_json=json.dumps({"cached": True}),
    )

    ready = SimpleNamespace(
        status="ready",
        readiness=100,
        confidence=90,
        data_quality={},
    )

    async def fake_get_latest(
        db, user_id, period_type, period_days=None, start_date=None, end_date=None
    ):
        return just_now

    async def fake_readiness(*args, **kwargs):
        return ready

    async def fake_aggregate(*args, **kwargs):
        return _aggregated()

    cascade_calls = {"n": 0}

    async def fake_cascade(*args, **kwargs):
        cascade_calls["n"] += 1
        return _valid_synergy_payload()

    async def fake_persist(*args, **kwargs):
        return None

    monkeypatch.setattr(svc, "_get_latest_synergy", fake_get_latest)
    monkeypatch.setattr(svc, "compute_synergy_readiness", fake_readiness)
    monkeypatch.setattr(svc, "_aggregate_period_data", fake_aggregate)
    monkeypatch.setattr(svc, "run_text_cascade", fake_cascade)
    monkeypatch.setattr(svc, "_persist_synergy", fake_persist)

    db = _Session()
    user = _user()

    # A forced run requested right after the last one is throttled: the cached
    # report is returned and the LLM cascade is never invoked.
    result = await svc.run_ai_synergy(db, user, force=True)
    assert result == {"cached": True}
    assert cascade_calls["n"] == 0


def test_preliminary_prompt_and_score_ceiling_are_conservative():
    aggregated = _aggregated()
    aggregated["period_summary"]["report_level"] = "preliminary"
    prompt = build_synergy_prompt(user=_user(), aggregated=aggregated, avg_sleep_hours=7.5)
    assert 'report_level = "preliminary"' in prompt
    assert "предварительный отчёт" in prompt
    assert _calibrate_synergy_score(9.4, aggregated) == 7.0


def test_rate_limit_ignores_report_from_another_calendar_week():
    current = PeriodWindow(date(2026, 12, 14), date(2026, 12, 20), 7, 0)
    old_row = SimpleNamespace(
        created_at=datetime.now(timezone.utc) - timedelta(days=1),
        start_date=date(2026, 12, 7),
        end_date=date(2026, 12, 13),
        payload_json='{"report_level": "full"}',
    )
    same_row = SimpleNamespace(
        created_at=datetime.now(timezone.utc) - timedelta(days=1),
        start_date=date(2026, 12, 14),
        end_date=date(2026, 12, 20),
        payload_json='{"report_level": "full"}',
    )
    assert _check_synergy_rate_limit(old_row, window=current) is None
    assert _check_synergy_rate_limit(same_row, window=current) is same_row


@pytest.mark.asyncio
async def test_run_ai_synergy_upgrades_preliminary_report_to_full(monkeypatch):
    from app.services import ai_synergy_service as svc

    current = PeriodWindow(date(2026, 12, 14), date(2026, 12, 20), 7, 0)
    preliminary = SimpleNamespace(
        created_at=datetime.now(timezone.utc) - timedelta(days=1),
        start_date=current.start_date,
        end_date=current.end_date,
        payload_json=json.dumps({"report_level": "preliminary", "cached": True}),
    )
    ready = SimpleNamespace(
        status="ready",
        readiness=100,
        confidence=92,
        report_level="full",
        data_quality={},
    )

    async def fake_get_latest(
        db, user_id, period_type, period_days=None, start_date=None, end_date=None
    ):
        return preliminary

    async def fake_readiness(*args, **kwargs):
        return ready

    async def fake_aggregate(*args, **kwargs):
        return _aggregated()

    cascade_calls = {"n": 0}

    async def fake_cascade(*args, **kwargs):
        cascade_calls["n"] += 1
        return _valid_synergy_payload()

    async def fake_persist(*args, **kwargs):
        return None

    monkeypatch.setattr(svc, "_get_latest_synergy", fake_get_latest)
    monkeypatch.setattr(svc, "compute_synergy_readiness", fake_readiness)
    monkeypatch.setattr(svc, "_aggregate_period_data", fake_aggregate)
    monkeypatch.setattr(svc, "run_text_cascade", fake_cascade)
    monkeypatch.setattr(svc, "_persist_synergy", fake_persist)

    result = await svc.run_ai_synergy(_Session(), _user(), window=current, force=False)
    assert result["success"] is True
    assert result["report_level"] == "full"
    assert cascade_calls["n"] == 1


@pytest.mark.asyncio
async def test_aggregate_collects_daily_and_workout_summaries():
    from app.services.ai_synergy_service import _aggregate_period_data

    window = PeriodWindow(date(2026, 1, 1), date(2026, 1, 14), 14, 0)
    day_summary = SimpleNamespace(
        date=date(2026, 1, 2),
        overall_score=8.1,
        summary_text="Белка достаточно, жиров многовато.",
        details_json=json.dumps({
            "strengths": ["Белок в цели"],
            "attention": ["Жиры выше нормы"],
            "risks": [],
            "next_step": "Убрать лишнее масло",
        }),
    )
    workout = _workout(2, 10, "День 1", 100.0)
    workout.ai_summary = "Хорошая силовая, но мало объёма на спину."
    workout.ai_recommendations_json = json.dumps({
        "overall_score": 7.4,
        "highlights": ["Жим вырос"],
        "recommendations": [{"title": "Спина", "text": "Добавить тягу"}],
        "next_workout_focus": ["Тяга"],
    })
    session = _Session(
        _Result(rows=[]),
        _Result(rows=[_meal(2, 1500.0)]),
        _Result(rows=[workout]),
        _Result(rows=[("Жим лёжа", "chest")]),
        _Result(rows=[]),
        _Result(rows=[day_summary]),
    )

    agg = await _aggregate_period_data(session, _agg_user(), window)

    assert agg["summaries_used"]["daily"] == 1
    assert agg["summaries_used"]["workouts"] == 1
    daily = agg["daily_summaries"][0]
    assert daily["date"] == "2026-01-02"
    assert daily["overall_score"] == 8.1
    assert daily["strengths"] == ["Белок в цели"]
    assert daily["next_step"] == "Убрать лишнее масло"
    workout_item = agg["workout_summaries"][0]
    assert workout_item["name"] == "День 1"
    assert workout_item["overall_score"] == 7.4
    assert workout_item["highlights"] == ["Жим вырос"]
    assert workout_item["recommendations"][0]["title"] == "Спина"
