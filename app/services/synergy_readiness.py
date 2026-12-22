"""Deterministic AI Synergy readiness: validity, distribution and gating."""

from __future__ import annotations

import math
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta, timezone
from typing import Any, Iterable, Optional

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.models import (
    BodyMeasurement,
    Meal,
    MealStatus,
    PeriodSummary,
    SynergyEvent,
    User,
    WorkoutSession,
    WorkoutSessionExercise,
    WorkoutSessionStatus,
)
from app.services.body_metrics import (
    WeightSeries,
    build_weight_series,
    required_weight_points_for_window,
)
from app.services.nutrition import (
    day_bounds_utc,
    local_day_of,
    normalize_tz_offset,
    utcnow,
)
from app.services.synergy_events import (
    events_in_window,
    has_unlogged,
    injury_dates,
    paused_sick_dates,
    weight_snooze_until,
)

MIN_MEALS_PER_DAY = 3
MIN_CARDIO_DURATION_SECONDS = 600
MIN_STRENGTH_DURATION_SECONDS = 600
MIN_STRENGTH_EXERCISES = 3
MIN_STRENGTH_COMPLETED_SETS = 6
MAX_WORKOUTS_PER_DAY = 2
DEDUP_WINDOW_MINUTES = 5
PRESET_PERIOD_DAYS = (7, 14, 30)
CUSTOM_MAX_DAYS = 90
REPORT_FRESH_DAYS = 7
MIN_ACTIVE_DAYS = 3
NUTRITION_DISTRIBUTION_THRESHOLD_DAYS = 7
MAX_CONSECUTIVE_MISSED_DAYS = 2

CARDIO_EXERCISE_TYPES = ("duration_only", "duration_distance")
CARDIO_EQUIPMENT = {
    "treadmill", "bike", "elliptical", "rower", "stair_climber",
    "jump_rope", "outdoor", "air_bike", "ski_erg", "skillmill",
}
VALID_DIRECTIONS = ("down", "same", "up")


@dataclass(frozen=True)
class PeriodWindow:
    start_date: date
    end_date: date
    days: int
    tz_offset_minutes: int = 0
    # A custom range of exactly 7/14/30 days must still use the "custom" report
    # bucket, so the day count alone cannot identify a preset.
    is_custom: bool = False

    @property
    def period_days(self) -> int:
        return self.days

    @property
    def start_dt(self) -> datetime:
        start, _ = day_bounds_utc(self.start_date, self.start_date, self.tz_offset_minutes)
        return start

    @property
    def end_dt(self) -> datetime:
        _, end = day_bounds_utc(self.end_date, self.end_date, self.tz_offset_minutes)
        return end

    def dates(self) -> list[date]:
        result: list[date] = []
        current = self.start_date
        while current <= self.end_date:
            result.append(current)
            current += timedelta(days=1)
        return result


def build_period_window(
    period_days: Optional[int] = None,
    start_date: Optional[date] = None,
    end_date: Optional[date] = None,
    tz_offset_minutes: int = 0,
    now: Optional[datetime] = None,
) -> PeriodWindow:
    tz = normalize_tz_offset(tz_offset_minutes)
    current = utcnow() if now is None else _as_utc(now)
    local_today = local_day_of(current, tz)

    if start_date is not None or end_date is not None:
        if start_date is None:
            raise ValueError("Для кастомного периода укажите start_date")
        custom_end = end_date or local_today
        if custom_end < start_date:
            raise ValueError("end_date не может быть раньше start_date")
        if custom_end > local_today:
            raise ValueError("Нельзя выбрать период в будущем")
        days = (custom_end - start_date).days + 1
        if days > CUSTOM_MAX_DAYS:
            raise ValueError("Пользовательский диапазон дат не может превышать 90 дней")
        return PeriodWindow(
            start_date=start_date,
            end_date=custom_end,
            days=days,
            tz_offset_minutes=tz,
            is_custom=True,
        )

    preset = 7 if period_days is None else int(period_days)
    if preset not in PRESET_PERIOD_DAYS:
        raise ValueError("period_days должен быть 7, 14 или 30")
    resolved_end = local_today
    resolved_start = resolved_end - timedelta(days=preset - 1)
    return PeriodWindow(
        start_date=resolved_start,
        end_date=resolved_end,
        days=preset,
        tz_offset_minutes=tz,
    )


