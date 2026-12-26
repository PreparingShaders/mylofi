"""Clarifying questions: impact gate, habit prior, answer states and refine task."""

import json
import uuid
from datetime import datetime, timezone

import pytest
from sqlalchemy import select

from app.models import Meal, MealStatus, User
from app.services.ai_vision import _validate_analysis, analyze_meal_photo
from app.services.food_clarification import (
    ClarificationError,
    build_refine_context,
    public_clarification,
    question_for_prompt,
    select_clarification_answer,
    snapshot_analysis,
    validate_clarification,
)
from app.services.nutrition import answer_meal_clarification

NOW = datetime(2026, 12, 26, 10, 0, tzinfo=timezone.utc)


def _analysis(**overrides):
    payload = {
        "dish_name": "Котлета по-киевски",
        "dish_key": "котлета по-киевски",
        "dish_summary": "Сытное блюдо с заметным количеством жира.",
        "dish_description": "Котлета с начинкой, около 200 г.",
        "recommendation": "Лучше подать с овощами.",
        "calories": 410.0,
        "protein_g": 24.0,
        "fat_g": 27.0,
        "carbs_g": 18.0,
        "fiber_g": 1.0,
        "sugar_g": 1.0,
        "sodium_mg": 520.0,
        "tags": ["курица", "ужин"],
        "quality_score": 5.5,
        "quality_metrics": [
            {"label": "Белок", "score": 7.0},
            {"label": "Клетчатка", "score": 2.0},
            {"label": "Обработка", "score": 5.0},
        ],
    }
    payload.update(overrides)
    return payload


def _clarification(**overrides):
    block = {
        "needed": True,
        "question": "Внутри котлеты масло или сыр?",
        "options": [
            {
                "label": "Масло",
                "attributes": {"hidden_fat": "butter"},
                "estimate": {"calories": 410, "protein_g": 24, "fat_g": 27, "carbs_g": 18},
            },
            {
                "label": "Сыр",
                "attributes": {"hidden_fat": "cheese"},
                "estimate": {"calories": 330, "protein_g": 27, "fat_g": 16, "carbs_g": 18},
            },
        ],
        "assumed_option": 0,
        "assumption_label": "масло",
    }
    block.update(overrides)
    return block


# --- pure validation gate ------------------------------------------------------


def test_valid_clarification_is_kept_with_server_unknown_option():
    result = _validate_analysis(_analysis(clarification=_clarification()), allow_clarification=True)
    clarification = result["clarification"]
    assert clarification is not None
    assert clarification["state"] == "pending"
    assert clarification["question"] == "Внутри котлеты масло или сыр?"
    assert [opt["id"] for opt in clarification["options"]] == ["opt_0", "opt_1", "unknown"]
    assert clarification["options"][-1]["label"] == "Не знаю"
    assert clarification["options"][-1]["is_unknown"] is True
    assert clarification["options"][-1]["estimate"] is None
    assert clarification["assumed_option"] == "opt_0"
    assert clarification["assumption_label"] == "масло"
    assert clarification["habit_used"] is False
    assert clarification["impact"] == {
        "kcal_spread": 80.0, "fat_spread": 11.0, "carbs_spread": 0.0, "protein_spread": 3.0,
    }
    assert clarification["previous_analysis"]["calories"] == 410.0
    assert result["clarification_drop_reason"] is None


def test_low_impact_question_is_dropped_without_failing_analysis():
    block = _clarification(
        options=[
            {"label": "Масло", "attributes": {}, "estimate": {"calories": 410, "protein_g": 24, "fat_g": 27, "carbs_g": 18}},
            {"label": "Сыр", "attributes": {}, "estimate": {"calories": 395, "protein_g": 25, "fat_g": 25.5, "carbs_g": 17.5}},
        ]
    )
    result = _validate_analysis(_analysis(clarification=block), allow_clarification=True)
    assert result["clarification"] is None
    assert result["clarification_drop_reason"] == "low_impact"
    assert result["calories"] == 410.0
    assert result["dish_name"] == "Котлета по-киевски"


