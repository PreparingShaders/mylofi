"""Mock checks for the daily recap rules in app/services/ai_summary.py.

No network and no database: the model is replaced by a canned answer and the
session is a stub that replays canned rows, so these assert the two halves of the
contract - the prompt states the rules for every persona and carries the day it is
about, and the stored recap obeys the rules even when the model ignores them. The
day's figures are the other half: they are summed by SQL and handed over as they
are, so the recap can only talk about them.
"""

import json
import sys
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from types import SimpleNamespace

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent))

import app.services.ai_summary as ai_summary  # noqa: E402
from app.services.ai_summary import (  # noqa: E402
    MAX_MEALS_IN_PROMPT,
    MAX_STRUCTURED_ITEM_CHARS,
    REASON_DAY_NOT_FINISHED,
    REASON_FAILED,
    REASON_GENERATING,
    _summary_payload,
    SUMMARY_MAX_SENTENCES,
    SUMMARY_MIN_SENTENCES,
    _validate_daily_summary,
    _validate_daily_summary_against_totals,
    build_daily_summary_prompt,
    get_or_create_daily_summary,
    load_day_totals,
    store_daily_summary,
)
from app.services.ai_vision import EMOJI_PATTERN, PERSONA_PROMPTS, count_sentences  # noqa: E402
from app.services.nutrition import local_day_of, utcnow  # noqa: E402

DAY = date(2026, 10, 3)
TARGETS = {
    "target_calories": 2000,
    "target_protein_g": 150,
    "target_fat_g": 70,
    "target_carbs_g": 220,
}

GOOD_SUMMARY = (
    "День вышел плотным по калориям и жирам, а вот белка и клетчатки не хватило. "
    "В обед была пицца — вероятно, она и помешала уложиться в план; на завтра начни день с овощей и добавь белок."
)

# A model that ignored the brief: emoji and an essay instead of one paragraph.
CHAOTIC_SUMMARY = " ".join(
    ["🥩 День так себе. 😍"]
    + [f"Замечание номер {i} о том, как распределился день по времени." for i in range(1, 12)]
)


def _totals(**overrides):
    """Day figures as SQL hands them over, for the prompt builders below."""
    totals = {
        "meals_count": 0,
        "calories": 0.0,
        "protein_g": 0.0,
        "fat_g": 0.0,
        "carbs_g": 0.0,
        "fiber_g": 0.0,
        "sugar_g": 0.0,
        "sodium_mg": 0.0,
    }
    totals.update(overrides)
    return totals


def _meal(hour: int, calories: float = 500.0, protein: float = 30.0):
    return SimpleNamespace(
        dish_name=f"Блюдо в {hour}:00",
        eaten_at=datetime(2026, 10, 3, hour, tzinfo=timezone.utc),
        calories=calories,
        protein_g=protein,
        fat_g=20.0,
        carbs_g=60.0,
        fiber_g=6.0,
        sugar_g=5.0,
        sodium_mg=400.0,
    )


def _prompt(persona: str, meals=None) -> str:
    meals = meals if meals is not None else [_meal(9), _meal(13), _meal(19)]
    return build_daily_summary_prompt(
        target_date=DAY,
        totals=_totals(
            meals_count=len(meals),
            calories=sum(m.calories or 0 for m in meals),
            protein_g=sum(m.protein_g or 0 for m in meals),
            fat_g=sum(m.fat_g or 0 for m in meals),
            carbs_g=sum(m.carbs_g or 0 for m in meals),
            fiber_g=sum(m.fiber_g or 0 for m in meals),
            sugar_g=sum(m.sugar_g or 0 for m in meals),
            sodium_mg=sum(m.sodium_mg or 0 for m in meals),
        ),
        meals=meals,
        tz_offset_minutes=0,
        user_goal="lose",
        targets=TARGETS,
        persona=persona,
        persona_custom_text="Разговаривай как дед, который любит внуков." if persona == "custom" else None,
    )


