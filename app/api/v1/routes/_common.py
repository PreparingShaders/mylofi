from typing import Optional

from app.core import ratelimit
from fastapi import (
    HTTPException,
    Request,
    status,
)


# ===== Auth abuse protection =====
# The project runs as one uvicorn process, so a small in-memory limiter is
# enough. The values are intentionally generous for real users and tight enough
# to make password/code guessing and email bombing impractical.
LOGIN_IP_LIMIT = 20
LOGIN_EMAIL_LIMIT = 5
LOGIN_WINDOW_SECONDS = 60

REGISTER_IP_LIMIT = 5
REGISTER_EMAIL_LIMIT = 3
REGISTER_WINDOW_SECONDS = 60 * 60

RESEND_EMAIL_LIMIT = 3
RESEND_IP_LIMIT = 10
RESEND_WINDOW_SECONDS = 10 * 60

FORGOT_EMAIL_LIMIT = 3
FORGOT_IP_LIMIT = 10
FORGOT_WINDOW_SECONDS = 60 * 60

VERIFY_IP_LIMIT = 20
VERIFY_WINDOW_SECONDS = 15 * 60
CODE_ATTEMPT_LIMIT = 5
CODE_ATTEMPT_WINDOW_SECONDS = 15 * 60

# ===== Feedback / upload / AI abuse protection =====
# Generous enough for real users, tight enough to make spamming feedback,
# flooding uploads, or burning the paid AI quota impractical.
FEEDBACK_IP_LIMIT = 10
FEEDBACK_USER_LIMIT = 5
FEEDBACK_WINDOW_SECONDS = 60 * 60

UPLOAD_IP_LIMIT = 30
UPLOAD_USER_LIMIT = 20
UPLOAD_WINDOW_SECONDS = 60 * 60

AI_USER_LIMIT = 20
AI_WINDOW_SECONDS = 60 * 60


def _client_key(request: Optional[Request]) -> str:
    """Best-effort client identity for rate-limit keys.

    The app is expected to sit behind a single reverse proxy in production; a
    forwarded header is deliberately not trusted here, because without a known
    trusted-proxy list any client could spoof it and reset its own bucket.
    """
    if request is None or request.client is None:
        return "unknown"
    return request.client.host or "unknown"


def _enforce_rate_limit(key: str, limit: int, window_seconds: int, detail: str) -> None:
    allowed, retry_after = ratelimit.hit(key, limit, window_seconds)
    if not allowed:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=detail,
            headers={"Retry-After": str(retry_after)},
        )


def _code_attempt_key(email: str, purpose: str) -> str:
    return f"code:{purpose}:{email.strip().lower()}"


def _enforce_code_attempts(email: str, purpose: str) -> None:
    _enforce_rate_limit(
        _code_attempt_key(email, purpose),
        CODE_ATTEMPT_LIMIT,
        CODE_ATTEMPT_WINDOW_SECONDS,
        "Слишком много попыток ввода кода. Попробуйте позже.",
    )


def _clear_code_attempts(email: str, purpose: str) -> None:
    ratelimit.reset(_code_attempt_key(email, purpose))


async def _read_limited(
    file,
    max_size: int,
    request: Optional[Request] = None,
    *,
    check_content_length: bool = True,
) -> bytes:
    """Read an upload without ever buffering more than ``max_size`` bytes.

    A client that lies about ``Content-Length`` (or omits it) cannot force the
    server to read an oversized body into memory: the file is consumed in 1 MB
    chunks and the read aborts with 413 the moment the running total crosses the
    limit. When ``check_content_length`` is set and a ``Content-Length`` header
    is present and already over the limit, the request is rejected before any
    body is read.
    """
    if check_content_length and request is not None:
        raw_length = request.headers.get("content-length")
        if raw_length:
            try:
                if int(raw_length) > max_size:
                    raise HTTPException(
                        status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
                        detail=f"File too large. Max size: {max_size // (1024 * 1024)}MB",
                    )
            except ValueError:
                # A non-numeric Content-Length is not trusted; the streaming
                # check below is the real guard.
                pass

    chunks: list[bytes] = []
    total = 0
    while True:
        chunk = await file.read(1024 * 1024)
        if not chunk:
            break
        total += len(chunk)
        if total > max_size:
            raise HTTPException(
                status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
                detail=f"File too large. Max size: {max_size // (1024 * 1024)}MB",
            )
        chunks.append(chunk)
    return b"".join(chunks)


# Shared by the nutrition and synergy endpoints: both accept the client's
# offset and resolve day/period bounds in local time.
TZ_OFFSET_DESCRIPTION = (
    "Minutes the client is behind UTC (Date.getTimezoneOffset(), so UTC+3 is -180). "
    "Day bounds and day buckets are resolved in the client's local time; omitted means UTC."
)
