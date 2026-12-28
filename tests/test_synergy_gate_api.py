"""Integration checks for the Synergy readiness, weight and check-in API."""

from datetime import datetime, time, timedelta, timezone

import pytest
import pytest_asyncio
from httpx import ASGITransport, AsyncClient

from app.api.deps import get_current_user
from app.db.session import get_db
from app.main import app
from app.models import (
    BodyMeasurement,
    Meal,
    MealStatus,
    WorkoutSession,
    WorkoutSessionExercise,
    WorkoutSessionStatus,
    WorkoutSet,
)
from app.services.nutrition import local_day_of, utcnow
from app.services.synergy_readiness import build_period_window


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
async def test_weight_post_get_upsert_and_validation(client):
    today = local_day_of(utcnow(), 0).isoformat()
    response = await client.post(
        "/api/v1/users/me/weight",
        json={"weight_kg": 82.4, "measured_on": today, "tz_offset": 0},
    )
    assert response.status_code == 200
    created = response.json()
    assert created["weight_kg"] == 82.4
    assert created["source"] == "manual"
    assert created["is_approximate"] is False

    # Same day direction replaces the exact value (upsert).
    updated = await client.post(
        "/api/v1/users/me/weight",
        json={"direction": "down", "measured_on": today, "tz_offset": 0},
    )
    assert updated.status_code == 200
    body = updated.json()
    assert body["id"] == created["id"]
    assert body["weight_kg"] is None
    assert body["direction"] == "down"
    assert body["is_approximate"] is True
    assert body["source"] == "direction"

    listing = await client.get(
        "/api/v1/users/me/weight",
        params={"start_date": today, "end_date": today, "tz_offset": 0},
    )
    assert listing.status_code == 200
    series = listing.json()
    assert len(series["points"]) == 1
    assert series["points"][0]["direction"] == "down"
    assert series["qualitative_trend"] == "down"
    assert series["confidence"] < 1.0

    both = await client.post(
        "/api/v1/users/me/weight",
        json={"weight_kg": 80, "direction": "down"},
    )
    assert both.status_code == 422
    empty = await client.post("/api/v1/users/me/weight", json={})
    assert empty.status_code == 422
    future = await client.post(
        "/api/v1/users/me/weight",
        json={"weight_kg": 80, "measured_on": (local_day_of(utcnow(), 0) + timedelta(days=1)).isoformat()},
    )
    assert future.status_code == 422
    bad_range = await client.get(
        "/api/v1/users/me/weight",
        params={"start_date": "2026-12-14", "end_date": "2026-12-01"},
    )
    assert bad_range.status_code == 422


@pytest.mark.asyncio
async def test_anthropometrics_creates_profile_weight_point(client, db_session, normal_user):
    today = local_day_of(utcnow(), 0).isoformat()
    response = await client.patch(
        "/api/v1/users/me/anthropometrics",
        json={
            "gender": "male",
            "age": 32,
            "height_cm": 186,
            "weight_kg": 83,
            "measured_on": today,
            "tz_offset": 0,
            "activity_level": "moderate",
            "goal": "gain",
            "target_weight_kg": 86,
        },
    )
    assert response.status_code == 200
    from app.services.body_metrics import get_weight_points

    points = await get_weight_points(db_session, normal_user.id, local_day_of(utcnow(), 0), local_day_of(utcnow(), 0))
    assert len(points) == 1
    assert points[0].source == "profile"
    assert points[0].weight_kg == 83


@pytest.mark.asyncio
async def test_readiness_checkin_snooze_and_locked_preflight(client, normal_user):
    normal_user.is_premium = True
    normal_user.last_seen_at = utcnow()
    today = local_day_of(utcnow(), 0)

    readiness = await client.get(
        "/api/v1/ai/synergy/readiness",
        params={"period_days": 7, "tz_offset": 0},
    )
    assert readiness.status_code == 200
    body = readiness.json()
    assert body["status"] == "locked"
    assert len(body["blocks"]) == 3
    assert body["weight_tile"]["due"] is True
    assert body["weight_tile"]["reason"] == "no_weight"
    assert body["report_state"] == "none"

    snooze = await client.post(
        "/api/v1/ai/synergy/checkin",
        json={"kind": "weight_snooze", "note": "later", "tz_offset": 0},
    )
    assert snooze.status_code == 200
    snooze_body = snooze.json()
    assert snooze_body["ok"] is True
    assert snooze_body["snoozed_until"] == (today + timedelta(days=1)).isoformat()

    after_snooze = await client.get(
        "/api/v1/ai/synergy/readiness",
        params={"period_days": 7, "tz_offset": 0},
    )
    tile = after_snooze.json()["weight_tile"]
    assert tile["due"] is False
    assert tile["snoozed_until"] == (today + timedelta(days=1)).isoformat()

    # Locked users cannot spend an LLM call, even with force=true.
    locked = await client.post(
        "/api/v1/ai/synergy",
        params={"tz_offset": 0},
        json={"period_days": 7, "force": True},
    )
    assert locked.status_code == 409
    detail = locked.json()["detail"]
    assert detail["code"] == "synergy_not_ready"
    assert detail["status"] == "locked"


