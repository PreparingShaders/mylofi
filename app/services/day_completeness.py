"""Detect days that look incompletely logged and let the user confirm or deny.

A user who logs five meals Monday-Friday and only a cake on Saturday leaves a
day that *looks* like a huge deficit. Treating that as fact poisons averages,
trends, day recaps and habit patterns. The detector therefore marks such a day
as ``suspected_partial`` (a hypothesis, never a fact) and excludes it from
day-level statistics until the user resolves it:

* ``complete_confirmed`` - "всё так и было": the day counts as complete;
* ``partial_confirmed`` - "не всё записал": excluded from averages/patterns.

Classification is pure and deterministic (``classify_days``) so the rules are
covered by unit tests without a database; the async loaders only group meals
by local day and read the user's marks.
"""

from __future__ import annotations

import logging
from datetime import date, datetime, timedelta
from statistics import median
from typing import Any, Optional

from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.timeutils import as_utc_optional, utcnow
from app.models import DailySummary, Meal, MealStatus, NutritionDayMark
from app.services.habit_events import record_habit_event_once

logger = logging.getLogger(__name__)

# Baseline window before the evaluated day and minimum data to trust it.
BASELINE_WINDOW_DAYS = 28
MIN_BASELINE_DAYS = 3
MIN_BASELINE_MEALS = 5
# Thresholds (see docs/nutrition-habits-plan.md §6.2).
LOW_COVERAGE_MEALS_RATIO = 0.4
LOW_COVERAGE_CALORIES_RATIO = 0.6
LOW_CALORIES_RATIO = 0.35

STATUS_COMPLETE = "complete"
STATUS_SUSPECTED = "suspected_partial"
STATUS_PARTIAL_CONFIRMED = "partial_confirmed"
STATUS_COMPLETE_CONFIRMED = "complete_confirmed"
STATUS_NO_BASELINE = "no_baseline"
STATUS_IN_PROGRESS = "in_progress"

MARK_COMPLETE = "complete_confirmed"
MARK_PARTIAL = "partial_confirmed"
VALID_MARKS = (MARK_COMPLETE, MARK_PARTIAL)

REASON_LOW_COVERAGE = "low_coverage"
REASON_LOW_CALORIES = "low_calories"
REASON_EMPTY = "empty"

# Statuses excluded from day-level averages and patterns.
EXCLUDED_FROM_STATS = (STATUS_SUSPECTED, STATUS_PARTIAL_CONFIRMED)


def _round1(value: float) -> float:
    return round(float(value), 1)


def empty_day_bucket() -> dict[str, Any]:
    return {
        "meals_count": 0,
        "calories": 0.0,
        "protein_g": 0.0,
        "fat_g": 0.0,
        "carbs_g": 0.0,
        "fiber_g": 0.0,
        "sugar_g": 0.0,
        "sodium_mg": 0.0,
    }


def plural_ru(n: int, one: str, few: str, many: str) -> str:
    number = abs(int(n))
    if number % 10 == 1 and number % 100 != 11:
        return one
    if number % 10 in (2, 3, 4) and number % 100 not in (12, 13, 14):
        return few
    return many


def build_baseline(
    daily_stats: dict[date, dict[str, Any]],
    marks: Optional[dict[date, str]] = None,
    targets: Optional[dict[str, Any]] = None,
) -> Optional[dict[str, float]]:
    """Median meals/calories over logged days; None when there is too little data."""
    marks = marks or {}
    logged = [
        bucket
        for day, bucket in daily_stats.items()
        if int(bucket.get("meals_count") or 0) > 0 and marks.get(day) != MARK_PARTIAL
    ]
    if len(logged) < MIN_BASELINE_DAYS:
        return None
    total_meals = sum(int(bucket.get("meals_count") or 0) for bucket in logged)
    if total_meals < MIN_BASELINE_MEALS:
        return None
    typical_meals = float(median(int(bucket.get("meals_count") or 0) for bucket in logged))
    typical_calories = float(median(float(bucket.get("calories") or 0.0) for bucket in logged))
    target_calories = None
    if isinstance(targets, dict):
        raw_target = targets.get("target_calories")
        if isinstance(raw_target, (int, float)) and not isinstance(raw_target, bool) and raw_target > 0:
            target_calories = float(raw_target)
    reference_calories = target_calories or typical_calories
    if reference_calories <= 0:
        return None
    return {
        "typical_meals": typical_meals,
        "typical_calories": typical_calories,
        "reference_calories": reference_calories,
        "has_target": bool(target_calories),
    }


