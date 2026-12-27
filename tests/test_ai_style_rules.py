"""Tone-scale rules: buckets, clamping, legacy compatibility and prompt wiring.

The four 0-100 scales refine any persona without touching the fixed rules of a
surface. These tests pin the backend half of the unified AI style card: every
scale maps to the right qualitative descriptor at the band edges, unset profiles
stay byte-for-byte on the old prompt, zero humour silences sarcasm, and the
maximum sarcasm wording carries explicit red lines.
"""

import sys
from datetime import date
from pathlib import Path
from types import SimpleNamespace

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent))

from app.models import Meal, User  # noqa: E402
from app.prompts.common import (  # noqa: E402
    build_manner_line,
    build_tone_line,
    user_ai_style,
)
from app.prompts.nutrition import (  # noqa: E402
    build_daily_summary_prompt,
    build_dish_prompt,
    build_synergy_prompt,
)
from app.prompts.text import (  # noqa: E402
    PERSONA_TONE_DEFAULTS,
    TONE_DESCRIPTORS,
    TONE_PRIORITY_RULE,
    TONE_SCALE_KEYS,
    normalize_tone_level,
    tone_descriptor,
)
from app.prompts.workout import (  # noqa: E402
    build_workout_preview_prompt,
    build_workout_summary_prompt,
)

TONE_KWARGS = dict(
    tone_kindness=55,
    tone_directness=60,
    tone_humor=60,
    tone_sarcasm=70,
)

BOUNDARIES = [
    (0, 0),
    (25, 0),
    (26, 1),
    (50, 1),
    (51, 2),
    (75, 2),
    (76, 3),
    (100, 3),
]


def test_unset_tone_scales_render_nothing():
    assert build_tone_line() == ""
    assert build_manner_line() == ""
    assert build_tone_line(tone_kindness=None, tone_directness=None,
                           tone_humor=None, tone_sarcasm=None) == ""


@pytest.mark.parametrize("scale", TONE_SCALE_KEYS)
@pytest.mark.parametrize("value,band", BOUNDARIES)
def test_every_scale_maps_band_boundaries(scale, value, band):
    assert tone_descriptor(scale, value) == TONE_DESCRIPTORS[scale][band]


def test_invalid_and_out_of_range_levels_are_normalized_not_fatal():
    assert normalize_tone_level(-20) == 0
    assert normalize_tone_level(150) == 100
    assert normalize_tone_level("70") == 70
    assert normalize_tone_level("loud") is None
    assert normalize_tone_level(None) is None
    assert normalize_tone_level(float("nan")) is None
    assert normalize_tone_level(True) is None

    line = build_tone_line(persona="kind", tone_kindness=999, tone_directness="bad")
    # Out-of-range kindness is clamped to the highest band; the unparseable
    # directness falls back to the persona default (45 -> band 26-50).
    assert "Доброта 100/100" in line
    assert TONE_DESCRIPTORS["kindness"][3] in line
    assert "Прямота 45/100" in line


def test_partial_levels_fall_back_to_persona_defaults():
    line = build_tone_line(persona="strict", tone_kindness=10)
    defaults = PERSONA_TONE_DEFAULTS["strict"]
    assert "Доброта 10/100" in line
    assert f"Прямота {defaults['directness']}/100" in line
    assert f"Юмор {defaults['humor']}/100" in line
    assert TONE_PRIORITY_RULE in line


def test_zero_humour_forces_sarcasm_to_zero():
    line = build_tone_line(
        persona="sarcastic", tone_kindness=55, tone_directness=60,
        tone_humor=0, tone_sarcasm=95,
    )
    assert "Юмор 0/100" in line
    assert "Сарказм 0/100" in line
    assert "Сарказм 95/100" not in line
    assert TONE_DESCRIPTORS["sarcasm"][0] in line
    assert TONE_DESCRIPTORS["sarcasm"][3] not in line

    legacy = build_manner_line(
        humor_enabled=False, tone_kindness=50,
        tone_humor=80, tone_sarcasm=90,
    )
    assert "Сарказм 0/100" in legacy
    assert "Юмор 0/100" in legacy


def test_max_sarcasm_states_explicit_red_lines():
    line = build_tone_line(
        persona="sarcastic", tone_kindness=55, tone_directness=60,
        tone_humor=80, tone_sarcasm=100,
    )
    assert "Сарказм 100/100" in line
    assert "Джарвис" in line and "Старк" in line
    for boundary in (
        "оскорбление личности",
        "унижение",
        "травля",
        "дискриминация",
        "уязвимые темы",
        "расстройство пищевого поведения",
        "аллергии",
        "болезни",
        "беременность",
        "безопасность",
    ):
        assert boundary in line.lower()
    # The prompt states behavior and limits, never a permissive "разрешено".
    assert "разрешено" not in line.lower()


def test_legacy_manner_without_tones_is_unchanged():
    legacy = build_manner_line(address_style="vy", response_length="short", humor_enabled=False)
    assert "Манера общения:" in legacy
    assert "Без юмора, иронии, шуток и метафор" in legacy
    assert "Доброта" not in legacy
    assert "Сарказм" not in legacy

    assert build_manner_line(address_style="vy", response_length="short", humor_enabled=False,
                             tone_kindness=50, tone_directness=50,
                             tone_humor=50, tone_sarcasm=50).startswith(legacy.split(" ")[0])
    # With tone levels the full manner sentence still ends with the priority rule.
    assert "Манера важнее характера" in build_manner_line(
        tone_kindness=50, tone_directness=50, tone_humor=50, tone_sarcasm=50,
    )


