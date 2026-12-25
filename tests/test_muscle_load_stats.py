"""Muscle stimulus aggregation, resolver order and API contract tests."""

from __future__ import annotations

import uuid
from datetime import datetime, timedelta, timezone

import pytest
from httpx import ASGITransport, AsyncClient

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
from app.services.muscle_load import build_muscle_map
from app.services.muscle_map import BODY_MUSCLE_GROUPS, MUSCLE_REGIONS, load_level

NOW = datetime(2026, 12, 19, 18, 0, tzinfo=timezone.utc)


def _name(prefix: str) -> str:
    return f"{prefix} {uuid.uuid4().hex[:8]}"


async def _catalog(db_session, name: str, group: str, targets, *, user_id=None, active=True):
    row = ExerciseCatalog(
        user_id=user_id,
        name=name,
        muscle_group=group,
        equipment="barbell",
        is_compound=True,
        is_active=active,
    )
    row.muscle_targets = [
        ExerciseMuscleTarget(muscle_group=target_group, region=region, role=role)
        for target_group, region, role in targets
    ]
    db_session.add(row)
    await db_session.flush()
    return row


async def _session(
    db_session,
    user_id: int,
    when: datetime,
    specs,
    *,
    status=WorkoutSessionStatus.COMPLETED,
    name="Test workout",
    snapshot_mode=True,
):
    """Create a session. Each spec: dict(ex=row|dict, sets=int, notes=None, snapshot=...)."""
    session = WorkoutSession(
        user_id=user_id,
        name=name,
        status=status,
        started_at=when - timedelta(hours=1),
        completed_at=when,
    )
    db_session.add(session)
    await db_session.flush()
    for index, spec in enumerate(specs):
        ex = spec.get("ex")
        exercise = WorkoutSessionExercise(
            session_id=session.id,
            name=spec.get("name") or (ex.name if hasattr(ex, "name") else str(ex)),
            order=index,
            notes=spec.get("notes"),
            exercise_type=spec.get("exercise_type") or (getattr(ex, "exercise_type", "weight_reps") or "weight_reps"),
            equipment=spec.get("equipment") or (getattr(ex, "equipment", None) if hasattr(ex, "equipment") else None),
            catalog_id=(ex.id if spec.get("catalog_id", snapshot_mode) and hasattr(ex, "id") else spec.get("catalog_id")),
            muscle_targets_json=spec.get("snapshot", "auto" if snapshot_mode else None)
            if spec.get("snapshot", "auto") != "auto"
            else None,
        )
        if spec.get("snapshot", "auto") == "auto":
            if hasattr(ex, "muscle_targets") and ex is not None:
                from app.services.exercise_muscles import serialize_targets_json, targets_from_orm

                exercise.muscle_targets_json = serialize_targets_json(targets_from_orm(ex))
        db_session.add(exercise)
        await db_session.flush()
        for set_index in range(spec.get("sets", 1)):
            workout_set = WorkoutSet(
                exercise_id=exercise.id,
                set_number=set_index + 1,
                weight_kg=spec.get("weight_kg"),
                reps=spec.get("reps"),
                duration_seconds=spec.get("duration_seconds"),
                is_completed=spec.get("is_completed", True),
                completed_at=spec.get("set_completed_at"),
            )
            if spec.get("warmup"):
                workout_set.set_type = "warmup"
            db_session.add(workout_set)
    await db_session.flush()
    return session


@pytest.fixture
def bench_exercise_factory():
    async def make(db_session, user_id=None, prefix="Bench"):
        return await _catalog(
            db_session,
            _name(prefix),
            "chest",
            [
                ("chest", "chest_sternocostal", "primary"),
                ("shoulders", "deltoid_anterior", "secondary"),
                ("triceps", "triceps_lateral", "secondary"),
            ],
            user_id=user_id,
        )

    return make