def _entry(
    *,
    status: str,
    suspected: bool,
    reasons: list[str],
    bucket: dict[str, Any],
    baseline: Optional[dict[str, float]],
) -> dict[str, Any]:
    return {
        "status": status,
        "suspected": suspected,
        "reasons": reasons,
        "meals_count": int(bucket.get("meals_count") or 0),
        "calories": _round1(bucket.get("calories") or 0.0),
        "typical_meals": round(baseline["typical_meals"], 1) if baseline else None,
        "typical_calories": round(baseline["typical_calories"], 1) if baseline else None,
        "reference_calories": round(baseline["reference_calories"], 1) if baseline else None,
        "hint": None,
    }


def build_hint(entry: dict[str, Any]) -> str:
    """Gentle Russian explanation for a suspected incomplete day."""
    status = entry.get("status")
    if status not in EXCLUDED_FROM_STATS:
        return ""
    reasons = set(entry.get("reasons") or [])
    meals_count = int(entry.get("meals_count") or 0)
    calories = int(round(float(entry.get("calories") or 0.0)))
    if REASON_EMPTY in reasons or meals_count == 0:
        return (
            "В этот день нет ни одного приёма пищи. Если ты ел(а) в этот день, "
            "добавь еду — иначе итоги недели будут неточными."
        )
    dishes_word = plural_ru(meals_count, "блюдо", "блюда", "блюд")
    typical_meals = entry.get("typical_meals")
    typical_calories = entry.get("typical_calories")
    usual = ""
    if typical_meals:
        meals_num = int(round(float(typical_meals)))
        usual = f" — обычно у тебя {meals_num} {plural_ru(meals_num, 'приём', 'приёма', 'приёмов')} пищи"
        if typical_calories:
            usual += f" и около {int(round(float(typical_calories)))} ккал"
    return (
        f"Похоже, в этот день записано не всё: {meals_count} {dishes_word} на {calories} ккал{usual}. "
        "Если это была вся еда, подтверди день; если нет — добавь остальное, "
        "чтобы итоги недели были точными."
    )


def classify_days(
    daily_stats: dict[date, dict[str, Any]],
    marks: Optional[dict[date, str]] = None,
    targets: Optional[dict[str, Any]] = None,
    *,
    today: Optional[date] = None,
) -> dict[date, dict[str, Any]]:
    """Classify every day in ``daily_stats`` (pure function).

    ``today`` (the user's local current date) is never flagged: the day is
    still in progress. Days after ``today`` are reported as ``in_progress``.
    """
    marks = marks or {}
    baseline = build_baseline(daily_stats, marks, targets)
    active_days = sorted(
        day for day, bucket in daily_stats.items() if int(bucket.get("meals_count") or 0) > 0
    )
    first_active = active_days[0] if active_days else None
    last_active = active_days[-1] if active_days else None

    classified: dict[date, dict[str, Any]] = {}
    for day, bucket in daily_stats.items():
        meals_count = int(bucket.get("meals_count") or 0)
        calories = float(bucket.get("calories") or 0.0)
        mark = marks.get(day)

        if today is not None and day > today:
            classified[day] = _entry(
                status=STATUS_IN_PROGRESS, suspected=False, reasons=[],
                bucket=bucket, baseline=baseline,
            )
            continue
        if today is not None and day == today:
            classified[day] = _entry(
                status=STATUS_IN_PROGRESS, suspected=False, reasons=[],
                bucket=bucket, baseline=baseline,
            )
            continue

        if mark == MARK_COMPLETE:
            classified[day] = _entry(
                status=STATUS_COMPLETE_CONFIRMED, suspected=False, reasons=[],
                bucket=bucket, baseline=baseline,
            )
            continue
        if mark == MARK_PARTIAL:
            classified[day] = _entry(
                status=STATUS_PARTIAL_CONFIRMED, suspected=False, reasons=[],
                bucket=bucket, baseline=baseline,
            )
            continue

        if meals_count == 0:
            between_active = (
                baseline is not None
                and first_active is not None
                and last_active is not None
                and first_active < day < last_active
            )
            if between_active:
                entry = _entry(
                    status=STATUS_SUSPECTED, suspected=True, reasons=[REASON_EMPTY],
                    bucket=bucket, baseline=baseline,
                )
            else:
                entry = _entry(
                    status=STATUS_COMPLETE if baseline else STATUS_NO_BASELINE,
                    suspected=False, reasons=[], bucket=bucket, baseline=baseline,
                )
            entry["hint"] = build_hint(entry)
            classified[day] = entry
            continue

        if baseline is None:
            classified[day] = _entry(
                status=STATUS_NO_BASELINE, suspected=False, reasons=[],
                bucket=bucket, baseline=None,
            )
            continue

        reasons: list[str] = []
        max_low_meals = max(1, int(LOW_COVERAGE_MEALS_RATIO * baseline["typical_meals"]))
        if (
            meals_count <= max_low_meals
            and calories < LOW_COVERAGE_CALORIES_RATIO * baseline["reference_calories"]
        ):
            reasons.append(REASON_LOW_COVERAGE)
        if calories < LOW_CALORIES_RATIO * baseline["reference_calories"]:
            reasons.append(REASON_LOW_CALORIES)

        if reasons:
            entry = _entry(
                status=STATUS_SUSPECTED, suspected=True, reasons=reasons,
                bucket=bucket, baseline=baseline,
            )
        else:
            entry = _entry(
                status=STATUS_COMPLETE, suspected=False, reasons=[],
                bucket=bucket, baseline=baseline,
            )
        entry["hint"] = build_hint(entry)
        classified[day] = entry

    return classified