def _as_utc(value: Optional[datetime]) -> datetime:
    if value is None:
        return utcnow()
    if value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc)


def _enum_value(value: Any) -> Any:
    return getattr(value, "value", value)


def _is_completed_meal(meal: Any) -> bool:
    status = _enum_value(getattr(meal, "status", None))
    return status == MealStatus.COMPLETED or str(status).lower() == "completed"


def _is_completed_workout(session: Any) -> bool:
    status = _enum_value(getattr(session, "status", None))
    return status == WorkoutSessionStatus.COMPLETED or str(status).lower() == "completed"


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


def is_valid_meal(meal: Any) -> bool:
    if not _is_completed_meal(meal):
        return False
    calories = getattr(meal, "calories", None)
    if calories is None:
        return False
    try:
        calories = float(calories)
    except (TypeError, ValueError):
        return False
    if calories <= 0 or calories >= 5000:
        return False
    if getattr(meal, "photo_path", None) is None:
        return False
    return True


def _completed_sets(exercise: Any) -> list[Any]:
    sets = getattr(exercise, "sets", None)
    if sets is None:
        return []
    return [
        s for s in sets
        if bool(getattr(s, "is_completed", False))
        and str(getattr(s, "set_type", "normal") or "normal").lower() != "warmup"
    ]


def _is_cardio_exercise(exercise: Any) -> bool:
    ex_type = getattr(exercise, "exercise_type", "weight_reps") or "weight_reps"
    if ex_type == "weight_reps":
        return False
    if ex_type == "duration_distance":
        return True
    # duration_only includes planks/holds: only cardio equipment counts as cardio.
    return (getattr(exercise, "equipment", None) or "") in CARDIO_EQUIPMENT


def evaluate_workout_session(session: Any) -> bool:
    """Cardio (600s) vs strength/mixed (600s, 3 exercises, 6 completed sets)."""
    if not _is_completed_workout(session):
        return False
    if getattr(session, "started_at", None) is None:
        return False
    duration = getattr(session, "duration_seconds", None)
    if duration is None:
        return False
    try:
        duration = float(duration)
    except (TypeError, ValueError):
        return False

    exercises = list(getattr(session, "exercises", None) or [])
    exercise_count = len(exercises)
    all_sets: list[Any] = []
    for exercise in exercises:
        all_sets.extend(_completed_sets(exercise))

    is_cardio = exercise_count >= 1 and all(
        _is_cardio_exercise(ex) for ex in exercises
    )
    if is_cardio:
        if duration < MIN_CARDIO_DURATION_SECONDS:
            return False
        has_duration_or_distance = any(
            (getattr(s, "duration_seconds", None) or 0) > 0
            or (getattr(s, "distance_m", None) or 0) > 0
            for s in all_sets
        )
        return has_duration_or_distance

    if duration < MIN_STRENGTH_DURATION_SECONDS:
        return False
    if exercise_count < MIN_STRENGTH_EXERCISES:
        return False
    if len(all_sets) < MIN_STRENGTH_COMPLETED_SETS:
        return False
    return any((getattr(s, "reps", None) or 0) > 0 for s in all_sets)


def _normalized_name(session: Any) -> str:
    return " ".join(str(getattr(session, "name", "") or "").split()).lower()


def _started_key(session: Any) -> tuple[datetime, int]:
    started = getattr(session, "started_at", None)
    return (_as_utc(started) if started is not None else datetime.min.replace(tzinfo=timezone.utc),
            getattr(session, "id", 0) or 0)


def are_duplicate_workouts(first: Any, second: Any) -> bool:
    first_started = getattr(first, "started_at", None)
    second_started = getattr(second, "started_at", None)
    if first_started is None or second_started is None:
        return False
    delta = abs((_as_utc(first_started) - _as_utc(second_started)).total_seconds())
    if delta > DEDUP_WINDOW_MINUTES * 60:
        return False
    first_template = getattr(first, "template_id", None)
    second_template = getattr(second, "template_id", None)
    if first_template not in (None, "") and first_template == second_template:
        return True
    first_name = _normalized_name(first)
    second_name = _normalized_name(second)
    return bool(first_name) and first_name == second_name


