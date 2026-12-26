import json
import logging
from collections import defaultdict
from datetime import date, datetime, timedelta, time, timezone
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, Response, status, Query
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import delete, select, func, or_, and_
from sqlalchemy import Date

from app.db.session import get_db
from app.models import (
    ErrorLog,
    Feedback,
    FeedbackStatus,
    Meal,
    User,
    UserRole as ModelUserRole,
    WorkoutSession,
    WorkoutSessionExercise,
    WorkoutSessionStatus,
)
from app.schemas import (
    AdminAIMetrics,
    AdminAnalytics,
    AdminDeleteResponse,
    AdminErrorItem,
    AdminErrorListResponse,
    FeatureFlags,
    FeatureFlagUpdate,
    NewYearFeatureUpdate,
    AdminCountBucket,
    AdminDailyPoint,
    AdminFeedbackItem,
    AdminFeedbackListResponse,
    AdminFeedbackReply,
    AdminFeedbackUpdate,
    AdminTopExercise,
    AdminUserItem,
    AdminUserDetail,
    AdminUserListResponse,
    AdminStatusUpdate,
    AdminPremiumUpdate,
    AdminQuotaResetResponse,
    AdminStats,
    UserRole,
)
from app.api.deps import get_current_admin_user
from app.services.admin_metrics import collect_ai_metrics, collect_stats_highlights
from app.services.email import send_feedback_reply_email
from app.services.features import (
    FEATURE_FLAG_DEFAULTS,
    get_feature_flags,
    set_feature_flag,
    set_new_year_enabled,
)
from app.services.limits import is_premium_active

router = APIRouter()

logger = logging.getLogger(__name__)


async def _batch_user_stats(
    db: AsyncSession, user_ids: list[int]
) -> tuple[dict[int, int], dict[int, int], dict[int, datetime], dict[int, datetime]]:
    """Fetch per-user counts and latest timestamps for a page of users.

    Returns ``(meal_counts, completed_workout_counts, last_workout_ts,
    last_meal_ts)``, each keyed by user id. One ``GROUP BY`` per metric instead
    of a handful of queries per user, so listing a page of users stays a
    constant number of round-trips.
    """
    meal_counts: dict[int, int] = {}
    workout_counts: dict[int, int] = {}
    last_workout: dict[int, datetime] = {}
    last_meal: dict[int, datetime] = {}
    if not user_ids:
        return meal_counts, workout_counts, last_workout, last_meal

    meals_result = await db.execute(
        select(Meal.user_id, func.count(Meal.id))
        .where(Meal.user_id.in_(user_ids))
        .group_by(Meal.user_id)
    )
    for uid, count in meals_result.all():
        meal_counts[uid] = int(count or 0)

    workouts_result = await db.execute(
        select(WorkoutSession.user_id, func.count(WorkoutSession.id))
        .where(
            WorkoutSession.user_id.in_(user_ids),
            WorkoutSession.status == WorkoutSessionStatus.COMPLETED,
        )
        .group_by(WorkoutSession.user_id)
    )
    for uid, count in workouts_result.all():
        workout_counts[uid] = int(count or 0)

    # Latest workout timestamp: max(updated_at), falling back to max(created_at)
    # for users whose sessions never had updated_at set.
    updated_result = await db.execute(
        select(WorkoutSession.user_id, func.max(WorkoutSession.updated_at))
        .where(WorkoutSession.user_id.in_(user_ids))
        .group_by(WorkoutSession.user_id)
    )
    for uid, ts in updated_result.all():
        if ts is not None:
            last_workout[uid] = ts
    missing = [uid for uid in user_ids if uid not in last_workout]
    if missing:
        created_result = await db.execute(
            select(WorkoutSession.user_id, func.max(WorkoutSession.created_at))
            .where(WorkoutSession.user_id.in_(missing))
            .group_by(WorkoutSession.user_id)
        )
        for uid, ts in created_result.all():
            if ts is not None:
                last_workout[uid] = ts

    meals_latest_result = await db.execute(
        select(Meal.user_id, func.max(Meal.created_at))
        .where(Meal.user_id.in_(user_ids))
        .group_by(Meal.user_id)
    )
    for uid, ts in meals_latest_result.all():
        if ts is not None:
            last_meal[uid] = ts

    return meal_counts, workout_counts, last_workout, last_meal


def _effective_last_seen(
    u: User, last_workout_ts: Optional[datetime], last_meal_ts: Optional[datetime]
) -> Optional[datetime]:
    """Latest of the user's own activity stamps and the derived workout/meal ones."""
    candidates = []
    for value in (
        u.last_seen_at,
        u.last_workout_ai_analysis_at,
        u.last_nutrition_ai_analysis_at,
        last_workout_ts,
        last_meal_ts,
    ):
        if value is not None:
            candidates.append(
                value if value.tzinfo is not None else value.replace(tzinfo=timezone.utc)
            )
    if not candidates:
        return None
    return max(candidates)


