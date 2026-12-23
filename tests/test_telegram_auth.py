"""Telegram Mini App auth: initData validation, auto accounts, linking, email."""

import hashlib
import hmac
import json
import secrets
import uuid
from datetime import datetime, timedelta, timezone
from unittest.mock import AsyncMock
from urllib.parse import urlencode

import pytest
import pytest_asyncio
from fastapi import HTTPException, Response
from fastapi.security import OAuth2PasswordRequestForm
from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.api.v1.routes import telegram as telegram_routes
from app.api.v1.routes.auth import forgot_password, login
from app.api.v1.routes.users import _user_me
from app.core import ratelimit
from app.core.config import get_settings
from app.models import (
    Meal,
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
    VerificationRequest,
)
from app.services.auth import (
    decode_token,
    get_password_hash,
    hash_token,
    verify_password,
)
from app.services.telegram import (
    TelegramAuthError,
    create_placeholder_email,
    generate_link_code,
    is_placeholder_email,
    user_has_data,
    validate_init_data,
)

BOT_TOKEN = "123456:TEST_TELEGRAM_TOKEN"
BOT_USERNAME = "InspectorAiBot"
TG_BASE = 990_000_000_000


@pytest.fixture(autouse=True)
def _clear_rate_limits(monkeypatch):
    ratelimit.clear()
    monkeypatch.setattr(get_settings(), "TELEGRAM_BOT_TOKEN", BOT_TOKEN)
    monkeypatch.setattr(get_settings(), "TELEGRAM_BOT_USERNAME", BOT_USERNAME)
    monkeypatch.setattr(get_settings(), "TELEGRAM_AUTH_MAX_AGE_SECONDS", 600)
    yield
    ratelimit.clear()


def _tg_id() -> int:
    return TG_BASE + secrets.randbelow(9_000_000_000)


def _unique_email(prefix: str = "test_tg") -> str:
    return f"{prefix}_{uuid.uuid4().hex[:10]}@example.com"


@pytest_asyncio.fixture
async def tracked(db_session):
    """Remembers Telegram ids / emails so committed data is removed after a test."""
    state = {"tg_ids": set(), "emails": set(), "user_ids": set()}

    async def cleanup():
        await db_session.rollback()
        tg_ids = list(state["tg_ids"])
        emails = {e.strip().lower() for e in state["emails"] if e}
        emails.update(create_placeholder_email(tg_id) for tg_id in tg_ids)

        conditions = []
        if tg_ids:
            conditions.append(User.telegram_id.in_(tg_ids))
        if emails:
            conditions.append(User.email.in_(emails))
        if state["user_ids"]:
            conditions.append(User.id.in_(state["user_ids"]))
        if conditions:
            from sqlalchemy import or_

            rows = await db_session.execute(select(User).where(or_(*conditions)))
            for user in rows.scalars().all():
                emails.add(user.email.lower())
                state["user_ids"].add(user.id)

        if emails:
            await db_session.execute(
                delete(VerificationCode).where(VerificationCode.email.in_(emails))
            )
        if state["user_ids"]:
            user_ids = list(state["user_ids"])
            await db_session.execute(
                delete(RefreshToken).where(RefreshToken.user_id.in_(user_ids))
            )
            await db_session.execute(
                delete(RotatedRefreshToken).where(
                    RotatedRefreshToken.user_id.in_(user_ids)
                )
            )
            await db_session.execute(
                delete(TelegramLinkCode).where(
                    TelegramLinkCode.user_id.in_(user_ids)
                )
            )
            await db_session.execute(delete(User).where(User.id.in_(user_ids)))
        await db_session.commit()

    yield state
    await cleanup()


