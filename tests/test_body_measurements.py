"""Tests for the weight journal, trend, TDEE and weight-tile helpers."""

from datetime import date, datetime, timedelta, timezone
from types import SimpleNamespace

import pytest

from app.services.body_metrics import (
    base_weight_points_for_days,
    build_weight_series,
    compute_adaptive_tdee,
    compute_qualitative_trend,
    compute_weight_confidence,
    compute_weight_intake_mismatch,
    compute_weight_jump_flags,
    compute_weight_trend,
    record_weight,
    required_weight_points_for_window,
)
from app.services.synergy_readiness import PeriodWindow


def _point(day, weight, direction=None, source="manual", pid=1, approximate=None):
    return SimpleNamespace(
        id=pid,
        measured_on=day,
        measured_at=datetime(day.year, day.month, day.day, 8, tzinfo=timezone.utc),
        weight_kg=weight,
        direction=direction,
        is_approximate=bool(direction) if approximate is None else approximate,
        source=source,
    )


def test_trend_regression_and_two_point_slope():
    start = date(2026, 12, 1)
    points = [
        _point(start, 82.0, pid=1),
        _point(start + timedelta(days=3), 81.0, pid=2),
        _point(start + timedelta(days=6), 80.0, pid=3),
    ]
    assert compute_weight_trend(points) == pytest.approx(-7 / 3, abs=0.02)

    two = [_point(start, 82.0, pid=1), _point(start + timedelta(days=7), 81.3, pid=2)]
    assert compute_weight_trend(two) == pytest.approx(-0.7)

    assert compute_weight_trend([_point(start, 82.0)]) is None
    same_day = [_point(start, 82.0, pid=1), _point(start, 81.0, pid=2)]
    assert compute_weight_trend(same_day) is None


def test_qualitative_trend_uses_last_direction_point():
    start = date(2026, 12, 1)
    points = [
        _point(start, None, direction="down", pid=1),
        _point(start + timedelta(days=2), None, direction="up", pid=2),
        _point(start + timedelta(days=4), 80.0, pid=3),
    ]
    assert compute_qualitative_trend(points) == "up"


def test_adaptive_tdee_uses_period_calories_and_exact_points_only():
    start = date(2026, 12, 1)
    exact = [
        _point(start, 80.0, pid=1),
        _point(start + timedelta(days=10), 78.0, pid=2),
    ]
    tdee = compute_adaptive_tdee(exact, avg_period_calories=2000.0, coverage=0.8)
    assert tdee == pytest.approx(2000 + 2 * 7700 / 10)

    assert compute_adaptive_tdee(exact, 2000.0, coverage=0.69) is None
    short = [
        _point(start, 80.0, pid=1),
        _point(start + timedelta(days=6), 79.0, pid=2),
    ]
    assert compute_adaptive_tdee(short, 2000.0, coverage=0.9) is None
    with_direction = [
        _point(start, 80.0, pid=1),
        _point(start + timedelta(days=3), None, direction="down", pid=2),
    ]
    assert compute_adaptive_tdee(with_direction, 2000.0, coverage=0.9) is None


def test_weight_intake_mismatch_requires_span_coverage_and_profile():
    start = date(2026, 12, 1)
    user = SimpleNamespace(
        weight_kg=80.0,
        height_cm=180.0,
        age=30,
        gender="male",
        activity_level="moderate",
        goal="maintain",
    )
    points = [
        _point(start, 80.0, pid=1),
        _point(start + timedelta(days=14), 80.0, pid=2),
    ]
    assert compute_weight_intake_mismatch(points, user, 3200.0, 0.8) is True
    assert compute_weight_intake_mismatch(points, user, 3200.0, 0.5) is False
    short = [
        _point(start, 80.0, pid=1),
        _point(start + timedelta(days=13), 80.0, pid=2),
    ]
    assert compute_weight_intake_mismatch(short, user, 3200.0, 0.8) is False
    assert compute_weight_intake_mismatch(points, None, 3200.0, 0.8) is False


def test_weight_jump_flags_only_for_previous_calendar_day():
    start = date(2026, 12, 1)
    points = [
        _point(start, 80.0, pid=1),
        _point(start + timedelta(days=1), 81.5, pid=2),
        _point(start + timedelta(days=2), 81.2, pid=3),
        _point(start + timedelta(days=4), 84.0, pid=4),
    ]
    flags = compute_weight_jump_flags(points)
    assert flags[1] is False
    assert flags[2] is True
    assert flags[3] is False
    assert flags[4] is False


