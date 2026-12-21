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
    DDX_CARDIO_EXERCISES,
    DDX_STRENGTH_EXERCISES,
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
                ExerciseMuscleTargetIn(muscle_group="chest", region="chest_sternocostal", role="primary"),
                ExerciseMuscleTargetIn(muscle_group="shoulders", region="deltoid_anterior", role="secondary"),
            ],
        ),
    )
    assert {(t.muscle_group, t.region, t.role) for t in created.muscle_targets} == {
        ("chest", "chest_sternocostal", "primary"),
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
            targets=[ExerciseMuscleTargetIn(muscle_group="chest", region="chest_sternocostal", role="primary")],
        )
    with pytest.raises(ValidationError):
        ExerciseCatalogCreate(
            name=_name("Bad cardio"),
            muscle_group="cardio",
            equipment="treadmill",
            targets=[ExerciseMuscleTargetIn(muscle_group="chest", region="chest_sternocostal", role="primary")],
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
                ExerciseMuscleTargetIn(muscle_group="chest", region="chest_sternocostal", role="primary"),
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
        {"muscle_group": "chest", "region": "chest_sternocostal", "role": "primary"},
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
    ddx_names = {item["name"] for item in DDX_STRENGTH_EXERCISES}
    assert ddx_names <= active
    assert ddx_names <= set(EXERCISE_MUSCLE_OVERRIDES)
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
    bench_set = {(t["muscle_group"], t["region"], t["role"]) for t in bench}
    assert ("chest", "chest_sternocostal", "primary") in bench_set
    assert ("chest", "chest_clavicular", "secondary") in bench_set
    assert ("chest", "chest_abdominal", "secondary") in bench_set
    assert ("shoulders", "deltoid_anterior", "secondary") in bench_set
    incline = EXERCISE_MUSCLE_OVERRIDES["Жим штанги на наклонной скамье"]
    incline_set = {(t["muscle_group"], t["region"], t["role"]) for t in incline}
    assert ("chest", "chest_clavicular", "primary") in incline_set
    dips = EXERCISE_MUSCLE_OVERRIDES["Отжимания на брусьях"]
    dips_set = {(t["muscle_group"], t["region"], t["role"]) for t in dips}
    assert ("chest", "chest_abdominal", "primary") in dips_set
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
                region="chest_sternocostal",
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
    assert ("chest", "chest_sternocostal", "primary") in bench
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
        ("chest", "chest_sternocostal", "primary")
    ]


def test_every_muscle_region_has_a_primary_target_in_active_catalog():
    active_names = {
        item["name"]
        for item in CURATED_EXERCISE_SEED
        if item["muscle_group"] != "cardio"
    }
    covered = {
        target["region"]
        for name in active_names
        for target in EXERCISE_MUSCLE_OVERRIDES[name]
        if target["role"] == "primary"
    }
    assert set(MUSCLE_REGIONS) <= covered


def test_ddx_rows_cover_former_gaps():
    assert "Тяга к лицу широким хватом на верхнем блоке" in EXERCISE_MUSCLE_OVERRIDES
    assert "Отжимания с протракцией лопаток" in EXERCISE_MUSCLE_OVERRIDES
    assert "Обратные сгибания рук со штангой" in EXERCISE_MUSCLE_OVERRIDES
    assert "Разведение стоп с резинкой наружу" in EXERCISE_MUSCLE_OVERRIDES
    fibularis = [
        name
        for name, targets in EXERCISE_MUSCLE_OVERRIDES.items()
        if any(t["region"] == "fibularis" and t["role"] == "primary" for t in targets)
    ]
    assert fibularis == ["Разведение стоп с резинкой наружу"]


