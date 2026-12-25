import logging
from typing import Optional

from app.api.deps import get_current_user
from app.db.session import get_db
from app.models import User
from app.schemas import (
    AddExerciseToSessionRequest,
    CreateSetRequest,
    OfflineSessionSyncRequest,
    QuickStartWorkoutRequest,
    QuickStartWorkoutResponse,
    ReplaceExerciseRequest,
    TemplateStartRequest,
    WorkoutCompletionRequest,
    WorkoutCompletionResponse,
    WorkoutHistoryResponse,
    WorkoutHistoryStatsResponse,
    WorkoutMuscleMapResponse,
    WorkoutSessionCreate,
    WorkoutSessionResponse,
    WorkoutSessionUpdate,
    WorkoutSetResponse,
    WorkoutSetUpdate,
)
from app.services.ai_workout_service import AI_PLAN_STATUS_PENDING
from app.services.job_queue import enqueue_job, schedule_job
from app.services.muscle_load import build_muscle_map
from app.services.workout import (
    MAX_TONNAGE_RANGE_DAYS,
    add_exercise_to_session,
    build_session_exercises_from_template,
    parse_iso_datetime,
    cancel_workout_session,
    complete_workout_session,
    create_session_set,
    create_workout_session,
    delete_session_exercise,
    delete_workout_session,
    delete_workout_set,
    get_active_workout_session,
    get_filtered_tonnage,
    get_workout_history,
    get_workout_history_stats,
    get_workout_session,
    get_workout_session_detail,
    get_workout_statistics,
    get_workout_template,
    quick_start_workout,
    replace_session_exercise,
    sync_offline_session,
    update_set_completion,
    update_workout_session,
    get_exercise_progress,
)
from fastapi import (
    APIRouter,
    BackgroundTasks,
    Depends,
    HTTPException,
    Query,
    status,
)
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

router = APIRouter()
logger = logging.getLogger(__name__)

# ===== Workout Session Routes =====
@router.post(
    "/workouts/sessions/quick-start",
    response_model=QuickStartWorkoutResponse,
    status_code=status.HTTP_201_CREATED,
)
async def quick_start_session(
    request: QuickStartWorkoutRequest,
    background_tasks: BackgroundTasks,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Create a ready-to-go workout session based on a goal.

    When `request.with_ai_plan` is set, an AI plan is generated in the background
    and stored on the session so the preview endpoint can serve it immediately on
    the next call, without blocking the session creation.
    """
    active = await get_active_workout_session(db, current_user.id)
    if active:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="You already have an active workout session. Complete or cancel it first.",
        )
    try:
        session = await quick_start_workout(
            db, current_user.id, request.goal.value, reduce=request.reduce
        )
    except ValueError as e:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(e),
        )
    except IntegrityError:
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Уже есть активная тренировка. Завершите или отмените её сначала.",
        )

    if getattr(request, "with_ai_plan", False):
        session.ai_plan_status = AI_PLAN_STATUS_PENDING
        await db.commit()
        job_id = await enqueue_job(
            db, "workout_preview", {"session_id": session.id}
        )
        schedule_job(background_tasks, job_id)


    return QuickStartWorkoutResponse(session_id=session.id)


@router.post(
    "/workouts/sessions",
    response_model=WorkoutSessionResponse,
    status_code=status.HTTP_201_CREATED,
)
async def create_workout_session_endpoint(
    session_data: WorkoutSessionCreate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Start a new workout session"""
    # Check if there's already an active session
    active = await get_active_workout_session(db, current_user.id)
    if active:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="You already have an active workout session. Complete or cancel it first.",
        )

    try:
        session = await create_workout_session(db, current_user.id, session_data)
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)
        ) from exc
    except IntegrityError:
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Уже есть активная тренировка. Завершите или отмените её сначала.",
        )
    return session


