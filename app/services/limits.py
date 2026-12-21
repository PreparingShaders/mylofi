"""Feature gates for the Free vs PRO tiers.

Free tier quotas (the paid tier removes all of them):
- Meal photo AI recognition: 5 analyses per UTC day.
- Workout AI analysis: 1 per 7 days.
- Nutrition AI analysis: 1 per 7 days (manual daily-recap regeneration).
- Daily-recap history: the last 7 days only, older recaps are read-only.
- Combined AI analysis (Synergy): PRO only.

A user is PRO only while ``is_premium`` is true *and* ``premium_expires_at``
has not passed. The expiry is checked here instead of at every call site so a
lapsed subscription can never keep the paid features open. Every quota resets
from state stored on the ``User`` row, so the gates are evaluated against the
database rather than an in-process counter.
"""
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from typing import Optional

from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Meal, User, WorkoutTemplate
from app.core.timeutils import as_date as _as_date, as_utc_optional as _as_utc, utcnow as _utcnow

FREE_MEAL_AI_DAILY_LIMIT = 5
FREE_WEEKLY_AI_LIMIT = 1
AI_ANALYSIS_COOLDOWN_DAYS = 7
FREE_DAILY_SUMMARY_HISTORY_DAYS = 7


@dataclass(frozen=True)
class LimitDecision:
    """Outcome of a single feature gate check."""

    allowed: bool
    used: int
    limit: Optional[int]
    code: str
    message: str
    resets_at: Optional[datetime] = None

    @property
    def remaining(self) -> Optional[int]:
        if self.limit is None:
            return None
        return max(self.limit - self.used, 0)

    @property
    def percent_used(self) -> int:
        if not self.limit:
            return 0
        return min(round(self.used / self.limit * 100), 100)


def is_premium_active(user: User, now: Optional[datetime] = None) -> bool:
    """Whether the user currently holds the paid tier.

    ``is_premium`` alone is not enough: an admin grant writes an expiry, and a
    lapsed subscription must fall back to Free everywhere at once. A missing
    expiry is treated as a non-expiring grant so manual/legacy grants keep
    working, while a stored expiry is compared with the current instant.
    """
    if not bool(getattr(user, "is_premium", False)):
        return False
    expires = getattr(user, "premium_expires_at", None)
    if expires is None:
        return True
    expires_utc = _as_utc(expires)
    if expires_utc is None:
        return True
    moment = _as_utc(now) if now is not None else _utcnow()
    return moment < expires_utc


def _is_premium(user: User) -> bool:
    """``is_premium`` may still be None on a not-yet-flushed instance."""
    return is_premium_active(user)


def reset_daily_meal_counter(user: User, today: Optional[date] = None) -> bool:
    """Zero ``meal_ai_daily_count`` when the stored day is not today (UTC).

    Returns True when the counter was reset, so callers can persist the change.
    """
    current_day = today or _utcnow().date()
    last_day = _as_date(user.last_meal_ai_date)
    if last_day is not None and last_day == current_day:
        return False
    user.meal_ai_daily_count = 0
    user.last_meal_ai_date = current_day
    return last_day is not None


def can_use_meal_ai(user: User, today: Optional[date] = None) -> LimitDecision:
    """Free: 5 photo analyses per UTC day. PRO: unlimited."""
    if _is_premium(user):
        return LimitDecision(
            allowed=True,
            used=user.meal_ai_daily_count or 0,
            limit=None,
            code="meal_ai",
            message="PRO: безлимитный анализ фото",
        )

    reset_daily_meal_counter(user, today)
    used = user.meal_ai_daily_count or 0
    allowed = used < FREE_MEAL_AI_DAILY_LIMIT
    return LimitDecision(
        allowed=allowed,
        used=used,
        limit=FREE_MEAL_AI_DAILY_LIMIT,
        code="meal_ai",
        message=(
            "Дневной лимит распознавания блюд исчерпан. Обновится завтра или доступно в PRO"
            if not allowed
            else "Осталось распознаваний сегодня"
        ),
        resets_at=_next_utc_midnight(),
    )


def reserve_meal_ai(user: User, today: Optional[date] = None) -> None:
    """Take one photo analysis from the daily quota without charging it yet.

    The analysis may still fail, so this only reserves the attempt on the user
    counter. ``total_ai_requests`` deliberately stays untouched: it counts
    successful generations only, and moves in :func:`commit_meal_ai`.
    """
    reset_daily_meal_counter(user, today)
    user.meal_ai_daily_count = (user.meal_ai_daily_count or 0) + 1


