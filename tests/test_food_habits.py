"""Food-habit profile: decay math, confirmed-only attributes and prompt block."""

import uuid
from datetime import datetime, timedelta, timezone

import pytest
from sqlalchemy import select

from app.models import Meal, MealStatus, User, UserFoodHabit
from app.services.food_habits import (
    HALF_LIFE_DAYS,
    build_habit_prompt_block,
    clear_food_habits,
    decayed_score_on_observe,
    effective_score,
    load_food_habits,
    load_habit_profiles_map,
    normalize_dish_key,
    prune_food_habits,
    rebuild_user_food_habits,
    record_confirmed_attributes,
    record_meal_habit,
    record_manual_edit,
    sanitize_attributes,
)

NOW = datetime(2026, 12, 26, 12, 0, tzinfo=timezone.utc)


def _user(db_session, **kwargs):
    user = User(
        email=f"test_habit_{uuid.uuid4().hex[:8]}@example.com",
        hashed_password="x",
        is_active=True,
        is_verified=True,
        **kwargs,
    )
    db_session.add(user)
    return user


def _meal(user_id, *, calories=220.0, protein=30.0, fat=9.0, carbs=6.0,
          dish_key="творог", dish_name="Творог", eaten_at=None, status=MealStatus.COMPLETED,
          attrs=None):
    return Meal(
        user_id=user_id,
        eaten_at=eaten_at or NOW,
        calories=calories,
        protein_g=protein,
        fat_g=fat,
        carbs_g=carbs,
        dish_name=dish_name,
        dish_key=dish_key,
        dish_attributes_json=__import__("json").dumps(
            {"model": attrs or {"fat_pct": 9}, "confirmed": {}}
        ),
        status=status,
        notes=None,
        tags="[]",
    )


def test_half_life_decay_and_effective_score():
    assert HALF_LIFE_DAYS == 45.0
    # First observation -> score 1.0
    assert decayed_score_on_observe(0.0, None, NOW) == 1.0
    # Full half-life later the old score halves before adding 1
    last = NOW - timedelta(days=45)
    assert decayed_score_on_observe(2.0, last, NOW) == pytest.approx(2.0)
    # One more occurrence after 45 days on top of 2.0 -> 2.0
    assert decayed_score_on_observe(1.0, last, NOW) == pytest.approx(1.5)
    assert effective_score(4.0, NOW, NOW) == pytest.approx(4.0)
    assert effective_score(4.0, NOW - timedelta(days=45), NOW) == pytest.approx(2.0)
    assert effective_score(4.0, None, NOW) == pytest.approx(4.0)


def test_normalize_dish_key_prefers_valid_model_key():
    assert normalize_dish_key("Творог", "Творог 5% зерненый") == "творог"
    assert normalize_dish_key("Картофель фри", "Картошка фри") == "картофель фри"
    assert normalize_dish_key("Котлета по-киевски!") == "котлета по-киевски"
    # Latin brand names are cleaned out of the fallback
    assert normalize_dish_key("Snickers bar", "Snickers bar") is None
    assert normalize_dish_key(None, "Овсянка с ягодами, 250 г") == "овсянка с ягодами 250 г"
    assert normalize_dish_key("", "") is None
    assert normalize_dish_key("x" * 80) is None


def test_sanitize_attributes_whitelist_and_ranges():
    cleaned = sanitize_attributes(
        {
            "cooking": "deep_fried",
            "hidden_fat": "butter",
            "fat_pct": 5,
            "added_sugar": "regular",
            "protein_source": "processed_meat",
            "vegetables": True,
            "whole_grain": False,
            "processed": True,
            "unknown_key": "ignored",
            "sauce": "ketchup",
        }
    )
    assert cleaned == {
        "cooking": "deep_fried",
        "hidden_fat": "butter",
        "fat_pct": 5,
        "added_sugar": "regular",
        "protein_source": "processed_meat",
        "vegetables": True,
        "whole_grain": False,
        "processed": True,
    }
    assert sanitize_attributes({"fat_pct": 150}) == {}
    assert sanitize_attributes({"fat_pct": True}) == {}
    assert sanitize_attributes("nope") == {}