@dataclass
class WorkoutValidation:
    total_workouts: int = 0
    valid_sessions: list[Any] = field(default_factory=list)
    duplicate_workouts: bool = False


def validate_workouts(
    sessions: Iterable[Any],
    window: PeriodWindow,
    excluded_dates: Optional[set[date]] = None,
) -> WorkoutValidation:
    completed = [s for s in sessions if _is_completed_workout(s)]
    ordered = sorted(completed, key=_started_key)
    kept: list[Any] = []
    duplicate_found = False
    for session in ordered:
        if any(are_duplicate_workouts(session, earlier) for earlier in kept):
            duplicate_found = True
            continue
        kept.append(session)

    excluded = excluded_dates or set()
    per_day: dict[date, int] = {}
    valid: list[Any] = []
    for session in kept:
        started = getattr(session, "started_at", None)
        if started is None:
            continue
        local_day = local_day_of(_as_utc(started), window.tz_offset_minutes)
        if local_day < window.start_date or local_day > window.end_date:
            continue
        if local_day in excluded:
            continue
        if not evaluate_workout_session(session):
            continue
        if per_day.get(local_day, 0) >= MAX_WORKOUTS_PER_DAY:
            continue
        per_day[local_day] = per_day.get(local_day, 0) + 1
        valid.append(session)

    return WorkoutValidation(
        total_workouts=len(completed),
        valid_sessions=valid,
        duplicate_workouts=duplicate_found,
    )


def group_valid_meals_by_day(
    meals: Iterable[Any],
    window: PeriodWindow,
    active_dates: set[date],
) -> dict[date, list[Any]]:
    grouped: dict[date, list[Any]] = {}
    for meal in meals:
        if not is_valid_meal(meal):
            continue
        eaten_at = getattr(meal, "eaten_at", None)
        if eaten_at is None:
            continue
        local_day = local_day_of(_as_utc(eaten_at), window.tz_offset_minutes)
        if local_day < window.start_date or local_day > window.end_date:
            continue
        if local_day not in active_dates:
            continue
        grouped.setdefault(local_day, []).append(meal)
    return grouped


def valid_nutrition_days(
    meals_by_day: dict[date, list[Any]],
) -> set[date]:
    return {
        day for day, day_meals in meals_by_day.items()
        if len(day_meals) >= MIN_MEALS_PER_DAY
    }


def nutrition_distribution_ok(
    active_days: list[date],
    valid_days: set[date],
) -> bool:
    effective_days = len(active_days)
    if effective_days <= NUTRITION_DISTRIBUTION_THRESHOLD_DAYS:
        return all(day in valid_days for day in active_days)
    run = 0
    max_run = 0
    for day in active_days:
        if day in valid_days:
            run = 0
        else:
            run += 1
            max_run = max(max_run, run)
    return max_run <= MAX_CONSECUTIVE_MISSED_DAYS


def training_distribution_ok(
    valid_sessions: list[Any],
    window: PeriodWindow,
) -> bool:
    if window.days < 7:
        return True
    day_counts: dict[date, int] = {}
    session_days: list[date] = []
    for session in valid_sessions:
        started = getattr(session, "started_at", None)
        if started is None:
            continue
        day = local_day_of(_as_utc(started), window.tz_offset_minutes)
        day_counts[day] = day_counts.get(day, 0) + 1
        session_days.append(day)

    all_dates = window.dates()
    if len(all_dates) >= 7:
        for index in range(0, len(all_dates) - 6):
            window_start = all_dates[index]
            window_end = all_dates[index + 6]
            count = sum(
                c for day, c in day_counts.items()
                if window_start <= day <= window_end
            )
            if count < 2:
                return False

    ordered_days = sorted(session_days)
    for prev_day, next_day in zip(ordered_days, ordered_days[1:]):
        if (next_day - prev_day).days > 7:
            return False
    return True


def _portion_dates(days: list[date]) -> tuple[set[date], set[date]]:
    if not days:
        return set(), set()
    portion = max(1, math.ceil(0.4 * len(days)))
    return set(days[:portion]), set(days[-portion:])


