"""Body-map data layer: migration, target CRUD, ownership and snapshots."""

from __future__ import annotations

import importlib.util
import uuid
from pathlib import Path

import pytest
from alembic.migration import MigrationContext
from alembic.operations import Operations
from pydantic import ValidationError
from sqlalchemy import create_engine, inspect, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import ExerciseCatalog, ExerciseMuscleTarget
from app.schemas import (
    ExerciseCatalogCreate,
    ExerciseCatalogUpdate,
    ExerciseMuscleTargetIn,
    WorkoutSessionCreate,
    WorkoutSessionExerciseCreate,
)
from app.services.exercise_data import (
    ALL_RENAMES,
    CURATED_EXERCISE_SEED,
    DEPRECATED_EXERCISES,
)
from app.services.exercise_muscles import (
    EXERCISE_MUSCLE_OVERRIDES,
    parse_targets_snapshot,
)
from app.services.muscle_map import MUSCLE_REGIONS
from app.services.workout import (
    create_exercise,
    create_workout_session,
    seed_exercise_catalog,
    update_exercise,
)

ROOT = Path(__file__).resolve().parent.parent
MIGRATION_PATH = ROOT / "alembic" / "versions" / "036_body_map_muscle_targets.py"


def _load_migration():
    spec = importlib.util.spec_from_file_location("migration_036", MIGRATION_PATH)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def _sqlite_conn():
    engine = create_engine("sqlite:///:memory:")
    conn = engine.connect()
    trans = conn.begin()
    conn.execute(text(
        "CREATE TABLE exercise_catalog (id INTEGER PRIMARY KEY, user_id INTEGER, "
        "name VARCHAR(255), muscle_group VARCHAR(50), equipment VARCHAR(50))"
    ))
    conn.execute(text(
        'CREATE TABLE workout_session_exercises (id INTEGER PRIMARY KEY, '
        'session_id INTEGER, name VARCHAR(255), "order" INTEGER)'
    ))
    conn.execute(text(
        'CREATE TABLE workout_template_exercises (id INTEGER PRIMARY KEY, '
        'template_id INTEGER, name VARCHAR(255), "order" INTEGER)'
    ))
    conn.execute(text(
        "INSERT INTO exercise_catalog (id, user_id, name, muscle_group, equipment) VALUES "
        "(1, NULL, 'Bench', 'chest', 'barbell'), "
        "(2, NULL, 'Burpee', 'full_body', 'bodyweight'), "
        "(3, 5, 'Mine', 'abs', 'bodyweight')"
    ))
    return conn, trans


def test_migration_upgrade_downgrade_upgrade_on_sqlite():
    module = _load_migration()
    conn, trans = _sqlite_conn()
    try:
        ctx = MigrationContext.configure(conn)
        with Operations.context(ctx):
            module.upgrade()
        tables = set(inspect(conn).get_table_names())
        assert "exercise_muscle_targets" in tables
        assert "catalog_id" in {c["name"] for c in inspect(conn).get_columns("workout_session_exercises")}
        assert "muscle_targets_json" in {c["name"] for c in inspect(conn).get_columns("workout_session_exercises")}
        assert "catalog_id" in {c["name"] for c in inspect(conn).get_columns("workout_template_exercises")}

        rows = conn.execute(text(
            "SELECT exercise_id, muscle_group, region, role FROM exercise_muscle_targets ORDER BY exercise_id"
        )).fetchall()
        assert rows == [(1, "chest", None, "primary"), (3, "abs", None, "primary")]

        with Operations.context(ctx):
            module.upgrade()  # idempotent
        assert conn.execute(text("SELECT count(*) FROM exercise_muscle_targets")).scalar() == 2

        with Operations.context(ctx):
            module.downgrade()
        tables_after = set(inspect(conn).get_table_names())
        assert "exercise_muscle_targets" not in tables_after
        assert "catalog_id" not in {c["name"] for c in inspect(conn).get_columns("workout_session_exercises")}
        assert "muscle_targets_json" not in {c["name"] for c in inspect(conn).get_columns("workout_session_exercises")}
        assert "catalog_id" not in {c["name"] for c in inspect(conn).get_columns("workout_template_exercises")}

        with Operations.context(ctx):
            module.upgrade()
        assert conn.execute(text("SELECT count(*) FROM exercise_muscle_targets")).scalar() == 2
    finally:
        trans.rollback()
        conn.close()


