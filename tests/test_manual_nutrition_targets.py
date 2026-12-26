"""Manual KBZhU targets on PATCH /users/me/anthropometrics.

The sheet lets the user either accept the Mifflin-St Jeor calculation or type
their own calories and macros. These tests pin both branches: formula mode
keeps deriving the targets, manual mode stores them verbatim and flags the
profile so the UI can show "Своя норма".
"""

import pytest
import pytest_asyncio
from httpx import ASGITransport, AsyncClient

from app.api.deps import get_current_user
from app.db.session import get_db
from app.main import app

ENDPOINT = "/api/v1/users/me/anthropometrics"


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
async def test_manual_targets_skip_the_formula(client):
    response = await client.patch(
        ENDPOINT,
        json={
            "manual_targets": True,
            "target_calories": 2600,
            "target_protein_g": 170,
            "target_fat_g": 75,
            "target_carbs_g": 300,
        },
    )

    assert response.status_code == 200
    body = response.json()
    assert body["targets"] == {
        # No body inputs were sent, so the formula context is absent rather
        # than silently invented.
        "bmr": None,
        "tdee": None,
        "calories": 2600,
        "protein_g": 170.0,
        "fat_g": 75.0,
        "carbs_g": 300.0,
    }
    assert body["user"]["targets_manual"] is True
    assert body["user"]["target_calories"] == 2600
    assert body["user"]["target_protein_g"] == 170.0


@pytest.mark.asyncio
async def test_manual_targets_store_optional_reference_overrides(client, db_session, normal_user):
    from app.services.nutrition import get_user_macro_targets

    response = await client.patch(
        ENDPOINT,
        json={
            "manual_targets": True,
            "target_calories": 2600,
            "target_protein_g": 170,
            "target_fat_g": 75,
            "target_carbs_g": 300,
            "target_fiber_g": 40,
            "target_sugar_g": 35,
            "target_sodium_mg": 1800,
        },
    )

    assert response.status_code == 200
    user = response.json()["user"]
    assert user["target_fiber_g"] == 40.0
    assert user["target_sugar_g"] == 35.0
    assert user["target_sodium_mg"] == 1800.0
    # The nutrition endpoints consume the same overrides.
    targets = await get_user_macro_targets(db_session, normal_user.id)
    assert targets["target_fiber_g"] == 40.0
    assert targets["target_sugar_g"] == 35.0
    assert targets["target_sodium_mg"] == 1800.0


@pytest.mark.asyncio
async def test_clearing_manual_reference_fields_restores_automatic_values(client, db_session, normal_user):
    from app.services.nutrition import get_user_macro_targets

    base = {
        "manual_targets": True,
        "target_calories": 2600,
        "target_protein_g": 170,
        "target_fat_g": 75,
        "target_carbs_g": 300,
    }
    first = await client.patch(
        ENDPOINT,
        json={**base, "target_fiber_g": 40, "target_sugar_g": 35, "target_sodium_mg": 1800},
    )
    assert first.status_code == 200

    cleared = await client.patch(
        ENDPOINT,
        json={**base, "target_fiber_g": None, "target_sugar_g": None, "target_sodium_mg": None},
    )
    assert cleared.status_code == 200
    user = cleared.json()["user"]
    assert user["target_fiber_g"] is None
    assert user["target_sugar_g"] is None
    assert user["target_sodium_mg"] is None

    targets = await get_user_macro_targets(db_session, normal_user.id)
    # 2600 kcal -> max(25, round(2600 * 14 / 1000)) = 36 g, sugar round(2600*0.1/4)=65 g
    assert targets["target_fiber_g"] == 36.0
    assert targets["target_sugar_g"] == 65.0
    assert targets["target_sodium_mg"] == 2000.0


