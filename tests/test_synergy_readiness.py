"""Unit tests for the deterministic Synergy readiness gate."""

from datetime import date, datetime, timedelta, timezone
from types import SimpleNamespace

import pytest

from app.models import MealStatus, WorkoutSessionStatus
from app.services.nutrition import local_day_of, utcnow
from app.services.synergy_readiness import (
    MIN_MEALS_PER_DAY,
    PeriodWindow,
    ReadinessBlock,
    build_locked_hint,
    build_period_window,
    completed_working_sets,
    compute_synergy_readiness,
    evaluate_workout_session,
    group_valid_meals_by_day,
    is_valid_meal,
    last_completed_week_end,
    next_report_date,
    nutrition_distribution_ok,
    summarise_nutrition_days,
    training_distribution_ok,
    valid_nutrition_days,
    validate_workouts,
)


def _day_set(start: date, end: date):
    days = []
    current = start
    while current <= end:
        days.append(current)
        current += timedelta(days=1)
    return days


def _meal(day: date, calories=500.0, status=MealStatus.COMPLETED, photo="p.webp"):
    return SimpleNamespace(
        status=status,
        calories=calories,
        photo_path=photo,
        eaten_at=datetime(day.year, day.month, day.day, 12, tzinfo=timezone.utc),
    )


def _set(reps=10, completed=True, duration=None, distance=None, set_type="normal"):
    return SimpleNamespace(
        is_completed=completed,
        reps=reps,
        weight_kg=50.0,
        rpe=7.0,
        duration_seconds=duration,
        distance_m=distance,
        set_type=set_type,
    )


def _exercise(exercise_type="weight_reps", sets=None, equipment=None):
    return SimpleNamespace(
        name="Упражнение",
        exercise_type=exercise_type,
        equipment=equipment,
        sets=sets if sets is not None else [_set() for _ in range(2)],
    )


def _session(day: date, hour=10, *, status=WorkoutSessionStatus.COMPLETED, duration=3600,
             exercises=None, name="Тренировка", template_id=None, sid=1):
    return SimpleNamespace(
        id=sid,
        name=name,
        template_id=template_id,
        status=status,
        duration_seconds=duration,
        started_at=datetime(day.year, day.month, day.day, hour, tzinfo=timezone.utc),
        exercises=exercises if exercises is not None else [_exercise() for _ in range(3)],
    )


def _weight(day: date, weight=80.0, direction=None, source="manual", mid=1):
    return SimpleNamespace(
        id=mid,
        measured_on=day,
        measured_at=datetime(day.year, day.month, day.day, 8, tzinfo=timezone.utc),
        weight_kg=weight,
        direction=direction,
        is_approximate=direction is not None,
        source=source,
    )


def _user(today: date):
    return SimpleNamespace(
        id=7,
        goal="maintain",
        activity_level="moderate",
        weight_kg=80.0,
        height_cm=180.0,
        age=30,
        gender="male",
        target_weight_kg=78.0,
        target_calories=2500,
        target_protein_g=150.0,
        last_seen_at=datetime(today.year, today.month, today.day, 9, tzinfo=timezone.utc),
        ai_persona="kind",
        ai_persona_custom_text=None,
        ai_address_style=None,
        ai_response_length=None,
        ai_humor_enabled=None,
        full_name=None,
    )


class _Result:
    def __init__(self, rows=None):
        self._rows = rows or []

    def scalars(self):
        return self

    def all(self):
        return self._rows


class _Session:
    def __init__(self, events, meals, workouts, measurements, reports=None):
        self._results = [
            _Result(events),
            _Result(meals),
            _Result(workouts),
            _Result(measurements),
            _Result(reports or []),
        ]

    async def execute(self, statement):
        return self._results.pop(0)


def _ready_fixture(on_date: date):
    start = on_date - timedelta(days=6)
    days = _day_set(start, on_date)
    meals = []
    for day in days:
        for _ in range(MIN_MEALS_PER_DAY):
            meals.append(_meal(day))
    workouts = [
        _session(days[0], hour=9, name="A", sid=1),
        _session(days[3], hour=9, name="B", sid=2),
        _session(days[6], hour=9, name="C", sid=3),
    ]
    measurements = [
        _weight(days[0], 80.0, mid=1),
        _weight(days[3], 79.5, mid=2),
        _weight(days[6], 79.0, mid=3),
    ]
    return _Session([], meals, workouts, measurements), days