def _row(**overrides):
    """One aggregate row as SQLAlchemy hands it back: named columns, not a dict."""
    return SimpleNamespace(**_totals(**overrides))


class _FakeResult:
    """Canned answer for one `execute`, in either shape the service reads."""

    def __init__(self, row=None, scalar=None):
        self._row = row
        self._scalar = scalar

    def one(self):
        return self._row

    def scalar_one_or_none(self):
        return self._scalar


class _StubSession:
    """Session stand-in that replays canned results and records its statements."""

    def __init__(self, *results):
        self.results = list(results)
        self.statements = []

    async def execute(self, statement):
        self.statements.append(statement)
        return self.results.pop(0)

    async def rollback(self):
        pass


def _stored_recap(details_json=None):
    return SimpleNamespace(
        summary_text=GOOD_SUMMARY,
        overall_score=7.5,
        ai_persona="kind",
        details_json=details_json,
    )


# --- the prompt states the contract --------------------------------------------

@pytest.mark.parametrize("persona", sorted(PERSONA_PROMPTS))
def test_prompt_carries_the_rules_for_every_persona(persona):
    prompt = _prompt(persona)

    assert "НОЛЬ ЭМОДЗИ" in prompt
    assert not EMOJI_PATTERN.search(prompt)
    assert "НИКАКИХ СПИСКОВ И РАЗМЕТОК" in prompt
    assert "ЧЕСТНОСТЬ" in prompt
    assert "БЕЛОК - ВСЕГДА ПЛЮС" in prompt
    assert "1-3 коротких предложения" in prompt
    assert "Персона влияет только на тон формулировок summary_text и next_step" in prompt
    # The old "no digits" rule is gone, but the recap is now a short verdict
    # rather than a full numeric report.
    assert "НИ ОДНОЙ ЦИФРЫ В summary_text" not in prompt
    assert "О БАЗОВОМ ОБРАЩЕНИИ" in prompt
    assert "Клиент," in prompt
    assert "Пользователь," in prompt
    assert "Атлет," in prompt
    assert "ТОЧНЫЕ ЦИФРЫ" in prompt
    assert "1-2 ключевых чисел" in prompt
    assert "Не перечисляй все показатели" in prompt
    assert "ВНУТРЕННИЙ РАЗБОР" in prompt
    assert "СОДЕРЖАНИЕ (summary_text)" in prompt
    assert "СОВЕТ НА ЗАВТРА" in prompt
    assert "ОЦЕНКА overall_score" in prompt
    assert "ЛЁГКОСТЬ" in prompt
    assert "ЧИСЛА ЦИФРАМИ" in prompt
    assert "не меняют факты" in prompt or "одинаковы при любой персоне" in prompt


def test_prompt_carries_the_day_it_is_about():
    prompt = _prompt("kind", meals=[_meal(8, calories=420.0, protein=31.0), _meal(19, calories=810.0, protein=54.0)])

    # The day, its totals and every dish are in the prompt: the model has no
    # other way to know what it is summarising.
    assert "Дата итога: 3 окт 2026." in prompt
    assert "3 окт 2026" in prompt
    assert "Итого за 3 окт 2026 (2 приёмов пищи)" in prompt
    assert "1230 ккал" in prompt
    assert "белки 85 г" in prompt
    assert "- 08:00: Блюдо в 8:00: 420 ккал" in prompt
    assert "- 19:00: Блюдо в 19:00: 810 ккал" in prompt


def test_prompt_carries_the_system_comparison_against_targets():
    prompt = _prompt("kind", meals=[_meal(9, calories=500.0, protein=30.0)])

    assert "Сверка с дневными нормами" in prompt
    assert "калории 500 из 2000 ккал (осталось 1500 ккал)" in prompt
    assert "белки 30 из 150 г (недобор 120 г)" in prompt
    assert "жиры 20 из 70 г (осталось 50 г)" in prompt
    assert "углеводы 60 из 220 г (осталось 160 г)" in prompt