def commit_meal_ai(user: User, meal: Meal) -> bool:
    """Finalise a reserved analysis: keep the quota and count the generation.

    Returns False when the meal was not reserved, which makes the call safe to
    repeat and safe for rows created before the reservation column existed. The
    caller owns the transaction, so the meal flag and the user counter commit
    together.
    """
    if not bool(getattr(meal, "ai_quota_reserved", False)):
        return False
    meal.ai_quota_reserved = False
    user.total_ai_requests = (getattr(user, "total_ai_requests", 0) or 0) + 1
    return True


def release_meal_ai(user: User, meal: Meal) -> bool:
    """Give a reserved analysis back after a failure, deletion or cleanup.

    Only a still-reserved meal is refunded, so a second call cannot decrement
    the counter twice. The counter never goes below zero: a desynchronised row
    is repaired rather than allowed to block the user.
    """
    if not bool(getattr(meal, "ai_quota_reserved", False)):
        return False
    meal.ai_quota_reserved = False
    user.meal_ai_daily_count = max((user.meal_ai_daily_count or 0) - 1, 0)
    return True


async def claim_meal_ai_reservation(db: AsyncSession, meal_id: int) -> bool:
    """Atomically take a reservation from reserved to spent.

    Success, terminal failure, deletion and stale cleanup all compete for the
    same meal row. The conditional UPDATE makes exactly one of them the winner:
    the caller that flips the flag from true to false owns the counter change
    (``+1`` to ``total_ai_requests`` on success, ``-1`` to
    ``meal_ai_daily_count`` on a refund). Everyone else gets ``False`` and must
    leave the counters alone, so a double refund is impossible even when the
    paths run concurrently.
    """
    result = await db.execute(
        update(Meal)
        .where(Meal.id == meal_id, Meal.ai_quota_reserved.is_(True))
        .values(ai_quota_reserved=False)
        .execution_options(synchronize_session="fetch")
    )
    return bool(result.rowcount)


def consume_meal_ai(user: User, today: Optional[date] = None) -> None:
    """Deprecated alias for :func:`reserve_meal_ai`.

    Kept for callers outside this repository. The old version also incremented
    ``total_ai_requests`` before the model answered, which charged failed
    analyses; the successful generation now does that via ``commit_meal_ai``.
    """
    reserve_meal_ai(user, today)


def consume_nutrition_ai(user: User, now: Optional[datetime] = None) -> None:
    """Record one manual nutrition-AI run against the weekly quota.

    ``total_ai_requests`` is incremented by the generation path itself, so it
    counts an actual model call rather than a denied or cached one.
    """
    user.last_nutrition_ai_analysis_at = now or _utcnow()


def _weekly_decision(
    user: User,
    last_used: Optional[datetime],
    code: str,
    limit_message: str,
    ok_message: str,
    now: Optional[datetime] = None,
) -> LimitDecision:
    if _is_premium(user):
        return LimitDecision(
            allowed=True,
            used=0 if last_used is None else 1,
            limit=None,
            code=code,
            message="PRO: безлимитный анализ",
        )

    moment = now or _utcnow()
    last = _as_utc(last_used)
    if last is None:
        used = 0
        available_at = None
    else:
        available_at = last + timedelta(days=AI_ANALYSIS_COOLDOWN_DAYS)
        used = 0 if moment >= available_at else 1

    allowed = used < FREE_WEEKLY_AI_LIMIT
    return LimitDecision(
        allowed=allowed,
        used=used,
        limit=FREE_WEEKLY_AI_LIMIT,
        code=code,
        message=limit_message if not allowed else ok_message,
        resets_at=available_at if not allowed else None,
    )


def can_run_workout_ai(user: User, now: Optional[datetime] = None) -> LimitDecision:
    """Free: 1 workout AI analysis per 7 days. PRO: unlimited."""
    return _weekly_decision(
        user,
        user.last_workout_ai_analysis_at,
        code="workout_ai",
        limit_message="ИИ-анализ тренировки доступен раз в 7 дней на Free. Доступно в PRO",
        ok_message="ИИ-анализ тренировки доступен",
        now=now,
    )


def can_run_nutrition_ai(user: User, now: Optional[datetime] = None) -> LimitDecision:
    """Free: 1 nutrition AI analysis per 7 days. PRO: unlimited."""
    return _weekly_decision(
        user,
        user.last_nutrition_ai_analysis_at,
        code="nutrition_ai",
        limit_message="ИИ-анализ питания доступен раз в 7 дней на Free. Доступно в PRO",
        ok_message="ИИ-анализ питания доступен",
        now=now,
    )


