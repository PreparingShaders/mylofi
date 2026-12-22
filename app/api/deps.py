"""Shared FastAPI dependencies (authentication / user resolution).

Kept in its own module so both the domain routers and ``admin.py`` can depend on
the current user without importing each other (which would be a circular
import).
"""

from datetime import datetime, timedelta, timezone
from typing import Optional

from fastapi import Depends, HTTPException, Request, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.session import get_db
from app.models import User
from app.services.auth import decode_token


def _extract_token(request: Request) -> Optional[str]:
    """Read the access token from the cookie, falling back to the header."""
    token = request.cookies.get("access_token")
    if not token:
        authorization = request.headers.get("authorization")
        if authorization and authorization.startswith("Bearer "):
            token = authorization.split(" ", 1)[1]
    return token


async def _touch_last_seen(db: AsyncSession, user: User) -> None:
    """Throttled update of ``last_seen_at`` (at most once per 5 minutes).

    Shared by the required and optional user dependencies so both keep the
    admin activity view equally fresh instead of only one of them writing.
    """
    now = datetime.now(timezone.utc)
    last = user.last_seen_at
    needs_update = False
    if last is None:
        needs_update = True
    else:
        last_utc = last if last.tzinfo is not None else last.replace(tzinfo=timezone.utc)
        if last_utc < now - timedelta(minutes=5):
            needs_update = True
    if needs_update:
        user.last_seen_at = now
        await db.commit()


async def get_current_user(
    request: Request,
    db: AsyncSession = Depends(get_db),
) -> User:
    token = _extract_token(request)
    if not token:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Not authenticated",
            headers={"WWW-Authenticate": "Bearer"},
        )
    payload = decode_token(token)

    if not payload or payload.type != "access":
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid token",
            headers={"WWW-Authenticate": "Bearer"},
        )

    try:
        user_id = int(payload.sub)
    except (ValueError, TypeError):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid token payload",
            headers={"WWW-Authenticate": "Bearer"},
        )

    result = await db.execute(
        select(User).where(User.id == user_id, User.is_active)
    )
    user = result.scalar_one_or_none()

    if not user:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="User not found",
            headers={"WWW-Authenticate": "Bearer"},
        )

    if int(payload.ver or 0) != int(getattr(user, "token_version", 0) or 0):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Token has been revoked",
            headers={"WWW-Authenticate": "Bearer"},
        )

    await _touch_last_seen(db, user)

    return user


async def get_current_admin_user(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> User:
    """Dependency that gates every admin endpoint.

    A non-admin reaches the panel routes and gets a 403 rather than an
    unauthenticated redirect, so the frontend never treats "forbidden" as a
    reason to drop the session.
    """
    if not current_user.is_admin:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Admin access required",
        )
    return current_user


async def get_optional_current_user(
    request: Request,
    db: AsyncSession = Depends(get_db),
) -> Optional[User]:
    token = _extract_token(request)
    if not token:
        return None
    payload = decode_token(token)

    if not payload or payload.type != "access":
        return None

    try:
        user_id = int(payload.sub)
    except (ValueError, TypeError):
        return None

    result = await db.execute(
        select(User).where(User.id == user_id, User.is_active)
    )
    user = result.scalar_one_or_none()
    if user is not None:
        if int(payload.ver or 0) != int(getattr(user, "token_version", 0) or 0):
            return None
        await _touch_last_seen(db, user)
    return user