def test_prompt_comparison_includes_reference_nutrients():
    full_targets = {
        **TARGETS,
        "target_fiber_g": 25,
        "target_sugar_g": 50,
        "target_sodium_mg": 2000,
    }
    prompt = build_daily_summary_prompt(
        target_date=DAY,
        totals=_totals(
            meals_count=1,
            calories=580.0,
            protein_g=65.0,
            fat_g=8.0,
            carbs_g=62.0,
            fiber_g=12.0,
            sugar_g=18.0,
            sodium_mg=1400.0,
        ),
        meals=[_meal(13)],
        user_goal="lose",
        targets=full_targets,
    )

    assert "Сверка с дневными нормами" in prompt
    assert "клетчатка 12 из 25 г (осталось 13 г)" in prompt
    assert "свободный сахар 18 из 50 г (осталось 32 г)" in prompt
    assert "натрий 1400 из 2000 мг (осталось 600 мг)" in prompt
    assert "Дата итога: 3 окт 2026." in prompt


def test_validator_accepts_figures_derived_from_the_day_context():
    totals = _totals(
        meals_count=2,
        calories=2410.0,
        protein_g=164.0,
        fat_g=100.0,
        carbs_g=251.0,
        fiber_g=12.0,
        sugar_g=54.0,
        sodium_mg=3120.0,
    )
    targets = {
        "target_calories": 2600,
        "target_protein_g": 150,
        "target_fat_g": 80,
        "target_carbs_g": 300,
        "target_fiber_g": 25,
        "target_sugar_g": 60,
        "target_sodium_mg": 2000,
    }
    text = (
        "За 23 декабря ты набрал 2410 ккал из 2600, а жиры вышли за норму: 100 из 80 г. "
        "Белка набралось 164 г из 150 г, зато клетчатки 12 из 25 г — не хватает 13 г. "
        "В обед ты съел блюдо на 600 ккал, а натрий закрыл 3120 мг из 2000 мг; на завтра добавь овощей."
    )
    validate = _validate_daily_summary_against_totals(
        totals, targets, meals=[_meal(13, calories=600.0)], trends=None
    )

    result = validate({"summary_text": text, "overall_score": 5.0})
    assert result["summary_text"] == text


def test_validator_rejects_an_invented_figure():
    totals = _totals(meals_count=1, calories=1200.0, fat_g=40.0)
    targets = {"target_calories": 2000, "target_fat_g": 80}
    validate = _validate_daily_summary_against_totals(
        totals, targets, meals=[_meal(13, calories=1200.0)], trends=None
    )

    with pytest.raises(ValueError, match="calorie figure does not match the day context"):
        validate(
            {
                "summary_text": "За 23 декабря ты съел 900 ккал в обед и не уложился в план.",
                "overall_score": 5.0,
            }
        )


def test_validator_accepts_trend_average_figures():
    totals = _totals(meals_count=2, calories=2410.0)
    targets = {"target_calories": 2600}
    trends = {
        "windows": {
            7: {
                "days_with_meals": 5,
                "avg_calories": 2300,
            }
        }
    }
    validate = _validate_daily_summary_against_totals(
        totals, targets, meals=[_meal(13, calories=600.0)], trends=trends
    )

    text = (
        "За 23 декабря ты набрал 2410 ккал при норме 2600, а жиры и углеводы остались в пределах плана. "
        "Белок помог удержать сытость и поддержать мышцы. "
        "Средний калораж за неделю — 2300 ккал, так что день близок к привычному; на завтра сохрани ровный режим."
    )
    result = validate({"summary_text": text, "overall_score": 7.0})
    assert result["summary_text"] == text


def test_prompt_reports_which_meals_it_left_out():
    meals = [_meal(hour) for hour in range(0, 24)]
    prompt = _prompt("kind", meals=meals)

    assert len(meals) > MAX_MEALS_IN_PROMPT
    assert f"(показаны последние {MAX_MEALS_IN_PROMPT} из {len(meals)} приёмов" in prompt
    # The totals still cover the whole day, so a truncated list cannot mislead.
    assert f"({len(meals)} приёмов пищи)" in prompt