def test_period_window_defaults_and_custom_validation():
    # Monday 14 Dec 2026: the last completed calendar week is Mon 7 - Sun 13.
    window = build_period_window(now=datetime(2026, 12, 14, 12, tzinfo=timezone.utc))
    assert window.days == 7
    assert window.end_date == date(2026, 12, 13)
    assert window.start_date == date(2026, 12, 7)
    assert window.dates()[-1] == window.end_date
    assert last_completed_week_end(date(2026, 12, 14)) == date(2026, 12, 13)
    assert last_completed_week_end(date(2026, 12, 20)) == date(2026, 12, 13)
    assert last_completed_week_end(date(2026, 12, 24)) == date(2026, 12, 20)
    assert next_report_date(date(2026, 12, 24)) == date(2026, 12, 28)

    # Mid-week: the report window stays the previous Mon-Sun, not a rolling 7.
    midweek = build_period_window(now=datetime(2026, 12, 24, 12, tzinfo=timezone.utc))
    assert midweek.start_date == date(2026, 12, 14)
    assert midweek.end_date == date(2026, 12, 20)
    assert midweek.days == 7

    custom = build_period_window(
        start_date=date(2026, 12, 1),
        end_date=date(2026, 12, 14),
        now=datetime(2026, 12, 14, 12, tzinfo=timezone.utc),
    )
    assert custom.days == 14
    with pytest.raises(ValueError):
        build_period_window(period_days=5)
    with pytest.raises(ValueError):
        build_period_window(
            start_date=date(2026, 12, 14),
            end_date=date(2026, 12, 15),
            now=datetime(2026, 12, 14, 12, tzinfo=timezone.utc),
        )
    with pytest.raises(ValueError):
        build_period_window(
            start_date=date(2026, 1, 1),
            end_date=date(2026, 5, 1),
            now=datetime(2026, 5, 1, 12, tzinfo=timezone.utc),
        )


def test_summarise_nutrition_days_uses_full_days_and_falls_back_to_partial():
    day1, day2, day3, day4 = (date(2026, 12, day) for day in (1, 2, 3, 4))
    grouped = {
        day1: [_meal(day1, 500.0), _meal(day1, 550.0), _meal(day1, 450.0)],
        day2: [_meal(day2, 600.0), _meal(day2, 600.0), _meal(day2, 600.0)],
        day3: [_meal(day3, 300.0)],
    }
    summary = summarise_nutrition_days(grouped, effective_days=4)

    assert summary.valid_days == {day1, day2}
    assert summary.days_with_meals == 3
    assert summary.total_calories == pytest.approx(3600.0)
    assert summary.avg_period_calories == pytest.approx(900.0)
    assert summary.avg_logged_calories == pytest.approx(1200.0)
    assert summary.avg_valid_day_calories == pytest.approx(1650.0)
    assert summary.avg_daily_calories == pytest.approx(1650.0)
    assert summary.avg_daily_denominator == 2
    assert summary.coverage == pytest.approx(0.5)
    assert len(summary.basis_meals) == 6
    assert sum(meal.calories for meal in summary.basis_meals) == pytest.approx(3300.0)

    # No fully logged day yet: averages fall back to logged days, while the
    # valid-day basis stays zero for adaptive TDEE / mismatch.
    partial_only = summarise_nutrition_days(
        {
            day1: [_meal(day1, 600.0)],
            day2: [_meal(day2, 500.0), _meal(day2, 400.0)],
        },
        effective_days=4,
    )
    assert partial_only.valid_days == set()
    assert partial_only.avg_valid_day_calories == 0.0
    assert partial_only.avg_period_calories == pytest.approx(375.0)
    assert partial_only.avg_logged_calories == pytest.approx(750.0)
    assert partial_only.avg_daily_calories == pytest.approx(750.0)
    assert partial_only.avg_daily_denominator == 2
    assert partial_only.coverage == 0.0
    assert len(partial_only.basis_meals) == 3

    empty = summarise_nutrition_days({}, effective_days=7)
    assert empty.avg_daily_calories == 0.0
    assert empty.avg_valid_day_calories == 0.0
    assert empty.avg_daily_denominator == 0
    assert empty.basis_meals == []
    assert empty.coverage == 0.0


