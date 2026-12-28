"""AI Synergy service - cross-analysis of nutrition and workouts."""

import json
import logging
import math
from datetime import datetime, timedelta, timezone, date
from typing import Any, Dict, List, Optional

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.models import (
    BodyMeasurement,
    DailySummary,
    ExerciseCatalog,
    Meal,
    MealStatus,
    PeriodSummary,
    SynergyEvent,
    User,
    WorkoutSession,
    WorkoutSessionExercise,
    WorkoutSessionStatus,
)
from app.prompts.common import user_ai_style
from app.prompts.nutrition import build_synergy_prompt as build_synergy_text
from app.prompts.versions import SYNERGY_PROMPT_VERSION
from app.services.ai_text import (
    DEFAULT_PERSONA,  # noqa: F401 - re-exported for existing tests
    SYNERGY_PERSONA_PROMPTS as PERSONA_PROMPTS,  # noqa: F401 - re-exported for existing tests
)
from app.services.ai_vision import normalise_score, run_text_cascade, strip_emojis
from app.services.body_metrics import (
    build_weight_series,
    required_weight_points_for_window,
)
from app.services.nutrition import (
    day_bounds_utc,
    local_day_of,
    utcnow,
)
from app.services.synergy_events import (
    events_in_window,
    has_unlogged,
    injury_dates,
    paused_sick_dates,
)
from app.services.synergy_readiness import (
    CALENDAR_WEEK_DAYS,
    FULL_WORKOUTS_WEEK,
    MIN_ACTIVE_DAYS,
    PeriodWindow,
    ReadinessResult,
    build_period_window,
    completed_working_sets,
    compute_synergy_readiness,
    group_valid_meals_by_day,
    readiness_conflict_detail,
    summarise_nutrition_days,
    validate_workouts,
)

logger = logging.getLogger(__name__)

SYNERGY_TASK_TIMEOUT = 60.0
SYNERGY_RATE_LIMIT_DAYS = 7
# Minimum spacing between forced ("Пересчитать") runs, which bypass the 7-day
# cooldown. This floor is NOT bypassable by `force`, so a user cannot loop
# forced requests to trigger unbounded LLM work; a rapid re-run gets the cached
# report instead.
SYNERGY_FORCE_MIN_INTERVAL = timedelta(minutes=5)

REQUIRED_FIELDS = [
    "verdict_headline",
    "overall_score",
    "key_findings",
    "growth_points",
    "risk_factors",
    "nutrition_adjustment",
    "workout_adjustment",
]

OTHER_MUSCLE_GROUP = "прочие мышцы"
MUSCLE_GROUP_LABELS = {
    "back": "Спина",
    "chest": "Грудь",
    "quadriceps": "Квадрицепс",
    "hamstrings": "Бицепс бедра",
    "glutes": "Ягодицы",
    "shoulders": "Плечи",
    "biceps": "Бицепс",
    "triceps": "Трицепс",
    "abs": "Пресс",
    "calves": "Икры",
    OTHER_MUSCLE_GROUP: "Прочие мышцы",
}


class SynergyNotReady(Exception):
    """Raised when a full report is requested while readiness is not ready."""

    def __init__(self, readiness: ReadinessResult):
        super().__init__("Synergy readiness is not ready")
        self.readiness = readiness

    def detail(self) -> dict[str, Any]:
        return readiness_conflict_detail(self.readiness)


def _translate_muscle_group(value: Any) -> str:
    key = " ".join(str(value or "").split()).lower()
    if not key:
        return OTHER_MUSCLE_GROUP
    return MUSCLE_GROUP_LABELS.get(key, key)


def _format_amount(value: Any) -> str:
    if value is None:
        return "?"
    try:
        number = float(value)
    except (TypeError, ValueError):
        return "?"
    return f"{number:g}"


def describe_goal(user_goal: Optional[str]) -> str:
    GOAL_LABELS = {
        "lose": "дефицит калорий (похудение)",
        "maintain": "поддержание веса",
        "gain": "профицит калорий (набор массы)",
        "deficit": "дефицит калорий (похудение)",
        "surplus": "профицит калорий (набор массы)",
        "weight_loss": "дефицит калорий (похудение)",
        "muscle_gain": "профицит калорий (набор массы)",
    }
    return GOAL_LABELS.get((user_goal or "").lower(), "не определена")


def build_synergy_prompt(
    user: User,
    aggregated: Dict[str, Any],
    avg_sleep_hours: Optional[float] = None,
) -> str:
    """Backward-compatible wrapper around the versioned synergy prompt builder."""
    style = user_ai_style(user)
    return build_synergy_text(
        aggregated=aggregated,
        avg_sleep_hours=avg_sleep_hours,
        persona=style.persona,
        persona_custom_text=style.persona_custom_text,
        address_style=style.address_style,
        response_length=style.response_length,
        humor_enabled=style.humor_enabled,
        user_name=style.user_name,
        tone_kindness=style.tone_kindness,
        tone_directness=style.tone_directness,
        tone_humor=style.tone_humor,
        tone_sarcasm=style.tone_sarcasm,
    )


