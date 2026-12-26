import hashlib
import json
import os
import io
import uuid
import base64
import asyncio
import logging
import time
from datetime import datetime, date, timedelta, timezone
from typing import Any, Optional, List
from fastapi import HTTPException, status
from fastapi.concurrency import run_in_threadpool
from PIL import Image, UnidentifiedImageError
from sqlalchemy import case, delete, select, func, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import (
    DailySummary,
    Meal,
    MealStatus,
    User,
)
from app.prompts.common import user_ai_style
from app.schemas import (
    DayCompleteness,
    MealClarification,
    MealCreate,
    MealListResponse,
    MealResponse,
    MealUpdate,
)
from app.core.config import get_settings
from app.core.timeutils import as_utc, utcnow
from app.db.session import async_session_maker
from app.services.ai_vision import (
    analyze_meal_photo,
    compute_photo_focus_css,
    normalize_persona,
)
from app.services.day_completeness import (
    STATUS_PARTIAL_CONFIRMED,
    EXCLUDED_FROM_STATS,
    get_day_completeness,
    load_completeness_for_range,
)
from app.services.error_log import record_error_best_effort
from app.services.features import (
    FOOD_CLARIFICATION_ENABLED_KEY,
    FOOD_COMPLETENESS_ENABLED_KEY,
    FOOD_HABITS_ENABLED_KEY,
    is_feature_enabled,
)
from app.services.food_clarification import (
    ClarificationError,
    build_refine_context,
    public_clarification,
    question_for_prompt,
    select_clarification_answer,
    snapshot_analysis,
)
from app.services.food_habits import (
    HABIT_MIN_EFFECTIVE_SCORE,
    HABIT_TOP_LIMIT,
    build_habit_prompt_block,
    effective_score,
    load_food_habits,
    load_habit_profiles_map,
    normalize_dish_key,
    record_confirmed_attributes,
    record_meal_habit,
    record_manual_edit,
    sanitize_attributes,
)
from app.services.habit_events import record_habit_event
from app.services.limits import claim_meal_ai_reservation
from app.services.nutrition_targets import reference_targets_for_user

settings = get_settings()

logger = logging.getLogger(__name__)

MONTH_LABELS = ["янв", "фев", "мар", "апр", "мая", "июн", "июл", "авг", "сен", "окт", "ноя", "дек"]

# Upper bound for an explicit range so one request can never ask for an
# unbounded daily series.
MAX_RANGE_DAYS = 366

# Wall-clock budget for one photo analysis. ai_vision bounds every individual
# model call; this bounds the cascade as a whole so a meal always reaches a
# terminal status (COMPLETED or FAILED) and the frontend poll loop always ends.
AI_TASK_TIMEOUT = 90.0

# A meal can only still be PENDING / PROCESSING this long if the worker died
# with it (restart, crash, lost DB connection), because the task above always
# writes a terminal status well inside this budget. Anything older is stuck and
# has to be failed explicitly, or both the card and the poll loop hang on it
# forever.
STUCK_MEAL_TIMEOUT = timedelta(minutes=5)

# Shown on the failed card, so the user knows the analysis never came back
# rather than that the food was rejected.
STUCK_MEAL_REASON = "Таймаут или сбой сервера"
STUCK_MEAL_ERROR = "Analysis did not report back: worker stopped mid-task (restart or crash)"

# Real offsets live between UTC-12 and UTC+14. A request claiming more than that
# is not a timezone, and letting it through would shift a day window by days.
MAX_TZ_OFFSET_MINUTES = 14 * 60

# The vision model does not need a 12-megapixel frame to recognise a plate, and
# the browser eventually downloads these files. Cap the long edge and re-encode
# a little more aggressively; a typical phone photo drops from several MB to a
# few hundred KB without a visible loss at the sizes the app renders.
MAX_PHOTO_DIMENSION = 1600
PHOTO_WEBP_QUALITY = 82


MEAL_TYPES = ("breakfast", "lunch", "dinner", "snack")
_MEAL_TYPE_ALIASES = {
    "завтрак": "breakfast",
    "обед": "lunch",
    "ужин": "dinner",
    "перекус": "snack",
    "полдник": "snack",
}


def normalize_meal_type(raw: Optional[Any]) -> Optional[str]:
    """Canonical meal slot: breakfast | lunch | dinner | snack, or None."""
    if raw is None:
        return None
    value = str(raw).strip().lower()
    if not value:
        return None
    value = _MEAL_TYPE_ALIASES.get(value, value)
    return value if value in MEAL_TYPES else None


def normalize_tz_offset(raw: Optional[Any]) -> int:
    """Minutes behind UTC as the browser reports them, or 0 when unusable.

    `Date.getTimezoneOffset()` counts minutes *behind* UTC, so UTC+3 arrives as
    -180 and every conversion below is a plain `+ offset` from local to UTC. The
    value reaches the server as a query param or a form field, so it is text
    most of the time.
    """
    if raw is None:
        return 0
    try:
        # float() first so a fractional or string-y value still lands on a
        # minute; a non-numeric one falls through to the UTC default.
        offset = int(float(raw))
    except (TypeError, ValueError):
        return 0
    return max(-MAX_TZ_OFFSET_MINUTES, min(MAX_TZ_OFFSET_MINUTES, offset))


def resolve_eaten_at(raw: Optional[Any], tz_offset_minutes: int = 0) -> datetime:
    """Turn a client timestamp into the aware UTC instant the meals table stores.

    The browser sends `new Date().toISOString()`, which is already an absolute
    instant, so the usual case only has to be read as UTC. A value without an
    offset is wall-clock time and is resolved with the offset the same request
    carries; anything unusable falls back to now rather than losing the meal.
    """
    if raw is None or raw == "":
        return utcnow()

    if isinstance(raw, datetime):
        return as_utc(raw, tz_offset_minutes)

    text = str(raw).strip()
    if text.endswith(("Z", "z")):
        text = f"{text[:-1]}+00:00"
    try:
        parsed = datetime.fromisoformat(text)
    except ValueError:
        logger.warning(f"[Nutrition] Unusable eaten_at value, falling back to now: {raw!r}")
        return utcnow()
    return as_utc(parsed, tz_offset_minutes)


def day_bounds_utc(start_date: date, end_date: date, tz_offset_minutes: int = 0) -> tuple[datetime, datetime]:
    """Inclusive [start, end] day window as aware UTC instants.

    A calendar day is a local notion: local midnight on `start_date` is
    `start_date 00:00 + offset` in UTC, so without the shift a meal eaten at
    00:30 UTC+3 falls into the previous day's window. Both bounds are aware so
    the comparison in SQL is between instants and not between local readings.
    """
    shift = timedelta(minutes=tz_offset_minutes)
    start = as_utc(datetime.combine(start_date, datetime.min.time()))
    end = as_utc(datetime.combine(end_date, datetime.max.time()))
    # A client can send date.min/date.max. Shifting the last representable day
    # by a real UTC+14 offset overflows ``datetime.max`` and used to answer
    # 500; clamp to the representable instant instead.
    try:
        start += shift
    except OverflowError:
        start = datetime.min.replace(tzinfo=timezone.utc)
    try:
        end += shift
    except OverflowError:
        end = datetime.max.replace(tzinfo=timezone.utc)
    return start, end


def local_day_of(value: datetime, tz_offset_minutes: int = 0) -> date:
    """The calendar day a stored instant belongs to, in the user's local time."""
    return (as_utc(value) - timedelta(minutes=tz_offset_minutes)).date()


async def ensure_upload_dir() -> str:
    """Ensure upload directory exists and return its path"""
    upload_dir = settings.UPLOAD_DIR
    os.makedirs(upload_dir, exist_ok=True)
    os.makedirs(os.path.join(upload_dir, "thumbnails"), exist_ok=True)
    return upload_dir


def generate_photo_filename(original_filename: str) -> str:
    """Generate a unique filename for uploaded photo.

    The extension is forced to `.webp` regardless of what the client
    sent: `save_uploaded_photo` re-encodes every upload to WebP, and
    the `/uploads` endpoint names the content type from the extension,
    so the two must agree.
    """
    return f"{uuid.uuid4().hex}.webp"


async def save_uploaded_photo(
    file_content: bytes,
    original_filename: str
) -> tuple[str, str]:
    """Normalize an uploaded image to WebP and persist it.

    Decodes the raw bytes with Pillow (HEIC/HEIF included once
    `pillow_heif` is registered), converts to RGB, and writes a real WebP
    file plus a 400px thumbnail. Raises `HTTPException(400)` when the bytes
    are not a decodable image, so the upload route rejects them instead of
    storing a `.webp` file that the background task would later fail on.
    Returns (photo_path, thumbnail_path).

    The Pillow decode/encode and file I/O run in a worker thread: doing them
    inline would block the event loop for every other request in the single
    uvicorn worker.
    """
    upload_dir = await ensure_upload_dir()
    filename = generate_photo_filename(original_filename)
    photo_path = os.path.join(upload_dir, filename)
    thumbnail_path = os.path.join(upload_dir, "thumbnails", filename)
    return await run_in_threadpool(
        _save_uploaded_photo_sync, file_content, photo_path, thumbnail_path
    )


def _save_uploaded_photo_sync(
    file_content: bytes,
    photo_path: str,
    thumbnail_path: str,
) -> tuple[str, str]:
    """Decode, downscale, and encode an upload. Blocking; run in a threadpool."""
    try:
        with Image.open(io.BytesIO(file_content)) as img:
            img.load()
            # Downscale before encoding: `thumbnail` keeps the aspect ratio and
            # never upscales, so small images are untouched.
            if max(img.size) > MAX_PHOTO_DIMENSION:
                img.thumbnail(
                    (MAX_PHOTO_DIMENSION, MAX_PHOTO_DIMENSION),
                    Image.Resampling.LANCZOS,
                )
            if img.mode not in ("RGB", "L"):
                img = img.convert("RGB")
            img.save(photo_path, "WEBP", quality=PHOTO_WEBP_QUALITY, optimize=True)
    except (UnidentifiedImageError, OSError, ValueError) as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Unsupported or corrupt image file",
        ) from exc

    with Image.open(photo_path) as img:
        img.thumbnail((400, 400), Image.Resampling.LANCZOS)
        if img.mode in ("RGBA", "LA", "P"):
            img = img.convert("RGB")
        img.save(thumbnail_path, "WEBP", quality=80, optimize=True)

    return photo_path, thumbnail_path


