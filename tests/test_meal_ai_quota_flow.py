"""Database-level checks for the reversible photo quota.

The pure lifecycle is covered in ``test_ai_dish_details``. These tests pin the
paths that touch stored rows: the atomic claim itself, retrying a stuck meal,
deleting a meal while its analysis is still reserved, and the stale-meal cleanup
a dead worker leaves behind. All of them must give the attempt back without
touching ``total_ai_requests``.
"""

import uuid
from datetime import date, datetime, timedelta, timezone

import pytest
from sqlalchemy import select

from app.models import Meal, MealStatus, User
from app.services.limits import claim_meal_ai_reservation
from app.services.nutrition import delete_meal, fail_stale_meals, retry_meal_analysis


async def _reserved_meal(db_session, *, stale: bool = False):
    user = User(
        email=f"test_meal_quota_{uuid.uuid4().hex[:8]}@example.com",
        hashed_password="x",
        is_active=True,
        is_verified=True,
        meal_ai_daily_count=1,
        last_meal_ai_date=date.today(),
        total_ai_requests=0,
    )
    db_session.add(user)
    await db_session.flush()

    stamp = datetime.now(timezone.utc) - (timedelta(minutes=10) if stale else timedelta())
    meal = Meal(
        user_id=user.id,
        eaten_at=stamp,
        updated_at=stamp,
        status=MealStatus.PENDING,
        ai_quota_reserved=True,
    )
    db_session.add(meal)
    await db_session.commit()
    return user, meal


@pytest.mark.asyncio
async def test_claim_reservation_wins_exactly_once(db_session):
    _, meal = await _reserved_meal(db_session)
    meal_id = meal.id

    assert await claim_meal_ai_reservation(db_session, meal_id) is True
    assert await claim_meal_ai_reservation(db_session, meal_id) is False

    reserved = (
        await db_session.execute(
            select(Meal.ai_quota_reserved).where(Meal.id == meal_id)
        )
    ).scalar_one()
    assert reserved is False


@pytest.mark.asyncio
async def test_retry_replaces_the_stuck_reservation(db_session, tmp_path):
    user, meal = await _reserved_meal(db_session, stale=True)
    user_id, meal_id = user.id, meal.id

    photo = tmp_path / "stuck.jpg"
    photo.write_bytes(b"fake")
    meal.photo_path = str(photo)

    # What the endpoint does before calling the service: reserve the new
    # attempt. If the stuck one were not released, the meal would hold two.
    user.meal_ai_daily_count = 2
    meal.updated_at = datetime.now(timezone.utc) - timedelta(minutes=10)
    await db_session.commit()

    retried = await retry_meal_analysis(
        db_session, meal_id, user_id, ai_quota_reserved=True
    )
    assert retried is not None

    counts = (
        await db_session.execute(
            select(User.meal_ai_daily_count, User.total_ai_requests).where(
                User.id == user_id
            )
        )
    ).one()
    assert counts.meal_ai_daily_count == 1
    assert counts.total_ai_requests == 0

    row = (
        await db_session.execute(
            select(Meal.status, Meal.ai_quota_reserved).where(Meal.id == meal_id)
        )
    ).one()
    assert row.status == MealStatus.PENDING
    assert row.ai_quota_reserved is True


@pytest.mark.asyncio
async def test_delete_meal_refunds_a_reserved_analysis(db_session):
    user, meal = await _reserved_meal(db_session)
    user_id, meal_id = user.id, meal.id

    assert await delete_meal(db_session, meal_id, user_id) is True

    counts = (
        await db_session.execute(
            select(User.meal_ai_daily_count, User.total_ai_requests).where(
                User.id == user_id
            )
        )
    ).one()
    assert counts.meal_ai_daily_count == 0
    assert counts.total_ai_requests == 0


@pytest.mark.asyncio
async def test_stale_cleanup_refunds_and_clears_the_reservation(db_session):
    user, meal = await _reserved_meal(db_session, stale=True)
    user_id, meal_id = user.id, meal.id

    healed = await fail_stale_meals(db_session)
    assert healed >= 1

    counts = (
        await db_session.execute(
            select(User.meal_ai_daily_count, User.total_ai_requests).where(
                User.id == user_id
            )
        )
    ).one()
    meal_row = (
        await db_session.execute(
            select(Meal.status, Meal.ai_quota_reserved).where(Meal.id == meal_id)
        )
    ).one()
    assert counts.meal_ai_daily_count == 0
    assert counts.total_ai_requests == 0
    assert meal_row.status == MealStatus.FAILED
    assert meal_row.ai_quota_reserved is False
