"""API-level tests for clarification, completeness, habits and insight routes."""

import json
import uuid
from datetime import datetime, timedelta, timezone

import pytest
from fastapi import BackgroundTasks, HTTPException
from sqlalchemy import delete, select

from app.api.v1.routes.nutrition import (
    clarify_meal_endpoint,
    delete_nutrition_habits,
    get_nutrition_habits,
    react_to_insight_endpoint,
    set_day_completeness_endpoint,
)
from app.api.v1.admin import update_feature_flag
from app.models import (
    AppSetting,
    BackgroundJob,
    HabitEvent,
    Meal,
    MealStatus,
    NutritionDayMark,
    NutritionHabitInsight,
    User,
    UserFoodHabit,
)
from app.schemas import (
    DayCompletenessUpdate,
    FeatureFlagUpdate,
    InsightReactionRequest,
    MealClarifyRequest,
)
from app.services.admin_metrics import collect_ai_metrics


def _clarification_payload(state="pending", **overrides):
    payload = {
        "state": state,
        "question": "Внутри котлеты масло или сыр?",
        "options": [
            {"id": "opt_0", "label": "Масло", "attributes": {"hidden_fat": "butter"}, "estimate": {"calories": 410, "protein_g": 24, "fat_g": 27, "carbs_g": 18}, "is_unknown": False},
            {"id": "opt_1", "label": "Сыр", "attributes": {"hidden_fat": "cheese"}, "estimate": {"calories": 330, "protein_g": 27, "fat_g": 16, "carbs_g": 18}, "is_unknown": False},
            {"id": "unknown", "label": "Не знаю", "attributes": {}, "estimate": None, "is_unknown": True},
        ],
        "assumed_option": "opt_0",
        "assumption_label": "масло",
        "habit_used": False,
        "impact": {"kcal_spread": 80.0, "fat_spread": 11.0, "carbs_spread": 0.0},
        "answer": None,
        "resolved_at": None,
        "refine_job_token": None,
        "previous_analysis": {"calories": 410.0, "dish_name": "Котлета по-киевски"},
    }
    payload.update(overrides)
    return payload


