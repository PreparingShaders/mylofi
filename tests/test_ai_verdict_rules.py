"""Mock checks for the ai_verdict rules in app/services/ai_vision.py.

No network: the model is replaced by a canned answer, so these assert the two
halves of the contract - the prompt states the verdict rules for every persona,
and the stored verdict obeys them even when the model ignores them.
"""

import json
import re
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent))

from app.services.ai_vision import (  # noqa: E402
    EMOJI_PATTERN,
    PERSONA_PROMPTS,
    VERDICT_MAX_SENTENCES,
    VERDICT_MIN_SENTENCES,
    _extract_json_object,
    _parse_llm_json,
    _sanitize_verdict,
    _validate_analysis,
    build_prompt,
    count_sentences,
)

TARGETS = {
    "target_calories": 2000,
    "target_protein_g": 150,
    "target_fat_g": 70,
    "target_carbs_g": 220,
}
BALANCE = {"calories": 1200, "protein_g": 80, "fat_g": 40, "carbs_g": 140}

# A model that ignored the brief: emoji, a wall of text, and macro digits.
CHAOTIC_VERDICT = (
    "🥩 Отличный стейк! 😍 Белка выше нормы — красавчик! "
    "Калорийность блюда 720 ккал, белка 62 г. "
    "Жиры выше нормы, это превышение на 18 г. "
    "Углеводы в норме. "
    "Добавь овощи. "
    "Пей воду. "
    "Не жарь в панике. "
    "Сахар не перебарчивай. "
    "Соль в меру. "
    "Жарь на сильном огне. "
    "Отдыхай. "
    "Повтори завтра."
)

GOOD_VERDICT = (
    "Стейк из говядины с овощами гриль — плотный, сытный и с понятным составом. "
    "Белок здесь выше дневной отметки, и это отличная новость для мышц и для сытости. "
    "Как улучшение: добавь свежие овощи и не заправляй блюдо дополнительным маслом."
)

MOCK_ANALYSIS = {
    "dish_name": "Стейк из говядины с овощами гриль",
    "calories": 720.0,
    "protein_g": 62.0,
    "fat_g": 48.0,
    "carbs_g": 14.0,
    "fiber_g": 6.0,
    "sugar_g": 5.0,
    "sodium_mg": 640.0,
    "tags": ["стейк", "мясо", "овощи гриль"],
    "quality_score": 8.6,
    "quality_metrics": [
        {"label": "Белок", "score": 9.5},
        {"label": "Клетчатка", "score": 6.0},
        {"label": "Обработка", "score": 7.0},
    ],
    "ai_verdict": CHAOTIC_VERDICT,
}


def _prompt(persona: str) -> str:
    return build_prompt(
        user_goal="lose",
        targets=TARGETS,
        current_balance=BALANCE,
        user_notes="стейк средней прожарки, овощи гриль",
        persona=persona,
        persona_custom_text="Разговаривай как дед, который любит внуков." if persona == "custom" else None,
    )


# --- rule coverage in the prompt ------------------------------------------------

@pytest.mark.parametrize("persona", sorted(PERSONA_PROMPTS))
def test_prompt_carries_all_five_rules(persona):
    prompt = _prompt(persona)

    # 1. zero emojis - stated as a rule, and the prompt ships none of its own
    assert "НОЛЬ ЭМОДЗИ" in prompt
    assert not EMOJI_PATTERN.search(prompt)

    # 2. dish-analysis focus, numbers stay in the JSON fields
    assert "НОЛЬ ЦИФР МАКРОСОВ" in prompt
    assert "внутренний расчёт" in prompt
    assert "сытость" in prompt
    assert "один совет" in prompt

    # 3. protein surplus is praise, never a scolding
    assert "БЕЛОК - ВСЕГДА ПЛЮС" in prompt
    assert "превышение белка никогда не подаётся как ошибка" in prompt
    assert "мышц" in prompt and "сытости" in prompt

    # 5. exact length: the compatibility verdict is built from the two fields
    assert f"РОВНО {VERDICT_MIN_SENTENCES}-{VERDICT_MAX_SENTENCES} предложения" in prompt
    assert '"ai_verdict"' not in prompt
    assert '"dish_summary"' in prompt
    assert '"dish_description"' in prompt
    assert '"recommendation"' in prompt
    assert "dish_summary — ровно одно короткое предложение" in prompt
    assert "recommendation — ровно одно короткое предложение" in prompt
    # New contract: distinct roles, plain language, fixed criteria, score scale.
    assert "РОЛИ ПОЛЕЙ" in prompt
    assert "ПРОСТОЙ ЯЗЫК ДЛЯ НОВИЧКА" in prompt
    assert 'ровно 3 объекта с полями label' in prompt
    assert '"Белок"' in prompt and '"Клетчатка"' in prompt and '"Обработка"' in prompt
    assert "ШКАЛА ОЦЕНКИ" in prompt
    assert "Не повторяй одну мысль в разных полях" in prompt
    assert "Любые числа в тексте пиши цифрами, а не словами" in prompt
    assert '"300 мл"' in prompt
    assert '"триста миллилитров"' in prompt

    # the persona never overrides any of the above
    assert "Персона и манера влияют только на тон формулировок dish_summary и recommendation" in prompt
    assert "все правила оценки выше действуют в полном объёме" in prompt


