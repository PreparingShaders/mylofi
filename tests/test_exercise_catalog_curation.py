"""PR-1: catalog curation and the is_active filter.

The tests use the live database through the rolled-back ``db_session``
fixture. ``seed_exercise_catalog`` commits on its own, so ``commit`` is replaced
with a no-op in the seed test: the transaction is still rolled back by the
fixture, and the shared catalog is not left modified.
"""

import re
import uuid
from unittest.mock import AsyncMock

import pytest
from sqlalchemy import func, select, update

from app.models import ExerciseCatalog
from app.services.exercise_data import (
    ALL_RENAMES,
    CURATED_EXERCISE_SEED,
    DDX_CARDIO_EXERCISES,
    DDX_STRENGTH_EXERCISES,
    DEPRECATED_EXERCISES,
    EXERCISE_SEED,
    NEW_BASE_EXERCISES,
)
from app.services.workout import (
    get_exercises,
    seed_exercise_catalog,
    select_quick_start_exercises,
)


def _name(prefix: str) -> str:
    return f"{prefix} {uuid.uuid4().hex}"


def test_curated_catalog_is_consistent() -> None:
    curated_names = [item["name"] for item in CURATED_EXERCISE_SEED]

    assert len(EXERCISE_SEED) == 174
    assert len(DEPRECATED_EXERCISES) == 69
    assert len(NEW_BASE_EXERCISES) == 15
    assert len(curated_names) == 217
    assert len(set(curated_names)) == 217

    assert len(DDX_STRENGTH_EXERCISES) == 73
    assert len(DDX_CARDIO_EXERCISES) == 10
    assert not (set(curated_names) & set(DEPRECATED_EXERCISES))
    # The archive names are renamed too: no old deprecated name should stay in
    # the database after the seed, and every new name must be unique.
    assert len(set(ALL_RENAMES.values())) == len(ALL_RENAMES)
    assert not (set(ALL_RENAMES.values()) & {item["name"] for item in EXERCISE_SEED})
    for name in DEPRECATED_EXERCISES:
        if re.search(r"[A-Za-z]", name):
            assert name in ALL_RENAMES
    # The catalogue the user sees is fully Russian.
    assert not any(re.search(r"[A-Za-z]", name) for name in curated_names)


@pytest.mark.asyncio
async def test_get_exercises_hides_archived_global_but_keeps_personal(
    db_session, normal_user
) -> None:
    equipment = f"test-equipment-{uuid.uuid4().hex}"

    archived = ExerciseCatalog(
        user_id=None,
        name=_name("Archived global"),
        muscle_group="chest",
        equipment=equipment,
        is_compound=True,
        is_active=False,
    )
    personal = ExerciseCatalog(
        user_id=normal_user.id,
        name=_name("Personal"),
        muscle_group="chest",
        equipment=equipment,
        is_compound=False,
        is_active=False,
    )
    db_session.add_all([archived, personal])
    await db_session.flush()

    result = await get_exercises(
        db_session, equipment=equipment, user_id=normal_user.id
    )

    assert [row.name for row in result] == [personal.name]


@pytest.mark.asyncio
async def test_get_exercises_without_user_returns_only_active_global(
    db_session,
) -> None:
    equipment = f"test-equipment-{uuid.uuid4().hex}"

    archived = ExerciseCatalog(
        user_id=None,
        name=_name("Archived global"),
        muscle_group="chest",
        equipment=equipment,
        is_compound=True,
        is_active=False,
    )
    active = ExerciseCatalog(
        user_id=None,
        name=_name("Active global"),
        muscle_group="chest",
        equipment=equipment,
        is_compound=True,
        is_active=True,
    )
    db_session.add_all([archived, active])
    await db_session.flush()

    result = await get_exercises(db_session, equipment=equipment)

    assert [row.name for row in result] == [active.name]


@pytest.mark.asyncio
async def test_seed_is_idempotent_archives_and_renames(db_session, normal_user, monkeypatch) -> None:
    monkeypatch.setattr(db_session, "commit", AsyncMock())

    personal = ExerciseCatalog(
        user_id=normal_user.id,
        name=_name("Personal survives seed"),
        muscle_group="chest",
        equipment="bodyweight",
        is_compound=False,
        is_active=True,
    )
    db_session.add(personal)
    await db_session.flush()

    await seed_exercise_catalog(db_session)
    await db_session.flush()

    active_global = await db_session.execute(
        select(ExerciseCatalog.name).where(
            ExerciseCatalog.user_id.is_(None),
            ExerciseCatalog.is_active.is_(True),
        )
    )
    active_names = set(active_global.scalars().all())
    assert active_names == {item["name"] for item in CURATED_EXERCISE_SEED}

    archived_global = await db_session.execute(
        select(ExerciseCatalog.name).where(
            ExerciseCatalog.user_id.is_(None),
            ExerciseCatalog.is_active.is_(False),
        )
    )
    assert set(archived_global.scalars().all()) == {
        ALL_RENAMES.get(name, name) for name in DEPRECATED_EXERCISES
    }

    for old_name, new_name in ALL_RENAMES.items():
        assert await db_session.scalar(
            select(func.count()).select_from(ExerciseCatalog).where(
                ExerciseCatalog.user_id.is_(None),
                ExerciseCatalog.name == old_name,
            )
        ) == 0
        assert await db_session.scalar(
            select(func.count()).select_from(ExerciseCatalog).where(
                ExerciseCatalog.user_id.is_(None),
                ExerciseCatalog.name == new_name,
            )
        ) == 1

    await db_session.refresh(personal)
    assert personal.is_active is True

    # A second run must not create duplicates or reactivate the archive.
    await seed_exercise_catalog(db_session)
    await db_session.flush()

    total_global = await db_session.scalar(
        select(func.count()).select_from(ExerciseCatalog).where(
            ExerciseCatalog.user_id.is_(None)
        )
    )
    assert total_global == 217 + 69

    still_archived = await db_session.scalar(
        select(func.count()).select_from(ExerciseCatalog).where(
            ExerciseCatalog.user_id.is_(None),
            ExerciseCatalog.is_active.is_(False),
            ExerciseCatalog.name.in_(
                [ALL_RENAMES.get(name, name) for name in DEPRECATED_EXERCISES[:10]]
            ),
        )
    )
    assert still_archived == 10


@pytest.mark.asyncio
async def test_quick_start_ignores_archived_compound(db_session) -> None:
    suffix = uuid.uuid4().hex
    archived_name = f"0000 archived chest {suffix}"
    active_name = f"0001 active chest {suffix}"

    # Leave one active compound chest and one archived one: the query must pick
    # the active row even though the archived name sorts first.
    await db_session.execute(
        update(ExerciseCatalog)
        .where(
            ExerciseCatalog.user_id.is_(None),
            ExerciseCatalog.muscle_group == "chest",
            ExerciseCatalog.is_compound.is_(True),
        )
        .values(is_active=False)
    )
    db_session.add_all(
        [
            ExerciseCatalog(
                user_id=None,
                name=archived_name,
                muscle_group="chest",
                equipment="bodyweight",
                is_compound=True,
                is_active=False,
            ),
            ExerciseCatalog(
                user_id=None,
                name=active_name,
                muscle_group="chest",
                equipment="bodyweight",
                is_compound=True,
                is_active=True,
            ),
        ]
    )
    await db_session.flush()

    selected = await select_quick_start_exercises(db_session, "strength")
    chest = next(ex for ex in selected if ex.muscle_group == "chest")

    assert chest.name == active_name
    assert all(ex.is_active for ex in selected)
