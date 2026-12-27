"""Habit insights: deterministic patterns, wording guards, cooldowns and lifecycle."""

import json
import uuid
from datetime import date, datetime, timedelta, timezone

import pytest
from sqlalchemy import select

from app.models import Meal, MealStatus, NutritionHabitInsight, User
from app.services import food_insights
from app.services.day_completeness import empty_day_bucket
from app.services.food_insights import (
    FORBIDDEN_PHRASES,
    build_evidence_lines,
    detect_patterns,
    estimate_next_insight_date,
    fallback_insight_text,
    format_swap_line,
    latest_resolved_insight,
    react_to_insight,
    refresh_user_insights,
    select_candidate,
    serialize_insight,
    serve_active_insight,
    validate_insight_result,
)

TODAY = date(2026, 12, 27)
NOW = datetime(2026, 12, 27, 12, 0, tzinfo=timezone.utc)
TARGETS = {
    "target_calories": 2000,
    "target_protein_g": 120,
    "target_fat_g": 70,
    "target_carbs_g": 220,
}


def _day_bucket(meals=4, calories=1900.0, protein=130.0, fat=65.0, carbs=200.0):
    bucket = empty_day_bucket()
    bucket.update(
        meals_count=meals,
        calories=calories,
        protein_g=protein,
        fat_g=fat,
        carbs_g=carbs,
        fiber_g=20.0,
        sugar_g=20.0,
        sodium_mg=1800.0,
    )
    return bucket


def _meal_fact(
    day: date,
    *,
    hour: int = 9,
    meal_type: str = "breakfast",
    attrs: dict | None = None,
    kcal: float = 200.0,
    protein: float = 10.0,
    fat: float = 8.0,
    carbs: float = 20.0,
    sugar: float = 0.0,
    dish: str = "Блюдо",
    dish_key: str = "блюдо",
    tags: list[str] | None = None,
):
    return {
        "id": None,
        "day": day,
        "hour": hour,
        "meal_type": meal_type,
        "dish_key": dish_key,
        "dish_name": dish,
        "tags": tags or [],
        "attrs": attrs or {},
        "calories": kcal,
        "protein_g": protein,
        "fat_g": fat,
        "carbs_g": carbs,
        "sugar_g": sugar,
    }


def _base_window():
    """14 full days ending yesterday (2026-12-26), each with 4 meals."""
    window_end = TODAY - timedelta(days=1)
    window_start = window_end - timedelta(days=13)
    daily_stats = {}
    meals = []
    cursor = window_start
    while cursor <= window_end:
        daily_stats[cursor] = _day_bucket()
        meals.extend(
            [
                _meal_fact(cursor, hour=9, meal_type="breakfast", kcal=350, protein=15, fat=8, carbs=50,
                           attrs={"whole_grain": True, "protein_source": "dairy", "processed": False}, dish="Овсянка с ягодами", dish_key="овсянка"),
                _meal_fact(cursor, hour=13, meal_type="lunch", kcal=600, protein=45, fat=20, carbs=60,
                           attrs={"protein_source": "poultry", "vegetables": True}, dish="Курица с рисом", dish_key="курица с рисом"),
                _meal_fact(cursor, hour=16, meal_type="snack", kcal=250, protein=20, fat=8, carbs=25, dish="Творог", dish_key="творог"),
                _meal_fact(cursor, hour=19, meal_type="dinner", kcal=700, protein=50, fat=29, carbs=65,
                           attrs={"protein_source": "poultry", "vegetables": True, "processed": False},
                           dish="Курица на пару с гречкой и салатом", dish_key="курица на пару с гречкой и салатом"),
            ]
        )
        cursor += timedelta(days=1)
    return window_start, window_end, daily_stats, meals


def _detect(meals, daily_stats, excluded_days=None, logged_days_count=14):
    return detect_patterns(
        meals=meals,
        daily_stats=daily_stats,
        excluded_days=excluded_days or set(),
        targets=TARGETS,
        today=TODAY,
        first_meal_day=TODAY - timedelta(days=30),
        logged_days_count=logged_days_count,
    )


