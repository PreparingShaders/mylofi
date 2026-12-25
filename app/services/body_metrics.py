"""Weight journal, trend, adaptive TDEE and weight confidence."""

from __future__ import annotations

import math
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta, timezone
from typing import Any, Iterable, Optional

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import BodyMeasurement
from app.services.nutrition import local_day_of, utcnow
from app.services.nutrition_targets import apply_formula_targets, calculate_macro_targets

WEIGHT_MIN_KG = 30.0
WEIGHT_MAX_KG = 300.0
VALID_DIRECTIONS = ("down", "same", "up")
ANCHOR_MAX_AGE_DAYS = 10
WEIGHT_JUMP_THRESHOLD_KG = 1.0


def _as_utc(value: Optional[datetime]) -> Optional[datetime]:
    if value is None:
        return None
    if value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc)


def _date_of(value: Any) -> Optional[date]:
    if value is None:
        return None
    if isinstance(value, datetime):
        return value.date()
    if isinstance(value, date):
        return value
    try:
        return date.fromisoformat(str(value)[:10])
    except ValueError:
        return None


def base_weight_points_for_days(period_days: int) -> int:
    days = max(1, int(period_days))
    if days <= 7:
        # A weekly report only needs a start and an end weighing: extra
        # measurements are a bonus, not a requirement.
        return 2
    if days <= 14:
        return 5
    if days <= 30:
        return 8
    return min(12, max(8, math.ceil(days * 8 / 30)))


def required_weight_points_for_window(period_days: int, effective_days: int) -> int:
    period_days = max(1, int(period_days))
    effective_days = max(0, min(period_days, int(effective_days)))
    base = base_weight_points_for_days(period_days)
    return max(2, math.ceil(base * effective_days / period_days))


def compute_weight_jump_flags(points: Iterable[Any]) -> dict[int, bool]:
    """Return {point id: weight_jump} for a chronologically sorted series."""
    ordered = sorted(
        points,
        key=lambda p: (
            _date_of(getattr(p, "measured_on", p)) or date.min,
            _as_utc(getattr(p, "measured_at", None)) or datetime.min.replace(tzinfo=timezone.utc),
            getattr(p, "id", 0) or 0,
        ),
    )
    flags: dict[int, bool] = {}
    prev_exact: Any = None
    for index, point in enumerate(ordered):
        weight = getattr(point, "weight_kg", None)
        point_date = _date_of(getattr(point, "measured_on", None))
        if weight is None or point_date is None:
            key = getattr(point, "id", None)
            flags[key if key is not None else index] = False
            continue
        jump = False
        if prev_exact is not None:
            prev_date = _date_of(getattr(prev_exact, "measured_on", None))
            prev_weight = getattr(prev_exact, "weight_kg", None)
            if (
                prev_date is not None
                and prev_weight is not None
                and (point_date - prev_date).days == 1
                and abs(float(weight) - float(prev_weight)) > WEIGHT_JUMP_THRESHOLD_KG
            ):
                jump = True
        key = getattr(point, "id", None)
        flags[key if key is not None else index] = jump
        prev_exact = point
    return flags


def weight_jump_for_point(point: Any, previous_exact: Any) -> bool:
    weight = getattr(point, "weight_kg", None)
    point_date = _date_of(getattr(point, "measured_on", None))
    if weight is None or point_date is None or previous_exact is None:
        return False
    prev_date = _date_of(getattr(previous_exact, "measured_on", None))
    prev_weight = getattr(previous_exact, "weight_kg", None)
    if prev_date is None or prev_weight is None:
        return False
    return (
        (point_date - prev_date).days == 1
        and abs(float(weight) - float(prev_weight)) > WEIGHT_JUMP_THRESHOLD_KG
    )


