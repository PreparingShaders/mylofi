"""HTTP contract for workout programs, preferences and the program_ai quota."""
import uuid
from datetime import datetime, timezone

import pytest
import pytest_asyncio
from httpx import ASGITransport, AsyncClient

from app.api.deps import get_current_user
from app.api.v1.routes import programs as programs_route
from app.db.session import get_db
from app.main import app
from app.models import User
from app.schemas import WorkoutProgramCreateRequest
from app.services.workout_program import create_manual_program


def _flush_instead_of_commit(db_session, monkeypatch):
    async def _flush():
        await db_session.flush()

    monkeypatch.setattr(db_session, "commit", _flush)


@pytest_asyncio.fixture
async def program_client(db_session, normal_user, monkeypatch):
    """Signed-in client with commits reduced to flushes for isolation."""
    _flush_instead_of_commit(db_session, monkeypatch)

    async def noop_task(program_id, user_id):
        return None

    monkeypatch.setattr(programs_route, "generate_workout_program_task", noop_task)

    async def override_get_db():
        yield db_session

    async def override_user():
        return normal_user

    app.dependency_overrides[get_db] = override_get_db
    app.dependency_overrides[get_current_user] = override_user
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        yield client, normal_user, db_session
    app.dependency_overrides.clear()


@pytest.mark.asyncio
async def test_preferences_get_and_put(program_client):
    client, user, _ = program_client
    response = await client.get("/api/v1/workouts/preferences")
    assert response.status_code == 200
    body = response.json()
    assert body["preferences"] is None
    assert body["limit"]["allowed"] is True
    assert "profile" in body and "history" in body

    put = await client.put(
        "/api/v1/workouts/preferences",
        json={
            "goal": "hypertrophy",
            "experience": "returning",
            "location": "home",
            "available_equipment": ["dumbbell", "bodyweight"],
            "days_per_week": 3,
            "duration_minutes": 45,
            "split_preference": "auto",
            "limitations": {"tags": ["knees"], "note": "старая травма"},
            "preferred_exercise_ids": [1, 2],
            "excluded_exercise_ids": [3],
            "focus_muscles": ["chest"],
            "cardio_preference": "auto",
            "notes": "без бега",
        },
    )
    assert put.status_code == 200
    saved = put.json()["preferences"]
    assert saved["goal"] == "hypertrophy"
    assert saved["available_equipment"] == ["dumbbell", "bodyweight"]
    assert saved["limitations"]["tags"] == ["knees"]
    assert saved["notes"] == "без бега"

    bad = await client.put(
        "/api/v1/workouts/preferences",
        json={"available_equipment": ["teleporter"]},
    )
    assert bad.status_code == 422

    # Selecting "Нет" must drop a stale hidden comment from an earlier run.
    clear = await client.put(
        "/api/v1/workouts/preferences",
        json={
            "available_equipment": ["bodyweight"],
            "limitations": {"tags": ["none"], "note": "колено часто вылетает"},
        },
    )
    assert clear.status_code == 200
    assert clear.json()["preferences"]["limitations"] == {"tags": ["none"], "note": None}


@pytest.mark.asyncio
async def test_generate_is_idempotent_and_blocks_second_pending(program_client):
    client, user, _ = program_client
    payload = {
        "request_id": "req-1",
        "goal": "general",
        "experience": "novice",
        "location": "gym",
        "available_equipment": ["bodyweight", "dumbbell"],
        "days_per_week": 3,
        "duration_minutes": 45,
        "split_preference": "auto",
        "limitations": {"tags": ["none"], "note": None},
    }
    first = await client.post("/api/v1/workouts/programs/generate", json=payload)
    assert first.status_code == 202
    body = first.json()
    assert body["ai_status"] == "pending"
    program_id = body["program_id"]

    same = await client.post("/api/v1/workouts/programs/generate", json=payload)
    assert same.status_code == 202
    assert same.json()["program_id"] == program_id

    # Without request_id a double click is blocked by the pending program.
    payload.pop("request_id")
    blocked = await client.post("/api/v1/workouts/programs/generate", json=payload)
    assert blocked.status_code == 409


@pytest.mark.asyncio
async def test_generate_respects_free_program_ai_quota(program_client):
    client, user, _ = program_client
    user.last_workout_program_at = datetime.now(timezone.utc)
    payload = {
        "goal": "general",
        "experience": "novice",
        "location": "gym",
        "available_equipment": ["bodyweight"],
        "days_per_week": 3,
        "duration_minutes": 45,
    }
    denied = await client.post("/api/v1/workouts/programs/generate", json=payload)
    assert denied.status_code == 403
    detail = denied.json()["detail"]
    assert detail["code"] == "quota_exceeded"
    assert detail["limit_code"] == "program_ai"
    assert detail["resets_at"]

    # The workout-analysis quota is independent and still allowed.
    user.last_workout_ai_analysis_at = None
    user.is_premium = True
    allowed = await client.post("/api/v1/workouts/programs/generate", json=payload)
    assert allowed.status_code == 202

    usage = await client.get("/api/v1/users/me/usage")
    assert usage.status_code == 200
    limits = usage.json()["limits"]
    assert "program_ai" in limits
    assert limits["program_ai"]["allowed"] is True


