"""Telegram Mini App helpers: initData verification and account linking.

Only the server-side bot token can validate ``Telegram.WebApp.initData``; the
token is never sent to or read by the frontend. Verification follows the
official Mini Apps scheme:

- parse the query string, drop ``hash``;
- sort the remaining fields by key and join them as ``key=value`` lines;
- ``secret_key = HMAC_SHA256(key=b"WebAppData", msg=bot_token)``;
- expected hash = ``HMAC_SHA256(key=secret_key, msg=data_check_string)``.
"""

from __future__ import annotations

import hashlib
import hmac
import json
import re
import secrets
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Optional
from urllib.parse import parse_qsl

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.models import (
    BodyMeasurement,
    DailySummary,
    ExerciseCatalog,
    Feedback,
    Meal,
    PeriodSummary,
    SynergyEvent,
    User,
    UserWorkoutPreferences,
    WorkoutProgram,
    WorkoutSession,
    WorkoutTemplate,
)

# Tolerated clock skew for an auth_date slightly in the future.
FUTURE_AUTH_DATE_SKEW_SECONDS = 60

_PLACEHOLDER_EMAIL_RE = re.compile(r"^tg_\d+@telegram\.example$")


class TelegramAuthError(Exception):
    """A rejected initData payload, with a stable machine-readable reason."""

    def __init__(self, reason: str):
        self.reason = reason
        super().__init__(reason)


@dataclass(frozen=True)
class TelegramInitUser:
    id: int
    first_name: str = ""
    last_name: str = ""
    username: str = ""
    language_code: str = ""
    is_premium: bool = False
    auth_date: int = 0


def _hmac_sha256(key: bytes, msg: bytes) -> bytes:
    return hmac.new(key, msg, hashlib.sha256).digest()


def validate_init_data(
    init_data: str,
    *,
    bot_token: Optional[str] = None,
    max_age_seconds: Optional[int] = None,
    now: Optional[datetime] = None,
) -> TelegramInitUser:
    """Verify a Telegram Mini App ``initData`` string and return its user.

    Raises ``TelegramAuthError`` with ``malformed``, ``invalid_signature`` or
    ``expired``. The raw initData and its hash are never logged by this module.
    """
    if not isinstance(init_data, str) or not init_data.strip():
        raise TelegramAuthError("malformed")

    settings = get_settings()
    if bot_token is None:
        bot_token = settings.TELEGRAM_BOT_TOKEN
    if not bot_token:
        raise TelegramAuthError("malformed")
    if max_age_seconds is None:
        max_age_seconds = int(settings.TELEGRAM_AUTH_MAX_AGE_SECONDS or 600)
    if now is None:
        now = datetime.now(timezone.utc)
    if now.tzinfo is None:
        now = now.replace(tzinfo=timezone.utc)

    try:
        pairs = parse_qsl(init_data, keep_blank_values=True)
    except ValueError:
        raise TelegramAuthError("malformed")

    fields: dict[str, str] = {}
    for key, value in pairs:
        # A duplicated key is ambiguous: reject instead of letting one copy
        # win the signature and another the user payload.
        if key in fields:
            raise TelegramAuthError("malformed")
        fields[key] = value

    received_hash = fields.get("hash", "")
    if not received_hash:
        raise TelegramAuthError("malformed")

    data_check_string = "\n".join(
        f"{key}={fields[key]}"
        for key in sorted(fields)
        if key != "hash"
    )
    # Bot API scheme: secret key is HMAC-SHA256 of the bot token keyed by the
    # literal "WebAppData" (data first, then key, then hash).
    secret_key = _hmac_sha256(b"WebAppData", bot_token.encode("utf-8"))
    expected_hash = _hmac_sha256(
        secret_key, data_check_string.encode("utf-8")
    ).hex()
    if not hmac.compare_digest(expected_hash, received_hash):
        raise TelegramAuthError("invalid_signature")

    raw_auth_date = fields.get("auth_date")
    if not raw_auth_date:
        raise TelegramAuthError("malformed")
    try:
        auth_date = int(raw_auth_date)
    except (TypeError, ValueError):
        raise TelegramAuthError("malformed")

    now_ts = int(now.timestamp())
    if auth_date - now_ts > FUTURE_AUTH_DATE_SKEW_SECONDS:
        raise TelegramAuthError("expired")
    if now_ts - auth_date > max(0, int(max_age_seconds)):
        raise TelegramAuthError("expired")

    raw_user = fields.get("user")
    if not raw_user:
        raise TelegramAuthError("malformed")
    try:
        user_data = json.loads(raw_user)
    except (TypeError, ValueError):
        raise TelegramAuthError("malformed")
    if not isinstance(user_data, dict):
        raise TelegramAuthError("malformed")

    user_id = user_data.get("id")
    if isinstance(user_id, bool) or not isinstance(user_id, int) or user_id <= 0:
        raise TelegramAuthError("malformed")

    def _text(name: str) -> str:
        value = user_data.get(name)
        return value if isinstance(value, str) else ""

    return TelegramInitUser(
        id=user_id,
        first_name=_text("first_name"),
        last_name=_text("last_name"),
        username=_text("username"),
        language_code=_text("language_code"),
        is_premium=bool(user_data.get("is_premium", False)),
        auth_date=auth_date,
    )