def local_today(tz_offset_minutes: int = 0, now: Optional[datetime] = None) -> date:
    now_dt = as_utc_optional(now) or utcnow()
    return (now_dt - timedelta(minutes=tz_offset_minutes)).date()


# --- async loaders -------------------------------------------------------------


async def load_day_marks(
    db: AsyncSession, user_id: int, start_date: date, end_date: date
) -> dict[date, str]:
    if end_date < start_date:
        return {}
    result = await db.execute(
        select(NutritionDayMark.local_date, NutritionDayMark.status).where(
            NutritionDayMark.user_id == user_id,
            NutritionDayMark.local_date >= start_date,
            NutritionDayMark.local_date <= end_date,
        )
    )
    return {row.local_date: row.status for row in result.all()}


async def load_day_stats(
    db: AsyncSession,
    user_id: int,
    start_date: date,
    end_date: date,
    tz_offset_minutes: int = 0,
) -> dict[date, dict[str, Any]]:
    """Per-local-day sums of completed meals, dense over [start_date, end_date]."""
    from app.services.nutrition import day_bounds_utc, local_day_of

    stats: dict[date, dict[str, Any]] = {}
    cursor = start_date
    while cursor <= end_date:
        stats[cursor] = empty_day_bucket()
        cursor += timedelta(days=1)
    if end_date < start_date:
        return stats

    start_dt, end_dt = day_bounds_utc(start_date, end_date, tz_offset_minutes)
    result = await db.execute(
        select(
            Meal.eaten_at,
            Meal.calories,
            Meal.protein_g,
            Meal.fat_g,
            Meal.carbs_g,
            Meal.fiber_g,
            Meal.sugar_g,
            Meal.sodium_mg,
        ).where(
            Meal.user_id == user_id,
            Meal.eaten_at >= start_dt,
            Meal.eaten_at <= end_dt,
            Meal.status == MealStatus.COMPLETED,
        )
    )
    for row in result.all():
        day = local_day_of(row.eaten_at, tz_offset_minutes)
        bucket = stats.get(day)
        if bucket is None:
            continue
        bucket["meals_count"] += 1
        bucket["calories"] += float(row.calories or 0.0)
        bucket["protein_g"] += float(row.protein_g or 0.0)
        bucket["fat_g"] += float(row.fat_g or 0.0)
        bucket["carbs_g"] += float(row.carbs_g or 0.0)
        bucket["fiber_g"] += float(row.fiber_g or 0.0)
        bucket["sugar_g"] += float(row.sugar_g or 0.0)
        bucket["sodium_mg"] += float(row.sodium_mg or 0.0)
    return stats


async def _load_targets(db: AsyncSession, user_id: int) -> dict[str, Any]:
    from app.services.nutrition import get_user_macro_targets

    return await get_user_macro_targets(db, user_id)


async def load_completeness_for_range(
    db: AsyncSession,
    user_id: int,
    start_date: date,
    end_date: date,
    tz_offset_minutes: int = 0,
    *,
    targets: Optional[dict[str, Any]] = None,
    now: Optional[datetime] = None,
    record_events: bool = False,
) -> dict[date, dict[str, Any]]:
    """Completeness entries for every local day in [start_date, end_date].

    The baseline is always computed from the 28 days before ``start_date`` as
    well, so a short period view still has a valid personal baseline.
    """
    if end_date < start_date:
        start_date, end_date = end_date, start_date
    today = local_today(tz_offset_minutes, now)
    window_start = start_date - timedelta(days=BASELINE_WINDOW_DAYS)
    window_end = min(max(end_date, start_date), today)
    if window_end < window_start:
        window_end = window_start
    if targets is None:
        targets = await _load_targets(db, user_id)

    stats = await load_day_stats(db, user_id, window_start, window_end, tz_offset_minutes)
    # Days requested after today are still reported as in_progress.
    cursor = window_end + timedelta(days=1)
    while cursor <= end_date:
        stats[cursor] = empty_day_bucket()
        cursor += timedelta(days=1)
    marks = await load_day_marks(db, user_id, window_start, end_date)
    classified = classify_days(stats, marks, targets, today=today)

    result: dict[date, dict[str, Any]] = {}
    cursor = start_date
    while cursor <= end_date:
        entry = classified.get(cursor)
        if entry is None:
            entry = _entry(
                status=STATUS_IN_PROGRESS if cursor >= today else STATUS_NO_BASELINE,
                suspected=False, reasons=[], bucket=empty_day_bucket(), baseline=None,
            )
        result[cursor] = entry
        if record_events and entry.get("suspected") and cursor < today:
            await record_habit_event_once(
                user_id,
                "day_partial_suspected",
                local_date=cursor,
                payload={
                    "reasons": entry.get("reasons") or [],
                    "meals_count": entry.get("meals_count"),
                    "calories": entry.get("calories"),
                    "typical_meals": entry.get("typical_meals"),
                    "reference_calories": entry.get("reference_calories"),
                },
            )
        cursor += timedelta(days=1)
    return result


