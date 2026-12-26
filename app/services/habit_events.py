"""Append-only product telemetry for nutrition habits and clarifications.

Two entry points on purpose:

* :func:`record_habit_event` adds the row to the caller's session and flushes.
  The caller commits it together with the state change it describes, so tests
  running inside an uncommitted transaction see the event and a rollback drops
  it with the rest.
* :func:`record_habit_event_detached` opens its own session. Read paths (day
  views, GET handlers) must never commit the request transaction just to log a
  telemetry row, so they use this best-effort twin, which swallows every error.

Telemetry must never be the reason a meal analysis or a page render fails.
"""

from __future__ import annotations

import json
import logging
from datetime import date
from typing import Any, Optional

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.session import async_session_maker
from app.models import HabitEvent

logger = logging.getLogger(__name__)

MAX_PAYLOAD_CHARS = 4000


def _serialize(payload: Optional[dict[str, Any]]) -> str:
    if not payload:
        return "{}"
    try:
        text = json.dumps(payload, ensure_ascii=False, default=str)
    except (TypeError, ValueError):
        return "{}"
    return text[:MAX_PAYLOAD_CHARS]


def _make_event(
    user_id: int,
    event_type: str,
    *,
    meal_id: Optional[int] = None,
    local_date: Optional[date] = None,
    payload: Optional[dict[str, Any]] = None,
) -> HabitEvent:
    return HabitEvent(
        user_id=user_id,
        event_type=str(event_type)[:48],
        meal_id=meal_id,
        local_date=local_date,
        payload_json=_serialize(payload),
    )


async def record_habit_event(
    db: AsyncSession,
    user_id: int,
    event_type: str,
    *,
    meal_id: Optional[int] = None,
    local_date: Optional[date] = None,
    payload: Optional[dict[str, Any]] = None,
) -> None:
    """Stage one event on the caller's transaction; never raises.

    A failed insert is swallowed and logged: an event is never worth failing
    the meal analysis, clarification answer or insight reaction it describes.
    """
    if not user_id:
        return
    try:
        async with db.begin_nested():
            db.add(
                _make_event(
                    user_id,
                    event_type,
                    meal_id=meal_id,
                    local_date=local_date,
                    payload=payload,
                )
            )
    except Exception:
        logger.warning(
            "[HabitEvents] Failed to stage %s for user %s", event_type, user_id, exc_info=True
        )


async def record_habit_event_detached(
    user_id: int,
    event_type: str,
    *,
    meal_id: Optional[int] = None,
    local_date: Optional[date] = None,
    payload: Optional[dict[str, Any]] = None,
) -> None:
    """Write one event in its own session; best effort, never raises."""
    if not user_id:
        return
    try:
        async with async_session_maker() as db:
            db.add(
                _make_event(
                    user_id,
                    event_type,
                    meal_id=meal_id,
                    local_date=local_date,
                    payload=payload,
                )
            )
            await db.commit()
    except Exception:
        logger.warning(
            "[HabitEvents] Failed to write %s for user %s", event_type, user_id, exc_info=True
        )


async def record_habit_event_once(
    user_id: int,
    event_type: str,
    *,
    local_date: Optional[date] = None,
    meal_id: Optional[int] = None,
    payload: Optional[dict[str, Any]] = None,
) -> bool:
    """Detached insert that happens at most once per (user, event, day).

    Read paths evaluate the completeness detector on every request, while the
    ``day_partial_suspected`` event has to be counted once per user and day.
    Returns True when a new row was written.
    """
    if not user_id:
        return False
    try:
        async with async_session_maker() as db:
            conditions = [
                HabitEvent.user_id == user_id,
                HabitEvent.event_type == event_type,
            ]
            if local_date is not None:
                conditions.append(HabitEvent.local_date == local_date)
            else:
                conditions.append(HabitEvent.local_date.is_(None))
            existing = await db.execute(select(HabitEvent.id).where(*conditions).limit(1))
            if existing.first() is not None:
                return False
            db.add(
                _make_event(
                    user_id,
                    event_type,
                    meal_id=meal_id,
                    local_date=local_date,
                    payload=payload,
                )
            )
            await db.commit()
            return True
    except Exception:
        logger.warning(
            "[HabitEvents] Failed to write once %s for user %s",
            event_type,
            user_id,
            exc_info=True,
        )
        return False