def _compress_image_for_ai(path: str) -> str:
    """Resize and encode a stored photo to a base64 JPEG for the vision model.

    Blocking (Pillow decode/resize/encode + file read); callers run it through
    `run_in_threadpool` so it never stalls the event loop. Raises
    `UnidentifiedImageError` for a non-image file, which the background task
    turns into a failed meal.
    """
    with Image.open(path) as img:
        if img.mode in ("RGBA", "LA", "P"):
            img = img.convert("RGB")
        max_dim = 512
        if max(img.size) > max_dim:
            ratio = max_dim / max(img.size)
            new_size = (int(img.size[0] * ratio), int(img.size[1] * ratio))
            img = img.resize(new_size, Image.Resampling.LANCZOS)
        buffer = io.BytesIO()
        img.save(buffer, format="JPEG", quality=60, optimize=True)
        buffer.seek(0)
        return base64.b64encode(buffer.read()).decode("utf-8")


async def create_meal(
    db: AsyncSession,
    user_id: int,
    meal_data: MealCreate,
    photo_path: Optional[str] = None,
    thumbnail_path: Optional[str] = None,
    ai_quota_reserved: bool = False,
    client_request_id: Optional[str] = None,
    tz_offset_minutes: Optional[int] = None,
) -> Meal:
    """Create a new meal record.

    `ai_quota_reserved` is set in the same insert as the meal, so the quota and
    the row it belongs to can never be committed separately.
    """
    meal = Meal(
        user_id=user_id,
        eaten_at=meal_data.eaten_at,
        notes=meal_data.notes,
        meal_type=normalize_meal_type(getattr(meal_data, "meal_type", None)),
        photo_path=photo_path,
        photo_thumbnail_path=thumbnail_path,
        status=MealStatus.PENDING if photo_path else MealStatus.COMPLETED,
        ai_quota_reserved=ai_quota_reserved,
        client_request_id=client_request_id or None,
    )
    db.add(meal)
    if meal.status == MealStatus.COMPLETED:
        await _invalidate_daily_summaries(
            db, user_id, meal.eaten_at, tz_offset_minutes=tz_offset_minutes
        )
    await db.commit()
    await db.refresh(meal)
    return meal


async def get_meal(db: AsyncSession, meal_id: int, user_id: int) -> Optional[Meal]:
    """Get a meal by ID for a specific user"""
    result = await db.execute(
        select(Meal).where(Meal.id == meal_id, Meal.user_id == user_id)
    )
    return result.scalar_one_or_none()


async def _invalidate_daily_summaries(
    db: AsyncSession,
    user_id: int,
    eaten_at: Optional[datetime],
    tz_offset_minutes: Optional[int] = None,
) -> None:
    """Drop the cached AI recap of the local day a meal change touched.

    A recap is generated from the day's totals; after a meal is added, edited
    or deleted the stored text would contradict fresh totals. When the client's
    timezone offset is known, only that local day is invalidated - a meal logged
    today must never wipe yesterday's finished recap. Callers that do not know
    the offset fall back to the UTC date and its neighbours so no stale local
    day can survive.
    """
    if eaten_at is None:
        return
    if tz_offset_minutes is None:
        day = as_utc(eaten_at).date()
        dates = [day - timedelta(days=1), day, day + timedelta(days=1)]
    else:
        dates = [local_day_of(eaten_at, tz_offset_minutes)]
    await db.execute(
        delete(DailySummary).where(
            DailySummary.user_id == user_id,
            DailySummary.date.in_(dates),
        )
    )


async def update_meal(
    db: AsyncSession,
    meal_id: int,
    user_id: int,
    meal_data: MealUpdate,
    tz_offset_minutes: Optional[int] = None,
) -> Optional[Meal]:
    """Update a meal record"""
    meal = await get_meal(db, meal_id, user_id)
    if not meal:
        return None
    old_eaten_at = meal.eaten_at
    old_dish_name = meal.dish_name

    update_data = meal_data.model_dump(exclude_unset=True)
    if "tags" in update_data and update_data["tags"] is not None:
        update_data["tags"] = json.dumps(update_data["tags"])

    # A hand-edited time arrives as whatever the client had; reading it as an
    # instant keeps it on the same axis as every other timestamp in the column.
    if isinstance(update_data.get("eaten_at"), datetime):
        update_data["eaten_at"] = as_utc(update_data["eaten_at"])

    changed_fields = set()
    for field, value in update_data.items():
        previous = getattr(meal, field, None)
        if previous != value:
            changed_fields.add(field)
        setattr(meal, field, value)

    # A renamed dish must not keep the canonical key of the old name: otherwise
    # later corrections would land in the wrong habit row.
    if (
        "dish_name" in changed_fields
        and isinstance(meal.dish_name, str)
        and meal.dish_name != old_dish_name
    ):
        meal.dish_key = normalize_dish_key(None, meal.dish_name)

    meal.updated_at = utcnow()
    await _invalidate_daily_summaries(
        db, user_id, old_eaten_at, tz_offset_minutes=tz_offset_minutes
    )
    if meal.eaten_at is not None and meal.eaten_at != old_eaten_at:
        await _invalidate_daily_summaries(
            db, user_id, meal.eaten_at, tz_offset_minutes=tz_offset_minutes
        )

    await db.commit()
    await db.refresh(meal)

    # Hand-edited macros refresh the typical values of the dish habit. The
    # semantic hidden attributes are not inferred from a number edit.
    if changed_fields & {"calories", "protein_g", "fat_g", "carbs_g"}:
        try:
            if await is_feature_enabled(db, FOOD_HABITS_ENABLED_KEY):
                updated_habit = await record_manual_edit(db, meal, changed_fields)
                if updated_habit is not None:
                    await db.commit()
        except Exception:
            await db.rollback()
            logger.warning("[Habits] Manual-edit habit refresh failed", exc_info=True)
    return meal


def delete_photo_files(*paths: Optional[str]) -> None:
    """Best-effort removal of stored photo files.

    Used when a meal is deleted and when an upload is rejected after its image
    was already decoded and written (for example, a quota race lost between the
    pre-check and the locked re-check).
    """
    for path in paths:
        if not path or not os.path.exists(path):
            continue
        try:
            os.remove(path)
        except OSError:
            logger.warning("[Nutrition] Could not remove photo file %s", path)


async def _release_meal_quota(db: AsyncSession, meal: Meal) -> bool:
    """Give a still-reserved photo attempt back to the user's daily quota.

    The flag check keeps the helper cheap on the common completed path, while
    the conditional UPDATE inside ``claim_meal_ai_reservation`` makes the
    transition safe when a success or a stale sweep is racing us. Only the
    caller that actually clears the flag decrements the counter.
    """
    if not meal.ai_quota_reserved:
        return False
    refunded = await claim_meal_ai_reservation(db, meal.id)
    meal.ai_quota_reserved = False
    if not refunded:
        return False

    locked_user = await db.execute(
        select(User).where(User.id == meal.user_id).with_for_update()
    )
    user = locked_user.scalar_one_or_none()
    if user:
        user.meal_ai_daily_count = max((user.meal_ai_daily_count or 0) - 1, 0)
    return True


async def delete_meal(
    db: AsyncSession,
    meal_id: int,
    user_id: int,
    tz_offset_minutes: Optional[int] = None,
) -> bool:
    """Delete a meal record, returning a still-reserved analysis to the quota."""
    meal = await get_meal(db, meal_id, user_id)
    if not meal:
        return False

    # A meal deleted while its analysis is still running must not keep the quota
    # reservation: the background task will never commit it.
    await _release_meal_quota(db, meal)

    # Commit the row first: removing the files before a failed commit would
    # leave a meal pointing at a photo that no longer exists.
    photo_path = meal.photo_path
    thumbnail_path = meal.photo_thumbnail_path
    eaten_at = meal.eaten_at
    await _invalidate_daily_summaries(
        db, user_id, eaten_at, tz_offset_minutes=tz_offset_minutes
    )
    await db.delete(meal)
    await db.commit()
    delete_photo_files(photo_path, thumbnail_path)
    return True


def parse_iso_date(value: Optional[str]) -> Optional[date]:
    """Parse a YYYY-MM-DD query param, returning None for missing or unusable input."""
    if not value:
        return None
    try:
        return datetime.fromisoformat(str(value).strip()).date()
    except ValueError:
        return None


def parse_tags(raw_tags: Optional[str]) -> Optional[List[str]]:
    """Decode the JSON tag array, falling back to no tags on malformed data."""
    if not raw_tags:
        return None
    try:
        return json.loads(raw_tags)
    except (TypeError, ValueError):
        return []


def meal_to_response(meal: Meal) -> MealResponse:
    """Map a Meal row onto its API representation."""
    clarification_payload = public_clarification(meal.clarification)
    return MealResponse(
        id=meal.id,
        user_id=meal.user_id,
        photo_path=meal.photo_path,
        photo_thumbnail_path=meal.photo_thumbnail_path,
        calories=meal.calories,
        protein_g=meal.protein_g,
        fat_g=meal.fat_g,
        carbs_g=meal.carbs_g,
        fiber_g=meal.fiber_g,
        sugar_g=meal.sugar_g,
        sodium_mg=meal.sodium_mg,
        dish_name=meal.dish_name,
        tags=parse_tags(meal.tags),
        notes=meal.notes,
        meal_type=meal.meal_type,
        clarification=(
            MealClarification(**clarification_payload)
            if clarification_payload
            else None
        ),
        status=meal.status,
        error_message=meal.error_message,
        quality_score=meal.quality_score,
        quality_reason=meal.quality_reason,
        ai_insight=meal.ai_insight,
        ai_summary=meal.ai_summary,
        ai_description=meal.ai_description,
        ai_recommendation=meal.ai_recommendation,
        ai_components=meal.ai_components or None,
        photo_focus=meal.photo_focus,
        ai_prompt_version=meal.ai_prompt_version,
        ai_persona=meal.ai_persona,
        eaten_at=meal.eaten_at,
        created_at=meal.created_at,
        updated_at=meal.updated_at,
    )