def test_completed_working_sets_and_evaluate_exclude_warmups():
    day = date(2026, 12, 14)
    exercise = _exercise(sets=[
        _set(set_type="warmup"),
        _set(),
        _set(),
        _set(set_type="warmup"),
        _set(),
        _set(),
        _set(),
    ])
    assert len(completed_working_sets(exercise)) == 5

    # 3 exercises and 7 completed sets, but two of them are warmups -> only 5
    # working sets, which is below the 6-set minimum.
    session = _session(day, duration=1200, exercises=[
        exercise, _exercise(sets=[]), _exercise(sets=[]),
    ])
    assert not evaluate_workout_session(session)

    # A sixth working set makes the same session valid; the warmup still does
    # not count.
    exercise_ok = _exercise(sets=[
        _set(set_type="warmup"),
        _set(),
        _set(),
        _set(),
        _set(),
        _set(),
        _set(),
    ])
    assert len(completed_working_sets(exercise_ok)) == 6
    session_ok = _session(day, duration=1200, exercises=[
        exercise_ok, _exercise(sets=[]), _exercise(sets=[]),
    ])
    assert evaluate_workout_session(session_ok)


def test_locked_hint_caps_bonus_counts_and_adds_first_reason():
    blocks = [
        ReadinessBlock(
            "nutrition", "Питание", 1, 5, "дней", False,
            "Нужно ещё 4 дня с 3+ приёмами",
        ),
        ReadinessBlock(
            "training", "Тренировки", 0, 2, "сессий", False,
            "Нужно ещё 2 валидные тренировки",
        ),
        ReadinessBlock("weight", "Вес", 4, 2, "взвешиваний", True, ""),
    ]
    hint = build_locked_hint("locked", blocks, no_data=False, excluded_blocks=set())

    assert "Питание: 1 из 5 дней." in hint
    assert "Тренировки: 0 из 2." in hint
    assert "Вес: 2 из 2." in hint
    assert "4 из 2" not in hint
    assert hint.endswith("Нужно ещё 4 дня с 3+ приёмами.")


def test_valid_meal_and_valid_day_require_three_meals():
    day = date(2026, 12, 14)
    window = PeriodWindow(day - timedelta(days=6), day, 7, 0)
    assert is_valid_meal(_meal(day, 500))
    assert not is_valid_meal(_meal(day, 0))
    assert not is_valid_meal(_meal(day, 5000))
    assert not is_valid_meal(_meal(day, 500, photo=None))
    assert not is_valid_meal(_meal(day, 500, status=MealStatus.FAILED))

    two = [_meal(day), _meal(day)]
    three = [_meal(day), _meal(day), _meal(day)]
    failed_third = [_meal(day), _meal(day), _meal(day, status=MealStatus.FAILED)]
    assert valid_nutrition_days(group_valid_meals_by_day(two, window, {day})) == set()
    assert valid_nutrition_days(group_valid_meals_by_day(three, window, {day})) == {day}
    assert valid_nutrition_days(group_valid_meals_by_day(failed_third, window, {day})) == set()


def test_meal_day_grouping_uses_local_timezone():
    window = PeriodWindow(date(2026, 12, 8), date(2026, 12, 14), 7, -180)
    # 22:00 UTC is 01:00 next day at UTC+3.
    meal = _meal(date(2026, 12, 10))
    meal.eaten_at = datetime(2026, 12, 10, 22, 0, tzinfo=timezone.utc)
    grouped = group_valid_meals_by_day([meal], window, {date(2026, 12, 11)})
    assert list(grouped) == [date(2026, 12, 11)]


