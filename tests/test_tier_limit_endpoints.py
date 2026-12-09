"""Endpoint-level checks for the Free/PRO gates.

The unit tests in ``test_security_hardening`` pin the decision objects. These
tests pin the HTTP contract the frontend keys off: a spent quota or a PRO-only
feature answers a structured 403 that never looks like an authentication
failure (no ``WWW-Authenticate``, no token reset implied), so the client can
show the upgrade prompt and keep the session.
"""

import base64
from datetime import datetime, timezone

import pytest
import pytest_asyncio
from httpx import ASGITransport, AsyncClient

from app.api.deps import get_current_user
from app.db.session import get_db
from app.main import app
from app.models import User

# A real 8x8 PNG; the upload validates the declared type before the quota gate.
TINY_PNG = base64.b64decode(
    "iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAFElEQVR4nGM8EaDBgA0wYRUdtBIA/ygBUMG5Z0IAAAAASUVORK5CYII="
)


@pytest_asyncio.fixture
async def free_user_client(db_session):
    """A signed-in Free user who has spent today's photo quota."""
    user = User(
        email="quota_test@example.com",
        hashed_password="x",
        is_active=True,
        is_verified=True,
        is_premium=False,
        premium_expires_at=None,
        meal_ai_daily_count=5,
        last_meal_ai_date=datetime.now(timezone.utc).date(),
    )
    db_session.add(user)
    await db_session.flush()

    async def override_get_db():
        yield db_session

    async def override_user():
        return user

    app.dependency_overrides[get_db] = override_get_db
    app.dependency_overrides[get_current_user] = override_user
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        yield client
    app.dependency_overrides.clear()


@pytest.mark.asyncio
async def test_photo_upload_over_quota_is_a_structured_403(free_user_client):
    response = await free_user_client.post(
        "/api/v1/nutrition/photos",
        files={"file": ("meal.png", TINY_PNG, "image/png")},
        data={"meal_type": "breakfast"},
    )

    assert response.status_code == 403
    detail = response.json()["detail"]
    assert detail["code"] == "quota_exceeded"
    assert detail["limit_code"] == "meal_ai"
    assert detail["limit"] == 5
    assert detail["remaining"] == 0
    assert detail["resets_at"]
    assert detail["cta"] == "feedback"
    # A 403 must not carry the 401 challenge, or generic clients/loggers will
    # read it as an expired session.
    assert "www-authenticate" not in response.headers


@pytest.mark.asyncio
async def test_synergy_for_free_user_is_premium_required(free_user_client):
    response = await free_user_client.get("/api/v1/ai/synergy?period_type=week")

    assert response.status_code == 403
    detail = response.json()["detail"]
    assert detail["code"] == "premium_required"
    assert detail["limit_code"] == "combined_ai"