VALID_TONES = ("success", "warning", "risk")


def _normalise_finding(item: Any) -> Dict[str, str]:
    """Coerce one LLM finding entry into a {text, tone} dict."""
    if isinstance(item, dict):
        text = strip_emojis(str(item.get("text", "")))
        tone = str(item.get("tone", "")).strip().lower()
        if tone not in VALID_TONES:
            tone = "warning"
        return {"text": text, "tone": tone}
    text = strip_emojis(str(item))
    return {"text": text, "tone": "warning"}


def _as_utc(value: Optional[datetime]) -> Optional[datetime]:
    """Coerce a possibly-naive DB timestamp to aware UTC for safe comparison."""
    if value is None:
        return None
    if value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc)


def _parse_json_dict(raw: Any) -> Dict[str, Any]:
    if not raw:
        return {}
    try:
        parsed = json.loads(raw)
    except (TypeError, ValueError):
        return {}
    return parsed if isinstance(parsed, dict) else {}


def _clip_text(value: Any, limit: int) -> str:
    text = strip_emojis(str(value or "")).strip()
    if len(text) <= limit:
        return text
    return text[: max(1, limit - 1)].rstrip() + "…"


def _clip_list(values: Any, limit: int, item_limit: int = 240) -> List[str]:
    if not isinstance(values, list):
        return []
    result: List[str] = []
    for value in values[:limit]:
        text = _clip_text(value, item_limit)
        if text:
            result.append(text)
    return result


def _daily_summary_item(summary: Any) -> Optional[Dict[str, Any]]:
    text = _clip_text(getattr(summary, "summary_text", None), 700)
    if not text:
        return None
    details = _parse_json_dict(getattr(summary, "details_json", None))
    day = getattr(summary, "date", None)
    return {
        "date": day.isoformat() if isinstance(day, date) else str(day or ""),
        "overall_score": getattr(summary, "overall_score", None),
        "summary": text,
        "strengths": _clip_list(details.get("strengths"), 3),
        "attention": _clip_list(details.get("attention"), 3),
        "risks": _clip_list(details.get("risks"), 2),
        "next_step": _clip_text(details.get("next_step"), 180) or None,
    }


def _workout_summary_item(session: Any, tz_offset_minutes: int) -> Optional[Dict[str, Any]]:
    summary_text = _clip_text(getattr(session, "ai_summary", None), 600)
    breakdown = _parse_json_dict(getattr(session, "ai_recommendations_json", None))
    if not summary_text and not breakdown:
        return None
    started = getattr(session, "started_at", None)
    day = local_day_of(_as_utc(started), tz_offset_minutes) if started is not None else None
    recommendations = []
    raw_recommendations = breakdown.get("recommendations")
    if isinstance(raw_recommendations, list):
        for item in raw_recommendations[:3]:
            if isinstance(item, dict):
                title = _clip_text(item.get("title"), 100)
                text = _clip_text(item.get("text"), 240)
                if title or text:
                    recommendations.append({"title": title, "text": text})
            else:
                text = _clip_text(item, 240)
                if text:
                    recommendations.append({"title": "", "text": text})
    return {
        "workout_id": getattr(session, "id", None),
        "date": day.isoformat() if day else None,
        "name": _clip_text(getattr(session, "name", None), 120) or "Тренировка",
        "duration_min": round(float(getattr(session, "duration_seconds", 0) or 0) / 60.0, 1),
        "overall_score": breakdown.get("overall_score"),
        "summary": summary_text,
        "highlights": _clip_list(breakdown.get("highlights"), 4) or _clip_list(breakdown.get("positives"), 4),
        "recovery_advice": _clip_text(breakdown.get("recovery_advice"), 260) or None,
        "intensity_conclusions": _clip_text(breakdown.get("intensity_conclusions"), 260) or None,
        "balance_analysis": _clip_text(breakdown.get("balance_analysis"), 260) or None,
        "next_workout_focus": _clip_list(breakdown.get("next_workout_focus"), 3, 160),
        "recommendations": recommendations,
    }