def test_partial_unique_indexes_allow_one_group_only_and_one_region_target():
    module = _load_migration()
    conn, trans = _sqlite_conn()
    try:
        ctx = MigrationContext.configure(conn)
        with Operations.context(ctx):
            module.upgrade()

        conn.execute(text(
            "INSERT INTO exercise_muscle_targets (exercise_id, muscle_group, region, role) "
            "VALUES (1, 'shoulders', 'deltoid_anterior', 'secondary')"
        ))
        with pytest.raises(IntegrityError):
            conn.execute(text(
                "INSERT INTO exercise_muscle_targets (exercise_id, muscle_group, region, role) "
                "VALUES (1, 'shoulders', 'deltoid_anterior', 'primary')"
            ))
        conn.rollback = None  # keep transaction flag simple; use savepoint below
    finally:
        try:
            trans.rollback()
        except Exception:
            pass
        conn.close()

    # Duplicate group-only NULL region check in a fresh connection.
    conn, trans = _sqlite_conn()
    try:
        ctx = MigrationContext.configure(conn)
        with Operations.context(ctx):
            module.upgrade()
        with pytest.raises(IntegrityError):
            conn.execute(text(
                "INSERT INTO exercise_muscle_targets (exercise_id, muscle_group, region, role) "
                "VALUES (1, 'chest', NULL, 'secondary')"
            ))
        with pytest.raises(IntegrityError):
            conn.execute(text(
                "INSERT INTO exercise_muscle_targets (exercise_id, muscle_group, region, role) "
                "VALUES (1, 'shoulders', NULL, 'bad')"
            ))
    finally:
        try:
            trans.rollback()
        except Exception:
            pass
        conn.close()


@pytest.fixture
def flush_commit(db_session: AsyncSession, monkeypatch):
    async def _commit():
        await db_session.flush()

    monkeypatch.setattr(db_session, "commit", _commit)


def _name(prefix: str) -> str:
    return f"{prefix} {uuid.uuid4().hex}"


@pytest.mark.asyncio
async def test_create_and_update_targets_service_rules(db_session, normal_user, flush_commit):
    created = await create_exercise(
        db_session,
        normal_user.id,
        ExerciseCatalogCreate(
            name=_name("Target test"),
            muscle_group="chest",
            equipment="bodyweight",
            targets=[
                ExerciseMuscleTargetIn(muscle_group="chest", region="chest_pectoral", role="primary"),
                ExerciseMuscleTargetIn(muscle_group="shoulders", region="deltoid_anterior", role="secondary"),
            ],
        ),
    )
    assert {(t.muscle_group, t.region, t.role) for t in created.muscle_targets} == {
        ("chest", "chest_pectoral", "primary"),
        ("shoulders", "deltoid_anterior", "secondary"),
    }

    # Update without targets leaves them untouched.
    unchanged = await update_exercise(
        db_session,
        created.id,
        normal_user.id,
        ExerciseCatalogUpdate(description="updated"),
    )
    assert len(unchanged.muscle_targets) == 2

    # Explicit None means "do not change targets" as well.
    unchanged_none = await update_exercise(
        db_session,
        created.id,
        normal_user.id,
        ExerciseCatalogUpdate(targets=None),
    )
    assert len(unchanged_none.muscle_targets) == 2

    # [] is explicit clear and is rejected for an ordinary body group.
    with pytest.raises(ValueError):
        await update_exercise(
            db_session,
            created.id,
            normal_user.id,
            ExerciseCatalogUpdate(targets=[]),
        )

    # None/missing targets preserves; explicit list replaces in the same transaction.
    replaced = await update_exercise(
        db_session,
        created.id,
        normal_user.id,
        ExerciseCatalogUpdate(targets=[
            ExerciseMuscleTargetIn(muscle_group="triceps", region="triceps_lateral", role="primary"),
        ]),
    )
    assert [(t.muscle_group, t.region, t.role) for t in replaced.muscle_targets] == [
        ("triceps", "triceps_lateral", "primary")
    ]