def sum_meal_macros(meals: List[Meal]) -> dict:
    """Total calories, macros and the reference nutrients across the meals.

    The dashboard footer reads fibre, sugar and sodium from the same payload as
    the day ring, so the day view and the period views cannot disagree about
    which nutrients the summary carries.
    """
    return {
        "total_calories": sum(m.calories or 0 for m in meals),
        "total_protein_g": sum(m.protein_g or 0 for m in meals),
        "total_fat_g": sum(m.fat_g or 0 for m in meals),
        "total_carbs_g": sum(m.carbs_g or 0 for m in meals),
        "total_fiber_g": sum(m.fiber_g or 0 for m in meals),
        "total_sugar_g": sum(m.sugar_g or 0 for m in meals),
        "total_sodium_mg": sum(m.sodium_mg or 0 for m in meals),
    }


async def get_user_macro_targets(db: AsyncSession, user_id: int) -> dict:
    """Daily KBZhU and reference-nutrient targets from the user profile.

    Fibre and free sugars are derived from the calorie target here rather than
    in the browser, so the day view, the period view and the AI prompt grade the
    same day against the same limits. Sodium stays a population ceiling.
    """
    user_result = await db.execute(select(User).where(User.id == user_id))
    user = user_result.scalar_one_or_none()
    reference = reference_targets_for_user(user)
    return {
        "target_calories": user.target_calories if user else None,
        "target_protein_g": user.target_protein_g if user else None,
        "target_fat_g": user.target_fat_g if user else None,
        "target_carbs_g": user.target_carbs_g if user else None,
        "target_fiber_g": reference.fiber_g,
        "target_sugar_g": reference.sugar_g,
        "target_sodium_mg": reference.sodium_mg,
    }


# How far back the nutritionist looks for a baseline: a week is what the text
# can call "not the first day", two weeks smooths out a noisy week, and a month
# tells whether the recent stretch itself is unusual.
TREND_WINDOW_DAYS = 30
TREND_WINDOWS = (7, 14, 30)


async def load_nutrition_trends(
    db: AsyncSession,
    user_id: int,
    target_date: date,
    tz_offset_minutes: int = 0,
    window_days: int = TREND_WINDOW_DAYS,
) -> dict:
    """Per-day averages and off-target day counts before `target_date`.

    The windows end yesterday on purpose: the day being judged is not compared
    with itself, so a recap of today can honestly say "жиров больше, чем обычно
    за неделю" without today's own overrun inflating the baseline.

    Averages divide by the days that actually carry meals, exactly like the
    period summary: a week with two logged days should not read as a starving
    week. `days_with_meals` travels with every average so the prompt can tell a
    real trend from two random days.
    """
    start_date = target_date - timedelta(days=window_days)
    end_date = target_date - timedelta(days=1)
    if end_date < start_date:
        return {}

    start_dt, end_dt = day_bounds_utc(start_date, end_date, tz_offset_minutes)
    meals_result = await db.execute(
        select(
            Meal.eaten_at,
            func.coalesce(Meal.calories, 0.0).label("calories"),
            func.coalesce(Meal.protein_g, 0.0).label("protein_g"),
            func.coalesce(Meal.fat_g, 0.0).label("fat_g"),
            func.coalesce(Meal.carbs_g, 0.0).label("carbs_g"),
            func.coalesce(Meal.fiber_g, 0.0).label("fiber_g"),
            func.coalesce(Meal.sugar_g, 0.0).label("sugar_g"),
            func.coalesce(Meal.sodium_mg, 0.0).label("sodium_mg"),
        )
        .where(
            Meal.user_id == user_id,
            Meal.eaten_at >= start_dt,
            Meal.eaten_at <= end_dt,
            Meal.status == MealStatus.COMPLETED,
        )
    )

    daily: dict = {}
    for entry in meals_result.all():
        day = local_day_of(entry.eaten_at, tz_offset_minutes)
        bucket = daily.setdefault(
            day,
            {
                "calories": 0.0,
                "protein_g": 0.0,
                "fat_g": 0.0,
                "carbs_g": 0.0,
                "fiber_g": 0.0,
                "sugar_g": 0.0,
                "sodium_mg": 0.0,
                "meals_count": 0,
            },
        )
        bucket["calories"] += float(entry.calories)
        bucket["protein_g"] += float(entry.protein_g)
        bucket["fat_g"] += float(entry.fat_g)
        bucket["carbs_g"] += float(entry.carbs_g)
        bucket["fiber_g"] += float(entry.fiber_g)
        bucket["sugar_g"] += float(entry.sugar_g)
        bucket["sodium_mg"] += float(entry.sodium_mg)
        bucket["meals_count"] += 1

    targets = await get_user_macro_targets(db, user_id)
    # Suspected/confirmed incomplete days are excluded from averages and
    # over/under-target counters when the completeness feature is on: a single
    # cake Saturday must not read as a week-long deficit. Flag off keeps the
    # legacy calculation byte-for-byte.
    excluded_days: set = set()
    if await is_feature_enabled(db, FOOD_COMPLETENESS_ENABLED_KEY):
        from app.services.day_completeness import classify_days, load_day_marks

        marks = await load_day_marks(db, user_id, start_date, end_date)
        classified = classify_days(daily, marks, targets, today=target_date)
        excluded_days = {
            day
            for day, entry in classified.items()
            if entry["status"] in EXCLUDED_FROM_STATS
        }
    windows: dict = {}
    for days in TREND_WINDOWS:
        if days > window_days:
            continue
        window_start = target_date - timedelta(days=days)
        active = [
            bucket
            for day, bucket in daily.items()
            if window_start <= day <= end_date
            and bucket["meals_count"] > 0
            and day not in excluded_days
        ]
        if not active:
            continue
        denominator = len(active)
        over_fat = sum(
            1 for bucket in active
            if targets["target_fat_g"] and bucket["fat_g"] > targets["target_fat_g"]
        )
        over_calories = sum(
            1 for bucket in active
            if targets["target_calories"] and bucket["calories"] > targets["target_calories"]
        )
        over_carbs = sum(
            1 for bucket in active
            if targets["target_carbs_g"] and bucket["carbs_g"] > targets["target_carbs_g"]
        )
        over_sugar = sum(
            1 for bucket in active
            if targets["target_sugar_g"] and bucket["sugar_g"] > targets["target_sugar_g"]
        )
        over_sodium = sum(
            1 for bucket in active
            if targets["target_sodium_mg"] and bucket["sodium_mg"] > targets["target_sodium_mg"]
        )
        under_protein = sum(
            1 for bucket in active
            if targets["target_protein_g"] and bucket["protein_g"] < targets["target_protein_g"]
        )
        under_fiber = sum(
            1 for bucket in active
            if targets["target_fiber_g"] and bucket["fiber_g"] < targets["target_fiber_g"]
        )
        windows[days] = {
            "days": days,
            "days_with_meals": denominator,
            "avg_calories": round(sum(b["calories"] for b in active) / denominator),
            "avg_protein_g": round(sum(b["protein_g"] for b in active) / denominator),
            "avg_fat_g": round(sum(b["fat_g"] for b in active) / denominator),
            "avg_carbs_g": round(sum(b["carbs_g"] for b in active) / denominator),
            "avg_fiber_g": round(sum(b["fiber_g"] for b in active) / denominator),
            "avg_sugar_g": round(sum(b["sugar_g"] for b in active) / denominator),
            "avg_sodium_mg": round(sum(b["sodium_mg"] for b in active) / denominator),
            "days_over_fat": over_fat,
            "days_over_calories": over_calories,
            "days_over_carbs": over_carbs,
            "days_over_sugar": over_sugar,
            "days_over_sodium": over_sodium,
            "days_under_protein": under_protein,
            "days_under_fiber": under_fiber,
            "incomplete_days": sum(
                1
                for day in excluded_days
                if window_start <= day <= end_date
                and daily.get(day, {}).get("meals_count", 0) > 0
            ),
        }

    if not windows:
        return {}
    return {"targets": targets, "windows": windows}


async def load_meals_for_range(
    db: AsyncSession,
    user_id: int,
    start_date: date,
    end_date: date,
    tz_offset_minutes: int = 0,
) -> MealListResponse:
    """Meals for an inclusive [start, end] window with their totals and targets.

    A single day is the start == end case, so the day view and the period views
    share one query and one payload shape. `tz_offset_minutes` places the window
    in the user's local days; 0 keeps the plain UTC day.
    """
    if end_date < start_date:
        start_date, end_date = end_date, start_date
    # The list endpoint accepts an arbitrary range, unlike /nutrition/range,
    # which already clamps. Without the same cap a single request can ask for
    # the entire history (photos paths included) in one response.
    if (end_date - start_date).days + 1 > MAX_RANGE_DAYS:
        end_date = start_date + timedelta(days=MAX_RANGE_DAYS - 1)

    # Heal meals whose analysis died with the worker before answering, so this
    # read never hands the dashboard a meal that can only stay pending forever.
    # The existence check keeps the common case (nothing stuck) to a single cheap
    # read instead of an unconditional UPDATE + commit on every request.
    if await _has_stale_meals(db):
        await fail_stale_meals(db)

    start_dt, end_dt = day_bounds_utc(start_date, end_date, tz_offset_minutes)

    result = await db.execute(
        select(Meal)
        .where(
            Meal.user_id == user_id,
            Meal.eaten_at >= start_dt,
            Meal.eaten_at <= end_dt,
        )
        .order_by(Meal.eaten_at.desc())
    )
    meals = list(result.scalars().all())

    # Totals cover completed meals only, matching /nutrition/summary, period
    # views and AI recaps; pending/failed cards are still listed.
    completed_meals = [m for m in meals if m.status == MealStatus.COMPLETED]
    targets = await get_user_macro_targets(db, user_id)
    day_completeness = None
    if start_date == end_date and await is_feature_enabled(db, FOOD_COMPLETENESS_ENABLED_KEY):
        completeness_entry = await get_day_completeness(
            db,
            user_id,
            start_date,
            tz_offset_minutes,
            targets=targets,
            record_events=True,
        )
        day_completeness = DayCompleteness(**completeness_entry)
    return MealListResponse(
        meals=[meal_to_response(meal) for meal in meals],
        total=len(meals),
        date=start_dt,
        **sum_meal_macros(completed_meals),
        **targets,
        day_completeness=day_completeness,
    )


