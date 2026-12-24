import json
import logging
from datetime import date

from app.api.deps import get_current_user
from app.db.session import get_db
from app.models import User
from app.schemas import (
    AIWorkoutPreviewRequest,
    AIWorkoutPreviewResponse,
    AIWorkoutSummaryRequest,
    AIWorkoutSummaryResponse,
)
from app.schemas.ai_synergy import (
    AISynergyReadinessResponse,
    AISynergyRequest,
    AISynergyResponse,
    AISynergySavedResponse,
    SynergyCheckinRequest,
    SynergyCheckinResponse,
)
from app.services.ai_synergy_service import (
    SynergyNotReady,
    _get_latest_synergy,
    _normalise_finding,
    _resolve_period_type,
    readiness_conflict_detail as _readiness_conflict_detail,
)
from app.services.synergy_events import event_to_dict, record_checkin
from app.services.synergy_readiness import (
    build_period_window,
    compute_synergy_readiness,
)
from app.services.ai_workout_service import (
    AI_PLAN_STATUS_PENDING,
    _get_ai_preview_lock,
    _release_ai_preview_lock,
    analyze_workout_session,
    build_workout_preview,
    get_workout_analysis,
    load_stored_ai_plan,
    wait_for_stored_ai_plan,
)
from app.api.v1.limit_errors import raise_limit
from app.services.limits import (
    can_use_combined_ai,
)
from app.services.nutrition import (
    normalize_tz_offset,
)
from app.services.workout import (
    get_workout_session,
    get_workout_template,
)
from fastapi import (
    APIRouter,
    Depends,
    HTTPException,
    Query,
    status,
)
from sqlalchemy.ext.asyncio import AsyncSession

from ._common import (
    AI_USER_LIMIT,
    AI_WINDOW_SECONDS,
    TZ_OFFSET_DESCRIPTION,
    _enforce_rate_limit,
)

router = APIRouter()
logger = logging.getLogger(__name__)

# ===== AI Workout Coach Routes =====
# The coach answers at the two ends of a session: a plan before the first set, a
# verdict after the last one. Both degrade to an empty state with a reason rather
# than failing the request - the workout is what the user came for, and neither
# the model nor the tier may take it away. That also keeps a quota answer out of
# HTTP 403, which the client treats as a reason to drop the session.
@router.post("/ai/workout-preview", response_model=AIWorkoutPreviewResponse)
async def ai_workout_preview(
    request: AIWorkoutPreviewRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Recommended weights, reps and focus notes for the session about to start.

    Answers for a saved template (`template_id`) or for a plain list of exercise
    names, so a session assembled from the catalog can be planned too. Nothing is
    stored and no quota is spent: the plan belongs to the workout in progress,
    and the weekly allowance is for the retrospective analysis. A model failure
    answers `available: false` with a reason and the user starts the workout
    without the coach.

    When a plan was already generated and stored for a session (started with
    `with_ai_plan`), it is read from the database instead of recomputing it, so
    the preview survives across page loads while the workout is in progress.
    """
    _enforce_rate_limit(
        f"ai:user:{current_user.id}",
        AI_USER_LIMIT,
        AI_WINDOW_SECONDS,
        "Слишком много запросов ИИ-плана. Попробуйте позже.",
    )
    template = None
    if request.template_id is not None:
        template = await get_workout_template(db, request.template_id, current_user.id)
        if template is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND, detail="Template not found"
            )

    session = None
    if request.session_id is not None:
        session = await get_workout_session(db, request.session_id, current_user.id)
        stored = load_stored_ai_plan(session) if session is not None else None
        if stored is not None:
            return stored

        # The session was started with `with_ai_plan`, so a background task is
        # generating the plan right now. Wait for it instead of starting a second
        # generation: two callers 31 ms apart used to both call the model.
        if session is not None and getattr(session, "ai_plan_status", None) == AI_PLAN_STATUS_PENDING:
            stored = await wait_for_stored_ai_plan(db, request.session_id, current_user.id)
            if stored is not None:
                return stored

    # No stored plan and no background task that will produce one soon: generate
    # on demand. The lock keeps two concurrent callers from both doing it.
    if request.session_id is not None:
        lock = _get_ai_preview_lock(request.session_id)
        try:
            async with lock:
                # Re-check under the lock: the background task may have landed
                # while we waited for it, or a sibling caller may have just
                # stored a plan.
                session = await get_workout_session(db, request.session_id, current_user.id)
                if session is not None:
                    stored = load_stored_ai_plan(session)
                    if stored is not None:
                        return stored
                return await build_workout_preview(
                    db,
                    current_user,
                    template=template,
                    exercises=request.exercises,
                    goal=request.goal,
                    name=request.name,
                    reduce=request.reduce,
                )
        finally:
            # Drop the per-session lock so the registry does not grow forever.
            _release_ai_preview_lock(request.session_id)

    return await build_workout_preview(
        db,
        current_user,
        template=template,
        exercises=request.exercises,
        goal=request.goal,
        name=request.name,
        reduce=request.reduce,
    )


@router.post(
    "/ai/workout-summary/{workout_id}", response_model=AIWorkoutSummaryResponse
)
async def ai_workout_summary(
    workout_id: int,
    request: AIWorkoutSummaryRequest | None = None,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Analyse a finished or historical workout and store the verdict on it.

    `notes` is what the model cannot see on its own (a sore shoulder, a rushed
    session), and `force=true` rewrites a verdict that is already stored - the
    re-analyze button on the history card, which on the Free tier spends the same
    weekly allowance as a first analysis.

    A session that was never analysed, a spent quota and a failed generation all
    answer `available: false` with a reason, and a failed re-analysis keeps the
    verdict that was already stored.
    """
    _enforce_rate_limit(
        f"ai:user:{current_user.id}",
        AI_USER_LIMIT,
        AI_WINDOW_SECONDS,
        "Слишком много запросов ИИ-анализа. Попробуйте позже.",
    )
    data = request or AIWorkoutSummaryRequest()
    session = await get_workout_session(db, workout_id, current_user.id)
    if not session:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Session not found"
        )

    # The Free/PRO gate lives in `can_run_workout_ai`, which the analyzer calls
    # itself: Free users get one verdict per week, PRO is unlimited, and a spent
    # quota comes back as an empty card with a reason rather than a 403.
    return await analyze_workout_session(
        db,
        current_user,
        session,
        notes=data.notes,
        force=data.force,
    )


