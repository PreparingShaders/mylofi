"""Reading a stored daily recap must not spend the AI budget.

The endpoint shares one hourly limiter with the photo analysis and the synergy
report. It used to be charged on every request, including the plain read of a
recap that was already written to the database: browsing the day history hit the
cap after twenty taps, the endpoint answered 429, and the card dropped out of
the page even though its answer was on disk. These pin the split - a stored
recap is free, only a request that can start a generation is limited.

No model is called: the service is replaced with a stub wherever a real run
would be triggered, so the tests only assert which requests reach the limiter
and which do not.
"""

from datetime import date, timedelta

import pytest
import pytest_asyncio
from httpx import ASGITransport, AsyncClient

from app.api.deps import get_current_user
from app.api.v1.routes import nutrition as nutrition_routes
from app.db.session import get_db
from app.main import app
from app.models import DailySummary, User

RECAP_DAY = date.today() - timedelta(days=3)


@pytest_asyncio.fixture
async def recap_user(db_session):
    user = User(
        email=f"recap_read_{date.today().isoformat()}@example.com",
        hashed_password="x",
        is_active=True,
        is_verified=True,
        is_premium=True,
        premium_expires_at=None,
    )
    db_session.add(user)
    await db_session.flush()
    return user


@pytest_asyncio.fixture
async def recap_client(db_session, recap_user):
    async def override_get_db():
        yield db_session

    async def override_user():
        return recap_user

    app.dependency_overrides[get_db] = override_get_db
    app.dependency_overrides[get_current_user] = override_user
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        yield client
    app.dependency_overrides.clear()


async def _store_recap(db_session, user, day=RECAP_DAY):
    summary = DailySummary(
        user_id=user.id,
        date=day,
        summary_text="День прошёл ровно, белка хватило.",
        overall_score=7.0,
    )
    db_session.add(summary)
    await db_session.flush()
    return summary


@pytest.fixture
def limiter_calls(monkeypatch):
    """Replace the limiter with a recorder so its use can be asserted."""
    calls = []

    def _record(key, limit, window_seconds, detail):
        calls.append({"key": key, "limit": limit})

    monkeypatch.setattr(nutrition_routes, "_enforce_rate_limit", _record)
    return calls


@pytest.fixture
def service_stub(monkeypatch):
    """Stand-in for the recap service, so nothing ever reaches a model."""

    async def _stub(db, user, target_date, tz_offset_minutes=0, force=False):
        return {
            "date": target_date,
            "summary_text": None,
            "overall_score": None,
            "available": False,
            "reason": "generating",
        }

    monkeypatch.setattr(nutrition_routes, "get_or_create_daily_summary", _stub)
    return _stub


@pytest.mark.asyncio
async def test_stored_recap_is_read_without_touching_the_limiter(
    recap_client, recap_user, db_session, limiter_calls
):
    await _store_recap(db_session, recap_user)

    response = await recap_client.get(
        "/api/v1/nutrition/daily-summary", params={"date": RECAP_DAY.isoformat()}
    )

    assert response.status_code == 200
    payload = response.json()
    assert payload["available"] is True
    assert payload["summary_text"] == "День прошёл ровно, белка хватило."
    assert limiter_calls == []


@pytest.mark.asyncio
async def test_a_day_without_a_recap_is_limited_because_it_can_generate(
    recap_client, recap_user, db_session, limiter_calls, service_stub
):
    response = await recap_client.get(
        "/api/v1/nutrition/daily-summary", params={"date": RECAP_DAY.isoformat()}
    )

    assert response.status_code == 200
    assert len(limiter_calls) == 1
    assert limiter_calls[0]["key"] == f"ai:user:{recap_user.id}"


@pytest.mark.asyncio
async def test_forced_regeneration_of_a_stored_recap_is_limited(
    recap_client, recap_user, db_session, limiter_calls, service_stub
):
    await _store_recap(db_session, recap_user)

    response = await recap_client.get(
        "/api/v1/nutrition/daily-summary",
        params={"date": RECAP_DAY.isoformat(), "force": "true"},
    )

    assert response.status_code == 200
    assert len(limiter_calls) == 1
