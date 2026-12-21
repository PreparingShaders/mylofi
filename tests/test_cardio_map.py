"""Cardio minutes on the body map: scale, aggregation and API contract."""

from __future__ import annotations

import uuid
from datetime import datetime, timedelta, timezone

import pytest

from app.models import (
    ExerciseCatalog,
    WorkoutSession,
    WorkoutSessionExercise,
    WorkoutSessionStatus,
    WorkoutSet,
)
from app.services.muscle_load import build_muscle_map
from app.services.muscle_map import cardio_load_level, cardio_volume_status

NOW = datetime(2026, 12, 19, 18, 0, tzinfo=timezone.utc)


def _name(prefix: str) -> str:
    return f"{prefix} {uuid.uuid4().hex[:8]}"


async def _cardio_catalog(
    db_session,
    *,
    name: str | None = None,
    user_id=None,
    exercise_type: str = "duration_distance",
    equipment: str = "treadmill",
) -> ExerciseCatalog:
    row = ExerciseCatalog(
        user_id=user_id,
        name=name or _name("Cardio"),
        muscle_group="cardio",
        equipment=equipment,
        is_compound=False,
        exercise_type=exercise_type,
    )
    db_session.add(row)
    await db_session.flush()
    return row


async def _session(
    db_session,
    user_id: int,
    when: datetime,
    exercises,
    *,
    status=WorkoutSessionStatus.COMPLETED,
):
    """exercises: list of dict(name, catalog_id, exercise_type, notes, sets=[...])."""
    session = WorkoutSession(
        user_id=user_id,
        name="Cardio test",
        status=status,
        started_at=when - timedelta(hours=1),
        completed_at=when,
    )
    db_session.add(session)
    await db_session.flush()
    for order, spec in enumerate(exercises):
        exercise = WorkoutSessionExercise(
            session_id=session.id,
            name=spec["name"],
            order=order,
            notes=spec.get("notes"),
            exercise_type=spec.get("exercise_type", "duration_distance"),
            equipment=spec.get("equipment", "treadmill"),
            catalog_id=spec.get("catalog_id"),
        )
        db_session.add(exercise)
        await db_session.flush()
        for index, set_spec in enumerate(spec.get("sets", [])):
            workout_set = WorkoutSet(
                exercise_id=exercise.id,
                set_number=index + 1,
                duration_seconds=set_spec.get("duration_seconds"),
                distance_m=set_spec.get("distance_m"),
                reps=set_spec.get("reps"),
                is_completed=set_spec.get("is_completed", True),
                set_type=set_spec.get("set_type", "normal"),
                completed_at=set_spec.get("completed_at"),
            )
            db_session.add(workout_set)
    await db_session.flush()
    return session


def test_cardio_load_scale_thresholds():
    assert [cardio_load_level(v) for v in (0, 0.1, 59.9, 60, 119.9, 120, 179.9, 180, 240)] == [
        0,
        1,
        1,
        2,
        2,
        3,
        3,
        4,
        4,
    ]
    assert [cardio_volume_status(v) for v in (0, 119.9, 120, 179.9, 180)] == [
        "below_target",
        "below_target",
        "within_target",
        "within_target",
        "above_target",
    ]


@pytest.mark.asyncio
async def test_cardio_minutes_use_completed_working_duration_sets(db_session, normal_user):
    cardio = await _cardio_catalog(db_session, name=_name("Treadmill"), user_id=normal_user.id)
    plank = ExerciseCatalog(
        user_id=normal_user.id,
        name=_name("Plank"),
        muscle_group="abs",
        equipment="bodyweight",
        is_compound=False,
        exercise_type="duration_only",
    )
    db_session.add(plank)
    await db_session.flush()

    await _session(
        db_session,
        normal_user.id,
        NOW - timedelta(hours=3),
        [{
            "name": cardio.name,
            "catalog_id": cardio.id,
            "exercise_type": "duration_distance",
            "sets": [
                {"duration_seconds": 1800},
                {"duration_seconds": 1200},
                {"duration_seconds": 900, "is_completed": False},
                {"duration_seconds": 600, "set_type": "warmup"},
            ],
        }],
    )
    await _session(
        db_session,
        normal_user.id,
        NOW - timedelta(hours=25),
        [
            {
                "name": cardio.name,
                "catalog_id": cardio.id,
                "exercise_type": "duration_distance",
                "sets": [{"duration_seconds": 3600}],
            },
            # A duration-only strength exercise (plank) is not cardio.
            {
                "name": plank.name,
                "catalog_id": plank.id,
                "exercise_type": "duration_only",
                "notes": "abs / bodyweight",
                "sets": [{"duration_seconds": 600, "reps": None}],
            },
        ],
    )
    await _session(
        db_session,
        normal_user.id,
        NOW - timedelta(hours=2),
        [{
            "name": cardio.name,
            "catalog_id": cardio.id,
            "sets": [{"duration_seconds": 3600}],
        }],
        status=WorkoutSessionStatus.CANCELLED,
    )
    await _session(
        db_session,
        normal_user.id,
        NOW - timedelta(days=10),
        [{
            "name": cardio.name,
            "catalog_id": cardio.id,
            "sets": [{"duration_seconds": 5400}],
        }],
    )

    data = await build_muscle_map(db_session, normal_user.id, now=NOW)
    cardio_data = data["cardio"]
    assert cardio_data["minutes_7d"] == 110.0
    assert cardio_data["seconds_7d"] == 6600
    assert cardio_data["sessions_7d"] == 2
    assert cardio_data["load_level"] == 2
    assert cardio_data["volume_status"] == "below_target"
    assert cardio_data["baseline_weekly_minutes"] == 30.0
    assert cardio_data["recovery_status"] == "no_data"
    assert cardio_data["target_weekly"] == {"min": 120.0, "max": 180.0}
    assert cardio_data["last_cardio_at"] is not None
    # The plank counts as abs stimulus, never as cardio minutes.
    assert data["groups"]["abs"]["stimulus_sets_7d"] == 1.0
    assert data["overall"]["invalid_events_count"] == 0


