"""CRUD, provenance and progress rules for workout programs."""
import uuid
from datetime import datetime, timedelta, timezone

import pytest
from sqlalchemy import select

from app.models import (
    User,
    WorkoutSession,
    WorkoutTemplate,
    WorkoutTemplateExercise,
)
from app.schemas import (
    ProgramPreferencesPayload,
    WorkoutProgramCreateRequest,
    WorkoutProgramDayCreate,
    WorkoutTemplateCreate,
    WorkoutTemplateExerciseCreate,
    WorkoutSessionCreate,
)
from app.services.exercise_data import EQUIPMENT
from app.services.limits import can_generate_workout_program, consume_workout_program
from app.services.workout import create_workout_session, create_workout_template, get_workout_templates
from app.services.workout_program import (
    activate_program,
    add_program_day,
    build_preferences_response,
    build_program_response,
    create_manual_program,
    delete_program,
    get_program,
    get_program_response,
    list_programs,
    reorder_program_days,
    save_user_preferences,
)


def _flush_instead_of_commit(db_session, monkeypatch):
    async def _flush():
        await db_session.flush()

    monkeypatch.setattr(db_session, "commit", _flush)


def _payload(**overrides):
    data = dict(
        goal="general",
        experience="novice",
        location="gym",
        available_equipment=["bodyweight", "dumbbell"],
        days_per_week=3,
        duration_minutes=45,
        split_preference="auto",
    )
    data.update(overrides)
    return ProgramPreferencesPayload(**data)


@pytest.mark.asyncio
async def test_manual_program_presets_and_activation(db_session, normal_user, monkeypatch):
    _flush_instead_of_commit(db_session, monkeypatch)
    program = await create_manual_program(
        db_session, normal_user.id, WorkoutProgramCreateRequest(preset="full_body_3")
    )
    assert program.status == "draft"
    assert program.source == "manual"
    assert len(program.days) == 3
    assert all(day.source == "manual" for day in program.days)
    assert [day.program_day_index for day in program.days] == [0, 1, 2]

    # Activation requires exercises in every day.
    with pytest.raises(ValueError):
        await activate_program(db_session, program.id, normal_user.id)

    for day in program.days:
        day.description = "test"
        db_session.add(
            WorkoutTemplateExercise(
                template_id=day.id,
                name="Отжимания от пола",
                order=0,
                target_sets=3,
                target_reps=10,
                rest_seconds=90,
            )
        )
    await db_session.flush()

    activated = await activate_program(db_session, program.id, normal_user.id)
    assert activated.status == "active"
    response = await build_program_response(db_session, activated)
    assert response.progress.next_day_number == 1
    assert response.days[0].template_id == program.days[0].id

    second = await create_manual_program(
        db_session, normal_user.id, WorkoutProgramCreateRequest(preset="full_body_1")
    )
    second_day = second.days[0]
    db_session.add(
        WorkoutTemplateExercise(
            template_id=second_day.id,
            name="Приседания с резинкой",
            order=0,
            target_sets=2,
            target_reps=12,
            rest_seconds=60,
        )
    )
    await db_session.flush()
    await activate_program(db_session, second.id, normal_user.id)
    await db_session.refresh(program)
    assert program.status == "archived"
    active = await list_programs(db_session, normal_user.id, "active")
    assert [item.id for item in active] == [second.id]


@pytest.mark.asyncio
async def test_delete_program_keeps_templates_and_history(db_session, normal_user, monkeypatch):
    _flush_instead_of_commit(db_session, monkeypatch)
    program = await create_manual_program(
        db_session, normal_user.id, WorkoutProgramCreateRequest(preset="full_body_1")
    )
    day = program.days[0]
    db_session.add(
        WorkoutTemplateExercise(template_id=day.id, name="Планка", order=0, exercise_type="duration_only")
    )
    await db_session.flush()
    session = await create_workout_session(
        db_session,
        normal_user.id,
        WorkoutSessionCreate(template_id=day.id, name=day.name, exercises=[]),
    )
    assert session.program_id == program.id
    assert session.program_day_index == 0
    db_session.add(session)
    await db_session.flush()

    assert await delete_program(db_session, program.id, normal_user.id) is True
    remaining = await db_session.execute(
        select(WorkoutTemplate).where(WorkoutTemplate.id == day.id)
    )
    template = remaining.scalar_one()
    assert template.program_id is None
    assert template.program_day_index is None
    assert template.source == "manual"
    refreshed = await db_session.execute(
        select(WorkoutSession).where(WorkoutSession.id == session.id)
    )
    assert refreshed.scalar_one().program_id is None