def test_prompt_no_longer_tells_the_model_to_quote_macro_numbers():
    """The old brief demanded "превышение на 240 ккал"; that must be gone."""
    prompt = _prompt("strict")
    old_rule = "превышение на 240 ккал"
    rule_line = next(line for line in prompt.splitlines() if old_rule in line)
    assert "запрещено" in rule_line
    assert "белок больше нормы на 18 г" in rule_line

    # the numeric figures themselves are still handed over for the internal maths
    assert "Дневные нормы: 2000 ккал" in prompt
    assert "белки 80 г" in prompt


def test_sarcastic_persona_teases_the_dish_with_friendly_user_jabs():
    sarcastic = PERSONA_PROMPTS["sarcastic"]
    assert "иронией" in sarcastic
    assert "блюдом" in sarcastic
    # Friendly jabs at the user's choices are allowed, but the person is not.
    assert "подколы" in sarcastic
    assert "не насмехайся над личностью" in sarcastic
    assert "не вызывай стыд" in sarcastic
    # J.A.R.V.I.S. is its own voice, not a label for irony
    assert "Джарвиса" not in sarcastic


def test_dish_prompt_keeps_fields_distinct_and_plain_spoken():
    prompt = _prompt("sarcastic")
    assert "1. РОЛИ ПОЛЕЙ" in prompt
    assert "5. СУТЬ ВЕРДИКТА И ОБЪЯСНЕНИЕ" in prompt
    assert "dish_summary — только вердикт" in prompt
    assert "dish_description — состав и порция плюс понятное объяснение" in prompt
    assert "recommendation — один совет" in prompt
    assert "описание объясняет причины, но не пересказывает вердикт и не советует" in prompt
    assert "Нейтральный тон не отменяет оценки" in prompt
    assert "dish_description - простое понятное объяснение состава и его свойств без голоса персоны" in prompt
    assert "высокая степень переработки и лишние жиры" in prompt
    assert "жарка во фритюре и много соли" in prompt
    assert "пользователь должен понять, что именно в блюде хорошо, а что плохо" in prompt


def test_jarvis_persona_is_the_formal_assistant():
    jarvis = PERSONA_PROMPTS["jarvis"]
    assert "J.A.R.V.I.S." in jarvis
    assert "на «вы»" in jarvis
    assert "отчёт" in jarvis


def test_every_persona_has_a_voice_on_every_surface():
    """A key missing from one dictionary would crash that prompt builder."""
    from app.prompts.text import COACH_PERSONA_PROMPTS, SYNERGY_PERSONA_PROMPTS

    assert set(PERSONA_PROMPTS) == set(SYNERGY_PERSONA_PROMPTS) == set(COACH_PERSONA_PROMPTS)
    for prompts in (PERSONA_PROMPTS, SYNERGY_PERSONA_PROMPTS, COACH_PERSONA_PROMPTS):
        assert all(text.strip() for text in prompts.values())


def test_persona_unknown_falls_back_but_keeps_the_rules():
    prompt = _prompt("joke-mode-that-does-not-exist")
    assert PERSONA_PROMPTS["kind"] in prompt
    assert f"РОВНО {VERDICT_MIN_SENTENCES}-{VERDICT_MAX_SENTENCES} предложения" in prompt


# --- the mock meal analysis ----------------------------------------------------

def test_mock_verdict_within_length_keeps_every_sentence():
    assert VERDICT_MIN_SENTENCES <= count_sentences(GOOD_VERDICT) <= VERDICT_MAX_SENTENCES


def test_sanitize_strips_emoji_and_clamps_length():
    sanitized = _sanitize_verdict(CHAOTIC_VERDICT)

    assert not EMOJI_PATTERN.search(sanitized)
    assert count_sentences(sanitized) <= VERDICT_MAX_SENTENCES
    # it is a cut, not a rewrite: the opening judgement survives
    assert sanitized.startswith("Отличный стейк!")