@pytest.mark.asyncio
async def test_cardio_overload_and_legacy_resolution(db_session, normal_user):
    legacy_name = _name("Legacy cardio")
    await _cardio_catalog(
        db_session,
        name=legacy_name,
        user_id=None,
        exercise_type="duration_only",
    )

    # Legacy row without catalog_id/snapshot is matched strictly by name.
    await _session(
        db_session,
        normal_user.id,
        NOW - timedelta(hours=2),
        [{
            "name": legacy_name,
            "exercise_type": "duration_only",
            "sets": [{"duration_seconds": 7200}],
        }],
    )
    # Notes-prefix fallback for an old cardio exercise with an unknown name.
    await _session(
        db_session,
        normal_user.id,
        NOW - timedelta(hours=1),
        [{
            "name": _name("Old spin bike"),
            "notes": "cardio / bike",
            "exercise_type": "duration_only",
            "sets": [{"duration_seconds": 3600}],
        }],
    )

    data = await build_muscle_map(db_session, normal_user.id, now=NOW)
    cardio = data["cardio"]
    assert cardio["minutes_7d"] == 180.0
    assert cardio["sessions_7d"] == 2
    assert cardio["load_level"] == 4
    assert cardio["volume_status"] == "above_target"
    assert data["unmapped"]["sets"] == 0


@pytest.mark.asyncio
async def test_cardio_adds_soft_muscle_layer_without_stimulus_sets(db_session, normal_user):
    rower = await _cardio_catalog(
        db_session,
        name=_name("Rower"),
        user_id=None,
        equipment="rower",
    )
    await _session(
        db_session,
        normal_user.id,
        NOW - timedelta(hours=2),
        [{
            "name": rower.name,
            "exercise_type": "duration_distance",
            "equipment": "rower",
            "sets": [{"duration_seconds": 1800}],
        }],
    )

    data = await build_muscle_map(db_session, normal_user.id, now=NOW)
    assert data["cardio"]["minutes_7d"] == 30.0
    muscles = data["cardio"]["muscles"]
    # 30 min rowing * 0.8 back share = 24 equivalent cardio minutes.
    assert muscles["back"] == {"minutes_7d": 24.0, "load_level": 1}
    assert muscles["abs"] == {"minutes_7d": 15.0, "load_level": 1}
    assert muscles["forearms"] == {"minutes_7d": 12.0, "load_level": 1}
    assert muscles["chest"] == {"minutes_7d": 0.0, "load_level": 0}
    # The cardio layer never changes stimulus sets.
    for group in ("back", "abs", "quadriceps", "forearms"):
        assert data["groups"][group]["stimulus_sets_7d"] == 0
        assert data["groups"][group]["load_level"] == 0


@pytest.mark.asyncio
async def test_cardio_bike_loads_legs_as_soft_layer(db_session, normal_user):
    bike = await _cardio_catalog(
        db_session,
        name=_name("Bike"),
        user_id=normal_user.id,
        equipment="bike",
    )
    await _session(
        db_session,
        normal_user.id,
        NOW - timedelta(hours=3),
        [{
            "name": bike.name,
            "catalog_id": bike.id,
            "equipment": "bike",
            "sets": [{"duration_seconds": 3600}],
        }],
    )

    data = await build_muscle_map(db_session, normal_user.id, now=NOW)
    muscles = data["cardio"]["muscles"]
    # 60 min bike * 0.9 quadriceps share = 54 min -> level 1 (<60).
    assert muscles["quadriceps"] == {"minutes_7d": 54.0, "load_level": 1}
    assert muscles["glutes"] == {"minutes_7d": 36.0, "load_level": 1}
    assert muscles["hamstrings"] == {"minutes_7d": 27.0, "load_level": 1}
    assert muscles["calves"] == {"minutes_7d": 21.0, "load_level": 1}
    assert data["groups"]["quadriceps"]["stimulus_sets_7d"] == 0


@pytest.mark.asyncio
async def test_cardio_future_session_is_excluded(db_session, normal_user):
    cardio = await _cardio_catalog(db_session, name=_name("Future cardio"), user_id=normal_user.id)
    await _session(
        db_session,
        normal_user.id,
        NOW + timedelta(days=2),
        [{
            "name": cardio.name,
            "catalog_id": cardio.id,
            "sets": [{"duration_seconds": 3600}],
        }],
    )

    data = await build_muscle_map(db_session, normal_user.id, now=NOW)
    assert data["cardio"]["minutes_7d"] == 0
    assert data["cardio"]["load_level"] == 0
    assert data["cardio"]["sessions_7d"] == 0
    assert data["overall"]["invalid_events_count"] == 1