def test_prompt_says_so_when_the_day_carries_no_meals():
    prompt = build_daily_summary_prompt(
        target_date=DAY,
        totals=_totals(),
        meals=[],
        user_goal=None,
        targets=None,
    )

    assert "0 приёмов пищи" in prompt
    assert "Дневные нормы пользователя не заданы" in prompt
    assert "не определена" in prompt


def test_prompt_uses_the_persona_and_its_custom_wording():
    custom = _prompt("custom")
    assert "Пользовательский стиль" in custom
    assert "дед" in custom

    # An unknown persona falls back to the default voice, rules intact.
    fallback = _prompt("joke-mode-that-does-not-exist")
    assert PERSONA_PROMPTS["kind"] in fallback
    assert "1-3 коротких предложения" in fallback


# --- the stored recap obeys the rules ------------------------------------------

def test_validate_strips_emoji_and_clamps_length():
    result = _validate_daily_summary(
        {"summary_text": CHAOTIC_SUMMARY, "overall_score": 8.4}
    )
    summary = result["summary_text"]

    assert not EMOJI_PATTERN.search(summary)
    assert count_sentences(summary) <= SUMMARY_MAX_SENTENCES
    # it is a cut, not a rewrite: the opening judgement survives
    assert summary.startswith("День так себе.")
    assert result["overall_score"] == 8.4


def test_validate_leaves_a_compliant_recap_untouched():
    result = _validate_daily_summary(
        {"summary_text": GOOD_SUMMARY, "overall_score": 7.5}
    )

    assert result["summary_text"] == GOOD_SUMMARY
    assert SUMMARY_MIN_SENTENCES <= count_sentences(GOOD_SUMMARY) <= SUMMARY_MAX_SENTENCES


def test_validate_normalises_a_zero_to_one_score():
    """Models answer 0-1 or 1-10 for the same judgement; both must print as 1-10."""
    result = _validate_daily_summary({"summary_text": GOOD_SUMMARY, "overall_score": 0.78})
    assert result["overall_score"] == pytest.approx(7.8)


def test_validate_clamps_an_out_of_range_score():
    assert _validate_daily_summary({"summary_text": GOOD_SUMMARY, "overall_score": 42})["overall_score"] == 4.2
    assert _validate_daily_summary({"summary_text": GOOD_SUMMARY, "overall_score": -3})["overall_score"] == 1.0


def test_validate_rejects_a_recap_that_is_only_emoji():
    with pytest.raises(ValueError, match="empty after removing emoji"):
        _validate_daily_summary({"summary_text": "😋🔥🥩", "overall_score": 7.0})


def test_validate_rejects_a_recap_without_text():
    with pytest.raises(ValueError, match="Missing required field: summary_text"):
        _validate_daily_summary({"overall_score": 7.0})


def test_validate_rejects_a_recap_without_a_score():
    with pytest.raises(ValueError, match="Missing required field: overall_score"):
        _validate_daily_summary({"summary_text": GOOD_SUMMARY})


def test_empty_prose_is_not_a_recap():
    with pytest.raises(ValueError, match="non-empty string"):
        _validate_daily_summary({"summary_text": "   ", "overall_score": 7.0})


# --- structured verdict sections ----------------------------------------------

