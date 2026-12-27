import logging
from datetime import date, datetime, timedelta

from app.core.config import get_settings
from app.api.deps import get_current_user
from app.db.session import get_db
from app.models import Meal, MealStatus, User
from app.schemas import (
    DailySummaryResponse,
    DayCompleteness,
    DayCompletenessUpdate,
    FoodHabitAttribute,
    FoodHabitItem,
    FoodHabitsResponse,
    HabitInsightResponse,
    InsightReactionRequest,
    MealClarifyRequest,
    MealCreate,
    MealListResponse,
    MealResponse,
    MealUpdate,
    PhotoUploadResponse,
)
from app.services.ai_summary import get_daily_summary, get_or_create_daily_summary
from app.api.v1.limit_errors import raise_limit
from app.services.day_completeness import (
    MARK_COMPLETE,
    get_day_completeness,
    local_today,
    set_day_mark,
)
from app.services.features import (
    FOOD_COMPLETENESS_ENABLED_KEY,
    FOOD_HABITS_ENABLED_KEY,
    FOOD_INSIGHTS_ENABLED_KEY,
    get_feature_flags,
    is_feature_enabled,
)
from app.services.food_clarification import ClarificationError
from app.services.food_habits import (
    HABIT_MIN_EFFECTIVE_SCORE,
    HABIT_TOP_LIMIT,
    clear_food_habits,
    load_food_habits,
)
from app.services.food_insights import (
    estimate_next_insight_date,
    has_active_insight_refresh_job,
    latest_resolved_insight,
    load_insight_history,
    react_to_insight,
    serialize_insight,
    serve_active_insight,
    should_schedule_refresh,
    week_completeness_summary,
)
from app.services.habit_events import record_habit_event
from app.services.limits import (
    can_use_meal_ai,
    lock_user_for_quota,
    reserve_meal_ai,
)
from app.services.job_queue import enqueue_job, schedule_job
from app.services.nutrition import (
    MAX_RANGE_DAYS,
    answer_meal_clarification,
    create_meal,
    delete_meal,
    delete_photo_files,
    get_daily_nutrition_summary,
    get_meal,
    get_meals_for_date,
    get_meals_for_range,
    get_period_nutrition_summary,
    get_user_macro_targets,
    local_day_of,
    meal_needs_retry,
    meal_to_response,
    normalize_tz_offset,
    retry_meal_analysis,
    resolve_eaten_at,
    save_uploaded_photo,
    update_meal,
    utcnow,
)
from fastapi import (
    APIRouter,
    BackgroundTasks,
    Depends,
    File,
    Form,
    HTTPException,
    Query,
    Request,
    Response,
    UploadFile,
    status,
)
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from ._common import (
    AI_USER_LIMIT,
    AI_WINDOW_SECONDS,
    TZ_OFFSET_DESCRIPTION,
    UPLOAD_IP_LIMIT,
    UPLOAD_USER_LIMIT,
    UPLOAD_WINDOW_SECONDS,
    _client_key,
    _enforce_rate_limit,
    _read_limited,
)

router = APIRouter()
logger = logging.getLogger(__name__)
settings = get_settings()