def _user_common_fields(
    u: User, total_meals: int, completed_workouts: int, effective: Optional[datetime]
) -> dict:
    """Fields shared by ``AdminUserItem`` and ``AdminUserDetail``."""
    return dict(
        id=u.id,
        email=u.email,
        full_name=u.full_name,
        role=(UserRole.ADMIN if u.is_admin else UserRole.USER),
        is_active=u.is_active,
        is_admin=u.is_admin,
        is_premium=is_premium_active(u),
        premium_expires_at=u.premium_expires_at,
        meal_ai_daily_count=u.meal_ai_daily_count,
        created_workouts_count=u.created_workouts_count,
        last_seen_at=effective,
        total_meals_count=total_meals,
        completed_workouts_count=completed_workouts,
        total_ai_requests=u.total_ai_requests or 0,
        created_at=u.created_at,
        updated_at=u.updated_at,
    )


def _build_user_item_from_stats(u: User, stats) -> AdminUserItem:
    meal_counts, workout_counts, last_workout, last_meal = stats
    effective = _effective_last_seen(u, last_workout.get(u.id), last_meal.get(u.id))
    return AdminUserItem(
        **_user_common_fields(
            u, meal_counts.get(u.id, 0), workout_counts.get(u.id, 0), effective
        )
    )


def _build_user_detail_from_stats(u: User, stats) -> AdminUserDetail:
    meal_counts, workout_counts, last_workout, last_meal = stats
    effective = _effective_last_seen(u, last_workout.get(u.id), last_meal.get(u.id))
    return AdminUserDetail(
        **_user_common_fields(
            u, meal_counts.get(u.id, 0), workout_counts.get(u.id, 0), effective
        ),
        last_meal_ai_date=u.last_meal_ai_date,
        last_workout_ai_analysis_at=u.last_workout_ai_analysis_at,
        last_nutrition_ai_analysis_at=u.last_nutrition_ai_analysis_at,
    )


async def _build_user_item(db: AsyncSession, u: User) -> AdminUserItem:
    stats = await _batch_user_stats(db, [u.id])
    return _build_user_item_from_stats(u, stats)


async def _build_user_detail(db: AsyncSession, u: User) -> AdminUserDetail:
    stats = await _batch_user_stats(db, [u.id])
    return _build_user_detail_from_stats(u, stats)


@router.get("/users/{user_id}", response_model=AdminUserDetail)
async def get_user(
    user_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_admin_user),
):
    """Get detailed info for a single user."""
    result = await db.execute(select(User).where(User.id == user_id))
    user = result.scalar_one_or_none()
    if not user:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="User not found"
        )

    return await _build_user_detail(db, user)


@router.get("/users", response_model=AdminUserListResponse)
async def list_users(
    search: Optional[str] = Query(None, description="Search by email or full name"),
    is_active: Optional[bool] = Query(None, description="Filter by active status"),
    is_admin: Optional[bool] = Query(None, description="Filter by admin status"),
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_admin_user),
):
    """List users with pagination and search."""
    stmt = select(User).where(User.id != current_user.id)

    if search:
        stmt = stmt.where(
            or_(
                User.email.ilike(f"%{search}%"),
                User.full_name.ilike(f"%{search}%"),
            )
        )
    if is_active is not None:
        stmt = stmt.where(User.is_active == is_active)
    if is_admin is not None:
        stmt = stmt.where(User.is_admin == is_admin)

    total_result = await db.execute(select(func.count()).select_from(stmt.subquery()))
    total = int(total_result.scalar() or 0)

    stmt = (
        stmt.order_by(User.created_at.desc())
        .offset((page - 1) * page_size)
        .limit(page_size)
    )
    result = await db.execute(stmt)
    users = result.scalars().all()

    stats = await _batch_user_stats(db, [u.id for u in users])
    return AdminUserListResponse(
        items=[_build_user_item_from_stats(u, stats) for u in users],
        total=total,
        page=page,
        page_size=page_size,
    )


@router.patch("/users/{user_id}/status", response_model=AdminUserItem)
async def update_user_status(
    user_id: int,
    payload: AdminStatusUpdate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_admin_user),
):
    """Toggle user active or admin status."""
    if user_id == current_user.id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail="Cannot modify own status"
        )

    result = await db.execute(select(User).where(User.id == user_id))
    user = result.scalar_one_or_none()
    if not user:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="User not found"
        )

    if payload.is_active is not None:
        user.is_active = payload.is_active
        if not payload.is_active:
            user.token_version = int(getattr(user, "token_version", 0) or 0) + 1
    if payload.is_admin is not None:
        user.is_admin = payload.is_admin
        user.role = ModelUserRole.ADMIN if payload.is_admin else ModelUserRole.USER

    user.updated_at = datetime.now(timezone.utc)
    try:
        await db.commit()
    except Exception:
        await db.rollback()
        raise
    await db.refresh(user)

    return await _build_user_item(db, user)


def _extend_premium(user: User, days: int, now: datetime) -> None:
    """Extend a user's premium by ``days`` from ``max(now, existing_expiry)``.

    Granting never overwrites time the user has already paid for: the new
    expiry is measured from whichever is later, the current moment or the
    existing expiry.
    """
    base = now
    if user.premium_expires_at is not None:
        existing = user.premium_expires_at
        if existing.tzinfo is None:
            existing = existing.replace(tzinfo=timezone.utc)
        base = max(now, existing)
    user.is_premium = True
    user.premium_expires_at = base + timedelta(days=days)