async def _aggregate_period_data(
    db: AsyncSession,
    user: User,
    window: PeriodWindow,
    readiness: Optional[ReadinessResult] = None,
) -> Dict[str, Any]:
    start_dt, end_dt = day_bounds_utc(
        window.start_date, window.end_date, window.tz_offset_minutes
    )
    days_analyzed = window.days

    # Events first: pause/sick days are excluded from every block, injury only
    # from training. The same events feed unlogged flags and data_quality.
    events_result = await db.execute(
        select(SynergyEvent).where(SynergyEvent.user_id == user.id)
    )
    all_events = list(events_result.scalars().all())
    window_events = events_in_window(all_events, window.start_date, window.end_date)
    paused_dates = paused_sick_dates(
        window_events, window.start_date, window.end_date
    )
    injured_dates = injury_dates(window_events, window.start_date, window.end_date)
    all_dates = window.dates()
    active_dates = [d for d in all_dates if d not in paused_dates]
    active_date_set = set(active_dates)
    effective_days = len(active_dates)

    # Meals: only valid completed photo meals on active local days.
    meal_result = await db.execute(
        select(Meal).where(
            Meal.user_id == user.id,
            Meal.eaten_at >= start_dt,
            Meal.eaten_at <= end_dt,
            Meal.status == MealStatus.COMPLETED,
        )
    )
    meals = list(meal_result.scalars().all())
    meals_by_day = group_valid_meals_by_day(meals, window, active_date_set)
    # Same canonical averages as the readiness widget and weight metrics:
    # full-day average (3+ meals) over valid days, with graceful fallback to
    # logged days when no full day exists yet.
    nutrition_summary = summarise_nutrition_days(meals_by_day, effective_days)
    valid_meal_days = nutrition_summary.valid_days
    valid_meals = [meal for day_meals in meals_by_day.values() for meal in day_meals]

    meals_logged_count = len(valid_meals)
    total_calories = sum(float(m.calories or 0) for m in valid_meals)
    total_fiber_g = sum(float(m.fiber_g or 0) for m in valid_meals)
    total_sugar_g = sum(float(m.sugar_g or 0) for m in valid_meals)
    total_sodium_mg = sum(float(m.sodium_mg or 0) for m in valid_meals)
    quality_values = [
        float(m.quality_score) for m in valid_meals if m.quality_score is not None
    ]
    avg_meal_quality_score = (
        sum(quality_values) / len(quality_values) if quality_values else 0.0
    )
    days_with_meals = nutrition_summary.days_with_meals
    day_denominator = nutrition_summary.avg_daily_denominator
    basis_meals = nutrition_summary.basis_meals
    avg_logged_calories = nutrition_summary.avg_logged_calories
    avg_period_calories = nutrition_summary.avg_period_calories
    avg_daily_calories = nutrition_summary.avg_daily_calories
    avg_daily_protein_g = (
        sum(float(m.protein_g or 0) for m in basis_meals) / day_denominator
        if day_denominator > 0
        else 0.0
    )
    avg_daily_carbs_g = (
        sum(float(m.carbs_g or 0) for m in basis_meals) / day_denominator
        if day_denominator > 0
        else 0.0
    )
    avg_daily_fat_g = (
        sum(float(m.fat_g or 0) for m in basis_meals) / day_denominator
        if day_denominator > 0
        else 0.0
    )

    fiber_g_per_1000_kcal = (
        round(total_fiber_g / total_calories * 1000, 2)
        if total_calories > 0
        else None
    )
    sugar_pct = (
        round(total_sugar_g * 4 / total_calories * 100, 2)
        if total_calories > 0
        else None
    )
    sodium_mg_per_day = (
        round(total_sodium_mg / effective_days, 2) if effective_days > 0 else 0.0
    )

    calorie_target_adherence_pct = (
        round(avg_daily_calories / user.target_calories * 100, 2)
        if user.target_calories and user.target_calories > 0
        else None
    )
    protein_target_adherence_pct = (
        round(avg_daily_protein_g / user.target_protein_g * 100, 2)
        if user.target_protein_g and user.target_protein_g > 0
        else None
    )

    # Workouts + exercises + completed sets.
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
    workout_validation = validate_workouts(
        workout_sessions,
        window,
        excluded_dates=paused_dates | injured_dates,
    )
    valid_sessions = workout_validation.valid_sessions
    total_workouts = workout_validation.total_workouts
    valid_workouts = len(valid_sessions)
    total_duration = sum(float(s.duration_seconds or 0) for s in valid_sessions)
    avg_duration_min = (
        (total_duration / 60.0 / valid_workouts) if valid_workouts > 0 else 0.0
    )

    exercise_names: set[str] = set()
    for session in valid_sessions:
        for exercise in (session.exercises or []):
            if getattr(exercise, "name", None):
                exercise_names.add(exercise.name)
    catalog_map: dict[str, str] = {}
    if exercise_names:
        catalog_result = await db.execute(
            select(ExerciseCatalog.name, ExerciseCatalog.muscle_group).where(
                ExerciseCatalog.name.in_(exercise_names)
            )
        )
        for name, muscle_group in catalog_result.all():
            if name not in catalog_map or catalog_map.get(name) is None:
                catalog_map[name] = muscle_group

    midpoint = start_dt + (end_dt - start_dt) / 2
    total_tonnage_kg = 0.0
    total_rpe_sum = 0.0
    rpe_count = 0
    first_half_tonnage = 0.0
    second_half_tonnage = 0.0
    first_half_sessions = 0
    second_half_sessions = 0
    sets_per_muscle_group: Dict[str, int] = {}
    muscle_groups_hit: Dict[str, int] = {}

    for session in valid_sessions:
        started = _as_utc(getattr(session, "started_at", None))
        session_tonnage = 0.0
        for exercise in (session.exercises or []):
            group = _translate_muscle_group(
                catalog_map.get(getattr(exercise, "name", None) or "") or OTHER_MUSCLE_GROUP
            )
            muscle_groups_hit[group] = muscle_groups_hit.get(group, 0) + 1
            # Warmup sets are not working volume: exclude them from sets,
            # tonnage and RPE just like the readiness workout validity does.
            for workout_set in completed_working_sets(exercise):
                sets_per_muscle_group[group] = sets_per_muscle_group.get(group, 0) + 1
                weight = getattr(workout_set, "weight_kg", None)
                reps = getattr(workout_set, "reps", None)
                if weight is not None and reps is not None and float(weight) > 0 and float(reps) > 0:
                    set_tonnage = float(weight) * float(reps)
                    total_tonnage_kg += set_tonnage
                    session_tonnage += set_tonnage
                rpe = getattr(workout_set, "rpe", None)
                if rpe is not None:
                    total_rpe_sum += float(rpe)
                    rpe_count += 1
        if session_tonnage > 0:
            if started is not None and started < midpoint:
                first_half_tonnage += session_tonnage
                first_half_sessions += 1
            else:
                second_half_tonnage += session_tonnage
                second_half_sessions += 1

    avg_rpe = (total_rpe_sum / rpe_count) if rpe_count > 0 else 0.0
    # Compare average tonnage per session in each half: summing raw tonnage
    # would show "progress" just because the second half had more workouts.
    if (
        first_half_sessions > 0
        and second_half_sessions > 0
        and first_half_tonnage > 0
    ):
        first_half_avg = first_half_tonnage / first_half_sessions
        second_half_avg = second_half_tonnage / second_half_sessions
        tonnage_trend_pct = round(
            (second_half_avg - first_half_avg) / first_half_avg * 100,
            2,
        )
    else:
        tonnage_trend_pct = None

    # Weight series / metrics.
    coverage = nutrition_summary.coverage
    required_weight_points = required_weight_points_for_window(
        window.days, effective_days
    )
    measurements_result = await db.execute(
        select(BodyMeasurement)
        .where(
            BodyMeasurement.user_id == user.id,
            BodyMeasurement.measured_on >= window.start_date - timedelta(days=10),
            BodyMeasurement.measured_on <= window.end_date,
        )
        .order_by(BodyMeasurement.measured_on.asc(), BodyMeasurement.id.asc())
    )
    measurements = list(measurements_result.scalars().all())
    weight_series = build_weight_series(
        measurements,
        window,
        required_weight_points,
        excluded_dates=paused_dates,
        # Same basis as readiness and the weight endpoint: average over fully
        # logged days (3+ meals), not the calendar average with zero-intake
        # days that biases adaptive TDEE low.
        avg_period_calories=nutrition_summary.avg_valid_day_calories,
        coverage=coverage,
        user=user,
    )

    unlogged_workouts = has_unlogged(
        window_events, "unlogged_workouts", window.start_date, window.end_date
    )
    unlogged_meals = has_unlogged(
        window_events, "unlogged_meals", window.start_date, window.end_date
    )
    if readiness is not None:
        data_quality = dict(readiness.data_quality)
    else:
        local_today = local_day_of(utcnow(), window.tz_offset_minutes)
        last_seen = getattr(user, "last_seen_at", None)
        last_seen_utc = _as_utc(last_seen)
        app_active = False
        if last_seen_utc is not None:
            try:
                last_seen_day = local_day_of(
                    last_seen_utc, window.tz_offset_minutes
                )
                # Match readiness: the report window is in the past, so today's
                # activity still counts as an active app user.
                app_active = window.start_date <= last_seen_day <= local_today
            except Exception:
                app_active = False
        training_days = [d for d in active_dates if d not in injured_dates]
        if len(training_days) < MIN_ACTIVE_DAYS:
            training_coverage = 1.0
        else:
            if window.days <= CALENDAR_WEEK_DAYS:
                required_workouts_fallback = min(
                    FULL_WORKOUTS_WEEK, len(training_days)
                )
            else:
                required_workouts_fallback = max(
                    2, math.ceil(0.4 * len(training_days))
                )
            training_coverage = round(
                min(1.0, valid_workouts / max(1, required_workouts_fallback)), 2
            )
        if app_active and valid_workouts == 0:
            suggested_checkin = "unlogged_workouts"
        elif app_active and meals_logged_count == 0:
            suggested_checkin = "unlogged_meals"
        else:
            suggested_checkin = None
        data_quality = {
            "app_active": app_active,
            "last_seen_at": (
                last_seen_utc.isoformat().replace("+00:00", "Z")
                if last_seen_utc is not None
                else None
            ),
            "nutrition_coverage": round(min(1.0, coverage), 2),
            "training_coverage": training_coverage,
            "weight_coverage": round(
                min(1.0, weight_series.counted_points / max(1, required_weight_points)),
                2,
            ),
            "unlogged_workouts": unlogged_workouts,
            "unlogged_meals": unlogged_meals,
            "duplicate_workouts": workout_validation.duplicate_workouts,
            "suggested_checkin": suggested_checkin,
        }
    data_quality["weight_intake_mismatch"] = weight_series.weight_intake_mismatch

    # Stored daily recaps and workout verdicts are the report's narrative
    # foundation: the synergy model synthesises them instead of re-reading raw
    # meals and sets alone. Missing summaries are simply absent (the raw
    # aggregates above still cover the period).
    daily_result = await db.execute(
        select(DailySummary)
        .where(
            DailySummary.user_id == user.id,
            DailySummary.date >= window.start_date,
            DailySummary.date <= window.end_date,
        )
        .order_by(DailySummary.date.asc())
    )
    daily_rows = list(daily_result.scalars().all())
    daily_items: List[Dict[str, Any]] = []
    for row in daily_rows:
        row_day = getattr(row, "date", None)
        if not isinstance(row_day, date) or row_day not in active_date_set:
            continue
        item = _daily_summary_item(row)
        if item is not None:
            daily_items.append(item)

    workout_items: List[Dict[str, Any]] = []
    for session in valid_sessions:
        item = _workout_summary_item(session, window.tz_offset_minutes)
        if item is not None:
            workout_items.append(item)
    workout_items.sort(key=lambda item: item.get("date") or "")

    aggregated = {
        "user_profile": {
            "goal": user.goal,
            "activity_level": user.activity_level,
            "weight_kg": user.weight_kg,
            "target_weight_kg": user.target_weight_kg,
            "target_calories": user.target_calories,
            "target_protein_g": user.target_protein_g,
        },
        "period_summary": {
            "days_analyzed": days_analyzed,
            "effective_days": effective_days,
            "period_days": window.days,
            "readiness": readiness.readiness if readiness is not None else 0,
            "confidence": readiness.confidence if readiness is not None else 0,
            "data_quality": data_quality,
            "nutrition": {
                "valid_days": len(valid_meal_days),
                "avg_logged_calories": round(avg_logged_calories, 2),
                "avg_period_calories": round(avg_period_calories, 2),
                "avg_valid_day_calories": round(
                    nutrition_summary.avg_valid_day_calories, 2
                ),
                "avg_daily_calories": round(avg_daily_calories, 2),
                "avg_daily_protein_g": round(avg_daily_protein_g, 2),
                "avg_daily_carbs_g": round(avg_daily_carbs_g, 2),
                "avg_daily_fat_g": round(avg_daily_fat_g, 2),
                "fiber_g_per_1000_kcal": fiber_g_per_1000_kcal,
                "sugar_pct": sugar_pct,
                "sodium_mg": sodium_mg_per_day,
                "calorie_target_adherence_pct": calorie_target_adherence_pct,
                "protein_target_adherence_pct": protein_target_adherence_pct,
                "avg_meal_quality_score": round(avg_meal_quality_score, 2),
                "meals_logged_count": meals_logged_count,
                "days_with_meals": days_with_meals,
            },
            "workouts": {
                "valid_workouts": valid_workouts,
                "total_workouts": total_workouts,
                "avg_duration_min": round(avg_duration_min, 2),
                "avg_workout_duration_min": round(avg_duration_min, 2),
                "total_tonnage_kg": round(total_tonnage_kg, 2),
                "tonnage_trend_pct": tonnage_trend_pct,
                "muscle_groups_hit": muscle_groups_hit,
                "sets_per_muscle_group": sets_per_muscle_group,
                "avg_rpe": round(avg_rpe, 2),
            },
            "weight": weight_series.to_dict(),
        },
        "daily_summaries": daily_items,
        "workout_summaries": workout_items,
        "summaries_used": {
            "daily": len(daily_items),
            "workouts": len(workout_items),
            "days_with_meals": days_with_meals,
            "valid_workouts": valid_workouts,
        },
    }
    return aggregated


