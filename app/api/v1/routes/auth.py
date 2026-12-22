import logging
from datetime import datetime, timezone

from app.core.config import get_settings
from app.core import ratelimit
from app.api.deps import get_current_user
from app.db.session import get_db
from app.models import User, UserRole, VerificationCode
from app.schemas import (
    PasswordResetConfirm,
    ResendCodeRequest,
    Token,
    UserRegister,
    VerificationRequest,
    VerificationResponse,
    VerificationVerify,
)
from app.services.auth import (
    create_user_tokens,
    get_password_hash,
    password_needs_rehash,
    revoke_all_user_refresh_tokens,
    rotate_refresh_token,
    store_verification_code,
    verify_password,
    verify_verification_code,
)
from app.services.email import send_verification_email
from fastapi import (
    APIRouter,
    Depends,
    HTTPException,
    Request,
    Response,
    status,
)
from fastapi.security import OAuth2PasswordRequestForm
from sqlalchemy import func, select, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from ._common import (
    FORGOT_EMAIL_LIMIT,
    FORGOT_IP_LIMIT,
    FORGOT_WINDOW_SECONDS,
    LOGIN_EMAIL_LIMIT,
    LOGIN_IP_LIMIT,
    LOGIN_WINDOW_SECONDS,
    REGISTER_EMAIL_LIMIT,
    REGISTER_IP_LIMIT,
    REGISTER_WINDOW_SECONDS,
    RESEND_EMAIL_LIMIT,
    RESEND_IP_LIMIT,
    RESEND_WINDOW_SECONDS,
    VERIFY_IP_LIMIT,
    VERIFY_WINDOW_SECONDS,
    _clear_code_attempts,
    _client_key,
    _enforce_code_attempts,
    _enforce_rate_limit,
)

router = APIRouter()
logger = logging.getLogger(__name__)
settings = get_settings()

# ===== Auth Routes =====


@router.post("/auth/register", response_model=VerificationResponse)
async def register(
    user_data: UserRegister,
    request: Request = None,
    db: AsyncSession = Depends(get_db),
):
    """Step 1 of registration: generates a 6-digit code and emails it.

    The user is not created yet — only a VerificationCode row is written.
    The caller must confirm the code via /auth/verify-register before the
    account exists in the database.
    """
    _enforce_rate_limit(
        f"register:ip:{_client_key(request)}",
        REGISTER_IP_LIMIT,
        REGISTER_WINDOW_SECONDS,
        "Слишком много попыток регистрации. Попробуйте позже.",
    )
    _enforce_rate_limit(
        f"register:email:{user_data.email.strip().lower()}",
        REGISTER_EMAIL_LIMIT,
        REGISTER_WINDOW_SECONDS,
        "Слишком много попыток регистрации для этого email. Попробуйте позже.",
    )

    result = await db.execute(select(User).where(User.email == user_data.email))
    if result.scalar_one_or_none():
        # Neutral answer: registration must not reveal whether an email is
        # already registered (account enumeration).
        return VerificationResponse(status="verification_required", email=user_data.email)

    code = await store_verification_code(
        db,
        email=user_data.email,
        purpose="register",
        password_hash=get_password_hash(user_data.password),
        full_name=user_data.full_name,
    )

    await send_verification_email(user_data.email, code, purpose="register")

    return VerificationResponse(status="verification_required", email=user_data.email)


