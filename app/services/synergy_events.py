"""Pause, check-in and weight-snooze events for AI Synergy gating."""

from datetime import date, datetime, timedelta, timezone
from typing import Any, Iterable, Optional

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import SynergyEvent
from app.services.nutrition import local_day_of, normalize_tz_offset, utcnow

PAUSE_KINDS = ("pause", "sick")
TRAINING_EXCLUDING_KINDS = ("pause", "sick", "injury")
UNLOGGED_KINDS = ("unlogged_workouts", "unlogged_meals")
WEIGHT_SNOOZE = "weight_snooze"


def _as_date(value: Any) -> Optional[date]:
    if value is None:
        return None
    if isinstance(value, datetime):
        return value.date()
    if isinstance(value, date):
        return value
    try:
        return date.fromisoformat(str(value)[:10])
    except ValueError:
        return None


def _as_utc(value: Optional[datetime]) -> Optional[datetime]:
    if value is None:
        return None
    if isinstance(value, str):
        try:
            value = datetime.fromisoformat(value.replace("Z", "+00:00"))
        except ValueError:
            return None
    if value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc)


def _event_end(event: SynergyEvent, window_end: Optional[date] = None) -> date:
    end = _as_date(getattr(event, "end_date", None))
    if end is None:
        return window_end or date.max
    return end


def _event_start(event: SynergyEvent) -> date:
    start = _as_date(getattr(event, "start_date", None))
    return start or date.min


def event_overlaps(event: SynergyEvent, start_date: date, end_date: date) -> bool:
    return _event_start(event) <= end_date and _event_end(event, end_date) >= start_date


def events_in_window(
    events: Iterable[SynergyEvent], start_date: date, end_date: date
) -> list[SynergyEvent]:
    return [e for e in events if event_overlaps(e, start_date, end_date)]


def _dates_covered(events: Iterable[SynergyEvent], kinds: tuple[str, ...], start_date: date, end_date: date) -> set[date]:
    covered: set[date] = set()
    for event in events:
        if getattr(event, "kind", None) not in kinds:
            continue
        ev_start = max(_event_start(event), start_date)
        ev_end = min(_event_end(event, end_date), end_date)
        if ev_start > ev_end:
            continue
        current = ev_start
        while current <= ev_end:
            covered.add(current)
            current += timedelta(days=1)
    return covered


def paused_sick_dates(events: Iterable[SynergyEvent], start_date: date, end_date: date) -> set[date]:
    return _dates_covered(events, PAUSE_KINDS, start_date, end_date)


def injury_dates(events: Iterable[SynergyEvent], start_date: date, end_date: date) -> set[date]:
    return _dates_covered(events, ("injury",), start_date, end_date)


def training_excluded_dates(events: Iterable[SynergyEvent], start_date: date, end_date: date) -> set[date]:
    return _dates_covered(events, TRAINING_EXCLUDING_KINDS, start_date, end_date)


def has_unlogged(events: Iterable[SynergyEvent], kind: str, start_date: date, end_date: date) -> bool:
    return any(
        getattr(e, "kind", None) == kind and event_overlaps(e, start_date, end_date)
        for e in events
    )


def weight_snooze_until(events: Iterable[SynergyEvent], local_today: date) -> Optional[date]:
    snoozes = [e for e in events if getattr(e, "kind", None) == WEIGHT_SNOOZE]
    if not snoozes:
        return None
    snoozes.sort(
        key=lambda e: (
            _as_date(getattr(e, "start_date", None)) or date.min,
            _as_utc(getattr(e, "created_at", None)) or datetime.min.replace(tzinfo=timezone.utc),
            getattr(e, "id", 0) or 0,
        )
    )
    latest = snoozes[-1]
    start = _as_date(getattr(latest, "start_date", None)) or local_today
    days = getattr(latest, "value_int", None)
    if not days:
        days = 1 if getattr(latest, "note", None) == "later" else 3
    try:
        days = int(days)
    except (TypeError, ValueError):
        days = 3
    until = start + timedelta(days=max(1, days))
    return until if local_today < until else None


