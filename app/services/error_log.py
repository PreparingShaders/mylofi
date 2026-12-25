"""Persistent error log for the admin panel.

Two ways to write here:

* :func:`build_error_log` builds an ``ErrorLog`` row for a caller that already
  holds a request-scoped ``AsyncSession`` (the public client-error endpoint),
  so the insert commits or rolls back with the request.
* :func:`record_error_best_effort` opens its own short-lived session and
  swallows every failure. Background tasks, the global exception handler and
  the AI cascade use it: an outage in the error log itself must never turn into
  a second failure for the user.
"""
from __future__ import annotations

import hashlib
import json
import logging
import os
from datetime import datetime, timezone
from typing import Any, Optional

from app.models import ErrorLog

logger = logging.getLogger(__name__)

MAX_MESSAGE_CHARS = 2000
MAX_DETAILS_CHARS = 8000

# Where an error came from. Kept as plain strings (no enum) so a new source
# needs no migration and an unexpected value from an old client cannot 500.
ERROR_SOURCES = ("client", "network", "ai", "server")
CLIENT_ERROR_KINDS = (
    "network",
    "timeout",
    "http",
    "js",
    "unhandled_rejection",
    "websocket",
    "other",
)


def telemetry_suppressed() -> bool:
    """Skip best-effort telemetry writes during pytest runs.

    Unit tests exercise AI services against the real database configured in
    ``.env``; without this guard every cascade test would leave telemetry rows
    behind. Set ``ML_TELEMETRY_FORCE=1`` to test persistence explicitly.
    """
    if os.environ.get("ML_TELEMETRY_FORCE"):
        return False
    return bool(os.environ.get("PYTEST_CURRENT_TEST"))


def error_fingerprint(source: str, kind: str, message: str) -> str:
    raw = f"{source}|{kind}|{(message or '').strip()[:240]}"
    return hashlib.sha1(raw.encode("utf-8", "replace")).hexdigest()


def serialize_details(details: Any) -> Optional[str]:
    if details is None:
        return None
    try:
        text = json.dumps(details, ensure_ascii=False, default=str)
    except (TypeError, ValueError):
        text = str(details)
    text = text.strip()
    if not text or text == "null":
        return None
    return text[:MAX_DETAILS_CHARS]


def build_error_log(
    *,
    source: str,
    kind: str,
    message: str,
    level: str = "error",
    details: Any = None,
    path: Optional[str] = None,
    method: Optional[str] = None,
    status_code: Optional[int] = None,
    user_id: Optional[int] = None,
    user_agent: Optional[str] = None,
) -> ErrorLog:
    clean_source = (source or "server").strip().lower()[:20] or "server"
    clean_kind = (kind or "unknown").strip().lower()[:60] or "unknown"
    clean_message = (
        " ".join(str(message or "").split())[:MAX_MESSAGE_CHARS] or "Unknown error"
    )
    clean_path = str(path).strip()[:255] if path else None
    clean_method = str(method).strip().upper()[:10] if method else None
    clean_agent = str(user_agent).strip()[:255] if user_agent else None
    return ErrorLog(
        source=clean_source,
        level=(level or "error").strip().lower()[:16] or "error",
        kind=clean_kind,
        message=clean_message,
        details=serialize_details(details),
        fingerprint=error_fingerprint(clean_source, clean_kind, clean_message),
        path=clean_path,
        method=clean_method,
        status_code=status_code,
        user_id=user_id,
        user_agent=clean_agent,
        created_at=datetime.now(timezone.utc),
    )


async def record_error_best_effort(
    *,
    source: str,
    kind: str,
    message: str,
    level: str = "error",
    details: Any = None,
    path: Optional[str] = None,
    method: Optional[str] = None,
    status_code: Optional[int] = None,
    user_id: Optional[int] = None,
    user_agent: Optional[str] = None,
) -> None:
    """Persist an error in its own session; never raises."""
    if telemetry_suppressed():
        return
    try:
        from app.db.session import async_session_maker

        async with async_session_maker() as session:
            session.add(
                build_error_log(
                    source=source,
                    kind=kind,
                    message=message,
                    level=level,
                    details=details,
                    path=path,
                    method=method,
                    status_code=status_code,
                    user_id=user_id,
                    user_agent=user_agent,
                )
            )
            await session.commit()
    except Exception as exc:  # pragma: no cover - defensive
        logger.debug("[ErrorLog] Could not persist error: %s", exc)