def test_workout_validity_strength_and_cardio_rules():
    day = date(2026, 12, 14)
    strong = _session(day, duration=600)
    assert evaluate_workout_session(strong)
    assert not evaluate_workout_session(_session(day, duration=599))
    weak_exercises = _session(day, duration=1200, exercises=[_exercise(), _exercise()])
    assert not evaluate_workout_session(weak_exercises)
    incomplete_sets = _session(day, duration=1200, exercises=[
        _exercise(sets=[_set(completed=False) for _ in range(6)])
    ])
    assert not evaluate_workout_session(incomplete_sets)

    cardio_ok = _session(day, duration=600, exercises=[
        _exercise("duration_only", equipment="treadmill", sets=[_set(reps=None, duration=600)])
    ])
    assert evaluate_workout_session(cardio_ok)
    cardio_short = _session(day, duration=599, exercises=[
        _exercise("duration_only", equipment="treadmill", sets=[_set(reps=None, duration=599)])
    ])
    assert not evaluate_workout_session(cardio_short)
    # A plank session is not cardio: no reps => invalid strength session.
    planks_only = _session(day, duration=600, exercises=[
        _exercise("duration_only", equipment="bodyweight", sets=[_set(reps=None, duration=600)])
    ])
    assert not evaluate_workout_session(planks_only)
    mixed = _session(day, duration=600, exercises=[
        _exercise("duration_only", equipment="treadmill", sets=[_set(reps=None, duration=600)]),
        _exercise("weight_reps"),
        _exercise("weight_reps", sets=[_set() for _ in range(3)]),
    ])
    # Compact 3-exercise mixed session with 6 completed sets is valid now.
    assert evaluate_workout_session(mixed)


def test_workout_dedupe_and_two_per_day_cap():
    day = date(2026, 12, 14)
    window = PeriodWindow(day - timedelta(days=6), day, 7, 0)
    a = _session(day, hour=9, name="Push", sid=1)
    b = _session(day, hour=9, name=" push ", sid=2)
    c = _session(day, hour=9, name="Pull", sid=3)
    d = _session(day, hour=12, name="Legs", sid=4)
    result = validate_workouts([a, b, c, d], window)
    assert result.total_workouts == 4
    assert result.duplicate_workouts is True
    assert len(result.valid_sessions) == 2

    template_dup = _session(day, hour=15, name="Other", template_id=5, sid=5)
    template_dup2 = _session(day, hour=15, name="Other2", template_id=5, sid=6)
    result2 = validate_workouts([template_dup, template_dup2], window)
    assert result2.duplicate_workouts is True
    assert len(result2.valid_sessions) == 1


def test_training_distribution_rejects_clustering_in_14_days():
    end = date(2026, 12, 14)
    start = end - timedelta(days=13)
    days = _day_set(start, end)
    window = PeriodWindow(start, end, 14, 0)
    clustered = []
    for index, day in enumerate(days[-3:]):
        clustered.append(_session(day, hour=9, name=f"A{index}", sid=index * 3 + 1))
        clustered.append(_session(day, hour=15, name=f"B{index}", sid=index * 3 + 2))
        clustered.append(_session(day, hour=19, name=f"C{index}", sid=index * 3 + 3))
    validation = validate_workouts(clustered, window)
    assert len(validation.valid_sessions) == 6
    assert training_distribution_ok(validation.valid_sessions, window) is False


def test_nutrition_distribution_limits_missed_days():
    days = _day_set(date(2026, 12, 1), date(2026, 12, 14))
    valid = set(days) - {days[2], days[3], days[4]}
    assert nutrition_distribution_ok(days, valid) is False
    valid2 = set(days) - {days[2], days[3]}
    assert nutrition_distribution_ok(days, valid2) is True


