"""PR-3/PR-4: cardio is measured in time and distance, not weight × reps.

The tests pin the contract the UI relies on: a cardio exercise seeds one
duration-based set with ``reps = NULL``, the measurements round-trip through the
API service, cardio is excluded from tonnage, and history aggregates count it.
"""

from datetime import datetime, timedelta, timezone

import pytest
from sqlalchemy import select

from app.models import (
    ExerciseCatalog,
    WorkoutSession,
    WorkoutSessionExercise,
    WorkoutSessionStatus,
    WorkoutSet,
    WorkoutTemplate,
    WorkoutTemplateExercise,
)
from app.schemas import OfflineSessionSyncRequest, WorkoutSetCreate
from app.services.exercise_data import (
    CARDIO_EXERCISES,
    CURATED_EXERCISE_SEED,
    DDX_CARDIO_EXERCISES,
    DURATION_ONLY_EXERCISES,
    EQUIPMENT,
    MUSCLE_GROUPS,
)
from app.services.workout import (
    _session_tonnage,
    add_exercise_to_session,
    build_session_exercises_from_template,
    create_session_set,
    get_last_exercise_sets,
    get_workout_history_stats,
    get_workout_session_detail,
    sync_offline_session,
    update_set_completion,
)

BASE = datetime(2026, 12, 10, 12, 0, tzinfo=timezone.utc)
CARDIO_NAME = "Бег на дорожке"


def _flush_instead_of_commit(db_session, monkeypatch) -> None:
    """Keep the fixture's outer transaction open while honouring commit()."""

    async def _flush() -> None:
        await db_session.flush()

    monkeypatch.setattr(db_session, "commit", _flush)


def test_cardio_catalog_is_russian_and_typed() -> None:
    assert MUSCLE_GROUPS["cardio"] == "Кардио"
    assert len(CARDIO_EXERCISES) == 14
    assert {item["muscle_group"] for item in CARDIO_EXERCISES} == {"cardio"}
    assert {item["exercise_type"] for item in CARDIO_EXERCISES} == {
        "duration_only",
        "duration_distance",
    }
    for item in CARDIO_EXERCISES:
        assert item["equipment"] in EQUIPMENT
        assert not any("A" <= ch <= "z" for ch in item["name"])
    assert DURATION_ONLY_EXERCISES == ["Планка", "Боковая планка"]


def test_ddx_cardio_catalog_adds_skill_line_and_bike_variants() -> None:
    assert len(DDX_CARDIO_EXERCISES) == 10
    assert {item["equipment"] for item in DDX_CARDIO_EXERCISES} == {
        "skillmill",
        "ski_erg",
        "air_bike",
        "bike",
        "elliptical",
        "stair_climber",
    }
    for item in DDX_CARDIO_EXERCISES:
        assert item["muscle_group"] == "cardio"
        assert item["equipment"] in EQUIPMENT
        assert item["exercise_type"] in {"duration_only", "duration_distance"}
        assert not any("A" <= ch <= "z" for ch in item["name"])
    curated = {item["name"]: item for item in CURATED_EXERCISE_SEED}
    for item in DDX_CARDIO_EXERCISES:
        assert curated[item["name"]]["exercise_type"] == item["exercise_type"]


def test_cardio_set_schema_accepts_null_reps() -> None:
    created = WorkoutSetCreate(
        set_number=1,
        reps=None,
        duration_seconds=1800,
        distance_m=5200,
        incline_percent=2.0,
    )
    assert created.reps is None
    assert created.duration_seconds == 1800


async def _cardio_catalog(db_session) -> ExerciseCatalog:
    result = await db_session.execute(
        select(ExerciseCatalog).where(
            ExerciseCatalog.user_id.is_(None),
            ExerciseCatalog.muscle_group == "cardio",
            ExerciseCatalog.name == CARDIO_NAME,
        )
    )
    row = result.scalar_one_or_none()
    assert row is not None, "migration 028 must seed the cardio catalog"
    return row