@pytest.mark.asyncio
async def test_four_bench_sets_roles_and_region_stimulus(db_session, normal_user, bench_exercise_factory):
    bench = await bench_exercise_factory(db_session)
    await _session(db_session, normal_user.id, NOW - timedelta(hours=6), [{"ex": bench, "sets": 4}])

    data = await build_muscle_map(db_session, normal_user.id, now=NOW)
    chest = data["groups"]["chest"]
    assert chest["primary_sets_7d"] == 4
    assert chest["secondary_sets_7d"] == 0
    assert chest["stimulus_sets_7d"] == 4

    shoulders = data["groups"]["shoulders"]
    assert shoulders["primary_sets_7d"] == 0
    assert shoulders["secondary_sets_7d"] == 4
    assert shoulders["stimulus_sets_7d"] == 2

    anterior = data["regions"]["deltoid_anterior"]
    assert anterior["primary_sets_7d"] == 0
    assert anterior["secondary_sets_7d"] == 4
    assert anterior["stimulus_sets_7d"] == 2
    assert data["regions"]["deltoid_lateral"]["stimulus_sets_7d"] == 0
    assert data["regions"]["deltoid_lateral"]["load_level"] == 0
    assert data["groups"]["triceps"]["stimulus_sets_7d"] == 2


@pytest.mark.asyncio
async def test_multiple_regions_of_one_group_do_not_multiply_group_sets(db_session, normal_user):
    ex = await _catalog(
        db_session,
        _name("Squat regions"),
        "quadriceps",
        [
            ("quadriceps", "quadriceps_rectus", "primary"),
            ("quadriceps", "quadriceps_lateralis", "primary"),
            ("quadriceps", "quadriceps_medialis", "primary"),
        ],
    )
    await _session(db_session, normal_user.id, NOW - timedelta(hours=5), [{"ex": ex, "sets": 2}])

    data = await build_muscle_map(db_session, normal_user.id, now=NOW)
    assert data["groups"]["quadriceps"]["primary_sets_7d"] == 2
    assert data["groups"]["quadriceps"]["stimulus_sets_7d"] == 2
    for region in ("quadriceps_rectus", "quadriceps_lateralis", "quadriceps_medialis"):
        assert data["regions"][region]["primary_sets_7d"] == 2
        assert data["regions"][region]["stimulus_sets_7d"] == 2


@pytest.mark.asyncio
async def test_primary_and_secondary_in_same_subject_do_not_duplicate_set(db_session, normal_user):
    ex = await _catalog(
        db_session,
        _name("Mixed role"),
        "chest",
        [
            ("chest", "chest_sternocostal", "primary"),
            ("chest", None, "secondary"),
        ],
    )
    await _session(db_session, normal_user.id, NOW - timedelta(hours=4), [{"ex": ex, "sets": 3}])
    data = await build_muscle_map(db_session, normal_user.id, now=NOW)
    chest = data["groups"]["chest"]
    assert chest["primary_sets_7d"] == 3
    assert chest["secondary_sets_7d"] == 0
    assert chest["stimulus_sets_7d"] == 3


@pytest.mark.asyncio
async def test_duration_only_and_bodyweight_sets_count_without_weight_or_reps(db_session, normal_user):
    plank = await _catalog(
        db_session,
        _name("Plank"),
        "abs",
        [
            ("abs", "rectus_abdominis", "primary"),
            ("abs", "obliques", "secondary"),
        ],
    )
    plank.exercise_type = "duration_only"
    await db_session.flush()
    pullup = await _catalog(
        db_session,
        _name("Bodyweight pullup"),
        "back",
        [("back", "lats", "primary")],
    )
    await _session(
        db_session,
        normal_user.id,
        NOW - timedelta(hours=3),
        [
            {"ex": plank, "sets": 2, "exercise_type": "duration_only", "duration_seconds": 60},
            {"ex": pullup, "sets": 3, "weight_kg": 0.0, "reps": 10},
        ],
    )
    data = await build_muscle_map(db_session, normal_user.id, now=NOW)
    assert data["groups"]["abs"]["primary_sets_7d"] == 2
    assert data["groups"]["abs"]["stimulus_sets_7d"] == 2
    assert data["regions"]["rectus_abdominis"]["stimulus_sets_7d"] == 2
    assert data["regions"]["obliques"]["primary_sets_7d"] == 0
    assert data["regions"]["obliques"]["secondary_sets_7d"] == 2
    assert data["regions"]["obliques"]["stimulus_sets_7d"] == 1
    assert data["groups"]["back"]["primary_sets_7d"] == 3