def _sorted_exact(points: Iterable[Any]) -> list[Any]:
    exact = [
        p for p in points
        if getattr(p, "weight_kg", None) is not None
        and _date_of(getattr(p, "measured_on", None)) is not None
    ]
    exact.sort(
        key=lambda p: (
            _date_of(getattr(p, "measured_on", None)) or date.min,
            _as_utc(getattr(p, "measured_at", None)) or datetime.min.replace(tzinfo=timezone.utc),
            getattr(p, "id", 0) or 0,
        )
    )
    return exact


def compute_weight_trend(points: Iterable[Any]) -> Optional[float]:
    exact = _sorted_exact(points)
    if len(exact) < 2:
        return None
    first_date = _date_of(exact[0].measured_on)
    last_date = _date_of(exact[-1].measured_on)
    if first_date is None or last_date is None:
        return None
    span_days = (last_date - first_date).days
    if span_days <= 0:
        return None
    if len(exact) >= 3 and span_days >= 4:
        xs = [
            float(((_date_of(p.measured_on) or first_date) - first_date).days)
            for p in exact
        ]
        ys = [float(p.weight_kg) for p in exact if p.weight_kg is not None]
        x_mean = sum(xs) / len(xs)
        y_mean = sum(ys) / len(ys)
        denominator = sum((x - x_mean) ** 2 for x in xs)
        if denominator <= 0:
            return None
        slope = sum((x - x_mean) * (y - y_mean) for x, y in zip(xs, ys)) / denominator
        return round(slope * 7, 2)
    return round((float(exact[-1].weight_kg) - float(exact[0].weight_kg)) / span_days * 7, 2)


def compute_qualitative_trend(points: Iterable[Any]) -> Optional[str]:
    direction_points = [
        p for p in points
        if getattr(p, "weight_kg", None) is None
        and getattr(p, "direction", None) in VALID_DIRECTIONS
    ]
    if not direction_points:
        return None
    direction_points.sort(
        key=lambda p: (
            _date_of(getattr(p, "measured_on", None)) or date.min,
            _as_utc(getattr(p, "measured_at", None)) or datetime.min.replace(tzinfo=timezone.utc),
            getattr(p, "id", 0) or 0,
        )
    )
    return direction_points[-1].direction


def compute_adaptive_tdee(
    points: Iterable[Any],
    avg_period_calories: float,
    coverage: float,
) -> Optional[float]:
    if coverage is None or coverage < 0.70:
        return None
    exact = _sorted_exact(points)
    if len(exact) < 2:
        return None
    first_date = _date_of(exact[0].measured_on)
    last_date = _date_of(exact[-1].measured_on)
    if first_date is None or last_date is None:
        return None
    span_days = (last_date - first_date).days
    if span_days < 7:
        return None
    delta_kg = float(exact[-1].weight_kg) - float(exact[0].weight_kg)
    tdee = float(avg_period_calories) - delta_kg * 7700 / span_days
    return round(tdee, 2)


def compute_weight_intake_mismatch(
    points: Iterable[Any],
    user: Any,
    avg_period_calories: float,
    coverage: float,
) -> bool:
    if coverage is None or coverage < 0.70:
        return False
    exact = _sorted_exact(points)
    if len(exact) < 2:
        return False
    first_date = _date_of(exact[0].measured_on)
    last_date = _date_of(exact[-1].measured_on)
    if first_date is None or last_date is None:
        return False
    span_days = (last_date - first_date).days
    if span_days < 14:
        return False
    if user is None:
        return False
    formula = calculate_macro_targets(
        weight_kg=getattr(user, "weight_kg", None),
        height_cm=getattr(user, "height_cm", None),
        age=getattr(user, "age", None),
        gender=getattr(user, "gender", None),
        activity_level=getattr(user, "activity_level", None),
        goal=getattr(user, "goal", None),
        target_weight_kg=getattr(user, "target_weight_kg", None),
    )
    if formula is None or formula.tdee is None:
        return False
    expected_change = (float(avg_period_calories) - float(formula.tdee)) * span_days / 7700
    actual_change = float(exact[-1].weight_kg) - float(exact[0].weight_kg)
    return abs(expected_change - actual_change) > 0.7