@pytest.mark.asyncio
async def test_adding_cardio_seeds_one_duration_set(db_session, normal_user, monkeypatch) -> None:
    _flush_instead_of_commit(db_session, monkeypatch)
    cardio = await _cardio_catalog(db_session)

    session = WorkoutSession(
        user_id=normal_user.id,
        name="Cardio add test",
        status=WorkoutSessionStatus.ACTIVE,
        started_at=BASE,
    )
    db_session.add(session)
    await db_session.flush()

    updated = await add_exercise_to_session(
        db_session, normal_user.id, session.id, cardio.id
    )

    assert updated is not None
    exercise = updated.exercises[0]
    assert exercise.exercise_type == "duration_distance"
    assert exercise.equipment == "treadmill"
    assert len(exercise.sets) == 1
    assert exercise.sets[0].reps is None
    assert exercise.sets[0].weight_kg is None


@pytest.mark.asyncio
async def test_cardio_fields_round_trip_through_set_update(
    db_session, normal_user, monkeypatch
) -> None:
    _flush_instead_of_commit(db_session, monkeypatch)

    session = WorkoutSession(
        user_id=normal_user.id,
        name="Cardio update test",
        status=WorkoutSessionStatus.ACTIVE,
        started_at=BASE,
    )
    db_session.add(session)
    await db_session.flush()
    exercise = WorkoutSessionExercise(
        session_id=session.id,
        name=CARDIO_NAME,
        order=0,
        exercise_type="duration_distance",
        equipment="treadmill",
    )
    db_session.add(exercise)
    await db_session.flush()
    workout_set = WorkoutSet(
        exercise_id=exercise.id,
        set_number=1,
        reps=None,
        duration_seconds=1200,
        distance_m=4000,
    )
    db_session.add(workout_set)
    await db_session.flush()

    updated = await update_set_completion(
        db_session,
        workout_set.id,
        normal_user.id,
        is_completed=True,
        duration_seconds=1800,
        distance_m=5200,
        incline_percent=2.5,
        resistance_level=7,
        calories=420,
        avg_heart_rate=148,
    )

    assert updated.is_completed is True
    assert updated.reps is None
    assert updated.duration_seconds == 1800
    assert updated.distance_m == 5200
    assert updated.incline_percent == 2.5
    assert updated.resistance_level == 7
    assert updated.calories == 420
    assert updated.avg_heart_rate == 148


@pytest.mark.asyncio
async def test_last_exercise_sets_finds_cardio(db_session, normal_user) -> None:
    session = WorkoutSession(
        user_id=normal_user.id,
        name="Cardio history test",
        status=WorkoutSessionStatus.COMPLETED,
        started_at=BASE,
        completed_at=BASE + timedelta(minutes=30),
    )
    db_session.add(session)
    await db_session.flush()
    exercise = WorkoutSessionExercise(
        session_id=session.id,
        name=CARDIO_NAME,
        order=0,
        exercise_type="duration_distance",
        equipment="treadmill",
    )
    db_session.add(exercise)
    await db_session.flush()
    db_session.add(
        WorkoutSet(
            exercise_id=exercise.id,
            set_number=1,
            reps=None,
            is_completed=True,
            duration_seconds=1800,
            distance_m=5200,
        )
    )
    await db_session.flush()

    past = await get_last_exercise_sets(db_session, normal_user.id, CARDIO_NAME)

    assert past is not None and len(past) == 1
    assert past[0].duration_seconds == 1800
    assert past[0].distance_m == 5200