@router.patch("/users/{user_id}/premium", response_model=AdminUserDetail)
async def update_user_premium(
    user_id: int,
    payload: AdminPremiumUpdate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_admin_user),
):
    """Grant or revoke premium subscription for a user.

    Granting extends the subscription from ``max(now, existing_expiry)``
    when the user already has an active (or future-dated) subscription,
    so granted days never overwrite time the user has already paid for.
    """
    result = await db.execute(select(User).where(User.id == user_id))
    user = result.scalar_one_or_none()
    if not user:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="User not found"
        )

    action = (payload.action or "").strip().lower()
    now = datetime.now(timezone.utc)

    if action == "revoke":
        user.is_premium = False
        user.premium_expires_at = None
    elif action == "grant_custom" or payload.start_date is not None or payload.end_date is not None:
        start_date = payload.start_date
        end_date = payload.end_date
        if start_date is None or end_date is None:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Start date and end date are both required",
            )
        if start_date > end_date:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Invalid date range: start_date must not be after end_date",
            )

        user.is_premium = True
        # End of day in UTC: access stays valid throughout the entire end date.
        user.premium_expires_at = datetime.combine(end_date, time.max, tzinfo=timezone.utc)
    else:
        days = payload.days
        if action == "grant_7":
            days = 7
        elif action == "grant_30":
            days = 30
        if days is None or days <= 0:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Invalid premium duration",
            )

        _extend_premium(user, days, now)

    user.updated_at = now
    await db.commit()
    await db.refresh(user)

    return await _build_user_detail(db, user)


@router.post("/users/{user_id}/reset-ai-quota", response_model=AdminQuotaResetResponse)
async def reset_ai_quota(
    user_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_admin_user),
):
    """Reset AI usage counters for a user."""
    result = await db.execute(select(User).where(User.id == user_id))
    user = result.scalar_one_or_none()
    if not user:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="User not found"
        )

    user.meal_ai_daily_count = 0
    user.last_meal_ai_date = None
    user.last_workout_ai_analysis_at = None
    user.last_nutrition_ai_analysis_at = None
    user.updated_at = datetime.now(timezone.utc)
    try:
        await db.commit()
    except Exception:
        await db.rollback()
        raise
    await db.refresh(user)

    return AdminQuotaResetResponse(
        id=user.id,
        email=user.email,
        meal_ai_daily_count=user.meal_ai_daily_count,
        last_meal_ai_date=user.last_meal_ai_date,
        last_workout_ai_analysis_at=user.last_workout_ai_analysis_at,
        last_nutrition_ai_analysis_at=user.last_nutrition_ai_analysis_at,
    )


def _utc_day_start(day: date) -> datetime:
    return datetime.combine(day, time.min, tzinfo=timezone.utc)


async def _count(db: AsyncSession, stmt) -> int:
    return int((await db.execute(stmt)).scalar() or 0)


async def _daily_series(
    db: AsyncSession,
    start_day: date,
    end_day: date,
) -> list[AdminDailyPoint]:
    """Build a zero-filled daily series for the admin charts.

    Every query groups by a UTC date and the result is merged into the prepared
    calendar. That keeps a quiet day visible as a zero instead of disappearing
    from the chart, which is exactly what an operator needs to notice.
    """
    days = [start_day + timedelta(days=offset) for offset in range((end_day - start_day).days + 1)]
    points = {day: AdminDailyPoint(date=day) for day in days}
    start_dt = _utc_day_start(start_day)
    end_dt = _utc_day_start(end_day + timedelta(days=1))

    def assign(column, field: str, extra_filter=None):
        return column, field, extra_filter

    user_day = func.cast(User.created_at, Date)
    meal_day = func.cast(Meal.eaten_at, Date)
    workout_day = func.cast(WorkoutSession.started_at, Date)
    completed_day = func.cast(WorkoutSession.completed_at, Date)
    failure_day = func.cast(Meal.updated_at, Date)
    feedback_day = func.cast(Feedback.created_at, Date)

    queries = [
        (
            select(user_day, func.count(User.id))
            .where(User.created_at >= start_dt, User.created_at < end_dt)
            .group_by(user_day),
            "new_users",
        ),
        (
            select(meal_day, func.count(Meal.id))
            .where(Meal.eaten_at >= start_dt, Meal.eaten_at < end_dt)
            .group_by(meal_day),
            "meals",
        ),
        (
            select(workout_day, func.count(WorkoutSession.id))
            .where(WorkoutSession.started_at >= start_dt, WorkoutSession.started_at < end_dt)
            .group_by(workout_day),
            "workouts",
        ),
        (
            select(completed_day, func.count(WorkoutSession.id))
            .where(
                WorkoutSession.status == WorkoutSessionStatus.COMPLETED,
                WorkoutSession.completed_at >= start_dt,
                WorkoutSession.completed_at < end_dt,
            )
            .group_by(completed_day),
            "completed_workouts",
        ),
        (
            select(failure_day, func.count(Meal.id))
            .where(
                Meal.status == "failed",
                Meal.updated_at >= start_dt,
                Meal.updated_at < end_dt,
            )
            .group_by(failure_day),
            "ai_failures",
        ),
        (
            select(feedback_day, func.count(Feedback.id))
            .where(Feedback.created_at >= start_dt, Feedback.created_at < end_dt)
            .group_by(feedback_day),
            "feedback",
        ),
    ]

    for stmt, field in queries:
        for row_day, count in (await db.execute(stmt)).all():
            point = points.get(row_day)
            if point is not None:
                setattr(point, field, int(count or 0))

    # A historical DAU cannot be reconstructed from users.last_seen_at, which
    # only keeps the latest visit. "Engaged" is therefore the number of distinct
    # users who logged a meal or started a workout that day.
    engaged: dict[date, set[int]] = defaultdict(set)
    for row_day, user_id in (
        await db.execute(
            select(meal_day, Meal.user_id)
            .where(Meal.eaten_at >= start_dt, Meal.eaten_at < end_dt)
            .distinct()
        )
    ).all():
        if row_day in points:
            engaged[row_day].add(user_id)
    for row_day, user_id in (
        await db.execute(
            select(workout_day, WorkoutSession.user_id)
            .where(WorkoutSession.started_at >= start_dt, WorkoutSession.started_at < end_dt)
            .distinct()
        )
    ).all():
        if row_day in points:
            engaged[row_day].add(user_id)
    for day, users in engaged.items():
        points[day].engaged_users = len(users)

    return [points[day] for day in days]