def _make_init_data(
    tg_id: int,
    *,
    token: str = BOT_TOKEN,
    auth_date: int | None = None,
    user_payload: dict | None = None,
    extra: dict | None = None,
    omit: tuple[str, ...] = (),
    blank_fields: bool = False,
) -> str:
    if auth_date is None:
        auth_date = int(datetime.now(timezone.utc).timestamp())
    user = user_payload if user_payload is not None else {
        "id": tg_id,
        "first_name": "Иван",
        "last_name": "Петров",
        "username": "ivan_tg",
        "language_code": "ru",
        "is_premium": True,
    }
    fields = {
        "query_id": "AAFakeQueryId",
        "user": json.dumps(user, separators=(",", ":"), ensure_ascii=False),
        "auth_date": str(auth_date),
    }
    if blank_fields:
        fields["signature"] = ""
    if extra:
        fields.update(extra)
    for key in omit:
        fields.pop(key, None)

    data_check_string = "\n".join(
        f"{key}={fields[key]}" for key in sorted(fields)
    )
    secret_key = hmac.new(
        b"WebAppData", token.encode("utf-8"), hashlib.sha256
    ).digest()
    expected_hash = hmac.new(
        secret_key, data_check_string.encode("utf-8"), hashlib.sha256
    ).hexdigest()
    if "hash" in omit:
        # Simulate a payload that arrived without a hash parameter at all.
        return urlencode(fields)
    return urlencode({**fields, "hash": expected_hash})


def _future_or_past(seconds: int) -> int:
    return int(datetime.now(timezone.utc).timestamp()) + seconds


# ---------------------------------------------------------------------------
# validate_init_data unit checks
# ---------------------------------------------------------------------------


def test_valid_init_data_is_accepted_with_extra_and_blank_fields():
    tg_id = 777001
    raw = _make_init_data(
        tg_id,
        extra={"signature": "sig123", "start_param": "link_ABC123"},
        blank_fields=True,
    )
    result = validate_init_data(raw, bot_token=BOT_TOKEN, now=datetime.now(timezone.utc))
    assert result.id == tg_id
    assert result.first_name == "Иван"
    assert result.last_name == "Петров"
    assert result.username == "ivan_tg"
    assert result.language_code == "ru"
    assert result.is_premium is True


def test_valid_init_data_with_blank_signature_and_query_id():
    raw = _make_init_data(777002, blank_fields=True)
    result = validate_init_data(raw, bot_token=BOT_TOKEN)
    assert result.id == 777002


@pytest.mark.parametrize("mutation", ["tamper_field", "tamper_hash", "wrong_token"])
def test_init_data_signature_tampering_is_rejected(mutation):
    raw = _make_init_data(777003)
    if mutation == "tamper_field":
        mutated = raw.replace("777003", "777004")
        with pytest.raises(TelegramAuthError) as exc:
            validate_init_data(mutated, bot_token=BOT_TOKEN)
        assert exc.value.reason == "invalid_signature"
    elif mutation == "tamper_hash":
        mutated = raw[:-1] + ("0" if raw[-1] != "0" else "1")
        with pytest.raises(TelegramAuthError) as exc:
            validate_init_data(mutated, bot_token=BOT_TOKEN)
        assert exc.value.reason == "invalid_signature"
    else:
        with pytest.raises(TelegramAuthError) as exc:
            validate_init_data(raw, bot_token="999:OTHER")
        assert exc.value.reason == "invalid_signature"


def test_init_data_missing_required_fields_is_malformed():
    for omit in (("hash",), ("user",), ("auth_date",), ("auth_date", "hash")):
        raw = _make_init_data(777005, omit=omit)
        with pytest.raises(TelegramAuthError) as exc:
            validate_init_data(raw, bot_token=BOT_TOKEN)
        assert exc.value.reason == "malformed"
    with pytest.raises(TelegramAuthError) as exc:
        validate_init_data("", bot_token=BOT_TOKEN)
    assert exc.value.reason == "malformed"
    # user without id
    raw = _make_init_data(1, user_payload={"first_name": "NoId"})
    with pytest.raises(TelegramAuthError) as exc:
        validate_init_data(raw, bot_token=BOT_TOKEN)
    assert exc.value.reason == "malformed"
    # invalid user JSON
    fields = {
        "auth_date": str(_future_or_past(0)),
        "user": "not-json",
    }
    data_check_string = "\n".join(f"{k}={fields[k]}" for k in sorted(fields))
    secret_key = hmac.new(b"WebAppData", BOT_TOKEN.encode(), hashlib.sha256).digest()
    fields["hash"] = hmac.new(
        secret_key, data_check_string.encode(), hashlib.sha256
    ).hexdigest()
    with pytest.raises(TelegramAuthError) as exc:
        validate_init_data(urlencode(fields), bot_token=BOT_TOKEN)
    assert exc.value.reason == "malformed"


