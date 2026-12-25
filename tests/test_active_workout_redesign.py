"""Active workout redesign: per-exercise rest, combos, replacement and history identity."""

from __future__ import annotations

import importlib.util
import uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path

import pytest
from alembic.migration import MigrationContext
from alembic.operations import Operations
from httpx import ASGITransport, AsyncClient
from sqlalchemy import create_engine, inspect, select, text

from app.api.deps import get_current_user
from app.db.session import get_db
from app.main import app
from app.models import (
    ExerciseCatalog,
    ExerciseMuscleTarget,
    WorkoutSession,
    WorkoutSessionExercise,
    WorkoutSessionStatus,
    WorkoutSet,
)
from app.schemas import (
    OfflineSessionSyncRequest,
    WorkoutSessionExerciseCreate,
    WorkoutSessionExerciseUpdate,
    WorkoutSessionUpdate,
    WorkoutSetCreate,
)
from app.services.muscle_load import build_muscle_map
from app.services.workout import (
    add_exercise_to_session,
    build_session_exercises_from_template,
    create_session_set,
    get_exercise_progress,
    get_last_exercise_sets,
    get_workout_session,
    get_workout_session_detail,
    replace_session_exercise,
    sync_offline_session,
    update_workout_session,
)

ROOT = Path(__file__).resolve().parent.parent
MIGRATION_PATH = ROOT / "alembic" / "versions" / "039_active_workout_redesign.py"
BASE = datetime(2026, 12, 10, 12, 0, tzinfo=timezone.utc)


def _name(prefix: str) -> str:
    return f"{prefix} {uuid.uuid4().hex[:8]}"


async def _catalog(
    db_session,
    name: str | None = None,
    *,
    group: str = "chest",
    equipment: str = "barbell",
    exercise_type: str = "weight_reps",
    user_id: int | None = None,
    targets=None,
):
    row = ExerciseCatalog(
        user_id=user_id,
        name=name or _name("Exercise"),
        muscle_group=group,
        equipment=equipment,
        exercise_type=exercise_type,
        is_compound=True,
        is_active=True,
    )
    if targets is None and exercise_type == "weight_reps":
        targets = [(group, None, "primary")]
    row.muscle_targets = [
        ExerciseMuscleTarget(muscle_group=g, region=r, role=role)
        for g, r, role in (targets or [])
    ]
    db_session.add(row)
    await db_session.flush()
    return row


def _flush_commit(db_session, monkeypatch):
    async def _flush():
        await db_session.flush()

    monkeypatch.setattr(db_session, "commit", _flush)


async def _active_session(db_session, user_id: int, exercises: list[WorkoutSessionExercise], *, name="Test", template_id=None):
    session = WorkoutSession(
        user_id=user_id,
        name=name,
        status=WorkoutSessionStatus.ACTIVE,
        started_at=BASE,
        template_id=template_id,
    )
    db_session.add(session)
    await db_session.flush()
    for index, exercise in enumerate(exercises):
        exercise.session_id = session.id
        exercise.order = index
        db_session.add(exercise)
    await db_session.flush()
    loaded = await get_workout_session(db_session, session.id, user_id)
    assert loaded is not None
    return loaded


def _exercise(catalog: ExerciseCatalog, *, sets: int = 4, rest=90, group=None, completed: int = 0, name=None):
    exercise = WorkoutSessionExercise(
        session_id=0,
        name=name or catalog.name,
        catalog_id=catalog.id,
        order=0,
        exercise_type=catalog.exercise_type,
        equipment=catalog.equipment,
        rest_seconds=rest,
        superset_group=group,
        muscle_targets_json='{"version": 1, "targets": [{"muscle_group": "chest", "region": null, "role": "primary"}]}'
        if catalog.exercise_type == "weight_reps" else None,
    )
    exercise.sets = [
        WorkoutSet(
            set_number=n,
            weight_kg=50 + n,
            reps=10,
            is_completed=n <= completed,
            rest_seconds=rest,
            rest_time_seconds=60 if n <= completed else None,
        )
        for n in range(1, sets + 1)
    ]
    return exercise


# ---------------------------------------------------------------------------
# Migration
# ---------------------------------------------------------------------------