@router.get("/stats", response_model=AdminStats)
async def get_admin_stats(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_admin_user),
):
    """Dashboard KPIs plus a 14-day activity series."""
    now = datetime.now(timezone.utc)
    today = now.date()
    week_start_day = today - timedelta(days=6)
    month_start_day = today - timedelta(days=29)
    today_start = _utc_day_start(today)
    week_start = _utc_day_start(week_start_day)
    month_start = _utc_day_start(month_start_day)
    premium_expiry_filter = or_(
        User.premium_expires_at.is_(None),
        User.premium_expires_at > now,
    )
    premium_active_filter = and_(User.is_premium.is_(True), premium_expiry_filter)

    total_users = await _count(db, select(func.count()).select_from(User))
    active_users = await _count(
        db, select(func.count()).select_from(User).where(User.is_active.is_(True))
    )
    blocked_users = total_users - active_users

    new_users_today = await _count(
        db, select(func.count()).select_from(User).where(User.created_at >= today_start)
    )
    new_users_7d = await _count(
        db, select(func.count()).select_from(User).where(User.created_at >= week_start)
    )
    new_users_30d = await _count(
        db, select(func.count()).select_from(User).where(User.created_at >= month_start)
    )

    active_users_today = await _count(
        db, select(func.count()).select_from(User).where(User.last_seen_at >= today_start)
    )
    active_users_7d = await _count(
        db, select(func.count()).select_from(User).where(User.last_seen_at >= week_start)
    )
    active_users_30d = await _count(
        db, select(func.count()).select_from(User).where(User.last_seen_at >= month_start)
    )

    premium_users = await _count(
        db, select(func.count()).select_from(User).where(premium_active_filter)
    )
    premium_expiring_7d = await _count(
        db,
        select(func.count())
        .select_from(User)
        .where(
            premium_active_filter,
            User.premium_expires_at.is_not(None),
            User.premium_expires_at <= now + timedelta(days=7),
        ),
    )
    premium_conversion = round(premium_users / total_users * 100, 1) if total_users else 0.0

    total_workouts = await _count(db, select(func.count()).select_from(WorkoutSession))
    active_today = await _count(
        db,
        select(func.count())
        .select_from(WorkoutSession)
        .where(WorkoutSession.started_at >= today_start),
    )
    completed_workouts = await _count(
        db,
        select(func.count())
        .select_from(WorkoutSession)
        .where(WorkoutSession.status == WorkoutSessionStatus.COMPLETED),
    )
    cancelled_workouts = await _count(
        db,
        select(func.count())
        .select_from(WorkoutSession)
        .where(WorkoutSession.status == WorkoutSessionStatus.CANCELLED),
    )
    completed_workouts_today = await _count(
        db,
        select(func.count())
        .select_from(WorkoutSession)
        .where(
            WorkoutSession.status == WorkoutSessionStatus.COMPLETED,
            WorkoutSession.completed_at >= today_start,
        ),
    )
    completed_workouts_7d = await _count(
        db,
        select(func.count())
        .select_from(WorkoutSession)
        .where(
            WorkoutSession.status == WorkoutSessionStatus.COMPLETED,
            WorkoutSession.completed_at >= week_start,
        ),
    )
    active_workouts = await _count(
        db,
        select(func.count())
        .select_from(WorkoutSession)
        .where(WorkoutSession.status == WorkoutSessionStatus.ACTIVE),
    )
    finished_workouts = completed_workouts + cancelled_workouts
    workout_completion_rate = (
        round(completed_workouts / finished_workouts * 100, 1) if finished_workouts else 0.0
    )
    avg_workout_duration_raw = (
        await db.execute(
            select(func.avg(WorkoutSession.duration_seconds)).where(
                WorkoutSession.status == WorkoutSessionStatus.COMPLETED,
                WorkoutSession.duration_seconds.is_not(None),
            )
        )
    ).scalar()
    avg_workout_duration_seconds = int(avg_workout_duration_raw or 0)

    total_meals = await _count(db, select(func.count()).select_from(Meal))
    meals_today = await _count(
        db, select(func.count()).select_from(Meal).where(Meal.eaten_at >= today_start)
    )
    meals_7d = await _count(
        db, select(func.count()).select_from(Meal).where(Meal.eaten_at >= week_start)
    )
    failed_meals = await _count(
        db, select(func.count()).select_from(Meal).where(Meal.status == "failed")
    )
    pending_meals = await _count(
        db,
        select(func.count())
        .select_from(Meal)
        .where(Meal.status.in_(("pending", "processing"))),
    )
    completed_meals = await _count(
        db, select(func.count()).select_from(Meal).where(Meal.status == "completed")
    )
    analyzed_meals = completed_meals + failed_meals
    ai_error_rate = round(failed_meals / analyzed_meals * 100, 2) if analyzed_meals else 0.0
    ai_success_rate = round(completed_meals / analyzed_meals * 100, 2) if analyzed_meals else 0.0
    avg_meal_quality_raw = (
        await db.execute(
            select(func.avg(Meal.quality_score)).where(
                Meal.status == "completed",
                Meal.quality_score.is_not(None),
            )
        )
    ).scalar()
    avg_meal_quality = round(float(avg_meal_quality_raw or 0), 1)
    total_ai_requests = await _count(
        db, select(func.coalesce(func.sum(User.total_ai_requests), 0)).select_from(User)
    )

    feedback_total = await _count(db, select(func.count()).select_from(Feedback))
    feedback_new = await _count(
        db,
        select(func.count())
        .select_from(Feedback)
        .where(Feedback.status == FeedbackStatus.NEW.value),
    )
    feedback_unresolved = await _count(
        db,
        select(func.count())
        .select_from(Feedback)
        .where(Feedback.status != FeedbackStatus.RESOLVED.value),
    )
    feedback_pro_requests = await _count(
        db,
        select(func.count())
        .select_from(Feedback)
        .where(Feedback.category == "pro_request"),
    )

    series = await _daily_series(db, today - timedelta(days=13), today)
    highlights = await collect_stats_highlights(
        db, today_start=today_start, week_start=week_start
    )

    return AdminStats(
        total_users=total_users,
        active_users=active_users,
        blocked_users=blocked_users,
        new_users_today=new_users_today,
        new_users_7d=new_users_7d,
        new_users_30d=new_users_30d,
        active_users_today=active_users_today,
        active_users_7d=active_users_7d,
        active_users_30d=active_users_30d,
        premium_users=premium_users,
        premium_expiring_7d=premium_expiring_7d,
        premium_conversion=premium_conversion,
        total_workouts=total_workouts,
        active_today=active_today,
        completed_workouts=completed_workouts,
        completed_workouts_today=completed_workouts_today,
        completed_workouts_7d=completed_workouts_7d,
        active_workouts=active_workouts,
        workout_completion_rate=workout_completion_rate,
        avg_workout_duration_seconds=avg_workout_duration_seconds,
        total_meals=total_meals,
        meals_today=meals_today,
        meals_7d=meals_7d,
        failed_meals=failed_meals,
        pending_meals=pending_meals,
        ai_error_rate=ai_error_rate,
        ai_success_rate=ai_success_rate,
        avg_meal_quality=avg_meal_quality,
        total_ai_requests=total_ai_requests,
        feedback_total=feedback_total,
        feedback_new=feedback_new,
        feedback_unresolved=feedback_unresolved,
        feedback_pro_requests=feedback_pro_requests,
        series=series,
        **highlights,
    )