@pytest.mark.asyncio
async def test_ready_preflight_generates_report_and_keeps_periods_separate(
    client, db_session, normal_user, monkeypatch
):
    from app.services import ai_synergy_service as svc

    normal_user.is_premium = True
    normal_user.last_seen_at = utcnow()
    window = build_period_window(period_days=7, tz_offset_minutes=0, now=utcnow())
    days = window.dates()

    for day in days:
        for _ in range(3):
            db_session.add(Meal(
                user_id=normal_user.id,
                photo_path="x.webp",
                calories=500.0,
                protein_g=30.0,
                fat_g=15.0,
                carbs_g=50.0,
                fiber_g=5.0,
                sugar_g=5.0,
                sodium_mg=400.0,
                quality_score=8.0,
                status=MealStatus.COMPLETED,
                eaten_at=datetime.combine(day, time(12, 0), tzinfo=timezone.utc),
            ))

    for idx, day in enumerate([days[0], days[3], days[6]]):
        session = WorkoutSession(
            user_id=normal_user.id,
            name=f"Workout {idx}",
            status=WorkoutSessionStatus.COMPLETED,
            started_at=datetime.combine(day, time(10, 0), tzinfo=timezone.utc),
            duration_seconds=3600,
        )
        for ex_idx in range(3):
            exercise = WorkoutSessionExercise(
                name="Жим лёжа" if ex_idx == 0 else f"Упражнение {ex_idx}",
                order=ex_idx,
                exercise_type="weight_reps",
            )
            for set_idx in range(2):
                exercise.sets.append(WorkoutSet(
                    set_number=set_idx + 1,
                    weight_kg=50.0,
                    reps=10,
                    rpe=7.0,
                    is_completed=True,
                ))
            session.exercises.append(exercise)
        db_session.add(session)

    for idx, day in enumerate([days[0], days[3], days[6]]):
        db_session.add(BodyMeasurement(
            user_id=normal_user.id,
            measured_on=day,
            measured_at=datetime.combine(day, time(8, 0), tzinfo=timezone.utc),
            weight_kg=80.0 - idx * 0.5,
            direction=None,
            is_approximate=False,
            source="manual",
        ))
    await db_session.flush()

    async def fake_cascade(*args, **kwargs):
        return {
            "verdict_headline": "Хороший баланс",
            "overall_score": 8.0,
            "key_findings": [{"text": "Питание ровное", "tone": "success"}],
            "growth_points": [{"text": "Добавить белок", "tone": "warning"}],
            "risk_factors": [],
            "nutrition_adjustment": "Держать белок.",
            "workout_adjustment": "Продолжать тренировки.",
        }

    monkeypatch.setattr(svc, "run_text_cascade", fake_cascade)

    response = await client.post(
        "/api/v1/ai/synergy",
        params={"tz_offset": 0},
        json={"period_days": 7},
    )
    assert response.status_code == 200
    payload = response.json()
    assert payload["status"] == "ready"
    assert payload["readiness"] == 100
    assert payload["report_level"] == "full"
    assert payload["period_days"] == 7
    assert payload["weight"]["points"] == 3
    assert payload["data_quality"]["weight_intake_mismatch"] is False

    saved = await client.get(
        "/api/v1/ai/synergy",
        params={"period_days": 7, "tz_offset": 0},
    )
    assert saved.status_code == 200
    saved_body = saved.json()
    assert saved_body["available"] is True
    assert saved_body["weight"]["points"] == 3
    assert saved_body["confidence"] == payload["confidence"]

    other_bucket = await client.get(
        "/api/v1/ai/synergy",
        params={"period_days": 14, "tz_offset": 0},
    )
    assert other_bucket.status_code == 200
    assert other_bucket.json()["available"] is False