async def get_meals_for_date(
    db: AsyncSession,
    user_id: int,
    target_date: date,
    tz_offset_minutes: int = 0,
) -> MealListResponse:
    """Get all meals for a specific date with aggregated nutrition"""
    return await load_meals_for_range(db, user_id, target_date, target_date, tz_offset_minutes)


async def get_meals_for_range(
    db: AsyncSession,
    user_id: int,
    start_date: date,
    end_date: date,
    tz_offset_minutes: int = 0,
) -> MealListResponse:
    """Get meals for an arbitrary inclusive date range (custom period)."""
    return await load_meals_for_range(db, user_id, start_date, end_date, tz_offset_minutes)


async def mark_meal_failed(
    db: AsyncSession,
    meal_id: int,
    error_message: str,
    quality_reason: Optional[str] = None,
) -> Optional[Meal]:
    """Mark meal processing as failed.

    `quality_reason` carries the reason the AI card is shown to the user, so a
    failed analysis still renders its explanation instead of an empty card.
    """
    result = await db.execute(select(Meal).where(Meal.id == meal_id))
    meal = result.scalar_one_or_none()
    if not meal:
        return None

    # A failed analysis never charges the user: give the reserved attempt back
    # before writing the failure, so the refund cannot race the status update.
    await _release_meal_quota(db, meal)

    meal.status = MealStatus.FAILED
    meal.error_message = error_message
    if quality_reason is not None:
        meal.quality_reason = quality_reason

    meal.updated_at = utcnow()

    await db.commit()
    await db.refresh(meal)
    await notify_meal_analysis_update(
        db,
        meal_id,
        MealStatus.FAILED,
        user_id=meal.user_id,
        error_message=error_message,
    )
    return meal


def meal_needs_retry(
    meal: Meal,
    now: Optional[datetime] = None,
) -> bool:
    """Whether re-running the analysis is meaningful for this meal.

    FAILED always is. PENDING/PROCESSING only when the row has stopped making
    progress for longer than ``STUCK_MEAL_TIMEOUT``: a task that is still alive
    must not be started a second time in parallel. COMPLETED never is - a retry
    would overwrite a result the user may already have edited.
    """
    if meal.status == MealStatus.FAILED:
        return True
    if meal.status not in (MealStatus.PENDING, MealStatus.PROCESSING):
        return False
    last_progress = meal.updated_at or meal.created_at
    if last_progress is None:
        return True
    if last_progress.tzinfo is None:
        last_progress = last_progress.replace(tzinfo=timezone.utc)
    return last_progress <= (now or utcnow()) - STUCK_MEAL_TIMEOUT


async def retry_meal_analysis(
    db: AsyncSession,
    meal_id: int,
    user_id: int,
    ai_quota_reserved: bool = False,
) -> Optional[Meal]:
    """Reset a FAILED (or genuinely stuck) meal to PENDING for re-analysis.

    Only meals with a photo can be retried: without the source image the
    background task has nothing to feed to the vision cascade. ``None`` means
    there is nothing to retry - completed meals and analyses that are still
    running are deliberately left untouched so the endpoint cannot start a
    duplicate AI call or overwrite a finished result. `ai_quota_reserved` marks
    the new attempt as pending so a failure can refund it.
    """
    meal = await get_meal(db, meal_id, user_id)
    if not meal:
        return None
    # The endpoint checked the meal before waiting on the user row lock; refresh
    # it so a concurrent retry/completion that happened while we waited is seen
    # instead of acting on the stale identity-map instance.
    await db.refresh(meal)

    if not meal.photo_path or not os.path.exists(meal.photo_path):
        logger.error(f"[Retry] Photo file missing for meal {meal_id}")
        return None

    if not meal_needs_retry(meal):
        logger.info(
            f"[Retry] Meal {meal_id} is {meal.status} and not stuck, no retry needed"
        )
        return None

    # A stuck attempt may still be holding its reservation. Return the old one
    # before the endpoint reserves the new attempt, so a single meal never holds
    # two daily slots.
    await _release_meal_quota(db, meal)

    meal.status = MealStatus.PENDING
    meal.error_message = None
    meal.quality_reason = None
    if ai_quota_reserved:
        meal.ai_quota_reserved = True
    meal.updated_at = utcnow()

    await db.commit()
    await db.refresh(meal)
    logger.info(f"[Retry] Meal {meal_id} reset to PENDING for re-analysis")
    return meal


async def notify_meal_analysis_update(
    db: AsyncSession,
    meal_id: int,
    status: MealStatus,
    *,
    user_id: Optional[int] = None,
    **payload,
) -> None:
    """Push the analysis outcome to the sockets the user has open.

    Best-effort by design: the meal status in the database stays the source
    of truth and the client polls it as a fallback, so a socket that is
    missing, closed or broken costs the client an instant update and nothing
    else. It must therefore never raise into the analysis task.
    """
    try:
        from app.ws.manager import manager

        await manager.notify_meal_update(
            db,
            meal_id,
            status,
            user_id=user_id,
            **payload,
        )
        logger.info(
            "[AI Task] Pushed meal %s update (status=%s, user_id=%s)",
            meal_id,
            status.value,
            user_id,
        )
    except Exception:
        logger.warning(
            "[AI Task] Failed to push meal %s update (user_id=%s)",
            meal_id,
            user_id,
            exc_info=True,
        )


async def _has_stale_meals(
    db: AsyncSession,
    stale_after: timedelta = STUCK_MEAL_TIMEOUT,
) -> bool:
    """Cheap check for whether any meal is stuck past the timeout.

    Lets the read path skip the bulk UPDATE + commit when there is nothing to
    heal, while still guaranteeing a stuck meal is failed as soon as one exists.
    """
    cutoff = datetime.now(timezone.utc) - stale_after
    result = await db.execute(
        select(Meal.id)
        .where(
            Meal.status.in_((MealStatus.PENDING, MealStatus.PROCESSING)),
            Meal.updated_at < cutoff,
        )
        .limit(1)
    )
    return result.first() is not None


async def fail_stale_meals(
    db: AsyncSession,
    stale_after: timedelta = STUCK_MEAL_TIMEOUT,
) -> int:
    """Fail every meal a dead worker left behind, returning how many were healed.

    Age comes from `updated_at`, not `created_at`: a retry of a meal uploaded
    hours ago moves the row back to PENDING and stamps `updated_at`, while
    `created_at` stays old. Using creation time made every retry look stuck and
    the cleanup pass immediately failed it again. The cutoff is timezone-aware
    and compared against the aware UTC stamps this module writes.

    One bulk UPDATE covers every user, which is what makes it cheap enough to
    run on the nutrition read path as well as at startup. Matching rows already
    loaded in the session are refreshed ("fetch"), so the same request can
    never answer with a status it just overwrote.
    """
    cutoff = datetime.now(timezone.utc) - stale_after

    # Read first so the reservation flag is known before it is cleared. The
    # bulk UPDATE can only return the new value, which would hide which meals
    # actually held a reserved quota and owe a refund.
    result = await db.execute(
        select(Meal.id, Meal.user_id, Meal.ai_quota_reserved)
        .where(
            Meal.status.in_((MealStatus.PENDING, MealStatus.PROCESSING)),
            Meal.updated_at < cutoff,
        )
        .with_for_update()
    )
    stale = list(result.all())
    if not stale:
        return 0

    stale_ids = [meal_id for meal_id, _, _ in stale]
    await db.execute(
        update(Meal)
        .where(Meal.id.in_(stale_ids))
        .values(
            status=MealStatus.FAILED,
            error_message=STUCK_MEAL_ERROR,
            quality_reason=STUCK_MEAL_REASON,
            ai_quota_reserved=False,
            updated_at=datetime.now(timezone.utc),
        )
        .execution_options(synchronize_session="fetch")
    )

    # Refund every reserved analysis the dead worker never finished, in one
    # counter update per user so the daily cap cannot go below zero.
    refunds: dict[int, int] = {}
    for _, owner_id, reserved in stale:
        if reserved:
            refunds[owner_id] = refunds.get(owner_id, 0) + 1
    for owner_id, amount in refunds.items():
        await db.execute(
            update(User)
            .where(User.id == owner_id)
            .values(
                meal_ai_daily_count=case(
                    (
                        User.meal_ai_daily_count >= amount,
                        User.meal_ai_daily_count - amount,
                    ),
                    else_=0,
                )
            )
        )

    await db.commit()
    logger.warning(
        f"[Meal Cleanup] Marked {len(stale)} stuck meal(s) as FAILED "
        f"(pending/processing older than {stale_after}): {stale_ids}"
    )

    # A client may be waiting on one of these meals right now: tell it the
    # analysis is over instead of letting it poll until its deadline.
    for meal_id, owner_id, _ in stale:
        await notify_meal_analysis_update(
            db,
            meal_id,
            MealStatus.FAILED,
            user_id=owner_id,
            error_message=STUCK_MEAL_ERROR,
        )
    return len(stale)