def test_init_data_expired_and_future_auth_date():
    expired = _make_init_data(777006, auth_date=_future_or_past(-601))
    with pytest.raises(TelegramAuthError) as exc:
        validate_init_data(expired, bot_token=BOT_TOKEN)
    assert exc.value.reason == "expired"

    fresh = _make_init_data(777006, auth_date=_future_or_past(-300))
    assert validate_init_data(fresh, bot_token=BOT_TOKEN).id == 777006

    future = _make_init_data(777006, auth_date=_future_or_past(120))
    with pytest.raises(TelegramAuthError) as exc:
        validate_init_data(future, bot_token=BOT_TOKEN)
    assert exc.value.reason == "expired"


def test_placeholder_email_and_link_code_helpers():
    email = create_placeholder_email(123456789012)
    assert email == "tg_123456789012@telegram.example"
    assert is_placeholder_email(email)
    assert is_placeholder_email(" TG_123@telegram.example ")
    assert not is_placeholder_email("user@example.com")
    assert not is_placeholder_email("tg_abc@telegram.example")
    assert not is_placeholder_email(None)
    code = generate_link_code()
    assert 4 <= len(code) <= 64
    assert generate_link_code() != code


# ---------------------------------------------------------------------------
# /auth/telegram endpoint
# ---------------------------------------------------------------------------


async def _telegram_auth(db, init_data: str, link_code: str | None = None):
    response = Response()
    token = await telegram_routes.telegram_auth(
        TelegramAuthRequest(init_data=init_data, link_code=link_code),
        response=response,
        request=None,
        db=db,
    )
    return token, response


@pytest.mark.asyncio
async def test_first_login_creates_placeholder_account(db_session, tracked):
    tg_id = _tg_id()
    tracked["tg_ids"].add(tg_id)
    raw = _make_init_data(tg_id)

    token, response = await _telegram_auth(db_session, raw)
    assert token.access_token
    payload = decode_token(token.access_token)
    assert payload is not None and payload.type == "access"
    user_id = int(payload.sub)

    user = (
        await db_session.execute(select(User).where(User.id == user_id))
    ).scalar_one()
    assert user.telegram_id == tg_id
    assert user.email == f"tg_{tg_id}@telegram.example"
    assert user.full_name == "Иван Петров"
    assert user.is_verified is True
    assert user.is_active is True
    assert user.is_admin is False
    assert user.role == UserRole.USER
    assert user.last_seen_at is not None
    # nobody can log in with the throwaway random password
    assert verify_password("anything", user.hashed_password) is False

    cookies = "\n".join(response.headers.getlist("set-cookie"))
    assert "access_token=" in cookies and "HttpOnly" in cookies
    assert "refresh_token=" in cookies

    me = _user_me(user)
    assert me.telegram_linked is True
    assert me.email_is_placeholder is True

    # second login returns the same account
    token2, _ = await _telegram_auth(db_session, raw)
    payload2 = decode_token(token2.access_token)
    assert payload2 is not None and int(payload2.sub) == user_id
    count = (
        await db_session.execute(
            select(func.count()).select_from(User).where(User.telegram_id == tg_id)
        )
    ).scalar_one()
    assert count == 1


@pytest.mark.asyncio
async def test_login_of_deactivated_telegram_account_is_403(
    db_session, tracked
):
    tg_id = _tg_id()
    tracked["tg_ids"].add(tg_id)
    raw = _make_init_data(tg_id)
    await _telegram_auth(db_session, raw)
    user = (
        await db_session.execute(select(User).where(User.telegram_id == tg_id))
    ).scalar_one()
    user.is_active = False
    await db_session.commit()

    with pytest.raises(HTTPException) as exc:
        await _telegram_auth(db_session, raw)
    assert exc.value.status_code == 403
    assert exc.value.detail == "account_deactivated"


@pytest.mark.asyncio
async def test_auth_telegram_requires_configured_bot_token(
    db_session, monkeypatch
):
    monkeypatch.setattr(get_settings(), "TELEGRAM_BOT_TOKEN", "")
    raw = _make_init_data(_tg_id())
    with pytest.raises(HTTPException) as exc:
        await _telegram_auth(db_session, raw)
    assert exc.value.status_code == 503
    assert exc.value.detail == "telegram_auth_not_configured"