def _by_key(candidates):
    return {candidate["pattern_key"]: candidate for candidate in candidates}


def test_positive_patterns_detected_with_evidence():
    window_start, window_end, daily_stats, meals = _base_window()
    candidates = _by_key(_detect(meals, daily_stats))
    assert "dinner_lean_protein_veg" in candidates
    dinner = candidates["dinner_lean_protein_veg"]
    assert dinner["kind"] == "positive"
    assert dinner["evidence"]["occurrences"] == 14
    assert dinner["evidence"]["avg_protein_g"] == 50
    assert dinner["evidence"]["dish_name"] == "Курица на пару с гречкой и салатом"
    assert "protein_target_days" in candidates
    assert candidates["protein_target_days"]["evidence"]["occurrences"] == 7
    assert "fiber_breakfast" in candidates
    assert "whole_foods_week" in candidates
    assert "logging_streak" in candidates
    assert candidates["logging_streak"]["evidence"]["occurrences"] == 14


def test_breakfast_processed_meat_corrective_with_swap_and_excluded_day():
    window_start, window_end, daily_stats, meals = _base_window()
    window_days = [window_end - timedelta(days=offset) for offset in range(14)]
    pattern_days = window_days[:6]
    excluded = {pattern_days[-1]}  # one pattern day is partial -> not evaluated
    for index, day in enumerate(pattern_days):
        # Replace that day's breakfast with a processed-meat sandwich.
        meals = [
            m for m in meals
            if not (m["day"] == day and m["meal_type"] == "breakfast")
        ]
        meals.append(
            _meal_fact(
                day, hour=9, meal_type="breakfast", kcal=430, protein=14, fat=28, carbs=35,
                attrs={"protein_source": "processed_meat", "hidden_fat": "mayonnaise", "processed": True},
                dish="Бутерброд с колбасой и майонезом", dish_key="бутерброд с колбасой",
            )
        )
        daily_stats[day] = _day_bucket(calories=2000, protein=110, fat=85, carbs=190)
    # Two more normal breakfast days keep total breakfast days at 8.
    candidates = _by_key(_detect(meals, daily_stats, excluded_days=excluded))
    assert "breakfast_processed_meat" in candidates
    item = candidates["breakfast_processed_meat"]
    assert item["kind"] == "corrective"
    evidence = item["evidence"]
    assert evidence["occurrences"] == 6
    assert evidence["days"] == 6
    assert evidence["avg_fat_g"] == 28
    assert evidence["avg_calories"] == 430
    assert evidence["evaluated_days"] == 5
    assert evidence["over_days"] == 5
    assert evidence["dish_name"] == "Бутерброд с колбасой и майонезом"
    swap = evidence["swap"]
    assert swap["delta_calories"] == -150
    assert swap["delta_fat_g"] == -20
    assert "индейка" in swap["label"]

    lines = build_evidence_lines(item)
    joined = " ".join(lines)
    assert "6 днях из 14" in joined
    assert "28 г жиров" in joined
    assert "5 из 5" in joined
    swap_line = format_swap_line(item)
    assert "Замена:" in swap_line
    assert "-150 ккал" in swap_line
    assert "-20 г жира" in swap_line


def test_breakfast_pattern_requires_fat_overage_share_and_target():
    window_start, window_end, daily_stats, meals = _base_window()
    days = [window_end - timedelta(days=offset) for offset in range(4)]
    for day in days:
        meals = [m for m in meals if not (m["day"] == day and m["meal_type"] == "breakfast")]
        meals.append(
            _meal_fact(day, hour=9, meal_type="breakfast", kcal=430, protein=14, fat=28, carbs=35,
                       attrs={"protein_source": "processed_meat"}, dish="Бутерброд с колбасой")
        )
        # Day fat stays within the 70 g target.
        daily_stats[day] = _day_bucket(fat=66)
    candidates = _by_key(_detect(meals, daily_stats))
    assert "breakfast_processed_meat" not in candidates

    # Without a fat target the pattern is not asserted either.
    no_fat_target = {**TARGETS, "target_fat_g": None}
    for day in days:
        daily_stats[day] = _day_bucket(fat=85)
    candidates = detect_patterns(
        meals=meals, daily_stats=daily_stats, excluded_days=set(), targets=no_fat_target,
        today=TODAY, first_meal_day=TODAY - timedelta(days=30), logged_days_count=14,
    )
    assert "breakfast_processed_meat" not in _by_key(candidates)