@router.post("/auth/verify-register", response_model=Token)
async def verify_register(
    verify_data: VerificationVerify,
    response: Response,
    request: Request = None,
    db: AsyncSession = Depends(get_db),
):
    """Step 2 of registration: confirm the 6-digit code and create the user."""
    _enforce_rate_limit(
        f"verify-register:ip:{_client_key(request)}",
        VERIFY_IP_LIMIT,
        VERIFY_WINDOW_SECONDS,
        "Слишком много попыток подтверждения. Попробуйте позже.",
    )
    _enforce_code_attempts(verify_data.email, "register")

    result = await db.execute(
        select(VerificationCode).where(
            VerificationCode.email == verify_data.email,
            VerificationCode.purpose == "register",
        )
    )
    stored = result.scalar_one_or_none()
    if not stored:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Код не найден. Запросите новый код.",
        )

    if stored.expires_at < datetime.now(timezone.utc):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Срок действия кода истёк. Запросите новый код.",
        )

    if not verify_verification_code(stored.code, verify_data.code):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Неверный код подтверждения",
        )

    if not stored.password_hash:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Ошибка регистрации: данные не сохранены",
        )

    # Serialize the "first user becomes admin" decision. Two parallel
    # confirmations used to both see zero users and both become admin.
    bind = db.get_bind()
    if bind is not None and bind.dialect.name == "postgresql":
        await db.execute(text("SELECT pg_advisory_xact_lock(918273645)"))

    user_count_result = await db.execute(select(func.count()).select_from(User))
    total_users = int(user_count_result.scalar() or 0)

    user = User(
        email=stored.email,
        hashed_password=stored.password_hash,
        full_name=stored.full_name,
        is_admin=(total_users == 0),
        is_verified=True,
        role=UserRole.ADMIN if total_users == 0 else UserRole.USER,
    )
    db.add(user)
    await db.delete(stored)
    try:
        await db.commit()
    except IntegrityError:
        # A concurrent registration won the unique email race. The code row is
        # rolled back with it, so the caller can request a fresh code.
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Email already registered",
        )

    _clear_code_attempts(verify_data.email, "register")
    access_token, refresh_token = await create_user_tokens(db, user)
    # The refresh token is cookie-only, so a freshly verified account must get
    # the same pair of cookies as a login; otherwise its
    # session cannot outlive the first access token.
    # `Secure` is decided by config, not by the request URL: behind a TLS-
    # terminating proxy `request.url.is_secure` is False and the cookies would
    # ship without Secure in production.
    secure = settings.ENVIRONMENT == "production"
    response.set_cookie("access_token", access_token, httponly=True, samesite="lax", secure=secure, max_age=settings.ACCESS_TOKEN_EXPIRE_MINUTES*60)
    response.set_cookie("refresh_token", refresh_token, httponly=True, samesite="lax", secure=secure, max_age=settings.REFRESH_TOKEN_EXPIRE_DAYS*86400)
    return Token(access_token=access_token)


@router.post("/auth/resend-code", response_model=VerificationResponse)
async def resend_code(
    resend_data: ResendCodeRequest,
    request: Request = None,
    db: AsyncSession = Depends(get_db),
):
    """Generate a new verification code and email it again."""
    _enforce_rate_limit(
        f"resend:ip:{_client_key(request)}",
        RESEND_IP_LIMIT,
        RESEND_WINDOW_SECONDS,
        "Слишком много запросов кода. Попробуйте позже.",
    )
    _enforce_rate_limit(
        f"resend:email:{resend_data.email.strip().lower()}",
        RESEND_EMAIL_LIMIT,
        RESEND_WINDOW_SECONDS,
        "Слишком много запросов кода для этого email. Попробуйте позже.",
    )

    stored = None
    if resend_data.purpose == "register":
        result = await db.execute(
            select(VerificationCode).where(
                VerificationCode.email == resend_data.email,
                VerificationCode.purpose == "register",
            )
        )
        stored = result.scalar_one_or_none()
        # A register code carries the password hash that becomes the account.
        # Without a stored row there is nothing to resend, and creating a fresh
        # hash-less code would make /auth/verify-register fail with a 500.
        if stored is None or not stored.password_hash:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Регистрация не найдена. Начните регистрацию заново.",
            )

    code = await store_verification_code(
        db,
        email=resend_data.email,
        purpose=resend_data.purpose,
        password_hash=stored.password_hash if stored else None,
        full_name=stored.full_name if stored else None,
    )

    await send_verification_email(resend_data.email, code, purpose=resend_data.purpose)
    return VerificationResponse(status="code_sent", email=resend_data.email)