def test_validate_sanitizes_structured_sections():
    result = _validate_daily_summary(
        {
            "summary_text": GOOD_SUMMARY,
            "overall_score": 7.5,
            "strengths": ["  🥩 Белка хватило ", "", "Овощи были на месте"],
            # A bare string is accepted like a one-item array.
            "attention": "Соли многовато",
            # `{text, tone}` is the shape other AI surfaces use; the recap only
            # needs the text, and the duplicate plus the third risk are dropped.
            "risks": [
                {"text": "Жиры выше нормы"},
                "Жиры выше нормы",
                "Сахар высокий",
                "Третий риск",
            ],
            "next_step": "  Добавь овощи в обед 😊 ",
        }
    )

    assert result["strengths"] == ["Белка хватило", "Овощи были на месте"]
    assert result["attention"] == ["Соли многовато"]
    assert result["risks"] == ["Жиры выше нормы", "Сахар высокий"]
    assert result["next_step"] == "Добавь овощи в обед"


def test_validate_defaults_missing_sections_to_empty():
    result = _validate_daily_summary({"summary_text": GOOD_SUMMARY, "overall_score": 7.5})

    assert result["strengths"] == []
    assert result["attention"] == []
    assert result["risks"] == []
    assert result["next_step"] is None


def test_validate_caps_a_runaway_section_item():
    result = _validate_daily_summary(
        {
            "summary_text": GOOD_SUMMARY,
            "overall_score": 7.5,
            "strengths": ["очень длинная мысль " * 40],
        }
    )

    assert len(result["strengths"][0]) <= MAX_STRUCTURED_ITEM_CHARS


def test_prompt_asks_for_the_short_verdict_contract():
    prompt = _prompt("kind")

    assert '"summary_text"' in prompt
    assert '"overall_score"' in prompt
    assert '"next_step"' in prompt
    assert '"strengths"' not in prompt
    assert '"attention"' not in prompt
    assert '"risks"' not in prompt
    assert "1-3 коротких предложения" in prompt
    assert "СОВЕТ НА ЗАВТРА" in prompt


# --- day bookkeeping -----------------------------------------------------------

@pytest.mark.asyncio
async def test_totals_are_summed_by_the_database():
    """The figures are arithmetic, so the query is what has to be right."""
    session = _StubSession(_FakeResult(row=_row(meals_count=2, calories=1230.0, protein_g=85.0)))

    totals = await load_day_totals(session, user_id=7, target_date=DAY)

    assert totals["meals_count"] == 2
    assert totals["calories"] == 1230.0
    assert totals["protein_g"] == 85.0

    sql = str(session.statements[0])
    # The day is summed in SQL over the analysed meals of that user and day, so a
    # figure can only be wrong if the query is wrong.
    assert "sum(meals.calories)" in sql
    assert "sum(meals.protein_g)" in sql
    assert "count(meals.id)" in sql
    assert "meals.user_id" in sql
    assert "meals.eaten_at" in sql
    assert "meals.status" in sql


@pytest.mark.asyncio
async def test_a_day_without_figures_reads_as_zero():
    """coalesce, not None: a day with no analysed meal is still a day of zeros."""
    session = _StubSession(
        _FakeResult(row=_row(meals_count=0, calories=0, protein_g=0, fat_g=None))
    )

    totals = await load_day_totals(session, user_id=7, target_date=DAY)

    assert totals["calories"] == 0.0
    assert totals["protein_g"] == 0.0
    assert totals["fat_g"] == 0.0


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("stored_persona", "expected_persona"),
    [("sarcastic", "sarcastic"), ("retired", "kind")],
)
async def test_stored_recap_keeps_the_persona_it_was_written_in(
    stored_persona, expected_persona
):
    """The writer resolves the persona key, falling back for an unusable one.

    Regression: this line once called a helper that was never imported, so every
    background recap failed with a NameError after the model had already answered
    and the day was left without its stored summary.
    """

    class _StoreSession(_StubSession):
        def __init__(self):
            super().__init__(_FakeResult(scalar=None))
            self.added = []

        def add(self, obj):
            self.added.append(obj)

        async def commit(self):
            pass

        async def refresh(self, obj):
            pass

    db = _StoreSession()
    user = SimpleNamespace(id=7, ai_persona=stored_persona)
    payload = {"summary_text": GOOD_SUMMARY, "overall_score": 7.5}

    summary = await store_daily_summary(db, user, DAY, payload)

    assert summary.ai_persona == expected_persona
    assert summary.summary_text == GOOD_SUMMARY
    assert db.added == [summary]