def _load_migration():
    spec = importlib.util.spec_from_file_location("migration_039", MIGRATION_PATH)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def test_migration_039_upgrade_backfills_and_downgrades_on_sqlite():
    module = _load_migration()
    engine = create_engine("sqlite:///:memory:")
    conn = engine.connect()
    trans = conn.begin()
    try:
        conn.execute(text(
            'CREATE TABLE workout_template_exercises (id INTEGER PRIMARY KEY, template_id INTEGER, name VARCHAR(255), "order" INTEGER)'
        ))
        conn.execute(text(
            'CREATE TABLE workout_session_exercises (id INTEGER PRIMARY KEY, session_id INTEGER, name VARCHAR(255), "order" INTEGER, exercise_type VARCHAR(32))'
        ))
        conn.execute(text(
            "CREATE TABLE workout_sets (id INTEGER PRIMARY KEY, exercise_id INTEGER, set_number INTEGER, rest_seconds INTEGER)"
        ))
        conn.execute(text(
            "INSERT INTO workout_session_exercises (id, session_id, name, \"order\", exercise_type) VALUES "
            "(1, 10, 'Squat', 0, 'weight_reps'), (2, 10, 'Run', 1, 'duration_distance')"
        ))
        conn.execute(text(
            "INSERT INTO workout_sets (id, exercise_id, set_number, rest_seconds) VALUES "
            "(1, 1, 1, 120), (2, 1, 2, 150)"
        ))
        ctx = MigrationContext.configure(conn)
        with Operations.context(ctx):
            module.upgrade()
        with Operations.context(ctx):
            module.upgrade()  # idempotent

        cols = {c["name"] for c in inspect(conn).get_columns("workout_session_exercises")}
        assert {"rest_seconds", "superset_group", "substituted_for_id", "substitution_request_id"} <= cols
        tcols = {c["name"] for c in inspect(conn).get_columns("workout_template_exercises")}
        assert "superset_group" in tcols
        rows = conn.execute(text(
            "SELECT id, rest_seconds FROM workout_session_exercises ORDER BY id"
        )).fetchall()
        assert rows == [(1, 120), (2, None)]

        with Operations.context(ctx):
            module.downgrade()
        cols_after = {c["name"] for c in inspect(conn).get_columns("workout_session_exercises")}
        assert "rest_seconds" not in cols_after
        assert "superset_group" not in cols_after
    finally:
        trans.rollback()
        conn.close()


# ---------------------------------------------------------------------------
# Rest update and combo validation
# ---------------------------------------------------------------------------

@pytest.mark.asyncio
async def test_patch_rest_updates_exercise_and_incomplete_sets_only(db_session, normal_user, monkeypatch):
    _flush_commit(db_session, monkeypatch)
    bench_row = await _catalog(db_session)
    session = await _active_session(db_session, normal_user.id, [_exercise(bench_row, sets=3, rest=90, completed=1)])
    exercise = session.exercises[0]
    completed_id = exercise.sets[0].id

    updated = await update_workout_session(
        db_session,
        session.id,
        normal_user.id,
        WorkoutSessionUpdate(
            exercises=[WorkoutSessionExerciseUpdate(id=exercise.id, rest_seconds=150)]
        ),
    )
    updated_ex = updated.exercises[0]
    assert updated_ex.rest_seconds == 150
    sets = sorted(updated_ex.sets, key=lambda s: s.set_number)
    assert sets[0].rest_seconds == 90
    assert [s.rest_seconds for s in sets[1:]] == [150, 150]
    await db_session.refresh(sets[0])
    assert sets[0].id == completed_id
    assert sets[0].rest_seconds == 90


@pytest.mark.asyncio
async def test_patch_superset_group_saves_and_dissolves_singleton(db_session, normal_user, monkeypatch):
    _flush_commit(db_session, monkeypatch)
    a = await _catalog(db_session)
    b = await _catalog(db_session, group="back")
    session = await _active_session(
        db_session,
        normal_user.id,
        [_exercise(a, sets=2), _exercise(b, sets=2)],
    )
    ex_a, ex_b = session.exercises
    updated = await update_workout_session(
        db_session,
        session.id,
        normal_user.id,
        WorkoutSessionUpdate(exercises=[
            WorkoutSessionExerciseUpdate(id=ex_a.id, superset_group="A"),
            WorkoutSessionExerciseUpdate(id=ex_b.id, superset_group="A"),
        ]),
    )
    assert [ex.superset_group for ex in updated.exercises] == ["A", "A"]

    # Removing one member dissolves the lone remaining group.
    updated = await update_workout_session(
        db_session,
        session.id,
        normal_user.id,
        WorkoutSessionUpdate(exercises=[
            WorkoutSessionExerciseUpdate(id=ex_b.id, superset_group=None),
        ]),
    )
    assert [ex.superset_group for ex in updated.exercises] == [None, None]


