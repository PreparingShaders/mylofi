"""Balance statuses, confidence, ramp-rate and regional imbalance tests."""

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

NOW = datetime(2026, 12, 19, 18, 0, tzinfo=timezone.utc)


def _name(prefix: str) -> str:
    return f"{prefix} {uuid.uuid4().hex[:8]}"


async def _catalog(db_session, name: str, group: str, targets, *, user_id=None):
    row = ExerciseCatalog(
        user_id=user_id,
        name=name,
        muscle_group=group,
        equipment="barbell",
        is_compound=True,
        is_active=True,
    )
    row.muscle_targets = [
        ExerciseMuscleTarget(muscle_group=target_group, region=region, role=role)
        for target_group, region, role in targets
    ]
    db_session.add(row)
    await db_session.flush()
    return row


async def _session(db_session, user_id: int, when: datetime, specs):
    session = WorkoutSession(
        user_id=user_id,
        name="Balance test",
        status=WorkoutSessionStatus.COMPLETED,
        started_at=when - timedelta(hours=1),
        completed_at=when,
    )
    db_session.add(session)
    await db_session.flush()
    for index, spec in enumerate(specs):
        ex = spec["ex"]
        from app.services.exercise_muscles import serialize_targets_json, targets_from_orm

        exercise = WorkoutSessionExercise(
            session_id=session.id,
            name=ex.name,
            order=index,
            catalog_id=ex.id,
            muscle_targets_json=serialize_targets_json(targets_from_orm(ex)),
            exercise_type="weight_reps",
            equipment="barbell",
        )
        db_session.add(exercise)
        await db_session.flush()
        for set_index in range(spec.get("sets", 1)):
            db_session.add(
                WorkoutSet(
                    exercise_id=exercise.id,
                    set_number=set_index + 1,
                    weight_kg=50.0,
                    reps=10,
                    is_completed=True,
                )
            )
    await db_session.flush()
    return session


async def _shoulder_rows(db_session, user_id=None):
    anterior = await _catalog(
        db_session,
        _name("Shoulder anterior"),
        "shoulders",
        [("shoulders", "deltoid_anterior", "primary")],
        user_id=user_id,
    )
    lateral = await _catalog(
        db_session,
        _name("Shoulder lateral"),
        "shoulders",
        [("shoulders", "deltoid_lateral", "primary")],
        user_id=user_id,
    )
    return anterior, lateral


@pytest.mark.asyncio
async def test_regional_imbalance_with_sufficient_history_high_confidence_and_coverage(
    db_session, normal_user
):
    anterior, lateral = await _shoulder_rows(db_session)
    await _session(db_session, normal_user.id, NOW - timedelta(days=35), [])
    await _session(
        db_session,
        normal_user.id,
        NOW - timedelta(hours=2),
        [
            {"ex": anterior, "sets": 14},
            {"ex": lateral, "sets": 4},
        ],
    )
    data = await build_muscle_map(db_session, normal_user.id, now=NOW)
    assert data["overall"]["confidence"] == "high"
    assert data["overall"]["mapping_coverage"] == 1.0
    assert data["regions"]["deltoid_anterior"]["balance_status"] == "above_target"
    assert data["regions"]["deltoid_lateral"]["balance_status"] == "below_target"
    assert data["regions"]["deltoid_anterior"]["target_weekly"] == {"min": 4.0, "max": 10.0}
    assert data["regions"]["deltoid_lateral"]["target_weekly"] == {"min": 6.0, "max": 12.0}
    insights = [i for i in data["insights"] if i["code"] == "regional_imbalance"]
    assert len(insights) == 1
    insight = insights[0]
    assert insight["group"] == "shoulders"
    assert insight["region"] == "deltoid_lateral"
    assert insight["related_region"] == "deltoid_anterior"
    assert insight["severity"] == "warning"
    assert insight["metrics"]["ratio"] == 3.5
    assert insight["metrics"]["difference"] == 10.0


@pytest.mark.asyncio
async def test_same_numbers_with_low_regional_coverage_are_insufficient_data_without_warning(
    db_session, normal_user
):
    anterior, lateral = await _shoulder_rows(db_session)
    group_only = await _catalog(
        db_session,
        _name("Shoulders group only"),
        "shoulders",
        [("shoulders", None, "primary")],
    )
    await _session(db_session, normal_user.id, NOW - timedelta(days=35), [])
    await _session(
        db_session,
        normal_user.id,
        NOW - timedelta(hours=2),
        [
            {"ex": anterior, "sets": 14},
            {"ex": lateral, "sets": 4},
            {"ex": group_only, "sets": 100},
        ],
    )
    data = await build_muscle_map(db_session, normal_user.id, now=NOW)
    assert data["overall"]["confidence"] == "high"
    assert data["groups"]["shoulders"]["regional_coverage"] < 0.6
    assert data["regions"]["deltoid_anterior"]["stimulus_sets_7d"] == 14.0
    assert data["regions"]["deltoid_lateral"]["stimulus_sets_7d"] == 4.0
    assert data["regions"]["deltoid_anterior"]["balance_status"] == "insufficient_data"
    assert data["regions"]["deltoid_lateral"]["balance_status"] == "insufficient_data"
    assert not any(i["code"] == "regional_imbalance" for i in data["insights"])


