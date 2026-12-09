"""AI Synergy service - cross-analysis of nutrition and workouts."""

import asyncio
import json
import logging
from datetime import datetime, timedelta, timezone, date
from typing import Any, Dict, Optional

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import (
    Meal,
    MealStatus,
    PeriodSummary,
    User,
    WorkoutSession,
    WorkoutSessionExercise,
    WorkoutSessionStatus,
    WorkoutSet,
    ExerciseCatalog,
)
from app.services.ai_vision import (
    normalise_score,
    normalize_persona,
    run_text_cascade,
    strip_emojis,
    sanitize_persona_text,
)
from app.services.nutrition import utcnow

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


def _translate_muscle_group(value: Any) -> str:
    key = " ".join(str(value or "").split()).lower()
    if not key:
        return OTHER_MUSCLE_GROUP
    return MUSCLE_GROUP_LABELS.get(key, key)


PERSONA_PROMPTS = {
    "kind": (
        "Ты — добрый эксперт по спортивной нутрициологии и силовой подготовке. "
        "Говори тепло, поддерживающе и конструктивно."
    ),
    "strict": (
        "Ты — строгий эксперт по спортивной нутрициологии и силовой подготовке. "
        "Говори коротко, по делу и без уступок."
    ),
    "sarcastic": (
        "Ты — эксперт в духе Джарвиса: спокойный, умный, с сухим английским юмором. "
        "Ирония направлена на подходы и привычки, а не на человека."
    ),
    "custom": (
        "Ты — эксперт по спортивной нутрициологии и силовой подготовке. "
        "Стиль общения пользователь задаёт сам."
    ),
}
DEFAULT_PERSONA = "kind"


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
    persona_key = normalize_persona(user.ai_persona)
    persona_text = sanitize_persona_text(user.ai_persona_custom_text)
    persona_line = (
        f"Персонализация: {PERSONA_PROMPTS[persona_key]}"
        + (
            f' Пользовательский стиль: "{persona_text}". '
            if persona_key == "custom" and persona_text
            else ""
        )
        + " Персона влияет только на тон формулировок: стилистика ответа и уровень детализации. "
        "Все правила анализа, оценки (overall_score) и JSON-контракта действуют при любой персоне."
    )

    days_analyzed = aggregated.get("period_summary", {}).get("days_analyzed", 14) if isinstance(aggregated, dict) else 14
    sleep_str = f"{avg_sleep_hours} часов" if avg_sleep_hours is not None else "данные о сне отсутствуют"

    prompt = f"""Ты — ведущий эксперт по спортивной нутриционологии и силовой подготовке, обладающий знаниями на уровне элитного тренера и спортивного питателя. Твоя задача — провести глубокий перекрёстный анализ данных пользователя за последние {days_analyzed} дней (питание, тренировки, антропометрия, сон) и выявить скрытые причины стагнации или точки прорыва.

{persona_line}

Правила анализа (обязательны):
1. Сопоставь реальное потребление калорий и белка с целью пользователя (набор массы / похудение / поддержание).
2. Оцени связь между качеством питания и силовыми результатами (тоннаж, RPE, прогресс по весам): объясни причинно-следственную связь между дефицитом/профицитом калорий, уровнем белка и динамикой тоннажа и интенсивности тренировок.
3. Учти влияние сна ({sleep_str}) на восстановление и RPE: объясни, как сон влияет на результаты тренировок и прогресс.
4. Прогноз: объясни, почему текущие метрики приведут к предсказанным результатам через 2–4 недели, и какие изменения дадут ускоренный прогресс.
5. Дай конструктивные, научно обоснованные и при этом практичные рекомендации без воды.

=== ИНСТРУКЦИИ ПО ОЦЕНКЕ (overall_score) ===
Оценка должна честно отражать баланс питания и тренировок. Используй полный диапазон 1–10:
- 1–2: Критический дефицит калорий (>30% ниже цели) ИЛИ белок <1.0 г/кг веса ИЛИ полное отсутствие тренировок при цели набора массы.
- 3–4: Сильный дефицит калорий (20–30% ниже цели) ИЛИ белок 1.0–1.4 г/кг ИЛИ сильный перекос по макронутриентам (жиры/углеводы >40% от цели) ИЛИ тренировки есть, но объём/интенсивность не соответствуют цели.
- 5–6: Умеренные отклонения: калории ±15% от цели, белок 1.4–1.8 г/кг, тренировки регулярны, но прогресс по тоннажу стагнирует.
- 7: Хороший баланс: калории ±10% от цели, белок 1.8–2.2 г/кг, тренировки систематичны, тоннаж растёт.
- 8–9: Отличная синергия: калории и белок в цели, макросы сбалансированы, тоннаж прогрессирует, RPE в норме, сон 7+ ч.
- 10: Идеальное выполнение: все метрики в зелёной зоне, прогресс по весам стабилен, восстановление оптимально.

НИКОГДА не ставь 8–10 при дефиците калорий >15% или белке <1.6 г/кг (для цели набора) или при отсутствии прогресса тоннажа за 2+ недели.

    Данные пользователя:
{json.dumps(aggregated, ensure_ascii=False, indent=2)}

Формат ответа (строго валидный JSON):
{{
  "verdict_headline": "Краткий вердикт синергии (до 10 слов)",
  "overall_score": 8.5,
  "key_findings": [
    {{ "text": "Пункт анализа 1...", "tone": "success" }},
    {{ "text": "Пункт анализа 2...", "tone": "warning" }}
  ],
  "growth_points": [
    {{ "text": "Точка роста 1 (что улучшить)...", "tone": "warning" }}
  ],
  "risk_factors": [
    {{ "text": "Риск или узкое место 1...", "tone": "risk" }}
  ],
  "nutrition_adjustment": "Комплексная рекомендация по питанию под тренировочный план",
  "workout_adjustment": "Рекомендация по тренировкам под текущий рацион"
}}

Правила разметки tone для каждого массива:
- key_findings: "success" для позитивных выводов (соответствие цели, рост тоннажа, хорошее качество питания),
  "warning" для нейтральных/информационных выводов, "risk" для выявленных проблем (дефицит калорий/белка, стагнация).
- growth_points: всегда "warning" (область для улучшения), "risk" только если проблема критическая.
- risk_factors: всегда "risk".

Ответ должен быть только валидным JSON без комментариев.
"""
    return prompt