@pytest.mark.asyncio
async def test_response_carries_the_exact_day_totals():
    session = _StubSession(
        _FakeResult(scalar=_stored_recap()),
        _FakeResult(row=_row(meals_count=3, calories=2410.0, protein_g=164.0, fat_g=95.0)),
    )
    user = SimpleNamespace(id=7)

    payload = await get_or_create_daily_summary(session, user, DAY)

    assert payload["available"] is True
    assert payload["summary_text"] == GOOD_SUMMARY
    # The numbers a client renders next to the recap come from the same sums the
    # prompt was given, so the two can never disagree.
    assert payload["totals"]["calories"] == 2410.0
    assert payload["totals"]["protein_g"] == 164.0


@pytest.mark.asyncio
async def test_response_carries_the_structured_sections():
    details = json.dumps(
        {
            "strengths": ["Белка хватило", "Овощи были на месте"],
            "attention": ["Соли многовато"],
            "risks": ["Жиры выше нормы"],
            "next_step": "Добавь овощи в обед",
        },
        ensure_ascii=False,
    )
    session = _StubSession(
        _FakeResult(scalar=_stored_recap(details_json=details)),
        _FakeResult(row=_row(meals_count=2, calories=1800.0)),
    )

    payload = await get_or_create_daily_summary(session, SimpleNamespace(id=7), DAY)

    assert payload["strengths"] == ["Белка хватило", "Овощи были на месте"]
    assert payload["attention"] == ["Соли многовато"]
    assert payload["risks"] == ["Жиры выше нормы"]
    assert payload["next_step"] == "Добавь овощи в обед"


@pytest.mark.asyncio
async def test_malformed_stored_details_fall_back_to_prose():
    session = _StubSession(
        _FakeResult(scalar=_stored_recap(details_json="{not json")),
        _FakeResult(row=_row(meals_count=1, calories=530.0)),
    )

    payload = await get_or_create_daily_summary(session, SimpleNamespace(id=7), DAY)

    assert payload["available"] is True
    assert payload["summary_text"] == GOOD_SUMMARY
    assert payload["strengths"] == []
    assert payload["attention"] == []
    assert payload["risks"] == []
    assert payload["next_step"] is None


@pytest.mark.asyncio
async def test_store_persists_the_structured_sections():
    class _StoreSession(_StubSession):
        def __init__(self):
            super().__init__(_FakeResult(scalar=None))
            self.added = []

        def add(self, obj):
            self.added.append(obj)

        async def commit(self):
            pass

        async def refresh(self, obj):
            pass

    db = _StoreSession()
    user = SimpleNamespace(id=7, ai_persona="kind")

    summary = await store_daily_summary(
        db,
        user,
        DAY,
        {
            "summary_text": GOOD_SUMMARY,
            "overall_score": 7.5,
            "strengths": ["Белка хватило"],
            "attention": ["Соли многовато"],
            "risks": [],
            "next_step": "Добавь овощи в обед",
            "prompt_version": "daily-test.1",
        },
    )

    stored = json.loads(summary.details_json)
    assert stored["strengths"] == ["Белка хватило"]
    assert stored["attention"] == ["Соли многовато"]
    assert stored["risks"] == []
    assert stored["next_step"] == "Добавь овощи в обед"
    assert summary.prompt_version == "daily-test.1"


@pytest.mark.asyncio
async def test_totals_are_answered_even_when_there_is_no_recap():
    """An empty card still carries the day's exact figures."""
    session = _StubSession(
        _FakeResult(scalar=None),
        _FakeResult(row=_row(meals_count=1, calories=530.0)),
    )
    user = SimpleNamespace(id=7)

    payload = await get_or_create_daily_summary(session, user, local_day_of(utcnow(), 0))

    assert payload["available"] is False
    assert payload["reason"] == REASON_DAY_NOT_FINISHED
    assert payload["totals"]["calories"] == 530.0