def compute_weight_confidence(
    exact_points: int,
    counted_points: int,
    required_weight_points: int,
    used_legacy_anchor: bool,
) -> float:
    counted = max(0, int(counted_points))
    exact = max(0, int(exact_points))
    required = max(1, int(required_weight_points))
    exact_ratio = exact / max(1, counted)
    base = min(1.0, counted / required)
    legacy_penalty = 0.9 if used_legacy_anchor else 1.0
    value = base * (0.7 + 0.3 * exact_ratio) * legacy_penalty
    return round(max(0.0, min(1.0, value)), 2)


@dataclass
class WeightSeries:
    anchor: Any = None
    points: list[Any] = field(default_factory=list)
    series: list[Any] = field(default_factory=list)
    exact_series: list[Any] = field(default_factory=list)
    direction_points: int = 0
    exact_points: int = 0
    counted_points: int = 0
    start_kg: Optional[float] = None
    end_kg: Optional[float] = None
    trend_kg_week: Optional[float] = None
    qualitative_trend: Optional[str] = None
    adaptive_tdee: Optional[float] = None
    weight_intake_mismatch: bool = False
    weight_confidence: float = 0.0
    coverage: float = 0.0
    used_legacy_anchor: bool = False

    def to_dict(self) -> dict[str, Any]:
        return {
            "points": self.counted_points,
            "exact_points": self.exact_points,
            "direction_points": self.direction_points,
            "start_kg": self.start_kg,
            "end_kg": self.end_kg,
            "trend_kg_week": self.trend_kg_week,
            "qualitative_trend": self.qualitative_trend,
            "adaptive_tdee": self.adaptive_tdee,
            "weight_confidence": self.weight_confidence,
        }


def _active_day_list(window: Any, excluded_dates: Optional[set[date]] = None) -> list[date]:
    start = _date_of(getattr(window, "start_date", None))
    end = _date_of(getattr(window, "end_date", None))
    if start is None or end is None or end < start:
        return []
    excluded = excluded_dates or set()
    days: list[date] = []
    current = start
    while current <= end:
        if current not in excluded:
            days.append(current)
        current += timedelta(days=1)
    return days


def _portion_dates(days: list[date]) -> tuple[set[date], set[date]]:
    if not days:
        return set(), set()
    portion = max(1, math.ceil(0.4 * len(days)))
    return set(days[:portion]), set(days[-portion:])


