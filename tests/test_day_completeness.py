"""Day completeness: the 'Saturday cake' detector, marks and trends exclusion."""

import uuid
from datetime import date, datetime, timedelta, timezone

import pytest
from sqlalchemy import select

from app.models import DailySummary, Meal, MealStatus, User
from app.services.day_completeness import (
    MARK_COMPLETE,
    MARK_PARTIAL,
    STATUS_COMPLETE,
    STATUS_COMPLETE_CONFIRMED,
    STATUS_IN_PROGRESS,
    STATUS_NO_BASELINE,
    STATUS_PARTIAL_CONFIRMED,
    STATUS_SUSPECTED,
    build_baseline,
    build_completeness_prompt_block,
    build_hint,
    classify_days,
    empty_day_bucket,
    get_day_completeness,
    set_day_mark,
    summarize_week_completeness,
)
from app.services.nutrition import get_period_nutrition_summary, load_nutrition_trends

TODAY = date(2026, 12, 27)  # Sunday; yesterday (12-26) is Saturday


def _bucket(meals: int, calories: float) -> dict:
    bucket = empty_day_bucket()
    bucket["meals_count"] = meals
    bucket["calories"] = calories
    bucket["protein_g"] = calories * 0.08
    bucket["fat_g"] = calories * 0.035
    bucket["carbs_g"] = calories * 0.10
    return bucket


def _week_stats(sat_cake: bool = True, today: date = TODAY) -> dict:
    stats = {}
    for offset in range(1, 8):
        day = today - timedelta(days=offset)
        if offset == 1 and sat_cake:  # yesterday: Saturday with only a cake
            stats[day] = _bucket(1, 420.0)
        else:
            stats[day] = _bucket(4, 1900.0)
    return stats


TARGETS = {"target_calories": 2000, "target_fat_g": 70}


def test_saturday_cake_is_suspected_partial_with_gentle_hint():
    stats = _week_stats()
    classified = classify_days(stats, {}, TARGETS, today=TODAY)
    saturday = TODAY - timedelta(days=1)
    entry = classified[saturday]
    assert entry["status"] == STATUS_SUSPECTED
    assert entry["suspected"] is True
    assert set(entry["reasons"]) == {"low_coverage", "low_calories"}
    assert entry["typical_meals"] == 4.0
    assert entry["reference_calories"] == 2000.0
    hint = entry["hint"]
    assert "1 блюдо" in hint
    assert "420" in hint
    assert "не всё" in hint.lower()
    # A normal weekday is complete
    friday = TODAY - timedelta(days=2)
    assert classified[friday]["status"] == STATUS_COMPLETE
    assert classified[friday]["suspected"] is False


def test_single_meal_user_is_not_flagged_when_intake_matches_target():
    stats = {}
    for offset in range(1, 8):
        day = TODAY - timedelta(days=offset)
        stats[day] = _bucket(1, 1100.0)
    targets = {"target_calories": 1200}
    classified = classify_days(stats, {}, targets, today=TODAY)
    assert all(entry["suspected"] is False for entry in classified.values())
    assert all(entry["status"] == STATUS_COMPLETE for entry in classified.values())


def test_cold_start_has_no_baseline_and_no_flags():
    stats = {
        TODAY - timedelta(days=3): _bucket(1, 300.0),
        TODAY - timedelta(days=2): _bucket(0, 0.0),  # gap between active days
        TODAY - timedelta(days=1): _bucket(1, 300.0),
    }
    assert build_baseline(stats, {}, TARGETS) is None
    classified = classify_days(stats, {}, TARGETS, today=TODAY)
    assert classified[TODAY - timedelta(days=3)]["status"] == STATUS_NO_BASELINE
    assert classified[TODAY - timedelta(days=2)]["suspected"] is False
    assert classified[TODAY - timedelta(days=1)]["status"] == STATUS_NO_BASELINE


def test_empty_day_between_active_days_is_suspected_empty():
    stats = {}
    for offset in range(1, 8):
        day = TODAY - timedelta(days=offset)
        stats[day] = _bucket(4, 1900.0)
    gap_day = TODAY - timedelta(days=3)
    stats[gap_day] = _bucket(0, 0.0)
    classified = classify_days(stats, {}, TARGETS, today=TODAY)
    assert classified[gap_day]["status"] == STATUS_SUSPECTED
    assert classified[gap_day]["reasons"] == ["empty"]
    assert "нет ни одного приёма пищи" in classified[gap_day]["hint"]


def test_empty_day_at_edge_is_not_flagged():
    stats = {}
    for offset in range(1, 8):
        day = TODAY - timedelta(days=offset)
        stats[day] = _bucket(4, 1900.0)
    edge = TODAY - timedelta(days=20)
    stats[edge] = _bucket(0, 0.0)
    classified = classify_days(stats, {}, TARGETS, today=TODAY)
    assert classified[edge]["suspected"] is False