def _fix_text_units(value: Any) -> Any:
    """Normalise common LLM unit slips (e.g. «кГц» instead of «ккал»)."""
    if isinstance(value, str):
        return value.replace("кГц", "ккал").replace("кгц", "ккал")
    if isinstance(value, list):
        return [_fix_text_units(item) for item in value]
    if isinstance(value, dict):
        return {key: _fix_text_units(item) for key, item in value.items()}
    return value


def _validate_synergy(result: Dict[str, Any]) -> Dict[str, Any]:
    """Check the model answer is a usable synergy verdict payload."""
    if not isinstance(result, dict):
        raise ValueError(f"Response must be a JSON object, got {type(result).__name__}")
    for field in REQUIRED_FIELDS:
        if field not in result:
            raise ValueError(f"Missing required field: {field}")
    result = _fix_text_units(result)
    result["overall_score"] = normalise_score(result["overall_score"])
    if not isinstance(result.get("verdict_headline"), str) or not result["verdict_headline"].strip():
        raise ValueError("verdict_headline must be a non-empty string")
    for list_field in ("key_findings", "growth_points", "risk_factors"):
        raw = result.get(list_field)
        if not isinstance(raw, list):
            raise ValueError(f"{list_field} must be a list")
        result[list_field] = [_normalise_finding(x) for x in raw if x is not None and str(x).strip()][:10]
    return result


