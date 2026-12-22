"""Regression tests for the 2026-12-22 audit fixes (workout batch)."""

from datetime import datetime, timedelta, timezone

import pytest

from app.models import (
    WorkoutSession,
    WorkoutSessionExercise,
    WorkoutSessionStatus,
    WorkoutSet,
)
from app.schemas import OfflineSessionSyncRequest, ProgramPreferencesPayload
from app.services.workout import (
    cancel_workout_session,
    complete_workout_session,
    get_workout_statistics,
    quick_start_workout,
    sync_offline_session,
)
from app.services.workout_program import (
    build_program_blueprint,
    validate_workout_program,
)


@pytest.mark.asyncio
async def test_completed_session_cannot_be_cancelled_and_cancelled_cannot_complete(
    db_session, normal_user
):
    active = WorkoutSession(
        user_id=normal_user.id,
        name="Активная",
        status=WorkoutSessionStatus.ACTIVE,
        started_at=datetime.now(timezone.utc),
    )
    db_session.add(active)
    await db_session.flush()

    completed = await complete_workout_session(db_session, active.id, normal_user.id)
    assert completed is not None
    assert completed.status == WorkoutSessionStatus.COMPLETED

    with pytest.raises(ValueError):
        await cancel_workout_session(db_session, active.id, normal_user.id)

    cancelled = WorkoutSession(
        user_id=normal_user.id,
        name="Отменённая",
        status=WorkoutSessionStatus.CANCELLED,
        started_at=datetime.now(timezone.utc),
    )
    db_session.add(cancelled)
    await db_session.flush()
    with pytest.raises(ValueError):
        await complete_workout_session(db_session, cancelled.id, normal_user.id)


@pytest.mark.asyncio
async def test_sync_offline_is_idempotent_by_client_session_id(db_session, normal_user):
    now = datetime.now(timezone.utc)
    payload = OfflineSessionSyncRequest(
        name="Офлайн-тренировка",
        client_session_id="local-session-abc",
        started_at=now - timedelta(minutes=30),
        completed_at=now,
        duration_seconds=1800,
        exercises=[],
    )
    first = await sync_offline_session(db_session, normal_user.id, payload)
    second = await sync_offline_session(db_session, normal_user.id, payload)
    assert first.id == second.id

    count = await db_session.execute(
        WorkoutSession.__table__.select().where(
            WorkoutSession.user_id == normal_user.id,
            WorkoutSession.client_session_id == "local-session-abc",
        )
    )
    assert len(count.all()) == 1


@pytest.mark.asyncio
async def test_sync_offline_rejects_reversed_dates(db_session, normal_user):
    now = datetime.now(timezone.utc)
    payload = OfflineSessionSyncRequest(
        name="Плохие даты",
        started_at=now,
        completed_at=now - timedelta(minutes=5),
        duration_seconds=300,
        exercises=[],
    )
    with pytest.raises(ValueError):
        await sync_offline_session(db_session, normal_user.id, payload)


@pytest.mark.asyncio
async def test_quick_start_strength_uses_base_lifts_and_rest(db_session, normal_user):
    session = await quick_start_workout(db_session, normal_user.id, "strength")
    names = [ex.name for ex in session.exercises]
    assert "Жим штанги лежа" in names
    assert "Фронтальные приседания со штангой" in names
    assert all(ex.rest_seconds == 150 for ex in session.exercises)
    assert all(
        st.reps == 5 and st.duration_seconds is None
        for ex in session.exercises
        for st in ex.sets
    )
    # Clean up the active session so other tests in the same transaction are
    # not affected by the one-active-session invariant.
    await cancel_workout_session(db_session, session.id, normal_user.id)


def _catalog_pool():
    from types import SimpleNamespace

    return [
        SimpleNamespace(id=1, name="Приседания", muscle_group="quadriceps", equipment="barbell", is_compound=True, exercise_type="weight_reps"),
        SimpleNamespace(id=2, name="Жим", muscle_group="chest", equipment="dumbbell", is_compound=True, exercise_type="weight_reps"),
        SimpleNamespace(id=3, name="Тяга", muscle_group="back", equipment="dumbbell", is_compound=True, exercise_type="weight_reps"),
        SimpleNamespace(id=4, name="Планка", muscle_group="abs", equipment="bodyweight", is_compound=False, exercise_type="duration_only"),
        SimpleNamespace(id=5, name="Бег", muscle_group="cardio", equipment="outdoor", is_compound=False, exercise_type="duration_distance"),
    ]


def test_program_validator_enforces_sets_limits_and_heart_pressure():
    pool = _catalog_pool()
    prefs = ProgramPreferencesPayload(
        goal="general",
        experience="novice",
        location="gym",
        available_equipment=["bodyweight", "dumbbell", "barbell", "outdoor"],
        days_per_week=1,
        duration_minutes=45,
        limitations={"tags": ["heart_pressure"]},
        cardio_preference="after_strength",
    )
    blueprint = build_program_blueprint(prefs, pool)
    day = blueprint["days"][0]
    allowed_by_id = {row.id: row for row in pool}
    result = {
        "name": "План",
        "days": [
            {
                "exercises": [
                    {"catalog_id": 1, "sets": 8, "reps": 30, "rest_seconds": 300},
                    {"catalog_id": 2, "sets": 8, "reps": 30, "rest_seconds": 300},
                    {"catalog_id": 4, "reps": 10},
                    {"catalog_id": 5},
                ]
            }
        ],
    }
    validated = validate_workout_program(result, blueprint, allowed_by_id)
    exercises = validated["days"][0]["exercises"]
    assert sum(item["sets"] for item in exercises) <= day["max_sets"]
    strength = [item for item in exercises if item["duration_seconds"] is None]
    assert all(item["sets"] <= 3 for item in strength)
    assert all(item["rest_seconds"] <= 300 for item in strength)
    plank = next(item for item in exercises if item["catalog_id"] == 4)
    assert plank["reps"] is None
    assert plank["duration_seconds"] == 60


@pytest.mark.asyncio
async def test_warmup_excluded_from_tonnage_and_pr_uses_one_set(db_session, normal_user):
    session = WorkoutSession(
        user_id=normal_user.id,
        name="Статистика",
        status=WorkoutSessionStatus.COMPLETED,
        started_at=datetime.now(timezone.utc) - timedelta(hours=1),
        completed_at=datetime.now(timezone.utc),
        duration_seconds=3600,
    )
    db_session.add(session)
    await db_session.flush()
    exercise = WorkoutSessionExercise(session_id=session.id, name="Тест-жим", order=0)
    db_session.add(exercise)
    await db_session.flush()
    db_session.add_all(
        [
            # Warmup with a heavier weight than the working set must not win PR.
            WorkoutSet(exercise_id=exercise.id, set_number=1, weight_kg=200, reps=5, is_completed=True, set_type="warmup"),
            WorkoutSet(exercise_id=exercise.id, set_number=2, weight_kg=120, reps=1, is_completed=True, set_type="normal"),
            WorkoutSet(exercise_id=exercise.id, set_number=3, weight_kg=60, reps=15, is_completed=True, set_type="normal"),
        ]
    )
    await db_session.flush()

    stats = await get_workout_statistics(db_session, normal_user.id)
    assert stats["total_volume_kg"] == 120 * 1 + 60 * 15
    record = next(item for item in stats["personal_records"] if item["name"] == "Тест-жим")
    # All fields come from the single best-e1RM set (120x1), not MAX(reps)=15.
    assert record["best_weight_kg"] == 120.0
    assert record["best_reps"] == 1
