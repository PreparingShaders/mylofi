from datetime import datetime, timedelta, timezone
from typing import Optional
import hashlib
import hmac
import logging
import secrets
from jose import jwt, JWTError
import bcrypt
from pydantic import ValidationError
from sqlalchemy import delete, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.models import RefreshToken, RotatedRefreshToken, User, VerificationCode
from app.schemas import TokenPayload

settings = get_settings()
logger = logging.getLogger(__name__)

# How long a rotated refresh token pair is replayed to duplicate concurrent
# refresh requests before those requests are treated as invalid.
REFRESH_ROTATION_GRACE_SECONDS = 10


# New hashes are prefixed so a pre-SHA256 bcrypt hash can still verify and be
# upgraded on the next successful login. Raw bcrypt truncates at 72 bytes: two
# different long passwords with the same prefix used to be interchangeable.
PASSWORD_HASH_PREFIX = "sha256$"


def _password_digest(password: str) -> bytes:
    """SHA-256 digest fed to bcrypt, so no password is ever truncated."""
    return hashlib.sha256(password.encode("utf-8")).digest()


def verify_password(plain_password: str, hashed_password: str) -> bool:
    if hashed_password.startswith(PASSWORD_HASH_PREFIX):
        stored = hashed_password[len(PASSWORD_HASH_PREFIX):].encode()
        try:
            return bcrypt.checkpw(_password_digest(plain_password), stored)
        except ValueError:
            return False
    # Legacy row written before the prefix existed: bcrypt truncated the input
    # at 72 bytes. Verify it once, then login rehashes with the new scheme.
    try:
        return bcrypt.checkpw(plain_password.encode()[:72], hashed_password.encode())
    except ValueError:
        return False


def password_needs_rehash(hashed_password: str) -> bool:
    """True for hashes written by the old truncating scheme."""
    return not hashed_password.startswith(PASSWORD_HASH_PREFIX)


def get_password_hash(password: str) -> str:
    digest = bcrypt.hashpw(_password_digest(password), bcrypt.gensalt()).decode()
    return PASSWORD_HASH_PREFIX + digest


def create_access_token(data: dict, expires_delta: Optional[timedelta] = None) -> str:
    to_encode = data.copy()
    if expires_delta:
        expire = datetime.now(timezone.utc) + expires_delta
    else:
        expire = datetime.now(timezone.utc) + timedelta(minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES)
    to_encode.update({"exp": expire, "type": "access"})
    encoded_jwt = jwt.encode(to_encode, settings.SECRET_KEY, algorithm=settings.ALGORITHM)
    return encoded_jwt


def create_refresh_token(data: dict, expires_delta: Optional[timedelta] = None) -> str:
    to_encode = data.copy()
    if expires_delta:
        expire = datetime.now(timezone.utc) + expires_delta
    else:
        expire = datetime.now(timezone.utc) + timedelta(days=settings.REFRESH_TOKEN_EXPIRE_DAYS)
    to_encode.update({"exp": expire, "type": "refresh", "jti": secrets.token_urlsafe(32)})
    encoded_jwt = jwt.encode(to_encode, settings.SECRET_KEY, algorithm=settings.ALGORITHM)
    return encoded_jwt


def decode_token(token: str) -> Optional[TokenPayload]:
    try:
        payload = jwt.decode(token, settings.SECRET_KEY, algorithms=[settings.ALGORITHM])
        return TokenPayload(**payload)
    except (JWTError, ValidationError):
        # A correctly signed token can still be unusable: an old format may
        # lack ``sub``/``type`` and Pydantic rejects it. That is an invalid
        # credential, not a server error, so it must answer 401, not 500.
        return None


def hash_token(token: str) -> str:
    """Hash a token for storage in database"""
    return hashlib.sha256(token.encode()).hexdigest()


async def create_user_tokens(db: AsyncSession, user: User) -> tuple[str, str]:
    """Create access and refresh tokens for a user, store refresh token hash in DB"""
    version = int(getattr(user, "token_version", 0) or 0)
    access_token = create_access_token(
        {"sub": str(user.id), "email": user.email, "ver": version}
    )
    refresh_token = create_refresh_token({"sub": str(user.id)})

    # Store refresh token hash in DB
    refresh_token_hash = hash_token(refresh_token)
    expires_at = datetime.now(timezone.utc) + timedelta(days=settings.REFRESH_TOKEN_EXPIRE_DAYS)

    db_refresh_token = RefreshToken(
        user_id=user.id,
        token_hash=refresh_token_hash,
        expires_at=expires_at,
    )
    db.add(db_refresh_token)
    await db.commit()

    return access_token, refresh_token