def test_required_points_and_confidence_formula():
    assert base_weight_points_for_days(7) == 3
    assert base_weight_points_for_days(14) == 5
    assert base_weight_points_for_days(30) == 8
    assert required_weight_points_for_window(7, 7) == 3
    assert required_weight_points_for_window(7, 6) == 3
    assert required_weight_points_for_window(14, 14) == 5
    assert compute_weight_confidence(3, 3, 3, False) == 1.0
    assert compute_weight_confidence(3, 3, 3, True) == 0.9
    assert compute_weight_confidence(2, 2, 3, False) == pytest.approx(0.67, abs=0.01)
    assert compute_weight_confidence(1, 2, 3, False) == pytest.approx(0.57, abs=0.01)


def test_anchor_boundary_ten_days_and_start_end_portions():
    end = date(2026, 12, 14)
    start = end - timedelta(days=6)
    window = PeriodWindow(start, end, 7, 0)

    anchor_ok = _point(start - timedelta(days=10), 83.0, pid=1, source="legacy")
    anchor_too_old = _point(start - timedelta(days=11), 83.0, pid=2, source="legacy")
    period_points = [
        _point(start, 82.0, pid=3),
        _point(start + timedelta(days=3), 81.0, pid=4),
        _point(end, 80.0, pid=5),
    ]
    series_ok = build_weight_series(
        [anchor_ok] + period_points, window, 3, coverage=0.8, avg_period_calories=2000.0
    )
    assert series_ok.counted_points == 4
    assert series_ok.used_legacy_anchor is True
    assert series_ok.start_kg == pytest.approx(82.0)
    assert series_ok.end_kg == pytest.approx(80.0)
    assert series_ok.weight_confidence < 1.0

    series_no_anchor = build_weight_series([anchor_too_old], window, 3)
    assert series_no_anchor.counted_points == 0


def test_direction_only_points_do_not_produce_exact_trend_or_tdee():
    end = date(2026, 12, 14)
    start = end - timedelta(days=6)
    window = PeriodWindow(start, end, 7, 0)
    points = [
        _point(start, None, direction="down", pid=1),
        _point(end, None, direction="down", pid=2),
    ]
    series = build_weight_series(points, window, 3, coverage=0.9, avg_period_calories=2000.0)
    assert series.direction_points == 2
    assert series.exact_points == 0
    assert series.trend_kg_week is None
    assert series.qualitative_trend == "down"
    assert series.adaptive_tdee is None
    assert series.weight_confidence < 1.0


class _Result:
    def scalar_one_or_none(self):
        return self._value

    def __init__(self, value=None):
        self._value = value


class _FakeDb:
    def __init__(self, existing=None, max_date=None):
        self.existing = existing
        self.max_date = max_date
        self.added = []
        self.records = []
        self._step = 0

    async def execute(self, statement):
        self._step += 1
        if self._step == 1:
            return _Result(self.existing)
        return _Result(self.max_date)

    def add(self, obj):
        self.added.append(obj)
        self.records.append(obj)

    async def flush(self):
        for index, obj in enumerate(self.added):
            if getattr(obj, "id", None) is None:
                obj.id = index + 1


@pytest.mark.asyncio
async def test_record_weight_upsert_manual_direction_and_profile_sync():
    user = SimpleNamespace(id=7, weight_kg=80.0)
    day = date(2026, 12, 14)

    db = _FakeDb(existing=None, max_date=None)
    created = await record_weight(db, user, weight_kg=82.4, measured_on=day)
    assert created.weight_kg == 82.4
    assert created.direction is None
    assert created.is_approximate is False
    assert created.source == "manual"
    assert user.weight_kg == 82.4

    db2 = _FakeDb(existing=created, max_date=day)
    direction = await record_weight(db2, user, direction="down", measured_on=day)
    assert direction.weight_kg is None
    assert direction.direction == "down"
    assert direction.is_approximate is True
    assert direction.source == "direction"
    assert user.weight_kg == 82.4

    db3 = _FakeDb(existing=direction, max_date=day)
    exact = await record_weight(db3, user, weight_kg=81.9, measured_on=day, source="profile")
    assert exact.weight_kg == 81.9
    assert exact.direction is None
    assert exact.is_approximate is False
    assert exact.source == "profile"
    assert user.weight_kg == 81.9

    with pytest.raises(ValueError):
        await record_weight(db3, user, weight_kg=20, measured_on=day)
    with pytest.raises(ValueError):
        await record_weight(db3, user, weight_kg=80, direction="down", measured_on=day)
    future_day = datetime.now(timezone.utc).date() + timedelta(days=1)
    with pytest.raises(ValueError):
        await record_weight(db3, user, weight_kg=80, measured_on=future_day, tz_offset_minutes=0)