@router.get("/analytics", response_model=AdminAnalytics)
async def get_admin_analytics(
    days: int = Query(14, ge=7, le=90),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_admin_user),
):
    """Deeper engagement, AI-health and support metrics for the Analytics tab."""
    now = datetime.now(timezone.utc)
    today = now.date()
    start_day = today - timedelta(days=days - 1)
    start = _utc_day_start(start_day)

    series = await _daily_series(db, start_day, today)

    users_with_meals = await _count(
        db,
        select(func.count(func.distinct(Meal.user_id))).where(Meal.eaten_at >= start),
    )
    users_with_workouts = await _count(
        db,
        select(func.count(func.distinct(WorkoutSession.user_id))).where(
            WorkoutSession.status == WorkoutSessionStatus.COMPLETED,
            WorkoutSession.completed_at >= start,
        ),
    )
    period_meals = await _count(
        db, select(func.count()).select_from(Meal).where(Meal.eaten_at >= start)
    )
    period_workouts = await _count(
        db,
        select(func.count())
        .select_from(WorkoutSession)
        .where(
            WorkoutSession.status == WorkoutSessionStatus.COMPLETED,
            WorkoutSession.completed_at >= start,
        ),
    )
    avg_meals_per_user = round(period_meals / users_with_meals, 1) if users_with_meals else 0.0
    avg_workouts_per_user = (
        round(period_workouts / users_with_workouts, 1) if users_with_workouts else 0.0
    )

    cancelled = await _count(
        db,
        select(func.count())
        .select_from(WorkoutSession)
        .where(
            WorkoutSession.status == WorkoutSessionStatus.CANCELLED,
            WorkoutSession.started_at >= start,
        ),
    )
    finished = period_workouts + cancelled
    completion_rate = round(period_workouts / finished * 100, 1) if finished else 0.0
    avg_duration_raw = (
        await db.execute(
            select(func.avg(WorkoutSession.duration_seconds)).where(
                WorkoutSession.status == WorkoutSessionStatus.COMPLETED,
                WorkoutSession.completed_at >= start,
                WorkoutSession.duration_seconds.is_not(None),
            )
        )
    ).scalar()
    avg_duration = int(avg_duration_raw or 0)

    completed_meals = await _count(
        db,
        select(func.count())
        .select_from(Meal)
        .where(Meal.eaten_at >= start, Meal.status == "completed"),
    )
    failed_meals = await _count(
        db,
        select(func.count())
        .select_from(Meal)
        .where(Meal.eaten_at >= start, Meal.status == "failed"),
    )
    analyzed = completed_meals + failed_meals
    ai_success_rate = round(completed_meals / analyzed * 100, 1) if analyzed else 0.0
    avg_quality_raw = (
        await db.execute(
            select(func.avg(Meal.quality_score)).where(
                Meal.eaten_at >= start,
                Meal.status == "completed",
                Meal.quality_score.is_not(None),
            )
        )
    ).scalar()
    avg_quality = round(float(avg_quality_raw or 0), 1)

    quota_users_at_limit = await _count(
        db,
        select(func.count())
        .select_from(User)
        .where(
            User.is_premium.is_(False),
            User.last_meal_ai_date == today,
            User.meal_ai_daily_count >= 5,
        ),
    )

    top_rows = (
        await db.execute(
            select(
                WorkoutSessionExercise.name,
                func.count(func.distinct(WorkoutSessionExercise.session_id)).label("sessions"),
            )
            .join(
                WorkoutSession,
                WorkoutSession.id == WorkoutSessionExercise.session_id,
            )
            .where(
                WorkoutSession.status == WorkoutSessionStatus.COMPLETED,
                WorkoutSession.completed_at >= start,
            )
            .group_by(WorkoutSessionExercise.name)
            .order_by(func.count(func.distinct(WorkoutSessionExercise.session_id)).desc())
            .limit(8)
        )
    ).all()
    top_exercises = [
        AdminTopExercise(name=str(name), sessions=int(sessions or 0))
        for name, sessions in top_rows
    ]

    category_rows = (
        await db.execute(
            select(Feedback.category, func.count(Feedback.id))
            .where(Feedback.created_at >= start)
            .group_by(Feedback.category)
        )
    ).all()
    status_rows = (
        await db.execute(
            select(Feedback.status, func.count(Feedback.id))
            .where(Feedback.created_at >= start)
            .group_by(Feedback.status)
        )
    ).all()

    return AdminAnalytics(
        period_days=days,
        generated_at=now,
        series=series,
        users_with_meals=users_with_meals,
        users_with_workouts=users_with_workouts,
        avg_meals_per_user=avg_meals_per_user,
        avg_workouts_per_user=avg_workouts_per_user,
        avg_workout_duration_seconds=avg_duration,
        workout_completion_rate=completion_rate,
        ai_success_rate=ai_success_rate,
        avg_meal_quality=avg_quality,
        quota_users_at_limit=quota_users_at_limit,
        top_exercises=top_exercises,
        feedback_by_category=[
            AdminCountBucket(key=str(key), count=int(count or 0))
            for key, count in category_rows
        ],
        feedback_by_status=[
            AdminCountBucket(key=str(key), count=int(count or 0))
            for key, count in status_rows
        ],
    )


