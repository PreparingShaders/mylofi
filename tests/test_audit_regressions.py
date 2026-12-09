"""Regression tests for defects found in the December 2026 audit.

Each test pins one concrete failure mode so it cannot silently come back:

* retrying an old meal was immediately re-failed by the stale-meal sweep,
  because the sweep measured age from ``created_at``;
* the retry endpoint could queue a second analysis for a meal that was still
  running, or re-analyse a completed one;
* a session update accepted a set id from another user's session;
* a deactivated account could keep refreshing access tokens, which left the
  SPA in an endless 401 -> refresh -> 401 loop.
"""

import uuid
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

import pytest
from pydantic import ValidationError
from sqlalchemy import select

from app.models import (
    ExerciseCatalog,
    MealStatus,
    User,
    WorkoutSession,
    WorkoutSessionExercise,
    WorkoutSet,
)
from app.schemas import (
    ExerciseCatalogCreate,
    MealUpdate,
    WorkoutSessionExerciseUpdate,
    WorkoutSessionUpdate,
    WorkoutSetItem,
    WorkoutSetUpdate,
)
from app.services.auth import (
    create_user_tokens,
    rotate_refresh_token,
    validate_refresh_token,
)
from app.services.nutrition import meal_needs_retry
from app.services.workout import (
    create_exercise,
    resolve_tonnage_range,
    update_workout_session,
)


def _meal(status: MealStatus, age: timedelta) -> SimpleNamespace:
    now = datetime.now(timezone.utc)
    return SimpleNamespace(
        status=status,
        created_at=now - timedelta(days=2),
        updated_at=now - age,
    )


def test_completed_meal_is_never_retried():
    meal = _meal(MealStatus.COMPLETED, timedelta(days=1))
    assert meal_needs_retry(meal) is False


def test_failed_meal_is_always_retryable():
    assert meal_needs_retry(_meal(MealStatus.FAILED, timedelta(hours=1))) is True


def test_a_running_analysis_is_not_retried_while_fresh():
    meal = _meal(MealStatus.PROCESSING, timedelta(seconds=30))
    assert meal_needs_retry(meal) is False


def test_a_stuck_analysis_can_be_retried_even_when_created_long_ago():
    """Retry age must come from updated_at, not from the original upload."""
    meal = _meal(MealStatus.PENDING, timedelta(minutes=30))
    assert meal.created_at < datetime.now(timezone.utc) - timedelta(days=1)
    assert meal_needs_retry(meal) is True


@pytest.mark.asyncio
async def test_refresh_token_is_rejected_for_a_deactivated_user(db_session, normal_user):
    _, refresh_token = await create_user_tokens(db_session, normal_user)

    normal_user.is_active = False
    await db_session.commit()

    assert await validate_refresh_token(db_session, refresh_token) is None
    with pytest.raises(ValueError):
        await rotate_refresh_token(db_session, refresh_token)


@pytest.mark.asyncio
async def test_session_update_cannot_modify_a_foreign_set(db_session, normal_user):
    """A set id from another user's session must be ignored by the update."""
    other = User(
        email=f"test_audit_{uuid.uuid4().hex[:8]}@example.com",
        hashed_password="x",
        is_active=True,
        is_verified=True,
    )
    db_session.add(other)
    await db_session.flush()

    session_a = WorkoutSession(user_id=normal_user.id, name="A")
    session_b = WorkoutSession(user_id=other.id, name="B")
    db_session.add_all([session_a, session_b])
    await db_session.flush()

    exercise_a = WorkoutSessionExercise(session_id=session_a.id, name="Squat", order=0)
    exercise_b = WorkoutSessionExercise(session_id=session_b.id, name="Bench", order=0)
    db_session.add_all([exercise_a, exercise_b])
    await db_session.flush()

    set_a = WorkoutSet(exercise_id=exercise_a.id, set_number=1, weight_kg=20, reps=10)
    set_b = WorkoutSet(exercise_id=exercise_b.id, set_number=1, weight_kg=50, reps=10)
    db_session.add_all([set_a, set_b])
    await db_session.commit()

    payload = WorkoutSessionUpdate(
        exercises=[
            WorkoutSessionExerciseUpdate(
                id=exercise_a.id,
                sets=[
                    WorkoutSetItem(
                        id=set_b.id,
                        set_number=1,
                        reps=10,
                        weight_kg=999,
                    )
                ],
            )
        ]
    )
    await update_workout_session(db_session, session_a.id, normal_user.id, payload)

    await db_session.refresh(set_b)
    assert set_b.weight_kg == 50, "another user's set must not be editable"

    # The legitimate set in the same payload position still updates normally.
    payload = WorkoutSessionUpdate(
        exercises=[
            WorkoutSessionExerciseUpdate(
                id=exercise_a.id,
                sets=[
                    WorkoutSetItem(
                        id=set_a.id,
                        set_number=1,
                        reps=10,
                        weight_kg=42.5,
                    )
                ],
            )
        ]
    )
    await update_workout_session(db_session, session_a.id, normal_user.id, payload)
    await db_session.refresh(set_a)
    assert set_a.weight_kg == 42.5


def test_nan_and_infinity_are_rejected_at_the_boundary():
    """They are storable in FLOAT but not serializable by the API afterwards."""
    with pytest.raises(ValidationError):
        MealUpdate(calories=float("nan"))
    with pytest.raises(ValidationError):
        MealUpdate(protein_g=float("inf"))
    with pytest.raises(ValidationError):
        WorkoutSetUpdate(weight_kg=float("inf"))
    with pytest.raises(ValidationError):
        WorkoutSetUpdate(rpe=float("nan"))


def test_tonnage_custom_range_is_clamped():
    start, end = resolve_tonnage_range("week", "0001-01-01", "9999-12-31")
    assert (end - start).days <= 367


@pytest.mark.asyncio
async def test_personal_exercise_rejects_a_duplicate_name(db_session, normal_user):
    """The old global unique index made the create endpoint answer 500.

    A clear validation error is now returned before the insert. Reusing a
    global name would also make every tonnage join by name match twice.
    """
    seeded_name = (
        await db_session.execute(
            select(ExerciseCatalog.name)
            .where(ExerciseCatalog.user_id.is_(None))
            .limit(1)
        )
    ).scalar_one()

    with pytest.raises(ValueError):
        await create_exercise(
            db_session,
            normal_user.id,
            ExerciseCatalogCreate(
                name=seeded_name,
                muscle_group="chest",
                equipment="barbell",
            ),
        )

    created = await create_exercise(
        db_session,
        normal_user.id,
        ExerciseCatalogCreate(
            name=f"Audit Custom {uuid.uuid4().hex[:8]}",
            muscle_group="chest",
            equipment="barbell",
        ),
    )
    assert created.id is not None
    assert created.user_id == normal_user.id
