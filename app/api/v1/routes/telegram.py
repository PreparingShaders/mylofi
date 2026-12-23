"""Telegram Mini App authentication and account linking.

Sessions are issued from a verified ``Telegram.WebApp.initData`` payload. An
email user can link Telegram by generating a one-time code here, opening the
bot deep-link and confirming in the Mini App; a Telegram-only user can add an
email + password through a mailed six-digit code.
"""

import logging
import secrets
from datetime import datetime, timedelta, timezone
from urllib.parse import quote

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from sqlalchemy import delete, func, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user
from app.core.config import get_settings
from app.db.session import get_db
from app.models import (
    RefreshToken,
    RotatedRefreshToken,
    TelegramLinkCode,
    User,
    UserRole,
    VerificationCode,
)
from app.schemas import (
    TelegramAuthRequest,
    TelegramEmailConfirm,
    TelegramEmailRequest,
    TelegramLinkCodeResponse,
    Token,
    UserMe,
    VerificationResponse,
)
from app.services.auth import (
    create_user_tokens,
    get_password_hash,
    hash_token,
    store_verification_code,
    verify_verification_code,
)
from app.services.email import send_verification_email
from app.services.telegram import (
    TelegramAuthError,
    create_placeholder_email,
    generate_link_code,
    is_placeholder_email,
    user_has_data,
    validate_init_data,
)

from ._common import (
    RESEND_EMAIL_LIMIT,
    RESEND_IP_LIMIT,
    RESEND_WINDOW_SECONDS,
    _clear_code_attempts,
    _client_key,
    _enforce_code_attempts,
    _enforce_rate_limit,
)
from .auth import set_auth_cookies
from .users import _user_me

router = APIRouter()
logger = logging.getLogger(__name__)

TELEGRAM_AUTH_IP_LIMIT = 30
TELEGRAM_AUTH_TG_LIMIT = 20
TELEGRAM_AUTH_WINDOW_SECONDS = 60
TELEGRAM_LINK_CODE_USER_LIMIT = 10
TELEGRAM_LINK_CODE_WINDOW_SECONDS = 60 * 60
TELEGRAM_LINK_CODE_TTL_MINUTES = 10


def _as_utc(value: datetime) -> datetime:
    if value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc)


def _require_bot_token() -> str:
    token = (get_settings().TELEGRAM_BOT_TOKEN or "").strip()
    if not token:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="telegram_auth_not_configured",
        )
    return token


async def _delete_empty_auto_account(db: AsyncSession, user: User) -> None:
    """Remove an auto-created Telegram account that holds no domain data."""
    await db.execute(delete(RefreshToken).where(RefreshToken.user_id == user.id))
    await db.execute(
        delete(RotatedRefreshToken).where(RotatedRefreshToken.user_id == user.id)
    )
    await db.execute(
        delete(TelegramLinkCode).where(TelegramLinkCode.user_id == user.id)
    )
    await db.execute(
        delete(VerificationCode).where(VerificationCode.email == user.email)
    )
    await db.execute(delete(User).where(User.id == user.id))


async def _consume_link_code(db: AsyncSession, code_id: int, now: datetime) -> None:
    """Mark a link code used atomically; a concurrent consumer loses."""
    result = await db.execute(
        update(TelegramLinkCode)
        .where(
            TelegramLinkCode.id == code_id,
            TelegramLinkCode.used_at.is_(None),
        )
        .values(used_at=now)
    )
    if result.rowcount != 1:
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail="link_code_used"
        )


async def _issue_tokens(
    db: AsyncSession,
    response: Response,
    user: User,
    now: datetime,
) -> Token:
    user.last_seen_at = now
    access_token, refresh_token = await create_user_tokens(db, user)
    set_auth_cookies(response, access_token, refresh_token)
    return Token(access_token=access_token)