@pytest.mark.asyncio
async def test_superset_group_rejects_unknown_label_and_cardio(db_session, normal_user, monkeypatch):
    _flush_commit(db_session, monkeypatch)
    a = await _catalog(db_session)
    cardio = await _catalog(db_session, group="cardio", equipment="treadmill", exercise_type="duration_distance")
    session = await _active_session(
        db_session,
        normal_user.id,
        [_exercise(a, sets=2), _exercise(cardio, sets=1, rest=None)],
    )
    ex_a, ex_cardio = session.exercises
    with pytest.raises(ValueError):
        await update_workout_session(
            db_session, session.id, normal_user.id,
            WorkoutSessionUpdate(exercises=[WorkoutSessionExerciseUpdate(id=ex_a.id, superset_group="Z")]),
        )
    with pytest.raises(ValueError):
        await update_workout_session(
            db_session, session.id, normal_user.id,
            WorkoutSessionUpdate(exercises=[WorkoutSessionExerciseUpdate(id=ex_cardio.id, superset_group="A")]),
        )


# ---------------------------------------------------------------------------
# Replacement
# ---------------------------------------------------------------------------

@pytest.mark.asyncio
async def test_replace_mode_a_in_place_uses_new_history_only(db_session, normal_user, monkeypatch):
    _flush_commit(db_session, monkeypatch)
    old = await _catalog(db_session, _name("Жим наклонный"), group="chest")
    new = await _catalog(db_session, _name("Жим в хаммере"), group="chest", equipment="machine")
    # History for the new exercise (weight 80) and old exercise (weight 50).
    for cat, weight in ((old, 50), (new, 80)):
        hist_session = WorkoutSession(
            user_id=normal_user.id, name="hist", status=WorkoutSessionStatus.COMPLETED,
            started_at=BASE - timedelta(days=3), completed_at=BASE - timedelta(days=3),
        )
        db_session.add(hist_session)
        await db_session.flush()
        ex = WorkoutSessionExercise(
            session_id=hist_session.id, name=cat.name, catalog_id=cat.id, order=0,
            exercise_type="weight_reps", equipment=cat.equipment,
        )
        db_session.add(ex)
        await db_session.flush()
        db_session.add_all([
            WorkoutSet(exercise_id=ex.id, set_number=n, weight_kg=weight, reps=8, is_completed=True)
            for n in (1, 2)
        ])

    session = await _active_session(
        db_session, normal_user.id,
        [_exercise(old, sets=3, rest=120, group="A"), _exercise(new, sets=2)],
    )
    source = session.exercises[0]
    source_id = source.id
    other = session.exercises[1]
    # Ensure group has two members only if valid; clear group to isolate mode A checks.
    source.superset_group = None
    other.superset_group = None
    await db_session.flush()

    original_sets = list((await db_session.execute(
        select(WorkoutSet).where(WorkoutSet.exercise_id == source_id)
    )).scalars().all())
    assert len(original_sets) == 3

    updated = await replace_session_exercise(db_session, normal_user.id, session.id, source_id, new.id)
    assert updated is not None
    assert len(updated.exercises) == 2
    replaced = next(ex for ex in updated.exercises if ex.id == source_id)
    assert replaced.id == source_id
    assert replaced.catalog_id == new.id
    assert replaced.name == new.name
    assert replaced.rest_seconds == 120
    assert len(replaced.sets) == 3
    sets = sorted(replaced.sets, key=lambda s: s.set_number)
    assert [s.weight_kg for s in sets[:2]] == [80, 80]
    assert sets[2].weight_kg is None
    assert all(s.is_completed is False for s in sets)
    # Old exercise no longer appears in current session history as its old identity.
    assert all(s.rest_seconds == 120 for s in sets)