@pytest.mark.asyncio
async def test_cardio_is_excluded_from_tonnage_and_counted_in_stats(
    db_session, normal_user
) -> None:
    session = WorkoutSession(
        user_id=normal_user.id,
        name="Mixed stats test",
        status=WorkoutSessionStatus.COMPLETED,
        started_at=BASE,
        completed_at=BASE + timedelta(minutes=45),
        duration_seconds=2700,
    )
    db_session.add(session)
    await db_session.flush()
    strength = WorkoutSessionExercise(
        session_id=session.id, name="Жим штанги лежа", order=0, exercise_type="weight_reps"
    )
    cardio = WorkoutSessionExercise(
        session_id=session.id,
        name=CARDIO_NAME,
        order=1,
        exercise_type="duration_distance",
        equipment="treadmill",
    )
    db_session.add_all([strength, cardio])
    await db_session.flush()
    strength_set = WorkoutSet(
        exercise_id=strength.id, set_number=1, weight_kg=80, reps=5, is_completed=True
    )
    cardio_set = WorkoutSet(
        exercise_id=cardio.id,
        set_number=1,
        reps=None,
        is_completed=True,
        duration_seconds=1800,
        distance_m=5000,
    )
    db_session.add_all([strength_set, cardio_set])
    await db_session.flush()

    stats = await get_workout_history_stats(db_session, normal_user.id)

    assert stats["total_tonnage_kg"] == 400
    assert stats["total_cardio_seconds"] == 1800
    assert stats["total_distance_m"] == 5000
    assert _session_tonnage([strength, cardio]) == 400


@pytest.mark.asyncio
async def test_template_carries_cardio_targets_into_session(
    db_session, normal_user
) -> None:
    template = WorkoutTemplate(user_id=normal_user.id, name="Cardio template")
    db_session.add(template)
    await db_session.flush()
    db_session.add(
        WorkoutTemplateExercise(
            template_id=template.id,
            name=CARDIO_NAME,
            order=0,
            target_sets=1,
            target_reps=None,
            exercise_type="duration_distance",
            target_duration_seconds=1800,
            target_distance_m=5200,
            rest_seconds=0,
        )
    )
    await db_session.flush()
    await db_session.refresh(template, attribute_names=["exercises"])

    built = await build_session_exercises_from_template(
        db_session, template, normal_user.id
    )

    assert len(built) == 1
    exercise = built[0]
    assert exercise.exercise_type == "duration_distance"
    # Equipment is looked up from the catalog so the cardio row knows which
    # secondary field (incline for a treadmill) to show.
    assert exercise.equipment == "treadmill"
    assert len(exercise.sets) == 1
    workout_set = exercise.sets[0]
    assert workout_set.reps is None
    assert workout_set.weight_kg is None
    assert workout_set.duration_seconds == 1800
    assert workout_set.distance_m == 5200


@pytest.mark.asyncio
async def test_stale_template_inherits_catalog_cardio_type(
    db_session, normal_user
) -> None:
    """A template saved before cardio types existed must inherit the new metrics."""
    template = WorkoutTemplate(user_id=normal_user.id, name="Old plan")
    db_session.add(template)
    await db_session.flush()
    db_session.add(
        WorkoutTemplateExercise(
            template_id=template.id,
            name=CARDIO_NAME,
            order=0,
            target_sets=1,
            target_reps=10,
            # The column default a pre-cardio build wrote.
            exercise_type="weight_reps",
            target_duration_seconds=1800,
            target_distance_m=5200,
            rest_seconds=90,
        )
    )
    await db_session.flush()
    await db_session.refresh(template, attribute_names=["exercises"])

    built = await build_session_exercises_from_template(
        db_session, template, normal_user.id
    )

    assert len(built) == 1
    exercise = built[0]
    assert exercise.exercise_type == "duration_distance"
    assert exercise.equipment == "treadmill"
    workout_set = exercise.sets[0]
    assert workout_set.reps is None
    assert workout_set.weight_kg is None
    assert workout_set.duration_seconds == 1800
    assert workout_set.distance_m == 5200