def _synergy_score_ceiling(aggregated: Dict[str, Any]) -> int:
    """Compute the maximum permissible overall_score from objective data."""
    if not isinstance(aggregated, dict):
        return 10

    profile = aggregated.get("user_profile") or {}
    period = aggregated.get("period_summary") or {}
    if not isinstance(period, dict):
        return 10

    # A preliminary report is built on a partial week; it must not claim the
    # certainty of a full week even if the logged days look excellent.
    if period.get("report_level") == "preliminary":
        return 7

    nut = period.get("nutrition") or {}
    work = period.get("workouts") or {}
    lifestyle = period.get("lifestyle") or {}

    target_calories = profile.get("target_calories")
    avg_calories = nut.get("avg_daily_calories", nut.get("avg_logged_calories", 0)) or 0
    weight_kg = profile.get("weight_kg")
    avg_protein = nut.get("avg_daily_protein_g", 0) or 0
    goal = (profile.get("goal") or "").lower()
    valid_workouts = work.get("valid_workouts", work.get("total_workouts", 0)) or 0
    tonnage_trend_pct = work.get("tonnage_trend_pct")
    tonnage_known = tonnage_trend_pct is not None
    days_analyzed = period.get("days_analyzed", 14) or 14
    avg_sleep = lifestyle.get("avg_sleep_hours")

    if not target_calories or target_calories <= 0 or not weight_kg or weight_kg <= 0:
        return 10

    is_gain = goal in ("gain", "surplus", "muscle_gain")

    cal_deficit_pct = 0.0
    if avg_calories > 0:
        cal_deficit_pct = (1 - avg_calories / target_calories) * 100
    else:
        cal_deficit_pct = 100.0

    protein_per_kg = avg_protein / weight_kg
    cal_excess_pct = max(0.0, -cal_deficit_pct)

    if is_gain and valid_workouts == 0:
        return 2
    if cal_deficit_pct > 30 or cal_excess_pct > 30 or protein_per_kg < 1.0:
        return 2
    if cal_deficit_pct > 20 or cal_excess_pct > 20 or protein_per_kg < 1.4:
        return 4
    # Strict upper bound: 1.8 g/kg is the app's own maintain/gain target and
    # must fall through to the 7/10 branches, not be capped at 6.
    if abs(cal_deficit_pct) <= 15 and 1.4 <= protein_per_kg < 1.8:
        return 6

    is_excellent = (
        abs(cal_deficit_pct) <= 3
        and 1.9 <= protein_per_kg <= 2.2
        and valid_workouts > 0
        and tonnage_known
        and tonnage_trend_pct is not None
        and tonnage_trend_pct > 2
        and avg_sleep is not None
        and avg_sleep >= 7
    )
    if is_excellent:
        return 10

    if (
        abs(cal_deficit_pct) <= 10
        and 1.8 <= protein_per_kg <= 2.2
        and valid_workouts > 0
        and tonnage_known
        and tonnage_trend_pct is not None
        and tonnage_trend_pct > 0
    ):
        return 7

    ceiling = 10
    if cal_deficit_pct > 15 or cal_excess_pct > 15:
        ceiling = 7
    elif is_gain and protein_per_kg < 1.6:
        ceiling = 7
    elif (
        tonnage_known
        and tonnage_trend_pct is not None
        and days_analyzed >= 14
        and tonnage_trend_pct <= 0
    ):
        ceiling = min(ceiling, 7)
    return ceiling