@router.post("/auth/forgot-password", response_model=VerificationResponse)
async def forgot_password(
    request_data: VerificationRequest,
    request: Request = None,
    db: AsyncSession = Depends(get_db),
):
    """Generate a password-reset code. Always returns success for security."""
    _enforce_rate_limit(
        f"forgot:ip:{_client_key(request)}",
        FORGOT_IP_LIMIT,
        FORGOT_WINDOW_SECONDS,
        "Слишком много запросов сброса пароля. Попробуйте позже.",
    )
    _enforce_rate_limit(
        f"forgot:email:{request_data.email.strip().lower()}",
        FORGOT_EMAIL_LIMIT,
        FORGOT_WINDOW_SECONDS,
        "Слишком много запросов сброса пароля для этого email. Попробуйте позже.",
    )

    result = await db.execute(select(User).where(User.email == request_data.email))
    user = result.scalar_one_or_none()

    if user:
        code = await store_verification_code(
            db, email=request_data.email, purpose="reset_password"
        )
        await send_verification_email(request_data.email, code, purpose="reset_password")

    return VerificationResponse(status="code_sent", email=request_data.email)


@router.post("/auth/verify-reset-code")
async def verify_reset_code(
    verify_data: VerificationVerify,
    request: Request = None,
    db: AsyncSession = Depends(get_db),
):
    """Verify a password-reset code without consuming it yet."""
    _enforce_rate_limit(
        f"verify-reset:ip:{_client_key(request)}",
        VERIFY_IP_LIMIT,
        VERIFY_WINDOW_SECONDS,
        "Слишком много попыток подтверждения. Попробуйте позже.",
    )
    _enforce_code_attempts(verify_data.email, "reset_password")

    result = await db.execute(
        select(VerificationCode).where(
            VerificationCode.email == verify_data.email,
            VerificationCode.purpose == "reset_password",
        )
    )
    stored = result.scalar_one_or_none()
    if not stored:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Код не найден. Запросите новый код.",
        )

    if stored.expires_at < datetime.now(timezone.utc):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Срок действия кода истёк. Запросите новый код.",
        )

    if not verify_verification_code(stored.code, verify_data.code):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Неверный код подтверждения",
        )

    return {"status": "verified", "email": verify_data.email}


@router.post("/auth/reset-password")
async def reset_password(
    reset_data: PasswordResetConfirm,
    request: Request = None,
    db: AsyncSession = Depends(get_db),
):
    """Verify the code, update the password and end every existing session."""
    _enforce_rate_limit(
        f"reset-password:ip:{_client_key(request)}",
        VERIFY_IP_LIMIT,
        VERIFY_WINDOW_SECONDS,
        "Слишком много попыток сброса пароля. Попробуйте позже.",
    )
    _enforce_code_attempts(reset_data.email, "reset_password")

    result = await db.execute(
        select(VerificationCode).where(
            VerificationCode.email == reset_data.email,
            VerificationCode.purpose == "reset_password",
        )
    )
    stored = result.scalar_one_or_none()
    if not stored:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Код не найден. Запросите новый код.",
        )

    if stored.expires_at < datetime.now(timezone.utc):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Срок действия кода истёк. Запросите новый код.",
        )

    if not verify_verification_code(stored.code, reset_data.code):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Неверный код подтверждения",
        )

    user_result = await db.execute(select(User).where(User.email == reset_data.email))
    user = user_result.scalar_one_or_none()
    if not user:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Пользователь не найден",
        )

    user.hashed_password = get_password_hash(reset_data.new_password)
    await db.delete(stored)
    await db.flush()
    # A password reset is also the "someone stole my account" button: every
    # refresh token and in-flight rotation record for the user is revoked, so
    # an attacker's session cannot outlive the reset.
    await revoke_all_user_refresh_tokens(db, user.id)
    _clear_code_attempts(reset_data.email, "reset_password")

    return {"status": "password_reset", "email": reset_data.email}