@pytest.mark.asyncio
async def test_a_day_with_nothing_eaten_sums_to_nothing():
    """A meal whose macros were never analysed contributes nothing, and stays a number."""
    session = _StubSession(
        _FakeResult(row=_row(meals_count=1, calories=0, protein_g=0, fat_g=0, carbs_g=0)),
    )

    totals = await load_day_totals(session, user_id=7, target_date=DAY)

    assert totals["meals_count"] == 1
    assert all(isinstance(totals[key], float) for key in ("calories", "protein_g", "fat_g", "carbs_g"))


def test_prompt_requires_exact_numbers_when_mentioned():
    """Any figure the short recap mentions must come from the day's context."""
    for persona in sorted(PERSONA_PROMPTS):
        prompt = _prompt(persona)

        assert "ТОЧНЫЕ ЦИФРЫ" in prompt
        assert "посчитано точно по базе" in prompt
        assert "1-2 ключевых чисел" in prompt
        assert "НИ ОДНОЙ ЦИФРЫ В summary_text" not in prompt


def test_prompt_forbids_dry_address_and_allows_direct_you():
    """No "Клиент," / "Пользователь," / "Атлет," — address straight to "ты"."""
    for persona in sorted(PERSONA_PROMPTS):
        prompt = _prompt(persona)

        assert "О БАЗОВОМ ОБРАЩЕНИИ" in prompt
        assert '"Клиент,"' in prompt
        assert '"Пользователь,"' in prompt
        assert '"Атлет,"' in prompt


def test_meal_times_are_read_in_the_clients_own_clock():
    """A 23:00 UTC meal eaten at UTC+3 belongs to the next local morning."""
    meal = _meal(23)
    utc_prompt = build_daily_summary_prompt(
        target_date=DAY, totals=_totals(meals_count=1), meals=[meal], tz_offset_minutes=0
    )
    # UTC+3 arrives as -180 (Date.getTimezoneOffset counts minutes behind UTC).
    local_prompt = build_daily_summary_prompt(
        target_date=DAY, totals=_totals(meals_count=1), meals=[meal], tz_offset_minutes=-180
    )

    assert "- 23:00: Блюдо в 23:00" in utc_prompt
    assert "- 02:00: Блюдо в 23:00" in local_prompt


def test_reason_for_a_day_that_has_not_finished_is_about_tomorrow():
    assert "завтра" in REASON_DAY_NOT_FINISHED


def test_payload_marks_generating_explicitly_not_only_by_reason_text():
    generating = _summary_payload(None, DAY, available=False, reason=REASON_GENERATING)
    failed = _summary_payload(None, DAY, available=False, reason=REASON_FAILED)

    assert generating["generating"] is True
    assert failed["generating"] is False


def test_payload_marks_a_recap_written_by_an_older_prompt_as_outdated():
    from app.prompts.versions import DAILY_PROMPT_VERSION

    old = SimpleNamespace(
        summary_text=GOOD_SUMMARY,
        overall_score=7.5,
        ai_persona="kind",
        details_json=None,
        prompt_version="daily-2026-12-26.1",
    )
    current = SimpleNamespace(
        summary_text=GOOD_SUMMARY,
        overall_score=7.5,
        ai_persona="kind",
        details_json=None,
        prompt_version=DAILY_PROMPT_VERSION,
    )
    empty = _summary_payload(None, DAY, available=False, reason=REASON_FAILED)

    old_payload = _summary_payload(old, DAY, available=True, reason=None)
    current_payload = _summary_payload(current, DAY, available=True, reason=None)
    assert old_payload["prompt_version"] == "daily-2026-12-26.1"
    assert old_payload["prompt_outdated"] is True
    assert current_payload["prompt_version"] == DAILY_PROMPT_VERSION
    assert current_payload["prompt_outdated"] is False
    assert empty["prompt_outdated"] is False