@pytest.mark.asyncio
async def test_warmup_incomplete_and_cancelled_sets_are_excluded(db_session, normal_user, bench_exercise_factory):
    bench = await bench_exercise_factory(db_session)
    await _session(
        db_session,
        normal_user.id,
        NOW - timedelta(hours=5),
        [
            {"ex": bench, "sets": 3, "warmup": True},
            {"ex": bench, "sets": 2, "is_completed": False},
            {"ex": bench, "sets": 1},
        ],
    )
    await _session(
        db_session,
        normal_user.id,
        NOW - timedelta(hours=4),
        [{"ex": bench, "sets": 5}],
        status=WorkoutSessionStatus.CANCELLED,
    )
    data = await build_muscle_map(db_session, normal_user.id, now=NOW)
    assert data["groups"]["chest"]["primary_sets_7d"] == 1
    assert data["groups"]["chest"]["stimulus_sets_7d"] == 1


@pytest.mark.asyncio
async def test_completed_at_fallback_and_future_events_excluded(db_session, normal_user, bench_exercise_factory):
    bench = await bench_exercise_factory(db_session)
    await _session(
        db_session,
        normal_user.id,
        NOW - timedelta(days=2),
        [{"ex": bench, "sets": 2, "set_completed_at": None}],
    )
    await _session(
        db_session,
        normal_user.id,
        NOW + timedelta(days=2),
        [{"ex": bench, "sets": 3}],
    )
    data = await build_muscle_map(db_session, normal_user.id, now=NOW)
    assert data["groups"]["chest"]["primary_sets_7d"] == 2
    assert data["overall"]["invalid_events_count"] == 3


@pytest.mark.asyncio
async def test_personal_global_duplicate_does_not_double_count_and_ambiguity_is_not_guessed(
    db_session, normal_user
):
    dup_name = _name("Duplicate curl")
    await _catalog(db_session, dup_name, "biceps", [("biceps", "biceps", "primary")])
    await _catalog(
        db_session,
        dup_name,
        "biceps",
        [("biceps", "biceps", "primary")],
        user_id=normal_user.id,
    )
    await _session(
        db_session,
        normal_user.id,
        NOW - timedelta(hours=6),
        [{"name": dup_name, "sets": 2}],
        snapshot_mode=False,
    )
    data = await build_muscle_map(db_session, normal_user.id, now=NOW)
    assert data["groups"]["biceps"]["primary_sets_7d"] == 2
    assert data["unmapped"]["ambiguous_exercises"] == []

    # Two global rows normalize to the same name: must stay ambiguous.
    base = f"Ambiguous{uuid.uuid4().hex[:6]}"
    await _catalog(db_session, f"{base}  Ex", "chest", [("chest", "chest_sternocostal", "primary")])
    await _catalog(db_session, f"{base.lower()} ex", "chest", [("chest", "chest_sternocostal", "primary")])
    await _session(
        db_session,
        normal_user.id,
        NOW - timedelta(hours=2),
        [{"name": f"{base} ex", "sets": 3}],
        snapshot_mode=False,
    )
    data = await build_muscle_map(db_session, normal_user.id, now=NOW)
    # Only the unambiguous biceps sets counted; ambiguous chest sets were not guessed.
    assert data["groups"]["biceps"]["primary_sets_7d"] == 2
    assert data["groups"]["chest"]["primary_sets_7d"] == 0
    assert data["unmapped"]["ambiguous_sets"] == 3
    assert data["unmapped"]["ambiguous_exercises"]


