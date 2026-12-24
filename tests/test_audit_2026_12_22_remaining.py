"""Regression tests for the second security/offline hardening batch."""

import base64
from datetime import date, datetime, timedelta, timezone

import pytest
import pytest_asyncio
from httpx import ASGITransport, AsyncClient
from sqlalchemy import select
from starlette.requests import Request

from app.api.deps import get_current_user
from app.api.v1.routes import nutrition as nutrition_routes
from app.db.session import get_db
from app.main import app
from app.models import (
    BackgroundJob,
    DailySummary,
    Meal,
    User,
    VerificationCode,
    WorkoutSession,
    WorkoutSessionStatus,
)
from app.schemas import MealCreate, MealUpdate
from app.services import job_queue
from app.services.ai_summary import _validate_daily_summary_against_totals
from app.services.ai_workout_service import (
    AI_PLAN_STATUS_FAILED,
    AI_PLAN_STATUS_PENDING,
    fail_stale_workout_plans,
)
from app.services.auth import (
    create_user_tokens,
    revoke_all_user_refresh_tokens,
    store_verification_code,
    verify_verification_code,
)
from app.services.nutrition import create_meal, delete_meal, update_meal

TINY_PNG = base64.b64decode(
    "iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAFElEQVR4nGM8EaDBgA0wYRUdtBIA/ygBUMG5Z0IAAAAASUVORK5CYII="
)


def _request_with_bearer(token: str) -> Request:
    return Request(
        {
            "type": "http",
            "method": "GET",
            "path": "/api/v1/auth/me",
            "headers": [(b"authorization", f"Bearer {token}".encode())],
        }
    )


@pytest.mark.asyncio
async def test_revoke_all_invalidates_already_issued_access_tokens(db_session, normal_user):
    old_access, old_refresh = await create_user_tokens(db_session, normal_user)
    # The freshly issued access token is accepted.
    assert (await get_current_user(_request_with_bearer(old_access), db_session)).id == normal_user.id

    await revoke_all_user_refresh_tokens(db_session, normal_user.id)
    await db_session.refresh(normal_user)
    assert int(normal_user.token_version or 0) == 1

    with pytest.raises(Exception) as excinfo:
        await get_current_user(_request_with_bearer(old_access), db_session)
    assert getattr(excinfo.value, "status_code", None) == 401
    assert getattr(excinfo.value, "detail", None) == "Token has been revoked"

    # A new login token minted after the bump works again.
    new_access, _ = await create_user_tokens(db_session, normal_user)
    assert (await get_current_user(_request_with_bearer(new_access), db_session)).id == normal_user.id
    assert old_access != new_access
    assert old_refresh


@pytest.mark.asyncio
async def test_verification_code_is_stored_hashed(db_session):
    email = f"test_otp_hash_{datetime.now().timestamp()}@example.com"
    code = await store_verification_code(db_session, email, "register")

    row = (
        await db_session.execute(
            select(VerificationCode).where(VerificationCode.email == email)
        )
    ).scalar_one()
    assert row.code != code
    assert len(row.code) == 64
    assert code not in row.code
    assert verify_verification_code(row.code, code) is True
    assert verify_verification_code(row.code, "000000") is False


@pytest_asyncio.fixture
async def upload_client(db_session, monkeypatch):
    user = User(
        email=f"test_upload_idem_{datetime.now().timestamp()}@example.com",
        hashed_password="x",
        is_active=True,
        is_verified=True,
        is_premium=False,
        meal_ai_daily_count=0,
        total_ai_requests=0,
    )
    db_session.add(user)
    await db_session.flush()

    async def _flush():
        await db_session.flush()

    monkeypatch.setattr(db_session, "commit", _flush)
    monkeypatch.setattr(nutrition_routes, "schedule_job", lambda *a, **k: None)
    monkeypatch.setattr(
        nutrition_routes,
        "save_uploaded_photo",
        lambda *a, **k: _async_value(("/tmp/meal-test.webp", "/tmp/meal-test-thumb.webp")),
    )
    monkeypatch.setattr(nutrition_routes, "delete_photo_files", lambda *a, **k: None)

    async def override_get_db():
        yield db_session

    async def override_user():
        return user

    app.dependency_overrides[get_db] = override_get_db
    app.dependency_overrides[get_current_user] = override_user
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        yield client, user, db_session
    app.dependency_overrides.clear()


