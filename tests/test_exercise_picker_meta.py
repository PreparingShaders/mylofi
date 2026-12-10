"""PR-2: grouped exercise picker metadata contract.

The picker builds its sections from ``muscle_group_order`` (new in PR-2) and
falls back to ``Object.keys(muscle_groups)`` for old payloads. The order must
cover every known group exactly once and leave cardio last, so PR-4 only has
to register the group itself.
"""

import pytest
import pytest_asyncio
from httpx import ASGITransport, AsyncClient

from app.api.deps import get_current_user
from app.db.session import get_db
from app.main import app
from app.services.exercise_data import MUSCLE_GROUP_ORDER, MUSCLE_GROUPS


def test_muscle_group_order_covers_known_groups() -> None:
    assert len(MUSCLE_GROUP_ORDER) == len(set(MUSCLE_GROUP_ORDER))
    assert set(MUSCLE_GROUPS) <= set(MUSCLE_GROUP_ORDER)
    assert MUSCLE_GROUP_ORDER[-1] == "cardio"


@pytest_asyncio.fixture
async def client(db_session, normal_user):
    async def override_get_db():
        yield db_session

    async def override_user():
        return normal_user

    app.dependency_overrides[get_db] = override_get_db
    app.dependency_overrides[get_current_user] = override_user
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as http:
        yield http
    app.dependency_overrides.clear()


@pytest.mark.asyncio
async def test_meta_endpoint_returns_group_order(client) -> None:
    response = await client.get("/api/v1/workouts/exercises/meta")

    assert response.status_code == 200
    payload = response.json()
    assert payload["muscle_group_order"] == MUSCLE_GROUP_ORDER
    assert payload["muscle_groups"] == MUSCLE_GROUPS
    assert "equipment" in payload