VALID_TONES = ("success", "warning", "risk")


def _normalise_finding(item: Any) -> Dict[str, str]:
    """Coerce one LLM finding entry into a {text, tone} dict.

    The model is expected to return objects already, but it can emit a plain
    string. We fall back to "warning" for any unparseable shape so a bad response
    never breaks rendering.
    """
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


async def _aggregate_period_data(
    db: AsyncSession,
    user: User,
    period_days: int = 14,
    tz_offset_minutes: int = 0,
    start_dt: Optional[datetime] = None,
    end_dt: Optional[datetime] = None,
) -> Dict[str, Any]:
    now = utcnow()
    # A custom window overrides the preset day count; otherwise fall back to
    # "last N days ending now".
    if start_dt is None:
        start_dt = now - timedelta(days=period_days)
    if end_dt is None:
        end_dt = now
    # days_analyzed drives the prompt and the response label: it is the span
    # actually inspected, not the requested preset (a custom range can be any
    # number of days long).
    days_analyzed = max(1, (end_dt - start_dt).days)

    # Meals. The daily figures must be per *day*, not per *meal*: a single
    # `avg(Meal.calories)` divides by the number of meal rows, so a day of three
    # 500 kcal dishes reads as 500 kcal instead of 1500. Sum the period, then
    # divide by the number of calendar days that actually carry a meal.
    meal_result = await db.execute(
        select(
            func.count(Meal.id),
            func.coalesce(func.sum(Meal.calories), 0),
            func.coalesce(func.sum(Meal.protein_g), 0),
            func.coalesce(func.sum(Meal.carbs_g), 0),
            func.coalesce(func.sum(Meal.fat_g), 0),
            func.coalesce(func.avg(Meal.quality_score), 0),
            func.count(func.distinct(func.date(Meal.eaten_at))),
        ).where(
            Meal.user_id == user.id,
            Meal.eaten_at >= start_dt,
            Meal.eaten_at <= end_dt,
            Meal.status == MealStatus.COMPLETED,
        )
    )
    mr = meal_result.one()
    meals_logged_count = int(mr[0] or 0)
    total_calories = float(mr[1] or 0)
    total_protein_g = float(mr[2] or 0)
    total_carbs_g = float(mr[3] or 0)
    total_fat_g = float(mr[4] or 0)
    avg_meal_quality_score = float(mr[5] or 0) if mr[5] else 0.0
    days_with_meals = int(mr[6] or 0)

    # Per-day averages: divide the period totals by the days that carry meals so
    # the figure is a real daily intake. When no day carries a meal the totals
    # are zero anyway, so the denominator only guards the division.
    day_denominator = days_with_meals if days_with_meals > 0 else days_analyzed
    avg_daily_calories = (total_calories / day_denominator) if day_denominator else 0.0
    avg_daily_protein_g = (total_protein_g / day_denominator) if day_denominator else 0.0
    avg_daily_carbs_g = (total_carbs_g / day_denominator) if day_denominator else 0.0
    avg_daily_fat_g = (total_fat_g / day_denominator) if day_denominator else 0.0

    # For target adherence, the per-day average is compared against the daily target.
    calorie_target_adherence_pct = (
        (avg_daily_calories / user.target_calories * 100) if user.target_calories and user.target_calories > 0 else 0.0
    )
    protein_target_adherence_pct = (
        (avg_daily_protein_g / user.target_protein_g * 100) if user.target_protein_g and user.target_protein_g > 0 else 0.0
    )

    # Workouts - completed
    workout_result = await db.execute(
        select(WorkoutSession).where(
            WorkoutSession.user_id == user.id,
            WorkoutSession.status == WorkoutSessionStatus.COMPLETED,
            WorkoutSession.started_at >= start_dt,
            WorkoutSession.started_at <= end_dt,
        )
    )
    workouts = list(workout_result.scalars().all())

    total_workouts = len(workouts)
    total_duration = sum(w.duration_seconds or 0 for w in workouts)
    avg_workout_duration_min = (total_duration / 60.0 / total_workouts) if total_workouts > 0 else 0.0

    # Tonnage, RPE and muscle groups in two grouped queries instead of a
    # per-workout N+1. The sets query joins through to the session so each set
    # carries the session's start time, which is what splits the period in half
    # for the tonnage trend below.
    midpoint = start_dt + (end_dt - start_dt) / 2

    total_tonnage_kg = 0.0
    total_rpe_sum = 0.0
    rpe_count = 0
    first_half_tonnage = 0.0
    second_half_tonnage = 0.0

    sets_result = await db.execute(
        select(
            WorkoutSet.weight_kg,
            WorkoutSet.reps,
            WorkoutSet.rpe,
            WorkoutSession.started_at,
        )
        .join(WorkoutSessionExercise, WorkoutSet.exercise_id == WorkoutSessionExercise.id)
        .join(WorkoutSession, WorkoutSessionExercise.session_id == WorkoutSession.id)
        .where(
            WorkoutSession.user_id == user.id,
            WorkoutSession.status == WorkoutSessionStatus.COMPLETED,
            WorkoutSession.started_at >= start_dt,
            WorkoutSession.started_at <= end_dt,
        )
    )
    for weight, reps, rpe, started_at in sets_result.all():
        if weight and reps:
            set_tonnage = weight * reps
            total_tonnage_kg += set_tonnage
            started = _as_utc(started_at)
            if started is not None and started < midpoint:
                first_half_tonnage += set_tonnage
            else:
                second_half_tonnage += set_tonnage
        if rpe is not None:
            total_rpe_sum += float(rpe)
            rpe_count += 1

    # Muscle groups from exercises, one query for every session in the window.
    muscle_groups_hit: Dict[str, int] = {}
    ex_result = await db.execute(
        select(WorkoutSessionExercise.name, ExerciseCatalog.muscle_group)
        .join(WorkoutSession, WorkoutSessionExercise.session_id == WorkoutSession.id)
        .outerjoin(ExerciseCatalog, ExerciseCatalog.name == WorkoutSessionExercise.name)
        .where(
            WorkoutSession.user_id == user.id,
            WorkoutSession.status == WorkoutSessionStatus.COMPLETED,
            WorkoutSession.started_at >= start_dt,
            WorkoutSession.started_at <= end_dt,
        )
    )
    for _name, mg in ex_result.all():
        group = _translate_muscle_group(mg or OTHER_MUSCLE_GROUP)
        muscle_groups_hit[group] = muscle_groups_hit.get(group, 0) + 1

    avg_rpe = (total_rpe_sum / rpe_count) if rpe_count > 0 else 0.0

    # Real tonnage trend: compare the tonnage of the second half of the window
    # against the first half. Undefined (0.0) only when one half carries no
    # weighted sets, so a partial period never invents a trend.
    if first_half_tonnage > 0 and second_half_tonnage > 0:
        tonnage_trend_pct = (second_half_tonnage - first_half_tonnage) / first_half_tonnage * 100
    else:
        tonnage_trend_pct = 0.0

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
            "nutrition": {
                "avg_daily_calories": round(avg_daily_calories, 2),
                "avg_daily_protein_g": round(avg_daily_protein_g, 2),
                "avg_daily_carbs_g": round(avg_daily_carbs_g, 2),
                "avg_daily_fat_g": round(avg_daily_fat_g, 2),
                "calorie_target_adherence_pct": round(calorie_target_adherence_pct, 2),
                "protein_target_adherence_pct": round(protein_target_adherence_pct, 2),
                "avg_meal_quality_score": round(avg_meal_quality_score, 2),
                "meals_logged_count": meals_logged_count,
                "days_with_meals": days_with_meals,
            },
            "workouts": {
                "total_workouts": total_workouts,
                "avg_workout_duration_min": round(avg_workout_duration_min, 2),
                "total_tonnage_kg": round(total_tonnage_kg, 2),
                "tonnage_trend_pct": round(tonnage_trend_pct, 2),
                "muscle_groups_hit": muscle_groups_hit,
                "avg_rpe": round(avg_rpe, 2),
            },
        },
    }
    return aggregated


