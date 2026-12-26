"""AI cascade telemetry: which model answered, how long it took, what failed.

The model cascade in :mod:`app.services.ai_vision` is the single place every AI
feature (meal photo analysis, daily recap, synergy, workout preview/summary,
workout program) goes through. Instrumenting it once gives the admin panel
uniform numbers per task and per model without touching each feature.
"""
from __future__ import annotations

import logging
import uuid
from datetime import datetime, timezone
from typing import Any, Optional

from app.models import AICallLog
from app.services.error_log import record_error_best_effort, telemetry_suppressed

logger = logging.getLogger(__name__)

DEFAULT_TASK = "other"

# Machine task keys in the order the admin panel lists them. Human labels live
# in the frontend dictionary so the backend stays locale-agnostic.
TASK_ORDER = (
    "meal",
    "meal_clarification",
    "habit_insight",
    "daily_summary",
    "synergy",
    "workout_preview",
    "workout_summary",
    "workout_program",
    "other",
)

# `log_prefix` passed by the cascade callers -> task key. Mapping here instead
# of adding a new keyword argument keeps every existing call site and every
# test double of `run_text_cascade` signature-compatible.
TASK_BY_PREFIX = {
    "[AI Vision]": "meal",
    "[AI Refine]": "meal",
    "[AI Clarify]": "meal_clarification",
    "[AI Insight]": "habit_insight",
    "[AI Summary]": "daily_summary",
    "[AI Synergy]": "synergy",
    "[AI Workout Preview]": "workout_preview",
    "[AI Workout Summary]": "workout_summary",
    "[AI Workout Program]": "workout_program",
}


def task_from_prefix(log_prefix: Optional[str]) -> str:
    if not log_prefix:
        return DEFAULT_TASK
    key = str(log_prefix).strip()
    if key in TASK_BY_PREFIX:
        return TASK_BY_PREFIX[key]
    for prefix, task in TASK_BY_PREFIX.items():
        if key.startswith(prefix):
            return task
    return DEFAULT_TASK


def provider_for_model(model_name: str) -> str:
    return "gemini" if (model_name or "").startswith("gemini-") else "openrouter"


def new_trace_id() -> str:
    return uuid.uuid4().hex


def _trim(value: Optional[str], limit: int) -> Optional[str]:
    if value is None:
        return None
    text = str(value).strip()
    return text[:limit] if text else None


async def persist_cascade_attempts(
    *,
    trace_id: str,
    task: str,
    attempts: list[dict[str, Any]],
    total_ms: int,
    attempts_count: int,
) -> None:
    """Store every model attempt of one cascade walk in a single transaction.

    The last attempt additionally receives the end-to-end latency and attempt
    count, which is what turns "model latency" into "how long the user waited".
    """
    if telemetry_suppressed() or not attempts:
        return
    try:
        from app.db.session import async_session_maker

        now = datetime.now(timezone.utc)
        last_index = len(attempts) - 1
        rows = []
        for index, attempt in enumerate(attempts):
            is_last = index == last_index
            rows.append(
                AICallLog(
                    trace_id=trace_id,
                    task=(task or DEFAULT_TASK)[:40],
                    model=(attempt.get("model") or "unknown")[:128],
                    provider=(attempt.get("provider") or "gemini")[:20],
                    attempt=int(attempt.get("attempt") or index + 1),
                    success=bool(attempt.get("success")),
                    duration_ms=max(0, int(attempt.get("duration_ms") or 0)),
                    total_ms=max(0, int(total_ms)) if is_last else None,
                    attempts_count=int(attempts_count) if is_last else None,
                    error_type=_trim(attempt.get("error_type"), 40),
                    error_message=_trim(attempt.get("error_message"), 1000),
                    status_code=attempt.get("status_code"),
                    created_at=now,
                )
            )
        async with async_session_maker() as session:
            session.add_all(rows)
            await session.commit()
    except Exception as exc:  # pragma: no cover - defensive
        logger.debug("[AI Telemetry] Could not persist attempts: %s", exc)


async def record_cascade_failure(
    *,
    trace_id: str,
    task: str,
    message: str,
    attempts: list[dict[str, Any]],
    kind: str = "ai_cascade_failed",
    extra_details: Optional[dict[str, Any]] = None,
) -> None:
    """Write one ErrorLog row when a whole cascade walk ends without an answer."""
    details: dict[str, Any] = {
        "trace_id": trace_id,
        "task": task,
        "attempts": [
            {
                "model": attempt.get("model"),
                "attempt": attempt.get("attempt"),
                "duration_ms": attempt.get("duration_ms"),
                "error_type": attempt.get("error_type"),
                "error_message": attempt.get("error_message"),
                "status_code": attempt.get("status_code"),
            }
            for attempt in attempts
        ],
    }
    if extra_details:
        details.update(extra_details)
    await record_error_best_effort(
        source="ai",
        kind=kind,
        level="error",
        message=message,
        details=details,
    )