# ===== Feedback Admin Routes =====
async def _build_feedback_item(
    db: AsyncSession, f: Feedback, user_email: str | None = None
) -> AdminFeedbackItem:
    # When the caller already resolved the email (the list path batches one
    # lookup for the whole page), use it instead of a per-row query.
    if user_email is None and f.user_id:
        result = await db.execute(select(User).where(User.id == f.user_id))
        user = result.scalar_one_or_none()
        if user:
            user_email = user.email
    return AdminFeedbackItem(
        id=f.id,
        email=f.email,
        category=f.category,
        message=f.message,
        images=json.loads(f.images) if f.images else None,
        status=f.status,
        user_id=f.user_id,
        user_email=user_email,
        created_at=f.created_at,
    )


@router.get("/feedback", response_model=AdminFeedbackListResponse)
async def list_feedback(
    search: str | None = Query(None, description="Search by email or message"),
    status: str | None = Query(None, description="Filter by status: new, resolved"),
    category: str | None = Query(None, description="Filter by category"),
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_admin_user),
):
    """List feedback items with pagination and filters."""
    stmt = select(Feedback)

    if search:
        pattern = f"%{search.strip()}%"
        stmt = stmt.where(
            or_(
                Feedback.email.ilike(pattern),
                Feedback.message.ilike(pattern),
                Feedback.category.ilike(pattern),
            )
        )
    if status:
        stmt = stmt.where(Feedback.status == status)
    if category:
        stmt = stmt.where(Feedback.category == category)

    total_result = await db.execute(select(func.count()).select_from(stmt.subquery()))
    total = int(total_result.scalar() or 0)

    stmt = (
        stmt.order_by(Feedback.created_at.desc())
        .offset((page - 1) * page_size)
        .limit(page_size)
    )
    result = await db.execute(stmt)
    feedback_items = result.scalars().all()

    # Resolve every linked user's email in one query instead of one per row.
    user_ids = {f.user_id for f in feedback_items if f.user_id}
    email_map: dict[int, str] = {}
    if user_ids:
        user_result = await db.execute(
            select(User.id, User.email).where(User.id.in_(user_ids))
        )
        email_map = {uid: email for uid, email in user_result.all()}

    return AdminFeedbackListResponse(
        items=[await _build_feedback_item(db, f, email_map.get(f.user_id)) for f in feedback_items],
        total=total,
        page=page,
        page_size=page_size,
    )