def _validate_synergy(result: Dict[str, Any]) -> Dict[str, Any]:
    """Check the model answer is a usable synergy verdict payload."""
    if not isinstance(result, dict):
        raise ValueError(f"Response must be a JSON object, got {type(result).__name__}")
    for field in REQUIRED_FIELDS:
        if field not in result:
            raise ValueError(f"Missing required field: {field}")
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
    """Compute the maximum permissible overall_score from objective data.

    Implements the tier-based caps and hard-rule caps from the synergy prompt:

    Tier-based (checked from most severe to least):
      - Critical (>30% deficit, protein <1.0 g/kg, or gain goal with zero
        workouts) → ceiling 2.
      - Strong (20–30% deficit, or protein 1.0–1.4 g/kg) → ceiling 4.
      - Moderate (±15% calories, protein 1.4–1.8 g/kg) → ceiling 6.
      - Excellent (tight caloric match, protein 1.9–2.2, tonnage strongly
        trending, sleep ≥7 h) → ceiling 10.
      - Good balance (±10% calories, protein 1.8–2.2, tonnage growing)
        → ceiling 7.
      - Otherwise → ceiling 10.

    Hard-rule caps (anything above 7 is reined in to 7):
      - Calorie deficit >15% below target.
      - Protein <1.6 g/kg for a gain goal.
      - Tonnage trend ≤0 over 2+ weeks of data.
    """
    if not isinstance(aggregated, dict):
        return 10

    profile = aggregated.get("user_profile") or {}
    period = aggregated.get("period_summary") or {}
    if not isinstance(period, dict):
        return 10

    nut = period.get("nutrition") or {}
    work = period.get("workouts") or {}
    lifestyle = period.get("lifestyle") or {}

    target_calories = profile.get("target_calories")
    avg_calories = nut.get("avg_daily_calories", 0) or 0
    weight_kg = profile.get("weight_kg")
    avg_protein = nut.get("avg_daily_protein_g", 0) or 0
    goal = (profile.get("goal") or "").lower()
    total_workouts = work.get("total_workouts", 0) or 0
    tonnage_trend_pct = work.get("tonnage_trend_pct", 0) or 0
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

    # --- Tier-based ceilings (most severe first) ---
    if cal_deficit_pct > 30 or protein_per_kg < 1.0 or (is_gain and total_workouts == 0):
        return 2
    if cal_deficit_pct > 20 or protein_per_kg < 1.4:
        return 4
    if abs(cal_deficit_pct) <= 15 and 1.4 <= protein_per_kg <= 1.8:
        return 6

    is_excellent = (
        abs(cal_deficit_pct) <= 3
        and 1.9 <= protein_per_kg <= 2.2
        and total_workouts > 0
        and tonnage_trend_pct > 2
        and avg_sleep is not None
        and avg_sleep >= 7
    )
    if is_excellent:
        return 10

    if abs(cal_deficit_pct) <= 10 and 1.8 <= protein_per_kg <= 2.2 and total_workouts > 0 and tonnage_trend_pct > 0:
        return 7

    # --- Fallback: none of the tiers above matched ---
    ceiling = 10
    if cal_deficit_pct > 15:
        ceiling = 7
    elif is_gain and protein_per_kg < 1.6:
        ceiling = 7
    elif days_analyzed >= 14 and tonnage_trend_pct <= 0:
        ceiling = 7

    return ceiling


