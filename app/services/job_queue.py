"""Durable background job queue backed by PostgreSQL.

Routes enqueue a job row and kick it immediately through FastAPI
BackgroundTasks for low latency; the lifespan worker also polls pending jobs,
so a job survives a process restart/crash. Claims are atomic
(UPDATE ... WHERE status='pending' RETURNING) so the kick and the worker can
never run the same job twice.
"""
from __future__ import annotations

import asyncio
import json
import logging
from datetime import date, datetime, timedelta, timezone
from typing import Any, Dict, Optional

from sqlalchemy import or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.session import async_session_maker
from app.models import BackgroundJob
from app.services.error_log import record_error_best_effort

logger = logging.getLogger(__name__)

MAX_ATTEMPTS = 3
POLL_INTERVAL_SECONDS = 2.0
# A job left in "running" longer than this is assumed orphaned by a dead worker
# and returned to the queue. The lease is much longer than any single AI call
# (bounded by the task timeouts) so a healthy worker never loses its job.
RUNNING_LEASE_SECONDS = 600


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


async def has_active_daily_summary_job(
    db: AsyncSession,
    user_id: int,
    target_date: date,
) -> bool:
    """Whether a pending/running recap job already covers this user and day.

    The in-process lock only covers a generation that is actually running; a
    job waiting in the queue (or claimed by another worker) would not be seen,
    so a second GET for the same day could enqueue a duplicate. Checking the
    durable rows closes that gap.
    """
    result = await db.execute(
        select(BackgroundJob.id, BackgroundJob.payload_json).where(
            BackgroundJob.kind == "daily_summary",
            BackgroundJob.status.in_(("pending", "running")),
        )
    )
    wanted_date = target_date.isoformat()
    for _job_id, payload_json in result.all():
        try:
            payload = json.loads(payload_json or "{}")
        except (TypeError, ValueError):
            continue
        if not isinstance(payload, dict):
            continue
        try:
            payload_user_id = int(payload.get("user_id") or 0)
        except (TypeError, ValueError):
            continue
        if payload_user_id != user_id:
            continue
        if payload.get("target_date") == wanted_date:
            return True
    return False


async def enqueue_job(db: AsyncSession, kind: str, payload: Dict[str, Any]) -> int:
    job = BackgroundJob(
        kind=kind,
        payload_json=json.dumps(payload, ensure_ascii=False),
        status="pending",
        attempts=0,
        run_after=_utcnow(),
    )
    db.add(job)
    await db.commit()
    await db.refresh(job)
    return job.id


async def _dispatch(kind: str, payload: Dict[str, Any]) -> None:
    if kind == "meal_photo":
        from app.services.nutrition import process_meal_photo_task

        await process_meal_photo_task(
            payload["meal_id"],
            payload.get("tz_offset_minutes", 0),
            payload.get("meal_type"),
            refine=bool(payload.get("refine")),
            token=payload.get("token"),
        )
    elif kind == "habit_insights_refresh":
        from app.services.food_insights import refresh_user_insights_task

        await refresh_user_insights_task(
            payload["user_id"],
            payload.get("tz_offset_minutes", 0),
        )
    elif kind == "habit_compaction":
        from app.db.session import async_session_maker as _session_maker
        from app.services.food_habits import prune_food_habits

        async with _session_maker() as db:
            await prune_food_habits(db)
    elif kind == "workout_program":
        from app.services.ai_workout_program_service import generate_workout_program_task

        await generate_workout_program_task(payload["program_id"], payload["user_id"])
    elif kind == "workout_preview":
        from app.services.ai_workout_service import build_workout_preview_and_store

        await build_workout_preview_and_store(payload["session_id"])
    elif kind == "workout_analysis":
        from app.services.ai_workout_service import analyze_workout_session_task

        await analyze_workout_session_task(
            payload["session_id"],
            payload["user_id"],
            notes=payload.get("notes"),
            force=bool(payload.get("force")),
        )
    elif kind == "daily_summary":
        from app.services.ai_summary import _generate_daily_summary_background

        await _generate_daily_summary_background(
            payload["user_id"],
            date.fromisoformat(payload["target_date"]),
            payload.get("tz_offset_minutes", 0),
        )
    else:
        raise ValueError(f"Unknown background job kind: {kind}")