def test_deep_fried_sugary_drinks_low_protein_dinner_and_fat_source():
    window_start, window_end, daily_stats, meals = _base_window()
    days = [window_end - timedelta(days=offset) for offset in range(5)]
    for day in days:
        meals.append(
            _meal_fact(day, hour=14, meal_type="lunch", kcal=650, protein=20, fat=35, carbs=50,
                       attrs={"cooking": "deep_fried"}, dish="Картофель фри", dish_key="картофель фри")
        )
        meals.append(
            _meal_fact(day, hour=17, meal_type="snack", kcal=180, protein=0, fat=0, carbs=45, sugar=20,
                       attrs={"added_sugar": "regular"}, dish="Кола", dish_key="кола", tags=["напиток"])
        )
        # Low-protein dinner replaces the normal one on 4 of these days.
        meals = [m for m in meals if not (m["day"] == day and m["meal_type"] == "dinner")]
        meals.append(
            _meal_fact(day, hour=20, meal_type="dinner", kcal=500, protein=8, fat=20, carbs=60,
                       dish="Овощной суп", dish_key="овощной суп")
        )
        daily_stats[day] = _day_bucket(calories=2100, protein=80, fat=95, carbs=230)

    candidates = _by_key(_detect(meals, daily_stats))
    assert "deep_fried_frequent" in candidates
    assert candidates["deep_fried_frequent"]["evidence"]["occurrences"] == 5
    assert candidates["deep_fried_frequent"]["evidence"]["avg_fat_g"] == 35
    assert "sugary_drinks" in candidates
    assert candidates["sugary_drinks"]["evidence"]["avg_sugar_g"] == 20
    assert "low_protein_dinner" in candidates
    assert candidates["low_protein_dinner"]["evidence"]["occurrences"] == 5
    assert "fat_overage_source" in candidates
    source = candidates["fat_overage_source"]
    assert source["evidence"]["dish_name"] == "Картофель фри"
    assert source["evidence"]["occurrences"] == 5
    assert 0 < source["evidence"]["share_pct"] <= 100
    # Late heavy meal pattern: dinner at 20:00 is not late; add 3 late meals.
    for day in days[:3]:
        meals.append(
            _meal_fact(day, hour=22, meal_type="snack", kcal=800, protein=10, fat=30, carbs=90,
                       dish="Пицца", dish_key="пицца")
        )
    late = _by_key(_detect(meals, daily_stats))
    assert "late_heavy_meal" in late
    assert late["late_heavy_meal"]["evidence"]["occurrences"] == 3


def test_insufficient_history_returns_no_patterns():
    window_start, window_end, daily_stats, meals = _base_window()
    # Only 3 meals on one day in the window: no pattern reaches its threshold
    window_end = TODAY - timedelta(days=1)
    tiny_stats = {window_end: _day_bucket(meals=3, calories=1200)}
    assert _detect(meals[:3], tiny_stats, logged_days_count=1) == []
    # No meals at all
    assert _detect([], {}, logged_days_count=0) == []


def test_fallback_texts_are_safe_and_contain_no_forbidden_phrases():
    window_start, window_end, daily_stats, meals = _base_window()
    days = [window_end - timedelta(days=offset) for offset in range(6)]
    for day in days:
        meals = [m for m in meals if not (m["day"] == day and m["meal_type"] == "breakfast")]
        meals.append(
            _meal_fact(day, hour=9, meal_type="breakfast", kcal=430, protein=14, fat=28, carbs=35,
                       attrs={"protein_source": "processed_meat"}, dish="Бутерброд с колбасой")
        )
        daily_stats[day] = _day_bucket(fat=85, protein=110)
    candidates = _detect(meals, daily_stats)
    for candidate in candidates:
        text, swap = fallback_insight_text(candidate)
        assert text, candidate["pattern_key"]
        combined = f"{text} {swap or ''}".casefold()
        for phrase in FORBIDDEN_PHRASES:
            assert phrase not in combined
        assert "😀" not in combined
        # Praise / corrective text never praises undereating
        assert "дефицит" not in combined or candidate["kind"] == "corrective" or "цел" in combined