def test_moderate_but_meaningful_spread_is_kept():
    """Chicken Kiev butter vs butter+cheese (50 kcal / 4 g fat) must be asked.

    Live models often estimate the difference between fillings conservatively;
    the old 80 kcal / 6 g gate silently dropped this legitimate question.
    """
    block = _clarification(
        question="Какая начинка спрятана внутри котлеты по-киевски?",
        options=[
            {
                "label": "Сливочное масло",
                "attributes": {"hidden_fat": "butter"},
                "estimate": {"calories": 480, "protein_g": 32, "fat_g": 28, "carbs_g": 24},
            },
            {
                "label": "Сливочное масло с сыром",
                "attributes": {"hidden_fat": "cheese"},
                "estimate": {"calories": 530, "protein_g": 35, "fat_g": 32, "carbs_g": 24},
            },
        ],
        assumed_option=0,
        assumption_label="сливочное масло",
    )
    result = _validate_analysis(
        _analysis(
            dish_name="Котлета по-киевски с зеленым горошком",
            dish_key="котлета по киевски",
            calories=480.0, protein_g=32.0, fat_g=28.0, carbs_g=24.0,
            clarification=block,
        ),
        allow_clarification=True,
    )
    clarification = result["clarification"]
    assert clarification is not None
    assert clarification["question"] == "Какая начинка спрятана внутри котлеты по-киевски?"
    assert clarification["assumed_option"] == "opt_0"
    assert clarification["impact"]["kcal_spread"] == 50.0
    assert clarification["impact"]["fat_spread"] == 4.0
    assert clarification["impact"]["protein_spread"] == 3.0
    assert result["clarification_drop_reason"] is None


def test_assumed_estimate_must_match_main_analysis():
    block = _clarification(
        options=[
            {"label": "Масло", "attributes": {}, "estimate": {"calories": 900, "protein_g": 24, "fat_g": 70, "carbs_g": 18}},
            {"label": "Сыр", "attributes": {}, "estimate": {"calories": 330, "protein_g": 27, "fat_g": 16, "carbs_g": 18}},
        ]
    )
    result = _validate_analysis(_analysis(clarification=block), allow_clarification=True)
    assert result["clarification"] is None
    assert result["clarification_drop_reason"] == "inconsistent"


def test_disabled_flag_drops_model_question():
    result = _validate_analysis(_analysis(clarification=_clarification()), allow_clarification=False)
    assert result["clarification"] is None
    assert result["clarification_drop_reason"] == "disabled"


def test_model_unknown_option_is_stripped_and_need_false_ignored():
    block = _clarification(
        options=[
            {"label": "Масло", "attributes": {"hidden_fat": "butter"}, "estimate": {"calories": 410, "protein_g": 24, "fat_g": 27, "carbs_g": 18}},
            {"label": "Не знаю", "attributes": {}, "estimate": {"calories": 380, "protein_g": 25, "fat_g": 22, "carbs_g": 18}},
            {"label": "Сыр", "attributes": {"hidden_fat": "cheese"}, "estimate": {"calories": 330, "protein_g": 27, "fat_g": 16, "carbs_g": 18}},
        ],
        assumed_option=0,
    )
    cleaned, reason = validate_clarification(block, _analysis())
    assert reason is None
    labels = [opt["label"] for opt in cleaned["options"]]
    assert labels == ["Масло", "Сыр", "Не знаю"]

    not_needed = _clarification(needed=False)
    assert validate_clarification(not_needed, _analysis()) == (None, None)
    garbage = _clarification(options=[{"label": "только один", "estimate": {"calories": 410, "protein_g": 24, "fat_g": 27, "carbs_g": 18}}])
    assert validate_clarification(garbage, _analysis())[1] == "invalid"


def test_question_text_and_option_sanitization():
    block = _clarification(question="  Что\u2028внутри? 😀  ", options=[
        {"label": "Масло 🧈", "attributes": {"hidden_fat": "butter"}, "estimate": {"calories": 410, "protein_g": 24, "fat_g": 27, "carbs_g": 18}},
        {"label": "Сыр", "attributes": {"hidden_fat": "cheese"}, "estimate": {"calories": 330, "protein_g": 27, "fat_g": 16, "carbs_g": 18}},
    ])
    cleaned, reason = validate_clarification(block, _analysis())
    assert reason is None
    assert cleaned["question"] == "Что внутри?"
    assert cleaned["options"][0]["label"] == "Масло"
    assert cleaned["options"][0]["label"].isascii() is False