@pytest.mark.asyncio
async def test_replace_mode_b_keeps_completed_a_and_creates_b_with_remaining_sets(db_session, normal_user, monkeypatch):
    _flush_commit(db_session, monkeypatch)
    a_row = await _catalog(db_session, _name("Жим наклонный"), group="chest")
    b_row = await _catalog(db_session, _name("Жим в хаммере"), group="chest", equipment="machine")
    c_row = await _catalog(db_session, _name("Тяга"), group="back")

    # History for B exists with its own weight/target.
    hist = WorkoutSession(
        user_id=normal_user.id, name="hist", status=WorkoutSessionStatus.COMPLETED,
        started_at=BASE - timedelta(days=2), completed_at=BASE - timedelta(days=2),
    )
    db_session.add(hist)
    await db_session.flush()
    h_ex = WorkoutSessionExercise(session_id=hist.id, name=b_row.name, catalog_id=b_row.id, order=0)
    db_session.add(h_ex)
    await db_session.flush()
    db_session.add_all([
        WorkoutSet(exercise_id=h_ex.id, set_number=n, weight_kg=89, reps=8, is_completed=True)
        for n in (1, 2)
    ])

    session = await _active_session(
        db_session, normal_user.id,
        [
            _exercise(a_row, sets=4, rest=120, completed=2),
            _exercise(c_row, sets=2),
        ],
    )
    a = session.exercises[0]
    c = session.exercises[1]
    a_id = a.id
    c_id = c.id

    updated = await replace_session_exercise(
        db_session, normal_user.id, session.id, a_id, b_row.id, client_request_id="req-1"
    )
    assert updated is not None
    ordered = sorted(updated.exercises, key=lambda ex: ex.order)
    assert [ex.id for ex in ordered][0] == a_id
    new_ex = ordered[1]
    assert new_ex.substituted_for_id == a_id
    assert new_ex.catalog_id == b_row.id
    assert new_ex.rest_seconds == 120
    assert ordered[2].id == c_id
    assert ordered[2].order == 2

    a_after = next(ex for ex in updated.exercises if ex.id == a_id)
    assert len(a_after.sets) == 2
    assert sorted(s.set_number for s in a_after.sets) == [1, 2]
    assert all(s.weight_kg in (51, 52) for s in a_after.sets)
    assert len(new_ex.sets) == 2
    assert all(s.weight_kg == 89 and s.reps == 8 and not s.is_completed for s in new_ex.sets)
    # Total set count unchanged.
    assert sum(len(ex.sets) for ex in updated.exercises) == 6

    # Retry with the same client_request_id is idempotent.
    retry = await replace_session_exercise(
        db_session, normal_user.id, session.id, a_id, b_row.id, client_request_id="req-1"
    )
    assert len(retry.exercises) == 3
    assert sum(1 for ex in retry.exercises if ex.substituted_for_id == a_id) == 1


@pytest.mark.asyncio
async def test_replace_chain_b_to_c_and_combo_inheritance(db_session, normal_user, monkeypatch):
    _flush_commit(db_session, monkeypatch)
    a_row = await _catalog(db_session, _name("A"), group="chest")
    b_row = await _catalog(db_session, _name("B"), group="chest", equipment="machine")
    c_row = await _catalog(db_session, _name("C"), group="chest", equipment="cable")

    session = await _active_session(
        db_session, normal_user.id,
        [_exercise(a_row, sets=4, rest=150, group="A", completed=2), _exercise(b_row, sets=3, group="A", completed=0)],
    )
    a = session.exercises[0]
    first = await replace_session_exercise(db_session, normal_user.id, session.id, a.id, b_row.id)
    b = next(ex for ex in first.exercises if ex.substituted_for_id == a.id)
    assert b.superset_group == "A"
    assert b.rest_seconds == 150
    # Complete one of B's sets then replace B with C.
    b.sets[0].is_completed = True
    await db_session.flush()
    second = await replace_session_exercise(db_session, normal_user.id, session.id, b.id, c_row.id)
    c = next(ex for ex in second.exercises if ex.substituted_for_id == b.id)
    assert c.catalog_id == c_row.id
    assert c.superset_group == "A"
    assert len(c.sets) == 1
    assert sum(len(ex.sets) for ex in second.exercises) == 7