async def get_daily_nutrition_summary(
    db: AsyncSession,
    user_id: int,
    target_date: date,
    tz_offset_minutes: int = 0,
) -> dict:
    """Get aggregated nutrition for a day"""
    start_of_day, end_of_day = day_bounds_utc(target_date, target_date, tz_offset_minutes)

    result = await db.execute(
        select(
            func.coalesce(func.sum(Meal.calories), 0).label("calories"),
            func.coalesce(func.sum(Meal.protein_g), 0).label("protein_g"),
            func.coalesce(func.sum(Meal.fat_g), 0).label("fat_g"),
            func.coalesce(func.sum(Meal.carbs_g), 0).label("carbs_g"),
            func.coalesce(func.sum(Meal.fiber_g), 0).label("fiber_g"),
            func.coalesce(func.sum(Meal.sugar_g), 0).label("sugar_g"),
            func.coalesce(func.sum(Meal.sodium_mg), 0).label("sodium_mg"),
        )
        .where(
            Meal.user_id == user_id,
            Meal.eaten_at >= start_of_day,
            Meal.eaten_at <= end_of_day,
            Meal.status == MealStatus.COMPLETED,
        )
    )
    row = result.one()

    return {
        "calories": float(row.calories),
        "protein_g": float(row.protein_g),
        "fat_g": float(row.fat_g),
        "carbs_g": float(row.carbs_g),
        "fiber_g": float(row.fiber_g),
        "sugar_g": float(row.sugar_g),
        "sodium_mg": float(row.sodium_mg),
    }


def get_period_bounds(target_date: date, period: str) -> tuple[date, date]:
    """Return the inclusive [start, end] dates of the week or month containing target_date.

    Weeks start on Monday, matching the frontend period label.
    """
    if period == "month":
        start = target_date.replace(day=1)
        if start.month == 12:
            next_month = start.replace(year=start.year + 1, month=1)
        else:
            next_month = start.replace(month=start.month + 1)
        return start, next_month - timedelta(days=1)

    start = target_date - timedelta(days=target_date.weekday())
    return start, start + timedelta(days=6)


def resolve_period_bounds(
    target_date: date,
    period: str,
    start_date: Optional[date] = None,
    end_date: Optional[date] = None,
) -> tuple[date, date]:
    """Inclusive [start, end] for a period preset or an explicit custom range.

    An explicit range always wins over the preset (the frontend range sheet is
    what drives it), is normalised when the bounds arrive swapped, and is
    clamped to MAX_RANGE_DAYS so a stray wide range cannot produce a huge series.
    """
    if start_date or end_date:
        start = start_date or end_date
        end = end_date or start_date
        if start > end:
            start, end = end, start
        if (end - start).days + 1 > MAX_RANGE_DAYS:
            end = start + timedelta(days=MAX_RANGE_DAYS - 1)
        return start, end

    return get_period_bounds(target_date, period)


def build_daily_buckets(start_date: date, end_date: date) -> List[dict]:
    """Build a dense, zero-filled day list covering [start_date, end_date].

    Days without logged meals stay in the list so the trend chart renders a
    continuous line instead of a series that skips empty days.
    """
    buckets: List[dict] = []
    cursor = start_date
    while cursor <= end_date:
        buckets.append(
            {
                "key": cursor.strftime("%Y-%m-%d"),
                "label": f"{cursor.day} {MONTH_LABELS[cursor.month - 1]}",
                "calories": 0.0,
                "protein_g": 0.0,
                "fat_g": 0.0,
                "carbs_g": 0.0,
                "fiber_g": 0.0,
                "sugar_g": 0.0,
                "sodium_mg": 0.0,
                "meals_count": 0,
            }
        )
        cursor += timedelta(days=1)
    return buckets


async def get_period_nutrition_summary(
    db: AsyncSession,
    user_id: int,
    target_date: date,
    period: str,
    start_date: Optional[date] = None,
    end_date: Optional[date] = None,
    tz_offset_minutes: int = 0,
) -> dict:
    """Get aggregated nutrition for a week, a month or a custom range.

    Returns totals, per-day averages and a dense daily `series` so the UI can
    draw the intake trend without a second request. The calorie target travels
    with the payload because the trend chart draws it as a reference line.

    `tz_offset_minutes` keeps both the window and the daily buckets in the user's
    local days, so the trend line and the day view never disagree about which
    day a meal landed on.
    """
    explicit_range = bool(start_date or end_date)
    start_date, end_date = resolve_period_bounds(target_date, period, start_date, end_date)
    start_dt, end_dt = day_bounds_utc(start_date, end_date, tz_offset_minutes)
    days = (end_date - start_date).days + 1

    # One pass over the window's completed meals feeds both the grand totals and
    # the per-day buckets, instead of a separate aggregate query for the totals.
    meals_result = await db.execute(
        select(
            Meal.eaten_at,
            func.coalesce(Meal.calories, 0.0).label("calories"),
            func.coalesce(Meal.protein_g, 0.0).label("protein_g"),
            func.coalesce(Meal.fat_g, 0.0).label("fat_g"),
            func.coalesce(Meal.carbs_g, 0.0).label("carbs_g"),
            func.coalesce(Meal.fiber_g, 0.0).label("fiber_g"),
            func.coalesce(Meal.sugar_g, 0.0).label("sugar_g"),
            func.coalesce(Meal.sodium_mg, 0.0).label("sodium_mg"),
        )
        .where(
            Meal.user_id == user_id,
            Meal.eaten_at >= start_dt,
            Meal.eaten_at <= end_dt,
            Meal.status == MealStatus.COMPLETED,
        )
    )

    total_calories = 0.0
    total_protein = 0.0
    total_fat = 0.0
    total_carbs = 0.0
    total_fiber = 0.0
    total_sugar = 0.0
    total_sodium = 0.0

    buckets = build_daily_buckets(start_date, end_date)
    bucket_index = {bucket["key"]: bucket for bucket in buckets}
    for entry in meals_result.all():
        total_calories += float(entry.calories)
        total_protein += float(entry.protein_g)
        total_fat += float(entry.fat_g)
        total_carbs += float(entry.carbs_g)
        total_fiber += float(entry.fiber_g)
        total_sugar += float(entry.sugar_g)
        total_sodium += float(entry.sodium_mg)
        # The stored stamp is UTC; the bucket keys are the user's calendar days.
        bucket = bucket_index.get(local_day_of(entry.eaten_at, tz_offset_minutes).strftime("%Y-%m-%d"))
        if bucket is None:
            continue
        bucket["calories"] += float(entry.calories)
        bucket["protein_g"] += float(entry.protein_g)
        bucket["fat_g"] += float(entry.fat_g)
        bucket["carbs_g"] += float(entry.carbs_g)
        bucket["fiber_g"] += float(entry.fiber_g)
        bucket["sugar_g"] += float(entry.sugar_g)
        bucket["sodium_mg"] += float(entry.sodium_mg)
        bucket["meals_count"] += 1

    for bucket in buckets:
        bucket["calories"] = round(bucket["calories"], 1)
        bucket["protein_g"] = round(bucket["protein_g"], 1)
        bucket["fat_g"] = round(bucket["fat_g"], 1)
        bucket["carbs_g"] = round(bucket["carbs_g"], 1)
        bucket["fiber_g"] = round(bucket["fiber_g"], 1)
        bucket["sugar_g"] = round(bucket["sugar_g"], 1)
        bucket["sodium_mg"] = round(bucket["sodium_mg"], 1)

    user_targets = await get_user_macro_targets(db, user_id)

    # Days that actually carry data define the average: dividing by the full
    # calendar span would drag the figure down with days the user never logged.
    active_days = sum(1 for bucket in buckets if bucket["meals_count"] > 0)
    partial_days = 0
    confirmed_partial_days = 0
    if await is_feature_enabled(db, FOOD_COMPLETENESS_ENABLED_KEY):
        # Incomplete days stay in totals (the logged food is real) but are
        # excluded from per-day averages so a single-cake Saturday does not
        # read as a starving week. Flag off keeps the legacy calculation.
        completeness = await load_completeness_for_range(
            db,
            user_id,
            start_date,
            end_date,
            tz_offset_minutes,
            targets=user_targets,
            record_events=False,
        )
        partial_keys = set()
        for day, entry in completeness.items():
            status = entry.get("status")
            if status == STATUS_PARTIAL_CONFIRMED:
                confirmed_partial_days += 1
                partial_keys.add(day.strftime("%Y-%m-%d"))
            elif status in EXCLUDED_FROM_STATS:
                partial_keys.add(day.strftime("%Y-%m-%d"))
        partial_days = len(partial_keys)
        for bucket in buckets:
            if bucket["key"] in partial_keys and bucket["meals_count"] > 0:
                bucket["partial"] = True
        full_active_days = sum(
            1
            for bucket in buckets
            if bucket["meals_count"] > 0 and bucket["key"] not in partial_keys
        )
        avg_days = full_active_days or active_days or days
    else:
        avg_days = active_days or days
    if avg_days <= 0:
        avg_days = 1

    return {
        "period": "custom" if explicit_range else period,
        "start_date": start_date,
        "end_date": end_date,
        "days": days,
        "active_days": active_days,
        "partial_days": partial_days,
        "confirmed_partial_days": confirmed_partial_days,
        "total_calories": total_calories,
        "total_protein_g": total_protein,
        "total_fat_g": total_fat,
        "total_carbs_g": total_carbs,
        "total_fiber_g": total_fiber,
        "total_sugar_g": total_sugar,
        "total_sodium_mg": total_sodium,
        "avg_calories": total_calories / avg_days,
        "avg_protein_g": total_protein / avg_days,
        "avg_fat_g": total_fat / avg_days,
        "avg_carbs_g": total_carbs / avg_days,
        "avg_fiber_g": total_fiber / avg_days,
        "avg_sugar_g": total_sugar / avg_days,
        "avg_sodium_mg": total_sodium / avg_days,
        **user_targets,
        "granularity": "day",
        "series": buckets,
    }


def _user_facing_error(error: BaseException) -> str:
    """Short, non-technical reason shown on the failed meal card.

    The raw exception text stays in `error_message` and the server logs; this
    copy only has to tell the user what went wrong.
    """
    if isinstance(error, TimeoutError):
        return "Анализ ИИ занял слишком много времени. Попробуйте ещё раз."
    if isinstance(error, UnidentifiedImageError):
        return "Не удалось прочитать фото. Попробуйте загрузить другое изображение."
    if isinstance(error, FileNotFoundError):
        return "Фото не найдено на сервере."
    if isinstance(error, (ValueError, KeyError, TypeError, RuntimeError)):
        return "Не удалось распознать блюдо. Попробуйте ещё раз."
    return "Ошибка анализа фото. Попробуйте ещё раз."