def test_strong_habit_sets_default_and_skips_moderate_question():
    # Options 5% (habitual, assumed) / 9% cottage cheese: spread 80 kcal,
    # 4 g fat - below the higher habit-skip bar, so the question is dropped.
    analysis = _analysis(
        dish_name="Творог",
        dish_key="творог",
        calories=180.0,
        protein_g=32.0,
        fat_g=5.0,
        carbs_g=5.0,
    )
    block = _clarification(
        question="Какая жирность творога?",
        options=[
            {"label": "9%", "attributes": {"fat_pct": 9}, "estimate": {"calories": 260, "protein_g": 30, "fat_g": 9, "carbs_g": 6}},
            {"label": "5%", "attributes": {"fat_pct": 5}, "estimate": {"calories": 180, "protein_g": 32, "fat_g": 5, "carbs_g": 5}},
        ],
        assumed_option=1,
        assumption_label="5%",
    )
    habits = {"творог": {"attributes": {"fat_pct": {"value": 5, "confirmations": 3, "strong": True}}}}
    cleaned, reason = validate_clarification(block, analysis, habit_profiles=habits)
    assert cleaned is None
    assert reason == "habit_default"


def test_strong_habit_switches_default_and_keeps_large_impact_question():
    # Two habits (5% vs 20% fat) spread large enough that the question is kept,
    # the habitual option becomes the assumed default.
    analysis = _analysis(
        dish_name="Творог", dish_key="творог",
        calories=300.0, protein_g=28.0, fat_g=6.0, carbs_g=5.0,
    )
    block = _clarification(
        question="Какая жирность творога?",
        options=[
            {"label": "20%", "attributes": {"fat_pct": 20}, "estimate": {"calories": 560, "protein_g": 22, "fat_g": 44, "carbs_g": 5}},
            {"label": "5%", "attributes": {"fat_pct": 5}, "estimate": {"calories": 300, "protein_g": 28, "fat_g": 6, "carbs_g": 5}},
        ],
        assumed_option=0,
        assumption_label="20%",
    )
    habits = {"творог": {"attributes": {"fat_pct": {"value": 5, "confirmations": 3, "strong": True}}}}
    cleaned, reason = validate_clarification(block, analysis, habit_profiles=habits)
    assert reason is None
    assert cleaned["habit_used"] is True
    assert cleaned["assumed_option"] == "opt_1"
    assert cleaned["options"][1]["label"] == "5%"


def test_snapshot_public_and_refine_context_helpers():
    result = _validate_analysis(_analysis(clarification=_clarification()), allow_clarification=True)
    clarification = result["clarification"]
    public = public_clarification(clarification)
    assert public["state"] == "pending"
    assert len(public["options"]) == 3
    assert "previous_analysis" not in public
    assert public["assumed_option"] == "opt_0"

    snap = snapshot_analysis(result)
    assert snap["calories"] == 410.0
    assert "clarification" not in snap and "clarification_drop_reason" not in snap

    updated = select_clarification_answer(clarification, "opt_1", "с сыром внутри", now=NOW)
    assert updated["state"] == "refining"
    assert updated["answer"]["option_id"] == "opt_1"
    assert updated["answer"]["attributes"] == {"hidden_fat": "cheese"}
    assert updated["answer"]["text"] == "с сыром внутри"
    assert updated["refine_job_token"] is None
    ctx = build_refine_context(updated)
    assert ctx["answer_label"] == "Сыр"
    assert ctx["previous_analysis"]["calories"] == 410.0
    note = question_for_prompt(updated)
    assert "Внутри котлеты масло или сыр?" in note
    assert "Ответ пользователя: Сыр" in note
    assert "hidden_fat=cheese" in note


