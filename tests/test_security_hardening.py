"""Security and tier rules added in the hardening pass.

These are the checks that guard money (the PRO tier), account recovery (the
six-digit codes and the rate limiter around them) and passwords. They run
without a model or a browser: the tier helper, the admin premium endpoint and
the in-process limiter are exercised directly.
"""

import uuid
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

import pytest
from fastapi import HTTPException

from app.api.v1 import routes
from app.api.v1.admin import update_user_premium
from app.api.v1.limit_errors import limit_error_payload, raise_limit
from app.core import ratelimit
from app.schemas import AdminPremiumUpdate
from app.services.auth import (
    generate_verification_code,
    get_password_hash,
    hash_verification_code,
    verify_password,
    verify_verification_code,
)
from app.services.limits import (
    build_usage_snapshot,
    can_run_workout_ai,
    can_use_combined_ai,
    can_use_meal_ai,
    is_premium_active,
)


def _tier_user(**overrides):
    fields = {
        "is_premium": False,
        "premium_expires_at": None,
        "last_workout_ai_analysis_at": None,
        "last_nutrition_ai_analysis_at": None,
        "meal_ai_daily_count": 0,
        "last_meal_ai_date": None,
    }
    fields.update(overrides)
    return SimpleNamespace(**fields)


def test_a_lapsed_subscription_falls_back_to_free():
    now = datetime.now(timezone.utc)
    lapsed = _tier_user(
        is_premium=True, premium_expires_at=now - timedelta(minutes=1)
    )

    assert is_premium_active(lapsed, now=now) is False


def test_an_active_or_open_ended_grant_stays_premium():
    now = datetime.now(timezone.utc)
    active = _tier_user(
        is_premium=True, premium_expires_at=now + timedelta(days=7)
    )
    open_ended = _tier_user(is_premium=True, premium_expires_at=None)

    assert is_premium_active(active, now=now) is True
    assert is_premium_active(open_ended, now=now) is True


def test_the_admin_flag_alone_never_grants_premium():
    """Being an admin is a role, not a subscription."""
    assert is_premium_active(_tier_user(is_premium=False)) is False


def test_expiry_is_honoured_by_every_gate():
    now = datetime.now(timezone.utc)
    lapsed = _tier_user(
        is_premium=True,
        premium_expires_at=now - timedelta(seconds=1),
        last_workout_ai_analysis_at=now - timedelta(days=30),
    )

    # A lapsed PRO user is treated as Free: one weekly workout verdict and no
    # Synergy, exactly like someone who never paid.
    assert can_use_combined_ai(lapsed).allowed is False
    assert can_run_workout_ai(lapsed, now=now).allowed is True


def test_workout_templates_are_not_gated_on_any_tier():
    """Templates cost no AI call, so Free may create as many as PRO."""
    user = _tier_user()
    snapshot = build_usage_snapshot(user, template_count=42)

    assert "workout_templates" not in snapshot["limits"]
    assert snapshot["created_workouts_count"] == 42


def test_spent_quota_answers_with_a_structured_403_not_an_auth_error():
    today = datetime.now(timezone.utc).date()
    user = _tier_user(meal_ai_daily_count=5, last_meal_ai_date=today)

    decision = can_use_meal_ai(user)
    payload = limit_error_payload(decision)

    assert payload["code"] == "quota_exceeded"
    assert payload["limit_code"] == "meal_ai"
    assert payload["limit"] == 5
    assert payload["remaining"] == 0
    assert payload["resets_at"]

    with pytest.raises(HTTPException) as caught:
        raise_limit(decision)

    assert caught.value.status_code == 403
    assert caught.value.detail["code"] == "quota_exceeded"


def test_pro_only_gate_answers_with_premium_required():
    payload = limit_error_payload(can_use_combined_ai(_tier_user()))

    assert payload["code"] == "premium_required"
    assert payload["limit_code"] == "combined_ai"


@pytest.mark.asyncio
async def test_admin_premium_endpoint_grants_then_revokes(
    normal_user, admin_user, db_session
):
    """The only way to obtain PRO is the admin endpoint, and it writes an expiry."""
    detail = await update_user_premium(
        normal_user.id,
        AdminPremiumUpdate(action="grant_7"),
        db_session,
        admin_user,
    )

    assert detail.is_premium is True
    assert detail.premium_expires_at is not None
    assert detail.premium_expires_at > datetime.now(timezone.utc) + timedelta(days=6)

    detail = await update_user_premium(
        normal_user.id,
        AdminPremiumUpdate(action="revoke"),
        db_session,
        admin_user,
    )

    assert detail.is_premium is False
    assert detail.premium_expires_at is None


@pytest.mark.asyncio
async def test_admin_premium_endpoint_extends_rather_than_overwrites(
    normal_user, admin_user, db_session
):
    """Granting days twice must add up, never reset the paid-for time."""
    first = await update_user_premium(
        normal_user.id,
        AdminPremiumUpdate(action="grant_7"),
        db_session,
        admin_user,
    )
    second = await update_user_premium(
        normal_user.id,
        AdminPremiumUpdate(action="grant_7"),
        db_session,
        admin_user,
    )

    assert second.premium_expires_at > first.premium_expires_at
    assert (
        second.premium_expires_at - first.premium_expires_at
    ).total_seconds() >= timedelta(days=6, hours=23).total_seconds()


def test_the_public_profile_reports_effective_premium(normal_user):
    normal_user.is_premium = True
    normal_user.premium_expires_at = datetime.now(timezone.utc) - timedelta(days=1)

    assert routes._user_me(normal_user).is_premium is False


def test_verification_codes_are_six_digits_and_compared_whole():
    for _ in range(25):
        code = generate_verification_code()
        assert len(code) == 6
        assert code.isdigit()

    stored_hash = hash_verification_code("123456")
    assert len(stored_hash) == 64
    assert "123456" not in stored_hash
    assert verify_verification_code(stored_hash, "123456") is True
    assert verify_verification_code(stored_hash, "654321") is False


def test_passwords_past_the_bcrypt_limit_are_not_interchangeable():
    """Two long passwords sharing the first 72 bytes used to be equivalent."""
    first = "a" * 80
    second = "a" * 72 + "b" * 8
    hashed = get_password_hash(first)

    assert verify_password(first, hashed) is True
    assert verify_password(second, hashed) is False


def test_rate_limiter_blocks_after_the_limit_and_can_be_reset():
    key = f"test:{uuid.uuid4().hex}"

    assert ratelimit.hit(key, 2, 60) == (True, 0)
    assert ratelimit.hit(key, 2, 60) == (True, 0)

    allowed, retry_after = ratelimit.hit(key, 2, 60)
    assert allowed is False
    assert retry_after >= 1

    ratelimit.reset(key)
    assert ratelimit.hit(key, 2, 60) == (True, 0)


def test_rate_limit_buckets_are_independent():
    first = f"test:{uuid.uuid4().hex}"
    second = f"test:{uuid.uuid4().hex}"

    ratelimit.hit(first, 1, 60)
    assert ratelimit.hit(first, 1, 60)[0] is False
    assert ratelimit.hit(second, 1, 60)[0] is True


def test_enforce_rate_limit_answers_with_429_and_retry_after():
    key = f"test:{uuid.uuid4().hex}"

    routes._enforce_rate_limit(key, 1, 60, "too many")
    with pytest.raises(HTTPException) as caught:
        routes._enforce_rate_limit(key, 1, 60, "too many")

    assert caught.value.status_code == 429
    assert caught.value.headers["Retry-After"]