@pytest.mark.asyncio
async def test_formula_mode_drops_reference_overrides_and_rejects_out_of_range(client):
    manual = await client.patch(
        ENDPOINT,
        json={
            "manual_targets": True,
            "target_calories": 2600,
            "target_protein_g": 170,
            "target_fat_g": 75,
            "target_carbs_g": 300,
            "target_fiber_g": 40,
            "target_sugar_g": 35,
            "target_sodium_mg": 1800,
        },
    )
    assert manual.status_code == 200

    formula = await client.patch(
        ENDPOINT,
        json={
            "gender": "male",
            "age": 32,
            "height_cm": 186,
            "weight_kg": 83,
            "activity_level": "moderate",
            "goal": "maintain",
        },
    )
    assert formula.status_code == 200
    user = formula.json()["user"]
    assert user["targets_manual"] is False
    assert user["target_fiber_g"] is None
    assert user["target_sugar_g"] is None
    assert user["target_sodium_mg"] is None

    bad = await client.patch(
        ENDPOINT,
        json={
            "manual_targets": True,
            "target_calories": 2600,
            "target_protein_g": 170,
            "target_fat_g": 75,
            "target_carbs_g": 300,
            "target_sodium_mg": 99999,
        },
    )
    assert bad.status_code == 422


@pytest.mark.asyncio
async def test_formula_mode_recalculates_and_clears_the_manual_flag(client):
    # Save a manual norm first so the switch back is a real transition.
    await client.patch(
        ENDPOINT,
        json={
            "manual_targets": True,
            "target_calories": 3000,
            "target_protein_g": 180,
            "target_fat_g": 90,
            "target_carbs_g": 300,
        },
    )

    response = await client.patch(
        ENDPOINT,
        json={
            "gender": "male",
            "age": 32,
            "height_cm": 186,
            "weight_kg": 83,
            "activity_level": "moderate",
            "goal": "gain",
            "target_weight_kg": 86,
        },
    )

    assert response.status_code == 200
    body = response.json()
    # Matches Utils.calculateKBZhU and the numbers the sheet previews.
    assert body["targets"] == {
        "bmr": 1838,
        "tdee": 2848,
        "calories": 3275,
        # Protein follows the target weight (86 kg), not current 83 kg.
        "protein_g": 155.0,
        "fat_g": 91.0,
        "carbs_g": 459.0,
    }
    assert body["user"]["targets_manual"] is False
    assert body["user"]["target_calories"] == 3275


@pytest.mark.asyncio
async def test_manual_targets_require_all_four_values(client):
    response = await client.patch(
        ENDPOINT,
        json={
            "manual_targets": True,
            "target_calories": 2200,
            "target_protein_g": 150,
        },
    )

    assert response.status_code == 422


@pytest.mark.asyncio
async def test_formula_mode_still_requires_body_inputs(client):
    response = await client.patch(ENDPOINT, json={"manual_targets": False})

    assert response.status_code == 422


@pytest.mark.asyncio
async def test_weight_update_refreshes_formula_targets(client):
    await client.patch(
        ENDPOINT,
        json={
            "gender": "male",
            "age": 32,
            "height_cm": 186,
            "weight_kg": 83,
            "activity_level": "moderate",
            "goal": "gain",
        },
    )

    response = await client.post(
        "/api/v1/users/me/weight",
        json={"weight_kg": 85, "tz_offset": 0},
    )
    assert response.status_code == 200

    me = await client.get("/api/v1/users/me")
    user = me.json()
    # Formula for 85 kg, 186 cm, 32 y.o., male, moderate, gain.
    assert user["weight_kg"] == 85
    assert user["targets_manual"] is False
    assert user["target_calories"] == 3311
    assert user["target_protein_g"] == 153.0


@pytest.mark.asyncio
async def test_weight_update_keeps_manual_targets_untouched(client):
    await client.patch(
        ENDPOINT,
        json={
            "manual_targets": True,
            "target_calories": 2600,
            "target_protein_g": 170,
            "target_fat_g": 75,
            "target_carbs_g": 300,
        },
    )

    response = await client.post(
        "/api/v1/users/me/weight",
        json={"weight_kg": 85, "tz_offset": 0},
    )
    assert response.status_code == 200

    me = await client.get("/api/v1/users/me")
    user = me.json()
    assert user["targets_manual"] is True
    assert user["target_calories"] == 2600
    assert user["target_protein_g"] == 170.0