def test_sanitize_leaves_a_compliant_verdict_untouched():
    assert _sanitize_verdict(GOOD_VERDICT) == GOOD_VERDICT


def test_sanitize_keeps_short_verdicts_short():
    short = "Салат с курицей. Белка достаточно."
    assert _sanitize_verdict(short) == short


def test_sanitize_cuts_a_ramble_on_a_sentence_end():
    """A chatty answer is cut at a full stop, never mid-sentence."""
    rambling = " ".join(f"Замечание номер {i} о составе блюда." for i in range(1, 15))
    sanitized = _sanitize_verdict(rambling)
    assert count_sentences(sanitized) == VERDICT_MAX_SENTENCES
    assert sanitized.endswith(f"Замечание номер {VERDICT_MAX_SENTENCES} о составе блюда.")


def test_sanitize_does_not_split_a_punctuation_less_run():
    """No sentence ends to cut on, so nothing is thrown away mid-thought."""
    rambling = " ".join(f"Мысль номер {i}" for i in range(1, 15))
    assert _sanitize_verdict(rambling) == rambling


def test_validate_analysis_sanitizes_the_stored_verdict():
    result = _validate_analysis(dict(MOCK_ANALYSIS))
    verdict = result["ai_verdict"]

    assert not EMOJI_PATTERN.search(verdict)
    assert count_sentences(verdict) <= VERDICT_MAX_SENTENCES
    assert verdict.startswith("Отличный стейк!")
    # the numeric payload is untouched - only the prose verdict was rewritten
    assert result["calories"] == 720.0
    assert result["protein_g"] == 62.0
    assert result["quality_score"] == 8.6


def test_validate_analysis_rejects_a_verdict_that_is_only_emoji():
    payload = dict(MOCK_ANALYSIS, ai_verdict="😋🔥🥩")
    with pytest.raises(ValueError, match="dish_summary"):
        _validate_analysis(payload)


def test_validate_analysis_rejects_a_payload_without_any_dish_text():
    payload = dict(MOCK_ANALYSIS)
    del payload["ai_verdict"]
    with pytest.raises(ValueError, match="dish_summary"):
        _validate_analysis(payload)


# --- JSON extraction from a chatty free model ----------------------------------

def test_parse_accepts_fenced_json():
    raw = "```json\n" + json.dumps(MOCK_ANALYSIS, ensure_ascii=False) + "\n```"
    assert _parse_llm_json(raw)["dish_name"] == MOCK_ANALYSIS["dish_name"]


def test_parse_recovers_json_wrapped_in_prose():
    raw = "Конечно! Вот разбор блюда:\n" + json.dumps(MOCK_ANALYSIS, ensure_ascii=False) + "\nПриятного аппетита."
    assert _parse_llm_json(raw)["protein_g"] == 62.0


def test_extract_json_object_returns_none_without_an_object():
    assert _extract_json_object("извините, я не смог разобрать фото") is None


def test_parse_still_raises_on_unparsable_text():
    with pytest.raises(json.JSONDecodeError):
        _parse_llm_json("наверное это салат")


def test_parse_keeps_the_complete_fields_when_the_answer_is_cut_off():
    """Hitting the output-token limit must not throw the analysis away.

    The response ends inside the verdict string, so a plain parse reports
    "Unterminated string" even though every figure before it is intact.
    """
    raw = "```json\n" + json.dumps(MOCK_ANALYSIS, ensure_ascii=False)[:-40]
    parsed = _parse_llm_json(raw)

    assert parsed["dish_name"] == MOCK_ANALYSIS["dish_name"]
    assert parsed["protein_g"] == MOCK_ANALYSIS["protein_g"]
    assert parsed["ai_verdict"].startswith(MOCK_ANALYSIS["ai_verdict"][:20])


def test_parse_closes_a_dangling_key_with_null():
    parsed = _parse_llm_json('{"dish_name": "Салат", "calories":')
    assert parsed == {"dish_name": "Салат", "calories": None}


# --- a prompt is prose, not a template: no stray markup -----------------------

def test_prompt_has_no_unrendered_braces():
    prompt = _prompt("kind")
    assert "{" in prompt and "}" in prompt
    # the JSON sample in the prompt must be real JSON, not a doubled-brace template
    assert "{{" not in prompt and "}}" not in prompt
    assert re.search(r'"quality_metrics": \[\s*{', prompt)