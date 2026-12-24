import logging
from datetime import date, datetime, timedelta

from app.core.config import get_settings
from app.api.deps import get_current_user
from app.db.session import get_db
from app.models import Meal, MealStatus, User
from app.schemas import (
    DailySummaryResponse,
    MealCreate,
    MealListResponse,
    MealResponse,
    MealUpdate,
    PhotoUploadResponse,
)
from app.services.ai_summary import get_daily_summary, get_or_create_daily_summary
from app.api.v1.limit_errors import raise_limit
from app.services.limits import (
    can_use_meal_ai,
    lock_user_for_quota,
    reserve_meal_ai,
)
from app.services.job_queue import enqueue_job, schedule_job
from app.services.nutrition import (
    MAX_RANGE_DAYS,
    create_meal,
    delete_meal,
    delete_photo_files,
    get_daily_nutrition_summary,
    get_meal,
    get_meals_for_date,
    get_meals_for_range,
    get_period_nutrition_summary,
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
    meal_data = MealCreate(eaten_at=parsed_eaten_at, notes=notes)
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