@router.get("/ai/workout-summary/{workout_id}", response_model=AIWorkoutSummaryResponse)
async def ai_workout_summary_read(
    workout_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Read the stored verdict of a workout, or the reason there is none.

    Never asks the model: re-opening a session in the history costs no quota, and
    a session that was never analysed is an empty card rather than a silent spend.
    """
    session = await get_workout_session(db, workout_id, current_user.id)
    if not session:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Session not found"
        )

    return await get_workout_analysis(db, current_user, session)

# ===== AI Synergy Routes =====
@router.get("/ai/synergy/readiness", response_model=AISynergyReadinessResponse)
async def ai_synergy_readiness(
    period_days: int | None = Query(None, description="7, 14 или 30 дней"),
    start_date: date | None = Query(None),
    end_date: date | None = Query(None),
    tz_offset: int | None = Query(None, description=TZ_OFFSET_DESCRIPTION),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    synergy_gate = can_use_combined_ai(current_user)
    if not synergy_gate.allowed:
        raise_limit(synergy_gate)

    try:
        window = build_period_window(
            period_days=period_days if period_days is not None else 7,
            start_date=start_date,
            end_date=end_date,
            tz_offset_minutes=normalize_tz_offset(tz_offset),
        )
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc)
        )

    readiness = await compute_synergy_readiness(db, current_user, window=window)
    return AISynergyReadinessResponse.model_validate(readiness.to_response_dict())


@router.post("/ai/synergy/checkin", response_model=SynergyCheckinResponse)
async def ai_synergy_checkin(
    request: SynergyCheckinRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    synergy_gate = can_use_combined_ai(current_user)
    if not synergy_gate.allowed:
        raise_limit(synergy_gate)

    tz = normalize_tz_offset(request.tz_offset)
    try:
        event, snoozed_until = await record_checkin(
            db,
            current_user,
            kind=request.kind,
            start_date=request.start_date,
            end_date=request.end_date,
            note=request.note,
            period_days=request.period_days,
            tz_offset_minutes=tz,
        )
        await db.commit()
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc)
        )
    return SynergyCheckinResponse(
        ok=True,
        event=event_to_dict(event),
        snoozed_until=snoozed_until,
    )


@router.post("/ai/synergy", response_model=AISynergyResponse)
async def ai_synergy(
    request: AISynergyRequest,
    tz_offset: int | None = Query(None, description=TZ_OFFSET_DESCRIPTION),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    from app.services.ai_synergy_service import run_ai_synergy

    _enforce_rate_limit(
        f"ai:user:{current_user.id}",
        AI_USER_LIMIT,
        AI_WINDOW_SECONDS,
        "Слишком много запросов ИИ-синергии. Попробуйте позже.",
    )
    synergy_gate = can_use_combined_ai(current_user)
    if not synergy_gate.allowed:
        raise_limit(synergy_gate)

    tz_offset_minutes = normalize_tz_offset(tz_offset)
    try:
        window = build_period_window(
            period_days=request.period_days if request.period_days is not None else 7,
            start_date=request.start_date,
            end_date=request.end_date,
            tz_offset_minutes=tz_offset_minutes,
        )
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc)
        )

    readiness = await compute_synergy_readiness(db, current_user, window=window)
    if readiness.status != "ready":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=_readiness_conflict_detail(readiness),
        )

    try:
        result = await run_ai_synergy(
            db=db,
            user=current_user,
            avg_sleep_hours=request.avg_sleep_hours,
            period_days=window.days,
            start_date=request.start_date,
            end_date=request.end_date,
            tz_offset_minutes=tz_offset_minutes,
            force=request.force,
            window=window,
            readiness=readiness,
        )
        return result
    except SynergyNotReady as exc:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=exc.detail(),
        )
    except ValueError as e:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(e),
        )
    except Exception as e:
        logger.exception(f"AI synergy endpoint failed: {e}")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Не удалось выполнить анализ синергии",
        )


@router.get("/ai/synergy", response_model=AISynergySavedResponse)
async def get_ai_synergy(
    period_type: str | None = Query(
        None, description="Тип периода: week, month, custom"
    ),
    period_days: int | None = Query(None, description="7, 14 или 30 дней"),
    start_date: date | None = Query(None),
    end_date: date | None = Query(None),
    tz_offset: int | None = Query(None, description=TZ_OFFSET_DESCRIPTION),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Fetch the most recent saved synergy report for the user."""
    synergy_gate = can_use_combined_ai(current_user)
    if not synergy_gate.allowed:
        raise_limit(synergy_gate)

    try:
        lookup_period_days: int | None = None
        lookup_start: date | None = start_date
        lookup_end: date | None = end_date
        resolved_type = period_type or "week"
        if start_date is not None or end_date is not None:
            if start_date is None or end_date is None:
                raise HTTPException(
                    status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                    detail="Укажите обе даты диапазона",
                )
            window = build_period_window(
                start_date=start_date,
                end_date=end_date,
                tz_offset_minutes=normalize_tz_offset(tz_offset),
            )
            lookup_period_days = window.days
            lookup_start = window.start_date
            lookup_end = window.end_date
            resolved_type = "custom"
        elif period_days is not None:
            window = build_period_window(
                period_days=period_days,
                tz_offset_minutes=normalize_tz_offset(tz_offset),
            )
            lookup_period_days = window.days
            resolved_type = _resolve_period_type(window.days, None, None)
        else:
            lookup_period_days = None
            if period_type == "custom":
                pass
            elif period_type == "week":
                # Legacy clients did not send period_days; keep the old bucket
                # semantics for compatibility.
                lookup_period_days = None

        latest = await _get_latest_synergy(
            db,
            current_user.id,
            resolved_type,
            period_days=lookup_period_days,
            start_date=lookup_start,
            end_date=lookup_end,
        )
        if latest is None or not latest.payload_json:
            return AISynergySavedResponse(
                available=False,
                reason="Ещё не запускался анализ ИИ-Синергии за этот период",
            )

        payload = json.loads(latest.payload_json)
        verdict = payload.get("verdict") if isinstance(payload, dict) else None
        if verdict and isinstance(verdict, dict) and latest.ai_persona:
            verdict["ai_persona"] = latest.ai_persona
            for findings_field in ("key_findings", "growth_points", "risk_factors"):
                raw = verdict.get(findings_field)
                if isinstance(raw, list):
                    verdict[findings_field] = [_normalise_finding(f) for f in raw]
        payload_dict = payload if isinstance(payload, dict) else {}
        saved_report_level = payload_dict.get("report_level")
        if saved_report_level not in ("full", "preliminary"):
            saved_report_level = "full"
        return AISynergySavedResponse(
            available=True,
            analyzed_at=latest.created_at,
            period_days=payload_dict.get("period_days") or latest.period_days,
            period_type=latest.period_type,
            start_date=latest.start_date,
            end_date=latest.end_date,
            metrics_snapshot=payload_dict.get("metrics_snapshot"),
            verdict=verdict,
            readiness=(
                latest.readiness
                if latest.readiness is not None
                else payload_dict.get("readiness")
            ),
            confidence=(
                latest.confidence
                if latest.confidence is not None
                else payload_dict.get("confidence")
            ),
            report_level=saved_report_level,
            data_quality=payload_dict.get("data_quality"),
            weight=payload_dict.get("weight"),
            daily_summaries=payload_dict.get("daily_summaries") or [],
            workout_summaries=payload_dict.get("workout_summaries") or [],
            summaries_used=payload_dict.get("summaries_used") or {},
        )
    except HTTPException:
        raise
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc)
        )
    except Exception as e:
        logger.exception(f"Failed to fetch saved synergy: {e}")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Не удалось загрузить сохранённый анализ синергии",
        )