def test_marks_override_detector_and_today_is_in_progress():
    stats = _week_stats()
    saturday = TODAY - timedelta(days=1)
    stats[TODAY] = _bucket(1, 300.0)
    marks = {saturday: MARK_COMPLETE}
    classified = classify_days(stats, marks, TARGETS, today=TODAY)
    assert classified[saturday]["status"] == STATUS_COMPLETE_CONFIRMED
    assert classified[saturday]["suspected"] is False
    assert classified[TODAY]["status"] == STATUS_IN_PROGRESS
    assert classified[TODAY]["suspected"] is False

    marks = {saturday: MARK_PARTIAL}
    classified = classify_days(stats, marks, TARGETS, today=TODAY)
    assert classified[saturday]["status"] == STATUS_PARTIAL_CONFIRMED
    assert classified[saturday]["suspected"] is False
    # A partial-confirmed day is not used for the baseline either
    assert build_baseline(stats, marks, TARGETS)["typical_meals"] == 4.0


def test_hint_and_prompt_block_never_blame_and_keep_score_cap():
    stats = _week_stats()
    classified = classify_days(stats, {}, TARGETS, today=TODAY)
    saturday = TODAY - timedelta(days=1)
    hints = build_hint(classified[saturday])
    for forbidden in ("ленив", "стыд", "объел", "сорвал"):
        assert forbidden not in hints.lower()
    block = build_completeness_prompt_block(classified[saturday])
    assert "день выглядит неполным" in block
    assert "overall_score не ставь выше 6" in block
    assert "Не делай выводов о дефиците" in block
    assert build_completeness_prompt_block(classified[saturday - timedelta(days=1)]) == ""
    confirmed = build_completeness_prompt_block(
        {"status": STATUS_COMPLETE_CONFIRMED, "meals_count": 1, "calories": 420}
    )
    assert "подтвердил" in confirmed
    summary = summarize_week_completeness(classified)
    assert summary["suspected_partial"] == 1
    assert summary["partial_days"] == 1


async def _user(db_session):
    user = User(
        email=f"test_complete_{uuid.uuid4().hex[:8]}@example.com",
        hashed_password="x",
        is_active=True,
        is_verified=True,
        goal="lose",
        target_calories=2000,
        target_protein_g=120,
        target_fat_g=70,
        target_carbs_g=220,
    )
    db_session.add(user)
    await db_session.flush()
    return user


def _meal(user_id, local_dt: datetime, calories: float) -> Meal:
    # tz_offset=0 in these tests, so local == UTC
    return Meal(
        user_id=user_id,
        eaten_at=local_dt.replace(tzinfo=timezone.utc),
        calories=calories,
        protein_g=calories * 0.05,
        fat_g=calories * 0.035,
        carbs_g=calories * 0.10,
        fiber_g=5.0,
        sugar_g=10.0,
        sodium_mg=800.0,
        dish_name="Блюдо",
        status=MealStatus.COMPLETED,
        tags="[]",
    )


@pytest.mark.asyncio
async def test_get_day_completeness_and_marks_on_real_rows(db_session, monkeypatch):
    user = await _user(db_session)
    # 4 normal days + a Saturday with one cake + a normal Sunday (today is Monday
    # relative to the window). Use fixed dates ending Saturday 2026-12-26?
    # Instead use explicit dates: today = 2026-12-28 (Monday), Saturday = 12-26.
    today = date(2026, 12, 28)
    fixed_now = datetime(2026, 12, 28, 12, 0, tzinfo=timezone.utc)
    for offset in range(1, 8):
        day = today - timedelta(days=offset)
        # local noon
        noon = datetime(day.year, day.month, day.day, 12, 0, tzinfo=timezone.utc)
        if day == date(2026, 12, 26):  # Saturday cake
            db_session.add(_meal(user.id, noon, 420.0))
        else:
            for idx, kcal in enumerate((450.0, 520.0, 480.0, 450.0)):
                db_session.add(_meal(user.id, noon + timedelta(minutes=idx * 60), kcal))
    await db_session.flush()

    entry = await get_day_completeness(
        db_session,
        user.id,
        date(2026, 12, 26),
        0,
        targets={"target_calories": 2000},
        now=fixed_now,
        record_events=False,
    )
    assert entry["status"] == STATUS_SUSPECTED
    assert entry["meals_count"] == 1
    assert entry["calories"] == 420.0

    friday = await get_day_completeness(
        db_session,
        user.id,
        date(2026, 12, 25),
        0,
        targets={"target_calories": 2000},
        now=fixed_now,
        record_events=False,
    )
    assert friday["status"] == STATUS_COMPLETE

    # Marking the day "all food was logged" returns it to statistics.
    await set_day_mark(db_session, user.id, date(2026, 12, 26), MARK_COMPLETE)
    entry = await get_day_completeness(
        db_session,
        user.id,
        date(2026, 12, 26),
        0,
        targets={"target_calories": 2000},
        now=fixed_now,
        record_events=False,
    )
    assert entry["status"] == STATUS_COMPLETE_CONFIRMED
    assert entry["suspected"] is False

    # Switching the mark to "not everything logged" keeps it excluded.
    await set_day_mark(db_session, user.id, date(2026, 12, 26), MARK_PARTIAL)
    entry = await get_day_completeness(
        db_session,
        user.id,
        date(2026, 12, 26),
        0,
        targets={"target_calories": 2000},
        now=fixed_now,
        record_events=False,
    )
    assert entry["status"] == STATUS_PARTIAL_CONFIRMED


