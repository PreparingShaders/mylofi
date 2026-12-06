import json
import logging
from datetime import date, datetime, timedelta, time, timezone
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, status, Query
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, func, or_
from sqlalchemy import Date

from app.db.session import get_db
from app.models import Feedback, FeedbackStatus, Meal, User, WorkoutSession, WorkoutSessionStatus
from app.schemas import (
    AdminFeedbackItem,
    AdminFeedbackListResponse,
    AdminFeedbackReply,
    AdminFeedbackUpdate,
    AdminUserItem,
    AdminUserDetail,
    AdminUserListResponse,
    AdminStatusUpdate,
    AdminPremiumUpdate,
    AdminQuotaResetResponse,
    AdminStats,
)
from app.api.deps import get_current_admin_user
from app.services.email import send_feedback_reply_email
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
        role=u.role,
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
    if payload.is_admin is not None:
        user.is_admin = payload.is_admin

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


@router.get("/stats", response_model=AdminStats)
async def get_admin_stats(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_admin_user),
):
    """System overview metrics."""
    total_users_result = await db.execute(select(func.count()).select_from(User))
    total_users = int(total_users_result.scalar() or 0)

    active_users_result = await db.execute(
        select(func.count()).select_from(User).where(User.is_active.is_(True))
    )
    active_users = int(active_users_result.scalar() or 0)

    total_workouts_result = await db.execute(
        select(func.count()).select_from(WorkoutSession)
    )
    total_workouts = int(total_workouts_result.scalar() or 0)

    today = date.today()
    active_today_result = await db.execute(
        select(func.count())
        .select_from(WorkoutSession)
        .where(func.cast(WorkoutSession.started_at, Date) == today)
    )
    active_today = int(active_today_result.scalar() or 0)

    total_meals_result = await db.execute(select(func.count()).select_from(Meal))
    total_meals = int(total_meals_result.scalar() or 0)

    failed_meals_result = await db.execute(
        select(func.count()).select_from(Meal).where(Meal.status == "failed")
    )
    failed_meals = int(failed_meals_result.scalar() or 0)

    ai_error_rate = total_meals > 0 and (failed_meals / total_meals * 100) or 0.0

    return AdminStats(
        total_users=total_users,
        active_users=active_users,
        total_workouts=total_workouts,
        active_today=active_today,
        total_meals=total_meals,
        ai_error_rate=round(ai_error_rate, 2),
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
    status: str | None = Query(None, description="Filter by status: new, resolved"),
    category: str | None = Query(None, description="Filter by category"),
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_admin_user),
):
    """List feedback items with pagination and filters."""
    stmt = select(Feedback)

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