@router.post(
    "/workouts/sessions/sync-offline",
    response_model=WorkoutSessionResponse,
    status_code=status.HTTP_201_CREATED,
)
async def sync_offline_session_endpoint(
    session_data: OfflineSessionSyncRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Sync a workout session completed offline."""
    try:
        session = await sync_offline_session(db, current_user.id, session_data)
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)
        ) from exc
    return session


@router.get(
    "/workouts/sessions/active", response_model=Optional[WorkoutSessionResponse]
)
async def get_active_session(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Get currently active workout session"""
    session = await get_active_workout_session(db, current_user.id)
    return session


@router.get("/workouts/sessions/{session_id}", response_model=WorkoutSessionResponse)
async def get_workout_session_endpoint(
    session_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Get a specific workout session"""
    session = await get_workout_session(db, session_id, current_user.id)
    if not session:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Session not found"
        )
    return session


@router.patch("/workouts/sessions/{session_id}", response_model=WorkoutSessionResponse)
async def update_workout_session_endpoint(
    session_id: int,
    session_data: WorkoutSessionUpdate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Update a workout session (add sets, update reps/weight, etc.)"""
    try:
        session = await update_workout_session(
            db, session_id, current_user.id, session_data
        )
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)
        ) from exc
    if not session:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Session not found"
        )
    return session


@router.post(
    "/workouts/sessions/{session_id}/complete",
    response_model=WorkoutCompletionResponse,
)
async def complete_workout_session_endpoint(
    session_id: int,
    request: WorkoutCompletionRequest | None = None,
    background_tasks: BackgroundTasks = BackgroundTasks(),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Complete a workout session, optionally triggering AI analysis.

    With `with_ai_analysis=true`, the retrospective verdict is enqueued as a
    background task and a 202 answer is returned immediately: the verdict lands
    on the session asynchronously and the client picks it up from the history
    card via GET /ai/workout-summary/{workout_id}. Without the flag the session
    is completed synchronously and the caller receives a `WorkoutCompletionResponse`.
    """
    data = request or WorkoutCompletionRequest()
    logger.info(
        "[complete_workout_session_endpoint] session_id=%s user_id=%s "
        "with_ai_analysis=%s duration_seconds=%s",
        session_id, current_user.id, data.with_ai_analysis, data.duration_seconds,
    )
    try:
        session = await complete_workout_session(
            db,
            session_id,
            current_user.id,
            duration_seconds=data.duration_seconds,
        )
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)
        ) from exc
    if not session:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Session not found"
        )

    if data.with_ai_analysis:
        job_id = await enqueue_job(
            db,
            "workout_analysis",
            {
                "session_id": session.id,
                "user_id": current_user.id,
                "notes": data.notes,
                "force": False,
            },
        )
        schedule_job(background_tasks, job_id)
        return WorkoutCompletionResponse(
            session_id=session.id,
            message="Workout completed; AI analysis started.",
        )
    return WorkoutCompletionResponse(
        session_id=session.id,
        message="Workout completed.",
    )


@router.post(
    "/workouts/sessions/{session_id}/cancel", response_model=WorkoutSessionResponse
)
async def cancel_workout_session_endpoint(
    session_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Cancel a workout session"""
    try:
        session = await cancel_workout_session(db, session_id, current_user.id)
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)
        ) from exc
    if not session:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Session not found"
        )
    return session


@router.delete("/workouts/sessions/{session_id}")
async def delete_workout_session_endpoint(
    session_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Delete a workout session"""
    success = await delete_workout_session(db, session_id, current_user.id)
    if not success:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Session not found"
        )
    return {"message": "Session deleted"}


@router.post(
    "/workouts/templates/{template_id}/start",
    response_model=WorkoutSessionResponse,
    status_code=status.HTTP_201_CREATED,
)
async def start_workout_from_template(
    template_id: int,
    request: TemplateStartRequest | None = None,
    background_tasks: BackgroundTasks = BackgroundTasks(),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Start a workout session from a template.

    With `with_ai_plan=true` the AI preview is generated in the background and
    stored on the new session, so the preview endpoint can serve it without a
    model round-trip on the first open.
    """
    data = request or TemplateStartRequest()
    active = await get_active_workout_session(db, current_user.id)
    if active:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="You already have an active workout session. Complete or cancel it first.",
        )
    template = await get_workout_template(db, template_id, current_user.id)
    if not template:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Template not found"
        )

    session_exercises = await build_session_exercises_from_template(
        db, template, current_user.id
    )

    # Create session from template
    session_data = WorkoutSessionCreate(
        template_id=template.id,
        name=template.name,
        exercises=session_exercises,
    )
    try:
        session = await create_workout_session(db, current_user.id, session_data)
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)
        ) from exc
    except IntegrityError:
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Уже есть активная тренировка. Завершите или отмените её сначала.",
        )

    if data.with_ai_plan:
        session.ai_plan_status = AI_PLAN_STATUS_PENDING
        await db.commit()
        job_id = await enqueue_job(
            db, "workout_preview", {"session_id": session.id}
        )
        schedule_job(background_tasks, job_id)

        session = await get_workout_session(db, session.id, current_user.id)
        if session is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND, detail="Session not found"
            )

    return session