@router.get("/feedback/{feedback_id}", response_model=AdminFeedbackItem)
async def get_feedback(
    feedback_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_admin_user),
):
    """Get a single feedback item by id for the detail modal."""
    result = await db.execute(select(Feedback).where(Feedback.id == feedback_id))
    feedback = result.scalar_one_or_none()
    if not feedback:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Feedback not found"
        )
    return await _build_feedback_item(db, feedback)


@router.patch("/feedback/{feedback_id}", response_model=AdminFeedbackItem)
async def update_feedback(
    feedback_id: int,
    payload: AdminFeedbackUpdate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_admin_user),
):
    """Update feedback status and optionally grant PRO to the associated user."""
    result = await db.execute(select(Feedback).where(Feedback.id == feedback_id))
    feedback = result.scalar_one_or_none()
    if not feedback:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Feedback not found"
        )

    # Update status if provided
    if payload.status is not None:
        feedback.status = payload.status.value

    # Grant PRO if requested
    if payload.grant_pro:
        target_user = None
        if feedback.user_id:
            result = await db.execute(select(User).where(User.id == feedback.user_id))
            target_user = result.scalar_one_or_none()
        elif feedback.email:
            result = await db.execute(select(User).where(User.email == feedback.email))
            target_user = result.scalar_one_or_none()

        if target_user:
            # Extend from max(now, existing_expiry) - never overwrite paid time.
            now = datetime.now(timezone.utc)
            _extend_premium(target_user, 30, now)
            target_user.updated_at = now

    try:
        await db.commit()
    except Exception:
        await db.rollback()
        raise
    await db.refresh(feedback)

    return await _build_feedback_item(db, feedback)


@router.post("/feedback/{feedback_id}/reply", response_model=AdminFeedbackItem)
async def reply_feedback(
    feedback_id: int,
    payload: AdminFeedbackReply,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_admin_user),
):
    """Send an email reply to a feedback item and mark it resolved."""
    result = await db.execute(select(Feedback).where(Feedback.id == feedback_id))
    feedback = result.scalar_one_or_none()
    if not feedback:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Feedback not found"
        )

    # Recipient email: the feedback's own email takes precedence, falling back
    # to the linked user's email (registered users vs landing guests).
    recipient_email = feedback.email or None
    if not recipient_email and feedback.user_id:
        user_result = await db.execute(select(User).where(User.id == feedback.user_id))
        user = user_result.scalar_one_or_none()
        if user:
            recipient_email = user.email

    if not recipient_email:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="No email address to reply to",
        )

    # Best-effort email delivery: a failure is logged but still resolves the ticket.
    await send_feedback_reply_email(recipient_email, payload.reply_text)

    feedback.status = FeedbackStatus.RESOLVED.value
    try:
        await db.commit()
    except Exception:
        await db.rollback()
        raise
    await db.refresh(feedback)

    return await _build_feedback_item(db, feedback)


@router.get("/features", response_model=FeatureFlags)
async def get_admin_features(
    response: Response,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_admin_user),
):
    """Return global presentation switches for the admin panel."""
    response.headers["Cache-Control"] = "no-store"
    flags = await get_feature_flags(db)
    return FeatureFlags(**flags)


@router.patch("/features/new-year", response_model=FeatureFlags)
async def update_new_year_feature(
    payload: NewYearFeatureUpdate,
    response: Response,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_admin_user),
):
    """Enable or disable the seasonal New Year layer for every user."""
    response.headers["Cache-Control"] = "no-store"
    flags = await set_new_year_enabled(db, payload.enabled)
    return FeatureFlags(**flags)


@router.patch("/features/{key}", response_model=FeatureFlags)
async def update_feature_flag(
    key: str,
    payload: FeatureFlagUpdate,
    response: Response,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_admin_user),
):
    """Enable or disable any known global feature flag."""
    response.headers["Cache-Control"] = "no-store"
    if key not in FEATURE_FLAG_DEFAULTS:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Unknown feature flag"
        )
    flags = await set_feature_flag(db, key, payload.enabled)
    return FeatureFlags(**flags)


# ===== AI telemetry =====
@router.get("/ai-metrics", response_model=AdminAIMetrics)
async def get_admin_ai_metrics(
    days: int = Query(14, ge=1, le=90),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_admin_user),
):
    """Which model answers each AI task, how fast, and what failed.

    Built from ``ai_call_logs``: every upstream attempt of the shared model
    cascade is one row, tagged with the task key (meal, daily_summary, ...).
    """
    payload = await collect_ai_metrics(db, days)
    return AdminAIMetrics(**payload)


