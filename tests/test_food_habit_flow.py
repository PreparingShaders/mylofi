"""End-to-end service tests for meal analysis, clarification refine and habits.

These tests use committed rows + the real background-session path because the
photo tasks open their own session. Every user and AppSetting flag touched is
cleaned up in a finally block.
"""

import json
import uuid
from datetime import date, datetime, timezone

import pytest
import pytest_asyncio
from sqlalchemy import delete, select

from app.db.session import async_session_maker, engine
from app.models import (
    AppSetting,
    HabitEvent,
    Meal,
    MealStatus,
    User,
    UserFoodHabit,
)
from app.services import nutrition as nutrition_service
from app.services.ai_vision import _validate_analysis
from app.services.nutrition import (
    process_meal_photo_task,
    process_meal_refine_task,
)

TODAY = date(2026, 12, 26)


@pytest_asyncio.fixture(autouse=True)
async def _fresh_global_engine():
    """Dispose the module-level pool per test: pytest-asyncio gives each test
    its own event loop and pooled asyncpg connections cannot cross loops."""
    await engine.dispose()
    yield
    await engine.dispose()


def _raw_analysis(**overrides):
    payload = {
        "dish_name": "Котлета по-киевски",
        "dish_key": "котлета по-киевски",
        "dish_summary": "Сытное блюдо с заметным количеством жира.",
        "dish_description": "Котлета с начинкой, около 250 г.",
        "recommendation": "Лучше подать с овощами.",
        "portion_g": 250.0,
        "dish_attributes": {
            "cooking": "pan_fried",
            "hidden_fat": "butter",
            "protein_source": "poultry",
            "vegetables": False,
            "whole_grain": False,
            "processed": False,
        },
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


def _clarification_block():
    return {
        "needed": True,
        "question": "Внутри котлеты масло или сыр?",
        "options": [
            {"label": "Масло", "attributes": {"hidden_fat": "butter"},
             "estimate": {"calories": 410, "protein_g": 24, "fat_g": 27, "carbs_g": 18}},
            {"label": "Сыр", "attributes": {"hidden_fat": "cheese"},
             "estimate": {"calories": 330, "protein_g": 27, "fat_g": 16, "carbs_g": 18}},
        ],
        "assumed_option": 0,
        "assumption_label": "масло",
    }


async def _set_flags(overrides: dict[str, bool]) -> dict[str, str | None]:
    previous: dict[str, str | None] = {}
    async with async_session_maker() as db:
        for key, enabled in overrides.items():
            row = await db.get(AppSetting, key)
            previous[key] = row.value if row is not None else None
            if row is None:
                db.add(AppSetting(key=key, value="1" if enabled else "0"))
            else:
                row.value = "1" if enabled else "0"
        await db.commit()
    return previous


async def _restore_flags(previous: dict[str, str | None]) -> None:
    async with async_session_maker() as db:
        for key, value in previous.items():
            row = await db.get(AppSetting, key)
            if value is None:
                if row is not None:
                    await db.delete(row)
            elif row is not None:
                row.value = value
        await db.commit()


async def _create_user(**overrides) -> int:
    async with async_session_maker() as db:
        user = User(
            email=f"test_habitflow_{uuid.uuid4().hex[:8]}@example.com",
            hashed_password="x",
            is_active=True,
            is_verified=True,
            goal="lose",
            target_calories=2000,
            target_protein_g=120,
            target_fat_g=70,
            target_carbs_g=220,
            **overrides,
        )
        db.add(user)
        await db.commit()
        await db.refresh(user)
        return user.id


async def _delete_user(user_id: int) -> None:
    async with async_session_maker() as db:
        await db.execute(delete(User).where(User.id == user_id))
        await db.commit()


async def _load_meal(meal_id: int) -> Meal:
    async with async_session_maker() as db:
        return (await db.execute(select(Meal).where(Meal.id == meal_id))).scalar_one()


async def _load_user(user_id: int) -> User:
    async with async_session_maker() as db:
        return (await db.execute(select(User).where(User.id == user_id))).scalar_one()


@pytest.mark.asyncio
async def test_photo_task_stores_identity_clarification_and_habit(monkeypatch, tmp_path):
    # Reservation was taken at upload time; the successful analysis keeps it.
    user_id = await _create_user(meal_ai_daily_count=1, total_ai_requests=0)
    flags = await _set_flags(
        {"food_clarification_enabled": True, "food_habits_enabled": True}
    )
    try:
        photo = tmp_path / "meal.jpg"
        photo.write_bytes(b"fake-image")
        async with async_session_maker() as db:
            meal = Meal(
                user_id=user_id,
                eaten_at=datetime(2026, 12, 20, 18, 30, tzinfo=timezone.utc),
                photo_path=str(photo),
                status=MealStatus.PENDING,
                ai_quota_reserved=True,
                notes="домашняя",
                tags="[]",
            )
            db.add(meal)
            await db.commit()
            await db.refresh(meal)
            meal_id = meal.id

        validated = _validate_analysis(
            _raw_analysis(clarification=_clarification_block()), allow_clarification=True
        )
        validated["prompt_version"] = "dish-2026-12-26.1"
        captured = {}

        async def fake_analyze(base64_img, **kwargs):
            captured.update(kwargs)
            return dict(validated)

        monkeypatch.setattr(nutrition_service, "analyze_meal_photo", fake_analyze)
        monkeypatch.setattr(
            nutrition_service, "_compress_image_for_ai", lambda path: "base64"
        )
        notified = []

        async def fake_notify(db, meal_id_arg, status, **kwargs):
            notified.append((meal_id_arg, status, kwargs))

        monkeypatch.setattr(nutrition_service, "notify_meal_analysis_update", fake_notify)

        await process_meal_photo_task(meal_id, 0, "dinner")

        assert captured["enable_clarification"] is True
        assert captured["meal_type"] == "dinner"
        meal = await _load_meal(meal_id)
        assert meal.status == MealStatus.COMPLETED
        assert meal.meal_type == "dinner"
        assert meal.dish_key == "котлета по-киевски"
        assert meal.calories == 410.0
        assert meal.clarification["state"] == "pending"
        assert meal.clarification["assumed_option"] == "opt_0"
        assert [opt["id"] for opt in meal.clarification["options"]] == ["opt_0", "opt_1", "unknown"]
        attrs = json.loads(meal.dish_attributes_json)
        assert attrs["model"]["hidden_fat"] == "butter"
        assert attrs["confirmed"] == {}
        assert meal.ai_details.get("portion_g") == 250.0

        # Quota charged exactly once, reservation claimed
        user = await _load_user(user_id)
        assert user.total_ai_requests == 1
        assert user.meal_ai_daily_count == 1
        assert meal.ai_quota_reserved is False

        async with async_session_maker() as db:
            habit = (
                await db.execute(
                    select(UserFoodHabit).where(UserFoodHabit.user_id == user_id)
                )
            ).scalar_one()
            assert habit.dish_key == "котлета по-киевски"
            assert habit.seen_count == 1
            # Model-inferred attributes are not confirmed habits
            assert habit.attributes == {}
            events = (
                await db.execute(
                    select(HabitEvent.event_type).where(HabitEvent.user_id == user_id)
                )
            ).scalars().all()
            assert "clarification_asked" in events
            assert "habit_learned" in events
        assert notified and notified[0][1] == MealStatus.COMPLETED
    finally:
        await _restore_flags(flags)
        await _delete_user(user_id)


@pytest.mark.asyncio
async def test_refine_task_updates_meal_and_does_not_charge_quota(monkeypatch, tmp_path):
    user_id = await _create_user(meal_ai_daily_count=1, total_ai_requests=1)
    flags = await _set_flags(
        {"food_clarification_enabled": True, "food_habits_enabled": True}
    )
    try:
        photo = tmp_path / "meal.jpg"
        photo.write_bytes(b"fake-image")
        validated_initial = _validate_analysis(
            _raw_analysis(clarification=_clarification_block()), allow_clarification=True
        )
        clarification = validated_initial["clarification"]
        answer_state = dict(clarification)
        answer_state["state"] = "refining"
        answer_state["refine_job_token"] = "tok-123"
        answer_state["answer"] = {
            "option_id": "opt_1",
            "label": "Сыр",
            "attributes": {"hidden_fat": "cheese"},
            "is_unknown": False,
            "is_assumed": False,
            "text": "с сыром внутри",
            "answered_at": datetime.now(timezone.utc).isoformat(),
        }
        async with async_session_maker() as db:
            meal = Meal(
                user_id=user_id,
                eaten_at=datetime(2026, 12, 20, 18, 30, tzinfo=timezone.utc),
                photo_path=str(photo),
                status=MealStatus.COMPLETED,
                meal_type="dinner",
                dish_name="Котлета по-киевски",
                dish_key="котлета по-киевски",
                dish_attributes_json=json.dumps(
                    {"model": {"hidden_fat": "butter"}, "confirmed": {}}, ensure_ascii=False
                ),
                clarification_json=json.dumps(answer_state, ensure_ascii=False),
                ai_details_json=json.dumps(
                    {
                        "summary": validated_initial["dish_summary"],
                        "description": validated_initial["dish_description"],
                        "recommendation": validated_initial["recommendation"],
                        "prompt_version": "dish-2026-12-26.1",
                    },
                    ensure_ascii=False,
                ),
                calories=410.0,
                protein_g=24.0,
                fat_g=27.0,
                carbs_g=18.0,
                fiber_g=1.0,
                sugar_g=1.0,
                sodium_mg=520.0,
                quality_score=5.5,
                tags=json.dumps(["курица", "ужин"], ensure_ascii=False),
                notes="домашняя",
            )
            db.add(meal)
            await db.commit()
            await db.refresh(meal)
            meal_id = meal.id

        refined_raw = _raw_analysis(
            dish_name="Котлета по-киевски с сыром",
            calories=330.0,
            protein_g=27.0,
            fat_g=16.0,
            carbs_g=18.0,
            dish_attributes={"hidden_fat": "cheese", "protein_source": "poultry"},
        )
        refined_validated = _validate_analysis(refined_raw, allow_clarification=False)
        refined_validated["prompt_version"] = "dish-refine-2026-12-26.1"
        captured = {}

        async def fake_analyze(base64_img, **kwargs):
            captured.update(kwargs)
            return dict(refined_validated)

        monkeypatch.setattr(nutrition_service, "analyze_meal_photo", fake_analyze)
        monkeypatch.setattr(
            nutrition_service, "_compress_image_for_ai", lambda path: "base64"
        )
        notified = []

        async def fake_notify(db, meal_id_arg, status, **kwargs):
            notified.append((meal_id_arg, status, kwargs))

        monkeypatch.setattr(nutrition_service, "notify_meal_analysis_update", fake_notify)

        await process_meal_refine_task(meal_id, "tok-123", 0, "dinner")

        assert captured["enable_clarification"] is False
        assert captured["allow_clarification"] is False
        assert captured["previous_analysis"]["calories"] == 410.0
        assert "Внутри котлеты масло или сыр?" in captured["clarification_note"]
        assert "Ответ пользователя: Сыр" in captured["clarification_note"]
        assert "с сыром внутри" in captured["clarification_note"]

        meal = await _load_meal(meal_id)
        assert meal.calories == 330.0
        assert meal.fat_g == 16.0
        assert meal.dish_name == "Котлета по-киевски с сыром"
        assert meal.clarification["state"] == "refined"
        assert meal.clarification["refine_job_token"] is None
        assert meal.clarification["answer"]["option_id"] == "opt_1"
        attrs = json.loads(meal.dish_attributes_json)
        assert attrs["model"]["hidden_fat"] == "cheese"
        assert attrs["confirmed"] == {"hidden_fat": "cheese"}
        assert "с сыром внутри" in (meal.notes or "")
        assert meal.ai_details["prompt_version"] == "dish-refine-2026-12-26.1"

        # Refine never charges quota or double-counts total_ai_requests
        user = await _load_user(user_id)
        assert user.total_ai_requests == 1
        assert user.meal_ai_daily_count == 1

        async with async_session_maker() as db:
            habit = (
                await db.execute(
                    select(UserFoodHabit).where(UserFoodHabit.user_id == user_id)
                )
            ).scalar_one()
            assert habit.attributes["hidden_fat"]["value"] == "cheese"
            assert habit.attributes["hidden_fat"]["confirmations"] == 1
            events = (
                await db.execute(
                    select(HabitEvent.event_type, HabitEvent.payload_json).where(
                        HabitEvent.user_id == user_id
                    )
                )
            ).all()
            event_types = [row[0] for row in events]
            assert "clarification_refined" in event_types
            refined_payload = json.loads(
                next(payload for event_type, payload in events if event_type == "clarification_refined")
            )
            assert refined_payload["delta_kcal"] == -80.0
            assert refined_payload["delta_fat_g"] == -11.0
        assert notified and notified[-1][1] == MealStatus.COMPLETED
    finally:
        await _restore_flags(flags)
        await _delete_user(user_id)


@pytest.mark.asyncio
async def test_refine_task_is_fail_soft_and_keeps_provisional_numbers(monkeypatch, tmp_path):
    user_id = await _create_user(meal_ai_daily_count=1, total_ai_requests=1)
    flags = await _set_flags({"food_habits_enabled": True})
    try:
        photo = tmp_path / "meal.jpg"
        photo.write_bytes(b"fake-image")
        async with async_session_maker() as db:
            meal = Meal(
                user_id=user_id,
                eaten_at=datetime(2026, 12, 20, 18, 30, tzinfo=timezone.utc),
                photo_path=str(photo),
                status=MealStatus.COMPLETED,
                calories=410.0, protein_g=24.0, fat_g=27.0, carbs_g=18.0,
                dish_name="Котлета по-киевски",
                dish_key="котлета по-киевски",
                clarification_json=json.dumps(
                    {
                        "state": "refining",
                        "question": "Внутри котлеты масло или сыр?",
                        "options": [
                            {"id": "opt_0", "label": "Масло", "attributes": {}, "estimate": None, "is_unknown": False},
                            {"id": "opt_1", "label": "Сыр", "attributes": {"hidden_fat": "cheese"}, "estimate": None, "is_unknown": False},
                            {"id": "unknown", "label": "Не знаю", "attributes": {}, "estimate": None, "is_unknown": True},
                        ],
                        "assumed_option": "opt_0",
                        "assumption_label": "масло",
                        "refine_job_token": "tok-fail",
                        "answer": {"option_id": "opt_1", "label": "Сыр", "attributes": {"hidden_fat": "cheese"}, "is_unknown": False, "is_assumed": False},
                        "previous_analysis": {"calories": 410.0, "dish_name": "Котлета по-киевски"},
                    },
                    ensure_ascii=False,
                ),
                tags="[]",
            )
            db.add(meal)
            await db.commit()
            await db.refresh(meal)
            meal_id = meal.id

        async def failing_analyze(base64_img, **kwargs):
            raise RuntimeError("all models failed")

        monkeypatch.setattr(nutrition_service, "analyze_meal_photo", failing_analyze)
        monkeypatch.setattr(
            nutrition_service, "_compress_image_for_ai", lambda path: "base64"
        )

        async def fake_notify(db, *args, **kwargs):
            return None

        monkeypatch.setattr(nutrition_service, "notify_meal_analysis_update", fake_notify)

        await process_meal_refine_task(meal_id, "tok-fail", 0, "dinner")

        meal = await _load_meal(meal_id)
        assert meal.status == MealStatus.COMPLETED  # not FAILED
        assert meal.calories == 410.0
        assert meal.clarification["state"] == "refine_failed"
        assert meal.clarification["refine_job_token"] is None
        assert meal.clarification["answer"]["option_id"] == "opt_1"
        # The user's answer is confirmed knowledge even though the refine AI
        # call failed: the habit profile still learns the attribute once.
        assert meal.clarification.get("attributes_recorded") is True
        async with async_session_maker() as db:
            habit = (
                await db.execute(
                    select(UserFoodHabit).where(UserFoodHabit.user_id == user_id)
                )
            ).scalar_one()
            assert habit.attributes["hidden_fat"]["value"] == "cheese"
            assert habit.attributes["hidden_fat"]["confirmations"] == 1

        # Wrong token is ignored completely
        await process_meal_refine_task(meal_id, "wrong-token", 0, "dinner")
        assert (await _load_meal(meal_id)).clarification["state"] == "refine_failed"
    finally:
        await _restore_flags(flags)
        await _delete_user(user_id)


@pytest.mark.asyncio
async def test_habits_written_from_answer_and_second_pass_reaches_strong_prior(
    monkeypatch, tmp_path
):
    """Answering the same question twice with 'Сыр' makes the habit strong."""
    user_id = await _create_user(meal_ai_daily_count=0, total_ai_requests=0)
    flags = await _set_flags({"food_habits_enabled": True})
    try:
        photo = tmp_path / "meal.jpg"
        photo.write_bytes(b"fake-image")
        for attempt in range(2):
            async with async_session_maker() as db:
                meal = Meal(
                    user_id=user_id,
                    eaten_at=datetime(2026, 12, 20 + attempt, 18, 30, tzinfo=timezone.utc),
                    photo_path=str(photo),
                    status=MealStatus.COMPLETED,
                    meal_type="dinner",
                    dish_name="Котлета по-киевски",
                    dish_key="котлета по-киевски",
                    calories=330.0, protein_g=27.0, fat_g=16.0, carbs_g=18.0,
                    dish_attributes_json=json.dumps({"model": {"hidden_fat": "cheese"}, "confirmed": {}}),
                    tags="[]",
                )
                db.add(meal)
                await db.commit()
                await db.refresh(meal)
                # First pass writes the meal habit row (freq only)
                from app.services.food_habits import record_meal_habit
                await record_meal_habit(db, meal, now=datetime(2026, 12, 20 + attempt, 19, 0, tzinfo=timezone.utc))
                await db.commit()
                # User answer arrives through the clarification state machine
                meal.clarification_json = json.dumps(
                    {
                        "state": "pending",
                        "question": "Внутри котлеты масло или сыр?",
                        "options": [
                            {"id": "opt_0", "label": "Масло", "attributes": {"hidden_fat": "butter"}, "estimate": None, "is_unknown": False},
                            {"id": "opt_1", "label": "Сыр", "attributes": {"hidden_fat": "cheese"}, "estimate": None, "is_unknown": False},
                            {"id": "unknown", "label": "Не знаю", "attributes": {}, "estimate": None, "is_unknown": True},
                        ],
                        "assumed_option": "opt_0",
                        "assumption_label": "масло",
                        "previous_analysis": {"calories": 330.0},
                    },
                    ensure_ascii=False,
                )
                await db.commit()
                meal_id = meal.id
            from app.services.food_habits import record_confirmed_attributes
            async with async_session_maker() as db:
                locked = (await db.execute(select(Meal).where(Meal.id == meal_id))).scalar_one()
                await record_confirmed_attributes(
                    db, locked, {"hidden_fat": "cheese"}, source="clarification"
                )
                await db.commit()
        async with async_session_maker() as db:
            habit = (
                await db.execute(
                    select(UserFoodHabit).where(UserFoodHabit.user_id == user_id)
                )
            ).scalar_one()
            assert habit.attributes["hidden_fat"]["value"] == "cheese"
            assert habit.attributes["hidden_fat"]["confirmations"] == 2
        from app.services.food_habits import load_habit_profiles_map
        async with async_session_maker() as db:
            profiles = await load_habit_profiles_map(db, user_id)
        assert profiles["котлета по-киевски"]["attributes"]["hidden_fat"]["strong"] is True
    finally:
        await _restore_flags(flags)
        await _delete_user(user_id)
