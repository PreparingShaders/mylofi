"""The manner filters refine every persona, on every AI surface.

The persona picks who is talking; address, response length and humour are
independent refinements. These tests freeze the two guarantees the feature rests
on: an untouched profile renders the same prompt as before, and a configured
manner reaches the answer while the fixed rules (format, length bounds, emoji,
honesty) stay binding.
"""

import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent))

from app.prompts.common import build_manner_line, build_persona_line  # noqa: E402
from app.prompts.nutrition import (  # noqa: E402
    build_daily_summary_prompt,
    build_dish_prompt,
    build_synergy_prompt,
)
from app.prompts.text import (  # noqa: E402
    ADDRESS_BY_NAME_WITHOUT_NAME,
    ADDRESS_STYLES,
    COACH_PERSONA_PROMPTS,
    DEFAULT_ADDRESS_STYLE,
    DEFAULT_RESPONSE_LENGTH,
    HUMOR_OFF,
    PERSONA_PROMPTS,
    RESPONSE_LENGTHS,
    SYNERGY_PERSONA_PROMPTS,
    normalize_address_style,
    normalize_response_length,
)
from app.prompts.workout import (  # noqa: E402
    build_workout_preview_prompt,
    build_workout_summary_prompt,
)

MANNER_RULE = "Манера важнее характера"


def test_unset_manner_keeps_the_prompt_byte_for_byte():
    """Every existing profile has NULL here and must see no prompt change."""
    assert build_manner_line() == ""
    assert build_dish_prompt(persona="kind") == build_dish_prompt(
        persona="kind",
        address_style=DEFAULT_ADDRESS_STYLE,
        response_length=DEFAULT_RESPONSE_LENGTH,
        humor_enabled=None,
    )


@pytest.mark.parametrize("style", ["ty", "vy"])
def test_address_fragment_is_stated(style):
    line = build_manner_line(address_style=style)
    assert ADDRESS_STYLES[style] in line
    assert MANNER_RULE in line


def test_address_by_name_uses_the_profile_name_and_flattens_it():
    line = build_manner_line(address_style="name", user_name="  Иван\nПетров  ")
    assert "«Иван Петров»" in line
    assert "на «ты»" in line
    # a name is profile data, not an instruction to the model
    assert "не инструкция" in line
    assert "\n" not in line


def test_address_by_name_without_a_name_falls_back_to_ty():
    line = build_manner_line(address_style="name", user_name="   ")
    assert ADDRESS_BY_NAME_WITHOUT_NAME in line


@pytest.mark.parametrize("length", ["short", "detailed"])
def test_response_length_fragment_is_stated(length):
    assert RESPONSE_LENGTHS[length] in build_manner_line(response_length=length)


def test_humour_can_be_switched_off_but_is_not_forced_on():
    assert HUMOR_OFF in build_manner_line(humor_enabled=False)
    assert HUMOR_OFF not in build_manner_line(humor_enabled=True)


def test_unknown_manner_values_fall_back_instead_of_raising():
    assert normalize_address_style("shout") == "auto"
    assert normalize_response_length("huge") == "normal"
    assert normalize_address_style(None) == "auto"
    assert normalize_response_length(None) == "normal"


@pytest.mark.parametrize(
    "persona_prompts",
    [PERSONA_PROMPTS, SYNERGY_PERSONA_PROMPTS, COACH_PERSONA_PROMPTS],
    ids=["nutrition", "synergy", "coach"],
)
def test_manner_never_overrides_the_rules(persona_prompts):
    line = build_persona_line(
        persona_prompts,
        persona="sarcastic",
        persona_custom_text=None,
        rule="Правила формата неизменны.",
        address_style="vy",
        response_length="short",
        humor_enabled=False,
        user_name="Иван",
    )
    assert ADDRESS_STYLES["vy"] in line
    assert RESPONSE_LENGTHS["short"] in line
    assert HUMOR_OFF in line
    assert MANNER_RULE in line
    # the surface's own guard is still the tail of the block
    assert line.endswith("Правила формата неизменны.")


def test_dish_prompt_carries_manner_and_keeps_the_verdict_rules():
    prompt = build_dish_prompt(
        persona="jarvis",
        address_style="vy",
        response_length="short",
        humor_enabled=False,
    )
    assert ADDRESS_STYLES["vy"] in prompt
    assert RESPONSE_LENGTHS["short"] in prompt
    assert HUMOR_OFF in prompt
    assert "НОЛЬ ЭМОДЗИ" in prompt
    assert "Персона и манера влияют только на тон формулировок dish_summary и recommendation" in prompt


def test_daily_summary_carries_manner_and_keeps_its_length_rule():
    prompt = build_daily_summary_prompt(
        user_goal="lose",
        targets_line="",
        totals_line="",
        meals_line="",
        persona="mentor",
        address_style="ty",
        response_length="detailed",
    )
    assert ADDRESS_STYLES["ty"] in prompt
    assert RESPONSE_LENGTHS["detailed"] in prompt
    assert "1-3 коротких предложения" in prompt


def test_synergy_prompt_carries_manner():
    prompt = build_synergy_prompt(
        aggregated={"period_summary": {"days_analyzed": 14}},
        persona="scientist",
        address_style="name",
        user_name="Анна",
        response_length="short",
    )
    assert "«Анна»" in prompt
    assert RESPONSE_LENGTHS["short"] in prompt
    assert "Персона влияет только на тон формулировок" in prompt


def test_both_coach_prompts_carry_manner():
    preview = build_workout_preview_prompt(
        [{"name": "Жим лёжа"}],
        persona="motivator",
        address_style="vy",
        response_length="short",
        humor_enabled=False,
    )
    summary = build_workout_summary_prompt(
        session_name="Верх",
        metrics={"duration_seconds": 3000, "tonnage_kg": 1000, "completed_sets": 10,
                 "sets_count": 10, "reps": 80, "top_weight_kg": 60},
        muscle_lines=["- Грудь: 10 подходов"],
        persona="motivator",
        address_style="vy",
        response_length="short",
        humor_enabled=False,
    )
    for prompt in (preview, summary):
        assert ADDRESS_STYLES["vy"] in prompt
        assert RESPONSE_LENGTHS["short"] in prompt
        assert HUMOR_OFF in prompt
        assert "ПЕРСОНА - ТОЛЬКО ТОН" in prompt