# ===== Error log =====
@router.get("/errors", response_model=AdminErrorListResponse)
async def list_errors(
    source: str | None = Query(None, description="Filter by source: client, network, ai, server"),
    kind: str | None = Query(None, description="Filter by error kind"),
    search: str | None = Query(None, description="Search by message, path or user agent"),
    days: int | None = Query(None, ge=1, le=365, description="Only errors from the last N days"),
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_admin_user),
):
    """List collected application, network and AI errors with filters."""
    now = datetime.now(timezone.utc)
    base_conditions = []
    if search and search.strip():
        pattern = f"%{search.strip()}%"
        base_conditions.append(
            or_(
                ErrorLog.message.ilike(pattern),
                ErrorLog.kind.ilike(pattern),
                ErrorLog.path.ilike(pattern),
                ErrorLog.user_agent.ilike(pattern),
            )
        )
    if days is not None:
        base_conditions.append(ErrorLog.created_at >= now - timedelta(days=days))

    conditions = list(base_conditions)
    if source:
        conditions.append(ErrorLog.source == source)
    if kind:
        conditions.append(ErrorLog.kind == kind)

    total = await _count(
        db, select(func.count()).select_from(ErrorLog).where(*conditions)
    )

    rows = (
        await db.execute(
            select(ErrorLog)
            .where(*conditions)
            .order_by(ErrorLog.created_at.desc(), ErrorLog.id.desc())
            .offset((page - 1) * page_size)
            .limit(page_size)
        )
    ).scalars().all()

    # Resolve linked user emails and recurrence counts for the page in one query each.
    user_ids = {row.user_id for row in rows if row.user_id}
    email_map: dict[int, str] = {}
    if user_ids:
        user_rows = await db.execute(select(User.id, User.email).where(User.id.in_(user_ids)))
        email_map = {uid: email for uid, email in user_rows.all()}

    fingerprints = {row.fingerprint for row in rows}
    occurrence_map: dict[str, int] = {}
    if fingerprints:
        occ_rows = await db.execute(
            select(ErrorLog.fingerprint, func.count(ErrorLog.id))
            .where(ErrorLog.fingerprint.in_(fingerprints))
            .group_by(ErrorLog.fingerprint)
        )
        occurrence_map = {fp: int(count or 0) for fp, count in occ_rows.all()}

    by_source = [
        AdminCountBucket(key=str(key), count=int(count or 0))
        for key, count in (
            await db.execute(
                select(ErrorLog.source, func.count(ErrorLog.id))
                .where(*base_conditions)
                .group_by(ErrorLog.source)
                .order_by(func.count(ErrorLog.id).desc())
            )
        ).all()
    ]
    kind_conditions = list(base_conditions)
    if source:
        kind_conditions.append(ErrorLog.source == source)
    by_kind = [
        AdminCountBucket(key=str(key), count=int(count or 0))
        for key, count in (
            await db.execute(
                select(ErrorLog.kind, func.count(ErrorLog.id))
                .where(*kind_conditions)
                .group_by(ErrorLog.kind)
                .order_by(func.count(ErrorLog.id).desc())
                .limit(12)
            )
        ).all()
    ]
    last_24h = await _count(
        db,
        select(func.count())
        .select_from(ErrorLog)
        .where(ErrorLog.created_at >= now - timedelta(hours=24)),
    )
    total_all = await _count(db, select(func.count()).select_from(ErrorLog))

    return AdminErrorListResponse(
        items=[
            AdminErrorItem(
                id=row.id,
                source=row.source,
                level=row.level,
                kind=row.kind,
                message=row.message,
                details=row.details,
                fingerprint=row.fingerprint,
                path=row.path,
                method=row.method,
                status_code=row.status_code,
                user_id=row.user_id,
                user_email=email_map.get(row.user_id) if row.user_id else None,
                user_agent=row.user_agent,
                occurrences=occurrence_map.get(row.fingerprint, 1),
                created_at=row.created_at,
            )
            for row in rows
        ],
        total=total,
        page=page,
        page_size=page_size,
        by_source=by_source,
        by_kind=by_kind,
        last_24h=last_24h,
        total_all=total_all,
    )


@router.delete("/errors/{error_id}", response_model=AdminDeleteResponse)
async def delete_error(
    error_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_admin_user),
):
    """Delete a single error log row."""
    result = await db.execute(select(ErrorLog).where(ErrorLog.id == error_id))
    row = result.scalar_one_or_none()
    if row is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Error log entry not found"
        )
    await db.delete(row)
    await db.commit()
    return AdminDeleteResponse(deleted=1)


@router.delete("/errors", response_model=AdminDeleteResponse)
async def clear_errors(
    older_than_days: int | None = Query(
        None, ge=0, le=3650, description="Delete only entries older than N days; omit to clear all"
    ),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_admin_user),
):
    """Clear the error log, optionally keeping recent entries."""
    stmt = delete(ErrorLog)
    if older_than_days is not None:
        cutoff = datetime.now(timezone.utc) - timedelta(days=older_than_days)
        stmt = stmt.where(ErrorLog.created_at < cutoff)
    result = await db.execute(stmt)
    await db.commit()
    return AdminDeleteResponse(deleted=int(result.rowcount or 0))