async def revoke_refresh_token(db: AsyncSession, refresh_token: str) -> bool:
    """Revoke a refresh token and drop its rotation-grace record.

    Without removing RotatedRefreshToken, logout left a 10-second window in
    which replaying the old cookie still minted a fresh token pair.
    """
    token_hash = hash_token(refresh_token)
    result = await db.execute(
        select(RefreshToken).where(RefreshToken.token_hash == token_hash)
    )
    db_token = result.scalar_one_or_none()
    if db_token is not None:
        # Drop every rotation-grace record of this user, not only the current
        # token's hash: a rotated predecessor (T0) still had its grace row
        # after logout of the successor (T1), so replaying T0 minted a new
        # session within the 10-second window.
        await db.execute(
            delete(RotatedRefreshToken).where(
                or_(
                    RotatedRefreshToken.user_id == db_token.user_id,
                    RotatedRefreshToken.old_token_hash == token_hash,
                )
            )
        )
        db_token.revoked = True
        await db.commit()
        return True
    await db.execute(
        delete(RotatedRefreshToken).where(
            RotatedRefreshToken.old_token_hash == token_hash
        )
    )
    await db.commit()
    return False


async def revoke_all_user_refresh_tokens(db: AsyncSession, user_id: int) -> None:
    """Revoke all refresh tokens for a user and drop rotation grace records.

    The rotated-token table holds short-lived pairs that let concurrent refresh
    requests replay the same result. If they survived a password reset, a
    request already in flight could still exchange the old token for a new
    session, so they are deleted here as well.
    """
    result = await db.execute(
        select(RefreshToken).where(
            RefreshToken.user_id == user_id, ~RefreshToken.revoked
        )
    )
    tokens = result.scalars().all()
    for token in tokens:
        token.revoked = True
    await db.execute(
        delete(RotatedRefreshToken).where(RotatedRefreshToken.user_id == user_id)
    )
    # Invalidate already-issued access JWTs too: bumping token_version makes
    # get_current_user reject any token minted before logout-all/password reset.
    user_result = await db.execute(select(User).where(User.id == user_id))
    user = user_result.scalar_one_or_none()
    if user is not None:
        user.token_version = int(getattr(user, "token_version", 0) or 0) + 1
    await db.commit()


async def validate_refresh_token(db: AsyncSession, refresh_token: str) -> Optional[User]:
    """Validate a refresh token and return the associated user"""
    token_hash = hash_token(refresh_token)
    result = await db.execute(
        select(RefreshToken)
        .where(
            RefreshToken.token_hash == token_hash,
            ~RefreshToken.revoked,
            RefreshToken.expires_at > datetime.now(timezone.utc),
        )
    )
    db_token = result.scalar_one_or_none()
    if not db_token:
        return None

    result = await db.execute(select(User).where(User.id == db_token.user_id))
    user = result.scalar_one_or_none()
    # Deactivation must also end refresh-based sessions. Without this check a
    # disabled account could keep minting access tokens; every API call would
    # then answer 401, and the client would retry refresh forever.
    if user is None or not user.is_active:
        return None
    return user


async def _find_recent_rotation(
    db: AsyncSession, old_token_hash: str, now: datetime
) -> Optional[RotatedRefreshToken]:
    """Return a rotation record for this token that is still inside the grace window."""
    result = await db.execute(
        select(RotatedRefreshToken).where(
            RotatedRefreshToken.old_token_hash == old_token_hash,
            RotatedRefreshToken.expires_at > now,
        )
    )
    return result.scalar_one_or_none()


async def _record_rotation(
    db: AsyncSession,
    user_id: int,
    old_token_hash: str,
    rotated_at: datetime,
) -> None:
    """Persist a rotation so duplicate concurrent requests are detected.

    Only the hash of the consumed token is stored - never the new access or
    refresh token - so a read of this table cannot yield a working credential.
    A replay within the grace window is answered by issuing a fresh pair (see
    ``rotate_refresh_token``), not by replaying stored tokens.
    """
    # Purge expired records to keep the table small.
    await db.execute(
        delete(RotatedRefreshToken).where(RotatedRefreshToken.expires_at < rotated_at)
    )
    expires_at = rotated_at + timedelta(seconds=REFRESH_ROTATION_GRACE_SECONDS)

    try:
        db.add(
            RotatedRefreshToken(
                user_id=user_id,
                old_token_hash=old_token_hash,
                expires_at=expires_at,
            )
        )
        await db.commit()
    except IntegrityError as exc:
        # Another concurrent request already recorded this rotation. Roll back
        # our insert; the caller keeps the valid pair it just created.
        await db.rollback()
        sqlstate = getattr(exc.orig, "sqlstate", None) or getattr(
            exc.orig, "pgcode", None
        )
        if sqlstate != "23505":
            # Anything other than a duplicate-key race is a real database
            # problem. It must not be swallowed silently: doing so hid a broken
            # schema and turned refresh rotation into a no-op replay failure.
            logger.exception(
                "Could not record refresh rotation for user %s", user_id
            )


