import json
import logging

from fastapi import (
    APIRouter,
    BackgroundTasks,
    Depends,
    HTTPException,
    Query,
    status,
)
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user
from app.api.v1.limit_errors import raise_limit
from app.api.v1.routes._common import (
    AI_USER_LIMIT,
    AI_WINDOW_SECONDS,
    _enforce_rate_limit,
)
from app.db.session import get_db
from app.models import User, WorkoutProgram
from app.schemas import (
    ProgramGenerateRequest,
    ProgramGenerateResponse,
    ProgramPreferencesPayload,
    WorkoutPreferencesResponse,
    WorkoutProgramCreateRequest,
    WorkoutProgramDayCreate,
    WorkoutProgramDayOrderRequest,
    WorkoutProgramResponse,
    WorkoutProgramUpdate,
    WorkoutTemplateResponse,
)
from app.services.job_queue import enqueue_job, schedule_job
from app.services.limits import can_generate_workout_program
from app.services.workout_program import (
    activate_program,
    add_program_day,
    build_preferences_response,
    build_program_response,
    create_manual_program,
    delete_program,
    get_program_response,
    list_program_responses,
    preferences_snapshot,
    reorder_program_days,
    save_user_preferences,
    update_program,
)

router = APIRouter()
logger = logging.getLogger(__name__)


@router.get("/workouts/preferences", response_model=WorkoutPreferencesResponse)
async def get_workout_preferences(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Saved wizard answers plus profile/history hints for the prefill."""
    return await build_preferences_response(db, current_user)


@router.put("/workouts/preferences", response_model=WorkoutPreferencesResponse)
async def put_workout_preferences(
    payload: ProgramPreferencesPayload,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Persist the wizard answers so the next run is pre-filled."""
    await save_user_preferences(db, current_user.id, payload)
    return await build_preferences_response(db, current_user)


@router.post(
    "/workouts/programs/generate",
    response_model=ProgramGenerateResponse,
    status_code=status.HTTP_202_ACCEPTED,
)
async def generate_workout_program(
    payload: ProgramGenerateRequest,
    background_tasks: BackgroundTasks,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Create a draft AI program and start generation in the background."""
    _enforce_rate_limit(
        f"ai:user:{current_user.id}",
        AI_USER_LIMIT,
        AI_WINDOW_SECONDS,
        "Слишком много запросов ИИ. Попробуйте позже.",
    )

    if payload.request_id:
        existing_result = await db.execute(
            select(WorkoutProgram).where(
                WorkoutProgram.user_id == current_user.id,
                WorkoutProgram.request_id == payload.request_id,
            )
        )
        existing = existing_result.scalar_one_or_none()
        if existing is not None:
            return ProgramGenerateResponse(
                program_id=existing.id,
                ai_status=existing.ai_status or "pending",
            )

    pending_result = await db.execute(
        select(WorkoutProgram).where(
            WorkoutProgram.user_id == current_user.id,
            WorkoutProgram.ai_status == "pending",
        )
    )
    pending = pending_result.scalars().first()
    if pending is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="План уже готовится. Подождите несколько секунд",
        )

    decision = can_generate_workout_program(current_user)
    if not decision.allowed:
        raise_limit(decision)

    # Keep the saved preferences in sync with the submitted answers.
    await save_user_preferences(db, current_user.id, payload)

    program = WorkoutProgram(
        user_id=current_user.id,
        name="Мой план тренировок",
        description=None,
        goal=payload.goal,
        split_type="custom",
        days_per_week=payload.days_per_week,
        duration_minutes=payload.duration_minutes,
        source="ai",
        status="draft",
        ai_status="pending",
        ai_error=None,
        generation_mode=None,
        preferences_json=preferences_snapshot(payload),
        warnings_json=json.dumps([], ensure_ascii=False),
        request_id=payload.request_id,
    )
    db.add(program)
    try:
        await db.commit()
    except IntegrityError:
        # A concurrent request with the same request_id or another pending
        # program won the race at the unique index; answer with the winner
        # instead of creating duplicates or returning 500.
        await db.rollback()
        if payload.request_id:
            existing_result = await db.execute(
                select(WorkoutProgram).where(
                    WorkoutProgram.user_id == current_user.id,
                    WorkoutProgram.request_id == payload.request_id,
                )
            )
            existing = existing_result.scalar_one_or_none()
            if existing is not None:
                return ProgramGenerateResponse(
                    program_id=existing.id,
                    ai_status=existing.ai_status or "pending",
                )
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="План уже готовится. Подождите несколько секунд",
        )
    await db.refresh(program)

    job_id = await enqueue_job(
        db,
        "workout_program",
        {"program_id": program.id, "user_id": current_user.id},
    )
    schedule_job(background_tasks, job_id)
    return ProgramGenerateResponse(program_id=program.id, ai_status="pending")


@router.get("/workouts/programs", response_model=list[WorkoutProgramResponse])
async def list_workout_programs(
    status_filter: str | None = Query(
        None, alias="status", pattern="^(draft|active|archived)$"
    ),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """List the user's workout programs (optionally filtered by status)."""
    return await list_program_responses(db, current_user.id, status_filter)


@router.post(
    "/workouts/programs",
    response_model=WorkoutProgramResponse,
    status_code=status.HTTP_201_CREATED,
)
async def create_workout_program(
    payload: WorkoutProgramCreateRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Create a manual program, optionally from a simple day preset."""
    program = await create_manual_program(db, current_user.id, payload)
    return await build_program_response(db, program)


@router.get("/workouts/programs/{program_id}", response_model=WorkoutProgramResponse)
async def get_workout_program(
    program_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    program = await get_program_response(db, program_id, current_user.id)
    if program is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Program not found"
        )
    return program


@router.patch("/workouts/programs/{program_id}", response_model=WorkoutProgramResponse)
async def update_workout_program(
    program_id: int,
    payload: WorkoutProgramUpdate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    try:
        program = await update_program(
            db,
            program_id,
            current_user.id,
            name=payload.name,
            description=payload.description,
            status=payload.status,
        )
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)
        ) from exc
    if program is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Program not found"
        )
    return await build_program_response(db, program)


@router.post(
    "/workouts/programs/{program_id}/activate",
    response_model=WorkoutProgramResponse,
)
async def activate_workout_program(
    program_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    try:
        program = await activate_program(db, program_id, current_user.id)
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)
        ) from exc
    if program is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Program not found"
        )
    return await build_program_response(db, program)


@router.delete("/workouts/programs/{program_id}")
async def delete_workout_program(
    program_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    success = await delete_program(db, program_id, current_user.id)
    if not success:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Program not found"
        )
    return {"message": "Program deleted"}


@router.post(
    "/workouts/programs/{program_id}/days",
    response_model=WorkoutTemplateResponse,
    status_code=status.HTTP_201_CREATED,
)
async def add_workout_program_day(
    program_id: int,
    payload: WorkoutProgramDayCreate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    try:
        template = await add_program_day(db, program_id, current_user.id, payload)
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)
        ) from exc
    if template is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Program not found"
        )
    return template


@router.put(
    "/workouts/programs/{program_id}/days/order",
    response_model=WorkoutProgramResponse,
)
async def reorder_workout_program_days(
    program_id: int,
    payload: WorkoutProgramDayOrderRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    try:
        program = await reorder_program_days(
            db, program_id, current_user.id, payload.template_ids
        )
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)
        ) from exc
    if program is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Program not found"
        )
    return await build_program_response(db, program)
