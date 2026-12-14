"""PATCH /users/me stores the AI manner filters next to the persona.

The persona and its manner live in one profile, so one request carries both.
These tests pin the contract the profile card depends on: the enum values are
stored as plain keys, the response returns them, an unknown value is rejected
instead of silently stored, and switching persona does not reset the manner.
"""

import pytest
import pytest_asyncio
from httpx import ASGITransport, AsyncClient

from app.api.deps import get_current_user
from app.db.session import get_db
from app.main import app

ENDPOINT = "/api/v1/users/me"


@pytest_asyncio.fixture
async def client(db_session, normal_user):
    async def override_get_db():
        yield db_session

    async def override_user():
        return normal_user

    app.dependency_overrides[get_db] = override_get_db
    app.dependency_overrides[get_current_user] = override_user
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as test_client:
        yield test_client
    app.dependency_overrides.clear()


@pytest.mark.asyncio
async def test_manner_filters_are_stored_and_returned(client):
    response = await client.patch(
        ENDPOINT,
        json={
            "ai_persona": "jarvis",
            "ai_address_style": "name",
            "ai_response_length": "short",
            "ai_humor_enabled": False,
        },
    )

    assert response.status_code == 200
    body = response.json()
    assert body["ai_persona"] == "jarvis"
    assert body["ai_address_style"] == "name"
    assert body["ai_response_length"] == "short"
    assert body["ai_humor_enabled"] is False


@pytest.mark.asyncio
async def test_switching_persona_keeps_the_manner(client):
    await client.patch(
        ENDPOINT,
        json={
            "ai_persona": "custom",
            "ai_persona_custom_text": "говори как радиоведущий",
            "ai_address_style": "vy",
            "ai_response_length": "detailed",
            "ai_humor_enabled": False,
        },
    )
    response = await client.patch(ENDPOINT, json={"ai_persona": "mentor"})

    assert response.status_code == 200
    body = response.json()
    assert body["ai_persona"] == "mentor"
    # The custom wording is retired with the custom persona...
    assert body["ai_persona_custom_text"] is None
    # ...but the manner is independent of who is talking.
    assert body["ai_address_style"] == "vy"
    assert body["ai_response_length"] == "detailed"
    assert body["ai_humor_enabled"] is False


@pytest.mark.asyncio
async def test_unknown_manner_value_is_rejected(client):
    response = await client.patch(ENDPOINT, json={"ai_address_style": "shout"})

    assert response.status_code == 422