def test_all_five_surfaces_carry_tones_and_keep_their_mandatory_rules():
    dish = build_dish_prompt(persona="sarcastic", **TONE_KWARGS)
    assert "Доброта 55/100" in dish
    assert "Сарказм 70/100" in dish
    assert TONE_PRIORITY_RULE in dish
    assert "НОЛЬ ЭМОДЗИ" in dish
    assert "НОЛЬ ЦИФР МАКРОСОВ" in dish
    assert "БЕЛОК - ВСЕГДА ПЛЮС" in dish
    assert "БЕЗОПАСНОСТЬ" in dish
    assert "СТРОГО валидный JSON" in dish

    daily = build_daily_summary_prompt(
        user_goal="lose", targets_line="", totals_line="", meals_line="",
        persona="strict", **TONE_KWARGS,
    )
    assert "Доброта 55/100" in daily
    assert "СТРОГО валидный JSON" in daily
    assert "НОЛЬ ЭМОДЗИ" in daily
    assert "1-3 коротких предложения" in daily
    assert "ЧЕСТНОСТЬ" in daily

    synergy = build_synergy_prompt(
        aggregated={"period_summary": {"days_analyzed": 14}},
        persona="scientist", **TONE_KWARGS,
    )
    assert "Доброта 55/100" in synergy
    assert "строго валидный JSON" in synergy
    assert "overall_score" in synergy
    assert "Все правила анализа" in synergy

    preview = build_workout_preview_prompt(
        [{"name": "Жим лёжа"}], persona="motivator", **TONE_KWARGS,
    )
    assert "Доброта 55/100" in preview
    assert "СТРОГО валидный JSON" in preview
    assert "НОЛЬ ЭМОДЗИ" in preview
    assert "СПИСОК ЗАКРЫТ" in preview
    assert "ВЕС - ИЗ ИСТОРИИ" in preview

    summary = build_workout_summary_prompt(
        session_name="Верх",
        metrics={"duration_seconds": 3000, "tonnage_kg": 1000, "completed_sets": 10,
                 "sets_count": 10, "reps": 80, "top_weight_kg": 60},
        muscle_lines=["- Грудь: 10 подходов"],
        persona="jarvis", **TONE_KWARGS,
    )
    assert "Доброта 55/100" in summary
    assert "СТРОГО валидный JSON" in summary
    assert "НОЛЬ ЭМОДЗИ" in summary
    assert "КОНКРЕТНЫЕ ЦИФРЫ ИЗ КОНТЕКСТА" in summary
    assert "ЧЕСТНОСТЬ" in summary


def test_user_ai_style_reads_tones_and_supports_sparse_test_doubles():
    user = User(
        ai_persona="jarvis",
        ai_address_style="vy",
        ai_response_length="short",
        ai_tone_kindness=45,
        ai_tone_directness=75,
        ai_tone_humor=35,
        ai_tone_sarcasm=40,
    )
    style = user_ai_style(user)
    assert style.tone_kindness == 45
    assert style.tone_directness == 75
    assert style.prompt_kwargs()["tone_humor"] == 35
    assert style.prompt_kwargs()["tone_sarcasm"] == 40

    sparse = SimpleNamespace(ai_persona="kind")
    empty = user_ai_style(sparse)
    assert empty.persona == "kind"
    assert empty.tone_kindness is None
    assert user_ai_style(None).persona is None


def test_service_wrappers_forward_tone_levels():
    import app.services.ai_summary as ai_summary
    import app.services.ai_synergy_service as ai_synergy
    import app.services.ai_vision as ai_vision

    assert "Доброта 77/100" in ai_vision.build_prompt(
        persona="kind", tone_kindness=77,
    )

    meal = Meal(
        dish_name="Овсянка", calories=300.0, protein_g=12.0, fat_g=5.0,
        carbs_g=45.0, eaten_at=None,
    )
    prompt = ai_summary.build_daily_summary_prompt(
        target_date=date(2026, 12, 15),
        totals={"meals_count": 1, "calories": 300.0, "protein_g": 12.0, "fat_g": 5.0,
                "carbs_g": 45.0, "fiber_g": 5.0, "sugar_g": 4.0, "sodium_mg": 300.0},
        meals=[meal],
        persona="mentor",
        tone_directness=88,
    )
    assert "Прямота 88/100" in prompt

    user = SimpleNamespace(
        ai_persona="jarvis",
        ai_persona_custom_text=None,
        ai_address_style="vy",
        ai_response_length="short",
        ai_humor_enabled=None,
        full_name="Иван",
        ai_tone_kindness=45,
        ai_tone_directness=75,
        ai_tone_humor=35,
        ai_tone_sarcasm=40,
    )
    synergy = ai_synergy.build_synergy_prompt(
        user, {"period_summary": {"days_analyzed": 14}}, 7.5,
    )
    assert "Доброта 45/100" in synergy
    assert "Сарказм 40/100" in synergy
