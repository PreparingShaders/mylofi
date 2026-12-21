"""Recovery heuristic tests: decay boundaries, clamping, frequency and insights."""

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
from app.services.muscle_map import BODY_MUSCLE_GROUPS
from app.services.muscle_recovery import (
    RECOVERY_REF_SETS,
    RECOVERY_T_HOURS,
    compute_group_recovery,
    compute_recovery,
    recovery_status_for_fatigue,
)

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
        name="Recovery test",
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
                    rpe=spec.get("rpe"),
                    is_completed=True,
                    completed_at=None,
                )
            )
    await db_session.flush()
    return session


async def _chest_row(db_session, user_id=None):
    return await _catalog(
        db_session,
        _name("Recovery chest"),
        "chest",
        [("chest", "chest_sternocostal", "primary")],
        user_id=user_id,
    )


def test_decay_boundaries_and_recovery_status_thresholds():
    loads = {1: {"stimulus": 8.0, "timestamp": NOW}}
    fresh = compute_group_recovery(loads, NOW, group="chest")
    assert fresh["fatigue_score"] == 95.0
    assert fresh["recovery_pct"] == 5.0
    assert fresh["recovery_status"] == "high_fatigue"

    at_36 = compute_group_recovery(
        {1: {"stimulus": 8.0, "timestamp": NOW - timedelta(hours=36)}},
        NOW,
        group="chest",
    )
    assert at_36["fatigue_score"] == 50.0
    assert at_36["recovery_status"] == "fatigued"

    at_48 = compute_group_recovery(
        {1: {"stimulus": 8.0, "timestamp": NOW - timedelta(hours=48)}},
        NOW,
        group="chest",
    )
    assert at_48["fatigue_score"] == pytest.approx(33.3, abs=0.1)
    assert at_48["recovery_status"] == "recovering"

    at_72 = compute_group_recovery(
        {1: {"stimulus": 8.0, "timestamp": NOW - timedelta(hours=72)}},
        NOW,
        group="chest",
    )
    assert at_72["fatigue_score"] == 0.0
    assert at_72["recovery_pct"] == 100.0
    assert at_72["recovery_status"] == "ready"

    assert RECOVERY_T_HOURS["chest"] == 72
    assert RECOVERY_T_HOURS["shoulders"] == 48
    assert RECOVERY_T_HOURS["forearms"] == 36
    assert RECOVERY_REF_SETS["chest"] == 8
    assert RECOVERY_REF_SETS["shoulders"] == 6
    assert RECOVERY_REF_SETS["forearms"] == 5

    assert recovery_status_for_fatigue(0) == "ready"
    assert recovery_status_for_fatigue(14.9) == "ready"
    assert recovery_status_for_fatigue(15) == "recovering"
    assert recovery_status_for_fatigue(44.9) == "recovering"
    assert recovery_status_for_fatigue(45) == "fatigued"
    assert recovery_status_for_fatigue(75) == "fatigued"
    assert recovery_status_for_fatigue(75.1) == "high_fatigue"


def test_residual_clamped_between_zero_and_095_and_empty_history_is_no_data():
    huge = compute_group_recovery(
        {1: {"stimulus": 999.0, "timestamp": NOW}},
        NOW,
        group="chest",
    )
    assert 0 <= huge["fatigue_score"] <= 100
    assert 0 <= huge["recovery_pct"] <= 100
    assert huge["fatigue_score"] == 95.0
    assert huge["recovery_pct"] == 5.0

    tiny = compute_group_recovery(
        {1: {"stimulus": 0.01, "timestamp": NOW}},
        NOW,
        group="chest",
    )
    # minimum stress is 0.2 even for a very light session
    assert tiny["fatigue_score"] == 20.0

    empty = compute_group_recovery({}, NOW, group="chest")
    assert empty["recovery_status"] == "no_data"
    assert empty["fatigue_score"] == 0.0
    assert empty["recovery_pct"] == 100.0
    zero_load = compute_group_recovery(
        {1: {"stimulus": 0.0, "timestamp": NOW}},
        NOW,
        group="chest",
    )
    assert zero_load["recovery_status"] == "no_data"

    all_groups = compute_recovery({}, NOW)
    assert set(all_groups) == set(BODY_MUSCLE_GROUPS)
    assert all(item["recovery_status"] == "no_data" for item in all_groups.values())


@pytest.mark.asyncio
async def test_old_load_is_ready_but_volume_can_be_below_target(db_session, normal_user):
    chest = await _chest_row(db_session)
    await _session(db_session, normal_user.id, NOW - timedelta(days=35), [])
    await _session(
        db_session,
        normal_user.id,
        NOW - timedelta(days=10),
        [{"ex": chest, "sets": 2}],
    )
    data = await build_muscle_map(db_session, normal_user.id, now=NOW)
    group = data["groups"]["chest"]
    assert group["recovery_status"] == "ready"
    assert group["fatigue_score"] == 0.0
    assert group["recovery_pct"] == 100.0
    assert group["stimulus_sets_7d"] == 0
    assert group["volume_status"] == "below_target"


@pytest.mark.asyncio
async def test_three_moderate_trainings_are_not_overload_only_from_frequency(
    db_session, normal_user
):
    chest = await _chest_row(db_session)
    for hours_ago in (72, 48, 24):
        await _session(
            db_session,
            normal_user.id,
            NOW - timedelta(hours=hours_ago),
            [{"ex": chest, "sets": 3}],
        )
    data = await build_muscle_map(db_session, normal_user.id, now=NOW)
    group = data["groups"]["chest"]
    assert group["sessions_7d"] == 3
    assert group["recovery_status"] in ("recovering", "ready")
    assert group["recovery_status"] != "high_fatigue"
    assert not any(
        insight["code"] in ("volume_spike", "volume_caution", "recovery_risk")
        for insight in data["insights"]
    )


@pytest.mark.asyncio
async def test_high_residual_fatigue_with_volume_spike_is_prioritized(db_session, normal_user):
    chest = await _chest_row(db_session)
    await _session(db_session, normal_user.id, NOW - timedelta(days=35), [])
    await _session(
        db_session,
        normal_user.id,
        NOW - timedelta(days=10),
        [{"ex": chest, "sets": 9}],
    )
    await _session(
        db_session,
        normal_user.id,
        NOW - timedelta(hours=1),
        [{"ex": chest, "sets": 18}],
    )
    data = await build_muscle_map(db_session, normal_user.id, now=NOW)
    chest_group = data["groups"]["chest"]
    assert chest_group["recovery_status"] == "high_fatigue"
    assert chest_group["fatigue_score"] > 75
    assert chest_group["ramp_rate"] >= 1.5
    assert data["insights"]
    first = data["insights"][0]
    assert first["code"] == "volume_spike"
    assert first["group"] == "chest"
    assert first["severity"] == "critical"


@pytest.mark.asyncio
async def test_group_without_load_does_not_become_green_ready(db_session, normal_user):
    chest = await _chest_row(db_session)
    await _session(
        db_session,
        normal_user.id,
        NOW - timedelta(hours=2),
        [{"ex": chest, "sets": 4}],
    )
    data = await build_muscle_map(db_session, normal_user.id, now=NOW)
    assert data["groups"]["chest"]["recovery_status"] != "no_data"
    for group in BODY_MUSCLE_GROUPS:
        if group == "chest":
            continue
        assert data["groups"][group]["recovery_status"] == "no_data"
        assert data["groups"][group]["recovery_pct"] == 100.0