@pytest.mark.asyncio
async def test_auth_telegram_rejects_bad_and_expired_init_data(
    db_session, tracked
):
    tg_id = _tg_id()
    raw = _make_init_data(tg_id)

    with pytest.raises(HTTPException) as exc:
        await _telegram_auth(db_session, raw.replace(str(tg_id), str(tg_id + 1)))
    assert exc.value.status_code == 401
    assert exc.value.detail == "invalid_init_data"

    expired = _make_init_data(tg_id, auth_date=_future_or_past(-3600))
    with pytest.raises(HTTPException) as exc:
        await _telegram_auth(db_session, expired)
    assert exc.value.status_code == 401
    assert exc.value.detail == "init_data_expired"

    malformed = _make_init_data(tg_id, omit=("user",))
    with pytest.raises(HTTPException) as exc:
        await _telegram_auth(db_session, malformed)
    assert exc.value.status_code == 400
    assert exc.value.detail == "invalid_init_data"


@pytest.mark.asyncio
async def test_first_login_concurrent_integrity_error_signs_in_winner(
    db_session, tracked, monkeypatch
):
    tg_id = _tg_id()
    tracked["tg_ids"].add(tg_id)
    raw = _make_init_data(tg_id)
    winner_id = {}

    real_commit = db_session.commit
    state = {"triggered": False}

    async def racing_commit():
        if not state["triggered"]:
            state["triggered"] = True
            engine = create_async_engine(get_settings().DATABASE_URL, echo=False)
            maker = async_sessionmaker(
                engine, class_=AsyncSession, expire_on_commit=False, autoflush=False
            )
            try:
                async with maker() as other:
                    winner = User(
                        email=create_placeholder_email(tg_id),
                        hashed_password=get_password_hash(secrets.token_urlsafe(8)),
                        telegram_id=tg_id,
                        is_verified=True,
                        is_active=True,
                        role=UserRole.USER,
                    )
                    other.add(winner)
                    await other.commit()
                    await other.refresh(winner)
                    winner_id["id"] = winner.id
            finally:
                await engine.dispose()
            await real_commit()
        else:
            await real_commit()

    monkeypatch.setattr(db_session, "commit", racing_commit)

    token, _ = await _telegram_auth(db_session, raw)
    payload = decode_token(token.access_token)
    assert payload is not None
    assert int(payload.sub) == winner_id["id"]


# ---------------------------------------------------------------------------
# Link codes + linking to an email account
# ---------------------------------------------------------------------------


async def _make_email_user(db, tracked, password: str = "password123") -> User:
    email = _unique_email("test_tg_email")
    tracked["emails"].add(email)
    user = User(
        email=email,
        hashed_password=get_password_hash(password),
        full_name="Email User",
        is_verified=True,
        is_active=True,
    )
    db.add(user)
    await db.commit()
    await db.refresh(user)
    tracked["user_ids"].add(user.id)
    return user


async def _set_active(db, user: User) -> User:
    db.add(user)
    await db.commit()
    await db.refresh(user)
    return user


@pytest.mark.asyncio
async def test_link_code_generation_and_basic_link(db_session, tracked):
    user = await _make_email_user(db_session, tracked)
    assert _user_me(user).telegram_linked is False
    assert _user_me(user).email_is_placeholder is False

    result = await telegram_routes.create_telegram_link_code(
        current_user=user, db=db_session
    )
    assert result.code
    assert result.deep_link == (
        f"https://t.me/{BOT_USERNAME}?start=link_{result.code}"
    )
    assert result.expires_at > datetime.now(timezone.utc) + timedelta(minutes=9)

    # second generation invalidates the earlier unused code
    second = await telegram_routes.create_telegram_link_code(
        current_user=user, db=db_session
    )
    old_row = (
        await db_session.execute(
            select(TelegramLinkCode).where(
                TelegramLinkCode.code_hash == hash_token(result.code)
            )
        )
    ).scalar_one()
    assert old_row.used_at is not None

    tg_id = _tg_id()
    tracked["tg_ids"].add(tg_id)
    token, response = await _telegram_auth(
        db_session, _make_init_data(tg_id), link_code=second.code
    )
    payload = decode_token(token.access_token)
    assert payload is not None and int(payload.sub) == user.id
    await db_session.refresh(user)
    assert user.telegram_id == tg_id
    assert user.email.startswith("test_tg_email_")
    assert "access_token=" in "\n".join(response.headers.getlist("set-cookie"))

    code_row = (
        await db_session.execute(
            select(TelegramLinkCode).where(
                TelegramLinkCode.code_hash == hash_token(second.code)
            )
        )
    ).scalar_one()
    assert code_row.used_at is not None

    # no placeholder account was created for this Telegram id
    count = (
        await db_session.execute(
            select(func.count())
            .select_from(User)
            .where(User.email == create_placeholder_email(tg_id))
        )
    ).scalar_one()
    assert count == 0

    # a linked user cannot generate another link code
    with pytest.raises(HTTPException) as exc:
        await telegram_routes.create_telegram_link_code(
            current_user=user, db=db_session
        )
    assert exc.value.status_code == 409
    assert exc.value.detail == "telegram_already_linked"