def build_weight_series(
    measurements: Iterable[Any],
    window: Any,
    required_weight_points: int,
    *,
    excluded_dates: Optional[set[date]] = None,
    avg_period_calories: float = 0.0,
    coverage: float = 0.0,
    user: Any = None,
) -> WeightSeries:
    start = _date_of(getattr(window, "start_date", None))
    end = _date_of(getattr(window, "end_date", None))
    excluded = excluded_dates or set()
    all_points = sorted(
        list(measurements),
        key=lambda p: (
            _date_of(getattr(p, "measured_on", None)) or date.min,
            _as_utc(getattr(p, "measured_at", None)) or datetime.min.replace(tzinfo=timezone.utc),
            getattr(p, "id", 0) or 0,
        ),
    )

    anchor = None
    if start is not None:
        candidates = []
        for point in all_points:
            point_date = _date_of(getattr(point, "measured_on", None))
            if point_date is None:
                continue
            if point_date < start and 0 <= (start - point_date).days <= ANCHOR_MAX_AGE_DAYS:
                candidates.append(point)
        if candidates:
            anchor = candidates[-1]

    period_points = []
    if start is not None and end is not None:
        for point in all_points:
            point_date = _date_of(getattr(point, "measured_on", None))
            if point_date is None:
                continue
            if start <= point_date <= end and point_date not in excluded:
                period_points.append(point)

    series = ([anchor] if anchor is not None else []) + period_points
    exact_series = _sorted_exact(series)
    counted_points = len(series)
    exact_points = len(exact_series)
    direction_points = sum(
        1 for p in series
        if getattr(p, "weight_kg", None) is None and getattr(p, "direction", None)
    )
    used_legacy_anchor = bool(anchor is not None and getattr(anchor, "source", None) == "legacy")

    active_days = _active_day_list(window, excluded)
    first_dates, last_dates = _portion_dates(active_days)
    period_exact = [
        p for p in period_points
        if getattr(p, "weight_kg", None) is not None
    ]
    start_values = [
        float(p.weight_kg) for p in period_exact
        if _date_of(getattr(p, "measured_on", None)) in first_dates
    ]
    if start_values:
        start_kg = round(sum(start_values) / len(start_values), 2)
    elif anchor is not None and getattr(anchor, "weight_kg", None) is not None:
        start_kg = round(float(anchor.weight_kg), 2)
    else:
        start_kg = None

    end_values = [
        float(p.weight_kg) for p in period_exact
        if _date_of(getattr(p, "measured_on", None)) in last_dates
    ]
    if end_values:
        end_kg = round(sum(end_values) / len(end_values), 2)
    elif period_exact:
        end_kg = round(float(period_exact[-1].weight_kg), 2)
    else:
        end_kg = None

    trend = compute_weight_trend(exact_series)
    qualitative = compute_qualitative_trend(series) if trend is None else None
    adaptive = compute_adaptive_tdee(exact_series, avg_period_calories, coverage)
    mismatch = compute_weight_intake_mismatch(
        exact_series, user, avg_period_calories, coverage
    ) if user is not None else False
    confidence = compute_weight_confidence(
        exact_points, counted_points, required_weight_points, used_legacy_anchor
    )
    return WeightSeries(
        anchor=anchor,
        points=period_points,
        series=series,
        exact_series=exact_series,
        direction_points=direction_points,
        exact_points=exact_points,
        counted_points=counted_points,
        start_kg=start_kg,
        end_kg=end_kg,
        trend_kg_week=trend,
        qualitative_trend=qualitative,
        adaptive_tdee=adaptive,
        weight_intake_mismatch=mismatch,
        weight_confidence=confidence,
        coverage=round(float(coverage or 0.0), 2),
        used_legacy_anchor=used_legacy_anchor,
    )


async def get_weight_points(
    db: AsyncSession,
    user_id: int,
    start_date: date,
    end_date: date,
) -> list[BodyMeasurement]:
    result = await db.execute(
        select(BodyMeasurement)
        .where(
            BodyMeasurement.user_id == user_id,
            BodyMeasurement.measured_on >= start_date,
            BodyMeasurement.measured_on <= end_date,
        )
        .order_by(BodyMeasurement.measured_on.asc(), BodyMeasurement.id.asc())
    )
    return list(result.scalars().all())


async def resolve_weight_series(
    db: AsyncSession,
    user_id: int,
    window: Any,
    required_weight_points: int,
    *,
    excluded_dates: Optional[set[date]] = None,
    avg_period_calories: float = 0.0,
    coverage: float = 0.0,
    user: Any = None,
    measurements: Optional[Iterable[Any]] = None,
) -> WeightSeries:
    if measurements is None:
        start = _date_of(getattr(window, "start_date", None))
        end = _date_of(getattr(window, "end_date", None))
        if start is None or end is None:
            measurements = []
        else:
            earliest = start - timedelta(days=ANCHOR_MAX_AGE_DAYS)
            result = await db.execute(
                select(BodyMeasurement)
                .where(
                    BodyMeasurement.user_id == user_id,
                    BodyMeasurement.measured_on >= earliest,
                    BodyMeasurement.measured_on <= end,
                )
                .order_by(BodyMeasurement.measured_on.asc(), BodyMeasurement.id.asc())
            )
            measurements = list(result.scalars().all())
    return build_weight_series(
        measurements,
        window,
        required_weight_points,
        excluded_dates=excluded_dates,
        avg_period_calories=avg_period_calories,
        coverage=coverage,
        user=user,
    )