@router.post("/auth/login", response_model=Token)
async def login(
    response: Response,
    form_data: OAuth2PasswordRequestForm = Depends(),
    db: AsyncSession = Depends(get_db),
    request: Request = None,
):
    """Login with email and password"""
    _enforce_rate_limit(
        f"login:ip:{_client_key(request)}",
        LOGIN_IP_LIMIT,
        LOGIN_WINDOW_SECONDS,
        "Слишком много попыток входа. Подождите минуту.",
    )
    _enforce_rate_limit(
        f"login:email:{form_data.username.strip().lower()}",
        LOGIN_EMAIL_LIMIT,
        LOGIN_WINDOW_SECONDS,
        "Слишком много попыток входа для этого аккаунта. Подождите минуту.",
    )

    username = (form_data.username or "").strip().lower()
    result = await db.execute(select(User).where(func.lower(User.email) == username))
    user = result.scalar_one_or_none()

    if not user or not verify_password(form_data.password, user.hashed_password):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Incorrect email or password",
            headers={"WWW-Authenticate": "Bearer"},
        )

    if not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Inactive user",
        )

    # A successful login is the one point where the old truncating bcrypt hash
    # can be replaced without asking the user to do anything.
    if password_needs_rehash(user.hashed_password):
        user.hashed_password = get_password_hash(form_data.password)

    ratelimit.reset(f"login:email:{form_data.username.strip().lower()}")
    user.last_seen_at = datetime.now(timezone.utc)
    access_token, refresh_token = await create_user_tokens(db, user)
    secure = settings.ENVIRONMENT == "production"
    response.set_cookie("access_token", access_token, httponly=True, samesite="lax", secure=secure, max_age=settings.ACCESS_TOKEN_EXPIRE_MINUTES*60)
    response.set_cookie("refresh_token", refresh_token, httponly=True, samesite="lax", secure=secure, max_age=settings.REFRESH_TOKEN_EXPIRE_DAYS*86400)
    return Token(access_token=access_token)


@router.post("/auth/refresh", response_model=Token)
async def refresh_token(
    request: Request,
    response: Response,
    db: AsyncSession = Depends(get_db),
):
    """Refresh access token using refresh token from cookie.

    The HttpOnly refresh_token cookie is the only source of the refresh token;
    it is never returned in the body. The body carries just the new access
    token so the frontend can cache it for instant UI rendering on the next
    cold start (iOS standalone PWAs evict localStorage on process kill).
    """
    refresh = request.cookies.get("refresh_token")
    if not refresh:
        raise HTTPException(status_code=401, detail="No refresh token")
    try:
        access_token, new_refresh = await rotate_refresh_token(db, refresh)
    except ValueError as e:
        raise HTTPException(status_code=401, detail=str(e))
    secure = settings.ENVIRONMENT == "production"
    response.set_cookie("access_token", access_token, httponly=True, samesite="lax", secure=secure, max_age=settings.ACCESS_TOKEN_EXPIRE_MINUTES*60)
    response.set_cookie("refresh_token", new_refresh, httponly=True, samesite="lax", secure=secure, max_age=settings.REFRESH_TOKEN_EXPIRE_DAYS*86400)
    return Token(access_token=access_token)


@router.post("/auth/logout")
async def logout(
    request: Request,
    response: Response,
    db: AsyncSession = Depends(get_db),
):
    """Logout - revoke the refresh token even when the access token expired.

    Requiring a live access token here made logout impossible in exactly the
    case users need it: an expired access token. The refresh cookie is enough
    to identify the session to revoke.
    """
    from app.services.auth import revoke_refresh_token

    refresh = request.cookies.get("refresh_token")
    if refresh:
        await revoke_refresh_token(db, refresh)
    response.delete_cookie("access_token")
    response.delete_cookie("refresh_token")
    return {"message": "Successfully logged out"}


@router.post("/auth/logout-all")
async def logout_all(
    response: Response,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Logout from all devices - revoke all refresh tokens"""
    await revoke_all_user_refresh_tokens(db, current_user.id)
    response.delete_cookie("access_token")
    response.delete_cookie("refresh_token")
    return {"message": "Successfully logged out from all devices"}