def test_validate_insight_result_blocks_invented_numbers_and_forbidden_phrases():
    candidate = {
        "pattern_key": "breakfast_processed_meat",
        "kind": "corrective",
        "evidence": {
            "occurrences": 6, "days": 6, "window_days": 14, "avg_fat_g": 28,
            "avg_calories": 430, "over_days": 5, "evaluated_days": 5,
            "total_breakfasts_days": 8, "dish_name": "Бутерброд",
            "swap": {"label": "индейка", "delta_calories": -150, "delta_fat_g": -20},
        },
    }
    allowed = food_insights._allowed_numbers_for_candidate(candidate)
    ok = validate_insight_result(
        {"text": "За 14 дней такой завтрак был в 6 днях из 8: в среднем 28 г жиров и 430 ккал. "
                 "В 5 из 5 дней жиры вышли за норму.",
         "swap_text": "Хочешь, заменим на индейку: примерно -150 ккал и -20 г жира?"},
        allowed,
    )
    assert ok["text"].startswith("За 14 дней")
    assert "индейку" in ok["swap_text"]

    with pytest.raises(ValueError):
        validate_insight_result({"text": "Ты съедаешь лишние 900 ккал в день."}, allowed)
    with pytest.raises(ValueError):
        validate_insight_result({"text": "Ты ленишься завтракать нормально."}, allowed)
    # A model answer cut off mid-word/without terminal punctuation is rejected
    # so the cascade tries another model instead of showing a broken phrase.
    with pytest.raises(ValueError):
        validate_insight_result(
            {"text": "За 14 дней было 6 завтраков с колбасой, такими как овощи или зла"},
            allowed,
        )
    with pytest.raises(ValueError):
        validate_insight_result(
            {"text": "За 14 дней было 6 завтраков с колбасой.", "swap_text": "Хочешь, заменим на индейку и"},
            allowed,
        )
    with pytest.raises(ValueError):
        validate_insight_result({"text": ""}, allowed)
    with pytest.raises(ValueError):
        validate_insight_result("not json", allowed)


def _candidate(key="breakfast_processed_meat", kind="corrective", impact=30.0):
    return {"pattern_key": key, "kind": kind, "impact": impact, "evidence": {"window_days": 14}}


def _insight(pattern_key="breakfast_processed_meat", kind="corrective", status="shown",
             age_days=1.0, resolved_days_ago=None, cooldown_days=None, shown_count=1):
    created = NOW - timedelta(days=age_days)
    return NutritionHabitInsight(
        id=1,
        user_id=1,
        pattern_key=pattern_key,
        kind=kind,
        status=status,
        created_at=created,
        resolved_at=(NOW - timedelta(days=resolved_days_ago)) if resolved_days_ago is not None else None,
        cooldown_until=(NOW + timedelta(days=cooldown_days)) if cooldown_days is not None else None,
        shown_count=shown_count,
    )