async def get_day_completeness(
    db: AsyncSession,
    user_id: int,
    target_date: date,
    tz_offset_minutes: int = 0,
    *,
    targets: Optional[dict[str, Any]] = None,
    now: Optional[datetime] = None,
    record_events: bool = True,
) -> dict[str, Any]:
    """Completeness entry for one local day (uses look-ahead up to today for gaps)."""
    entries = await load_completeness_for_range(
        db,
        user_id,
        target_date,
        target_date,
        tz_offset_minutes,
        targets=targets,
        now=now,
        record_events=record_events,
    )
    return entries[target_date]


async def set_day_mark(
    db: AsyncSession,
    user_id: int,
    local_date: date,
    status: str,
) -> None:
    """Upsert the user's explicit verdict on a day and drop its cached recap."""
    if status not in VALID_MARKS:
        raise ValueError("Invalid completeness status")
    now = utcnow()
    result = await db.execute(
        select(NutritionDayMark).where(
            NutritionDayMark.user_id == user_id,
            NutritionDayMark.local_date == local_date,
        )
    )
    mark = result.scalar_one_or_none()
    if mark is None:
        mark = NutritionDayMark(
            user_id=user_id,
            local_date=local_date,
            status=status,
            created_at=now,
            updated_at=now,
        )
        db.add(mark)
    else:
        mark.status = status
        mark.updated_at = now
    # The recap's wording and score depended on the day's completeness.
    await db.execute(
        delete(DailySummary).where(
            DailySummary.user_id == user_id,
            DailySummary.date == local_date,
        )
    )
    await db.commit()


def build_completeness_prompt_block(completeness: Optional[dict[str, Any]]) -> str:
    """Prompt block for the daily recap (empty unless the day is partial)."""
    if not isinstance(completeness, dict):
        return ""
    status = completeness.get("status")
    meals_count = int(completeness.get("meals_count") or 0)
    calories = int(round(float(completeness.get("calories") or 0.0)))
    typical_meals = completeness.get("typical_meals")
    typical_calories = completeness.get("typical_calories")
    if status == STATUS_COMPLETE_CONFIRMED:
        return (
            "Полнота дневника: пользователь подтвердил, что в этот день записана вся еда — "
            "считай данные полными."
        )
    if status in (STATUS_SUSPECTED, STATUS_PARTIAL_CONFIRMED):
        usual = ""
        if typical_meals:
            usual = f"; обычно пользователь записывает {int(round(float(typical_meals)))} приём(ов) пищи"
            if typical_calories:
                usual += f" и около {int(round(float(typical_calories)))} ккал"
        if calories == 0 and meals_count == 0:
            return (
                "Полнота дневника: за этот день не записано ни одного приёма пищи — "
                "данных для оценки дня нет."
            )
        return (
            f"Полнота дневника: день выглядит неполным — записано {meals_count} приём(ов) пищи "
            f"на {calories} ккал{usual}. Не делай выводов о дефиците или переборе как о факте "
            "и не хвали за низкие калории: мягко скажи, что данных мало и картина может быть "
            "неполной, и предложи добавить остальную еду или подтвердить день. "
            "Оценку overall_score не ставь выше 6 и не штрафуй день как за перебор — оценивай только записанное."
        )
    return ""


def summarize_week_completeness(entries: dict[date, dict[str, Any]]) -> dict[str, Any]:
    counts = {
        "complete": 0,
        "suspected_partial": 0,
        "partial_confirmed": 0,
        "complete_confirmed": 0,
        "other": 0,
    }
    for entry in entries.values():
        status = entry.get("status")
        if status in counts:
            counts[status] += 1
        else:
            counts["other"] += 1
    partial_days = counts["suspected_partial"] + counts["partial_confirmed"]
    return {**counts, "partial_days": partial_days}