async def _async_value(value):
    return value


@pytest.mark.asyncio
async def test_photo_upload_is_idempotent_with_client_request_id(upload_client):
    client, user, db_session = upload_client
    data = {"meal_type": "lunch", "client_request_id": "retry-key-1"}
    first = await client.post(
        "/api/v1/nutrition/photos",
        files={"file": ("meal.png", TINY_PNG, "image/png")},
        data=data,
    )
    assert first.status_code == 201, first.text
    first_body = first.json()

    second = await client.post(
        "/api/v1/nutrition/photos",
        files={"file": ("meal.png", TINY_PNG, "image/png")},
        data=data,
    )
    assert second.status_code == 201, second.text
    assert second.json()["meal_id"] == first_body["meal_id"]
    assert user.meal_ai_daily_count == 1

    rows = (
        await db_session.execute(
            select(Meal).where(Meal.user_id == user.id, Meal.client_request_id == "retry-key-1")
        )
    ).scalars().all()
    assert len(rows) == 1


@pytest.mark.asyncio
async def test_meal_edit_and_delete_invalidate_cached_daily_summary(db_session, normal_user):
    eaten_at = datetime(2026, 12, 20, 12, 0, tzinfo=timezone.utc)
    meal = await create_meal(
        db_session,
        normal_user.id,
        MealCreate(eaten_at=eaten_at, notes="до"),
        photo_path=None,
    )
    for offset in (-1, 0, 1):
        db_session.add(
            DailySummary(
                user_id=normal_user.id,
                date=date(2026, 12, 20) + timedelta(days=offset),
                summary_text="старый итог",
                overall_score=7.0,
            )
        )
    await db_session.commit()

    updated = await update_meal(
        db_session, meal.id, normal_user.id, MealUpdate(notes="после")
    )
    assert updated is not None
    remaining = (
        await db_session.execute(
            select(DailySummary).where(DailySummary.user_id == normal_user.id)
        )
    ).scalars().all()
    assert remaining == []

    # A fresh recap written afterwards is dropped by a delete too.
    db_session.add(
        DailySummary(
            user_id=normal_user.id,
            date=date(2026, 12, 20),
            summary_text="свежий итог",
            overall_score=8.0,
        )
    )
    await db_session.commit()
    assert await delete_meal(db_session, meal.id, normal_user.id) is True
    remaining = (
        await db_session.execute(
            select(DailySummary).where(DailySummary.user_id == normal_user.id)
        )
    ).scalars().all()
    assert remaining == []


@pytest.mark.asyncio
async def test_meal_change_invalidates_only_its_own_local_day(db_session, normal_user):
    """Adding today's meal must not wipe yesterday's finished recap."""
    for day in (date(2026, 12, 23), date(2026, 12, 24)):
        db_session.add(
            DailySummary(
                user_id=normal_user.id,
                date=day,
                summary_text="итог",
                overall_score=7.0,
            )
        )
    await db_session.commit()

    # 22:30 UTC on the 23rd is 01:30 on the 24th for UTC+3 (offset -180).
    await create_meal(
        db_session,
        normal_user.id,
        MealCreate(eaten_at=datetime(2026, 12, 23, 22, 30, tzinfo=timezone.utc), notes="ночной перекус"),
        tz_offset_minutes=-180,
    )

    remaining = (
        await db_session.execute(
            select(DailySummary.date).where(DailySummary.user_id == normal_user.id)
        )
    ).scalars().all()
    assert remaining == [date(2026, 12, 23)]