# ===== Nutrition Routes =====
@router.post(
    "/nutrition/photos",
    response_model=PhotoUploadResponse,
    status_code=status.HTTP_201_CREATED,
)
async def upload_meal_photo(
    request: Request = None,
    file: UploadFile = File(...),
    eaten_at: str | None = Form(None),
    notes: str | None = Form(None),
    tz_offset: int | None = Form(None),
    tz: str | None = Form(None),
    meal_type: str | None = Form(None),
    client_request_id: str | None = Form(None, max_length=64),
    background_tasks: BackgroundTasks = BackgroundTasks(),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Upload a meal photo for analysis.

    `eaten_at` is the instant the photo was taken and `tz_offset` the minutes
    behind UTC of the device that took it. The instant alone says when the meal
    happened; the offset says which local day it belongs to, which is what the
    day view and the "already eaten today" balance are built from.

    `client_request_id` makes a retried upload idempotent: after a client
    timeout the same photo may be sent again, and the server returns the meal
    it already created instead of charging the quota twice and duplicating it.
    """
    _enforce_rate_limit(
        f"upload:ip:{_client_key(request)}",
        UPLOAD_IP_LIMIT,
        UPLOAD_WINDOW_SECONDS,
        "Слишком много загрузок фото. Попробуйте позже.",
    )
    _enforce_rate_limit(
        f"upload:user:{current_user.id}",
        UPLOAD_USER_LIMIT,
        UPLOAD_WINDOW_SECONDS,
        "Слишком много загрузок фото. Попробуйте позже.",
    )
    client_request_id = (client_request_id or "").strip()[:64] or None
    if client_request_id:
        existing_result = await db.execute(
            select(Meal).where(
                Meal.user_id == current_user.id,
                Meal.client_request_id == client_request_id,
            )
        )
        existing = existing_result.scalar_one_or_none()
        if existing is not None:
            return PhotoUploadResponse(
                meal_id=existing.id,
                status=existing.status,
                message="Photo uploaded. Analysis started.",
            )

    # Validate file type. HEIC/HEIF (iPhone/Mac) are accepted explicitly:
    # the server decodes and re-encodes them to WebP in save_uploaded_photo.
    # Strip any parameters and normalize casing so `image/jpg` or
    # `image/jpeg; charset=...` from some clients still match.
    allowed_photo_types = {
        "image/jpeg",
        "image/jpg",
        "image/png",
        "image/webp",
        "image/gif",
        "image/heic",
        "image/heif",
    }
    content_type = (file.content_type or "").split(";")[0].strip().lower()
    if content_type not in allowed_photo_types:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="File must be an image (JPEG, PNG, WebP, GIF, HEIC, HEIF)",
        )

    # Daily quota for photo recognition (Free: 5 per UTC day)
    meal_ai_limit = can_use_meal_ai(current_user)
    if not meal_ai_limit.allowed:
        raise_limit(meal_ai_limit)

    # Read file content with a hard byte cap, before it is buffered whole.
    # `_read_limited` raises 413 with the configured max in its detail.
    max_size = settings.MAX_FILE_SIZE_MB * 1024 * 1024
    file_content = await _read_limited(file, max_size, request)

    # The client's offset decides how a naive timestamp is read and which local
    # day the meal is filed under; a client that sends neither keeps UTC.
    tz_offset_minutes = normalize_tz_offset(tz_offset)
    parsed_eaten_at = resolve_eaten_at(eaten_at, tz_offset_minutes)
    if tz:
        logger.info(
            f"[Photos] Meal photo from {tz} (offset {tz_offset_minutes}m), "
            f"stored at {parsed_eaten_at.isoformat()}Z"
        )

    # Save photo using reliable byte-based method
    photo_path, thumbnail_path = await save_uploaded_photo(
        file_content, file.filename or "photo.jpg"
    )

    # Re-check the quota under a row lock. The early check above avoids
    # decoding an oversized file, but two simultaneous uploads can both pass
    # it; only the locked read-modify-write below makes the daily cap exact.
    locked_user = await lock_user_for_quota(db, current_user.id)
    locked_decision = can_use_meal_ai(locked_user or current_user)
    if not locked_decision.allowed:
        await db.rollback()
        delete_photo_files(photo_path, thumbnail_path)
        raise_limit(locked_decision)

    # Re-check idempotency under the user row lock: a concurrent retry with the
    # same client_request_id has either committed while we waited or will see
    # our row after we commit.
    if client_request_id:
        existing_result = await db.execute(
            select(Meal).where(
                Meal.user_id == current_user.id,
                Meal.client_request_id == client_request_id,
            )
        )
        existing = existing_result.scalar_one_or_none()
        if existing is not None:
            await db.rollback()
            delete_photo_files(photo_path, thumbnail_path)
            return PhotoUploadResponse(
                meal_id=existing.id,
                status=existing.status,
                message="Photo uploaded. Analysis started.",
            )

    # The counter and the meal are written by the same commit inside
    # create_meal, so a failure cannot charge a quota without a meal. The
    # reservation is refunded if the background analysis fails.
    reserve_meal_ai(locked_user or current_user)
    meal_data = MealCreate(eaten_at=parsed_eaten_at, notes=notes, meal_type=meal_type)
    try:
        meal = await create_meal(
            db,
            current_user.id,
            meal_data,
            photo_path,
            thumbnail_path,
            ai_quota_reserved=True,
            client_request_id=client_request_id,
            tz_offset_minutes=tz_offset_minutes,
        )
    except IntegrityError:
        # Lost an idempotency race despite the lock (e.g. lock timeout path).
        await db.rollback()
        delete_photo_files(photo_path, thumbnail_path)
        if client_request_id:
            existing_result = await db.execute(
                select(Meal).where(
                    Meal.user_id == current_user.id,
                    Meal.client_request_id == client_request_id,
                )
            )
            existing = existing_result.scalar_one_or_none()
            if existing is not None:
                return PhotoUploadResponse(
                    meal_id=existing.id,
                    status=existing.status,
                    message="Photo uploaded. Analysis started.",
                )
        raise

    # Trigger durable vision analysis (job row survives a process restart).
    job_id = await enqueue_job(
        db,
        "meal_photo",
        {
            "meal_id": meal.id,
            "tz_offset_minutes": tz_offset_minutes,
            "meal_type": meal_type,
        },
    )
    schedule_job(background_tasks, job_id)

    return PhotoUploadResponse(
        meal_id=meal.id,
        status=meal.status,
        message="Photo uploaded. Analysis started.",
    )


@router.get("/nutrition/logs", response_model=MealListResponse)
async def get_nutrition_logs(
    date: str | None = Query(None, description="Date in YYYY-MM-DD format"),
    tz_offset: int | None = Query(None, description=TZ_OFFSET_DESCRIPTION),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Get meals for a specific date"""
    offset = normalize_tz_offset(tz_offset)
    return await get_meals_for_date(
        db, current_user.id, _parse_target_date(date, offset), offset
    )


@router.get("/nutrition/meals", response_model=MealListResponse)
async def get_nutrition_meals_range(
    start_date: str | None = Query(None, description="Range start, YYYY-MM-DD"),
    end_date: str | None = Query(None, description="Range end, YYYY-MM-DD"),
    tz_offset: int | None = Query(None, description=TZ_OFFSET_DESCRIPTION),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Get meals with their totals for an arbitrary inclusive date range"""
    offset = normalize_tz_offset(tz_offset)
    start = _parse_target_date(start_date, offset)
    end = _parse_target_date(end_date, offset)
    if end < start:
        start, end = end, start
    if (end - start).days + 1 > MAX_RANGE_DAYS:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=f"Диапазон не должен превышать {MAX_RANGE_DAYS} дней",
        )
    return await get_meals_for_range(db, current_user.id, start, end, offset)


@router.get("/nutrition/summary")
async def get_nutrition_summary(
    date: str | None = Query(None, description="Date in YYYY-MM-DD format"),
    tz_offset: int | None = Query(None, description=TZ_OFFSET_DESCRIPTION),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Get aggregated nutrition summary for a date"""
    offset = normalize_tz_offset(tz_offset)
    return await get_daily_nutrition_summary(
        db, current_user.id, _parse_target_date(date, offset), offset
    )


@router.get("/nutrition/daily-summary", response_model=DailySummaryResponse)
async def get_nutrition_daily_summary(
    date: str | None = Query(None, description="Date in YYYY-MM-DD format"),
    tz_offset: int | None = Query(None, description=TZ_OFFSET_DESCRIPTION),
    force: bool = Query(
        False, description="Regenerate the recap even when one is already stored"
    ),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """AI recap of one day, generated on demand when it is missing.

    A finished day with no stored recap is written on the first request for it,
    so the card is never a second visit away from being there. Today is not
    generated - the day is still being eaten - and neither is a day without
    analysed meals; both answer with `available: false` and a reason the card
    renders, never with an error. `force=true` re-reads a finished day and
    rewrites its stored recap in place (the manual trigger on the card); a
    forced run that fails keeps the last known recap.

    Reading a recap that is already stored spends no AI, so it does not spend
    the shared hourly AI budget either: browsing the day history used to trip
    the limiter after twenty taps, and the card vanished even though its answer
    was on disk. The limiter now guards only requests that can actually start a
    generation - a forced run, or a finished day with no stored recap yet.
    """
    offset = normalize_tz_offset(tz_offset)
    target_date = _parse_target_date(date, offset)
    stored = await get_daily_summary(db, current_user.id, target_date)
    if force or stored is None:
        _enforce_rate_limit(
            f"ai:user:{current_user.id}",
            AI_USER_LIMIT,
            AI_WINDOW_SECONDS,
            "Слишком много запросов ИИ-итога. Попробуйте позже.",
        )
    payload = await get_or_create_daily_summary(
        db, current_user, target_date, offset, force=force
    )
    return payload


@router.post(
    "/nutrition/daily-summary/regenerate",
    response_model=DailySummaryResponse,
)
async def regenerate_nutrition_daily_summary(
    date: str | None = Query(None, description="Date in YYYY-MM-DD format"),
    tz_offset: int | None = Query(None, description=TZ_OFFSET_DESCRIPTION),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Explicitly (re)generate a day's AI recap.

    Regeneration spends AI and writes a row, so it is a POST instead of a GET
    side effect; the legacy `GET ?force=true` form is kept for older clients.
    """
    offset = normalize_tz_offset(tz_offset)
    target_date = _parse_target_date(date, offset)
    _enforce_rate_limit(
        f"ai:user:{current_user.id}",
        AI_USER_LIMIT,
        AI_WINDOW_SECONDS,
        "Слишком много запросов ИИ-итога. Попробуйте позже.",
    )
    return await get_or_create_daily_summary(
        db, current_user, target_date, offset, force=True
    )


def _parse_target_date(date: str | None, tz_offset_minutes: int = 0) -> date:
    """Parse an optional YYYY-MM-DD query param, falling back to today.

    The fallback is today *on the client's clock*: the device is the only thing
    that knows where its own midnight is, so a request without a date returns
    the user's day rather than the server's. An explicitly supplied but
    malformed date is rejected with 422 instead of silently showing today.
    """
    if date:
        try:
            return datetime.fromisoformat(date).date()
        except ValueError:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="Некорректная дата. Ожидается формат YYYY-MM-DD",
            )
    return (utcnow() - timedelta(minutes=tz_offset_minutes)).date()


@router.get("/nutrition/week")
async def get_nutrition_week(
    date: str | None = Query(None, description="Any date within the week, YYYY-MM-DD"),
    tz_offset: int | None = Query(None, description=TZ_OFFSET_DESCRIPTION),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Get weekly nutrition totals and per-day averages (week starts on Monday)"""
    offset = normalize_tz_offset(tz_offset)
    return await get_period_nutrition_summary(
        db,
        current_user.id,
        _parse_target_date(date, offset),
        "week",
        tz_offset_minutes=offset,
    )


@router.get("/nutrition/month")
async def get_nutrition_month(
    date: str | None = Query(None, description="Any date within the month, YYYY-MM-DD"),
    tz_offset: int | None = Query(None, description=TZ_OFFSET_DESCRIPTION),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Get monthly nutrition totals and per-day averages"""
    offset = normalize_tz_offset(tz_offset)
    return await get_period_nutrition_summary(
        db,
        current_user.id,
        _parse_target_date(date, offset),
        "month",
        tz_offset_minutes=offset,
    )


@router.get("/nutrition/range")
async def get_nutrition_range(
    start_date: str | None = Query(None, description="Range start, YYYY-MM-DD"),
    end_date: str | None = Query(None, description="Range end, YYYY-MM-DD"),
    tz_offset: int | None = Query(None, description=TZ_OFFSET_DESCRIPTION),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Get totals and per-day averages for an arbitrary inclusive date range"""
    offset = normalize_tz_offset(tz_offset)
    start = _parse_target_date(start_date, offset)
    end = _parse_target_date(end_date, offset)
    if end < start:
        start, end = end, start
    if (end - start).days + 1 > MAX_RANGE_DAYS:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=f"Диапазон не должен превышать {MAX_RANGE_DAYS} дней",
        )
    return await get_period_nutrition_summary(
        db,
        current_user.id,
        start,
        "custom",
        start_date=start,
        end_date=end,
        tz_offset_minutes=offset,
    )


@router.get("/nutrition/meals/{meal_id}", response_model=MealResponse)
async def get_meal_endpoint(
    meal_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Get a single meal by id.

    The frontend polls this while a photo analysis runs in the
    background: `status` - plus the macros and verdict once they land -
    is what tells the loading overlay the analysis is finished.
    """
    meal = await get_meal(db, meal_id, current_user.id)
    if not meal:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Meal not found"
        )
    return meal_to_response(meal)


@router.patch("/nutrition/meals/{meal_id}", response_model=MealResponse)
async def update_meal_endpoint(
    meal_id: int,
    meal_data: MealUpdate,
    tz_offset: int | None = Query(None, description=TZ_OFFSET_DESCRIPTION),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Update meal details (manual edit after analysis)"""
    offset = normalize_tz_offset(tz_offset)
    meal = await update_meal(
        db, meal_id, current_user.id, meal_data, tz_offset_minutes=offset
    )
    if not meal:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Meal not found"
        )
    # `meal_to_response` parses the JSON-encoded `tags` column into a list so the
    # MealResponse schema (which expects List[str]) validates instead of 500-ing.
    return meal_to_response(meal)


@router.delete("/nutrition/meals/{meal_id}")
async def delete_meal_endpoint(
    meal_id: int,
    tz_offset: int | None = Query(None, description=TZ_OFFSET_DESCRIPTION),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Delete a meal"""
    offset = normalize_tz_offset(tz_offset)
    success = await delete_meal(
        db, meal_id, current_user.id, tz_offset_minutes=offset
    )
    if not success:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Meal not found"
        )
    return {"message": "Meal deleted"}


@router.post("/nutrition/meals/{meal_id}/retry-analysis", response_model=MealResponse)
async def retry_meal_analysis_endpoint(
    meal_id: int,
    background_tasks: BackgroundTasks,
    tz_offset: int | None = Query(None, description=TZ_OFFSET_DESCRIPTION),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Reset a failed or stuck meal to PENDING and re-run the photo analysis task.

    Only meals that still have their photo on disk can be retried: without the
    source image the vision cascade has nothing to process.
    """
    existing = await get_meal(db, meal_id, current_user.id)
    if not existing:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Meal not found",
        )

    if existing.status == MealStatus.COMPLETED:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Meal analysis is already complete",
        )

    # A task that is still running must not be started a second time: that
    # would double the model call and let two workers race over the same row.
    # Answer with the current state and let the client keep polling.
    if not meal_needs_retry(existing):
        return meal_to_response(existing)

    # Any real retry is another model call, so it spends the same daily quota
    # as the original upload - including a stuck pending/processing analysis.
    # The row lock makes the check-and-consume atomic against another retry or
    # upload for the same user.
    locked_user = await lock_user_for_quota(db, current_user.id)
    meal_ai_limit = can_use_meal_ai(locked_user or current_user)
    if not meal_ai_limit.allowed:
        await db.rollback()
        raise_limit(meal_ai_limit)

    reserve_meal_ai(locked_user or current_user)
    meal = await retry_meal_analysis(
        db, meal_id, current_user.id, ai_quota_reserved=True
    )
    if not meal:
        # The retry refused (missing photo), so the quota increment above must
        # not survive.
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Meal not found or cannot be retried",
        )

    # Re-queue the background analysis. The meal was reset to PENDING in the
    # service call above, so the task picks up from the initial processing step.
    # Keep the client's timezone offset: without it a retried late-evening meal
    # would be evaluated against a UTC day balance.
    retry_tz_offset = normalize_tz_offset(tz_offset)
    job_id = await enqueue_job(
        db,
        "meal_photo",
        {"meal_id": meal.id, "tz_offset_minutes": retry_tz_offset},
    )
    schedule_job(background_tasks, job_id)
    return meal_to_response(meal)


@router.post("/nutrition/meals/{meal_id}/clarification", response_model=MealResponse)
async def clarify_meal_endpoint(
    meal_id: int,
    payload: MealClarifyRequest,
    background_tasks: BackgroundTasks,
    tz_offset: int | None = Query(None, description=TZ_OFFSET_DESCRIPTION),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Answer the meal's clarifying question.

    A concrete answer that differs from the assumed option moves the meal to
    ``refining`` and queues the fail-soft second pass. The assumed option,
    "Не знаю" or a repeated tap resolve/return without any extra model call -
    the clarification is part of the same meal generation, so it never spends
    the daily photo quota or increments ``total_ai_requests``.
    """
    _enforce_rate_limit(
        f"ai:user:{current_user.id}",
        AI_USER_LIMIT,
        AI_WINDOW_SECONDS,
        "Слишком много запросов ИИ. Попробуйте позже.",
    )
    try:
        meal, token, answer, state = await answer_meal_clarification(
            db,
            meal_id,
            current_user.id,
            payload.option_id,
            payload.text,
        )
    except ClarificationError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.detail)

    tz_offset_minutes = normalize_tz_offset(tz_offset)
    local_date = (
        local_day_of(meal.eaten_at, tz_offset_minutes)
        if meal.eaten_at is not None
        else None
    )
    is_unknown = bool(answer.get("is_unknown"))
    await record_habit_event(
        db,
        current_user.id,
        "clarification_skipped" if is_unknown else "clarification_answered",
        meal_id=meal.id,
        local_date=local_date,
        payload=(
            {"via": "unknown"}
            if is_unknown
            else {
                "option_id": answer.get("option_id"),
                "is_assumed": bool(answer.get("is_assumed")),
            }
        ),
    )
    await db.commit()

    if token:
        job_id = await enqueue_job(
            db,
            "meal_photo",
            {
                "meal_id": meal.id,
                "tz_offset_minutes": tz_offset_minutes,
                "meal_type": meal.meal_type,
                "refine": True,
                "token": token,
            },
        )
        schedule_job(background_tasks, job_id)

    await db.refresh(meal)
    return meal_to_response(meal)


@router.post("/nutrition/days/{day}/completeness", response_model=DayCompleteness)
async def set_day_completeness_endpoint(
    day: str,
    payload: DayCompletenessUpdate,
    tz_offset: int | None = Query(None, description=TZ_OFFSET_DESCRIPTION),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """User's verdict on a day that looked incompletely logged.

    ``complete_confirmed`` ("всё так и было") returns the day to statistics;
    ``partial_confirmed`` ("не всё записал") keeps it excluded from averages
    and patterns. Today and future dates cannot be marked.
    """
    if not await is_feature_enabled(db, FOOD_COMPLETENESS_ENABLED_KEY):
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Day completeness is disabled",
        )
    try:
        target_day = datetime.fromisoformat(day).date()
    except ValueError:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Некорректная дата. Ожидается формат YYYY-MM-DD",
        )
    tz_offset_minutes = normalize_tz_offset(tz_offset)
    today = local_today(tz_offset_minutes)
    if target_day >= today:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Отметить можно только завершившийся день",
        )
    await set_day_mark(db, current_user.id, target_day, payload.status)
    await record_habit_event(
        db,
        current_user.id,
        "day_marked_complete" if payload.status == MARK_COMPLETE else "day_marked_partial",
        local_date=target_day,
        payload={"status": payload.status},
    )
    await db.commit()
    targets = await get_user_macro_targets(db, current_user.id)
    entry = await get_day_completeness(
        db,
        current_user.id,
        target_day,
        tz_offset_minutes,
        targets=targets,
        record_events=False,
    )
    return DayCompleteness(**entry)


@router.get("/nutrition/habits", response_model=FoodHabitsResponse)
async def get_nutrition_habits(
    background_tasks: BackgroundTasks,
    response: Response,
    tz_offset: int | None = Query(None, description=TZ_OFFSET_DESCRIPTION),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Compact habit profile, active insight and last week's completeness."""
    response.headers["Cache-Control"] = "no-store"
    flags = await get_feature_flags(db)
    if not flags.get(FOOD_HABITS_ENABLED_KEY):
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Habits are disabled"
        )
    habits = await load_food_habits(
        db,
        current_user.id,
        min_score=HABIT_MIN_EFFECTIVE_SCORE,
        limit=HABIT_TOP_LIMIT,
    )
    items: list[FoodHabitItem] = []
    for habit in habits:
        attributes = [
            FoodHabitAttribute(
                key=attribute["key"],
                label=attribute["label"],
                value=attribute["value"],
                confirmations=attribute["confirmations"],
                last_confirmed_at=attribute.get("last_confirmed_at"),
                source=attribute.get("source"),
            )
            for attribute in habit.get("attributes") or []
            if attribute.get("active", True)
        ]
        items.append(
            FoodHabitItem(
                dish_key=habit["dish_key"],
                display_name=habit["display_name"],
                seen_count=habit["seen_count"],
                effective_score=habit["effective_score"],
                last_seen_at=habit.get("last_seen_at"),
                attributes=attributes,
                typical=habit.get("typical") or {},
            )
        )

    tz_offset_minutes = normalize_tz_offset(tz_offset)
    today = local_today(tz_offset_minutes)
    active_insight = None
    last_insight = None
    next_insight_at = None
    refresh_scheduled = False
    if flags.get(FOOD_INSIGHTS_ENABLED_KEY):
        insight = await serve_active_insight(db, current_user.id)
        if insight is not None:
            active_insight = HabitInsightResponse(**serialize_insight(insight))
        else:
            history = await load_insight_history(db, current_user.id)
            resolved = latest_resolved_insight(history)
            if resolved is not None:
                last_insight = HabitInsightResponse(**serialize_insight(resolved))
            if history:
                next_insight_at = estimate_next_insight_date(
                    history, tz_offset_minutes=tz_offset_minutes
                )
            if await has_active_insight_refresh_job(db, current_user.id):
                refresh_scheduled = True
            elif await should_schedule_refresh(
                db,
                current_user.id,
                today=today,
                tz_offset_minutes=tz_offset_minutes,
            ):
                job_id = await enqueue_job(
                    db,
                    "habit_insights_refresh",
                    {"user_id": current_user.id, "tz_offset_minutes": tz_offset_minutes},
                )
                schedule_job(background_tasks, job_id)
                refresh_scheduled = True

    completeness_week = None
    if flags.get(FOOD_COMPLETENESS_ENABLED_KEY):
        completeness_week = await week_completeness_summary(
            db,
            current_user.id,
            today=today,
            tz_offset_minutes=tz_offset_minutes,
        )

    return FoodHabitsResponse(
        enabled=True,
        habits=items,
        active_insight=active_insight,
        last_insight=last_insight,
        next_insight_at=next_insight_at,
        refresh_scheduled=refresh_scheduled,
        completeness_week=completeness_week,
    )


@router.delete("/nutrition/habits")
async def delete_nutrition_habits(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Let the user erase what the habit profile remembers about them."""
    if not await is_feature_enabled(db, FOOD_HABITS_ENABLED_KEY):
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Habits are disabled"
        )
    removed = await clear_food_habits(db, current_user.id)
    return {"deleted": removed}


@router.post("/nutrition/insights/{insight_id}/reaction", response_model=HabitInsightResponse)
async def react_to_insight_endpoint(
    insight_id: int,
    payload: InsightReactionRequest,
    response: Response,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Store acted / dismissed / snoozed and apply the pattern cooldown."""
    response.headers["Cache-Control"] = "no-store"
    if not await is_feature_enabled(db, FOOD_INSIGHTS_ENABLED_KEY):
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Insights are disabled"
        )
    try:
        insight = await react_to_insight(
            db, current_user.id, insight_id, payload.reaction
        )
    except LookupError:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Insight not found"
        )
    except ValueError:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Уточнение уже обработано",
        )
    return HabitInsightResponse(**serialize_insight(insight))