@pytest.mark.asyncio
async def test_link_code_reuse_expiry_invalid_and_unlinked_target_errors(
    db_session, tracked
):
    user = await _make_email_user(db_session, tracked)
    tg_id = _tg_id()
    other_tg_id = _tg_id() + 1
    tracked["tg_ids"].update({tg_id, other_tg_id})

    # invalid code
    with pytest.raises(HTTPException) as exc:
        await _telegram_auth(
            db_session, _make_init_data(tg_id), link_code="NOPE1234"
        )
    assert exc.value.status_code == 400
    assert exc.value.detail == "invalid_link_code"

    # reuse: link successfully first
    generated = await telegram_routes.create_telegram_link_code(
        current_user=user, db=db_session
    )
    await _telegram_auth(
        db_session, _make_init_data(tg_id), link_code=generated.code
    )
    with pytest.raises(HTTPException) as exc:
        await _telegram_auth(
            db_session, _make_init_data(other_tg_id), link_code=generated.code
        )
    assert exc.value.status_code == 400
    assert exc.value.detail == "link_code_used"

    # expired code
    user2 = await _make_email_user(db_session, tracked)
    expires_code = await telegram_routes.create_telegram_link_code(
        current_user=user2, db=db_session
    )
    row = (
        await db_session.execute(
            select(TelegramLinkCode).where(
                TelegramLinkCode.code_hash == hash_token(expires_code.code)
            )
        )
    ).scalar_one()
    row.expires_at = datetime.now(timezone.utc) - timedelta(minutes=1)
    await db_session.commit()
    with pytest.raises(HTTPException) as exc:
        await _telegram_auth(
            db_session,
            _make_init_data(tg_id + 2),
            link_code=expires_code.code,
        )
    assert exc.value.status_code == 400
    assert exc.value.detail == "expired_link_code"

    # target already linked to a different Telegram account
    user3 = await _make_email_user(db_session, tracked)
    code3 = await telegram_routes.create_telegram_link_code(
        current_user=user3, db=db_session
    )
    user3.telegram_id = other_tg_id
    await db_session.commit()
    with pytest.raises(HTTPException) as exc:
        await _telegram_auth(
            db_session, _make_init_data(tg_id + 3), link_code=code3.code
        )
    assert exc.value.status_code == 409
    assert exc.value.detail == "telegram_already_linked_to_other_account"


@pytest.mark.asyncio
async def test_link_code_for_same_already_linked_telegram(db_session, tracked):
    user = await _make_email_user(db_session, tracked)
    tg_id = _tg_id()
    tracked["tg_ids"].add(tg_id)
    generated = await telegram_routes.create_telegram_link_code(
        current_user=user, db=db_session
    )
    await _telegram_auth(
        db_session, _make_init_data(tg_id), link_code=generated.code
    )

    # Manual fresh code targeting the same already-linked account.
    raw_code = generate_link_code()
    db_session.add(
        TelegramLinkCode(
            user_id=user.id,
            code_hash=hash_token(raw_code),
            expires_at=datetime.now(timezone.utc) + timedelta(minutes=10),
        )
    )
    await db_session.commit()

    token, _ = await _telegram_auth(
        db_session, _make_init_data(tg_id), link_code=raw_code
    )
    payload = decode_token(token.access_token)
    assert payload is not None and int(payload.sub) == user.id