def _calibrate_synergy_score(score: Any, aggregated: Dict[str, Any]) -> float:
    raw = normalise_score(score)
    ceiling = _synergy_score_ceiling(aggregated)
    return min(raw, ceiling)


def _resolve_period_type(period_days: Optional[int], start_date: Optional[date], end_date: Optional[date]) -> str:
    """Derive the period_type label used for storage and rate limiting."""
    if start_date is not None and end_date is not None:
        return "custom"
    if start_date is not None or end_date is not None:
        return "custom"
    if period_days is not None:
        if period_days >= 30:
            return "month"
        return "week"
    return "week"


async def _get_latest_synergy(
    db: AsyncSession,
    user_id: int,
    period_type: str,
    period_days: Optional[int] = None,
    start_date: Optional[date] = None,
    end_date: Optional[date] = None,
) -> Optional[PeriodSummary]:
    """Most recent synergy row for the user and period, or None.

    Presets are keyed by `period_days` as well as `period_type`, so a 14-day
    report never answers a 7-day request. Custom windows match exact dates.
    """
    conditions = [
        PeriodSummary.user_id == user_id,
        PeriodSummary.period_type == period_type,
    ]
    if start_date is not None:
        conditions.append(PeriodSummary.start_date == start_date)
    if end_date is not None:
        conditions.append(PeriodSummary.end_date == end_date)
    is_preset = start_date is None and end_date is None and period_type in ("week", "month")
    if is_preset and period_days is not None:
        conditions.append(PeriodSummary.period_days == period_days)

    result = await db.execute(
        select(PeriodSummary)
        .where(*conditions)
        .order_by(PeriodSummary.created_at.desc())
        .limit(1)
    )
    rows = result.scalars().all()
    return rows[0] if rows else None