@pytest.mark.asyncio
async def test_program_crud_and_ownership(program_client):
    client, user, db_session = program_client
    created = await client.post(
        "/api/v1/workouts/programs",
        json={"name": "Мой ручной план", "preset": "full_body_1", "goal": "general"},
    )
    assert created.status_code == 201
    program = created.json()
    program_id = program["id"]
    assert program["source"] == "manual"
    assert program["status"] == "draft"
    assert len(program["days"]) == 1
    assert program["days"][0]["source"] == "manual"

    listed = await client.get("/api/v1/workouts/programs?status=draft")
    assert listed.status_code == 200
    assert any(item["id"] == program_id for item in listed.json())

    fetched = await client.get(f"/api/v1/workouts/programs/{program_id}")
    assert fetched.status_code == 200

    renamed = await client.patch(
        f"/api/v1/workouts/programs/{program_id}",
        json={"name": "Новое имя", "description": "Описание"},
    )
    assert renamed.status_code == 200
    assert renamed.json()["name"] == "Новое имя"

    # Activation needs exercises in every day.
    activate_empty = await client.post(f"/api/v1/workouts/programs/{program_id}/activate")
    assert activate_empty.status_code == 400

    # Another user's program must answer 404.
    other = User(
        email=f"test_api_other_{uuid.uuid4().hex[:8]}@example.com",
        hashed_password="x",
        is_active=True,
        is_verified=True,
    )
    db_session.add(other)
    await db_session.flush()
    foreign = await create_manual_program(
        db_session, other.id, WorkoutProgramCreateRequest(preset="full_body_1")
    )
    assert (await client.get(f"/api/v1/workouts/programs/{foreign.id}")).status_code == 404
    assert (await client.patch(f"/api/v1/workouts/programs/{foreign.id}", json={"name": "x"})).status_code == 404
    assert (await client.post(f"/api/v1/workouts/programs/{foreign.id}/activate")).status_code == 404
    assert (await client.delete(f"/api/v1/workouts/programs/{foreign.id}")).status_code == 404

    # Deactivate via PATCH archived then delete the own program.
    archived = await client.patch(f"/api/v1/workouts/programs/{program_id}", json={"status": "archived"})
    assert archived.status_code == 200
    assert archived.json()["status"] == "archived"
    deleted = await client.delete(f"/api/v1/workouts/programs/{program_id}")
    assert deleted.status_code == 200
    assert (await client.get(f"/api/v1/workouts/programs/{program_id}")).status_code == 404

    # Templates of the deleted plan remain in the library.
    templates = await client.get("/api/v1/workouts/templates")
    assert templates.status_code == 200
    matching = [t for t in templates.json() if t["name"] == "Всё тело"]
    assert matching
    assert all(t["program_id"] is None and t["program_day_index"] is None for t in matching)
    assert all(t["source"] == "manual" for t in matching)


@pytest.mark.asyncio
async def test_program_days_endpoints_and_template_fields(program_client):
    client, user, _ = program_client
    created = await client.post(
        "/api/v1/workouts/programs",
        json={"name": "Свой план", "preset": "custom"},
    )
    assert created.status_code == 201
    program_id = created.json()["id"]

    day = await client.post(
        f"/api/v1/workouts/programs/{program_id}/days",
        json={
            "name": "День A",
            "exercises": [{"name": "Отжимания от пола", "target_sets": 3, "target_reps": 10}],
        },
    )
    assert day.status_code == 201
    day_body = day.json()
    assert day_body["program_id"] == program_id
    assert day_body["program_day_index"] == 0
    assert day_body["source"] == "manual"

    day2 = await client.post(
        f"/api/v1/workouts/programs/{program_id}/days",
        json={"name": "День B", "exercises": [{"name": "Планка", "exercise_type": "duration_only"}]},
    )
    assert day2.status_code == 201
    day2_body = day2.json()

    reordered = await client.put(
        f"/api/v1/workouts/programs/{program_id}/days/order",
        json={"template_ids": [day2_body["id"], day_body["id"]]},
    )
    assert reordered.status_code == 200
    ordered = sorted(reordered.json()["days"], key=lambda d: d["program_day_index"])
    assert [d["template_id"] for d in ordered] == [day2_body["id"], day_body["id"]]

    activated = await client.post(f"/api/v1/workouts/programs/{program_id}/activate")
    assert activated.status_code == 200
    assert activated.json()["status"] == "active"

    started = await client.post(f"/api/v1/workouts/templates/{day_body['id']}/start")
    assert started.status_code == 201
    session = started.json()
    assert session["program_id"] == program_id
    # The day was reordered to position 2 before it was started.
    assert session["program_day_index"] == 1