def test_select_clarification_answer_states_and_errors():
    result = _validate_analysis(_analysis(clarification=_clarification()), allow_clarification=True)
    clarification = result["clarification"]

    assumed = select_clarification_answer(clarification, "opt_0", now=NOW)
    assert assumed["state"] == "answered_assumed"
    assert assumed["resolved_at"] is not None
    assert assumed["answer"]["is_assumed"] is True

    unknown = select_clarification_answer(clarification, "unknown", now=NOW)
    assert unknown["state"] == "answered_assumed"
    assert unknown["answer"]["is_unknown"] is True

    refining = select_clarification_answer(clarification, "opt_1", now=NOW)
    with pytest.raises(ClarificationError) as exc:
        select_clarification_answer(refining, "opt_0")
    assert exc.value.status_code == 409

    with pytest.raises(ClarificationError) as exc:
        select_clarification_answer(clarification, "opt_99")
    assert exc.value.status_code == 422

    with pytest.raises(ClarificationError) as exc:
        select_clarification_answer(None, "opt_0")
    assert exc.value.status_code == 404

    # A failed refine may be answered again
    failed = dict(clarification, state="refine_failed")
    retried = select_clarification_answer(failed, "opt_1", now=NOW)
    assert retried["state"] == "refining"


# --- service: answer endpoint state machine on a real row ----------------------


async def _make_meal_with_question(db_session, user, clarification):
    meal = Meal(
        user_id=user.id,
        eaten_at=NOW,
        calories=410.0,
        protein_g=24.0,
        fat_g=27.0,
        carbs_g=18.0,
        dish_name="Котлета по-киевски",
        dish_key="котлета по-киевски",
        status=MealStatus.COMPLETED,
        clarification_json=json.dumps(clarification, ensure_ascii=False),
    )
    db_session.add(meal)
    await db_session.commit()
    await db_session.refresh(meal)
    return meal


@pytest.mark.asyncio
async def test_answer_service_persists_states_under_lock(db_session):
    user = User(
        email=f"test_clarify_{uuid.uuid4().hex[:8]}@example.com",
        hashed_password="x",
        is_active=True,
        is_verified=True,
    )
    db_session.add(user)
    await db_session.commit()
    result = _validate_analysis(_analysis(clarification=_clarification()), allow_clarification=True)
    clarification = result["clarification"]

    meal = await _make_meal_with_question(db_session, user, clarification)
    # Another user cannot answer
    with pytest.raises(ClarificationError) as exc:
        await answer_meal_clarification(db_session, meal.id, user.id + 999, "opt_1")
    assert exc.value.status_code == 404

    answered, token, answer, state = await answer_meal_clarification(
        db_session, meal.id, user.id, "opt_1", "с сыром"
    )
    assert token is not None
    assert state == "refining"
    assert answer["label"] == "Сыр"
    stored = (await db_session.execute(select(Meal).where(Meal.id == meal.id))).scalar_one()
    stored_clarification = stored.clarification
    assert stored_clarification["state"] == "refining"
    assert stored_clarification["refine_job_token"] == token
    # Macros stay provisional until the refine pass lands.
    assert stored.calories == 410.0

    # Double tap is rejected without a second token
    with pytest.raises(ClarificationError) as exc:
        await answer_meal_clarification(db_session, meal.id, user.id, "opt_1")
    assert exc.value.status_code == 409

    # Unknown / assumed resolve immediately with no token
    meal2 = await _make_meal_with_question(db_session, user, clarification)
    answered2, token2, answer2, state2 = await answer_meal_clarification(
        db_session, meal2.id, user.id, "unknown"
    )
    assert token2 is None
    assert state2 == "answered_assumed"
    assert answer2["is_unknown"] is True


@pytest.mark.asyncio
async def test_refine_prompt_snapshot_not_required_but_prompt_forbids_questions(monkeypatch):
    # The refine prompt must not include the clarifying-question schema and
    # must carry the previous analysis + the user's answer.
    captured = {}

    async def fake_cascade(call_model, validate, log_prefix="[AI Vision]", timeout=None, per_attempt_timeout=None):
        captured["prefix"] = log_prefix
        captured["validate"] = validate
        # Minimal valid model answer
        raw = _analysis(
            dish_name="Котлета по-киевски с сыром",
            calories=330.0, protein_g=27.0, fat_g=16.0, carbs_g=18.0,
            clarification=_clarification(),
        )
        checked = validate(raw)
        captured["checked"] = checked
        return checked

    monkeypatch.setattr("app.services.ai_vision._run_cascade", fake_cascade)
    monkeypatch.setattr("app.services.ai_vision.settings", type("S", (), {"WORKER_URL": "http://worker"})())

    result = await analyze_meal_photo(
        "base64",
        previous_analysis={"dish_name": "Котлета по-киевски", "calories": 410.0},
        clarification_note="Ответ пользователя: Сыр",
        enable_clarification=True,
    )
    assert captured["prefix"] == "[AI Refine]"
    # A new question returned by the refine model is dropped.
    assert result["clarification"] is None
    assert result["calories"] == 330.0
    assert result["prompt_version"].startswith("dish-refine-")