async def _user(db_session, **overrides):
    user = User(
        email=f"test_habitapi_{uuid.uuid4().hex[:8]}@example.com",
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
    db_session.add(user)
    await db_session.commit()
    await db_session.refresh(user)
    return user


async def _meal_with_clarification(db_session, user, state_clarification):
    meal = Meal(
        user_id=user.id,
        eaten_at=datetime(2026, 12, 20, 18, 30, tzinfo=timezone.utc),
        calories=410.0, protein_g=24.0, fat_g=27.0, carbs_g=18.0,
        dish_name="Котлета по-киевски",
        dish_key="котлета по-киевски",
        clarification_json=json.dumps(state_clarification, ensure_ascii=False),
        status=MealStatus.COMPLETED,
        tags="[]",
    )
    db_session.add(meal)
    await db_session.commit()
    await db_session.refresh(meal)
    return meal


class _Resp:
    headers = {}


@pytest.mark.asyncio
async def test_clarification_endpoint_enqueues_refine_job_and_handles_unknown(db_session):
    user = await _user(db_session)

    meal = await _meal_with_clarification(db_session, user, _clarification_payload())
    tasks = BackgroundTasks()
    response = await clarify_meal_endpoint(
        meal_id=meal.id,
        payload=MealClarifyRequest(option_id="opt_1", text="с сыром"),
        background_tasks=tasks,
        tz_offset=0,
        db=db_session,
        current_user=user,
    )
    assert response.clarification.state == "refining"
    assert response.clarification.answer["label"] == "Сыр"
    assert len(tasks.tasks) == 1
    row = (await db_session.execute(select(Meal).where(Meal.id == meal.id))).scalar_one()
    clarification = row.clarification
    assert clarification["refine_job_token"]
    jobs = (
        await db_session.execute(
            select(BackgroundJob)
            .where(BackgroundJob.kind == "meal_photo")
            .order_by(BackgroundJob.id.desc())
            .limit(50)
        )
    ).scalars().all()
    matching = [
        json.loads(job.payload_json)
        for job in jobs
        if json.loads(job.payload_json).get("token") == clarification["refine_job_token"]
    ]
    assert len(matching) == 1
    job_payload = matching[0]
    assert job_payload["refine"] is True
    assert job_payload["meal_id"] == meal.id

    # Unknown option resolves without a job and without touching the quota.
    meal2 = await _meal_with_clarification(db_session, user, _clarification_payload())
    tasks2 = BackgroundTasks()
    response2 = await clarify_meal_endpoint(
        meal_id=meal2.id,
        payload=MealClarifyRequest(option_id="unknown"),
        background_tasks=tasks2,
        tz_offset=0,
        db=db_session,
        current_user=user,
    )
    assert response2.clarification.state == "answered_assumed"
    assert response2.clarification.answer["is_unknown"] is True
    assert len(tasks2.tasks) == 0

    # Re-answering an already resolved meal is a 409; an unknown option id is 422.
    with pytest.raises(HTTPException) as exc:
        await clarify_meal_endpoint(
            meal_id=meal2.id,
            payload=MealClarifyRequest(option_id="opt_1"),
            background_tasks=BackgroundTasks(),
            tz_offset=0,
            db=db_session,
            current_user=user,
        )
    assert exc.value.status_code == 409
    meal3 = await _meal_with_clarification(db_session, user, _clarification_payload())
    with pytest.raises(HTTPException) as exc:
        await clarify_meal_endpoint(
            meal_id=meal3.id,
            payload=MealClarifyRequest(option_id="nope"),
            background_tasks=BackgroundTasks(),
            tz_offset=0,
            db=db_session,
            current_user=user,
        )
    assert exc.value.status_code == 422

    # Another user cannot answer someone else's meal.
    other = await _user(db_session)
    with pytest.raises(HTTPException) as exc:
        await clarify_meal_endpoint(
            meal_id=meal3.id,
            payload=MealClarifyRequest(option_id="opt_1"),
            background_tasks=BackgroundTasks(),
            tz_offset=0,
            db=db_session,
            current_user=other,
        )
    assert exc.value.status_code == 404

    # Events recorded
    event_types = (
        await db_session.execute(
            select(HabitEvent.event_type).where(HabitEvent.user_id == user.id)
        )
    ).scalars().all()
    assert "clarification_answered" in event_types
    assert "clarification_skipped" in event_types


@pytest.mark.asyncio
async def test_day_completeness_endpoint_marks_and_rejects_today(db_session, monkeypatch):
    user = await _user(db_session)

    async def flag_on(db, key):
        return key == "food_completeness_enabled"

    monkeypatch.setattr("app.api.v1.routes.nutrition.is_feature_enabled", flag_on)
    yesterday = datetime.now(timezone.utc).date() - timedelta(days=1)
    result = await set_day_completeness_endpoint(
        day=yesterday.isoformat(),
        payload=DayCompletenessUpdate(status="complete_confirmed"),
        tz_offset=0,
        db=db_session,
        current_user=user,
    )
    assert result.status == "complete_confirmed"
    assert result.suspected is False
    mark = (
        await db_session.execute(
            select(NutritionDayMark).where(
                NutritionDayMark.user_id == user.id,
                NutritionDayMark.local_date == yesterday,
            )
        )
    ).scalar_one()
    assert mark.status == "complete_confirmed"

    partial = await set_day_completeness_endpoint(
        day=yesterday.isoformat(),
        payload=DayCompletenessUpdate(status="partial_confirmed"),
        tz_offset=0,
        db=db_session,
        current_user=user,
    )
    assert partial.status == "partial_confirmed"

    today = datetime.now(timezone.utc).date()
    with pytest.raises(HTTPException) as exc:
        await set_day_completeness_endpoint(
            day=today.isoformat(),
            payload=DayCompletenessUpdate(status="complete_confirmed"),
            tz_offset=0,
            db=db_session,
            current_user=user,
        )
    assert exc.value.status_code == 422
    with pytest.raises(HTTPException) as exc:
        await set_day_completeness_endpoint(
            day="not-a-date",
            payload=DayCompletenessUpdate(status="complete_confirmed"),
            tz_offset=0,
            db=db_session,
            current_user=user,
        )
    assert exc.value.status_code == 422


@pytest.mark.asyncio
async def test_habits_endpoints_profile_insight_reaction_and_clear(db_session, monkeypatch):
    user = await _user(db_session)
    all_on = {
        "new_year_enabled": True,
        "food_clarification_enabled": True,
        "food_habits_enabled": True,
        "food_completeness_enabled": True,
        "food_insights_enabled": True,
    }
    monkeypatch.setattr(
        "app.api.v1.routes.nutrition.get_feature_flags",
        lambda db: _async_return(all_on),
    )

    async def _flag_on(db, key):
        return True

    monkeypatch.setattr("app.api.v1.routes.nutrition.is_feature_enabled", _flag_on)

    # Empty profile works even with no habits yet.
    empty = await get_nutrition_habits(
        background_tasks=BackgroundTasks(),
        response=_Resp(),
        tz_offset=0,
        db=db_session,
        current_user=user,
    )
    assert empty.enabled is True
    assert empty.habits == []
    assert empty.active_insight is None
    assert empty.completeness_week is not None

    # Add a confirmed habit and an active insight.
    habit = UserFoodHabit(
        user_id=user.id,
        dish_key="творог",
        display_name="Творог",
        seen_count=3,
        decayed_score=2.8,
        last_seen_at=datetime.now(timezone.utc),
        recent_json=json.dumps([{"portion_g": 180, "calories": 220, "protein_g": 30, "fat_g": 9, "carbs_g": 6}]),
        attributes_json=json.dumps(
            {
                "fat_pct": {
                    "value": 5,
                    "confirmations": 2,
                    "last_confirmed_at": datetime.now(timezone.utc).isoformat(),
                    "source": "clarification",
                }
            }
        ),
    )
    insight = NutritionHabitInsight(
        user_id=user.id,
        pattern_key="dish_overage_source",
        kind="corrective",
        status="new",
        evidence_json=json.dumps({"days": 6, "window_days": 14}),
        text="За 14 дней блюдо было в 6 полных днях.",
        swap_text="Можно попробовать похожий вариант с меньшим количеством жира.",
        shown_count=0,
    )
    db_session.add_all([habit, insight])
    await db_session.commit()
    await db_session.refresh(insight)

    payload = await get_nutrition_habits(
        background_tasks=BackgroundTasks(),
        response=_Resp(),
        tz_offset=0,
        db=db_session,
        current_user=user,
    )
    assert len(payload.habits) == 1
    assert payload.habits[0].dish_key == "творог"
    assert payload.habits[0].attributes[0].label == "Жирность: 5%"
    assert payload.habits[0].typical["calories"] == 220.0
    assert payload.active_insight is not None
    assert payload.active_insight.id == insight.id
    assert payload.active_insight.status == "shown"
    assert payload.refresh_scheduled is False

    # Reaction dismisses the insight; a second reaction is a 409.
    reacted = await react_to_insight_endpoint(
        insight_id=insight.id,
        payload=InsightReactionRequest(reaction="dismissed"),
        response=_Resp(),
        db=db_session,
        current_user=user,
    )
    assert reacted.status == "dismissed"
    with pytest.raises(HTTPException) as exc:
        await react_to_insight_endpoint(
            insight_id=insight.id,
            payload=InsightReactionRequest(reaction="acted"),
            response=_Resp(),
            db=db_session,
            current_user=user,
        )
    assert exc.value.status_code == 409
    with pytest.raises(HTTPException) as exc:
        await react_to_insight_endpoint(
            insight_id=999999,
            payload=InsightReactionRequest(reaction="acted"),
            response=_Resp(),
            db=db_session,
            current_user=user,
        )
    assert exc.value.status_code == 404

    # After the reaction the card must stay populated: GET returns the last
    # resolved insight (with the chosen status) and when the next one may come.
    after_reaction = await get_nutrition_habits(
        background_tasks=BackgroundTasks(),
        response=_Resp(),
        tz_offset=0,
        db=db_session,
        current_user=user,
    )
    assert after_reaction.active_insight is None
    assert after_reaction.last_insight is not None
    assert after_reaction.last_insight.id == insight.id
    assert after_reaction.last_insight.status == "dismissed"
    assert after_reaction.next_insight_at is not None

    # Clearing the profile removes habits but not meals/history.
    deleted = await delete_nutrition_habits(db=db_session, current_user=user)
    assert deleted == {"deleted": 1}
    assert await get_nutrition_habits(
        background_tasks=BackgroundTasks(),
        response=_Resp(),
        tz_offset=0,
        db=db_session,
        current_user=user,
    ) is not None


async def _async_return(value):
    return value


@pytest.mark.asyncio
async def test_habits_endpoint_404_when_flag_off(db_session, monkeypatch):
    user = await _user(db_session)
    flags_off = {
        "new_year_enabled": True,
        "food_clarification_enabled": False,
        "food_habits_enabled": False,
        "food_completeness_enabled": False,
        "food_insights_enabled": False,
    }
    monkeypatch.setattr(
        "app.api.v1.routes.nutrition.get_feature_flags",
        lambda db: _async_return(flags_off),
    )

    async def _flag_off(db, key):
        return False

    monkeypatch.setattr("app.api.v1.routes.nutrition.is_feature_enabled", _flag_off)
    with pytest.raises(HTTPException) as exc:
        await get_nutrition_habits(
            background_tasks=BackgroundTasks(),
            response=_Resp(),
            tz_offset=0,
            db=db_session,
            current_user=user,
        )
    assert exc.value.status_code == 404
    with pytest.raises(HTTPException) as exc:
        await delete_nutrition_habits(db=db_session, current_user=user)
    assert exc.value.status_code == 404


@pytest.mark.asyncio
async def test_admin_generic_feature_flag_route(db_session, admin_user):
    # Snapshot real flags before toggling them: tests can share the dev DB, and
    # a bare delete in finally would leave food_* switches off.
    existing = list(
        (await db_session.execute(select(AppSetting))).scalars().all()
    )
    snapshot = [(row.key, row.value, row.updated_at) for row in existing]
    try:
        flags = await update_feature_flag(
            key="food_habits_enabled",
            payload=FeatureFlagUpdate(enabled=True),
            response=_Resp(),
            db=db_session,
            current_user=admin_user,
        )
        assert flags.food_habits_enabled is True
        assert flags.new_year_enabled in (True, False)
        flags = await update_feature_flag(
            key="food_habits_enabled",
            payload=FeatureFlagUpdate(enabled=False),
            response=_Resp(),
            db=db_session,
            current_user=admin_user,
        )
        assert flags.food_habits_enabled is False
        with pytest.raises(HTTPException) as exc:
            await update_feature_flag(
                key="unknown_flag",
                payload=FeatureFlagUpdate(enabled=True),
                response=_Resp(),
                db=db_session,
                current_user=admin_user,
            )
        assert exc.value.status_code == 404
    finally:
        await db_session.execute(delete(AppSetting))
        for key, value, updated_at in snapshot:
            db_session.add(AppSetting(key=key, value=value, updated_at=updated_at))
        await db_session.commit()


@pytest.mark.asyncio
async def test_admin_ai_metrics_include_nutrition_habit_rates(db_session):
    user = await _user(db_session)
    now = datetime.now(timezone.utc)
    meal = Meal(
        user_id=user.id,
        eaten_at=now,
        calories=400.0, protein_g=20.0, fat_g=15.0, carbs_g=40.0,
        dish_name="Котлета",
        dish_key="котлета",
        status=MealStatus.COMPLETED,
        tags="[]",
        updated_at=now,
    )
    db_session.add(meal)
    await db_session.flush()
    events = [
        HabitEvent(user_id=user.id, event_type="clarification_asked", payload_json="{}", created_at=now),
        HabitEvent(user_id=user.id, event_type="clarification_asked", payload_json="{}", created_at=now),
        HabitEvent(user_id=user.id, event_type="clarification_asked", payload_json="{}", created_at=now),
        HabitEvent(
            user_id=user.id,
            event_type="clarification_answered",
            payload_json=json.dumps({"is_assumed": True}),
            created_at=now,
        ),
        HabitEvent(
            user_id=user.id,
            event_type="clarification_answered",
            payload_json=json.dumps({"is_assumed": False}),
            created_at=now,
        ),
        HabitEvent(user_id=user.id, event_type="clarification_skipped", payload_json='{"via": "unknown"}', created_at=now),
        HabitEvent(
            user_id=user.id,
            event_type="clarification_refined",
            payload_json=json.dumps({"delta_kcal": -120.0}),
            created_at=now,
        ),
        HabitEvent(
            user_id=user.id,
            event_type="clarification_refined",
            payload_json=json.dumps({"delta_kcal": -80.0}),
            created_at=now,
        ),
        HabitEvent(
            user_id=user.id,
            event_type="day_partial_suspected",
            local_date=now.date() - timedelta(days=1),
            payload_json="{}",
            created_at=now,
        ),
        HabitEvent(
            user_id=user.id,
            event_type="insight_shown",
            payload_json=json.dumps({"kind": "corrective"}),
            created_at=now,
        ),
        HabitEvent(user_id=user.id, event_type="insight_acted", payload_json="{}", created_at=now),
    ]
    db_session.add_all(events)
    await db_session.flush()

    from app.services.admin_metrics import collect_nutrition_habit_metrics

    nutrition = await collect_nutrition_habit_metrics(db_session, now)
    assert nutrition["asked"] == 3
    assert nutrition["answer_rate"] == 100.0
    assert nutrition["assumption_miss_rate"] == 50.0
    assert nutrition["unknown_rate"] == 33.3
    assert nutrition["median_abs_delta_kcal"] == 100.0
    assert nutrition["refine_success_rate"] == 100.0
    assert nutrition["corrective_share"] == 100.0
    assert nutrition["insight_action_rate"] == 100.0
    assert nutrition["events"]["clarification_refined"] == 2
    # The full AI metrics payload always carries the nutrition_habits section.
    full_metrics = await collect_ai_metrics(db_session, 7)
    assert "nutrition_habits" in full_metrics
    assert "events" in full_metrics["nutrition_habits"]