@pytest.mark.asyncio
async def test_first_week_shows_actual_numbers_without_confident_imbalance(
    db_session, normal_user
):
    anterior, lateral = await _shoulder_rows(db_session)
    await _session(
        db_session,
        normal_user.id,
        NOW - timedelta(hours=2),
        [
            {"ex": anterior, "sets": 14},
            {"ex": lateral, "sets": 4},
        ],
    )
    data = await build_muscle_map(db_session, normal_user.id, now=NOW)
    assert data["overall"]["confidence"] == "low"
    assert data["regions"]["deltoid_anterior"]["stimulus_sets_7d"] == 14.0
    assert data["regions"]["deltoid_lateral"]["stimulus_sets_7d"] == 4.0
    assert data["regions"]["deltoid_anterior"]["balance_status"] == "insufficient_data"
    assert data["regions"]["deltoid_lateral"]["balance_status"] == "insufficient_data"
    assert not any(i["code"] == "regional_imbalance" for i in data["insights"])
    assert data["groups"]["shoulders"]["ramp_rate"] is None


@pytest.mark.asyncio
async def test_tiny_baseline_does_not_create_infinite_volume_spike(db_session, normal_user):
    chest = await _catalog(
        db_session,
        _name("Chest spike test"),
        "chest",
        [("chest", "chest_sternocostal", "primary")],
    )
    await _session(db_session, normal_user.id, NOW - timedelta(days=35), [])
    await _session(
        db_session,
        normal_user.id,
        NOW - timedelta(days=10),
        [{"ex": chest, "sets": 1}],
    )
    await _session(
        db_session,
        normal_user.id,
        NOW - timedelta(hours=2),
        [{"ex": chest, "sets": 20}],
    )
    data = await build_muscle_map(db_session, normal_user.id, now=NOW)
    chest_group = data["groups"]["chest"]
    assert chest_group["baseline_weekly_stimulus_sets"] < 2
    assert chest_group["ramp_rate"] is None
    assert not any(
        i["code"] in ("volume_spike", "volume_caution") for i in data["insights"]
    )


@pytest.mark.asyncio
async def test_high_volume_with_good_recovery_is_not_an_error(db_session, normal_user):
    chest = await _catalog(
        db_session,
        _name("Chest high volume"),
        "chest",
        [("chest", "chest_sternocostal", "primary")],
    )
    await _session(db_session, normal_user.id, NOW - timedelta(days=35), [])
    await _session(
        db_session,
        normal_user.id,
        NOW - timedelta(days=10),
        [{"ex": chest, "sets": 60}],
    )
    await _session(
        db_session,
        normal_user.id,
        NOW - timedelta(days=5),
        [{"ex": chest, "sets": 20}],
    )
    data = await build_muscle_map(db_session, normal_user.id, now=NOW)
    chest_group = data["groups"]["chest"]
    assert chest_group["stimulus_sets_7d"] == 20.0
    assert chest_group["volume_status"] == "above_target"
    assert chest_group["recovery_status"] == "ready"
    assert chest_group["ramp_rate"] == 1.0
    assert not any(
        insight["severity"] in ("warning", "critical") for insight in data["insights"]
    )
    dominance = [i for i in data["insights"] if i["code"] == "single_group_dominance"]
    assert len(dominance) == 1
    assert dominance[0]["group"] == "chest"
    assert dominance[0]["metrics"]["share"] == 1.0
    assert dominance[0]["severity"] == "info"


@pytest.mark.asyncio
async def test_biceps_group_keeps_group_target_despite_region_slug_collision(db_session, normal_user):
    biceps = await _catalog(
        db_session,
        _name("Biceps curl"),
        "biceps",
        [("biceps", "biceps", "primary")],
    )
    await _session(db_session, normal_user.id, NOW - timedelta(days=35), [])
    await _session(
        db_session,
        normal_user.id,
        NOW - timedelta(hours=2),
        [{"ex": biceps, "sets": 2}],
    )
    data = await build_muscle_map(db_session, normal_user.id, now=NOW)
    group = data["groups"]["biceps"]
    assert group["target_weekly"] == {"min": 6.0, "max": 12.0}
    assert group["volume_status"] == "below_target"
    assert data["regions"]["biceps"]["target_weekly"] is None
    assert data["regions"]["biceps"]["balance_status"] == "insufficient_data"


@pytest.mark.asyncio
async def test_untracked_regions_have_no_target_and_region_balance_fallback(db_session, normal_user):
    chest = await _catalog(
        db_session,
        _name("Chest regional test"),
        "chest",
        [("chest", "chest_sternocostal", "primary")],
    )
    await _session(
        db_session,
        normal_user.id,
        NOW - timedelta(hours=2),
        [{"ex": chest, "sets": 4}],
    )
    data = await build_muscle_map(db_session, normal_user.id, now=NOW)
    assert data["regions"]["chest_sternocostal"]["target_weekly"] is None
    assert data["regions"]["chest_sternocostal"]["balance_status"] == "insufficient_data"
    assert data["regions"]["deltoid_anterior"]["target_weekly"] == {"min": 4.0, "max": 10.0}
    assert data["groups"]["chest"]["target_weekly"] == {"min": 8.0, "max": 16.0}
    assert data["groups"]["abs"]["target_weekly"] == {"min": 4.0, "max": 10.0}