async def _claim_job(job_id: int) -> Optional[Dict[str, Any]]:
    async with async_session_maker() as db:
        result = await db.execute(
            update(BackgroundJob)
            .where(BackgroundJob.id == job_id, BackgroundJob.status == "pending")
            .values(
                status="running",
                attempts=BackgroundJob.attempts + 1,
                updated_at=_utcnow(),
            )
            .returning(BackgroundJob.kind, BackgroundJob.payload_json, BackgroundJob.attempts)
        )
        row = result.first()
        await db.commit()
        if row is None:
            return None
        return {"kind": row.kind, "payload_json": row.payload_json, "attempts": row.attempts}


async def run_job(job_id: int) -> None:
    """Claim and execute one job; never raises into BackgroundTasks/worker."""
    claimed = await _claim_job(job_id)
    if claimed is None:
        return
    kind = claimed["kind"]
    try:
        payload = json.loads(claimed["payload_json"] or "{}")
        await _dispatch(kind, payload)
    except Exception as exc:
        logger.exception("[JobQueue] Job %s (%s) failed: %s", job_id, kind, exc)
        attempts_used = int(claimed["attempts"] or 0)
        final_failure = attempts_used >= MAX_ATTEMPTS
        async with async_session_maker() as db:
            job = await db.get(BackgroundJob, job_id)
            if job is not None:
                if final_failure:
                    job.status = "failed"
                    job.error = str(exc)[:1000]
                else:
                    job.status = "pending"
                    job.error = str(exc)[:1000]
                    job.run_after = _utcnow() + timedelta(seconds=10 * attempts_used)
                job.updated_at = _utcnow()
                await db.commit()
        if final_failure:
            await record_error_best_effort(
                source="server",
                kind="background_job_failed",
                message=f"Фоновая задача {kind} упала после {attempts_used} попыток: {type(exc).__name__}: {exc}",
                details={
                    "job_id": job_id,
                    "job_kind": kind,
                    "attempts": attempts_used,
                    "exception": type(exc).__name__,
                },
            )
        return

    async with async_session_maker() as db:
        job = await db.get(BackgroundJob, job_id)
        if job is not None:
            job.status = "done"
            job.error = None
            job.updated_at = _utcnow()
            await db.commit()


async def reset_running_jobs(
    stale_after_seconds: int = RUNNING_LEASE_SECONDS,
) -> int:
    """Return jobs orphaned by a dead worker to the pending queue.

    Only jobs whose lease has expired are reset: resetting every "running" row
    at startup would let a second process/worker duplicate work another live
    worker is still executing.
    """
    cutoff = _utcnow() - timedelta(seconds=stale_after_seconds)
    async with async_session_maker() as db:
        result = await db.execute(
            update(BackgroundJob)
            .where(
                BackgroundJob.status == "running",
                BackgroundJob.updated_at < cutoff,
            )
            .values(status="pending", updated_at=_utcnow())
        )
        await db.commit()
        return int(result.rowcount or 0)


async def process_pending_jobs(limit: int = 10) -> int:
    async with async_session_maker() as db:
        result = await db.execute(
            select(BackgroundJob.id)
            .where(
                BackgroundJob.status == "pending",
                or_(
                    BackgroundJob.run_after.is_(None),
                    BackgroundJob.run_after <= _utcnow(),
                ),
            )
            .order_by(BackgroundJob.id.asc())
            .limit(limit)
        )
        ids = list(result.scalars().all())
    for job_id in ids:
        await run_job(job_id)
    return len(ids)


async def background_job_worker() -> None:
    """Poll pending jobs forever; cancelled on app shutdown."""
    last_sweep = 0.0
    while True:
        try:
            await asyncio.sleep(POLL_INTERVAL_SECONDS)
            await process_pending_jobs()
            # Periodically recover jobs orphaned by a dead worker (the startup
            # reset only runs once per process).
            now = asyncio.get_running_loop().time()
            if now - last_sweep >= 60.0:
                last_sweep = now
                await reset_running_jobs()
        except asyncio.CancelledError:
            break
        except Exception:
            logger.exception("[JobQueue] Worker pass failed")


def schedule_job(background_tasks, job_id: int) -> None:
    """Kick a freshly enqueued job right after the response (best-effort)."""
    if background_tasks is not None:
        background_tasks.add_task(run_job, job_id)