@pytest.mark.asyncio
async def test_readiness_full_preliminary_and_locked_thresholds():
    today = local_day_of(utcnow(), 0)
    window = PeriodWindow(today - timedelta(days=6), today, 7, 0)
    session, days = _ready_fixture(today)
    readiness = await compute_synergy_readiness(session, _user(today), window=window)
    assert readiness.status == "ready"
    assert readiness.report_level == "full"
    assert readiness.readiness == 100
    assert all(block.valid for block in readiness.blocks)
    assert readiness.report_state == "none"
    assert readiness.report_available is True
    assert readiness.required_nutrition_days == 5
    assert readiness.required_workouts == 2
    assert readiness.required_weight_points == 2
    assert readiness.missing_nutrition_days == []
    assert readiness.next_report_at == next_report_date(today)

    def _meals_except(missing: int):
        meals = []
        for index, day in enumerate(days):
            if index < missing:
                continue
            for _ in range(3):
                meals.append(_meal(day))
        return meals

    # 6/7 and 5/7 are both full reports now (5 of 7 is the threshold).
    for missing in (1, 2):
        fixture_session, _ = _ready_fixture(today)
        fixture_session._results[1] = _Result(_meals_except(missing))
        full = await compute_synergy_readiness(
            fixture_session, _user(today), window=window
        )
        assert full.status == "ready"
        assert full.report_level == "full"
        assert full.readiness == 100
        assert len(full.missing_nutrition_days) == missing

    # 4/7 and 3/7 earn a preliminary report with capped confidence.
    for missing in (3, 4):
        fixture_session, _ = _ready_fixture(today)
        fixture_session._results[1] = _Result(_meals_except(missing))
        preliminary = await compute_synergy_readiness(
            fixture_session, _user(today), window=window
        )
        assert preliminary.status == "ready"
        assert preliminary.report_level == "preliminary"
        assert preliminary.confidence <= 70
        assert preliminary.report_available is True
        assert len(preliminary.missing_nutrition_days) == missing

    # 2/7 is below the preliminary floor -> locked.
    fixture_session, _ = _ready_fixture(today)
    fixture_session._results[1] = _Result(_meals_except(5))
    locked = await compute_synergy_readiness(
        fixture_session, _user(today), window=window
    )
    assert locked.status == "locked"
    assert locked.report_level == "none"
    assert locked.readiness <= 99
    assert "Питание: 2 из 5 дней" in locked.hint
    assert len(locked.missing_nutrition_days) == 5
    nutrition_block = next(b for b in locked.blocks if b.key == "nutrition")
    assert nutrition_block.valid is False


@pytest.mark.asyncio
async def test_pause_sick_excludes_days_and_injury_only_training():
    today = local_day_of(utcnow(), 0)
    start = today - timedelta(days=6)
    window = PeriodWindow(start, today, 7, 0)
    session, _ = _ready_fixture(today)
    session._results[0] = _Result([
        SimpleNamespace(kind="sick", start_date=start, end_date=start + timedelta(days=3))
    ])
    paused = await compute_synergy_readiness(session, _user(today), window=window)
    assert paused.status == "paused"

    # One sick day leaves 6 active days; the remaining data still reaches 100%.
    session2, _ = _ready_fixture(today)
    session2._results[0] = _Result([
        SimpleNamespace(kind="sick", start_date=start + timedelta(days=1), end_date=start + timedelta(days=1))
    ])
    one_sick = await compute_synergy_readiness(session2, _user(today), window=window)
    assert one_sick.effective_days == 6
    assert one_sick.status == "ready"

    # Injury covering the whole window excludes only training from the formula.
    session3, _ = _ready_fixture(today)
    session3._results[0] = _Result([
        SimpleNamespace(kind="injury", start_date=start, end_date=today)
    ])
    injured = await compute_synergy_readiness(session3, _user(today), window=window)
    training = next(b for b in injured.blocks if b.key == "training")
    assert training.valid is True
    assert training.current == 0 and training.required == 0
    assert injured.status == "ready"
    assert injured.readiness == 100


@pytest.mark.asyncio
async def test_readiness_stale_report_and_weight_snooze_tile():
    today = local_day_of(utcnow(), 0)
    window = PeriodWindow(today - timedelta(days=6), today, 7, 0)
    old_report = SimpleNamespace(created_at=datetime.now(timezone.utc) - timedelta(days=10))
    session, _ = _ready_fixture(today)
    session._results[4] = _Result([old_report])
    readiness = await compute_synergy_readiness(session, _user(today), window=window)
    assert readiness.status == "ready"
    assert readiness.report_state == "stale"

    session2, _ = _ready_fixture(today)
    session2._results[0] = _Result([
        SimpleNamespace(
            kind="weight_snooze",
            start_date=today,
            end_date=None,
            value_int=3,
            note="lazy",
            created_at=datetime.now(timezone.utc),
            id=1,
        )
    ])
    snoozed = await compute_synergy_readiness(session2, _user(today), window=window)
    assert snoozed.weight_tile["due"] is False
    assert snoozed.weight_tile["snoozed_until"] == today + timedelta(days=3)