def _calibrate_synergy_score(score: Any, aggregated: Dict[str, Any]) -> float:
    """Clamp the LLM-derived overall_score to the data-derived ceiling.

    The LLM may propose an optimistic 8–10 even when the objective data
    doesn't support it.  This enforces the ceiling from
    ``_synergy_score_ceiling`` so the published score never overstates
    the user's actual nutrition / training balance.
    """
    raw = normalise_score(score)
    ceiling = _synergy_score_ceiling(aggregated)
    return min(raw, ceiling)


def _resolve_period_type(period_days: Optional[int], start_date: Optional[date], end_date: Optional[date]) -> str:
    """Derive the period_type label used for storage and rate limiting.

    Any explicit date range is its own bucket (keyed further by its exact
    dates in `_get_latest_synergy`). Presets keep the 14-day/"week" and
    30-day/"month" buckets. Earlier this mapped a short custom range to
    "month", which let a custom report and the 30-day preset collide on the
    same bucket and made the 30-day view serve an unrelated report.
    """
    if start_date is not None and end_date is not None:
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
    start_date: Optional[date] = None,
    end_date: Optional[date] = None,
) -> Optional[PeriodSummary]:
    """Most recent synergy row for the user and period, or None.

    Keyed by `period_type`, and - when a custom window is given - by the exact
    `start_date`/`end_date` as well, so two different custom ranges never
    collide on the same bucket. `created_at DESC LIMIT 1` keeps the newest row
    of the matched bucket.
    """
    conditions = [
        PeriodSummary.user_id == user_id,
        PeriodSummary.period_type == period_type,
    ]
    if start_date is not None:
        conditions.append(PeriodSummary.start_date == start_date)
    if end_date is not None:
        conditions.append(PeriodSummary.end_date == end_date)

    # Preset buckets may contain legacy rows written by the old scheme that
    # mapped a short custom range to "month". Fetch a few newest rows so the
    # preset lookup can skip one whose real span is not the preset's, instead of
    # serving an unrelated 7-day report as "30 days".
    is_preset = start_date is None and end_date is None and period_type in ("week", "month")
    limit = 10 if is_preset else 1
    result = await db.execute(
        select(PeriodSummary)
        .where(*conditions)
        .order_by(PeriodSummary.created_at.desc())
        .limit(limit)
    )
    rows = result.scalars().all()
    if not rows:
        return None
    if not is_preset:
        return rows[0]

    expect_month = period_type == "month"
    for row in rows:
        days = None
        try:
            payload = json.loads(row.payload_json or "{}")
            if isinstance(payload, dict):
                days = payload.get("period_days")
        except (TypeError, ValueError):
            days = None
        if days is None and row.start_date and row.end_date:
            days = max(1, (row.end_date - row.start_date).days)
        if days is None:
            continue
        if expect_month and days >= 28:
            return row
        if not expect_month and days < 28:
            return row
    # No row proves the expected span (old data without period_days): fall back
    # to the newest one rather than pretending the bucket is empty.
    return rows[0]