def _report_matches_window(latest: Optional[PeriodSummary], window: Any) -> bool:
    if latest is None or window is None:
        return True
    row_start = getattr(latest, "start_date", None)
    row_end = getattr(latest, "end_date", None)
    if row_start is None or row_end is None:
        # Legacy rows did not always carry dates; keep the old cooldown
        # behaviour rather than ignoring a recent legacy report.
        return True
    return row_start == window.start_date and row_end == window.end_date


def _report_level_of(latest: Optional[PeriodSummary]) -> str:
    if latest is None:
        return "full"
    try:
        payload = json.loads(getattr(latest, "payload_json", None) or "{}")
    except (TypeError, ValueError):
        payload = {}
    level = payload.get("report_level") if isinstance(payload, dict) else None
    return level if level in ("full", "preliminary") else "full"


def _check_synergy_rate_limit(
    latest: Optional[PeriodSummary],
    window: Any = None,
) -> Optional[PeriodSummary]:
    if latest is None:
        return None
    if window is not None and not _report_matches_window(latest, window):
        # A report for an older calendar week must not block the new week's
        # report just because it was created less than 7 days ago.
        return None
    now = utcnow()
    created = _as_utc(latest.created_at)
    if created is None:
        return None
    next_available = created + timedelta(days=SYNERGY_RATE_LIMIT_DAYS)
    if now < next_available:
        return latest
    return None


def _force_too_soon(latest: Optional[PeriodSummary]) -> bool:
    if latest is None:
        return False
    created = _as_utc(latest.created_at)
    if created is None:
        return False
    return (utcnow() - created) < SYNERGY_FORCE_MIN_INTERVAL


async def _persist_synergy(
    db: AsyncSession,
    user: User,
    period_type: str,
    start_date: date,
    end_date: date,
    response: Dict[str, Any],
) -> PeriodSummary:
    """Append a new synergy verdict row without overwriting previous analyses."""
    record = PeriodSummary(
        user_id=user.id,
        period_type=period_type,
        start_date=start_date,
        end_date=end_date,
        summary_text=response.get("verdict", {}).get("headline", ""),
        overall_score=response.get("verdict", {}).get("overall_score"),
        payload_json=json.dumps(response, ensure_ascii=False, default=_json_default),
        ai_persona=user.ai_persona,
        period_days=response.get("period_days"),
        readiness=response.get("readiness"),
        confidence=response.get("confidence"),
    )
    db.add(record)
    await db.flush()
    return record


def _json_default(obj: Any) -> Any:
    if isinstance(obj, (datetime, date)):
        return obj.isoformat()
    if isinstance(obj, set):
        return list(obj)
    return str(obj)