@pytest.mark.asyncio
async def test_backdated_weight_and_offline_workout_backfill(client, normal_user):
    """The UI backfill payloads must be accepted and count as valid data."""
    normal_user.is_premium = True
    normal_user.last_seen_at = utcnow()
    window = build_period_window(period_days=7, tz_offset_minutes=0, now=utcnow())
    days = window.dates()

    for day, weight in ((days[1], 80.0), (days[5], 79.5)):
        response = await client.post(
            "/api/v1/users/me/weight",
            json={
                "weight_kg": weight,
                "measured_on": day.isoformat(),
                "tz_offset": 0,
            },
        )
        assert response.status_code == 200

    strength_started = datetime.combine(days[0], time(10, 0), tzinfo=timezone.utc)
    strength_payload = {
        "name": "Силовая тренировка",
        "client_session_id": "synergy-strength-backfill",
        "started_at": strength_started.isoformat().replace("+00:00", "Z"),
        "completed_at": (strength_started + timedelta(minutes=45)).isoformat().replace("+00:00", "Z"),
        "duration_seconds": 45 * 60,
        "exercises": [
            {
                "name": f"Упражнение {idx}",
                "catalog_id": None,
                "order": idx,
                "exercise_type": "weight_reps",
                "sets": [
                    {
                        "set_number": set_idx + 1,
                        "weight_kg": None,
                        "reps": 10,
                        "is_completed": True,
                        "set_type": "normal",
                    }
                    for set_idx in range(2)
                ],
            }
            for idx in range(3)
        ],
    }
    strength = await client.post(
        "/api/v1/workouts/sessions/sync-offline",
        json=strength_payload,
    )
    assert strength.status_code == 201, strength.text

    cardio_started = datetime.combine(days[3], time(10, 0), tzinfo=timezone.utc)
    cardio_payload = {
        "name": "Кардио",
        "client_session_id": "synergy-cardio-backfill",
        "started_at": cardio_started.isoformat().replace("+00:00", "Z"),
        "completed_at": (cardio_started + timedelta(minutes=30)).isoformat().replace("+00:00", "Z"),
        "duration_seconds": 30 * 60,
        "exercises": [{
            "name": "Кардио-бэкфилл",
            "catalog_id": None,
            "order": 0,
            "exercise_type": "duration_distance",
            "sets": [{
                "set_number": 1,
                "is_completed": True,
                "set_type": "normal",
                "duration_seconds": 30 * 60,
            }],
        }],
    }
    cardio = await client.post(
        "/api/v1/workouts/sessions/sync-offline",
        json=cardio_payload,
    )
    assert cardio.status_code == 201, cardio.text

    readiness = await client.get(
        "/api/v1/ai/synergy/readiness",
        params={"period_days": 7, "tz_offset": 0},
    )
    assert readiness.status_code == 200
    blocks = {block["key"]: block for block in readiness.json()["blocks"]}
    assert blocks["training"]["current"] == 2
    assert blocks["training"]["valid"] is True
    assert blocks["weight"]["current"] == 2
    assert blocks["weight"]["valid"] is True
    assert readiness.json()["status"] == "locked"


@pytest.mark.asyncio
async def test_readiness_paused_and_injury_flows(client, normal_user):
    normal_user.is_premium = True
    normal_user.last_seen_at = utcnow()
    window = build_period_window(period_days=7, tz_offset_minutes=0, now=utcnow())
    # Pause four days of the seven-day report window: paused_sick_count*2 >= 7.
    start = window.start_date.isoformat()
    end = (window.start_date + timedelta(days=3)).isoformat()

    pause = await client.post(
        "/api/v1/ai/synergy/checkin",
        json={"kind": "pause", "start_date": start, "end_date": end, "tz_offset": 0},
    )
    assert pause.status_code == 200
    paused = await client.get(
        "/api/v1/ai/synergy/readiness",
        params={"period_days": 7, "tz_offset": 0},
    )
    assert paused.json()["status"] == "paused"

    injured = await client.post(
        "/api/v1/ai/synergy/checkin",
        json={"kind": "injury", "start_date": start, "end_date": end, "tz_offset": 0},
    )
    assert injured.status_code == 200
    bad = await client.post(
        "/api/v1/ai/synergy/checkin",
        json={"kind": "weight_snooze", "note": "nope", "tz_offset": 0},
    )
    assert bad.status_code == 422
    bad_custom = await client.get(
        "/api/v1/ai/synergy/readiness",
        params={"start_date": "2026-01-01", "end_date": "2026-12-31"},
    )
    assert bad_custom.status_code == 422