# --- focused text-only clarification pass --------------------------------------


@pytest.mark.asyncio
async def test_generate_clarification_uses_focused_text_pass(monkeypatch):
    from app.services.food_clarification import generate_clarification

    captured = {}

    async def fake_text_cascade(prompt, validate, log_prefix="[AI Summary]", timeout=None, per_attempt_timeout=None):
        captured["prompt"] = prompt
        captured["prefix"] = log_prefix
        captured["timeout"] = timeout
        raw = {
            "needed": True,
            "question": "Какая начинка спрятана внутри котлеты?",
            "options": [
                {"label": "Сливочное масло", "attributes": {"hidden_fat": "butter"},
                 "estimate": {"calories": 410, "protein_g": 24, "fat_g": 27, "carbs_g": 18}},
                {"label": "Сыр", "attributes": {"hidden_fat": "cheese"},
                 "estimate": {"calories": 330, "protein_g": 27, "fat_g": 16, "carbs_g": 18}},
            ],
            "assumed_option": 0,
            "assumption_label": "масло",
        }
        return validate(raw)

    monkeypatch.setattr("app.services.ai_vision.run_text_cascade", fake_text_cascade)
    clarification, reason = await generate_clarification(_analysis(), timeout=15.0)
    assert reason is None
    assert clarification is not None
    assert clarification["question"] == "Какая начинка спрятана внутри котлеты?"
    assert clarification["assumed_option"] == "opt_0"
    assert [o["id"] for o in clarification["options"]] == ["opt_0", "opt_1", "unknown"]
    assert captured["prefix"] == "[AI Clarify]"
    assert captured["timeout"] == 15.0
    # The focused prompt carries the compact facts but not the model's own
    # description/summary (which state assumptions as facts).
    assert "dish_description" not in captured["prompt"]
    assert "dish_summary" not in captured["prompt"]
    assert "Какая начинка" not in captured["prompt"]


@pytest.mark.asyncio
async def test_generate_clarification_no_question_and_validation_retry(monkeypatch):
    from app.services.food_clarification import generate_clarification

    async def no_question(prompt, validate, **kwargs):
        return validate({"needed": False, "question": "", "options": [], "assumed_option": 0, "assumption_label": ""})

    monkeypatch.setattr("app.services.ai_vision.run_text_cascade", no_question)
    clarification, reason = await generate_clarification(_analysis())
    assert clarification is None and reason is None

    # needed=true with a malformed option list raises inside the validator so
    # the cascade can try the next model; low-impact questions are accepted as
    # a deliberate "do not ask" outcome instead.
    async def malformed_question(prompt, validate, **kwargs):
        return validate({
            "needed": True,
            "question": "Что внутри?",
            "options": [{"label": "Один вариант", "estimate": {"calories": 410, "protein_g": 24, "fat_g": 27, "carbs_g": 18}}],
            "assumed_option": 0,
            "assumption_label": "масло",
        })

    monkeypatch.setattr("app.services.ai_vision.run_text_cascade", malformed_question)
    with pytest.raises(ValueError):
        await generate_clarification(_analysis())

    async def low_impact_question(prompt, validate, **kwargs):
        return validate({
            "needed": True,
            "question": "Что внутри?",
            "options": [
                {"label": "Масло", "estimate": {"calories": 410, "protein_g": 24, "fat_g": 27, "carbs_g": 18}},
                {"label": "Сыр", "estimate": {"calories": 400, "protein_g": 24, "fat_g": 26, "carbs_g": 18}},
            ],
            "assumed_option": 0,
            "assumption_label": "масло",
        })

    monkeypatch.setattr("app.services.ai_vision.run_text_cascade", low_impact_question)
    clarification, reason = await generate_clarification(_analysis())
    assert clarification is None
    assert reason == "low_impact"