@pytest.mark.asyncio
async def test_resolver_order_snapshot_catalog_id_legacy_name_notes_unmapped(
    db_session, normal_user
):
    # Snapshot beats a changed catalog row.
    snap_ex = await _catalog(
        db_session,
        _name("Snapshot lift"),
        "chest",
        [("shoulders", "deltoid_lateral", "primary")],
    )
    snapshot_json = '{"version":1,"targets":[{"muscle_group":"shoulders","region":"deltoid_lateral","role":"primary"}]}'
    await _session(
        db_session,
        normal_user.id,
        NOW - timedelta(hours=5),
        [{"ex": snap_ex, "sets": 1, "snapshot": snapshot_json}],
    )
    data = await build_muscle_map(db_session, normal_user.id, now=NOW)
    assert data["groups"]["shoulders"]["primary_sets_7d"] == 1
    assert data["groups"]["chest"]["primary_sets_7d"] == 0

    # catalog_id without snapshot uses current targets.
    cat_ex = await _catalog(
        db_session,
        _name("Catalog lift"),
        "chest",
        [("chest", "chest_sternocostal", "primary")],
    )
    await _session(
        db_session,
        normal_user.id,
        NOW - timedelta(hours=4),
        [{"ex": cat_ex, "sets": 2, "snapshot": None}],
    )
    # legacy name matches a catalog row without catalog_id/snapshot.
    legacy_ex = await _catalog(
        db_session,
        _name("Legacy row"),
        "back",
        [("back", "lats", "primary")],
    )
    await _session(
        db_session,
        normal_user.id,
        NOW - timedelta(hours=3),
        [{"name": legacy_ex.name, "sets": 2, "snapshot": None, "catalog_id": None}],
        snapshot_mode=False,
    )
    # notes prefix fallback for an unknown name.
    await _session(
        db_session,
        normal_user.id,
        NOW - timedelta(hours=2),
        [{"name": _name("Old unknown abs"), "sets": 2, "notes": "abs / bodyweight"}],
        snapshot_mode=False,
    )
    # unmapped exercise must not fail the whole response.
    unknown_name = _name("Completely unknown")
    await _session(
        db_session,
        normal_user.id,
        NOW - timedelta(hours=1),
        [{"name": unknown_name, "sets": 3, "notes": "my personal chest note"}],
        snapshot_mode=False,
    )

    data = await build_muscle_map(db_session, normal_user.id, now=NOW)
    assert data["groups"]["shoulders"]["primary_sets_7d"] == 1
    assert data["groups"]["chest"]["primary_sets_7d"] == 2
    assert data["groups"]["back"]["primary_sets_7d"] == 2
    assert data["groups"]["abs"]["primary_sets_7d"] == 2
    assert data["regions"]["rectus_abdominis"]["primary_sets_7d"] == 0
    assert data["unmapped"]["sets"] == 3
    assert unknown_name in data["unmapped"]["exercises"]


@pytest.mark.asyncio
async def test_baseline_excludes_acute_seven_days_and_ramp_rate_rules(
    db_session, normal_user, bench_exercise_factory
):
    bench = await bench_exercise_factory(db_session)
    # Older completed session establishes >=28 days of history for high confidence.
    await _session(db_session, normal_user.id, NOW - timedelta(days=35), [])
    await _session(
        db_session,
        normal_user.id,
        NOW - timedelta(days=1),
        [{"ex": bench, "sets": 4}],
    )
    await _session(
        db_session,
        normal_user.id,
        NOW - timedelta(days=10),
        [{"ex": bench, "sets": 9}],
    )
    data = await build_muscle_map(db_session, normal_user.id, now=NOW)
    chest = data["groups"]["chest"]
    assert chest["stimulus_sets_7d"] == 4
    # baseline 9 sets over 21 days = 3.0 per week; acute 4 / 3 = 1.33
    assert chest["baseline_weekly_stimulus_sets"] == 3.0
    assert chest["ramp_rate"] == 1.33
    assert data["overall"]["has_data"] is True
    assert data["overall"]["confidence"] == "high"
    assert data["overall"]["invalid_events_count"] == 0

    # No history: no_data / low confidence, not overload.
    empty = await build_muscle_map(db_session, normal_user.id + 999999, now=NOW)
    assert empty["overall"]["has_data"] is False
    assert empty["overall"]["confidence"] == "low"
    for group in BODY_MUSCLE_GROUPS:
        assert empty["groups"][group]["stimulus_sets_7d"] == 0
        assert empty["groups"][group]["recovery_status"] == "no_data"
        assert empty["groups"][group]["volume_status"] == "no_data"
        assert empty["groups"][group]["ramp_rate"] is None


def test_absolute_load_levels_use_fixed_thresholds():
    assert [load_level(v) for v in (0, 0.5, 4, 4.1, 8, 8.1, 12, 12.1)] == [
        0,
        1,
        1,
        2,
        2,
        3,
        3,
        4,
    ]