def weight_distribution_ok(
    series: WeightSeries,
    active_days: list[date],
) -> bool:
    """Require weighings in both the first and last 40% of active days.

    Extra measurements on consecutive days (or a baseline anchor right before
    the period) are legitimate and must not invalidate an otherwise complete
    series: users who weigh themselves daily should not be worse off than users
    who log the bare minimum.
    """
    if len(active_days) == 0:
        return False
    first_dates, last_dates = _portion_dates(active_days)
    period_dates = {
        _date_of(getattr(p, "measured_on", None))
        for p in series.points
        if getattr(p, "measured_on", None) is not None
    }
    return bool(period_dates & first_dates) and bool(period_dates & last_dates)


@dataclass
class ReadinessBlock:
    key: str
    label: str
    current: int
    required: int
    unit: str
    valid: bool
    reason: str

    def to_dict(self) -> dict[str, Any]:
        return {
            "key": self.key,
            "label": self.label,
            "current": self.current,
            "required": self.required,
            "unit": self.unit,
            "valid": self.valid,
            "reason": self.reason,
        }


@dataclass
class ReadinessResult:
    status: str
    readiness: int
    confidence: int
    blocks: list[ReadinessBlock]
    checklist: list[dict[str, Any]]
    hint: str
    data_quality: dict[str, Any]
    weight_series: Optional[dict[str, Any]]
    weight_tile: dict[str, Any]
    report_state: str
    window: Optional[PeriodWindow] = None
    effective_days: int = 0
    required_nutrition_days: int = 0
    required_workouts: int = 0
    required_weight_points: int = 0
    valid_nutrition_days: int = 0
    valid_workouts: int = 0
    weight_points: int = 0
    excluded_blocks: set[str] = field(default_factory=set)
    duplicate_workouts: bool = False
    weight_series_obj: Optional[WeightSeries] = None
    avg_period_calories: float = 0.0
    paused_dates: set[date] = field(default_factory=set)

    def to_response_dict(self) -> dict[str, Any]:
        window = self.window
        return {
            "status": self.status,
            "readiness": self.readiness,
            "confidence": self.confidence,
            "report_state": self.report_state,
            "period": {
                "days": window.days if window is not None else 0,
                "start": window.start_date if window else None,
                "end": window.end_date if window else None,
                "effective_days": self.effective_days,
                "tz_offset_minutes": window.tz_offset_minutes if window else 0,
            },
            "blocks": [block.to_dict() for block in self.blocks],
            "checklist": self.checklist,
            "hint": self.hint,
            "data_quality": self.data_quality,
            "weight_series": self.weight_series,
            "weight_tile": self.weight_tile,
        }


def _plural(n: int, one: str, few: str, many: str) -> str:
    n = abs(int(n)) % 100
    n1 = n % 10
    if 10 <= n <= 20:
        return many
    if 1 <= n1 <= 9:
        if n1 == 1:
            return one
        if 2 <= n1 <= 4:
            return few
    return many


def _reason_nutrition(valid_days: int, required: int, distribution_ok: bool, current: int) -> str:
    if valid_days < required:
        needed = required - valid_days
        if needed == 1:
            return "Нужен ещё 1 день с 3+ приёмами"
        return f"Нужно ещё {needed} {_plural(needed, 'день', 'дня', 'дней')} с 3+ приёмами"
    if not distribution_ok:
        return f"Слишком много пропусков: валидно {current} из {required} дней"
    return ""


def _reason_training(valid_workouts: int, required: int, distribution_ok: bool) -> str:
    if valid_workouts < required:
        needed = required - valid_workouts
        if needed == 1:
            return "Нужна ещё 1 валидная тренировка"
        return f"Нужно ещё {needed} {_plural(needed, 'валидная тренировка', 'валидные тренировки', 'валидных тренировок')}"
    if not distribution_ok:
        return "Тренировки нужно распределить равномернее по периоду"
    return ""


def _reason_weight(points: int, required: int, distribution_ok: bool, has_distribution: bool = True) -> str:
    if points < required:
        needed = required - points
        if needed == 1:
            return "Нужно ещё 1 взвешивание"
        return f"Нужно ещё {needed} {_plural(needed, 'взвешивание', 'взвешивания', 'взвешиваний')}"
    if not distribution_ok:
        return "Нужно взвешивание в начале и в конце периода"
    return ""