@pytest.mark.asyncio
async def test_create_default_group_target_and_full_body_cardio_rules(db_session, normal_user, flush_commit):
    plain = await create_exercise(
        db_session,
        normal_user.id,
        ExerciseCatalogCreate(name=_name("Default target"), muscle_group="abs", equipment="bodyweight"),
    )
    assert [(t.muscle_group, t.region, t.role) for t in plain.muscle_targets] == [
        ("abs", None, "primary")
    ]

    full_body = await create_exercise(
        db_session,
        normal_user.id,
        ExerciseCatalogCreate(name=_name("Empty full body"), muscle_group="full_body", equipment="bodyweight"),
    )
    assert full_body.muscle_targets == []

    with pytest.raises(ValidationError):
        ExerciseCatalogCreate(
            name=_name("Bad full body"),
            muscle_group="full_body",
            equipment="bodyweight",
            targets=[ExerciseMuscleTargetIn(muscle_group="chest", region="chest_pectoral", role="primary")],
        )
    with pytest.raises(ValidationError):
        ExerciseCatalogCreate(
            name=_name("Bad cardio"),
            muscle_group="cardio",
            equipment="treadmill",
            targets=[ExerciseMuscleTargetIn(muscle_group="chest", region="chest_pectoral", role="primary")],
        )
    with pytest.raises(ValidationError):
        ExerciseMuscleTargetIn(muscle_group="chest", region="deltoid_anterior")
    with pytest.raises(ValidationError):
        ExerciseMuscleTargetIn(muscle_group="chest", region="unknown_region")

    # Full-body clearing [] is allowed.
    fb_clear = await update_exercise(
        db_session,
        full_body.id,
        normal_user.id,
        ExerciseCatalogUpdate(targets=[]),
    )
    assert fb_clear.muscle_targets == []


@pytest.mark.asyncio
async def test_catalog_id_ownership_and_snapshot_immutability(db_session, normal_user, admin_user, flush_commit):
    foreign = ExerciseCatalog(
        user_id=admin_user.id,
        name=_name("Foreign exercise"),
        muscle_group="chest",
        equipment="bodyweight",
        is_compound=False,
    )
    db_session.add(foreign)
    await db_session.flush()
    with pytest.raises(ValueError):
        await create_workout_session(
            db_session,
            normal_user.id,
            WorkoutSessionCreate(
                name="Should fail",
                exercises=[
                    WorkoutSessionExerciseCreate(name=foreign.name, catalog_id=foreign.id)
                ],
            ),
        )

    own = await create_exercise(
        db_session,
        normal_user.id,
        ExerciseCatalogCreate(
            name=_name("Snapshot source"),
            muscle_group="chest",
            equipment="bodyweight",
            targets=[
                ExerciseMuscleTargetIn(muscle_group="chest", region="chest_pectoral", role="primary"),
                ExerciseMuscleTargetIn(muscle_group="triceps", region="triceps_lateral", role="secondary"),
            ],
        ),
    )
    session = await create_workout_session(
        db_session,
        normal_user.id,
        WorkoutSessionCreate(
            name="Snapshot session",
            exercises=[WorkoutSessionExerciseCreate(name=own.name, catalog_id=own.id)],
        ),
    )
    exercise = session.exercises[0]
    assert exercise.catalog_id == own.id
    snapshot = parse_targets_snapshot(exercise.muscle_targets_json)
    assert snapshot == [
        {"muscle_group": "chest", "region": "chest_pectoral", "role": "primary"},
        {"muscle_group": "triceps", "region": "triceps_lateral", "role": "secondary"},
    ]

    # Editing catalog targets later must NOT rewrite the existing session snapshot.
    await update_exercise(
        db_session,
        own.id,
        normal_user.id,
        ExerciseCatalogUpdate(targets=[
            ExerciseMuscleTargetIn(muscle_group="shoulders", region="deltoid_lateral", role="primary"),
        ]),
    )
    refreshed = await db_session.get(type(exercise), exercise.id)
    assert parse_targets_snapshot(refreshed.muscle_targets_json) == snapshot