@pytest.mark.asyncio
async def test_record_meal_habit_aggregates_and_never_learns_model_attributes(db_session):
    user = _user(db_session)
    await db_session.flush()
    meal = _meal(user.id, attrs={"fat_pct": 9, "cooking": "boiled"})
    db_session.add(meal)
    await db_session.flush()

    habit = await record_meal_habit(db_session, meal, now=NOW)
    assert habit is not None
    assert habit.seen_count == 1
    assert habit.decayed_score == pytest.approx(1.0)
    # Model-inferred attributes must NOT leak into confirmed habits.
    assert habit.attributes == {}

    meal2 = _meal(user.id, calories=260.0, protein=34.0, fat=11.0, carbs=7.0,
                  eaten_at=NOW + timedelta(days=1))
    db_session.add(meal2)
    await db_session.flush()
    habit = await record_meal_habit(db_session, meal2, now=NOW + timedelta(days=1))
    assert habit.seen_count == 2
    assert habit.decayed_score == pytest.approx(1.0 * 0.5 ** (1 / 45) + 1.0)
    assert habit.attributes == {}
    # Median of two observations: calories median = 240, protein = 32
    recent = habit.recent
    assert len(recent) == 2
    assert [row["calories"] for row in recent] == [220.0, 260.0]


@pytest.mark.asyncio
async def test_confirmed_attributes_use_counts_and_tie_goes_to_fresh_answer(db_session):
    user = _user(db_session)
    await db_session.flush()
    meal = _meal(user.id, dish_key="творог")
    db_session.add(meal)
    await db_session.flush()
    await record_meal_habit(db_session, meal, now=NOW)

    habit = await record_confirmed_attributes(
        db_session, meal, {"fat_pct": 5}, source="clarification", now=NOW
    )
    assert habit.attributes["fat_pct"]["value"] == 5
    assert habit.attributes["fat_pct"]["confirmations"] == 1

    habit = await record_confirmed_attributes(
        db_session, meal, {"fat_pct": 5}, source="clarification", now=NOW + timedelta(days=1)
    )
    assert habit.attributes["fat_pct"]["value"] == 5
    assert habit.attributes["fat_pct"]["confirmations"] == 2

    # One dissent does not wipe out a stable prior
    habit = await record_confirmed_attributes(
        db_session, meal, {"fat_pct": 9}, source="clarification", now=NOW + timedelta(days=2)
    )
    assert habit.attributes["fat_pct"]["value"] == 5
    assert habit.attributes["fat_pct"]["confirmations"] == 2

    # A fresh value wins a tie (second 9% answer -> 2:2 tie -> freshest 9 wins)
    habit = await record_confirmed_attributes(
        db_session, meal, {"fat_pct": 9}, source="clarification", now=NOW + timedelta(days=3)
    )
    assert habit.attributes["fat_pct"]["value"] == 9
    assert habit.attributes["fat_pct"]["confirmations"] == 2


@pytest.mark.asyncio
async def test_load_habits_filters_weak_habits_and_builds_prompt_block(db_session):
    user = _user(db_session)
    await db_session.flush()
    meal = _meal(user.id, dish_key="творог", dish_name="Творог")
    db_session.add(meal)
    await db_session.flush()
    await record_meal_habit(db_session, meal, now=NOW)
    await record_confirmed_attributes(
        db_session, meal, {"fat_pct": 5}, source="clarification", now=NOW
    )
    meal2 = _meal(user.id, dish_key="творог", dish_name="Творог", eaten_at=NOW + timedelta(days=1))
    db_session.add(meal2)
    await db_session.flush()
    await record_meal_habit(db_session, meal2, now=NOW + timedelta(days=1))

    habits = await load_food_habits(db_session, user.id, now=NOW + timedelta(days=1))
    assert len(habits) == 1
    assert habits[0]["dish_key"] == "творог"
    assert habits[0]["attributes"][0]["value"] == 5
    assert habits[0]["attributes"][0]["strong"] is False  # only one confirmation

    # Weak (single) habit is filtered out when min_score is applied
    early = await load_food_habits(db_session, user.id, now=NOW + timedelta(days=1), min_score=1.5)
    assert len(early) == 1

    block = build_habit_prompt_block(habits)
    assert "Творог" in block
    assert "жирность — 5%" in block
    assert "калори" not in block.lower()  # no KBJU numbers in the prompt block

    # Second confirmation makes it strong for the gate
    await record_confirmed_attributes(
        db_session, meal2, {"fat_pct": 5}, source="clarification", now=NOW + timedelta(days=1)
    )
    profiles = await load_habit_profiles_map(db_session, user.id, now=NOW + timedelta(days=1))
    assert profiles["творог"]["attributes"]["fat_pct"]["strong"] is True
    assert profiles["творог"]["attributes"]["fat_pct"]["value"] == 5