async def run_ai_synergy(
    db: AsyncSession,
    user: User,
    avg_sleep_hours: Optional[float] = None,
    period_days: Optional[int] = None,
    start_date: Optional[date] = None,
    end_date: Optional[date] = None,
    tz_offset_minutes: int = 0,
    force: bool = False,
    window: Optional[PeriodWindow] = None,
    readiness: Optional[ReadinessResult] = None,
) -> Dict[str, Any]:
    if window is None:
        window = build_period_window(
            period_days=period_days if period_days is not None else 7,
            start_date=start_date,
            end_date=end_date,
            tz_offset_minutes=tz_offset_minutes,
        )
    is_custom = (
        window.is_custom or start_date is not None or end_date is not None
    )
    period_type = "custom" if is_custom else _resolve_period_type(window.days, None, None)

    # Preflight: only ready windows may produce/buy a full report. `force` does
    # not bypass this check; a cached stale report is still returned by GET.
    if readiness is None:
        readiness = await compute_synergy_readiness(db, user, window=window)
    if readiness.status != "ready":
        raise SynergyNotReady(readiness)

    latest = await _get_latest_synergy(
        db,
        user.id,
        period_type,
        period_days=None if is_custom else window.days,
        start_date=window.start_date if is_custom else None,
        end_date=window.end_date if is_custom else None,
    )

    readiness_level = getattr(readiness, "report_level", "full") or "full"
    if force and _force_too_soon(latest):
        force = False
    # A preliminary report for this exact week can be upgraded to a full one
    # once the user fills the missing days; that is the only in-week refresh.
    if (
        not force
        and readiness_level == "full"
        and _report_level_of(latest) == "preliminary"
        and _report_matches_window(latest, window)
    ):
        force = True
    cached_report = None if force else _check_synergy_rate_limit(latest, window=window)
    if cached_report is not None:
        payload = json.loads(cached_report.payload_json or "{}")
        return payload

    aggregated = await _aggregate_period_data(
        db, user, window, readiness=readiness,
    )
    aggregated["period_summary"]["report_level"] = readiness_level

    if avg_sleep_hours is not None:
        aggregated["period_summary"]["lifestyle"] = {"avg_sleep_hours": float(avg_sleep_hours)}
    else:
        aggregated["period_summary"]["lifestyle"] = {"avg_sleep_hours": None}

    prompt = build_synergy_prompt(user, aggregated, avg_sleep_hours)

    try:
        result = await run_text_cascade(
            prompt=prompt,
            validate=_validate_synergy,
            log_prefix="[AI Synergy]",
            timeout=SYNERGY_TASK_TIMEOUT,
        )
    except Exception as e:
        logger.exception(f"AI synergy failed: {e}")
        raise

    verdict = dict(result)
    overall_score = _calibrate_synergy_score(verdict.get("overall_score"), aggregated)

    resolved_start_date = window.start_date
    resolved_end_date = window.end_date
    period_summary = aggregated["period_summary"]
    tonnage_trend = period_summary["workouts"]["tonnage_trend_pct"]
    workouts_summary = period_summary["workouts"]
    valid_workouts = workouts_summary.get(
        "valid_workouts", workouts_summary.get("total_workouts", 0)
    )
    metrics_snapshot = {
        "avg_calories": round(period_summary["nutrition"]["avg_daily_calories"]),
        "avg_protein": round(period_summary["nutrition"]["avg_daily_protein_g"]),
        "valid_workouts": valid_workouts,
        "tonnage_trend": "—" if tonnage_trend is None else f"{tonnage_trend:+.1f}%",
    }

    response = {
        "success": True,
        "status": "ready",
        "readiness": readiness.readiness,
        "confidence": readiness.confidence,
        "report_level": readiness_level,
        "prompt_version": SYNERGY_PROMPT_VERSION,
        "analyzed_at": utcnow(),
        "period_days": window.days,
        "period_type": period_type,
        "start_date": resolved_start_date,
        "end_date": resolved_end_date,
        "metrics_snapshot": metrics_snapshot,
        "data_quality": period_summary.get("data_quality", {}),
        "weight": period_summary.get("weight"),
        "daily_summaries": aggregated.get("daily_summaries") or [],
        "workout_summaries": aggregated.get("workout_summaries") or [],
        "summaries_used": aggregated.get("summaries_used") or {},
        "verdict": {
            "headline": strip_emojis(str(verdict.get("verdict_headline", "")))[:120],
            "overall_score": overall_score,
            "key_findings": [f for f in (verdict.get("key_findings") or []) if isinstance(f, dict)][:10],
            "growth_points": [f for f in (verdict.get("growth_points") or []) if isinstance(f, dict)][:10],
            "risk_factors": [f for f in (verdict.get("risk_factors") or []) if isinstance(f, dict)][:10],
            "nutrition_adjustment": strip_emojis(str(verdict.get("nutrition_adjustment", "")))[:800],
            "workout_adjustment": strip_emojis(str(verdict.get("workout_adjustment", "")))[:800],
            "ai_persona": user.ai_persona,
        },
    }

    await _persist_synergy(
        db,
        user,
        period_type,
        resolved_start_date,
        resolved_end_date,
        response,
    )
    await db.commit()

    return response