async def _load_meal_analysis_context(
    db: AsyncSession,
    meal: Meal,
    tz_offset_minutes: int = 0,
) -> dict:
    """Everything the dish/refine prompt needs beyond the photo itself.

    Shared by the initial analysis and the clarification refine pass so the two
    can never judge the same meal against different day balances, trends or
    persona settings.
    """
    user_targets = await get_user_macro_targets(db, meal.user_id)

    # The day this meal belongs to, in the user's local time: a UTC date
    # would pair a late-night meal with yesterday's totals.
    today = local_day_of(meal.eaten_at, tz_offset_minutes) if meal.eaten_at else utcnow().date()
    start_of_day, end_of_day = day_bounds_utc(today, today, tz_offset_minutes)
    # "Already eaten before this meal" must only include meals earlier
    # than this one: a retried/offline photo with an earlier eaten_at
    # must not be judged against dishes eaten later that day.
    earlier_filter = []
    if meal.eaten_at is not None:
        earlier_filter.append(Meal.eaten_at < meal.eaten_at)
    balance_result = await db.execute(
        select(
            func.coalesce(func.sum(Meal.calories), 0).label("calories"),
            func.coalesce(func.sum(Meal.protein_g), 0).label("protein_g"),
            func.coalesce(func.sum(Meal.fat_g), 0).label("fat_g"),
            func.coalesce(func.sum(Meal.carbs_g), 0).label("carbs_g"),
            func.coalesce(func.sum(Meal.fiber_g), 0).label("fiber_g"),
            func.coalesce(func.sum(Meal.sugar_g), 0).label("sugar_g"),
            func.coalesce(func.sum(Meal.sodium_mg), 0).label("sodium_mg"),
        )
        .where(
            Meal.user_id == meal.user_id,
            Meal.eaten_at >= start_of_day,
            Meal.eaten_at <= end_of_day,
            Meal.status == MealStatus.COMPLETED,
            Meal.id != meal.id,
            *earlier_filter,
        )
    )
    balance_row = balance_result.one()
    current_balance = {
        "calories": float(balance_row.calories),
        "protein_g": float(balance_row.protein_g),
        "fat_g": float(balance_row.fat_g),
        "carbs_g": float(balance_row.carbs_g),
        "fiber_g": float(balance_row.fiber_g),
        "sugar_g": float(balance_row.sugar_g),
        "sodium_mg": float(balance_row.sodium_mg),
    }

    # The model also gets the short list of dishes already eaten today:
    # it can name the repetition or the missing protein instead of
    # judging the photo in isolation.
    today_meals_result = await db.execute(
        select(Meal)
        .where(
            Meal.user_id == meal.user_id,
            Meal.eaten_at >= start_of_day,
            Meal.eaten_at <= end_of_day,
            Meal.status == MealStatus.COMPLETED,
            Meal.id != meal.id,
            *earlier_filter,
        )
        .order_by(Meal.eaten_at.asc())
        .limit(50)
    )
    today_meals = []
    for eaten in today_meals_result.scalars().all():
        local_time = (
            (as_utc(eaten.eaten_at) - timedelta(minutes=tz_offset_minutes)).strftime("%H:%M")
            if eaten.eaten_at is not None
            else ""
        )
        today_meals.append(
            {
                "time": local_time,
                "dish_name": eaten.dish_name,
                "calories": eaten.calories,
                "protein_g": eaten.protein_g,
                "fat_g": eaten.fat_g,
                "carbs_g": eaten.carbs_g,
            }
        )

    # A single meal is judged against the goal, today's remainder and the
    # last weeks: the verdict has to be able to say "жиры выше нормы не
    # первый день" instead of treating every dish in isolation.
    trends = await load_nutrition_trends(db, meal.user_id, today, tz_offset_minutes)

    user_goal = None
    persona = None
    persona_custom_text = None
    address_style = None
    response_length = None
    humor_enabled = None
    user_name = None
    tone_kindness = None
    tone_directness = None
    tone_humor = None
    tone_sarcasm = None
    user_result = await db.execute(select(User).where(User.id == meal.user_id))
    user = user_result.scalar_one_or_none()
    if user:
        style = user_ai_style(user)
        user_goal = user.goal
        persona = style.persona
        persona_custom_text = style.persona_custom_text
        address_style = style.address_style
        response_length = style.response_length
        humor_enabled = style.humor_enabled
        user_name = style.user_name
        tone_kindness = style.tone_kindness
        tone_directness = style.tone_directness
        tone_humor = style.tone_humor
        tone_sarcasm = style.tone_sarcasm

    # Resolved once here, so the meal carries the persona its verdict was
    # actually written in even if the profile changes later.
    persona = normalize_persona(persona)

    return {
        "user_goal": user_goal,
        "targets": user_targets,
        "current_balance": current_balance,
        "persona": persona,
        "persona_custom_text": persona_custom_text,
        "address_style": address_style,
        "response_length": response_length,
        "humor_enabled": humor_enabled,
        "user_name": user_name,
        "trends": trends,
        "tone_kindness": tone_kindness,
        "tone_directness": tone_directness,
        "tone_humor": tone_humor,
        "tone_sarcasm": tone_sarcasm,
        "today_meals": today_meals,
    }


def _merge_confirmed_attributes(
    meal: Meal, new_attributes: Optional[dict] = None
) -> dict:
    existing = {}
    if isinstance(meal.dish_attributes, dict):
        raw_confirmed = meal.dish_attributes.get("confirmed")
        if isinstance(raw_confirmed, dict):
            existing = sanitize_attributes(raw_confirmed)
    if new_attributes:
        existing.update(sanitize_attributes(new_attributes))
    return existing


def _apply_analysis_to_meal(
    meal: Meal,
    analysis: dict,
    persona: Optional[str],
    *,
    meal_type: Optional[str] = None,
    clarification_payload: Optional[dict] = None,
    new_confirmed_attributes: Optional[dict] = None,
) -> None:
    """Copy numeric fields, structured text and identity onto the meal row.

    Shared by the initial analysis and the refinement pass so both write the
    exact same shape of data and never forget a field.
    """
    meal.calories = float(analysis["calories"])
    meal.protein_g = float(analysis["protein_g"])
    meal.fat_g = float(analysis["fat_g"])
    meal.carbs_g = float(analysis["carbs_g"])
    meal.fiber_g = float(analysis.get("fiber_g", 0) or 0)
    meal.sugar_g = float(analysis.get("sugar_g", 0) or 0)
    meal.sodium_mg = float(analysis.get("sodium_mg", 0) or 0)
    meal.dish_name = analysis["dish_name"]
    meal.tags = json.dumps(analysis["tags"])
    meal.quality_score = float(analysis["quality_score"])
    meal.quality_reason = json.dumps(analysis.get("quality_metrics", []), ensure_ascii=False)
    meal.ai_insight = analysis.get("ai_verdict")
    details: dict[str, Any] = {
        "summary": analysis.get("dish_summary"),
        "description": analysis.get("dish_description"),
        "recommendation": analysis.get("recommendation"),
        "prompt_version": analysis.get("prompt_version"),
    }
    portion_g = analysis.get("portion_g")
    if isinstance(portion_g, (int, float)) and not isinstance(portion_g, bool):
        details["portion_g"] = float(portion_g)
    components = analysis.get("components")
    if isinstance(components, list) and components:
        details["components"] = components
    box = analysis.get("photo_box")
    if isinstance(box, dict) and meal.photo_path:
        try:
            with Image.open(meal.photo_path) as photo:
                width, height = photo.size
            focus_css = compute_photo_focus_css(box, width, height)
            if focus_css:
                details["photo_focus"] = focus_css
        except Exception:
            logger.debug("[Nutrition] Could not compute photo focus", exc_info=True)
    meal.ai_details_json = json.dumps(details, ensure_ascii=False)
    meal.ai_persona = persona

    dish_key = analysis.get("dish_key")
    if isinstance(dish_key, str) and dish_key:
        meal.dish_key = dish_key
    confirmed = _merge_confirmed_attributes(meal, new_confirmed_attributes)
    model_attributes = sanitize_attributes(analysis.get("dish_attributes"))
    meal.dish_attributes_json = json.dumps(
        {"model": model_attributes, "confirmed": confirmed}, ensure_ascii=False
    )
    if clarification_payload is not None:
        meal.clarification_json = json.dumps(clarification_payload, ensure_ascii=False)
    else:
        meal.clarification_json = None
    if meal_type and not meal.meal_type:
        meal.meal_type = meal_type
    meal.status = MealStatus.COMPLETED
    meal.error_message = None
    meal.updated_at = utcnow()


def _clarification_event_payload(clarification: dict) -> dict:
    impact = clarification.get("impact") if isinstance(clarification.get("impact"), dict) else {}
    options = clarification.get("options") or []
    question = str(clarification.get("question") or "")
    return {
        "question_hash": hashlib.sha1(question.encode("utf-8")).hexdigest()[:12],
        "option_count": len(options),
        "assumed_option": clarification.get("assumed_option"),
        "habit_used": bool(clarification.get("habit_used")),
        "kcal_spread": impact.get("kcal_spread"),
        "fat_spread": impact.get("fat_spread"),
        "carbs_spread": impact.get("carbs_spread"),
    }