async def list_events(db: AsyncSession, user_id: int) -> list[SynergyEvent]:
    result = await db.execute(
        select(SynergyEvent)
        .where(SynergyEvent.user_id == user_id)
        .order_by(SynergyEvent.start_date.asc(), SynergyEvent.id.asc())
    )
    return list(result.scalars().all())


async def create_event(
    db: AsyncSession,
    user_id: int,
    kind: str,
    start_date: date,
    end_date: Optional[date] = None,
    value_int: Optional[int] = None,
    note: Optional[str] = None,
) -> SynergyEvent:
    event = SynergyEvent(
        user_id=user_id,
        kind=kind,
        start_date=start_date,
        end_date=end_date,
        value_int=value_int,
        note=note,
    )
    db.add(event)
    await db.flush()
    return event


async def resume_active_events(
    db: AsyncSession, user_id: int, local_today: date
) -> Optional[SynergyEvent]:
    """Close open pause/sick/injury events. Same-day starts are removed."""
    result = await db.execute(
        select(SynergyEvent).where(
            SynergyEvent.user_id == user_id,
            SynergyEvent.kind.in_(TRAINING_EXCLUDING_KINDS),
            SynergyEvent.end_date.is_(None),
        )
    )
    closed = None
    yesterday = local_today - timedelta(days=1)
    for event in result.scalars().all():
        start = _as_date(event.start_date) or local_today
        if start >= local_today:
            await db.delete(event)
        else:
            event.end_date = yesterday
            if closed is None:
                closed = event
    await db.flush()
    return closed


def event_to_dict(event: Optional[SynergyEvent]) -> Optional[dict[str, Any]]:
    if event is None:
        return None
    return {
        "id": getattr(event, "id", None),
        "kind": getattr(event, "kind", None),
        "start_date": _as_date(getattr(event, "start_date", None)),
        "end_date": _as_date(getattr(event, "end_date", None)),
        "value_int": getattr(event, "value_int", None),
        "note": getattr(event, "note", None),
    }


async def record_checkin(
    db: AsyncSession,
    user: Any,
    *,
    kind: str,
    start_date: Optional[date] = None,
    end_date: Optional[date] = None,
    note: Optional[str] = None,
    period_days: Optional[int] = None,
    tz_offset_minutes: int = 0,
) -> tuple[Optional[SynergyEvent], Optional[date]]:
    """Apply one check-in action and return (event, snoozed_until)."""
    tz = normalize_tz_offset(tz_offset_minutes)
    local_today = local_day_of(utcnow(), tz)

    if kind == "resume":
        event = await resume_active_events(db, user.id, local_today)
        return event, None

    if kind == WEIGHT_SNOOZE:
        if note not in ("later", "lazy"):
            raise ValueError("weight_snooze requires note='later' or note='lazy'")
        days = 1 if note == "later" else 3
        event = await create_event(
            db,
            user.id,
            WEIGHT_SNOOZE,
            start_date=local_today,
            end_date=None,
            value_int=days,
            note=note,
        )
        return event, local_today + timedelta(days=days)

    if kind in ("pause", "sick", "injury"):
        start = start_date or local_today
        if end_date is not None and end_date < start:
            raise ValueError("end_date must be on or after start_date")
        event = await create_event(
            db,
            user.id,
            kind,
            start_date=start,
            end_date=end_date,
            note=note,
        )
        return event, None

    if kind in UNLOGGED_KINDS:
        if start_date is not None or end_date is not None:
            if start_date is None or end_date is None:
                raise ValueError("Передайте обе даты диапазона")
            if end_date < start_date:
                raise ValueError("end_date must be on or after start_date")
            start, end = start_date, end_date
        else:
            from app.services.synergy_readiness import build_period_window

            window = build_period_window(
                period_days=period_days if period_days is not None else 7,
                start_date=None,
                end_date=None,
                tz_offset_minutes=tz,
                now=utcnow(),
            )
            start, end = window.start_date, window.end_date
        event = await create_event(
            db,
            user.id,
            kind,
            start_date=start,
            end_date=end,
            note=note,
        )
        return event, None

    raise ValueError(f"Unknown check-in kind: {kind}")