@pytest.mark.asyncio
async def test_link_deletes_empty_auto_account_and_keeps_data_account(
    db_session, tracked
):
    tg_id = _tg_id()
    tracked["tg_ids"].add(tg_id)
    raw = _make_init_data(tg_id)
    await _telegram_auth(db_session, raw)
    auto_user = (
        await db_session.execute(select(User).where(User.telegram_id == tg_id))
    ).scalar_one()
    auto_id = auto_user.id
    tracked["user_ids"].add(auto_id)
    assert await user_has_data(db_session, auto_id) is False
    assert (
        await db_session.execute(
            select(func.count())
            .select_from(RefreshToken)
            .where(RefreshToken.user_id == auto_id)
        )
    ).scalar_one() >= 1

    target = await _make_email_user(db_session, tracked)
    generated = await telegram_routes.create_telegram_link_code(
        current_user=target, db=db_session
    )
    token, _ = await _telegram_auth(
        db_session, raw, link_code=generated.code
    )
    payload = decode_token(token.access_token)
    assert payload is not None and int(payload.sub) == target.id

    await db_session.refresh(target)
    assert target.telegram_id == tg_id
    assert (
        await db_session.execute(select(User).where(User.id == auto_id))
    ).scalar_one_or_none() is None
    assert (
        await db_session.execute(
            select(func.count())
            .select_from(RefreshToken)
            .where(RefreshToken.user_id == auto_id)
        )
    ).scalar_one() == 0

    # Now repeat with an auto account that contains domain data -> 409
    tg_id2 = _tg_id()
    tracked["tg_ids"].add(tg_id2)
    raw2 = _make_init_data(tg_id2)
    await _telegram_auth(db_session, raw2)
    auto2 = (
        await db_session.execute(select(User).where(User.telegram_id == tg_id2))
    ).scalar_one()
    tracked["user_ids"].add(auto2.id)
    db_session.add(
        Meal(
            user_id=auto2.id,
            dish_name="Овсянка",
            eaten_at=datetime.now(timezone.utc),
        )
    )
    await db_session.commit()
    assert await user_has_data(db_session, auto2.id) is True

    target2 = await _make_email_user(db_session, tracked)
    generated2 = await telegram_routes.create_telegram_link_code(
        current_user=target2, db=db_session
    )
    with pytest.raises(HTTPException) as exc:
        await _telegram_auth(db_session, raw2, link_code=generated2.code)
    assert exc.value.status_code == 409
    assert exc.value.detail == "telegram_account_has_data"
    await db_session.refresh(target2)
    assert target2.telegram_id is None
    auto2_row = (
        await db_session.execute(select(User).where(User.id == auto2.id))
    ).scalar_one_or_none()
    assert auto2_row is not None
    code_row = (
        await db_session.execute(
            select(TelegramLinkCode).where(
                TelegramLinkCode.code_hash == hash_token(generated2.code)
            )
        )
    ).scalar_one()
    assert code_row.used_at is None


@pytest.mark.asyncio
async def test_link_code_endpoint_requires_username_for_deep_link(
    db_session, tracked, monkeypatch
):
    monkeypatch.setattr(get_settings(), "TELEGRAM_BOT_USERNAME", "")
    user = await _make_email_user(db_session, tracked)
    generated = await telegram_routes.create_telegram_link_code(
        current_user=user, db=db_session
    )
    assert generated.deep_link == ""


# ---------------------------------------------------------------------------
# Unlink
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_unlink_telegram(db_session, tracked):
    user = await _make_email_user(db_session, tracked)
    tg_id = _tg_id()
    tracked["tg_ids"].add(tg_id)
    user.telegram_id = tg_id
    await db_session.commit()

    me = await telegram_routes.unlink_telegram(
        current_user=user, db=db_session
    )
    assert me.telegram_linked is False
    await db_session.refresh(user)
    assert user.telegram_id is None
    assert me.email == user.email


@pytest.mark.asyncio
async def test_unlink_is_rejected_for_placeholder_account(db_session, tracked):
    tg_id = _tg_id()
    tracked["tg_ids"].add(tg_id)
    raw = _make_init_data(tg_id)
    await _telegram_auth(db_session, raw)
    user = (
        await db_session.execute(select(User).where(User.telegram_id == tg_id))
    ).scalar_one()
    tracked["user_ids"].add(user.id)

    with pytest.raises(HTTPException) as exc:
        await telegram_routes.unlink_telegram(
            current_user=user, db=db_session
        )
    assert exc.value.status_code == 400
    assert exc.value.detail == "cannot_unlink_only_login"
    await db_session.refresh(user)
    assert user.telegram_id == tg_id