def test_daily_summary_validator_rejects_figures_contradicting_totals():
    totals = {
        "calories": 2000.0,
        "protein_g": 150.0,
        "fat_g": 70.0,
        "carbs_g": 220.0,
        "fiber_g": 30.0,
        "sugar_g": 40.0,
        "sodium_mg": 2000.0,
    }
    targets = {
        "target_calories": 2200.0,
        "target_protein_g": 160.0,
        "target_fat_g": 75.0,
        "target_carbs_g": 250.0,
    }
    validate = _validate_daily_summary_against_totals(totals, targets)
    good = validate(
        {
            "summary_text": (
                "За день вышло 2000 ккал, белка набралось 150 г, жиров 70 г и углеводов 220 г. "
                "Клетчатки было 30 г, сахара 40 г, соли 2000 мг. "
                "Ты уложился в цель 2200 ккал и взял хороший белок."
            ),
            "overall_score": 8.0,
        }
    )
    assert good["overall_score"] == 8.0
    with pytest.raises(ValueError):
        validate(
            {
                "summary_text": (
                    "За день вышло 3100 ккал, белка набралось 150 г, жиров 70 г и углеводов 220 г. "
                    "Клетчатки было 30 г, сахара 40 г, соли 2000 мг."
                ),
                "overall_score": 8.0,
            }
        )


@pytest.mark.asyncio
async def test_daily_summary_regenerate_endpoint_is_post_and_forced(
    db_session, normal_user, monkeypatch
):
    calls = []

    async def _stub(db, user, target_date, tz_offset_minutes=0, force=False):
        calls.append((user.id, target_date, tz_offset_minutes, force))
        return {"available": False, "reason": "generating", "date": target_date}

    monkeypatch.setattr(nutrition_routes, "_enforce_rate_limit", lambda *a, **k: None)
    monkeypatch.setattr(nutrition_routes, "get_or_create_daily_summary", _stub)
    result = await nutrition_routes.regenerate_nutrition_daily_summary(
        date="2026-12-20",
        tz_offset=180,
        db=db_session,
        current_user=normal_user,
    )
    assert result["available"] is False
    assert calls == [(normal_user.id, date(2026, 12, 20), 180, True)]


class _SessionContext:
    def __init__(self, session):
        self.session = session

    async def __aenter__(self):
        return self.session

    async def __aexit__(self, *exc):
        return False


@pytest.mark.asyncio
async def test_background_job_is_claimed_once_and_marked_done(db_session, monkeypatch):
    async def _flush():
        await db_session.flush()

    monkeypatch.setattr(db_session, "commit", _flush)
    monkeypatch.setattr(job_queue, "async_session_maker", lambda: _SessionContext(db_session))
    dispatched = []

    async def _dispatch(kind, payload):
        dispatched.append((kind, payload))

    monkeypatch.setattr(job_queue, "_dispatch", _dispatch)

    job_id = await job_queue.enqueue_job(db_session, "meal_photo", {"meal_id": 123})
    await job_queue.run_job(job_id)
    await job_queue.run_job(job_id)

    assert dispatched == [("meal_photo", {"meal_id": 123})]
    row = await db_session.get(BackgroundJob, job_id)
    await db_session.refresh(row)
    assert row.status == "done"
    assert row.attempts == 1


@pytest.mark.asyncio
async def test_fail_stale_workout_plans_only_marks_old_pending(db_session, normal_user):
    old = WorkoutSession(
        user_id=normal_user.id,
        name="Старый план",
        status=WorkoutSessionStatus.COMPLETED,
        started_at=datetime.now(timezone.utc) - timedelta(hours=2),
        completed_at=datetime.now(timezone.utc) - timedelta(hours=1),
        updated_at=datetime.now(timezone.utc) - timedelta(hours=2),
        ai_plan_status=AI_PLAN_STATUS_PENDING,
    )
    fresh = WorkoutSession(
        user_id=normal_user.id,
        name="Свежий план",
        status=WorkoutSessionStatus.COMPLETED,
        started_at=datetime.now(timezone.utc) - timedelta(hours=1),
        completed_at=datetime.now(timezone.utc),
        updated_at=datetime.now(timezone.utc),
        ai_plan_status=AI_PLAN_STATUS_PENDING,
    )
    db_session.add_all([old, fresh])
    await db_session.commit()

    healed = await fail_stale_workout_plans(db_session, older_than_minutes=5)
    assert healed >= 1
    await db_session.refresh(old)
    await db_session.refresh(fresh)
    assert old.ai_plan_status == AI_PLAN_STATUS_FAILED
    assert old.ai_plan_json is None
    assert fresh.ai_plan_status == AI_PLAN_STATUS_PENDING
