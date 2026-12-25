"""Client-side error reporting for the admin error log.

The browser posts network failures, timeouts, HTTP 5xx answers and uncaught
JavaScript errors here. The endpoint is public (guests can hit errors too) but
rate-limited per IP and per signed-in user, and it accepts only a bounded
payload so it cannot be used to flood the database.
"""
from fastapi import APIRouter, Depends, Request, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_optional_current_user
from app.db.session import get_db
from app.models import User
from app.schemas import ClientErrorAck, ClientErrorReport
from app.services.error_log import CLIENT_ERROR_KINDS, build_error_log

from ._common import _client_key, _enforce_rate_limit

router = APIRouter()

CLIENT_ERROR_IP_LIMIT = 30
CLIENT_ERROR_USER_LIMIT = 20
CLIENT_ERROR_WINDOW_SECONDS = 60

_KIND_ALIASES = {
    "api": "http",
    "server": "http",
    "http_error": "http",
    "network_error": "network",
    "abort": "timeout",
    "js_error": "js",
    "error": "js",
    "promise": "unhandled_rejection",
    "unhandledrejection": "unhandled_rejection",
    "ws": "websocket",
}


def _normalize_kind(kind: str) -> str:
    raw = (kind or "").strip().lower().replace("-", "_").replace(" ", "_")
    raw = _KIND_ALIASES.get(raw, raw)
    return raw if raw in CLIENT_ERROR_KINDS else "other"


@router.post("/errors/client", response_model=ClientErrorAck, status_code=status.HTTP_201_CREATED)
async def report_client_error(
    payload: ClientErrorReport,
    request: Request,
    db: AsyncSession = Depends(get_db),
    current_user: User | None = Depends(get_optional_current_user),
):
    """Store one browser-reported error so an admin can inspect it later."""
    _enforce_rate_limit(
        f"client_error:ip:{_client_key(request)}",
        CLIENT_ERROR_IP_LIMIT,
        CLIENT_ERROR_WINDOW_SECONDS,
        "Слишком много отчётов об ошибках. Попробуйте позже.",
    )
    if current_user is not None:
        _enforce_rate_limit(
            f"client_error:user:{current_user.id}",
            CLIENT_ERROR_USER_LIMIT,
            CLIENT_ERROR_WINDOW_SECONDS,
            "Слишком много отчётов об ошибках. Попробуйте позже.",
        )

    kind = _normalize_kind(payload.kind)
    # Connectivity failures get their own source so the admin panel can filter
    # "network" separately from application (JS / HTTP) errors on the client.
    source = "network" if kind in ("network", "timeout") else "client"
    details = {}
    if payload.stack:
        details["stack"] = payload.stack
    if payload.url:
        details["url"] = payload.url
    if payload.context:
        details["context"] = payload.context

    entry = build_error_log(
        source=source,
        kind=kind,
        level="error" if kind != "other" else "warning",
        message=payload.message,
        details=details or None,
        path=payload.path,
        method=payload.method,
        status_code=payload.status_code,
        user_id=current_user.id if current_user is not None else None,
        user_agent=payload.user_agent or request.headers.get("user-agent"),
    )
    db.add(entry)
    try:
        await db.commit()
    except Exception:
        await db.rollback()
        raise
    await db.refresh(entry)
    return ClientErrorAck(ok=True, id=entry.id)