# ---------------------------------------------------------------------------
# Adding email + password to a Telegram-created account
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_telegram_account_adds_email_and_password_then_logs_in(
    db_session, tracked, monkeypatch
):
    tg_id = _tg_id()
    tracked["tg_ids"].add(tg_id)
    raw = _make_init_data(tg_id)
    await _telegram_auth(db_session, raw)
    user = (
        await db_session.execute(select(User).where(User.telegram_id == tg_id))
    ).scalar_one()
    tracked["user_ids"].add(user.id)

    email = _unique_email("test_tg_newmail")
    tracked["emails"].add(email)
    sent = AsyncMock(return_value=True)
    monkeypatch.setattr(telegram_routes, "send_verification_email", sent)

    response = await telegram_routes.request_email_for_telegram_account(
        TelegramEmailRequest(email=email, password="newpassword123"),
        request=None,
        current_user=user,
        db=db_session,
    )
    assert response.status == "code_sent"
    assert sent.await_count == 1
    email_arg, code_arg, = sent.await_args.args
    assert email_arg == email
    assert sent.await_args.kwargs.get("purpose") == "link_email"
    assert len(code_arg) == 6

    stored = (
        await db_session.execute(
            select(VerificationCode).where(
                VerificationCode.email == email,
                VerificationCode.purpose == "link_email",
            )
        )
    ).scalar_one()
    assert stored.code != code_arg
    assert verify_password("newpassword123", stored.password_hash)

    # wrong code does not confirm
    with pytest.raises(HTTPException) as exc:
        await telegram_routes.confirm_email_for_telegram_account(
            TelegramEmailConfirm(email=email, code="000000"),
            current_user=user,
            db=db_session,
        )
    assert exc.value.status_code == 400
    assert exc.value.detail == "invalid_code"

    me = await telegram_routes.confirm_email_for_telegram_account(
        TelegramEmailConfirm(email=email, code=code_arg),
        current_user=user,
        db=db_session,
    )
    assert me.email == email
    assert me.email_is_placeholder is False
    assert me.telegram_linked is True
    await db_session.refresh(user)
    assert user.email == email
    assert user.telegram_id == tg_id
    assert user.is_verified is True

    # regular email+password login now works on the same account
    login_response = Response()
    token = await login(
        response=login_response,
        form_data=OAuth2PasswordRequestForm(
            username=email, password="newpassword123"
        ),
        db=db_session,
        request=None,
    )
    payload = decode_token(token.access_token)
    assert payload is not None and int(payload.sub) == user.id


@pytest.mark.asyncio
async def test_email_for_telegram_account_rejects_taken_and_non_placeholder(
    db_session, tracked, monkeypatch
):
    sent = AsyncMock(return_value=True)
    monkeypatch.setattr(telegram_routes, "send_verification_email", sent)

    # a regular email user cannot call request-code/confirm
    regular = await _make_email_user(db_session, tracked)
    with pytest.raises(HTTPException) as exc:
        await telegram_routes.request_email_for_telegram_account(
            TelegramEmailRequest(
                email=_unique_email("test_tg_other"), password="password123"
            ),
            request=None,
            current_user=regular,
            db=db_session,
        )
    assert exc.value.status_code == 400
    assert exc.value.detail == "email_already_set"
    with pytest.raises(HTTPException) as exc:
        await telegram_routes.confirm_email_for_telegram_account(
            TelegramEmailConfirm(email=regular.email, code="123456"),
            current_user=regular,
            db=db_session,
        )
    assert exc.value.status_code == 400
    assert exc.value.detail == "email_already_set"
    assert sent.await_count == 0

    # telegram-created account tries to use an already registered email
    tg_id = _tg_id()
    tracked["tg_ids"].add(tg_id)
    await _telegram_auth(db_session, _make_init_data(tg_id))
    tg_user = (
        await db_session.execute(select(User).where(User.telegram_id == tg_id))
    ).scalar_one()
    tracked["user_ids"].add(tg_user.id)

    taken_email = _unique_email("test_tg_taken")
    tracked["emails"].add(taken_email)
    other = User(
        email=taken_email,
        hashed_password=get_password_hash("otherpass123"),
        is_verified=True,
        is_active=True,
    )
    db_session.add(other)
    await db_session.commit()
    tracked["user_ids"].add(other.id)

    with pytest.raises(HTTPException) as exc:
        await telegram_routes.request_email_for_telegram_account(
            TelegramEmailRequest(email=taken_email, password="password123"),
            request=None,
            current_user=tg_user,
            db=db_session,
        )
    assert exc.value.status_code == 409
    assert exc.value.detail == "email_already_used"
    assert sent.await_count == 0

    # email becomes taken between request and confirm
    free_email = _unique_email("test_tg_race")
    tracked["emails"].add(free_email)
    await telegram_routes.request_email_for_telegram_account(
        TelegramEmailRequest(email=free_email, password="password123"),
        request=None,
        current_user=tg_user,
        db=db_session,
    )
    code = sent.await_args.args[1]
    competitor = User(
        email=free_email,
        hashed_password=get_password_hash("competitor123"),
        is_verified=True,
        is_active=True,
    )
    db_session.add(competitor)
    await db_session.commit()
    tracked["user_ids"].add(competitor.id)
    with pytest.raises(HTTPException) as exc:
        await telegram_routes.confirm_email_for_telegram_account(
            TelegramEmailConfirm(email=free_email, code=code),
            current_user=tg_user,
            db=db_session,
        )
    assert exc.value.status_code == 409
    assert exc.value.detail == "email_already_used"
    await db_session.refresh(tg_user)
    assert tg_user.email == create_placeholder_email(tg_id)


