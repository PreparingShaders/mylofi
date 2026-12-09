"""Shared datetime helpers.

Two normalisation semantics exist across the codebase and are kept distinct on
purpose:

* ``as_utc`` reads a naive value as wall-clock time in the client's offset
  (nutrition). An aware value is converted to UTC as the instant it is.
* ``as_utc_optional`` treats a naive value as already being UTC (workout, limits,
  admin) and passes ``None`` through. This is for stored values read back from
  the database or stamps the app itself wrote.
"""

from datetime import date, datetime, timedelta, timezone
from typing import Optional


def utcnow() -> datetime:
    """Current instant as an aware UTC datetime.

    Aware, not naive, on purpose: asyncpg encodes a naive datetime by reading it
    as *process-local* time, so a naive "21:30 UTC" written on a Europe/Moscow
    host lands in the database as 18:30 UTC. An aware value is encoded as the
    instant it is, whatever the host timezone is.
    """
    return datetime.now(timezone.utc)


def as_utc(value: datetime, tz_offset_minutes: int = 0) -> datetime:
    """Read a datetime as the instant it stands for, in aware UTC.

    An aware value already says when it happened. A naive one is read in the
    client's offset - that is the wall clock the device printed - so a local
    ``00:30`` with a UTC+3 offset becomes the instant ``21:30Z`` of the day
    before.
    """
    if value.tzinfo is None:
        return (value + timedelta(minutes=tz_offset_minutes)).replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc)


def as_utc_optional(value: Optional[datetime]) -> Optional[datetime]:
    """Normalise a stored datetime to timezone-aware UTC, passing ``None`` through.

    A naive value is assumed to already be UTC; an aware value is converted to
    UTC. SQLite and some drivers drop tzinfo even for ``DateTime(timezone=True)``
    columns, so a value read back from the database has to be re-localized before
    arithmetic.
    """
    if value is None:
        return None
    if value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc)


def as_date(value) -> Optional[date]:
    """Coerce a ``Date`` or ``DateTime`` column value into a plain date."""
    if value is None:
        return None
    if isinstance(value, datetime):
        if value.tzinfo is None:
            return value.replace(tzinfo=timezone.utc).date()
        return value.astimezone(timezone.utc).date()
    if isinstance(value, date):
        return value
    return None