async def rotate_refresh_token(db: AsyncSession, refresh_token: str) -> tuple[str, str]:
    """Validate refresh token, revoke it, and issue a new token pair.

    Idempotent under concurrency: if the same refresh token was already rotated
    by a parallel request within the grace window, a freshly issued valid pair
    is returned instead of raising 401, so duplicate refreshes do not invalidate
    a live session. No token is ever read back from the rotation table - only
    the old token's hash is stored there.
    """
    token_hash = hash_token(refresh_token)
    now = datetime.now(timezone.utc)

    # A concurrent request may have rotated this token moments ago: issue a new
    # valid pair for the same user rather than failing the duplicate.
    rotated = await _find_recent_rotation(db, token_hash, now)
    if rotated:
        result = await db.execute(select(User).where(User.id == rotated.user_id))
        user = result.scalar_one_or_none()
        if user is None or not user.is_active:
            raise ValueError("Invalid or expired refresh token")
        return await create_user_tokens(db, user)

    user = await validate_refresh_token(db, refresh_token)
    if not user:
        raise ValueError("Invalid or expired refresh token")

    # Revoke the old refresh token
    await revoke_refresh_token(db, refresh_token)

    # Create the new token pair, then record only the consumed token's hash.
    access_token, new_refresh = await create_user_tokens(db, user)
    await _record_rotation(db, user.id, token_hash, now)
    return access_token, new_refresh


VERIFICATION_CODE_TTL_MINUTES = 10
VERIFICATION_CODE_LENGTH = 6


def generate_verification_code() -> str:
    """Generate a cryptographically strong numeric verification code."""
    return "".join(str(secrets.randbelow(10)) for _ in range(VERIFICATION_CODE_LENGTH))


def hash_verification_code(code: str) -> str:
    """Keyed hash stored in the DB instead of the plaintext one-time code.

    A leaked database dump/backup no longer exposes live reset/registration
    codes; the 6-digit value is only known to the email recipient and this
    process (pepper = SECRET_KEY).
    """
    return hmac.new(
        settings.SECRET_KEY.encode("utf-8"),
        str(code).strip().encode("utf-8"),
        hashlib.sha256,
    ).hexdigest()


def verify_verification_code(stored_code: str, provided_code: str) -> bool:
    """Compare a provided code against the stored keyed hash in constant time."""
    expected = hash_verification_code(provided_code)
    return secrets.compare_digest(str(stored_code), expected)


async def store_verification_code(
    db: AsyncSession,
    email: str,
    purpose: str,
    password_hash: str | None = None,
    full_name: str | None = None,
) -> str:
    """Create or replace a verification code for (email, purpose).

    Returns the plaintext code for delivery by email; only its keyed hash is
    persisted.
    """
    code = generate_verification_code()
    code_hash = hash_verification_code(code)
    expires_at = datetime.now(timezone.utc) + timedelta(
        minutes=VERIFICATION_CODE_TTL_MINUTES
    )

    result = await db.execute(
        select(VerificationCode).where(
            VerificationCode.email == email,
            VerificationCode.purpose == purpose,
        )
    )
    existing = result.scalar_one_or_none()
    if existing:
        existing.code = code_hash
        existing.expires_at = expires_at
        existing.password_hash = password_hash
        existing.full_name = full_name
    else:
        db_code = VerificationCode(
            email=email,
            code=code_hash,
            purpose=purpose,
            expires_at=expires_at,
            password_hash=password_hash,
            full_name=full_name,
        )
        db.add(db_code)

    try:
        await db.commit()
    except IntegrityError:
        # A parallel request for the same (email, purpose) inserted first.
        # Replace its row with this code instead of leaving two live codes
        # (which would make the next read raise MultipleResultsFound).
        await db.rollback()
        result = await db.execute(
            select(VerificationCode).where(
                VerificationCode.email == email,
                VerificationCode.purpose == purpose,
            )
        )
        existing = result.scalar_one_or_none()
        if existing is None:
            raise
        existing.code = code_hash
        existing.expires_at = expires_at
        existing.password_hash = password_hash
        existing.full_name = full_name
        await db.commit()
    return code