def build_locked_hint(
    status: str,
    blocks: list[ReadinessBlock],
    no_data: bool,
    excluded_blocks: set[str],
) -> str:
    if status == "insufficient_activity":
        return "Нет данных за период."
    if status == "paused":
        return "Пауза или болезнь покрывает период — отчёт недоступен."
    if no_data:
        return "За период нет записей. Начни с одного приёма пищи и одного взвешивания."
    if status == "ready":
        return "Данных достаточно для полного отчёта."
    parts = []
    for block in blocks:
        if block.key == "training" and "training" in excluded_blocks:
            continue
        if block.key == "nutrition":
            parts.append(f"Питание: {block.current} из {block.required} дней.")
        elif block.key == "training":
            parts.append(f"Тренировки: {block.current} из {block.required}.")
        elif block.key == "weight":
            parts.append(f"Вес: {block.current} из {block.required}.")
    hint = " ".join(parts)
    for block in blocks:
        if not block.valid and block.reason:
            hint = f"{hint} {block.reason}."
            break
    return hint.strip()


def build_checklist(
    status: str,
    blocks: list[ReadinessBlock],
    excluded_blocks: set[str],
) -> list[dict[str, str]]:
    if status == "insufficient_activity":
        return [{
            "key": "start_diary",
            "label": "Начать вести дневник",
            "action": "start_diary",
        }]
    if status == "paused" or status == "ready":
        return []
    items: list[dict[str, str]] = []
    block_map = {b.key: b for b in blocks}
    if block_map.get("nutrition") and not block_map["nutrition"].valid:
        items.append({"key": "nutrition", "label": "Добавить приём пищи", "action": "add_meal"})
    if (
        "training" not in excluded_blocks
        and block_map.get("training")
        and not block_map["training"].valid
    ):
        items.append({"key": "training", "label": "Добавить тренировку", "action": "add_workout"})
    if block_map.get("weight") and not block_map["weight"].valid:
        items.append({"key": "weight", "label": "Добавить вес", "action": "add_weight"})
    items.extend([
        {
            "key": "checkin_workouts",
            "label": "Тренировался, но не записывал",
            "action": "unlogged_workouts",
        },
        {
            "key": "checkin_meals",
            "label": "Ел, но не вносил",
            "action": "unlogged_meals",
        },
        {"key": "pause", "label": "Пауза / болезнь", "action": "start_pause"},
    ])
    return items


async def _get_report_state(
    db: AsyncSession,
    user_id: int,
    window: PeriodWindow,
) -> str:
    conditions = [PeriodSummary.user_id == user_id]
    if not window.is_custom:
        # A preset request is identified by its bucket and period_days; custom
        # rows never match, even when they happen to span the same day count.
        conditions.append(
            PeriodSummary.period_type == ("month" if window.days >= 30 else "week")
        )
        conditions.append(PeriodSummary.period_days == window.days)
    else:
        conditions.append(PeriodSummary.period_type == "custom")
        conditions.append(PeriodSummary.start_date == window.start_date)
        conditions.append(PeriodSummary.end_date == window.end_date)
    result = await db.execute(
        select(PeriodSummary)
        .where(*conditions)
        .order_by(PeriodSummary.created_at.desc())
        .limit(1)
    )
    rows = result.scalars().all()
    row = rows[0] if rows else None
    if row is None:
        return "none"
    created = _as_utc(getattr(row, "created_at", None))
    if created + timedelta(days=REPORT_FRESH_DAYS) > utcnow():
        return "fresh"
    return "stale"


def compute_confidence(
    valid_nutrition_days: int,
    effective_days: int,
    valid_workouts: int,
    required_workouts: int,
    weight_points: int,
    required_weight_points: int,
    excluded_blocks: set[str],
    duplicate_workouts: bool,
    weight_series: WeightSeries,
) -> int:
    n = min(1.0, valid_nutrition_days / effective_days) if effective_days > 0 else 0.0
    w = min(1.0, weight_points / max(1, required_weight_points))
    if "training" in excluded_blocks:
        base = (0.50 * n + 0.20 * w) / 0.70
    else:
        t = min(1.0, valid_workouts / max(1, required_workouts))
        base = 0.50 * n + 0.30 * t + 0.20 * w
    penalty = 1.0
    if duplicate_workouts:
        penalty *= 0.95
    if weight_series.used_legacy_anchor:
        penalty *= 0.97
    if weight_series.direction_points > 0:
        penalty *= 0.95
    return max(0, min(100, round(100 * base * penalty)))


