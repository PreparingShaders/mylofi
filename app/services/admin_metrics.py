"""Aggregations behind the admin AI telemetry and error-log views.

Kept out of the route module so the HTTP layer stays a thin translation from
query parameters to these dicts, and so the numbers can be unit-tested directly.
All grouping happens in SQL over ``ai_call_logs`` / ``error_logs``; the Python
side only merges the grouped rows into the response shape.
"""
from __future__ import annotations

import json
from collections import Counter
from datetime import date, datetime, time, timedelta, timezone
from typing import Any, Optional

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import AICallLog, ErrorLog, HabitEvent, Meal, MealStatus
from app.services.ai_telemetry import TASK_ORDER


def _utc_day_start(day: date) -> datetime:
    return datetime.combine(day, time.min, tzinfo=timezone.utc)


def _avg_int(total: float, count: int) -> int:
    if count <= 0:
        return 0
    return int(round(float(total) / count))


def _rate(part: float, whole: float) -> float:
    if whole <= 0:
        return 0.0
    return round(part / whole * 100, 1)


async def collect_ai_metrics(db: AsyncSession, days: int) -> dict[str, Any]:
    """Build the ``AdminAIMetrics`` payload for the last ``days`` days."""
    now = datetime.now(timezone.utc)
    today = now.date()
    start_day = today - timedelta(days=days - 1)
    start = _utc_day_start(start_day)

    # --- Attempt-level rollup: one row per (task, model, provider, success) ---
    attempt_rows = (
        await db.execute(
            select(
                AICallLog.task,
                AICallLog.model,
                AICallLog.provider,
                AICallLog.success,
                func.count(AICallLog.id),
                func.coalesce(func.sum(AICallLog.duration_ms), 0),
            )
            .where(AICallLog.created_at >= start)
            .group_by(AICallLog.task, AICallLog.model, AICallLog.provider, AICallLog.success)
        )
    ).all()

    task_attempts: dict[str, dict[str, Any]] = {}
    model_stats: dict[str, dict[str, Any]] = {}
    task_model_success: dict[str, dict[str, dict[str, float]]] = {}
    total_attempts = 0
    total_attempt_ms = 0.0
    total_attempt_successes = 0

    for task, model, provider, success, count, duration_sum in attempt_rows:
        count = int(count or 0)
        duration_sum = float(duration_sum or 0)
        success = bool(success)

        t = task_attempts.setdefault(
            task, {"attempts": 0, "successes": 0, "failures": 0, "duration_sum": 0.0}
        )
        t["attempts"] += count
        if success:
            t["successes"] += count
            model_success = task_model_success.setdefault(task, {}).setdefault(
                model, {"count": 0, "duration_sum": 0.0}
            )
            model_success["count"] += count
            model_success["duration_sum"] += duration_sum
        else:
            t["failures"] += count
        t["duration_sum"] += duration_sum

        m = model_stats.setdefault(
            model,
            {
                "provider": provider or "gemini",
                "attempts": 0,
                "successes": 0,
                "failures": 0,
                "duration_sum": 0.0,
                "tasks": {},
            },
        )
        m["attempts"] += count
        if success:
            m["successes"] += count
        else:
            m["failures"] += count
        m["duration_sum"] += duration_sum
        m["tasks"][task] = m["tasks"].get(task, 0) + count

        total_attempts += count
        total_attempt_ms += duration_sum
        if success:
            total_attempt_successes += count

    # --- Trace-level rollup: final rows carry total_ms + attempts_count ---
    final_rows = (
        await db.execute(
            select(
                AICallLog.task,
                AICallLog.success,
                func.count(AICallLog.id),
                func.coalesce(func.sum(AICallLog.total_ms), 0),
            )
            .where(AICallLog.created_at >= start, AICallLog.total_ms.is_not(None))
            .group_by(AICallLog.task, AICallLog.success)
        )
    ).all()

    task_calls: dict[str, dict[str, Any]] = {}
    total_calls = 0
    total_successes = 0
    total_failures = 0
    total_wait_ms = 0.0

    for task, success, count, wait_sum in final_rows:
        count = int(count or 0)
        wait_sum = float(wait_sum or 0)
        c = task_calls.setdefault(task, {"calls": 0, "successes": 0, "failures": 0, "wait_sum": 0.0})
        c["calls"] += count
        if success:
            c["successes"] += count
            total_successes += count
        else:
            c["failures"] += count
            total_failures += count
        c["wait_sum"] += wait_sum
        total_calls += count
        total_wait_ms += wait_sum

    # --- Task list: known tasks always present (meal first), then extras ---
    task_keys = list(TASK_ORDER) + sorted(
        key for key in (set(task_attempts) | set(task_calls)) if key not in TASK_ORDER
    )
    by_task: list[dict[str, Any]] = []
    for task in task_keys:
        a = task_attempts.get(task, {"attempts": 0, "successes": 0, "failures": 0, "duration_sum": 0.0})
        c = task_calls.get(task, {"calls": 0, "successes": 0, "failures": 0, "wait_sum": 0.0})
        per_model = task_model_success.get(task, {})
        top_model: Optional[str] = None
        top_share = 0.0
        if per_model:
            # Most successful answers wins; on a tie the faster model is the
            # one "usually answering", then alphabetical for determinism.
            top_model = sorted(
                per_model.items(),
                key=lambda item: (
                    -item[1]["count"],
                    item[1]["duration_sum"] / max(1.0, item[1]["count"]),
                    item[0],
                ),
            )[0][0]
            top_share = _rate(per_model[top_model]["count"], c["successes"])
        by_task.append(
            {
                "task": task,
                "calls": c["calls"],
                "successes": c["successes"],
                "failures": c["failures"],
                "attempts": a["attempts"],
                "success_rate": _rate(c["successes"], c["calls"]),
                "avg_total_ms": _avg_int(c["wait_sum"], c["calls"]),
                "avg_attempt_ms": _avg_int(a["duration_sum"], a["attempts"]),
                "top_model": top_model,
                "top_model_share": top_share,
            }
        )

    # --- Last used timestamp per model (within the period) ---
    last_used: dict[str, datetime] = {}
    for model, last_ts in (
        await db.execute(
            select(AICallLog.model, func.max(AICallLog.created_at))
            .where(AICallLog.created_at >= start)
            .group_by(AICallLog.model)
        )
    ).all():
        if last_ts is not None:
            last_used[model] = last_ts

    by_model: list[dict[str, Any]] = []
    for model, m in model_stats.items():
        by_model.append(
            {
                "model": model,
                "provider": m["provider"],
                "attempts": m["attempts"],
                "successes": m["successes"],
                "failures": m["failures"],
                "success_rate": _rate(m["successes"], m["attempts"]),
                "avg_ms": _avg_int(m["duration_sum"], m["attempts"]),
                "share": _rate(m["successes"], total_attempt_successes),
                "tasks": dict(sorted(m["tasks"].items())),
                "last_used_at": last_used.get(model),
            }
        )
    by_model.sort(key=lambda item: (-item["successes"], -item["attempts"], item["model"]))

    # --- Zero-filled daily series over final rows ---
    # Bucketed in Python from UTC timestamps: casting a timestamptz to a date in
    # SQL uses the database session timezone, which would shift rows across day
    # boundaries relative to the UTC ``start`` this function filters by.
    day_keys = [start_day + timedelta(days=offset) for offset in range(days)]
    daily_map: dict[date, dict[str, Any]] = {
        day: {"calls": 0, "failures": 0, "wait_sum": 0.0} for day in day_keys
    }
    for created_at, success, total_ms in (
        await db.execute(
            select(AICallLog.created_at, AICallLog.success, AICallLog.total_ms).where(
                AICallLog.created_at >= start, AICallLog.total_ms.is_not(None)
            )
        )
    ).all():
        if created_at is None:
            continue
        if created_at.tzinfo is None:
            created_at = created_at.replace(tzinfo=timezone.utc)
        bucket = daily_map.get(created_at.astimezone(timezone.utc).date())
        if bucket is None:
            continue
        bucket["calls"] += 1
        if not success:
            bucket["failures"] += 1
        bucket["wait_sum"] += float(total_ms or 0)

    daily = [
        {
            "date": day,
            "calls": daily_map[day]["calls"],
            "failures": daily_map[day]["failures"],
            "avg_wait_ms": _avg_int(daily_map[day]["wait_sum"], daily_map[day]["calls"]),
        }
        for day in day_keys
    ]

    # --- Recent attempts, newest first ---
    recent_rows = (
        await db.execute(
            select(AICallLog)
            .where(AICallLog.created_at >= start)
            .order_by(AICallLog.created_at.desc(), AICallLog.id.desc())
            .limit(80)
        )
    ).scalars().all()
    recent = [
        {
            "id": row.id,
            "trace_id": row.trace_id,
            "task": row.task,
            "model": row.model,
            "provider": row.provider,
            "attempt": row.attempt,
            "success": bool(row.success),
            "duration_ms": int(row.duration_ms or 0),
            "total_ms": row.total_ms,
            "attempts_count": row.attempts_count,
            "error_type": row.error_type,
            "error_message": row.error_message,
            "status_code": row.status_code,
            "created_at": row.created_at,
        }
        for row in recent_rows
    ]

    return {
        "period_days": days,
        "generated_at": now,
        "calls": total_calls,
        "attempts": total_attempts,
        "successes": total_successes,
        "failures": total_failures,
        "success_rate": _rate(total_successes, total_calls),
        "avg_total_ms": _avg_int(total_wait_ms, total_calls),
        "avg_attempt_ms": _avg_int(total_attempt_ms, total_attempts),
        "by_task": by_task,
        "by_model": by_model,
        "daily": daily,
        "recent": recent,
        "nutrition_habits": await collect_nutrition_habit_metrics(db, start),
    }