@pytest.mark.asyncio
async def test_analyze_meal_photo_attaches_focused_clarification_and_keeps_budget(monkeypatch):
    import app.services.ai_vision as ai_vision_module

    validated = _validate_analysis(_analysis(), allow_clarification=False)
    validated["prompt_version"] = "dish-2026-12-26.6"
    observed = {}

    async def fake_cascade(call_model, validate, log_prefix="[AI Vision]", timeout=None, per_attempt_timeout=None):
        observed["main_prefix"] = log_prefix
        observed["main_timeout"] = timeout
        return validate(dict(validated))

    dummy_clarification = {"state": "pending", "question": "Что внутри котлеты — масло или сыр?"}

    async def fake_generate(analysis, **kwargs):
        observed["clarify_called_with"] = analysis["dish_name"]
        observed["clarify_timeout"] = kwargs.get("timeout")
        return dummy_clarification, None

    monkeypatch.setattr(ai_vision_module, "_run_cascade", fake_cascade)
    monkeypatch.setattr(ai_vision_module, "generate_clarification", fake_generate)
    monkeypatch.setattr(
        ai_vision_module,
        "settings",
        type("S", (), {"WORKER_URL": "http://worker"})(),
    )

    result = await ai_vision_module.analyze_meal_photo(
        "base64",
        user_notes="домашняя",
        meal_type="dinner",
        timeout=90.0,
        enable_clarification=True,
    )
    assert observed["main_prefix"] == "[AI Vision]"
    assert observed["main_timeout"] == 70.0  # 90 - 20 reserved for the question pass
    assert observed["clarify_timeout"] == 20.0
    assert observed["clarify_called_with"] == "Котлета по-киевски"
    assert result["clarification"] == dummy_clarification
    assert result["clarification_drop_reason"] is None


@pytest.mark.asyncio
async def test_analyze_meal_photo_fails_open_when_clarification_pass_errors(monkeypatch):
    import app.services.ai_vision as ai_vision_module

    validated = _validate_analysis(_analysis(), allow_clarification=False)
    validated["prompt_version"] = "dish-2026-12-26.6"

    async def fake_cascade(call_model, validate, log_prefix="[AI Vision]", timeout=None, per_attempt_timeout=None):
        return validate(dict(validated))

    async def failing_generate(analysis, **kwargs):
        raise RuntimeError("all text models failed")

    monkeypatch.setattr(ai_vision_module, "_run_cascade", fake_cascade)
    monkeypatch.setattr(ai_vision_module, "generate_clarification", failing_generate)
    monkeypatch.setattr(
        ai_vision_module,
        "settings",
        type("S", (), {"WORKER_URL": "http://worker"})(),
    )

    result = await ai_vision_module.analyze_meal_photo(
        "base64", enable_clarification=True, timeout=90.0
    )
    assert result["calories"] == 410.0
    assert result["clarification"] is None
    assert result["clarification_drop_reason"] == "error"


def test_quality_score_is_capped_for_deep_fried_or_processed_dishes():
    fried = _analysis(
        dish_name="Котлета по-киевски с зеленым горошком",
        dish_attributes={"cooking": "deep_fried", "hidden_fat": "butter", "processed": True},
        quality_score=6.8,
    )
    result = _validate_analysis(fried)
    assert result["quality_score"] == 5.5

    processed = _analysis(
        dish_name="Бутерброд с колбасой",
        dish_attributes={"protein_source": "processed_meat", "processed": True},
        quality_score=7.2,
    )
    assert _validate_analysis(processed)["quality_score"] == 5.5

    # A healthy fatty dish that is not fried/processed keeps its high score.
    salmon = _analysis(
        dish_name="Лосось на гриле с овощами",
        dish_attributes={"cooking": "grilled", "protein_source": "fish", "vegetables": True, "processed": False},
        quality_score=8.6,
    )
    assert _validate_analysis(salmon)["quality_score"] == 8.6