def test_select_candidate_respects_cooldowns_and_limits():
    candidates = [
        _candidate("breakfast_processed_meat", "corrective", 30.0),
        _candidate("dinner_lean_protein_veg", "positive", 15.0),
    ]
    # No history -> best corrective wins
    chosen = select_candidate(candidates, [], NOW)
    assert chosen["pattern_key"] == "breakfast_processed_meat"

    # One insight already created today blocks everything else today
    today_insight = _insight("logging_streak", "positive", status="shown", age_days=0.1)
    assert select_candidate(candidates, [today_insight], NOW) is None

    # Corrective shown 3 days ago blocks correctives; a positive may be chosen
    recent_corrective = _insight("deep_fried_frequent", "corrective", status="acted", age_days=3.0, resolved_days_ago=3.0)
    chosen = select_candidate(candidates, [recent_corrective], NOW)
    assert chosen["pattern_key"] == "dinner_lean_protein_veg"

    # ...and two positives in a week block positives too
    positives = [
        _insight("fiber_breakfast", "positive", status="dismissed", age_days=2.0, resolved_days_ago=2.0),
        _insight("protein_target_days", "positive", status="acted", age_days=4.0, resolved_days_ago=4.0),
    ]
    assert select_candidate(candidates, [recent_corrective, *positives], NOW) is None

    # Same pattern still under 14-day cooldown after resolution -> blocked
    same_pattern = _insight("breakfast_processed_meat", "corrective", status="snoozed", age_days=5.0, resolved_days_ago=1.0, cooldown_days=10)
    chosen = select_candidate([_candidate("breakfast_processed_meat", "corrective", 30.0)], [same_pattern], NOW)
    assert chosen is None

    # Dismissed cooldown (90 days) still blocks after snooze window would have passed
    dismissed = _insight("breakfast_processed_meat", "corrective", status="dismissed", age_days=20.0, resolved_days_ago=20.0)
    assert select_candidate([_candidate("breakfast_processed_meat", "corrective", 30.0)], [dismissed], NOW) is None
    old_dismissed = _insight("breakfast_processed_meat", "corrective", status="dismissed", age_days=100.0, resolved_days_ago=100.0)
    assert select_candidate([_candidate("breakfast_processed_meat", "corrective", 30.0)], [old_dismissed], NOW) is not None

    # Active insight of another pattern does not block selection by itself
    active_other = _insight("low_protein_dinner", "corrective", status="shown", age_days=2.0)
    assert select_candidate([_candidate("logging_streak", "positive", 9.0)], [active_other], NOW) is not None


def test_estimate_next_insight_date_accounts_for_daily_and_weekly_caps():
    # An answered insight created today blocks a new one until the next UTC day.
    answered_today = _insight("logging_streak", "positive", status="acted", age_days=0.1, resolved_days_ago=0.05)
    assert estimate_next_insight_date([answered_today], now=NOW, tz_offset_minutes=0) == date(2026, 12, 28)
    # ...and an active insight means nothing is scheduled at all.
    active = _insight("logging_streak", "positive", status="shown", age_days=0.1)
    assert estimate_next_insight_date([active], now=NOW, tz_offset_minutes=0) is None
    # Only a corrective cooldown is active: a positive may arrive right away.
    older_corrective = _insight("deep_fried_frequent", "corrective", status="acted", age_days=3.0, resolved_days_ago=3.0)
    assert estimate_next_insight_date([older_corrective], now=NOW, tz_offset_minutes=0) == NOW.date()
    # Both kinds capped: the earliest is when the positive cap frees (3 days).
    positives = [
        _insight("fiber_breakfast", "positive", status="dismissed", age_days=2.0, resolved_days_ago=2.0),
        _insight("protein_target_days", "positive", status="acted", age_days=4.0, resolved_days_ago=4.0),
    ]
    assert estimate_next_insight_date(
        [older_corrective, *positives], now=NOW, tz_offset_minutes=0
    ) == date(2026, 12, 30)


def test_latest_resolved_insight_prefers_the_most_recently_answered():
    newest = _insight("fiber_breakfast", "positive", status="acted", age_days=3.0, resolved_days_ago=0.5)
    newest.id = 2
    older = _insight("deep_fried_frequent", "corrective", status="snoozed", age_days=2.0, resolved_days_ago=1.5)
    older.id = 3
    active = _insight("logging_streak", "positive", status="shown", age_days=0.1)
    assert latest_resolved_insight([active, older, newest]).id == 2
    assert latest_resolved_insight([active]) is None


def _user(db_session, **kwargs):
    user = User(
        email=f"test_insight_{uuid.uuid4().hex[:8]}@example.com",
        hashed_password="x",
        is_active=True,
        is_verified=True,
        goal="lose",
        target_calories=2000,
        target_protein_g=120,
        target_fat_g=70,
        target_carbs_g=220,
        **kwargs,
    )
    db_session.add(user)
    return user