async def process_meal_photo_task(
    meal_id: int,
    tz_offset_minutes: int = 0,
    meal_type: Optional[str] = None,
    refine: bool = False,
    token: Optional[str] = None,
) -> None:
    """Background task to process meal photo with AI vision cascade.
    Runs in isolated DB session to avoid blocking main request thread.

    `tz_offset_minutes` is the offset the upload came from: it places the
    "already eaten today" balance in the user's own day, so the numbers the
    nutritionist is given match the day view they are compared against.

    When `refine` is True the job is the second pass of a clarification answer:
    it is routed to `process_meal_refine_task` and never charges quota.

    Never raises: every failure path ends with the meal moved to FAILED so the
    frontend polling loop stops instead of spinning forever.
    """
    if refine:
        await process_meal_refine_task(meal_id, token or "", tz_offset_minutes, meal_type)
        return

    started_at = time.perf_counter()
    logger.info(f"[AI Task] Starting analysis for meal {meal_id}")

    async with async_session_maker() as db:
        meal = None
        try:
            result = await db.execute(select(Meal).where(Meal.id == meal_id))
            meal = result.scalar_one_or_none()
            if not meal:
                logger.error(f"[AI Task] Meal {meal_id} not found, nothing to analyze")
                return

            if not meal.photo_path or not os.path.exists(meal.photo_path):
                logger.error(f"[AI Task] Photo file missing for meal {meal_id}: {meal.photo_path}")
                await mark_meal_failed(
                    db,
                    meal_id,
                    "Photo file not found",
                    "Фото не найдено на сервере",
                )
                return

            effective_meal_type = meal.meal_type or normalize_meal_type(meal_type)
            if effective_meal_type:
                meal.meal_type = effective_meal_type
            meal.status = MealStatus.PROCESSING
            meal.error_message = None
            meal.updated_at = utcnow()
            await db.commit()
            logger.info(f"[AI Task] Meal {meal_id} marked as PROCESSING")

            context = await _load_meal_analysis_context(db, meal, tz_offset_minutes)

            clarification_enabled = await is_feature_enabled(
                db, FOOD_CLARIFICATION_ENABLED_KEY
            )
            habits_enabled = await is_feature_enabled(db, FOOD_HABITS_ENABLED_KEY)
            habit_context: Optional[str] = None
            habit_profiles: Optional[dict] = None
            if habits_enabled:
                try:
                    habits = await load_food_habits(
                        db,
                        meal.user_id,
                        min_score=HABIT_MIN_EFFECTIVE_SCORE,
                        limit=HABIT_TOP_LIMIT,
                    )
                    habit_context = build_habit_prompt_block(habits) or None
                    habit_profiles = await load_habit_profiles_map(db, meal.user_id)
                except Exception:
                    logger.warning("[Habits] Failed to load habit prior", exc_info=True)

            # Compress for AI (512px JPEG q60) in a worker thread so the
            # Pillow resize/encode does not block the event loop.
            try:
                base64_img = await run_in_threadpool(
                    _compress_image_for_ai, meal.photo_path
                )
            except UnidentifiedImageError:
                await record_error_best_effort(
                    source="server",
                    kind="meal_invalid_image",
                    message="Не удалось прочитать загруженное фото",
                    details={"meal_id": meal_id},
                )
                await mark_meal_failed(
                    db,
                    meal_id,
                    "Invalid image file",
                    "Не удалось прочитать фото. Попробуйте загрузить другое изображение.",
                )
                return

            logger.info(
                f"[AI Task] Image compressed successfully for meal {meal_id}: "
                f"{len(base64_img) // 1024} KB base64"
            )

            # Analyze with AI vision cascade, bounded as a whole
            logger.info(f"[AI Task] Calling ai_vision for meal {meal_id} (budget {AI_TASK_TIMEOUT}s)")
            try:
                analysis = await analyze_meal_photo(
                    base64_img,
                    user_notes=meal.notes,
                    meal_type=effective_meal_type,
                    timeout=AI_TASK_TIMEOUT,
                    enable_clarification=clarification_enabled,
                    habit_context=habit_context,
                    habit_profiles=habit_profiles,
                    **context,
                )
            except asyncio.TimeoutError:
                raise TimeoutError(
                    f"AI analysis exceeded {AI_TASK_TIMEOUT:.0f}s and was cancelled"
                ) from None
            logger.info(f"[AI Task] ai_vision returned a result for meal {meal_id}")

            # Claim the reservation before storing anything. A stale sweep or a
            # deletion may have released it while the model was busy; then this
            # result is no longer the one of record and must not overwrite the
            # row that already moved on.
            if meal.ai_quota_reserved:
                claimed = await claim_meal_ai_reservation(db, meal.id)
                if not claimed:
                    logger.warning(
                        f"[AI Task] Meal {meal_id} reservation was already "
                        "released, discarding the late result"
                    )
                    return
                meal.ai_quota_reserved = False

            clarification_payload = analysis.get("clarification")
            drop_reason = analysis.pop("clarification_drop_reason", None)
            _apply_analysis_to_meal(
                meal,
                analysis,
                context["persona"],
                meal_type=effective_meal_type,
                clarification_payload=clarification_payload,
            )

            # The analysis succeeded, so the reserved attempt becomes a spent
            # one and the generation is counted exactly once. Lock the user row
            # so a concurrent upload or retry serialises its counter update.
            await _invalidate_daily_summaries(
                db, meal.user_id, meal.eaten_at, tz_offset_minutes=tz_offset_minutes
            )
            quota_result = await db.execute(
                select(User)
                .where(User.id == meal.user_id)
                .with_for_update()
                .execution_options(populate_existing=True)
            )
            quota_user = quota_result.scalar_one_or_none()
            if quota_user:
                quota_user.total_ai_requests = (
                    quota_user.total_ai_requests or 0
                ) + 1

            await db.commit()
            elapsed = time.perf_counter() - started_at
            logger.info(
                f"[AI Task] Meal {meal_id} analysis completed successfully "
                f"in {elapsed:.1f}s: {meal.dish_name}"
            )

            # Best-effort habit update + product telemetry: a failure here must
            # never turn a finished analysis into a failed meal.
            try:
                local_date = (
                    local_day_of(meal.eaten_at, tz_offset_minutes)
                    if meal.eaten_at is not None
                    else None
                )
                if clarification_enabled:
                    if clarification_payload:
                        await record_habit_event(
                            db,
                            meal.user_id,
                            "clarification_asked",
                            meal_id=meal.id,
                            local_date=local_date,
                            payload=_clarification_event_payload(clarification_payload),
                        )
                    elif drop_reason:
                        await record_habit_event(
                            db,
                            meal.user_id,
                            "clarification_dropped",
                            meal_id=meal.id,
                            local_date=local_date,
                            payload={"reason": drop_reason, "dish_key": meal.dish_key},
                        )
                if habits_enabled and meal.dish_key:
                    habit = await record_meal_habit(db, meal)
                    if habit is not None:
                        await record_habit_event(
                            db,
                            meal.user_id,
                            "habit_learned",
                            meal_id=meal.id,
                            local_date=local_date,
                            payload={
                                "dish_key": habit.dish_key,
                                "seen_count": int(habit.seen_count or 0),
                                "effective_score": round(
                                    effective_score(habit.decayed_score, habit.last_seen_at), 2
                                ),
                            },
                        )
                await db.commit()
            except Exception:
                await db.rollback()
                logger.warning(
                    "[Habits] Post-analysis habit/event write failed for meal %s",
                    meal_id,
                    exc_info=True,
                )

            # The client is waiting on this meal: tell it the analysis is done
            # instead of letting it poll the status endpoint.
            await notify_meal_analysis_update(
                db,
                meal_id,
                MealStatus.COMPLETED,
                user_id=meal.user_id,
                dish_name=meal.dish_name,
                calories=meal.calories,
                protein_g=meal.protein_g,
                fat_g=meal.fat_g,
                carbs_g=meal.carbs_g,
            )

        except asyncio.TimeoutError:
            await record_error_best_effort(
                source="ai",
                kind="meal_analysis_timeout",
                message=f"Анализ фото превысил лимит {AI_TASK_TIMEOUT}s",
                details={"meal_id": meal_id, "timeout_seconds": AI_TASK_TIMEOUT},
            )
            await mark_meal_failed(db, meal_id, f"Timeout after {AI_TASK_TIMEOUT}s", "Анализ ИИ занял слишком много времени")
        except FileNotFoundError:
            await record_error_best_effort(
                source="server",
                kind="meal_photo_missing",
                message="Файл фото не найден на сервере",
                details={"meal_id": meal_id},
            )
            await mark_meal_failed(db, meal_id, "File not found", "Фото не найдено на сервере")
        except Exception as e:
            logger.exception(f"[AI Task] Meal {meal_id} failed: {e}")
            await record_error_best_effort(
                source="server",
                kind="meal_analysis_failed",
                message=f"{type(e).__name__}: {e}"[:2000],
                details={"meal_id": meal_id, "exception": type(e).__name__},
            )
            # The raw exception text goes to the logs only; the DB keeps a
            # generic message so a read of the row cannot leak internals.
            await mark_meal_failed(db, meal_id, STUCK_MEAL_ERROR, _user_facing_error(e))
        finally:
            # Ensure meal is not stuck in PROCESSING
            try:
                if meal is not None and meal.status == MealStatus.PROCESSING:
                    await db.rollback()
                    await mark_meal_failed(db, meal_id, "Task crashed", "Сбой сервера при анализе")
            except Exception:
                pass