async def collect_nutrition_habit_metrics(db: AsyncSession, start: datetime) -> dict[str, Any]:
    """Product metrics for clarifications, habits, completeness and insights.

    Built from ``habit_events`` plus a couple of aggregate queries over
    ``meals``. Rates are percentages (0-100) to match the rest of the admin
    metrics payload. ``partial_suspected_rate`` uses UTC days in its
    denominator (meals.eaten_at dates), so it is a close estimate rather than a
    local-day exact figure.
    """
    rows = (
        await db.execute(
            select(
                HabitEvent.event_type,
                HabitEvent.payload_json,
                HabitEvent.local_date,
                HabitEvent.user_id,
            ).where(HabitEvent.created_at >= start)
        )
    ).all()
    counts: Counter[str] = Counter()
    answered = assumed_hits = refined = failed = 0
    deltas: list[float] = []
    suspected_days: set[tuple[int, Any]] = set()
    shown = acted = dismissed = snoozed = 0
    kinds: Counter[str] = Counter()
    for event_type, payload_json, local_date, user_id in rows:
        counts[event_type] += 1
        try:
            payload = json.loads(payload_json or "{}")
        except (TypeError, ValueError):
            payload = {}
        if not isinstance(payload, dict):
            payload = {}
        if event_type == "clarification_answered":
            answered += 1
            if payload.get("is_assumed"):
                assumed_hits += 1
        elif event_type == "clarification_refined":
            refined += 1
            delta = payload.get("delta_kcal")
            if isinstance(delta, (int, float)) and not isinstance(delta, bool):
                deltas.append(abs(float(delta)))
        elif event_type == "clarification_failed":
            failed += 1
        elif event_type == "day_partial_suspected" and local_date is not None:
            suspected_days.add((int(user_id), local_date))
        elif event_type == "insight_shown":
            shown += 1
            kinds[str(payload.get("kind") or "unknown")] += 1
        elif event_type == "insight_acted":
            acted += 1
        elif event_type == "insight_dismissed":
            dismissed += 1
        elif event_type == "insight_snoozed":
            snoozed += 1

    completed = (
        await db.execute(
            select(func.count(Meal.id)).where(
                Meal.status == MealStatus.COMPLETED,
                Meal.updated_at >= start,
            )
        )
    ).scalar() or 0
    with_key = (
        await db.execute(
            select(func.count(Meal.id)).where(
                Meal.status == MealStatus.COMPLETED,
                Meal.updated_at >= start,
                Meal.dish_key.is_not(None),
            )
        )
    ).scalar() or 0
    day_rows = (
        await db.execute(
            select(Meal.user_id, func.date(Meal.eaten_at))
            .where(
                Meal.status == MealStatus.COMPLETED,
                Meal.eaten_at >= start,
            )
            .distinct()
        )
    ).all()
    active_days = {(int(user_id), day) for user_id, day in day_rows}

    asked = counts.get("clarification_asked", 0)
    skipped = counts.get("clarification_skipped", 0)
    answered_or_skipped = answered + skipped
    deltas_sorted = sorted(deltas)
    median_abs_delta = 0.0
    if deltas_sorted:
        middle = len(deltas_sorted) // 2
        if len(deltas_sorted) % 2 == 1:
            median_abs_delta = deltas_sorted[middle]
        else:
            median_abs_delta = (deltas_sorted[middle - 1] + deltas_sorted[middle]) / 2.0

    return {
        "events": dict(counts),
        "asked": asked,
        "asked_rate": _rate(asked, int(completed or 0)),
        "answer_rate": _rate(answered_or_skipped, asked),
        "assumption_miss_rate": _rate(answered - assumed_hits, answered),
        "unknown_rate": _rate(skipped, answered_or_skipped),
        "median_abs_delta_kcal": round(median_abs_delta, 1),
        "refine_success_rate": _rate(refined, refined + failed),
        "refined": refined,
        "refine_failed": failed,
        "habit_coverage": _rate(int(with_key), int(completed or 0)),
        "partial_suspected_rate": _rate(len(suspected_days), len(active_days)),
        "insight_action_rate": _rate(acted + dismissed, shown),
        "insight_acted_rate": _rate(acted, shown),
        "corrective_share": _rate(kinds.get("corrective", 0), shown),
        "insights_shown": shown,
    }