def _meal_row(user_id, day, hour, meal_type, calories, protein, fat, carbs, attrs, dish="Блюдо"):
    eaten = datetime(day.year, day.month, day.day, hour, 0, tzinfo=timezone.utc)
    return Meal(
        user_id=user_id,
        eaten_at=eaten,
        calories=calories,
        protein_g=protein,
        fat_g=fat,
        carbs_g=carbs,
        dish_name=dish,
        dish_key=dish.lower()[:40],
        dish_attributes_json=json.dumps({"model": attrs, "confirmed": {}}),
        tags="[]",
        status=MealStatus.COMPLETED,
    )


async def _seed_bad_breakfasts(db_session, user, days_with_pattern=6, total_days=14):
    window_end = TODAY - timedelta(days=1)
    for offset in range(total_days):
        day = window_end - timedelta(days=offset)
        if offset < days_with_pattern:
            db_session.add(
                _meal_row(
                    user.id, day, 9, "breakfast", 430, 14, 28, 35,
                    {"protein_source": "processed_meat", "hidden_fat": "mayonnaise", "processed": True},
                    dish="Бутерброд с колбасой и майонезом",
                )
            )
            db_session.add(_meal_row(user.id, day, 13, "lunch", 600, 35, 25, 55,
                                     {"protein_source": "poultry", "vegetables": True}, dish="Курица с рисом"))
            db_session.add(_meal_row(user.id, day, 19, "dinner", 650, 30, 27, 55,
                                     {"protein_source": "poultry", "vegetables": True}, dish="Ужин"))
        else:
            db_session.add(_meal_row(user.id, day, 9, "breakfast", 350, 15, 8, 50,
                                     {"whole_grain": True, "protein_source": "dairy", "processed": False}, dish="Овсянка"))
            db_session.add(_meal_row(user.id, day, 13, "lunch", 600, 45, 20, 60,
                                     {"protein_source": "poultry", "vegetables": True}, dish="Курица с рисом"))
            db_session.add(_meal_row(user.id, day, 19, "dinner", 700, 50, 25, 65,
                                     {"protein_source": "poultry", "vegetables": True, "processed": False}, dish="Курица с гречкой"))
    await db_session.flush()


@pytest.mark.asyncio
async def test_insight_lifecycle_refresh_serve_react(db_session, monkeypatch):
    user = _user(db_session)
    await db_session.flush()
    await _seed_bad_breakfasts(db_session, user)
    await db_session.commit()

    async def fake_generate(candidate, _user_obj):
        evidence = candidate["evidence"]
        if candidate["kind"] == "positive":
            return (
                f"Хорошая привычка: {evidence.get('occurrences')} повторов за {evidence.get('window_days', 14)} дней.",
                None,
                "habit-insight-2026-12-26.1",
            )
        return (
            f"За 14 дней завтрак с колбасой был в {evidence['days']} днях из "
            f"{evidence.get('total_breakfasts_days', evidence['days'])}: в среднем {evidence['avg_fat_g']} г жиров.",
            "Хочешь, заменим на индейку с цельнозерновым хлебом?",
            "habit-insight-2026-12-26.1",
        )

    monkeypatch.setattr(food_insights, "generate_insight_text", fake_generate)

    insight = await refresh_user_insights(
        db_session, user.id, today=TODAY, tz_offset_minutes=0, now=NOW
    )
    assert insight is not None
    assert insight.pattern_key == "breakfast_processed_meat"
    assert insight.kind == "corrective"
    assert insight.status == "new"
    assert "6 днях" in insight.text
    assert serialize_insight(insight)["evidence"]["avg_fat_g"] == 28
    assert "_last_shown_on" not in serialize_insight(insight)["evidence"]

    # Second refresh on the same day returns the same active insight, no duplicate
    again = await refresh_user_insights(
        db_session, user.id, today=TODAY, tz_offset_minutes=0, now=NOW
    )
    assert again.id == insight.id
    rows = (
        await db_session.execute(
            select(NutritionHabitInsight).where(NutritionHabitInsight.user_id == user.id)
        )
    ).scalars().all()
    assert len(rows) == 1

    # First serving marks it shown with a 14-day cooldown
    served = await serve_active_insight(db_session, user.id, now=NOW)
    assert served is not None
    assert served.status == "shown"
    assert served.shown_count == 1
    assert served.cooldown_until is not None

    # Same-day reload does not bump shown_count
    served_again = await serve_active_insight(db_session, user.id, now=NOW + timedelta(hours=2))
    assert served_again.shown_count == 1

    # Reaction "acted" resolves it and sets a 30-day cooldown
    reacted = await react_to_insight(db_session, user.id, insight.id, "acted", now=NOW + timedelta(hours=3))
    assert reacted.status == "acted"
    assert reacted.resolved_at is not None
    with pytest.raises(ValueError):
        await react_to_insight(db_session, user.id, insight.id, "dismissed", now=NOW)
    with pytest.raises(LookupError):
        await react_to_insight(db_session, user.id + 999, insight.id, "acted", now=NOW)

    # Right after acting, the same pattern is blocked for 30 days; another
    # (e.g. a positive) insight may be produced instead.
    next_insight = await refresh_user_insights(
        db_session, user.id, today=TODAY, tz_offset_minutes=0, now=NOW + timedelta(days=1)
    )
    assert next_insight is None or next_insight.pattern_key != "breakfast_processed_meat"