@pytest.mark.asyncio
async def test_confirm_email_unknown_code(db_session, tracked):
    tg_id = _tg_id()
    tracked["tg_ids"].add(tg_id)
    await _telegram_auth(db_session, _make_init_data(tg_id))
    user = (
        await db_session.execute(select(User).where(User.telegram_id == tg_id))
    ).scalar_one()
    tracked["user_ids"].add(user.id)
    email = _unique_email("test_tg_nocode")
    tracked["emails"].add(email)
    with pytest.raises(HTTPException) as exc:
        await telegram_routes.confirm_email_for_telegram_account(
            TelegramEmailConfirm(email=email, code="123456"),
            current_user=user,
            db=db_session,
        )
    assert exc.value.status_code == 400
    assert exc.value.detail == "code_not_found"


# ---------------------------------------------------------------------------
# forgot-password and UserMe flags
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_forgot_password_skips_placeholder_email(
    db_session, tracked, monkeypatch
):
    tg_id = _tg_id()
    tracked["tg_ids"].add(tg_id)
    await _telegram_auth(db_session, _make_init_data(tg_id))
    user = (
        await db_session.execute(select(User).where(User.telegram_id == tg_id))
    ).scalar_one()
    tracked["user_ids"].add(user.id)
    tracked["emails"].add(user.email)

    sent = AsyncMock(return_value=True)
    monkeypatch.setattr(
        "app.api.v1.routes.auth.send_verification_email", sent
    )
    response = await forgot_password(
        VerificationRequest(email=user.email), request=None, db=db_session
    )
    assert response.status == "code_sent"
    assert sent.await_count == 0
    codes = (
        await db_session.execute(
            select(VerificationCode).where(
                VerificationCode.email == user.email,
                VerificationCode.purpose == "reset_password",
            )
        )
    ).scalars().all()
    assert codes == []


@pytest.mark.asyncio
async def test_user_me_flags_for_email_and_placeholder(
    db_session, tracked, monkeypatch
):
    regular = await _make_email_user(db_session, tracked)
    me = _user_me(regular)
    assert me.telegram_linked is False
    assert me.email_is_placeholder is False

    tg_id = _tg_id()
    tracked["tg_ids"].add(tg_id)
    await _telegram_auth(db_session, _make_init_data(tg_id))
    tg_user = (
        await db_session.execute(select(User).where(User.telegram_id == tg_id))
    ).scalar_one()
    tracked["user_ids"].add(tg_user.id)
    me2 = _user_me(tg_user)
    assert me2.telegram_linked is True
    assert me2.email_is_placeholder is True

    # forgot-password for a regular email still sends the email
    sent = AsyncMock(return_value=True)
    monkeypatch.setattr(
        "app.api.v1.routes.auth.send_verification_email", sent
    )
    tracked["emails"].add(regular.email)
    response = await forgot_password(
        VerificationRequest(email=regular.email), request=None, db=db_session
    )
    assert response.status == "code_sent"
    assert sent.await_count == 1