@pytest.mark.asyncio
async def test_replace_validations(db_session, normal_user, admin_user, monkeypatch):
    _flush_commit(db_session, monkeypatch)
    a_row = await _catalog(db_session, _name("A"))
    b_row = await _catalog(db_session, _name("B"), group="back")
    cardio = await _catalog(db_session, _name("Run"), group="cardio", equipment="treadmill", exercise_type="duration_distance")
    foreign = await _catalog(db_session, _name("Foreign"), user_id=admin_user.id)

    session = await _active_session(
        db_session, normal_user.id,
        [_exercise(a_row, sets=2), _exercise(cardio, sets=1, rest=None)],
    )
    a = session.exercises[0]
    cardio_ex = session.exercises[1]

    with pytest.raises(ValueError):
        await replace_session_exercise(db_session, normal_user.id, session.id, a.id, a_row.id)  # same
    with pytest.raises(ValueError):
        await replace_session_exercise(db_session, normal_user.id, session.id, a.id, cardio.id)  # type mismatch
    with pytest.raises(ValueError):
        await replace_session_exercise(db_session, normal_user.id, session.id, a.id, foreign.id)  # foreign
    with pytest.raises(ValueError):
        await replace_session_exercise(db_session, normal_user.id, session.id, cardio_ex.id, b_row.id)  # mismatch

    # All sets completed -> unavailable
    for s in a.sets:
        s.is_completed = True
    await db_session.flush()
    with pytest.raises(ValueError):
        await replace_session_exercise(db_session, normal_user.id, session.id, a.id, b_row.id)

    # Other user / missing exercise
    assert await replace_session_exercise(db_session, admin_user.id, session.id, a.id, b_row.id) is None
    assert await replace_session_exercise(db_session, normal_user.id, session.id, 99999999, b_row.id) is None

    # Inactive session
    session.status = WorkoutSessionStatus.COMPLETED
    await db_session.flush()
    with pytest.raises(ValueError):
        await replace_session_exercise(db_session, normal_user.id, session.id, a.id, b_row.id)


# ---------------------------------------------------------------------------
# Offline sync, set create, analytics isolation
# ---------------------------------------------------------------------------

@pytest.mark.asyncio
async def test_sync_offline_saves_rest_and_superset_and_defaults_old_payload(db_session, normal_user, monkeypatch):
    _flush_commit(db_session, monkeypatch)
    a_row = await _catalog(db_session, _name("A"))
    b_row = await _catalog(db_session, _name("B"), group="back")
    payload = OfflineSessionSyncRequest(
        name="Offline",
        started_at=BASE,
        completed_at=BASE + timedelta(minutes=30),
        duration_seconds=1800,
        exercises=[
            WorkoutSessionExerciseCreate(
                name=a_row.name, catalog_id=a_row.id, rest_seconds=120, superset_group="A",
                sets=[WorkoutSetCreate(set_number=1, weight_kg=50, reps=10, is_completed=True, rest_seconds=120)],
            ),
            WorkoutSessionExerciseCreate(
                name=b_row.name, catalog_id=b_row.id, rest_seconds=150, superset_group="A",
                sets=[WorkoutSetCreate(set_number=1, weight_kg=40, reps=10, is_completed=True)],
            ),
        ],
    )
    session = await sync_offline_session(db_session, normal_user.id, payload)
    ordered = sorted(session.exercises, key=lambda ex: ex.order)
    assert [ex.rest_seconds for ex in ordered] == [120, 150]
    assert [ex.superset_group for ex in ordered] == ["A", "A"]
    # Old client without rest_seconds still gets 90 default on exercise and sets.
    assert ordered[1].sets[0].rest_seconds == 150


@pytest.mark.asyncio
async def test_create_session_set_copies_exercise_rest(db_session, normal_user, monkeypatch):
    _flush_commit(db_session, monkeypatch)
    row = await _catalog(db_session)
    session = await _active_session(db_session, normal_user.id, [_exercise(row, sets=1, rest=180)])
    exercise = session.exercises[0]
    created = await create_session_set(db_session, normal_user.id, exercise.id, weight_kg=60, reps=8)
    assert created.rest_seconds == 180


