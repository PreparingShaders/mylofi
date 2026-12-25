"""Hybrid load modes (one machine = cardio + strength) and exercise deletion."""

from __future__ import annotations

import uuid
from datetime import datetime, timezone

import pytest
from sqlalchemy import func, select

from app.models import (
    ExerciseCatalog,
    WorkoutSession,
    WorkoutSessionExercise,
    WorkoutSessionStatus,
    WorkoutSet,
    WorkoutTemplate,
    WorkoutTemplateExercise,
)
from app.schemas import ExerciseCatalogResponse
from app.services.exercise_modes import (
    dedupe_catalog_rows,
    normalize_catalog_name,
    resolve_exercise_type,
)
from app.services.workout import (
    add_exercise_to_session,
    build_session_exercises_from_template,
    delete_session_exercise,
    get_exercises,
    replace_session_exercise,
)

BASE = datetime(2026, 12, 20, 10, 0, tzinfo=timezone.utc)


@pytest.fixture(autouse=True)
def _flush_instead_of_commit(db_session, monkeypatch):
    """Keep the transaction-scoped fixture isolated: services commit, the test
    should only flush so teardown can roll everything back."""
    async def _flush():
        await db_session.flush()

    monkeypatch.setattr(db_session, "commit", _flush)


def _name(prefix: str) -> str:
    return f"{prefix} {uuid.uuid4().hex[:8]}"


async def _rower(db_session, *, name=None, user_id=None, active=True, exercise_type="duration_distance"):
    row = ExerciseCatalog(
        user_id=user_id,
        name=name or _name("Гребной тренажёр"),
        muscle_group="cardio",
        equipment="rower",
        is_compound=False,
        exercise_type=exercise_type,
        is_active=active,
    )
    row.muscle_targets = []
    db_session.add(row)
    await db_session.flush()
    return row


async def _strength_catalog(db_session, user_id=None, name=None, group="back"):
    row = ExerciseCatalog(
        user_id=user_id,
        name=name or _name("Тяга"),
        muscle_group=group,
        equipment="machine",
        is_compound=True,
        exercise_type="weight_reps",
        is_active=True,
    )
    db_session.add(row)
    await db_session.flush()
    return row


async def _active_session(db_session, user_id, exercises=()):
    session = WorkoutSession(
        user_id=user_id,
        name="Hybrid test",
        status=WorkoutSessionStatus.ACTIVE,
        started_at=BASE,
    )
    db_session.add(session)
    await db_session.flush()
    for index, ex in enumerate(exercises):
        db_session.add(WorkoutSessionExercise(
            id=ex["id"],
            session_id=session.id,
            name=ex["name"],
            catalog_id=ex.get("catalog_id"),
            order=ex.get("order", index),
            exercise_type=ex.get("exercise_type", "weight_reps"),
            equipment=ex.get("equipment"),
            superset_group=ex.get("superset_group"),
        ))
        await db_session.flush()
        for set_number in range(1, (ex.get("sets") or 0) + 1):
            db_session.add(WorkoutSet(
                exercise_id=ex["id"],
                set_number=set_number,
                reps=10,
                weight_kg=50,
                is_completed=False,
            ))
    await db_session.flush()
    return session


@pytest.mark.asyncio
async def test_rower_catalog_response_exposes_both_modes(db_session, normal_user):
    row = await _rower(db_session)
    payload = ExerciseCatalogResponse.model_validate(row)
    assert payload.exercise_types == ["duration_distance", "weight_reps"]
    assert [mode.exercise_type for mode in payload.load_modes] == [
        "duration_distance",
        "weight_reps",
    ]
    assert payload.load_modes[0].label == "Кардио"
    assert payload.load_modes[1].label == "Сила"
    assert payload.load_modes[0].muscle_targets == []
    targets = payload.load_modes[1].muscle_targets
    assert any(t.muscle_group == "back" and t.role == "primary" for t in targets)
    # A treadmill is cardio-only: the strength mode must not leak onto it.
    treadmill = ExerciseCatalog(
        user_id=None,
        name=_name("Бег"),
        muscle_group="cardio",
        equipment="treadmill",
        exercise_type="duration_distance",
        is_compound=False,
        is_active=True,
    )
    treadmill.muscle_targets = []
    db_session.add(treadmill)
    await db_session.flush()
    treadmill_payload = ExerciseCatalogResponse.model_validate(treadmill)
    assert treadmill_payload.exercise_types == ["duration_distance"]
    assert len(treadmill_payload.load_modes) == 1
    assert resolve_exercise_type(treadmill, "weight_reps") == "duration_distance"


@pytest.mark.asyncio
async def test_add_exercise_to_session_hybrid_strength_mode(db_session, normal_user):
    rower = await _rower(db_session)
    session = await _active_session(db_session, normal_user.id)
    updated = await add_exercise_to_session(
        db_session,
        normal_user.id,
        session.id,
        rower.id,
        target_sets=3,
        default_reps=8,
        default_rest_seconds=75,
        exercise_type="weight_reps",
    )
    added = next(ex for ex in updated.exercises if ex.catalog_id == rower.id)
    assert added.exercise_type == "weight_reps"
    assert added.equipment == "rower"
    assert added.rest_seconds == 75
    assert len(added.sets) == 3
    assert all(set_.reps == 8 for set_ in added.sets)
    assert any(t["muscle_group"] == "back" and t["role"] == "primary" for t in added.muscle_targets)
    assert all(t["muscle_group"] != "cardio" for t in added.muscle_targets)

    # The same catalog row added without an override stays cardio.
    session.status = WorkoutSessionStatus.COMPLETED
    session.completed_at = BASE
    await db_session.flush()
    session2 = await _active_session(db_session, normal_user.id)
    updated2 = await add_exercise_to_session(
        db_session, normal_user.id, session2.id, rower.id, exercise_type="duration_distance"
    )
    added2 = next(ex for ex in updated2.exercises if ex.catalog_id == rower.id)
    assert added2.exercise_type == "duration_distance"
    assert added2.muscle_targets == []
    assert all(set_.reps is None and set_.weight_kg is None for set_ in added2.sets)