@router.post("/auth/telegram", response_model=Token)
async def telegram_auth(
    payload: TelegramAuthRequest,
    response: Response,
    request: Request = None,
    db: AsyncSession = Depends(get_db),
):
    """Sign in (or sign up) from Telegram Mini App ``initData``.

    With ``link_code`` the verified Telegram account is attached to the email
    account that generated the code instead of signing in to an auto account.
    """
    _enforce_rate_limit(
        f"telegram-auth:ip:{_client_key(request)}",
        TELEGRAM_AUTH_IP_LIMIT,
        TELEGRAM_AUTH_WINDOW_SECONDS,
        "Слишком много попыток входа через Telegram. Попробуйте позже.",
    )
    bot_token = _require_bot_token()
    try:
        tg_user = validate_init_data(payload.init_data, bot_token=bot_token)
    except TelegramAuthError as exc:
        if exc.reason == "invalid_signature":
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="invalid_init_data",
            )
        if exc.reason == "expired":
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="init_data_expired",
            )
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail="invalid_init_data"
        )

    _enforce_rate_limit(
        f"telegram-auth:tg:{tg_user.id}",
        TELEGRAM_AUTH_TG_LIMIT,
        TELEGRAM_AUTH_WINDOW_SECONDS,
        "Слишком много попыток входа через Telegram. Попробуйте позже.",
    )

    now = datetime.now(timezone.utc)
    link_code = (payload.link_code or "").strip()

    if link_code:
        code_result = await db.execute(
            select(TelegramLinkCode).where(
                TelegramLinkCode.code_hash == hash_token(link_code)
            )
        )
        code = code_result.scalar_one_or_none()
        if code is None:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST, detail="invalid_link_code"
            )
        if code.used_at is not None:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST, detail="link_code_used"
            )
        if _as_utc(code.expires_at) <= now:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="expired_link_code",
            )

        target_result = await db.execute(select(User).where(User.id == code.user_id))
        target = target_result.scalar_one_or_none()
        if target is None:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST, detail="invalid_link_code"
            )
        if not target.is_active:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN, detail="account_deactivated"
            )

        if target.telegram_id == tg_user.id:
            await _consume_link_code(db, code.id, now)
            await db.commit()
            return await _issue_tokens(db, response, target, now)

        if target.telegram_id is not None:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="telegram_already_linked_to_other_account",
            )

        tg_existing_result = await db.execute(
            select(User).where(User.telegram_id == tg_user.id)
        )
        tg_existing = tg_existing_result.scalar_one_or_none()
        if tg_existing is not None and tg_existing.id != target.id:
            if await user_has_data(db, tg_existing.id):
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail="telegram_account_has_data",
                )
            await _delete_empty_auto_account(db, tg_existing)

        await _consume_link_code(db, code.id, now)
        target.telegram_id = tg_user.id
        target.last_seen_at = now
        try:
            await db.commit()
        except IntegrityError:
            await db.rollback()
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="telegram_already_linked_to_other_account",
            )
        return await _issue_tokens(db, response, target, now)

    user_result = await db.execute(
        select(User).where(User.telegram_id == tg_user.id)
    )
    user = user_result.scalar_one_or_none()

    if user is not None:
        if not user.is_active:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN, detail="account_deactivated"
            )
        return await _issue_tokens(db, response, user, now)

    full_name = " ".join(
        part for part in (tg_user.first_name.strip(), tg_user.last_name.strip()) if part
    ).strip()[:255] or None
    user = User(
        email=create_placeholder_email(tg_user.id),
        hashed_password=get_password_hash(secrets.token_urlsafe(32)),
        full_name=full_name,
        telegram_id=tg_user.id,
        is_verified=True,
        role=UserRole.USER,
        is_admin=False,
        is_active=True,
    )
    db.add(user)
    try:
        await db.commit()
        await db.refresh(user)
    except IntegrityError:
        # Two parallel first logins raced on telegram_id/placeholder email:
        # roll back and sign in the account the winner created.
        await db.rollback()
        retry_result = await db.execute(
            select(User).where(User.telegram_id == tg_user.id)
        )
        user = retry_result.scalar_one_or_none()
        if user is None:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="telegram_auth_conflict",
            )
        if not user.is_active:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN, detail="account_deactivated"
            )
    return await _issue_tokens(db, response, user, now)