@pytest.mark.asyncio
async def test_second_ignored_showing_delivers_once_then_expires(db_session, monkeypatch):
    user = _user(db_session)
    await db_session.flush()
    await _seed_bad_breakfasts(db_session, user)
    await db_session.commit()

    async def fake_generate(candidate, _user_obj):
        return "Текст инсайта про завтрак.", None, None

    monkeypatch.setattr(food_insights, "generate_insight_text", fake_generate)
    insight = await refresh_user_insights(
        db_session, user.id, today=TODAY, tz_offset_minutes=0, now=NOW
    )
    assert insight is not None
    await serve_active_insight(db_session, user.id, now=NOW)  # first show
    next_day = NOW + timedelta(days=1)
    second = await serve_active_insight(db_session, user.id, now=next_day)
    assert second is not None
    assert second.shown_count == 2
    assert second.status == "expired"
    # After expiry nothing is active, and the pattern stays blocked for 30 days
    assert await serve_active_insight(db_session, user.id, now=next_day + timedelta(hours=1)) is None
    next_insight = await refresh_user_insights(
        db_session, user.id, today=TODAY + timedelta(days=1), tz_offset_minutes=0,
        now=next_day + timedelta(days=1),
    )
    assert next_insight is None or next_insight.pattern_key != "breakfast_processed_meat"


@pytest.mark.asyncio
async def test_positive_praise_for_healthy_dinner(db_session, monkeypatch):
    user = _user(db_session)
    await db_session.flush()
    window_end = TODAY - timedelta(days=1)
    # Healthy pattern only: no corrective triggers (no fat overage, protein hit).
    for offset in range(14):
        day = window_end - timedelta(days=offset)
        db_session.add(_meal_row(user.id, day, 9, "breakfast", 350, 15, 8, 50,
                                 {"whole_grain": True, "protein_source": "dairy", "processed": False}, dish="Овсянка с ягодами"))
        db_session.add(_meal_row(user.id, day, 13, "lunch", 600, 45, 20, 60,
                                 {"protein_source": "poultry", "vegetables": True}, dish="Курица с рисом"))
        db_session.add(_meal_row(user.id, day, 19, "dinner", 620, 48, 18, 55,
                                 {"protein_source": "poultry", "vegetables": True, "processed": False},
                                 dish="Курица на пару с гречкой и салатом"))
    await db_session.commit()

    async def fake_generate(candidate, _user_obj):
        return "Отличная привычка: 14 ужинов с белком и овощами.", "", None

    monkeypatch.setattr(food_insights, "generate_insight_text", fake_generate)
    insight = await refresh_user_insights(
        db_session, user.id, today=TODAY, tz_offset_minutes=0, now=NOW
    )
    assert insight is not None
    assert insight.kind == "positive"
    assert insight.pattern_key in {"dinner_lean_protein_veg", "protein_target_days", "fiber_breakfast", "whole_foods_week", "logging_streak"}