@pytest.mark.asyncio
async def test_legacy_duplicate_rower_row_is_hidden_by_dedupe(db_session, normal_user):
    canonical = await _rower(db_session, name=f"Гребной тренажёр {uuid.uuid4().hex[:6]}")
    suffix = canonical.name.rsplit(" ", 1)[-1]
    legacy_name = f"Гребной тренажер {suffix}"  # same name without ё
    assert normalize_catalog_name(canonical.name) == normalize_catalog_name(legacy_name)
    legacy_global = await _rower(db_session, name=legacy_name, exercise_type="weight_reps")
    legacy_personal = await _rower(
        db_session, name=legacy_name, user_id=normal_user.id, exercise_type="weight_reps"
    )
    rows = await get_exercises(db_session, user_id=normal_user.id)
    ids = {row.id for row in rows}
    assert canonical.id in ids
    assert legacy_global.id not in ids
    assert legacy_personal.id not in ids
    assert [row.id for row in dedupe_catalog_rows([canonical, legacy_global])] == [canonical.id]


@pytest.mark.asyncio
async def test_template_with_hybrid_strength_mode_stays_strength(db_session, normal_user):
    rower = await _rower(db_session)
    template = WorkoutTemplate(user_id=normal_user.id, name="Hybrid template")
    db_session.add(template)
    await db_session.flush()
    db_session.add(WorkoutTemplateExercise(
        template_id=template.id,
        name=rower.name,
        catalog_id=rower.id,
        order=0,
        target_sets=3,
        target_reps=8,
        exercise_type="weight_reps",
        rest_seconds=90,
        target_duration_seconds=None,
    ))
    await db_session.flush()
    await db_session.refresh(template, attribute_names=["exercises"])
    built = await build_session_exercises_from_template(db_session, template, normal_user.id)
    assert built[0].exercise_type == "weight_reps"
    assert built[0].equipment == "rower"
    assert built[0].rest_seconds == 90


@pytest.mark.asyncio
async def test_replace_session_exercise_with_hybrid_row_explicit_mode(db_session, normal_user):
    rower = await _rower(db_session)
    source_row = await _strength_catalog(db_session)
    source_id = -101
    session = await _active_session(db_session, normal_user.id, [{
        "id": source_id,
        "name": source_row.name,
        "catalog_id": source_row.id,
        "exercise_type": "weight_reps",
        "sets": 2,
    }])
    updated = await replace_session_exercise(
        db_session,
        normal_user.id,
        session.id,
        source_id,
        rower.id,
        exercise_type="weight_reps",
    )
    assert updated is not None
    replaced = next(ex for ex in updated.exercises if ex.id == source_id)
    assert replaced.catalog_id == rower.id
    assert replaced.exercise_type == "weight_reps"
    assert any(t["muscle_group"] == "back" for t in replaced.muscle_targets)
    assert all(set_.weight_kg in (None, 50) for set_ in replaced.sets)


@pytest.mark.asyncio
async def test_delete_session_exercise_removes_sets_renumbers_and_dissolves_combo(db_session, normal_user):
    session = await _active_session(db_session, normal_user.id, [
        {"id": -201, "name": "A", "order": 0, "superset_group": "A", "sets": 2},
        {"id": -202, "name": "B", "order": 1, "superset_group": "A", "sets": 1},
        {"id": -203, "name": "C", "order": 2, "sets": 1},
    ])
    updated = await delete_session_exercise(db_session, normal_user.id, session.id, -201)
    assert updated is not None
    assert [ex.id for ex in updated.exercises] == [-202, -203]
    assert [ex.order for ex in updated.exercises] == [0, 1]
    # B's superset group is left with one member and must be dissolved.
    assert updated.exercises[0].superset_group is None
    remaining_sets = (await db_session.execute(
        select(func.count(WorkoutSet.id)).where(WorkoutSet.exercise_id == -201)
    )).scalar_one()
    assert remaining_sets == 0
    assert (await db_session.execute(
        select(func.count(WorkoutSet.id)).where(WorkoutSet.exercise_id == -202)
    )).scalar_one() == 1

    # Deleting the last exercise detaches the session from its template so the
    # tracker recovery cannot resurrect the deleted exercises.
    await delete_session_exercise(db_session, normal_user.id, session.id, -202)
    template = WorkoutTemplate(user_id=normal_user.id, name="Linked")
    db_session.add(template)
    await db_session.flush()
    session.template_id = template.id
    await db_session.flush()
    cleared = await delete_session_exercise(
        db_session, normal_user.id, session.id, -203
    )
    assert cleared is not None
    assert cleared.exercises == []
    assert cleared.template_id is None

    # Not the owner -> None, wrong status -> ValueError, missing -> None.
    assert await delete_session_exercise(db_session, normal_user.id, session.id, -999) is None
    assert await delete_session_exercise(db_session, 9999999, session.id, -203) is None
    completed = WorkoutSession(
        user_id=normal_user.id,
        name="Done",
        status=WorkoutSessionStatus.COMPLETED,
        started_at=BASE,
        completed_at=BASE,
    )
    db_session.add(completed)
    await db_session.flush()
    with pytest.raises(ValueError):
        await delete_session_exercise(db_session, normal_user.id, completed.id, -202)