def _check_synergy_rate_limit(latest: Optional[PeriodSummary]) -> Optional[PeriodSummary]:
    """Check if the cooldown window has elapsed.

    Returns the latest PeriodSummary if within cooldown (cached report should be returned),
    None if cooldown has elapsed or no prior report exists (new analysis should run).
    """
    if latest is None:
        return None
    now = utcnow()
    next_available = latest.created_at + timedelta(days=SYNERGY_RATE_LIMIT_DAYS)
    if now < next_available:
        return latest
    return None


def _force_too_soon(latest: Optional[PeriodSummary]) -> bool:
    """True when a forced run is requested but the last report is too recent.

    `force` skips the 7-day cooldown, so without this guard a user could loop
    forced runs and trigger unbounded LLM work. The short floor keeps the manual
    recompute responsive while capping cost; a too-soon forced run falls back to
    the cached report.
    """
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
    )
    db.add(record)
    await db.flush()
    return record


def _json_default(obj: Any) -> Any:
    """Fallback for json.dumps so datetime / date values serialize cleanly."""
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
) -> Dict[str, Any]:
    now = utcnow()
    # Validate custom date range: max 90 days
    if start_date is not None and end_date is not None:
        if (end_date - start_date).days > 90:
            raise ValueError("Пользовательский диапазон дат не может превышать 90 дней")

    # A custom date range takes precedence over the preset day count; an
    # explicit period_days falls back to the preset, which itself defaults to 14.
    start_dt = end_dt = None
    if start_date is not None:
        start_dt = datetime.combine(start_date, datetime.min.time(), tzinfo=timezone.utc)
    if end_date is not None:
        end_dt = datetime.combine(end_date, datetime.max.time(), tzinfo=timezone.utc)
        if end_dt > now:
            end_dt = now

    if period_days is None:
        if start_dt is not None and end_dt is not None:
            period_days = max(1, (end_dt - start_dt).days)
        else:
            period_days = 14

    period_type = _resolve_period_type(period_days, start_date, end_date)
    latest = await _get_latest_synergy(db, user.id, period_type, start_date, end_date)

    # Check rate limit - returns cached report if within cooldown, None if new analysis needed.
    # `force` (the manual "Пересчитать" trigger) skips the 7-day cooldown, but a
    # short non-bypassable floor (SYNERGY_FORCE_MIN_INTERVAL) still applies: a
    # forced run requested too soon after the last one falls back to the cached
    # report so forced requests cannot be looped into unbounded LLM work.
    if force and _force_too_soon(latest):
        force = False
    cached_report = None if force else _check_synergy_rate_limit(latest)
    if cached_report is not None:
        # Return cached report without running LLM
        import json
        payload = json.loads(cached_report.payload_json)
        return payload

    aggregated = await _aggregate_period_data(
        db, user, period_days, tz_offset_minutes, start_dt=start_dt, end_dt=end_dt,
    )

    if avg_sleep_hours is not None:
        aggregated["period_summary"]["lifestyle"] = {"avg_sleep_hours": float(avg_sleep_hours)}
    else:
        aggregated["period_summary"]["lifestyle"] = {"avg_sleep_hours": None}

    prompt = build_synergy_prompt(user, aggregated, avg_sleep_hours)

    try:
        result = await asyncio.wait_for(
            run_text_cascade(
                prompt=prompt,
                validate=_validate_synergy,
                log_prefix="[AI Synergy]",
            ),
            timeout=SYNERGY_TASK_TIMEOUT,
        )
    except Exception as e:
        logger.exception(f"AI synergy failed: {e}")
        raise

    verdict = dict(result)

    overall_score = _calibrate_synergy_score(verdict.get("overall_score"), aggregated)

    resolved_start_date = start_date or (start_dt.date() if start_dt else (now - timedelta(days=period_days)).date())
    resolved_end_date = end_date or (end_dt.date() if end_dt else now.date())

    response = {
        "success": True,
        "analyzed_at": utcnow(),
        "period_days": period_days,
        "period_type": period_type,
        "start_date": resolved_start_date,
        "end_date": resolved_end_date,
        "metrics_snapshot": {
            "avg_calories": round(aggregated["period_summary"]["nutrition"]["avg_daily_calories"]),
            "avg_protein": round(aggregated["period_summary"]["nutrition"]["avg_daily_protein_g"]),
            "total_workouts": aggregated["period_summary"]["workouts"]["total_workouts"],
            "tonnage_trend": f"{aggregated['period_summary']['workouts']['tonnage_trend_pct']:+.1f}%",
        },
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