@pytest.mark.asyncio
async def test_set_day_mark_invalidates_cached_recap(db_session):
    user = await _user(db_session)
    db_session.add(
        DailySummary(
            user_id=user.id,
            date=date(2026, 12, 26),
            summary_text="Старый итог дня.",
            overall_score=7.0,
        )
    )
    await db_session.flush()
    await set_day_mark(db_session, user.id, date(2026, 12, 26), MARK_PARTIAL)
    remaining = (
        await db_session.execute(
            select(DailySummary).where(
                DailySummary.user_id == user.id,
                DailySummary.date == date(2026, 12, 26),
            )
        )
    ).scalar_one_or_none()
    assert remaining is None
    with pytest.raises(ValueError):
        await set_day_mark(db_session, user.id, date(2026, 12, 26), "whatever")


@pytest.mark.asyncio
async def test_trends_exclude_incomplete_days_only_when_flag_on(db_session, monkeypatch):
    user = await _user(db_session)
    target_day = date(2026, 12, 28)
    for offset in range(1, 9):
        day = target_day - timedelta(days=offset)
        noon = datetime(day.year, day.month, day.day, 12, 0, tzinfo=timezone.utc)
        if day == date(2026, 12, 26):
            db_session.add(_meal(user.id, noon, 420.0))
        else:
            for idx, kcal in enumerate((450.0, 520.0, 480.0, 450.0)):
                db_session.add(_meal(user.id, noon + timedelta(minutes=idx * 60), kcal))
    await db_session.flush()

    async def flag_on(db, key):
        return key == "food_completeness_enabled"

    async def flag_off(db, key):
        return False

    monkeypatch.setattr("app.services.nutrition.is_feature_enabled", flag_off)
    legacy = await load_nutrition_trends(db_session, user.id, target_day, 0)
    window_legacy = legacy["windows"][7]
    assert window_legacy["days_with_meals"] == 7
    assert window_legacy["incomplete_days"] == 0

    monkeypatch.setattr("app.services.nutrition.is_feature_enabled", flag_on)
    filtered = await load_nutrition_trends(db_session, user.id, target_day, 0)
    window = filtered["windows"][7]
    assert window["days_with_meals"] == 6  # Saturday cake excluded
    assert window["incomplete_days"] == 1
    assert window["days_under_protein"] == 6  # every full day is still under protein
    assert window["avg_calories"] == round(1900.0)


@pytest.mark.asyncio
async def test_period_summary_excludes_partial_days_from_average_when_flag_on(
    db_session, monkeypatch
):
    user = await _user(db_session)
    # A finished week Mon 2026-11-30 .. Sun 2026-12-06 (today far in the future)
    start = date(2026, 11, 30)  # Monday; the week ends Sunday 2026-12-06
    for idx in range(7):
        day = start + timedelta(days=idx)
        noon = datetime(day.year, day.month, day.day, 12, 0, tzinfo=timezone.utc)
        if day == date(2026, 12, 5):  # Saturday cake
            db_session.add(_meal(user.id, noon, 420.0))
        else:
            for meal_idx, kcal in enumerate((450.0, 520.0, 480.0, 450.0)):
                db_session.add(_meal(user.id, noon + timedelta(minutes=meal_idx * 60), kcal))
    # Baseline days before the week so the detector has a baseline
    for extra in range(1, 5):
        day = start - timedelta(days=extra)
        noon = datetime(day.year, day.month, day.day, 12, 0, tzinfo=timezone.utc)
        for meal_idx, kcal in enumerate((450.0, 520.0, 480.0, 450.0)):
            db_session.add(_meal(user.id, noon + timedelta(minutes=meal_idx * 60), kcal))
    await db_session.flush()

    async def flag_on(db, key):
        return key == "food_completeness_enabled"

    async def flag_off(db, key):
        return False

    monkeypatch.setattr("app.services.nutrition.is_feature_enabled", flag_off)
    legacy = await get_period_nutrition_summary(
        db_session, user.id, date(2026, 12, 2), "week", tz_offset_minutes=0
    )
    assert legacy["active_days"] == 7
    assert legacy["partial_days"] == 0

    monkeypatch.setattr("app.services.nutrition.is_feature_enabled", flag_on)
    filtered = await get_period_nutrition_summary(
        db_session, user.id, date(2026, 12, 2), "week", tz_offset_minutes=0
    )
    assert filtered["active_days"] == 7
    assert filtered["partial_days"] == 1
    assert filtered["confirmed_partial_days"] == 0
    # Average is over the 6 complete days; totals still include the logged cake.
    assert filtered["avg_calories"] == pytest.approx((6 * 1900.0 + 420.0) / 6, rel=0.01)
    sat_bucket = next(b for b in filtered["series"] if b["key"] == "2026-12-05")
    assert sat_bucket.get("partial") is True