@pytest.mark.asyncio
async def test_creating_another_cardio_interval_copies_previous_measurements(
    db_session, normal_user, monkeypatch
) -> None:
    _flush_instead_of_commit(db_session, monkeypatch)
    session = WorkoutSession(
        user_id=normal_user.id,
        name="Cardio interval test",
        status=WorkoutSessionStatus.ACTIVE,
        started_at=BASE,
    )
    db_session.add(session)
    await db_session.flush()
    exercise = WorkoutSessionExercise(
        session_id=session.id,
        name=CARDIO_NAME,
        order=0,
        exercise_type="duration_distance",
        equipment="treadmill",
    )
    db_session.add(exercise)
    await db_session.flush()
    db_session.add(
        WorkoutSet(
            exercise_id=exercise.id,
            set_number=1,
            reps=None,
            duration_seconds=1200,
            distance_m=4000,
            incline_percent=2.0,
        )
    )
    await db_session.flush()

    created = await create_session_set(db_session, normal_user.id, exercise.id)

    assert created is not None
    assert created.set_number == 2
    assert created.reps is None
    assert created.weight_kg is None
    assert created.duration_seconds == 1200
    assert created.distance_m == 4000
    assert created.incline_percent == 2.0


@pytest.mark.asyncio
async def test_offline_sync_keeps_cardio_type_and_measurements(
    db_session, normal_user, monkeypatch
) -> None:
    _flush_instead_of_commit(db_session, monkeypatch)
    payload = OfflineSessionSyncRequest(
        name="Offline cardio",
        started_at=BASE,
        completed_at=BASE + timedelta(minutes=30),
        duration_seconds=1800,
        exercises=[
            {
                "name": CARDIO_NAME,
                "order": 0,
                "exercise_type": "duration_distance",
                "equipment": "treadmill",
                "sets": [
                    {
                        "set_number": 1,
                        "reps": None,
                        "weight_kg": None,
                        "is_completed": True,
                        "duration_seconds": 1800,
                        "distance_m": 5200,
                        "incline_percent": 2.5,
                        "calories": 420,
                        "avg_heart_rate": 148,
                    }
                ],
            }
        ],
    )

    session = await sync_offline_session(db_session, normal_user.id, payload)

    exercise = session.exercises[0]
    assert exercise.exercise_type == "duration_distance"
    assert exercise.equipment == "treadmill"
    workout_set = exercise.sets[0]
    assert workout_set.reps is None
    assert workout_set.duration_seconds == 1800
    assert workout_set.distance_m == 5200
    assert workout_set.incline_percent == 2.5
    assert workout_set.calories == 420
    assert workout_set.avg_heart_rate == 148


@pytest.mark.asyncio
async def test_session_detail_separates_cardio_from_strength_metrics(
    db_session, normal_user
) -> None:
    session = WorkoutSession(
        user_id=normal_user.id,
        name="Detail cardio test",
        status=WorkoutSessionStatus.COMPLETED,
        started_at=BASE,
        completed_at=BASE + timedelta(minutes=40),
        duration_seconds=2400,
    )
    db_session.add(session)
    await db_session.flush()
    strength = WorkoutSessionExercise(
        session_id=session.id,
        name="Жим штанги лежа",
        order=0,
        exercise_type="weight_reps",
    )
    cardio = WorkoutSessionExercise(
        session_id=session.id,
        name=CARDIO_NAME,
        order=1,
        exercise_type="duration_distance",
        equipment="treadmill",
    )
    db_session.add_all([strength, cardio])
    await db_session.flush()
    db_session.add_all(
        [
            WorkoutSet(
                exercise_id=strength.id,
                set_number=1,
                weight_kg=80,
                reps=5,
                is_completed=True,
            ),
            WorkoutSet(
                exercise_id=cardio.id,
                set_number=1,
                reps=None,
                is_completed=True,
                duration_seconds=1800,
                distance_m=5200,
            ),
        ]
    )
    await db_session.flush()

    detail = await get_workout_session_detail(db_session, normal_user.id, session.id)

    assert detail is not None
    assert detail["metrics"]["tonnage_kg"] == 400
    assert detail["metrics"]["cardio_duration_seconds"] == 1800
    assert detail["metrics"]["cardio_distance_m"] == 5200
    assert detail["metrics"]["cardio_exercises_count"] == 1
    cardio_detail = next(
        item for item in detail["exercises"] if item["exercise_type"] == "duration_distance"
    )
    assert cardio_detail["cardio_duration_seconds"] == 1800
    assert cardio_detail["cardio_distance_m"] == 5200
    assert "кардио" in detail["summary"]
    assert "5.2" in detail["summary"]