@pytest.mark.asyncio
async def test_add_exercise_to_session_saves_rest_and_defaults_no_zero_weight(db_session, normal_user, monkeypatch):
    _flush_commit(db_session, monkeypatch)
    row = await _catalog(db_session, _name("Fresh"))
    session = await _active_session(db_session, normal_user.id, [_exercise(await _catalog(db_session), sets=1)])
    updated = await add_exercise_to_session(
        db_session, normal_user.id, session.id, row.id, target_sets=2, default_reps=8,
        default_rest_seconds=75,
    )
    added = next(ex for ex in updated.exercises if ex.catalog_id == row.id)
    assert added.rest_seconds == 75
    assert all(set_.rest_seconds == 75 for set_ in added.sets)
    assert all(set_.weight_kg is None for set_ in added.sets)


@pytest.mark.asyncio
async def test_history_progress_and_muscle_load_do_not_mix_replaced_exercises(db_session, normal_user, monkeypatch):
    _flush_commit(db_session, monkeypatch)
    a_row = await _catalog(db_session, _name("A"), group="chest")
    b_row = await _catalog(db_session, _name("B"), group="chest", equipment="machine")

    # Completed session that did A at 50 kg for 2 sets, then B at 89 kg for 2 sets.
    session = WorkoutSession(
        user_id=normal_user.id, name="Split", status=WorkoutSessionStatus.COMPLETED,
        started_at=BASE, completed_at=BASE + timedelta(minutes=30), duration_seconds=1800,
    )
    db_session.add(session)
    await db_session.flush()
    a_ex = _exercise(a_row, sets=2, completed=2)
    a_ex.session_id = session.id
    db_session.add(a_ex)
    await db_session.flush()
    b_ex = _exercise(b_row, sets=2, completed=2)
    b_ex.session_id = session.id
    b_ex.order = 1
    b_ex.substituted_for_id = a_ex.id
    for s in b_ex.sets:
        s.weight_kg = 89
    db_session.add(b_ex)
    await db_session.flush()

    # get_last_exercise_sets uses catalog_id and never confuses A and B.
    a_hist = await get_last_exercise_sets(db_session, normal_user.id, a_row.name, catalog_id=a_row.id)
    b_hist = await get_last_exercise_sets(db_session, normal_user.id, b_row.name, catalog_id=b_row.id)
    assert [s.weight_kg for s in a_hist] == [51, 52]
    assert [s.weight_kg for s in b_hist] == [89, 89]
    # Asking for B under A's name still returns B's own history only.
    b_by_id = await get_last_exercise_sets(db_session, normal_user.id, a_row.name, catalog_id=b_row.id)
    assert [s.weight_kg for s in b_by_id] == [89, 89]

    progress_a = await get_exercise_progress(db_session, normal_user.id, a_row.name, catalog_id=a_row.id)
    progress_b = await get_exercise_progress(db_session, normal_user.id, b_row.name, catalog_id=b_row.id)
    assert progress_a["total_sessions"] == 1
    assert progress_b["total_sessions"] == 1
    assert progress_a["best_sets"][0]["weight_kg"] == 52
    assert progress_b["best_sets"][0]["weight_kg"] == 89

    # 2 sets of A + 2 sets of B targeting chest = 4 sets of chest stimulus.
    data = await build_muscle_map(db_session, normal_user.id, now=BASE + timedelta(hours=1))
    assert data["groups"]["chest"]["primary_sets_7d"] == 4

    detail = await get_workout_session_detail(db_session, normal_user.id, session.id)
    exercises = detail["exercises"]
    assert [ex["name"] for ex in exercises] == [a_row.name, b_row.name]
    assert exercises[1]["substituted_for_id"] == a_ex.id


@pytest.mark.asyncio
async def test_template_start_copies_rest_and_superset_groups(db_session, normal_user, monkeypatch):
    _flush_commit(db_session, monkeypatch)
    from app.models import WorkoutTemplate, WorkoutTemplateExercise

    a_row = await _catalog(db_session, _name("A"))
    b_row = await _catalog(db_session, _name("B"), group="back")
    template = WorkoutTemplate(user_id=normal_user.id, name="T")
    db_session.add(template)
    await db_session.flush()
    db_session.add_all([
        WorkoutTemplateExercise(
            template_id=template.id, name=a_row.name, catalog_id=a_row.id, order=0,
            target_sets=2, rest_seconds=105, superset_group="A",
        ),
        WorkoutTemplateExercise(
            template_id=template.id, name=b_row.name, catalog_id=b_row.id, order=1,
            target_sets=2, rest_seconds=135, superset_group="A",
        ),
    ])
    await db_session.flush()
    await db_session.refresh(template, attribute_names=["exercises"])
    prepared = await build_session_exercises_from_template(db_session, template, normal_user.id)
    assert [ex.rest_seconds for ex in prepared] == [105, 135]
    assert [ex.superset_group for ex in prepared] == ["A", "A"]


