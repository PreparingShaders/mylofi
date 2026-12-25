"""Rolling summary windows: week/month are day-7/day-30, never calendar resets."""

from __future__ import annotations

import uuid
from datetime import datetime, timedelta, timezone

import pytest

from app.models import (
    ExerciseCatalog,
    ExerciseMuscleTarget,
    WorkoutSession,
    WorkoutSessionExercise,
    WorkoutSessionStatus,
    WorkoutSet,
)
from app.services.muscle_load import build_muscle_map
from app.services.workout import get_filtered_tonnage, get_workout_history_stats

# Monday morning right after a Sunday evening workout.
MONDAY = datetime(2026, 12, 21, 10, 0, tzinfo=timezone.utc)
SUNDAY_EVENING = datetime(2026, 12, 20, 20, 0, tzinfo=timezone.utc)


def _name(prefix: str) -> str:
    return f"{prefix} {uuid.uuid4().hex[:8]}"


async def _catalog(db_session, name: str, muscle_group: str):
    row = ExerciseCatalog(
        user_id=None,
        name=name,
        muscle_group=muscle_group,
        equipment="barbell",
        is_compound=True,
        is_active=True,
    )
    row.muscle_targets = [
        ExerciseMuscleTarget(muscle_group=muscle_group, region=None, role="primary")
    ]
    db_session.add(row)
    await db_session.flush()
    return row


async def _session(db_session, user_id: int, when: datetime, exercises, duration=1800):
    session = WorkoutSession(
        user_id=user_id,
        name="Rolling test",
        status=WorkoutSessionStatus.COMPLETED,
        started_at=when - timedelta(minutes=30),
        completed_at=when,
        duration_seconds=duration,
    )
    db_session.add(session)
    await db_session.flush()
    for index, (name, sets, weight, reps) in enumerate(exercises):
        exercise = WorkoutSessionExercise(
            session_id=session.id,
            name=name,
            order=index,
            exercise_type="weight_reps",
            equipment="barbell",
        )
        db_session.add(exercise)
        await db_session.flush()
        for set_number in range(1, sets + 1):
            db_session.add(
                WorkoutSet(
                    exercise_id=exercise.id,
                    set_number=set_number,
                    weight_kg=weight,
                    reps=reps,
                    is_completed=True,
                )
            )
    await db_session.flush()
    return session


@pytest.mark.asyncio
async def test_history_stats_week_is_rolling_seven_days(db_session, normal_user):
    await _session(db_session, normal_user.id, SUNDAY_EVENING, [("Жим лёжа", 4, 60.0, 10)])
    await _session(
        db_session,
        normal_user.id,
        MONDAY - timedelta(days=8),
        [("Жим лёжа", 2, 60.0, 10)],
    )
    await _session(
        db_session,
        normal_user.id,
        MONDAY - timedelta(days=31),
        [("Жим лёжа", 2, 60.0, 10)],
    )

    week = await get_workout_history_stats(db_session, normal_user.id, "week", now=MONDAY)
    month = await get_workout_history_stats(db_session, normal_user.id, "month", now=MONDAY)
    all_time = await get_workout_history_stats(db_session, normal_user.id, "all", now=MONDAY)

    # Sunday evening is still part of the rolling week on Monday morning.
    assert week["total_workouts"] == 1
    assert week["total_tonnage_kg"] == 2400
    # Rolling 30 days: the 8-day-old session counts, the 31-day-old one does not.
    assert month["total_workouts"] == 2
    assert all_time["total_workouts"] == 3


@pytest.mark.asyncio
async def test_tonnage_week_is_rolling_and_returns_breakdown(db_session, normal_user):
    bench_name = _name("Жим")
    row_name = _name("Тяга")
    await _catalog(db_session, bench_name, "chest")
    await _catalog(db_session, row_name, "back")

    await _session(
        db_session,
        normal_user.id,
        SUNDAY_EVENING,
        [(bench_name, 4, 60.0, 10), (row_name, 2, 50.0, 10)],
    )
    await _session(
        db_session,
        normal_user.id,
        MONDAY - timedelta(days=8),
        [(bench_name, 2, 60.0, 10)],
    )

    data = await get_filtered_tonnage(db_session, normal_user.id, "week", now=MONDAY)

    assert data["range"]["start"].startswith("2026-12-14T10:00:00")
    assert data["range"]["end"].startswith("2026-12-21T10:00:00")
    assert data["workouts_count"] == 1
    assert data["total_tonnage_kg"] == 3400.0
    assert data["previous_total_tonnage_kg"] == 1200.0
    assert data["delta_percent"] == 183.3
    assert data["duration_seconds"] == 1800
    assert data["avg_duration_seconds"] == 1800

    breakdown = {item["key"]: item for item in data["breakdown"]}
    assert breakdown["chest"]["tonnage_kg"] == 2400.0
    assert breakdown["chest"]["previous_tonnage_kg"] == 1200.0
    assert breakdown["chest"]["sets_count"] == 4
    assert breakdown["back"]["tonnage_kg"] == 1000.0
    assert breakdown["back"]["previous_tonnage_kg"] == 0.0

    recent = data["recent_workouts"]
    assert len(recent) == 2
    assert recent[0]["tonnage_kg"] == 3400.0
    assert recent[1]["tonnage_kg"] == 1200.0
    assert {g["key"] for g in recent[0]["groups"]} == {"chest", "back"}

    filtered = await get_filtered_tonnage(
        db_session, normal_user.id, "week", muscle_group="chest", now=MONDAY
    )
    assert filtered["total_tonnage_kg"] == 2400.0
    assert [item["key"] for item in filtered["breakdown"]] == ["chest"]
    assert [item["tonnage_kg"] for item in filtered["recent_workouts"]] == [2400.0, 1200.0]