def create_placeholder_email(telegram_id: int) -> str:
    """Internal login identifier for Telegram-only accounts.

    Reserved ``.example`` TLD so a forgot-password cannot target a real inbox
    and the address never reaches Brevo.
    """
    return f"tg_{int(telegram_id)}@telegram.example"


def is_placeholder_email(email: Optional[str]) -> bool:
    if not email:
        return False
    return bool(_PLACEHOLDER_EMAIL_RE.fullmatch(str(email).strip().lower()))


def generate_link_code() -> str:
    """URL-safe one-time code for linking Telegram to an email account."""
    return secrets.token_urlsafe(6)  # 8 characters, [A-Za-z0-9_-]


_PROFILE_DATA_FIELDS = (
    "height_cm",
    "weight_kg",
    "birth_date",
    "gender",
    "age",
    "activity_level",
    "goal",
    "target_weight_kg",
    "target_calories",
    "target_protein_g",
    "target_fat_g",
    "target_carbs_g",
    "target_fiber_g",
    "target_sugar_g",
    "target_sodium_mg",
    "ai_persona",
    "ai_persona_custom_text",
    "ai_address_style",
    "ai_response_length",
    "ai_humor_enabled",
    "ai_tone_kindness",
    "ai_tone_directness",
    "ai_tone_humor",
    "ai_tone_sarcasm",
    "push_subscription",
)


async def user_has_data(db: AsyncSession, user_id: int) -> bool:
    """True when the user owns any domain data that must not be discarded.

    Decides whether an empty auto-created Telegram account can be deleted
    safely during an account link. Any meal, workout, summary, measurement,
    program, custom exercise, feedback or filled profile field counts.
    """
    user_result = await db.execute(select(User).where(User.id == user_id))
    user = user_result.scalar_one_or_none()
    if user is None:
        return False
    if any(getattr(user, field, None) not in (None, False, "") for field in _PROFILE_DATA_FIELDS):
        return True
    if user.targets_manual:
        return True

    tables = (
        Meal,
        WorkoutTemplate,
        WorkoutSession,
        DailySummary,
        PeriodSummary,
        BodyMeasurement,
        SynergyEvent,
        WorkoutProgram,
        UserWorkoutPreferences,
        ExerciseCatalog,
        Feedback,
    )
    for model in tables:
        result = await db.execute(
            select(func.count()).select_from(model).where(model.user_id == user_id)
        )
        if int(result.scalar() or 0) > 0:
            return True
    return False