async def _mark_refine_failed(meal_id: int, token: str, error: BaseException) -> None:
    """Fail-soft for the refine pass: keep provisional numbers, allow a retry."""
    try:
        async with async_session_maker() as db:
            result = await db.execute(
                select(Meal).where(Meal.id == meal_id).with_for_update()
            )
            meal = result.scalar_one_or_none()
            if meal is None:
                return
            current = meal.clarification or {}
            if current.get("state") != "refining" or current.get("refine_job_token") != token:
                return
            updated = dict(current)
            updated["state"] = "refine_failed"
            updated["refine_job_token"] = None
            updated["refine_failed_at"] = utcnow().isoformat()
            meal.clarification_json = json.dumps(updated, ensure_ascii=False)
            meal.updated_at = utcnow()
            await db.commit()
            # The user's answer is confirmed knowledge even when the refine
            # pass itself failed: remember the confirmed attributes so the
            # habit profile learns from it and a later retry does not double it.
            answer = current.get("answer") or {}
            answer_attrs = sanitize_attributes(answer.get("attributes") or {})
            if answer_attrs and not current.get("attributes_recorded"):
                try:
                    if await is_feature_enabled(db, FOOD_HABITS_ENABLED_KEY):
                        await record_confirmed_attributes(
                            db, meal, answer_attrs, source="clarification"
                        )
                        updated["attributes_recorded"] = True
                        meal.clarification_json = json.dumps(updated, ensure_ascii=False)
                        first_key = next(iter(answer_attrs))
                        await record_habit_event(
                            db,
                            meal.user_id,
                            "habit_attribute_confirmed",
                            meal_id=meal.id,
                            payload={
                                "dish_key": meal.dish_key,
                                "attribute": first_key,
                                "value": answer_attrs[first_key],
                                "source": "clarification_refine_failed",
                            },
                        )
                        await db.commit()
                except Exception:
                    await db.rollback()
                    logger.warning(
                        "[AI Refine] Failed to record confirmed attributes for meal %s",
                        meal_id,
                        exc_info=True,
                    )
            try:
                await record_habit_event(
                    db,
                    meal.user_id,
                    "clarification_failed",
                    meal_id=meal.id,
                    payload={"error_type": type(error).__name__},
                )
                await db.commit()
            except Exception:
                await db.rollback()
            await notify_meal_analysis_update(
                db,
                meal_id,
                MealStatus.COMPLETED,
                user_id=meal.user_id,
                dish_name=meal.dish_name,
                calories=meal.calories,
                protein_g=meal.protein_g,
                fat_g=meal.fat_g,
                carbs_g=meal.carbs_g,
            )
    except Exception:
        logger.warning("[AI Refine] Failed to mark meal %s as refine_failed", meal_id, exc_info=True)


async def process_meal_refine_task(
    meal_id: int,
    token: str,
    tz_offset_minutes: int = 0,
    meal_type: Optional[str] = None,
) -> None:
    """Second pass after a clarification answer: re-read the photo with the
    user's answer and update the provisional analysis in place.

    Quota rules: no new reservation, no `meal_ai_daily_count` increment and no
    `total_ai_requests` increment - this is the same meal generation. Any
    failure is fail-soft: the provisional numbers stay, the clarification moves
    to ``refine_failed`` and the user can retry from the card.
    """
    started_at = time.perf_counter()
    logger.info("[AI Refine] Starting refine for meal %s", meal_id)
    async with async_session_maker() as db:
        try:
            result = await db.execute(select(Meal).where(Meal.id == meal_id))
            meal = result.scalar_one_or_none()
            if not meal:
                return
            clarification = meal.clarification or {}
            if (
                clarification.get("state") != "refining"
                or clarification.get("refine_job_token") != token
            ):
                logger.info("[AI Refine] Meal %s job %s is stale, discarding", meal_id, token)
                return
            if not meal.photo_path or not os.path.exists(meal.photo_path):
                raise FileNotFoundError("Photo file not found")

            effective_meal_type = meal.meal_type or normalize_meal_type(meal_type)
            context = await _load_meal_analysis_context(db, meal, tz_offset_minutes)
            habits_enabled = await is_feature_enabled(db, FOOD_HABITS_ENABLED_KEY)
            habit_context: Optional[str] = None
            if habits_enabled:
                try:
                    habits = await load_food_habits(
                        db,
                        meal.user_id,
                        min_score=HABIT_MIN_EFFECTIVE_SCORE,
                        limit=HABIT_TOP_LIMIT,
                    )
                    habit_context = build_habit_prompt_block(habits) or None
                except Exception:
                    logger.warning("[Habits] Failed to load habit prior for refine", exc_info=True)

            base64_img = await run_in_threadpool(_compress_image_for_ai, meal.photo_path)
            refine_context = build_refine_context(clarification) or {}
            previous_analysis = refine_context.get("previous_analysis") or {}
            clarification_note = question_for_prompt(clarification)

            try:
                analysis = await analyze_meal_photo(
                    base64_img,
                    user_notes=meal.notes,
                    meal_type=effective_meal_type,
                    timeout=AI_TASK_TIMEOUT,
                    enable_clarification=False,
                    allow_clarification=False,
                    habit_context=habit_context,
                    previous_analysis=previous_analysis,
                    clarification_note=clarification_note,
                    **context,
                )
            except asyncio.TimeoutError:
                raise TimeoutError(
                    f"AI refine exceeded {AI_TASK_TIMEOUT:.0f}s and was cancelled"
                ) from None

            # Re-read under a row lock: the meal could have been deleted, edited
            # or answered again while the model was busy.
            locked_result = await db.execute(
                select(Meal).where(Meal.id == meal_id).with_for_update()
            )
            locked = locked_result.scalar_one_or_none()
            if locked is None:
                await db.rollback()
                return
            current = locked.clarification or {}
            if current.get("state") != "refining" or current.get("refine_job_token") != token:
                await db.rollback()
                logger.info("[AI Refine] Meal %s state changed during refine, discarding", meal_id)
                return

            old_macros = {
                "calories": float(locked.calories or 0.0),
                "protein_g": float(locked.protein_g or 0.0),
                "fat_g": float(locked.fat_g or 0.0),
                "carbs_g": float(locked.carbs_g or 0.0),
            }
            answer = current.get("answer") or {}
            answer_attrs = sanitize_attributes(answer.get("attributes") or {})
            answer_text = answer.get("text")
            if isinstance(answer_text, str) and answer_text.strip():
                existing_notes = (locked.notes or "").strip()
                if len(existing_notes) < 400:
                    locked.notes = (f"{existing_notes} {answer_text.strip()}".strip())[:500]

            recorded_before = bool(current.get("attributes_recorded"))
            updated = dict(current)
            updated["state"] = "refined"
            updated["resolved_at"] = utcnow().isoformat()
            updated["refine_job_token"] = None
            updated["previous_analysis"] = snapshot_analysis(analysis)
            updated["attributes_recorded"] = True

            _apply_analysis_to_meal(
                locked,
                analysis,
                context["persona"],
                meal_type=effective_meal_type,
                clarification_payload=updated,
                new_confirmed_attributes=answer_attrs,
            )
            await _invalidate_daily_summaries(
                db, locked.user_id, locked.eaten_at, tz_offset_minutes=tz_offset_minutes
            )
            await db.commit()
            elapsed = time.perf_counter() - started_at
            logger.info(
                "[AI Refine] Meal %s refined in %.1fs: %s",
                meal_id,
                elapsed,
                locked.dish_name,
            )

            # Confirmed attributes feed the habit profile; the event records
            # how far the answer moved the estimate.
            try:
                local_date = (
                    local_day_of(locked.eaten_at, tz_offset_minutes)
                    if locked.eaten_at is not None
                    else None
                )
                if habits_enabled and answer_attrs and not recorded_before:
                    await record_confirmed_attributes(
                        db, locked, answer_attrs, source="clarification"
                    )
                    for key, value in answer_attrs.items():
                        await record_habit_event(
                            db,
                            locked.user_id,
                            "habit_attribute_confirmed",
                            meal_id=locked.id,
                            local_date=local_date,
                            payload={
                                "dish_key": locked.dish_key,
                                "attribute": key,
                                "value": value,
                                "source": "clarification",
                            },
                        )
                await record_habit_event(
                    db,
                    locked.user_id,
                    "clarification_refined",
                    meal_id=locked.id,
                    local_date=local_date,
                    payload={
                        "delta_kcal": round(float(locked.calories or 0.0) - old_macros["calories"], 1),
                        "delta_protein_g": round(float(locked.protein_g or 0.0) - old_macros["protein_g"], 1),
                        "delta_fat_g": round(float(locked.fat_g or 0.0) - old_macros["fat_g"], 1),
                        "delta_carbs_g": round(float(locked.carbs_g or 0.0) - old_macros["carbs_g"], 1),
                        "duration_ms": int(elapsed * 1000),
                        "prompt_version": analysis.get("prompt_version"),
                    },
                )
                await db.commit()
            except Exception:
                await db.rollback()
                logger.warning("[AI Refine] Habit/event write failed for meal %s", meal_id, exc_info=True)

            await notify_meal_analysis_update(
                db,
                meal_id,
                MealStatus.COMPLETED,
                user_id=locked.user_id,
                dish_name=locked.dish_name,
                calories=locked.calories,
                protein_g=locked.protein_g,
                fat_g=locked.fat_g,
                carbs_g=locked.carbs_g,
            )

        except Exception as e:
            logger.exception("[AI Refine] Refine failed for meal %s: %s", meal_id, e)
            await db.rollback()
            await record_error_best_effort(
                source="ai",
                kind="meal_refine_failed",
                message=f"{type(e).__name__}: {e}"[:2000],
                details={"meal_id": meal_id, "exception": type(e).__name__},
            )
            await _mark_refine_failed(meal_id, token, e)


async def answer_meal_clarification(
    db: AsyncSession,
    meal_id: int,
    user_id: int,
    option_id: str,
    text: Optional[str] = None,
) -> tuple[Meal, Optional[str], dict, str]:
    """Apply a user's answer to a pending clarification under a row lock.

    Returns ``(meal, refine_token_or_none, answer_payload, state)``. A concrete
    non-assumed answer moves the state to ``refining`` and mints a job token;
    the assumption / "Не знаю" answers resolve the question immediately without
    an AI call. Raises ``ClarificationError`` on missing meal (404), already
    resolved question (409) or unknown option (422).
    """
    result = await db.execute(
        select(Meal)
        .where(Meal.id == meal_id, Meal.user_id == user_id)
        .with_for_update()
    )
    meal = result.scalar_one_or_none()
    if meal is None:
        raise ClarificationError("Meal not found", 404)
    updated = select_clarification_answer(
        meal.clarification, option_id, text
    )
    token: Optional[str] = None
    if updated.get("state") == "refining":
        token = uuid.uuid4().hex
        updated["refine_job_token"] = token
    else:
        updated["refine_job_token"] = None
    meal.clarification_json = json.dumps(updated, ensure_ascii=False)
    meal.updated_at = utcnow()
    await db.commit()
    await db.refresh(meal)
    return meal, token, updated["answer"], updated["state"]