@pytest.mark.asyncio
async def test_tonnage_month_is_rolling_thirty_days(db_session, normal_user):
    bench_name = _name("Жим")
    await _catalog(db_session, bench_name, "chest")
    await _session(
        db_session,
        normal_user.id,
        MONDAY - timedelta(days=29),
        [(bench_name, 2, 50.0, 10)],
    )
    await _session(
        db_session,
        normal_user.id,
        MONDAY - timedelta(days=31),
        [(bench_name, 2, 50.0, 10)],
    )

    data = await get_filtered_tonnage(db_session, normal_user.id, "month", now=MONDAY)

    assert data["workouts_count"] == 1
    assert data["total_tonnage_kg"] == 1000.0


@pytest.mark.asyncio
async def test_tonnage_breakdown_resolves_group_from_snapshot_targets(db_session, normal_user):
    """A renamed/custom exercise still lands in its muscle group via the snapshot."""
    session = WorkoutSession(
        user_id=normal_user.id,
        name="Snapshot session",
        status=WorkoutSessionStatus.COMPLETED,
        started_at=SUNDAY_EVENING - timedelta(minutes=30),
        completed_at=SUNDAY_EVENING,
        duration_seconds=1200,
    )
    db_session.add(session)
    await db_session.flush()
    exercise = WorkoutSessionExercise(
        session_id=session.id,
        name=f"Личное упражнение {uuid.uuid4().hex[:6]}",
        order=0,
        exercise_type="weight_reps",
        muscle_targets_json='{"version":1,"targets":[{"muscle_group":"back","region":"lats","role":"primary"}]}',
    )
    db_session.add(exercise)
    await db_session.flush()
    db_session.add(
        WorkoutSet(
            exercise_id=exercise.id,
            set_number=1,
            weight_kg=50.0,
            reps=10,
            is_completed=True,
        )
    )
    await db_session.flush()

    data = await get_filtered_tonnage(db_session, normal_user.id, "week", now=MONDAY)
    breakdown = {item["key"]: item for item in data["breakdown"]}

    assert breakdown["back"]["tonnage_kg"] == 500.0
    assert "other" not in breakdown


@pytest.mark.asyncio
async def test_recovery_keeps_decaying_across_the_week_boundary(db_session, normal_user):
    bench_name = _name("Жим")
    await _catalog(db_session, bench_name, "chest")
    await _session(
        db_session,
        normal_user.id,
        SUNDAY_EVENING,
        [(bench_name, 4, 60.0, 10)],
    )

    data = await build_muscle_map(db_session, normal_user.id, now=MONDAY)
    chest = data["groups"]["chest"]

    # Monday morning is ~14 hours after the Sunday workout: hours keep running
    # instead of resetting with the calendar week.
    assert chest["fatigue_score"] > 30
    assert chest["recovery_status"] in ("recovering", "fatigued")
    assert chest["recovery_status"] != "ready"
    assert chest["recovery_status"] != "no_data"


@pytest.mark.asyncio
async def test_history_stats_reports_best_set_activity_and_active_days(db_session, normal_user):
    await _session(
        db_session,
        normal_user.id,
        SUNDAY_EVENING,
        [("Жим лёжа", 2, 70.0, 8)],
    )
    await _session(
        db_session,
        normal_user.id,
        MONDAY - timedelta(hours=1),
        [("Жим лёжа", 1, 75.0, 8), ("Отжимания", 1, 0.0, 12)],
    )

    week = await get_workout_history_stats(db_session, normal_user.id, "week", now=MONDAY)

    assert week["active_days"] == 2
    assert week["working_reps"] == 8 + 8 + 8 + 12
    assert week["best_set"] == {
        "exercise_name": "Жим лёжа",
        "weight_kg": 75.0,
        "reps": 8,
        "e1rm": 95.0,
        "achieved_at": (MONDAY - timedelta(hours=1)).isoformat(),
    }
    # The week activity is exactly 7 calendar bars including today.
    assert len(week["activity"]) == 7
    assert sum(day["workouts"] for day in week["activity"]) == 2
    assert sum(day["sets"] for day in week["activity"]) == 4