@pytest.mark.asyncio
async def test_api_endpoint_returns_all_groups_regions_and_meta(db_session, normal_user, bench_exercise_factory):
    bench = await bench_exercise_factory(db_session)
    api_now = datetime.now(timezone.utc)
    await _session(db_session, normal_user.id, api_now - timedelta(hours=1), [{"ex": bench, "sets": 4}])

    async def override_get_db():
        yield db_session

    async def override_user():
        return normal_user

    app.dependency_overrides[get_db] = override_get_db
    app.dependency_overrides[get_current_user] = override_user
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as http:
        response = await http.get("/api/v1/workouts/muscle-map")
        meta_response = await http.get("/api/v1/workouts/exercises/meta")
    app.dependency_overrides.clear()

    assert response.status_code == 200
    payload = response.json()
    assert set(payload["groups"]) == set(BODY_MUSCLE_GROUPS)
    assert set(payload["regions"]) == set(MUSCLE_REGIONS)
    assert payload["algorithm_version"] == 1
    assert payload["basis"] == "stimulus_sets"
    assert payload["window"] == {"acute_days": 7, "baseline_days": 21}
    assert "cardio" in payload
    assert payload["cardio"]["minutes_7d"] == 0
    assert payload["cardio"]["load_level"] == 0
    assert set(payload["cardio"]["muscles"]) == set(BODY_MUSCLE_GROUPS)
    assert "generated_at" in payload
    assert "unmapped" in payload
    assert "insights" in payload
    assert payload["overall"]["confidence"] in ("high", "medium", "low")
    assert payload["groups"]["chest"]["primary_sets_7d"] == 4

    assert meta_response.status_code == 200
    meta = meta_response.json()
    assert meta["muscle_regions"]
    assert meta["svg_region_bindings"]
    assert meta["registry_version"] == 2
    assert meta["body_muscle_groups"] == list(BODY_MUSCLE_GROUPS)


@pytest.mark.asyncio
async def test_session_detail_includes_muscle_load_and_exercise_targets(
    db_session, normal_user, bench_exercise_factory
):
    from app.services.workout import get_workout_session_detail

    bench = await bench_exercise_factory(db_session)
    session = await _session(
        db_session,
        normal_user.id,
        NOW,
        [
            {"ex": bench, "sets": 4},
        ],
    )
    # Warmup and unchecked sets must not count towards the per-session map.
    unmapped_name = _name("Unmapped mystery")
    warmup_session = await _session(
        db_session,
        normal_user.id,
        NOW - timedelta(days=1),
        [
            {"ex": bench, "sets": 3, "warmup": True},
            {"ex": bench, "sets": 2, "is_completed": False},
            {"name": unmapped_name, "sets": 2, "snapshot": None, "catalog_id": None},
        ],
        snapshot_mode=False,
    )

    detail = await get_workout_session_detail(db_session, normal_user.id, session.id)
    assert detail["muscle_load"]["groups"]["chest"]["stimulus_sets"] == 4
    assert detail["muscle_load"]["groups"]["shoulders"]["stimulus_sets"] == 2
    assert detail["muscle_load"]["groups"]["triceps"]["stimulus_sets"] == 2
    assert detail["muscle_load"]["groups"]["chest"]["load_level"] == 1
    assert detail["muscle_load"]["regions"]["deltoid_anterior"]["stimulus_sets"] == 2
    chest_exercises = detail["muscle_load"]["groups"]["chest"]["exercises"]
    assert chest_exercises == [
        {"id": detail["exercises"][0]["id"], "name": bench.name, "sets": 4, "role": "primary"}
    ]
    targets = detail["exercises"][0]["muscle_targets"]
    assert {"muscle_group": "chest", "region": "chest_sternocostal", "role": "primary"} in targets
    assert detail["exercises"][0]["muscle_mapping_source"] == "snapshot"

    # The second session only holds excluded sets, so its load stays at zero.
    other = await get_workout_session_detail(db_session, normal_user.id, warmup_session.id)
    assert other["muscle_load"]["groups"]["chest"]["stimulus_sets"] == 0
    assert other["muscle_load"]["mapped_sets"] == 0
    assert other["muscle_load"]["unmapped_sets"] == 2
    assert unmapped_name in other["muscle_load"]["unmapped_exercises"]