def test_migration_037_inserts_ddx_catalog_and_syncs_targets():
    spec = importlib.util.spec_from_file_location(
        "migration_037",
        ROOT / "alembic" / "versions" / "037_ddx_exercise_catalog.py",
    )
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)

    engine = create_engine("sqlite:///:memory:")
    conn = engine.connect()
    trans = conn.begin()
    try:
        conn.execute(text(
            "CREATE TABLE exercise_catalog (id INTEGER PRIMARY KEY, user_id INTEGER, "
            "name VARCHAR(255), muscle_group VARCHAR(50), equipment VARCHAR(50), "
            "is_compound BOOLEAN, exercise_type VARCHAR(32), is_active BOOLEAN, "
            "created_at DATETIME, updated_at DATETIME)"
        ))
        conn.execute(text(
            "CREATE UNIQUE INDEX ux_exercise_catalog_global_name "
            "ON exercise_catalog (name) WHERE user_id IS NULL"
        ))
        conn.execute(text(
            "CREATE TABLE exercise_muscle_targets (id INTEGER PRIMARY KEY, "
            "exercise_id INTEGER NOT NULL, muscle_group VARCHAR(50) NOT NULL, "
            "region VARCHAR(64), role VARCHAR(16) NOT NULL, "
            "created_at DATETIME, updated_at DATETIME)"
        ))
        conn.execute(text(
            "INSERT INTO exercise_catalog "
            "(id, user_id, name, muscle_group, equipment, is_compound, exercise_type, "
            "is_active, created_at, updated_at) VALUES "
            "(1, NULL, 'Жим штанги лежа', 'chest', 'barbell', 1, 'weight_reps', 1, "
            "CURRENT_TIMESTAMP, CURRENT_TIMESTAMP), "
            "(2, NULL, 'Бег на дорожке', 'cardio', 'treadmill', 0, 'duration_distance', "
            "1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)"
        ))
        conn.execute(text(
            "INSERT INTO exercise_muscle_targets "
            "(exercise_id, muscle_group, region, role, created_at, updated_at) VALUES "
            "(1, 'chest', NULL, 'primary', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP), "
            "(2, 'chest', 'chest_sternocostal', 'primary', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)"
        ))

        ctx = MigrationContext.configure(conn)
        with Operations.context(ctx):
            module.upgrade()

        total = conn.execute(text(
            "SELECT count(*) FROM exercise_catalog WHERE user_id IS NULL AND is_active"
        )).scalar()
        assert total == 2 + len(DDX_STRENGTH_EXERCISES) + len(DDX_CARDIO_EXERCISES)

        bench_targets = conn.execute(text(
            "SELECT region, role FROM exercise_muscle_targets WHERE exercise_id = 1 ORDER BY region"
        )).fetchall()
        assert ("chest_sternocostal", "primary") in bench_targets
        assert ("deltoid_anterior", "secondary") in bench_targets
        assert all(region is not None for region, _ in bench_targets)

        cardio_targets = conn.execute(text(
            "SELECT count(*) FROM exercise_muscle_targets WHERE exercise_id = 2"
        )).scalar()
        assert cardio_targets == 0

        ddx_id, ddx_group = conn.execute(text(
            "SELECT id, muscle_group FROM exercise_catalog WHERE user_id IS NULL "
            "AND name = 'Разведение стоп с резинкой наружу'"
        )).fetchone()
        assert ddx_group == "calves"
        regions = {row[0] for row in conn.execute(text(
            "SELECT region FROM exercise_muscle_targets WHERE exercise_id = :id"
        ), {"id": ddx_id})}
        assert regions == {"fibularis"}

        # Idempotent: a second upgrade leaves the same rows and target count.
        target_count = conn.execute(text(
            "SELECT count(*) FROM exercise_muscle_targets"
        )).scalar()
        with Operations.context(ctx):
            module.upgrade()
        assert conn.execute(text(
            "SELECT count(*) FROM exercise_catalog WHERE user_id IS NULL AND is_active"
        )).scalar() == total
        assert conn.execute(text(
            "SELECT count(*) FROM exercise_muscle_targets"
        )).scalar() == target_count

        with Operations.context(ctx):
            module.downgrade()
        archived = conn.execute(text(
            "SELECT count(*) FROM exercise_catalog WHERE user_id IS NULL "
            "AND is_active = false"
        )).scalar()
        assert archived == len(DDX_STRENGTH_EXERCISES) + len(DDX_CARDIO_EXERCISES)
    finally:
        trans.rollback()
        conn.close()


def test_legacy_chest_region_alias_is_normalized():
    from app.services.muscle_map import normalize_region_key
    from app.schemas import ExerciseMuscleTargetIn

    assert normalize_region_key("chest_pectoral") == "chest_sternocostal"
    target = ExerciseMuscleTargetIn(muscle_group="chest", region="chest_pectoral", role="primary")
    assert target.region == "chest_sternocostal"
    legacy_snapshot = (
        '{"version":1,"targets":['
        '{"muscle_group":"chest","region":"chest_pectoral","role":"primary"},'
        '{"muscle_group":"shoulders","region":"deltoid_anterior","role":"secondary"}]}'
    )
    assert parse_targets_snapshot(legacy_snapshot) == [
        {"muscle_group": "chest", "region": "chest_sternocostal", "role": "primary"},
        {"muscle_group": "shoulders", "region": "deltoid_anterior", "role": "secondary"},
    ]