@pytest.mark.asyncio
async def test_failed_day_does_not_auto_enqueue_another_job():
    day = local_day_of(utcnow(), 0) - timedelta(days=1)
    ai_summary._mark_daily_summary_failed(7, day)
    try:
        session = _StubSession(
            _FakeResult(scalar=None),
            _FakeResult(row=_row(meals_count=1, calories=530.0)),
        )
        payload = await get_or_create_daily_summary(session, SimpleNamespace(id=7), day)

        assert payload["available"] is False
        assert payload["reason"] == REASON_FAILED
    finally:
        ai_summary._clear_daily_summary_failed(7, day)


@pytest.mark.asyncio
async def test_active_daily_summary_job_dedupes_by_user_and_day():
    from app.services.job_queue import has_active_daily_summary_job

    class _Rows:
        def __init__(self, rows):
            self._rows = rows

        def all(self):
            return self._rows

    class _FakeSession:
        def __init__(self, rows):
            self.rows = rows

        async def execute(self, statement):
            return _Rows(self.rows)

    rows = [
        (1, json.dumps({"user_id": 7, "target_date": DAY.isoformat()})),
        (2, "{broken"),
        (3, json.dumps({"user_id": 8, "target_date": DAY.isoformat()})),
    ]
    session = _FakeSession(rows)

    assert await has_active_daily_summary_job(session, 7, DAY) is True
    assert await has_active_daily_summary_job(session, 8, DAY) is True
    assert await has_active_daily_summary_job(session, 9, DAY) is False
    assert await has_active_daily_summary_job(session, 7, date(2026, 10, 4)) is False


@pytest.mark.asyncio
async def test_background_failure_marks_cooldown_and_notifies_client(monkeypatch):
    notified = []

    async def fake_notify(user_id, target_date):
        notified.append((user_id, target_date))

    async def boom(*args, **kwargs):
        raise TimeoutError("Overall budget 150s exhausted")

    class _FakeDb:
        async def get(self, model, pk):
            return SimpleNamespace(id=pk)

        async def execute(self, statement):
            return _FakeResult(scalar=None)

    class _FakeCtx:
        async def __aenter__(self):
            return _FakeDb()

        async def __aexit__(self, *exc):
            return False

    monkeypatch.setattr(ai_summary, "async_session_maker", lambda: _FakeCtx())
    monkeypatch.setattr(ai_summary, "write_daily_summary", boom)
    monkeypatch.setattr(ai_summary, "_notify_daily_summary_ready", fake_notify)
    ai_summary._clear_daily_summary_failed(7, DAY)

    await ai_summary._generate_daily_summary_background(7, DAY, 0)

    assert notified == [(7, DAY)]
    assert ai_summary._recent_daily_summary_failure(7, DAY) is True
    ai_summary._clear_daily_summary_failed(7, DAY)


def test_day_label_is_the_readable_date():
    from app.services.ai_summary import day_label

    assert day_label(date(2026, 10, 3)) == "3 окт 2026"
    assert day_label(date(2026, 12, 31)) == "31 дек 2026"


def test_meal_window_covers_the_whole_local_day():
    """The recap must see the same meals the day view shows, offset included."""
    from app.services.nutrition import day_bounds_utc

    # UTC+3 arrives as -180 (minutes behind UTC), so local midnight is 21:00Z of
    # the previous day.
    start, end = day_bounds_utc(DAY, DAY, -180)

    assert start == datetime(2026, 10, 2, 21, 0, tzinfo=timezone.utc)
    assert end == datetime(2026, 10, 3, 20, 59, 59, 999999, tzinfo=timezone.utc)
    # 00:30 and 23:30 local are inside the window; a UTC-only window would drop
    # both of them.
    assert start < datetime(2026, 10, 2, 21, 30, tzinfo=timezone.utc) < end
    assert start < datetime(2026, 10, 3, 20, 30, tzinfo=timezone.utc) < end