async def collect_stats_highlights(
    db: AsyncSession,
    *,
    today_start: datetime,
    week_start: datetime,
) -> dict[str, Any]:
    """Compact AI/error numbers embedded in the dashboard ``/admin/stats``."""
    # Which model answered meals over the last 7 days. Same rule as the AI tab:
    # most successful answers wins; on a tie the faster model wins.
    meal_rows = (
        await db.execute(
            select(
                AICallLog.model,
                func.count(AICallLog.id),
                func.coalesce(func.avg(AICallLog.duration_ms), 0),
            )
            .where(
                AICallLog.created_at >= week_start,
                AICallLog.task == "meal",
                AICallLog.success.is_(True),
            )
            .group_by(AICallLog.model)
        )
    ).all()
    meal_top_model: Optional[str] = None
    if meal_rows:
        meal_top_model = str(
            sorted(
                meal_rows,
                key=lambda row: (-int(row[1] or 0), float(row[2] or 0), str(row[0])),
            )[0][0]
        )

    meal_avg_ms = (
        await db.execute(
            select(func.avg(AICallLog.total_ms)).where(
                AICallLog.created_at >= week_start,
                AICallLog.task == "meal",
                AICallLog.total_ms.is_not(None),
            )
        )
    ).scalar()
    meal_avg_wait_seconds = round(float(meal_avg_ms or 0) / 1000, 1)

    ai_calls_today = int(
        (
            await db.execute(
                select(func.count(AICallLog.id)).where(
                    AICallLog.created_at >= today_start,
                    AICallLog.total_ms.is_not(None),
                )
            )
        ).scalar()
        or 0
    )
    errors_today = int(
        (
            await db.execute(
                select(func.count(ErrorLog.id)).where(ErrorLog.created_at >= today_start)
            )
        ).scalar()
        or 0
    )
    errors_total = int(
        (await db.execute(select(func.count(ErrorLog.id)))).scalar() or 0
    )

    return {
        "meal_top_model": meal_top_model,
        "meal_avg_wait_seconds": meal_avg_wait_seconds,
        "ai_calls_today": ai_calls_today,
        "errors_today": errors_today,
        "errors_total": errors_total,
    }