async def compute_synergy_readiness(
    db: AsyncSession,
    user: User,
    period_days: int = 7,
    start_date: Optional[date] = None,
    end_date: Optional[date] = None,
    tz_offset_minutes: int = 0,
    window: Optional[PeriodWindow] = None,
) -> ReadinessResult:
    tz = normalize_tz_offset(tz_offset_minutes)
    if window is None:
        window = build_period_window(
            period_days=period_days,
            start_date=start_date,
            end_date=end_date,
            tz_offset_minutes=tz,
        )
    now = utcnow()
    local_today = local_day_of(now, window.tz_offset_minutes)
    start_dt, end_dt = day_bounds_utc(window.start_date, window.end_date, window.tz_offset_minutes)

    events_result = await db.execute(
        select(SynergyEvent).where(SynergyEvent.user_id == user.id)
    )
    all_events = list(events_result.scalars().all())
    window_events = events_in_window(all_events, window.start_date, window.end_date)

    paused_dates = paused_sick_dates(window_events, window.start_date, window.end_date)
    injured_dates = injury_dates(window_events, window.start_date, window.end_date)
    all_dates = window.dates()
    active_days = [d for d in all_dates if d not in paused_dates]
    training_days = [d for d in active_days if d not in injured_dates]
    active_date_set = set(active_days)
    effective_days = len(active_days)
    paused_sick_count = len(paused_dates)

    meals_result = await db.execute(
        select(Meal).where(
            Meal.user_id == user.id,
            Meal.status == MealStatus.COMPLETED,
            Meal.eaten_at >= start_dt,
            Meal.eaten_at <= end_dt,
        )
    )
    meals = list(meals_result.scalars().all())
    grouped_meals = group_valid_meals_by_day(meals, window, active_date_set)
    valid_meal_days = valid_nutrition_days(grouped_meals)
    valid_meals_count = sum(len(v) for v in grouped_meals.values())

    required_nutrition_days = (
        effective_days if effective_days <= NUTRITION_DISTRIBUTION_THRESHOLD_DAYS
        else math.ceil(0.85 * effective_days)
    )
    required_nutrition_days = max(0, required_nutrition_days)
    nutrition_dist_ok = nutrition_distribution_ok(active_days, valid_meal_days)
    nutrition_valid = (
        len(valid_meal_days) >= required_nutrition_days and nutrition_dist_ok
    )

    workouts_result = await db.execute(
        select(WorkoutSession)
        .options(
            selectinload(WorkoutSession.exercises).selectinload(
                WorkoutSessionExercise.sets
            )
        )
        .where(
            WorkoutSession.user_id == user.id,
            WorkoutSession.status == WorkoutSessionStatus.COMPLETED,
            WorkoutSession.started_at >= start_dt,
            WorkoutSession.started_at <= end_dt,
        )
    )
    workout_sessions = list(workouts_result.scalars().all())
    excluded_training_dates = paused_dates | injured_dates
    workout_validation = validate_workouts(
        workout_sessions, window, excluded_dates=excluded_training_dates
    )
    valid_sessions = workout_validation.valid_sessions
    valid_workouts = len(valid_sessions)

    excluded_blocks: set[str] = set()
    if len(training_days) < MIN_ACTIVE_DAYS:
        excluded_blocks.add("training")
        required_workouts = 0
        training_dist_ok = True
        training_valid = True
        training_current = 0
        training_required = 0
        training_reason = ""
    else:
        required_workouts = max(2, math.ceil(0.4 * len(training_days)))
        training_dist_ok = training_distribution_ok(valid_sessions, window)
        training_valid = valid_workouts >= required_workouts and training_dist_ok
        training_current = valid_workouts
        training_required = required_workouts
        training_reason = "" if training_valid else _reason_training(
            valid_workouts, required_workouts, training_dist_ok
        )

    total_kcal = sum(float(getattr(m, "calories", 0) or 0) for day in grouped_meals.values() for m in day)
    avg_period_calories = (total_kcal / effective_days) if effective_days > 0 else 0.0
    coverage = (len(valid_meal_days) / effective_days) if effective_days > 0 else 0.0

    required_weight_points = required_weight_points_for_window(
        window.days, effective_days
    )
    measurements_result = await db.execute(
        select(BodyMeasurement)
        .where(BodyMeasurement.user_id == user.id)
        .order_by(BodyMeasurement.measured_on.asc(), BodyMeasurement.id.asc())
    )
    all_measurements = list(measurements_result.scalars().all())
    weight_series = build_weight_series(
        all_measurements,
        window,
        required_weight_points,
        excluded_dates=paused_dates,
        avg_period_calories=avg_period_calories,
        coverage=coverage,
        user=user,
    )
    weight_points = weight_series.counted_points
    first_dates, last_dates = _portion_dates(active_days)
    period_point_dates = {
        _date_of(getattr(p, "measured_on", None)) for p in weight_series.points
    }
    has_weight_distribution = bool(period_point_dates & first_dates) and bool(
        period_point_dates & last_dates
    )
    weight_dist_ok = weight_distribution_ok(weight_series, active_days)
    weight_valid = weight_points >= required_weight_points and weight_dist_ok
    weight_reason = "" if weight_valid else _reason_weight(
        weight_points, required_weight_points, weight_dist_ok, has_weight_distribution
    )

    blocks = [
        ReadinessBlock(
            key="nutrition",
            label="Питание",
            current=len(valid_meal_days),
            required=required_nutrition_days,
            unit="дней",
            valid=nutrition_valid,
            reason="" if nutrition_valid else _reason_nutrition(
                len(valid_meal_days), required_nutrition_days, nutrition_dist_ok,
                len(valid_meal_days),
            ),
        ),
        ReadinessBlock(
            key="training",
            label="Тренировки",
            current=training_current,
            required=training_required,
            unit="сессий",
            valid=training_valid,
            reason=training_reason,
        ),
        ReadinessBlock(
            key="weight",
            label="Вес",
            current=weight_points,
            required=required_weight_points,
            unit="взвешиваний",
            valid=weight_valid,
            reason=weight_reason,
        ),
    ]

    n = min(1.0, len(valid_meal_days) / required_nutrition_days) if required_nutrition_days > 0 else 0.0
    w = min(1.0, weight_points / max(1, required_weight_points))
    if "training" in excluded_blocks:
        readiness_value = round(100 * (0.40 * n + 0.25 * w) / 0.65)
    else:
        t = min(1.0, valid_workouts / max(1, required_workouts))
        readiness_value = round(100 * (0.40 * n + 0.35 * t + 0.25 * w))

    all_blocks_valid = all(block.valid for block in blocks)
    app_active = False
    last_seen = getattr(user, "last_seen_at", None)
    if last_seen is not None:
        try:
            last_seen_day = local_day_of(_as_utc(last_seen), window.tz_offset_minutes)
            app_active = window.start_date <= last_seen_day <= window.end_date
        except Exception:
            app_active = False
    period_weight_points = len(weight_series.points)
    no_data = (
        valid_meals_count == 0
        and valid_workouts == 0
        and period_weight_points == 0
    )

    if paused_sick_count * 2 >= window.days or effective_days < MIN_ACTIVE_DAYS:
        status = "paused"
    elif all_blocks_valid and readiness_value >= 100:
        status = "ready"
    elif no_data and not app_active:
        status = "insufficient_activity"
    else:
        status = "locked"
    if status != "ready":
        readiness_value = min(readiness_value, 99)

    confidence = compute_confidence(
        len(valid_meal_days),
        effective_days,
        valid_workouts,
        required_workouts,
        weight_points,
        required_weight_points,
        excluded_blocks,
        workout_validation.duplicate_workouts,
        weight_series,
    )

    unlogged_workouts = has_unlogged(
        window_events, "unlogged_workouts", window.start_date, window.end_date
    )
    unlogged_meals = has_unlogged(
        window_events, "unlogged_meals", window.start_date, window.end_date
    )
    if app_active and valid_workouts == 0:
        suggested_checkin = "unlogged_workouts"
    elif app_active and valid_meals_count == 0:
        suggested_checkin = "unlogged_meals"
    else:
        suggested_checkin = None

    if "training" in excluded_blocks:
        training_coverage = 1.0
    else:
        training_coverage = round(min(1.0, valid_workouts / max(1, required_workouts)), 2)
    data_quality = {
        "app_active": app_active,
        "last_seen_at": (
            _as_utc(last_seen).isoformat().replace("+00:00", "Z")
            if last_seen is not None
            else None
        ),
        "nutrition_coverage": round(min(1.0, coverage), 2),
        "training_coverage": training_coverage,
        "weight_coverage": round(min(1.0, weight_points / max(1, required_weight_points)), 2),
        "unlogged_workouts": unlogged_workouts,
        "unlogged_meals": unlogged_meals,
        "duplicate_workouts": workout_validation.duplicate_workouts,
        "suggested_checkin": suggested_checkin,
    }

    report_state = await _get_report_state(db, user.id, window)

    # Weight tile: latest exact weight, latest measured date, snooze and due.
    latest_exact_weight = None
    latest_any_date = None
    ordered_measurements = sorted(
        all_measurements,
        key=lambda p: (
            _date_of(getattr(p, "measured_on", None)) or date.min,
            getattr(p, "id", 0) or 0,
        ),
    )
    if ordered_measurements:
        latest_any_date = _date_of(getattr(ordered_measurements[-1], "measured_on", None))
        for point in reversed(ordered_measurements):
            point_weight = getattr(point, "weight_kg", None)
            if point_weight is not None:
                latest_exact_weight = float(point_weight)
                break
    snoozed_until = weight_snooze_until(all_events, local_today)
    block_map = {b.key: b for b in blocks}
    only_weight_missing = (
        status == "locked"
        and bool(block_map["nutrition"].valid)
        and bool(block_map["training"].valid)
        and not block_map["weight"].valid
    )
    interval_days = 3 if window.days <= 7 else 5 if window.days <= 14 else 7
    if snoozed_until is not None:
        tile_due = False
        tile_reason = None
    elif only_weight_missing:
        tile_due = True
        tile_reason = "only_weight_missing"
    elif latest_any_date is None:
        tile_due = True
        tile_reason = "no_weight"
    elif (local_today - latest_any_date).days > interval_days:
        tile_due = True
        tile_reason = "interval_elapsed"
    else:
        tile_due = False
        tile_reason = None
    weight_tile = {
        "due": tile_due,
        "reason": tile_reason,
        "last_weight_kg": latest_exact_weight,
        "last_measured_on": latest_any_date,
        "snoozed_until": snoozed_until,
    }

    hint = build_locked_hint(status, blocks, no_data, excluded_blocks)
    if status == "paused" and paused_sick_count == 0 and effective_days < MIN_ACTIVE_DAYS:
        hint = "Слишком короткий период: нужно минимум 3 активных дня."
    checklist = build_checklist(status, blocks, excluded_blocks)

    return ReadinessResult(
        status=status,
        readiness=int(readiness_value),
        confidence=int(confidence),
        blocks=blocks,
        checklist=checklist,
        hint=hint,
        data_quality=data_quality,
        weight_series=weight_series.to_dict(),
        weight_tile=weight_tile,
        report_state=report_state,
        window=window,
        effective_days=effective_days,
        required_nutrition_days=required_nutrition_days,
        required_workouts=required_workouts,
        required_weight_points=required_weight_points,
        valid_nutrition_days=len(valid_meal_days),
        valid_workouts=valid_workouts,
        weight_points=weight_points,
        excluded_blocks=excluded_blocks,
        duplicate_workouts=workout_validation.duplicate_workouts,
        weight_series_obj=weight_series,
        avg_period_calories=avg_period_calories,
        paused_dates=paused_dates,
    )


def readiness_conflict_detail(readiness: ReadinessResult) -> dict[str, Any]:
    return {
        "code": "synergy_not_ready",
        "status": readiness.status,
        "readiness": readiness.readiness,
        "blocks": [block.to_dict() for block in readiness.blocks],
        "checklist": readiness.checklist,
    }