@router.get("/workouts/history", response_model=WorkoutHistoryResponse)
async def get_workout_history_endpoint(
    limit: int = Query(50, ge=1, le=100),
    offset: int = Query(0, ge=0),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Get workout history with pagination"""
    sessions, total = await get_workout_history(db, current_user.id, limit, offset)
    return WorkoutHistoryResponse(sessions=sessions, total=total)


@router.get("/workouts/history/stats", response_model=WorkoutHistoryStatsResponse)
async def get_workout_history_stats_endpoint(
    period: str = Query("all", pattern="^(week|month|all)$"),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Get aggregate statistics for workout history period"""
    stats = await get_workout_history_stats(db, current_user.id, period)
    return WorkoutHistoryStatsResponse(**stats)


@router.get("/workouts/statistics")
async def get_workout_statistics_endpoint(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Get workout statistics for current user"""
    return await get_workout_statistics(db, current_user.id)


@router.get("/workouts/tonnage")
async def get_tonnage_endpoint(
    period: str = Query("week", description="Preset window: week, month or all"),
    start_date: str | None = Query(
        None, description="Range start, YYYY-MM-DD (overrides period)"
    ),
    end_date: str | None = Query(
        None, description="Range end, YYYY-MM-DD (overrides period)"
    ),
    muscle_group: str | None = Query(
        None, description="Filter by catalog muscle group"
    ),
    exercise_name: str | None = Query(None, description="Filter by exercise name"),
    template_id: int | None = Query(None, description="Filter by source template"),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Exact tonnage (weight_kg * reps) over completed sets, with a period-over-period delta"""
    # Reject malformed or absurdly wide explicit ranges instead of silently
    # clamping them or overflowing on year 9999.
    parsed_start = parse_iso_datetime(start_date) if start_date else None
    parsed_end = parse_iso_datetime(end_date) if end_date else None
    if start_date and parsed_start is None:
        raise HTTPException(status_code=422, detail="Некорректная start_date")
    if end_date and parsed_end is None:
        raise HTTPException(status_code=422, detail="Некорректная end_date")
    if parsed_start and parsed_start.year > 2100:
        raise HTTPException(status_code=422, detail="start_date вне допустимого диапазона")
    if parsed_end and parsed_end.year > 2100:
        raise HTTPException(status_code=422, detail="end_date вне допустимого диапазона")
    if parsed_start and parsed_end:
        if parsed_end < parsed_start:
            parsed_start, parsed_end = parsed_end, parsed_start
        if (parsed_end - parsed_start).days > MAX_TONNAGE_RANGE_DAYS:
            raise HTTPException(
                status_code=422,
                detail=f"Диапазон не должен превышать {MAX_TONNAGE_RANGE_DAYS} дней",
            )
    return await get_filtered_tonnage(
        db,
        current_user.id,
        period=period,
        start_date=start_date,
        end_date=end_date,
        muscle_group=muscle_group,
        exercise_name=exercise_name,
        template_id=template_id,
    )


@router.get("/workouts/muscle-map", response_model=WorkoutMuscleMapResponse)
async def get_muscle_map_endpoint(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Rolling 7-day muscle stimulus, recovery, regional balance and coverage.

    The MVP has no period query parameters: acute is always the last 7 days,
    baseline the previous 21 days, and recovery is evaluated at the current
    moment.
    """
    return await build_muscle_map(db, current_user.id)


@router.get("/workouts/history/{session_id}")
async def get_workout_history_detail_endpoint(
    session_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Detailed history for a single session: metrics, delta, summary and per-exercise trends"""
    detail = await get_workout_session_detail(db, current_user.id, session_id)
    if not detail:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Session not found"
        )
    return detail


@router.get("/workouts/exercise-progress")
async def get_exercise_progress_endpoint(
    exercise_name: str = Query(..., description="Exercise name to get progress for"),
    catalog_id: Optional[int] = Query(None, gt=0, description="Catalog id for strict exercise matching"),
    limit: int = Query(20, ge=1, le=100, description="Number of sessions to include"),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Get progress data for a specific exercise: 1RM trend, volume, best sets, weekly volume."""
    progress = await get_exercise_progress(
        db, current_user.id, exercise_name, limit_sessions=limit, catalog_id=catalog_id
    )
    if not progress:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Exercise not found in your history"
        )
    return progress


@router.patch("/workouts/sets/{set_id}")
async def update_set_endpoint(
    set_id: int,
    set_data: WorkoutSetUpdate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Update a workout set (complete, update weight/reps, record the measured rest)"""
    logger.info(
        "[update_set_endpoint] set_id=%s user_id=%s payload=%s",
        set_id, current_user.id, set_data.model_dump(exclude_unset=True),
    )
    workout_set = await update_set_completion(
        db,
        set_id,
        current_user.id,
        set_data.is_completed,
        set_data.weight_kg,
        set_data.reps,
        set_data.rpe,
        set_data.rest_time_seconds,
        set_data.duration_seconds,
        set_data.distance_m,
        set_data.incline_percent,
        set_data.resistance_level,
        set_data.calories,
        set_data.avg_heart_rate,
        set_type=set_data.set_type,
    )
    if not workout_set:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Set not found"
        )
    return {
        "message": "Set updated",
        "is_completed": workout_set.is_completed,
        "rest_time_seconds": workout_set.rest_time_seconds,
    }


@router.post("/workouts/sets", response_model=WorkoutSetResponse, status_code=status.HTTP_201_CREATED)
async def create_set_endpoint(
    set_data: CreateSetRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Add a set to an existing session exercise."""
    workout_set = await create_session_set(
        db,
        current_user.id,
        set_data.exercise_id,
        set_data.set_number,
        set_data.weight_kg,
        set_data.reps,
        set_data.rest_seconds,
        set_data.duration_seconds,
        set_data.distance_m,
        set_data.incline_percent,
        set_data.resistance_level,
        set_data.calories,
        set_data.avg_heart_rate,
        set_data.set_type,
        set_data.rpe,
    )
    if not workout_set:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Exercise not found or not in your session",
        )
    return workout_set


@router.delete("/workouts/sets/{set_id}")
async def delete_set_endpoint(
    set_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Delete a workout set."""
    success = await delete_workout_set(db, set_id, current_user.id)
    if not success:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Set not found"
        )
    return {"message": "Set deleted"}


@router.post(
    "/workouts/sessions/{session_id}/exercises",
    response_model=WorkoutSessionResponse,
)
async def add_exercise_to_session_endpoint(
    session_id: int,
    exercise_data: AddExerciseToSessionRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Add an exercise from the catalog to an in-progress session."""
    session = await add_exercise_to_session(
        db,
        current_user.id,
        session_id,
        exercise_data.exercise_id,
        exercise_data.target_sets,
        exercise_data.default_reps,
        exercise_data.default_rest_seconds,
        exercise_data.target_duration_seconds,
        exercise_data.target_distance_m,
        exercise_data.superset_group,
        exercise_data.exercise_type,
    )
    if not session:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Session not found, not active, or exercise not accessible",
        )
    return session


@router.delete(
    "/workouts/sessions/{session_id}/exercises/{exercise_id}",
    response_model=WorkoutSessionResponse,
)
async def delete_session_exercise_endpoint(
    session_id: int,
    exercise_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Delete an exercise (and its sets) from an active workout session."""
    try:
        session = await delete_session_exercise(
            db, current_user.id, session_id, exercise_id
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    if not session:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Session or exercise not found",
        )
    return session


@router.post(
    "/workouts/sessions/{session_id}/exercises/{exercise_id}/replace",
    response_model=WorkoutSessionResponse,
)
async def replace_session_exercise_endpoint(
    session_id: int,
    exercise_id: int,
    request: ReplaceExerciseRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Replace an exercise with another catalog row, keeping completed sets."""
    try:
        session = await replace_session_exercise(
            db,
            current_user.id,
            session_id,
            exercise_id,
            request.catalog_id,
            client_request_id=request.client_request_id,
            exercise_type=request.exercise_type,
        )
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)
        ) from exc
    if not session:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Session or exercise not found"
        )
    return session