@router.post("/users/me/telegram/link-code", response_model=TelegramLinkCodeResponse)
async def create_telegram_link_code(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Generate a one-time code + bot deep-link to attach Telegram."""
    if current_user.telegram_id is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT, detail="telegram_already_linked"
        )
    _enforce_rate_limit(
        f"telegram-link-code:user:{current_user.id}",
        TELEGRAM_LINK_CODE_USER_LIMIT,
        TELEGRAM_LINK_CODE_WINDOW_SECONDS,
        "Слишком много запросов кода привязки. Попробуйте позже.",
    )

    now = datetime.now(timezone.utc)
    expires_at = now + timedelta(minutes=TELEGRAM_LINK_CODE_TTL_MINUTES)

    for attempt in range(3):
        # Previous unused codes become invalid: only the newest one works.
        await db.execute(
            update(TelegramLinkCode)
            .where(
                TelegramLinkCode.user_id == current_user.id,
                TelegramLinkCode.used_at.is_(None),
            )
            .values(used_at=now)
        )
        code = generate_link_code()
        db.add(
            TelegramLinkCode(
                user_id=current_user.id,
                code_hash=hash_token(code),
                expires_at=expires_at,
            )
        )
        try:
            await db.commit()
            break
        except IntegrityError:
            await db.rollback()
            if attempt == 2:
                raise HTTPException(
                    status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                    detail="could_not_create_link_code",
                )

    username = (get_settings().TELEGRAM_BOT_USERNAME or "").strip().lstrip("@")
    deep_link = (
        f"https://t.me/{username}?start=link_{quote(code, safe='')}"
        if username
        else ""
    )
    return TelegramLinkCodeResponse(
        code=code, deep_link=deep_link, expires_at=expires_at
    )


@router.delete("/users/me/telegram", response_model=UserMe)
async def unlink_telegram(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Detach Telegram from an account that still has email + password."""
    if is_placeholder_email(current_user.email):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="cannot_unlink_only_login",
        )
    now = datetime.now(timezone.utc)
    current_user.telegram_id = None
    await db.execute(
        update(TelegramLinkCode)
        .where(
            TelegramLinkCode.user_id == current_user.id,
            TelegramLinkCode.used_at.is_(None),
        )
        .values(used_at=now)
    )
    await db.commit()
    await db.refresh(current_user)
    return _user_me(current_user)


@router.post("/users/me/email/request-code", response_model=VerificationResponse)
async def request_email_for_telegram_account(
    data: TelegramEmailRequest,
    request: Request = None,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Send a confirmation code before adding email + password to a TG account."""
    if not is_placeholder_email(current_user.email):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail="email_already_set"
        )
    email = data.email.strip().lower()
    _enforce_rate_limit(
        f"telegram-email:ip:{_client_key(request)}",
        RESEND_IP_LIMIT,
        RESEND_WINDOW_SECONDS,
        "Слишком много запросов кода. Попробуйте позже.",
    )
    _enforce_rate_limit(
        f"telegram-email:email:{email}",
        RESEND_EMAIL_LIMIT,
        RESEND_WINDOW_SECONDS,
        "Слишком много запросов кода для этого email. Попробуйте позже.",
    )

    existing_result = await db.execute(
        select(User).where(
            func.lower(User.email) == email, User.id != current_user.id
        )
    )
    if existing_result.scalar_one_or_none() is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT, detail="email_already_used"
        )

    code = await store_verification_code(
        db,
        email=email,
        purpose="link_email",
        password_hash=get_password_hash(data.password),
    )
    await send_verification_email(email, code, purpose="link_email")
    return VerificationResponse(status="code_sent", email=email)


@router.post("/users/me/email/confirm", response_model=UserMe)
async def confirm_email_for_telegram_account(
    data: TelegramEmailConfirm,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Confirm the mailed code and turn a Telegram-only user into email+password."""
    if not is_placeholder_email(current_user.email):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail="email_already_set"
        )
    email = data.email.strip().lower()
    _enforce_code_attempts(email, "link_email")

    result = await db.execute(
        select(VerificationCode).where(
            VerificationCode.email == email,
            VerificationCode.purpose == "link_email",
        )
    )
    stored = result.scalar_one_or_none()
    if stored is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail="code_not_found"
        )
    if _as_utc(stored.expires_at) < datetime.now(timezone.utc):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail="code_expired"
        )
    if not verify_verification_code(stored.code, data.code):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail="invalid_code"
        )
    if not stored.password_hash:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="password_data_missing",
        )

    taken_result = await db.execute(
        select(User).where(
            func.lower(User.email) == email, User.id != current_user.id
        )
    )
    if taken_result.scalar_one_or_none() is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT, detail="email_already_used"
        )

    current_user.email = email
    current_user.hashed_password = stored.password_hash
    current_user.is_verified = True
    current_user.updated_at = datetime.now(timezone.utc)
    await db.delete(stored)
    try:
        await db.commit()
    except IntegrityError:
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT, detail="email_already_used"
        )
    _clear_code_attempts(email, "link_email")
    await db.refresh(current_user)
    return _user_me(current_user)