def can_generate_workout_program(
    user: User, now: Optional[datetime] = None
) -> LimitDecision:
    """Free: 1 AI workout program per 7 days. PRO: unlimited.

    A separate allowance from `workout_ai` (the post-workout analysis), so
    creating a plan never spends the verdict on the first workout of it.
    """
    return _weekly_decision(
        user,
        getattr(user, "last_workout_program_at", None),
        code="program_ai",
        limit_message="ИИ-план тренировок доступен раз в 7 дней на Free. Доступно в PRO",
        ok_message="ИИ-план тренировок доступен",
        now=now,
    )


def consume_workout_program(user: User, now: Optional[datetime] = None) -> None:
    """Record one successful AI program generation against the weekly quota."""
    user.last_workout_program_at = now or _utcnow()
    user.total_ai_requests = (getattr(user, "total_ai_requests", 0) or 0) + 1


def can_use_combined_ai(user: User) -> LimitDecision:
    """Combined AI analysis is PRO only."""
    premium = _is_premium(user)
    return LimitDecision(
        allowed=premium,
        used=0 if premium else 1,
        limit=None if premium else 0,
        code="combined_ai",
        message=(
            "Комбинированный ИИ-анализ доступен только в PRO"
            if not premium
            else "Комбинированный ИИ-анализ доступен"
        ),
    )


def _next_utc_midnight(now: Optional[datetime] = None) -> datetime:
    moment = now or _utcnow()
    start_of_day = moment.replace(hour=0, minute=0, second=0, microsecond=0)
    return start_of_day + timedelta(days=1)


async def lock_user_for_quota(db: AsyncSession, user_id: int) -> Optional[User]:
    """Load the user row with a row lock for a quota check-and-consume.

    ``can_use_meal_ai`` reads a counter and ``consume_meal_ai`` writes it back.
    Without a lock two concurrent uploads both read "4 used", both pass the
    check, and the daily limit of 5 is exceeded. Holding the row lock until the
    caller's commit serialises that read-modify-write per user.
    """
    result = await db.execute(
        select(User)
        .where(User.id == user_id)
        .with_for_update()
        # The caller may already hold this instance with a stale counter from
        # an earlier check; refresh it from the now-locked row.
        .execution_options(populate_existing=True)
    )
    return result.scalar_one_or_none()


async def count_workout_templates(db: AsyncSession, user_id: int) -> int:
    result = await db.execute(
        select(func.count()).select_from(WorkoutTemplate).where(WorkoutTemplate.user_id == user_id)
    )
    return int(result.scalar() or 0)


def build_usage_snapshot(
    user: User,
    template_count: int,
    now: Optional[datetime] = None,
) -> dict:
    """Assemble the usage payload rendered by the Profile page."""
    moment = now or _utcnow()
    premium = _is_premium(user)

    if not premium:
        reset_daily_meal_counter(user, moment.date())

    meal_ai = can_use_meal_ai(user, moment.date())
    workout_ai = can_run_workout_ai(user, moment)
    nutrition_ai = can_run_nutrition_ai(user, moment)
    program_ai = can_generate_workout_program(user, moment)
    combined_ai = can_use_combined_ai(user)

    def entry(decision: LimitDecision) -> dict:
        return {
            "code": decision.code,
            "used": decision.used,
            "limit": decision.limit,
            "remaining": decision.remaining,
            "percent_used": decision.percent_used,
            "allowed": decision.allowed,
            "message": decision.message,
            "resets_at": decision.resets_at,
        }

    return {
        "is_premium": premium,
        "plan": "PRO" if premium else "FREE",
        "meal_ai_daily_count": user.meal_ai_daily_count or 0,
        "last_meal_ai_date": user.last_meal_ai_date,
        "created_workouts_count": template_count,
        "limits": {
            "meal_ai": entry(meal_ai),
            "workout_ai": entry(workout_ai),
            "nutrition_ai": entry(nutrition_ai),
            "program_ai": entry(program_ai),
            "combined_ai": entry(combined_ai),
        },
    }


__all__ = [
    "FREE_MEAL_AI_DAILY_LIMIT",
    "FREE_WEEKLY_AI_LIMIT",
    "AI_ANALYSIS_COOLDOWN_DAYS",
    "FREE_DAILY_SUMMARY_HISTORY_DAYS",
    "LimitDecision",
    "is_premium_active",
    "reset_daily_meal_counter",
    "can_use_meal_ai",
    "consume_meal_ai",
    "reserve_meal_ai",
    "commit_meal_ai",
    "release_meal_ai",
    "claim_meal_ai_reservation",
    "consume_nutrition_ai",
    "can_run_workout_ai",
    "can_run_nutrition_ai",
    "can_generate_workout_program",
    "consume_workout_program",
    "can_use_combined_ai",
    "lock_user_for_quota",
    "count_workout_templates",
    "build_usage_snapshot",
]