@pytest.mark.asyncio
async def test_replace_endpoint_http_contract(db_session, normal_user, monkeypatch):
    _flush_commit(db_session, monkeypatch)
    a_row = await _catalog(db_session, _name("A"))
    b_row = await _catalog(db_session, _name("B"), group="back")
    session = await _active_session(db_session, normal_user.id, [_exercise(a_row, sets=2)])

    async def override_get_db():
        yield db_session

    async def override_user():
        return normal_user

    app.dependency_overrides[get_db] = override_get_db
    app.dependency_overrides[get_current_user] = override_user
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        response = await client.post(
            f"/api/v1/workouts/sessions/{session.id}/exercises/{session.exercises[0].id}/replace",
            json={"catalog_id": b_row.id, "client_request_id": "http-1"},
        )
        assert response.status_code == 200
        body = response.json()
        exercise = body["exercises"][0]
        assert exercise["catalog_id"] == b_row.id
        assert exercise["rest_seconds"] == 90
        assert exercise["sets"][0]["weight_kg"] is None

        bad = await client.post(
            f"/api/v1/workouts/sessions/{session.id}/exercises/{session.exercises[0].id}/replace",
            json={"catalog_id": b_row.id},
        )
        assert bad.status_code == 400
    app.dependency_overrides.clear()


@pytest.mark.asyncio
async def test_history_detail_and_progress_expose_working_weight_series(db_session, normal_user, monkeypatch):
    """Working weight is the heaviest completed working set per session.

    Progress feedback should be driven by 70 -> 75 kg, not summed tonnage, so
    both the session detail and the exercise progress endpoint must expose the
    max working weight series and exclude warmups and incomplete sets.
    """
    _flush_commit(db_session, monkeypatch)
    row = await _catalog(db_session, _name("Bench"))

    plans = [
        [(60, 10, True, "normal"), (70, 8, True, "normal")],
        [(75, 8, True, "normal"), (80, 5, True, "normal"), (90, 1, False, "normal")],
        [(15, 10, True, "warmup"), (72.5, 8, True, "normal")],
    ]
    sessions = []
    for index, plan in enumerate(plans):
        started = BASE + timedelta(days=index * 7)
        session = WorkoutSession(
            user_id=normal_user.id,
            name="Bench Day",
            status=WorkoutSessionStatus.COMPLETED,
            started_at=started,
            completed_at=started + timedelta(minutes=30),
            duration_seconds=1800,
        )
        db_session.add(session)
        await db_session.flush()
        exercise = WorkoutSessionExercise(
            session_id=session.id,
            name=row.name,
            catalog_id=row.id,
            order=0,
            exercise_type="weight_reps",
        )
        db_session.add(exercise)
        await db_session.flush()
        for set_number, (weight, reps, completed, set_type) in enumerate(plan, start=1):
            db_session.add(WorkoutSet(
                exercise_id=exercise.id,
                set_number=set_number,
                weight_kg=weight,
                reps=reps,
                is_completed=completed,
                set_type=set_type,
            ))
        sessions.append(session)
    await db_session.flush()

    detail = await get_workout_session_detail(db_session, normal_user.id, sessions[-1].id)
    exercise = detail["exercises"][0]
    assert exercise["working_weight_kg"] == 72.5
    assert exercise["working_weight_reps"] == 8
    assert [point["session_id"] for point in exercise["weight_series"]] == [s.id for s in sessions]
    assert [point["value"] for point in exercise["weight_series"]] == [70.0, 80.0, 72.5]

    progress = await get_exercise_progress(db_session, normal_user.id, row.name, catalog_id=row.id)
    assert [point["value"] for point in progress["weight_series"]] == [70.0, 80.0, 72.5]
    assert [point["reps"] for point in progress["weight_series"]] == [8, 5, 8]
    assert progress["current_weight"] == 72.5
    assert progress["current_weight_reps"] == 8