@pytest.mark.asyncio
async def test_readiness_adaptive_tdee_uses_full_day_calorie_average():
    today = local_day_of(utcnow(), 0)
    start = today - timedelta(days=13)
    window = PeriodWindow(start, today, 14, 0)
    days = _day_set(start, today)
    meals = []
    # 10 fully logged days at 1800 kcal, two partial days (300 and 400 kcal)
    # and two empty days. Calendar average is ~1336, logged-day average is
    # ~1558, full-day average is 1800; adaptive TDEE must use the last one.
    for day in days[:10]:
        for _ in range(3):
            meals.append(_meal(day, 600.0))
    meals.append(_meal(days[10], 300.0))
    meals.append(_meal(days[11], 200.0))
    meals.append(_meal(days[11], 200.0))
    measurements = [
        _weight(start, 80.0, mid=1),
        _weight(today, 79.5, mid=2),
    ]
    session = _Session([], meals, [], measurements)
    readiness = await compute_synergy_readiness(session, _user(today), window=window)

    assert readiness.valid_nutrition_days == 10
    assert readiness.avg_period_calories == pytest.approx(18700.0 / 14)
    assert readiness.avg_valid_day_calories == pytest.approx(1800.0)
    assert readiness.data_quality["nutrition_coverage"] == pytest.approx(0.71)
    expected_tdee = 1800.0 - (-0.5) * 7700 / 13
    assert readiness.weight_series["adaptive_tdee"] == pytest.approx(expected_tdee, abs=0.01)


@pytest.mark.asyncio
async def test_no_data_app_active_locked_and_inactive_insufficient():
    today = local_day_of(utcnow(), 0)
    window = PeriodWindow(today - timedelta(days=6), today, 7, 0)
    session = _Session([], [], [], [])
    readiness = await compute_synergy_readiness(session, _user(today), window=window)
    assert readiness.status == "locked"
    assert readiness.data_quality["suggested_checkin"] == "unlogged_workouts"
    assert "За период нет записей" in readiness.hint
    assert "приёмы пищи с фото" in readiness.hint

    inactive_user = _user(today)
    inactive_user.last_seen_at = datetime.now(timezone.utc) - timedelta(days=60)
    session2 = _Session([], [], [], [])
    inactive = await compute_synergy_readiness(session2, inactive_user, window=window)
    assert inactive.status == "insufficient_activity"
    assert inactive.checklist[0]["action"] == "start_diary"


@pytest.mark.asyncio
async def test_consecutive_and_daily_weighings_do_not_block_ready():
    today = local_day_of(utcnow(), 0)
    window = PeriodWindow(today - timedelta(days=6), today, 7, 0)

    # The production bug: 4/3 weighings with two consecutive dates (plus a
    # later one) used to fail the spacing check even though start/end portions
    # were covered and the required count was exceeded.
    session, days = _ready_fixture(today)
    session._results[3] = _Result([
        _weight(days[0], 80.0, mid=1),
        _weight(days[1], 79.9, mid=2),
        _weight(days[2], 79.8, mid=3),
        _weight(days[6], 79.4, mid=4),
    ])
    readiness = await compute_synergy_readiness(session, _user(today), window=window)
    assert readiness.status == "ready"
    assert readiness.readiness == 100
    weight_block = next(b for b in readiness.blocks if b.key == "weight")
    assert weight_block.valid is True
    assert weight_block.current == 4
    assert weight_block.required == 2

    # Daily tracking plus the pre-period anchor on the previous calendar day
    # must also stay valid: extra points are a bonus, not a blocker.
    session2, days2 = _ready_fixture(today)
    daily = [_weight(days2[0] - timedelta(days=1), 80.5, mid=99)]
    daily.extend(
        _weight(day, 80.5 - index * 0.1, mid=index + 1)
        for index, day in enumerate(days2)
    )
    session2._results[3] = _Result(daily)
    readiness2 = await compute_synergy_readiness(session2, _user(today), window=window)
    assert readiness2.status == "ready"
    weight_block2 = next(b for b in readiness2.blocks if b.key == "weight")
    assert weight_block2.valid is True
    assert weight_block2.current >= weight_block2.required