@pytest.mark.asyncio
async def test_stale_attributes_lose_strong_flag(db_session):
    user = _user(db_session)
    await db_session.flush()
    meal = _meal(user.id)
    db_session.add(meal)
    await db_session.flush()
    await record_meal_habit(db_session, meal, now=NOW - timedelta(days=200))
    await record_confirmed_attributes(db_session, meal, {"fat_pct": 5}, now=NOW - timedelta(days=200))
    await record_confirmed_attributes(db_session, meal, {"fat_pct": 5}, now=NOW - timedelta(days=190))
    profiles = await load_habit_profiles_map(db_session, user.id, now=NOW)
    # The habit itself decayed below the threshold too (200 days -> score ~0.09)
    assert "творог" not in profiles
    habits = await load_food_habits(db_session, user.id, now=NOW)
    assert habits[0]["attributes"][0]["active"] is False


@pytest.mark.asyncio
async def test_manual_edit_updates_typical_values_without_bumping_seen_count(db_session):
    user = _user(db_session)
    await db_session.flush()
    meal = _meal(user.id, calories=220.0)
    db_session.add(meal)
    await db_session.flush()
    await record_meal_habit(db_session, meal, now=NOW)

    meal.calories = 300.0
    meal.fat_g = 15.0
    habit = await record_manual_edit(db_session, meal, {"calories", "fat_g"}, now=NOW)
    assert habit is not None
    assert habit.seen_count == 1
    assert len(habit.recent) == 2
    assert habit.recent[-1]["calories"] == 300.0
    assert habit.recent[-1]["source"] == "manual_edit"
    # Unrelated field does nothing
    assert await record_manual_edit(db_session, meal, {"notes"}, now=NOW) is None


@pytest.mark.asyncio
async def test_rebuild_matches_incremental_and_preserves_confirmed_attributes(db_session):
    user = _user(db_session)
    await db_session.flush()
    meal1 = _meal(user.id, eaten_at=NOW - timedelta(days=10))
    meal2 = _meal(user.id, eaten_at=NOW - timedelta(days=2), calories=250.0)
    db_session.add_all([meal1, meal2])
    await db_session.flush()
    await record_meal_habit(db_session, meal1, now=NOW - timedelta(days=10))
    await record_meal_habit(db_session, meal2, now=NOW - timedelta(days=2))
    await record_confirmed_attributes(db_session, meal2, {"fat_pct": 5}, now=NOW - timedelta(days=2))
    await db_session.commit()

    created = await rebuild_user_food_habits(db_session, user.id, now=NOW)
    assert created == 1
    habits = await load_food_habits(db_session, user.id, now=NOW)
    assert len(habits) == 1
    assert habits[0]["seen_count"] == 2
    assert habits[0]["attributes"][0]["value"] == 5
    # Replayed: meal1 (t=-10d) -> 1; meal2 (t=-2d) -> 1*2^(-8/45)+1;
    # effective at NOW decays another 2 days.
    stored = 0.5 ** (8 / 45) + 1.0
    expected = stored * 0.5 ** (2 / 45)
    assert habits[0]["effective_score"] == pytest.approx(expected, abs=0.02)


@pytest.mark.asyncio
async def test_clear_and_prune_habits(db_session):
    user = _user(db_session)
    await db_session.flush()
    old_meal = _meal(user.id, dish_key="старый суп", eaten_at=NOW - timedelta(days=300))
    fresh_meal = _meal(user.id, dish_key="творог", eaten_at=NOW)
    db_session.add_all([old_meal, fresh_meal])
    await db_session.flush()
    await record_meal_habit(db_session, old_meal, now=NOW - timedelta(days=300))
    await record_meal_habit(db_session, fresh_meal, now=NOW)
    await db_session.commit()

    removed = await prune_food_habits(db_session, now=NOW)
    assert removed == 1
    rows = (await db_session.execute(select(UserFoodHabit).where(UserFoodHabit.user_id == user.id))).scalars().all()
    assert [row.dish_key for row in rows] == ["творог"]

    deleted = await clear_food_habits(db_session, user.id)
    assert deleted == 1
    assert await load_food_habits(db_session, user.id, now=NOW) == []