async def record_weight(
    db: AsyncSession,
    user: Any,
    weight_kg: Optional[float] = None,
    direction: Optional[str] = None,
    measured_on: Optional[date] = None,
    source: str = "manual",
    tz_offset_minutes: int = 0,
) -> BodyMeasurement:
    has_weight = weight_kg is not None
    has_direction = direction is not None
    if has_weight == has_direction:
        raise ValueError("Передайте ровно одно из полей: weight_kg или direction")
    weight_value: Optional[float] = None
    if has_weight:
        assert weight_kg is not None
        weight_value = float(weight_kg)
        if not (WEIGHT_MIN_KG <= weight_value <= WEIGHT_MAX_KG):
            raise ValueError("Вес должен быть в диапазоне 30–300 кг")
    if has_direction and direction not in VALID_DIRECTIONS:
        raise ValueError("direction должен быть down, same или up")

    now = utcnow()
    local_today = local_day_of(now, tz_offset_minutes)
    target_date = measured_on or local_today
    if target_date > local_today:
        raise ValueError("Нельзя указать замер на будущую дату")

    effective_source = "direction" if has_direction else source

    result = await db.execute(
        select(BodyMeasurement).where(
            BodyMeasurement.user_id == user.id,
            BodyMeasurement.measured_on == target_date,
        )
    )
    record = result.scalar_one_or_none()
    if record is None:
        record = BodyMeasurement(
            user_id=user.id,
            measured_on=target_date,
            measured_at=now,
            created_at=now,
            updated_at=now,
        )
        db.add(record)
    else:
        record.updated_at = now

    record.measured_at = now
    record.source = effective_source
    if has_weight and weight_value is not None:
        record.weight_kg = weight_value
        record.direction = None
        record.is_approximate = False
    else:
        record.weight_kg = None
        record.direction = direction
        record.is_approximate = True
        record.source = "direction"
    await db.flush()

    if has_weight and weight_value is not None:
        # Only the freshest exact measurement is allowed to move the profile.
        max_result = await db.execute(
            select(func.max(BodyMeasurement.measured_on)).where(
                BodyMeasurement.user_id == user.id,
                BodyMeasurement.weight_kg.is_not(None),
            )
        )
        latest_exact_date = max_result.scalar_one_or_none()
        if latest_exact_date is None or target_date >= latest_exact_date:
            user.weight_kg = weight_value
            # A new weight changes the Mifflin-St Jeor result, so formula-mode
            # targets are refreshed in the same transaction. Manual targets
            # stay exactly as the user typed them.
            apply_formula_targets(user)

    return record


async def latest_weight_info(
    db: AsyncSession, user_id: int
) -> tuple[Optional[float], Optional[date]]:
    """Return (last exact weight, date of the latest point of any kind)."""
    any_result = await db.execute(
        select(BodyMeasurement)
        .where(BodyMeasurement.user_id == user_id)
        .order_by(BodyMeasurement.measured_on.desc(), BodyMeasurement.id.desc())
        .limit(1)
    )
    latest_any = any_result.scalar_one_or_none()
    exact_result = await db.execute(
        select(BodyMeasurement)
        .where(
            BodyMeasurement.user_id == user_id,
            BodyMeasurement.weight_kg.is_not(None),
        )
        .order_by(BodyMeasurement.measured_on.desc(), BodyMeasurement.id.desc())
        .limit(1)
    )
    latest_exact = exact_result.scalar_one_or_none()
    return (
        float(latest_exact.weight_kg) if latest_exact is not None and latest_exact.weight_kg is not None else None,
        _date_of(latest_any.measured_on) if latest_any is not None else None,
    )