def test_migration_040_splits_legacy_chest_targets_and_snapshots():
    spec = importlib.util.spec_from_file_location(
        "migration_040",
        ROOT / "alembic" / "versions" / "040_chest_three_heads.py",
    )
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)

    engine = create_engine("sqlite:///:memory:")
    conn = engine.connect()
    trans = conn.begin()
    try:
        conn.execute(text(
            "CREATE TABLE exercise_catalog (id INTEGER PRIMARY KEY, user_id INTEGER, "
            "name VARCHAR(255), muscle_group VARCHAR(50), equipment VARCHAR(50), "
            "is_compound BOOLEAN, exercise_type VARCHAR(32), is_active BOOLEAN, "
            "created_at DATETIME, updated_at DATETIME)"
        ))
        conn.execute(text(
            "CREATE TABLE exercise_muscle_targets (id INTEGER PRIMARY KEY, "
            "exercise_id INTEGER NOT NULL, muscle_group VARCHAR(50) NOT NULL, "
            "region VARCHAR(64), role VARCHAR(16) NOT NULL, "
            "created_at DATETIME, updated_at DATETIME)"
        ))
        conn.execute(text(
            "CREATE TABLE workout_session_exercises (id INTEGER PRIMARY KEY, "
            "muscle_targets_json TEXT)"
        ))
        conn.execute(text(
            "INSERT INTO exercise_catalog "
            "(id, user_id, name, muscle_group, equipment, is_compound, exercise_type, "
            "is_active, created_at, updated_at) VALUES "
            "(1, NULL, 'Жим штанги лежа', 'chest', 'barbell', 1, 'weight_reps', 1, "
            "CURRENT_TIMESTAMP, CURRENT_TIMESTAMP), "
            "(2, 7, 'Личный жим', 'chest', 'barbell', 1, 'weight_reps', 1, "
            "CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)"
        ))
        conn.execute(text(
            "INSERT INTO exercise_muscle_targets "
            "(id, exercise_id, muscle_group, region, role, created_at, updated_at) VALUES "
            "(1, 1, 'chest', 'chest_pectoral', 'primary', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP), "
            "(2, 2, 'chest', 'chest_pectoral', 'primary', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)"
        ))
        conn.execute(text(
            "INSERT INTO workout_session_exercises (id, muscle_targets_json) VALUES "
            "(1, :payload)"
        ), {
            "payload": (
                '{"version":1,"targets":['
                '{"muscle_group":"chest","region":"chest_pectoral","role":"primary"},'
                '{"muscle_group":"shoulders","region":"deltoid_anterior","role":"secondary"}]}'
            )
        })

        ctx = MigrationContext.configure(conn)
        with Operations.context(ctx):
            module.upgrade()

        bench_targets = {
            (region, role)
            for region, role in conn.execute(text(
                "SELECT region, role FROM exercise_muscle_targets WHERE exercise_id = 1"
            ))
        }
        assert ("chest_sternocostal", "primary") in bench_targets
        assert ("chest_clavicular", "secondary") in bench_targets
        assert ("chest_abdominal", "secondary") in bench_targets
        assert ("deltoid_anterior", "secondary") in bench_targets

        personal = conn.execute(text(
            "SELECT region FROM exercise_muscle_targets WHERE exercise_id = 2"
        )).scalar()
        assert personal == "chest_sternocostal"
        assert conn.execute(text(
            "SELECT count(*) FROM exercise_muscle_targets WHERE region = 'chest_pectoral'"
        )).scalar() == 0

        snapshot = conn.execute(text(
            "SELECT muscle_targets_json FROM workout_session_exercises WHERE id = 1"
        )).scalar()
        assert "chest_pectoral" not in snapshot
        assert '"region":"chest_sternocostal"' in snapshot

        # Idempotent upgrade.
        with Operations.context(ctx):
            module.upgrade()
        assert conn.execute(text(
            "SELECT count(*) FROM exercise_muscle_targets WHERE region = 'chest_pectoral'"
        )).scalar() == 0

        with Operations.context(ctx):
            module.downgrade()
        downgraded = [row[0] for row in conn.execute(text(
            "SELECT region FROM exercise_muscle_targets WHERE exercise_id = 1"
        ))]
        assert downgraded.count("chest_pectoral") == 1
        assert "chest_sternocostal" not in downgraded
        personal_down = conn.execute(text(
            "SELECT region FROM exercise_muscle_targets WHERE exercise_id = 2"
        )).scalar()
        assert personal_down == "chest_pectoral"
        snapshot = conn.execute(text(
            "SELECT muscle_targets_json FROM workout_session_exercises WHERE id = 1"
        )).scalar()
        assert snapshot.count('"region":"chest_pectoral"') == 1
    finally:
        trans.rollback()
        conn.close()