def test_overrides_cover_all_curated_global_non_cardio_exercises():
    active = {
        item["name"]
        for item in CURATED_EXERCISE_SEED
        if item["muscle_group"] != "cardio"
    }
    archived = {ALL_RENAMES.get(name, name) for name in DEPRECATED_EXERCISES}
    assert set(EXERCISE_MUSCLE_OVERRIDES) == active | archived
    groups = {item["name"]: item["muscle_group"] for item in CURATED_EXERCISE_SEED}

    for name, targets in EXERCISE_MUSCLE_OVERRIDES.items():
        assert targets, name
        assert any(t["role"] == "primary" for t in targets)
        seen = set()
        for target in targets:
            assert target["role"] in ("primary", "secondary")
            assert target["region"] in MUSCLE_REGIONS
            assert target["muscle_group"] == MUSCLE_REGIONS[target["region"]]["group"]
            key = target["region"]
            assert key not in seen, (name, key)
            seen.add(key)
        if name in active and groups[name] == "full_body":
            assert len({t["muscle_group"] for t in targets}) >= 2

    bench = EXERCISE_MUSCLE_OVERRIDES["Жим штанги лежа"]
    assert ("chest", "chest_pectoral", "primary") in {
        (t["muscle_group"], t["region"], t["role"]) for t in bench
    }
    assert ("shoulders", "deltoid_anterior", "secondary") in {
        (t["muscle_group"], t["region"], t["role"]) for t in bench
    }
    lateral = EXERCISE_MUSCLE_OVERRIDES["Махи гантелями в стороны"]
    assert [(t["muscle_group"], t["region"], t["role"]) for t in lateral] == [
        ("shoulders", "deltoid_lateral", "primary")
    ]


@pytest.mark.asyncio
async def test_seed_syncs_global_targets_idempotently_and_keeps_personal(
    db_session, normal_user, monkeypatch
):
    async def noop_commit():
        await db_session.flush()

    monkeypatch.setattr(db_session, "commit", noop_commit)

    personal = ExerciseCatalog(
        user_id=normal_user.id,
        name=_name("Personal retained targets"),
        muscle_group="chest",
        equipment="bodyweight",
        is_compound=False,
        muscle_targets=[
            ExerciseMuscleTarget(
                muscle_group="chest",
                region="chest_pectoral",
                role="primary",
            )
        ],
    )
    db_session.add(personal)
    await db_session.flush()

    await seed_exercise_catalog(db_session)
    await db_session.flush()

    global_rows = await db_session.execute(
        text(
            "SELECT c.name, c.muscle_group, t.muscle_group, t.region, t.role "
            "FROM exercise_catalog c JOIN exercise_muscle_targets t ON t.exercise_id = c.id "
            "WHERE c.user_id IS NULL"
        )
    )
    targets_by_name: dict[str, list[tuple]] = {}
    for name, group, target_group, region, role in global_rows:
        targets_by_name.setdefault(name, []).append((target_group, region, role))

    bench = {(t[0], t[1], t[2]) for t in targets_by_name["Жим штанги лежа"]}
    assert ("chest", "chest_pectoral", "primary") in bench
    assert ("shoulders", "deltoid_anterior", "secondary") in bench

    # full_body gets explicit multi-group targets; cardio has none.
    assert "Бёрпи" in targets_by_name
    assert len({t[0] for t in targets_by_name["Бёрпи"]}) >= 2
    cardio_names = {
        item["name"] for item in CURATED_EXERCISE_SEED if item["muscle_group"] == "cardio"
    }
    assert not (set(targets_by_name) & cardio_names)

    # old muscle_group column is untouched by targets.
    curated_groups = {item["name"]: item["muscle_group"] for item in CURATED_EXERCISE_SEED}
    row_groups = await db_session.execute(
        text("SELECT name, muscle_group FROM exercise_catalog WHERE user_id IS NULL")
    )
    for name, group in row_groups:
        if name in curated_groups:
            assert group == curated_groups[name]

    # A second seed keeps the same target set (no duplicates).
    await seed_exercise_catalog(db_session)
    await db_session.flush()
    count_first = await db_session.scalar(
        text(
            "SELECT count(*) FROM exercise_muscle_targets t "
            "JOIN exercise_catalog c ON c.id = t.exercise_id WHERE c.user_id IS NULL"
        )
    )
    await seed_exercise_catalog(db_session)
    await db_session.flush()
    count_second = await db_session.scalar(
        text(
            "SELECT count(*) FROM exercise_muscle_targets t "
            "JOIN exercise_catalog c ON c.id = t.exercise_id WHERE c.user_id IS NULL"
        )
    )
    assert count_first == count_second

    # Personal exercise targets were not overwritten.
    personal_targets = await db_session.execute(
        text(
            "SELECT muscle_group, region, role FROM exercise_muscle_targets "
            "WHERE exercise_id = :id"
        ),
        {"id": personal.id},
    )
    assert personal_targets.fetchall() == [
        ("chest", "chest_pectoral", "primary")
    ]