@pytest.mark.asyncio
async def test_weighings_still_need_start_and_end_of_period():
    today = local_day_of(utcnow(), 0)
    window = PeriodWindow(today - timedelta(days=6), today, 7, 0)
    session, days = _ready_fixture(today)
    # Three points exceed the count, but all sit in the first half of the week.
    session._results[3] = _Result([
        _weight(days[0], 80.0, mid=1),
        _weight(days[1], 79.9, mid=2),
        _weight(days[2], 79.8, mid=3),
    ])
    readiness = await compute_synergy_readiness(session, _user(today), window=window)
    # Nutrition and training are full; the missing end weighing keeps the
    # report preliminary instead of blocking it completely.
    assert readiness.status == "ready"
    assert readiness.report_level == "preliminary"
    weight_block = next(b for b in readiness.blocks if b.key == "weight")
    assert weight_block.valid is False
    assert weight_block.reason == "Нужно взвешивание в начале и в конце периода"


@pytest.mark.asyncio
async def test_preliminary_thresholds_need_one_workout_and_one_weighing():
    today = local_day_of(utcnow(), 0)
    window = PeriodWindow(today - timedelta(days=6), today, 7, 0)
    days = _day_set(window.start_date, window.end_date)
    meals = [_meal(day) for day in days[:3] for _ in range(3)]
    fixture = _Session(
        [],
        meals,
        [_session(days[0], hour=9, name="A", sid=1)],
        [_weight(days[0], 80.0, mid=1)],
    )
    readiness = await compute_synergy_readiness(fixture, _user(today), window=window)
    assert readiness.status == "ready"
    assert readiness.report_level == "preliminary"
    assert readiness.valid_nutrition_days == 3
    assert readiness.valid_workouts == 1
    assert readiness.weight_points == 1

    no_workout = _Session(
        [],
        meals,
        [],
        [_weight(days[0], 80.0, mid=1)],
    )
    locked = await compute_synergy_readiness(no_workout, _user(today), window=window)
    assert locked.status == "locked"
    assert locked.report_level == "none"


@pytest.mark.asyncio
async def test_report_state_is_bound_to_the_current_calendar_week_and_allows_upgrade():
    today = local_day_of(utcnow(), 0)
    window = PeriodWindow(today - timedelta(days=6), today, 7, 0)
    now = datetime.now(timezone.utc)

    matching_prelim = SimpleNamespace(
        start_date=window.start_date,
        end_date=window.end_date,
        created_at=now,
        payload_json='{"report_level": "preliminary"}',
    )
    session, _ = _ready_fixture(today)
    session._results[4] = _Result([matching_prelim])
    upgrade = await compute_synergy_readiness(session, _user(today), window=window)
    assert upgrade.report_state == "fresh"
    assert upgrade.report_level == "full"
    assert upgrade.upgrade_available is True
    assert upgrade.report_available is True

    matching_full = SimpleNamespace(
        start_date=window.start_date,
        end_date=window.end_date,
        created_at=now,
        payload_json='{"report_level": "full"}',
    )
    session2, _ = _ready_fixture(today)
    session2._results[4] = _Result([matching_full])
    fresh = await compute_synergy_readiness(session2, _user(today), window=window)
    assert fresh.report_state == "fresh"
    assert fresh.upgrade_available is False
    assert fresh.report_available is False
    assert fresh.next_report_at == next_report_date(today)

    old_window = SimpleNamespace(
        start_date=window.start_date - timedelta(days=7),
        end_date=window.end_date - timedelta(days=7),
        created_at=now,
        payload_json='{"report_level": "full"}',
    )
    session3, _ = _ready_fixture(today)
    session3._results[4] = _Result([old_window])
    stale = await compute_synergy_readiness(session3, _user(today), window=window)
    assert stale.report_state == "stale"
    assert stale.report_available is True
