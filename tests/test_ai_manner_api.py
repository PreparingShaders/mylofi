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


@pytest.mark.asyncio
async def test_tone_levels_are_stored_returned_and_reset_to_null(client):
    payload = {
        "ai_persona": "sarcastic",
        "ai_tone_kindness": 55,
        "ai_tone_directness": 60,
        "ai_tone_humor": 60,
        "ai_tone_sarcasm": 70,
    }
    response = await client.patch(ENDPOINT, json=payload)

    assert response.status_code == 200
    body = response.json()
    assert body["ai_tone_kindness"] == 55
    assert body["ai_tone_directness"] == 60
    assert body["ai_tone_humor"] == 60
    assert body["ai_tone_sarcasm"] == 70

    # Explicit null resets one scale to "persona default" without touching the rest.
    reset = await client.patch(ENDPOINT, json={"ai_tone_kindness": None})
    assert reset.status_code == 200
    reset_body = reset.json()
    assert reset_body["ai_tone_kindness"] is None
    assert reset_body["ai_tone_directness"] == 60
    assert reset_body["ai_tone_sarcasm"] == 70


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "field",
    ["ai_tone_kindness", "ai_tone_directness", "ai_tone_humor", "ai_tone_sarcasm"],
)
@pytest.mark.parametrize("value", [-1, 101])
async def test_tone_levels_out_of_range_are_rejected(client, field, value):
    response = await client.patch(ENDPOINT, json={field: value})

    assert response.status_code == 422


@pytest.mark.asyncio
async def test_switching_persona_keeps_tones_and_clears_custom_text(client):
    await client.patch(
        ENDPOINT,
        json={
            "ai_persona": "custom",
            "ai_persona_custom_text": "говори как радиоведущий",
            "ai_tone_kindness": 30,
            "ai_tone_directness": 70,
            "ai_tone_humor": 20,
            "ai_tone_sarcasm": 15,
            "ai_humor_enabled": False,
        },
    )
    response = await client.patch(ENDPOINT, json={"ai_persona": "mentor"})

    assert response.status_code == 200
    body = response.json()
    assert body["ai_persona"] == "mentor"
    assert body["ai_persona_custom_text"] is None
    assert body["ai_tone_kindness"] == 30
    assert body["ai_tone_directness"] == 70
    assert body["ai_tone_humor"] == 20
    assert body["ai_tone_sarcasm"] == 15
    # Legacy flag is still accepted alongside the new scales.
    assert body["ai_humor_enabled"] is False