@pytest.mark.asyncio
async def test_program_ownership_and_reorder_and_add_day(db_session, normal_user, monkeypatch):
    _flush_instead_of_commit(db_session, monkeypatch)
    other = User(
        email=f"test_prog_{uuid.uuid4().hex[:8]}@example.com",
        hashed_password="x",
        is_active=True,
        is_verified=True,
    )
    db_session.add(other)
    await db_session.flush()

    program = await create_manual_program(
        db_session, normal_user.id, WorkoutProgramCreateRequest(preset="full_body_3")
    )
    assert await get_program(db_session, program.id, other.id) is None
    assert await get_program_response(db_session, program.id, other.id) is None

    ids = [day.id for day in program.days]
    reordered = await reorder_program_days(db_session, program.id, normal_user.id, [ids[2], ids[0], ids[1]])
    ordered_ids = sorted(reordered.days, key=lambda d: d.program_day_index)
    assert [day.id for day in ordered_ids] == [ids[2], ids[0], ids[1]]

    added = await add_program_day(
        db_session,
        program.id,
        normal_user.id,
        WorkoutProgramDayCreate(
            name="День 4",
            exercises=[
                WorkoutTemplateExerciseCreate(
                    name="Отжимания от пола", catalog_id=None, target_sets=3, target_reps=8
                )
            ],
        ),
    )
    assert added.program_id == program.id
    assert added.program_day_index == 3
    assert added.exercises[0].name == "Отжимания от пола"


@pytest.mark.asyncio
async def test_templates_include_program_days_and_preserve_source(db_session, normal_user, monkeypatch):
    _flush_instead_of_commit(db_session, monkeypatch)
    program = await create_manual_program(
        db_session, normal_user.id, WorkoutProgramCreateRequest(preset="full_body_1")
    )
    ai_template = await create_workout_template(
        db_session,
        normal_user.id,
        WorkoutTemplateCreate(
            name="AI день",
            source="ai",
            exercises=[WorkoutTemplateExerciseCreate(name="Отжимания от пола")],
        ),
    )
    templates = await get_workout_templates(db_session, normal_user.id)
    by_id = {item.id: item for item in templates}
    assert program.days[0].id in by_id
    assert by_id[program.days[0].id].program_id == program.id
    assert by_id[program.days[0].id].program_day_index == 0
    assert by_id[program.days[0].id].source == "manual"
    assert by_id[ai_template.id].source == "ai"
    assert ai_template.program_id is None


@pytest.mark.asyncio
async def test_preferences_roundtrip_and_profile_hints(db_session, normal_user, monkeypatch):
    _flush_instead_of_commit(db_session, monkeypatch)
    normal_user.goal = "gain"
    normal_user.age = 28
    normal_user.height_cm = 180
    normal_user.weight_kg = 82
    normal_user.gender = "male"
    await db_session.flush()

    payload = _payload(
        goal="hypertrophy",
        experience="returning",
        available_equipment=["barbell", "bodyweight"],
        preferred_exercise_ids=[1, 2],
        excluded_exercise_ids=[3],
        focus_muscles=["chest", "back"],
        limitations={"tags": ["knees", "other"], "note": "  после  травмы  "},
        notes="  без бега  ",
    )
    await save_user_preferences(db_session, normal_user.id, payload)
    response = await build_preferences_response(db_session, normal_user)
    assert response["preferences"].goal == "hypertrophy"
    assert response["preferences"].limitations.tags == ["knees", "other"]
    assert response["preferences"].limitations.note == "после травмы"
    assert response["preferences"].notes == "без бега"
    assert response["preferences"].focus_muscles == ["chest", "back"]
    assert response["profile"].summary and "Мужчина" in response["profile"].summary
    assert response["limit"]["allowed"] is True


def test_program_ai_quota_is_separate_from_workout_ai():
    user = User(is_premium=False)
    now = datetime(2026, 12, 21, 12, 0, tzinfo=timezone.utc)
    assert can_generate_workout_program(user, now).allowed is True
    consume_workout_program(user, now)
    decision = can_generate_workout_program(user, now)
    assert decision.allowed is False
    assert decision.resets_at >= now + timedelta(days=7)
    # The workout-analysis quota was not touched.
    assert user.last_workout_ai_analysis_at is None
    assert can_generate_workout_program(user, now + timedelta(days=8)).allowed is True

    pro = User(is_premium=True)
    consume_workout_program(pro, now)
    assert can_generate_workout_program(pro, now).allowed is True


def test_equipment_reference_is_known():
    assert "bodyweight" in EQUIPMENT
    with pytest.raises(Exception):
        _payload(available_equipment=["teleporter"])
