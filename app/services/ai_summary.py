"""Daily AI recap of a user's nutrition day.

The meal verdict answers "what was this dish"; this answers "what was this day
like". Same nutritionist, same persona, same model cascade (`run_text_cascade`)
- only the input changes: no photo, the whole day's meals instead.

The recap is generated once per calendar day and stored in `daily_summaries`, so
opening the screen twice costs one model call in total and a recap that was
already written can be re-read while the upstream is down. Generation is bounded
as a whole (`DAILY_SUMMARY_TASK_TIMEOUT`) and never raises out of the read path:
a missing recap degrades to an empty card instead of taking the nutrition page
down with it.

The model's job is the verdict and the score. Every number in the product comes
from SQL: `load_day_totals` sums the day exactly, the prompt carries those sums as
context and requires the model to restate them as digits (never invention of its
own), and the response hands the same sums back verbatim.
"""

import asyncio
import json
import logging
import re
import threading
import time
from datetime import date, timedelta
from typing import Any, Dict, List, Optional

from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.session import async_session_maker
from app.models import DailySummary, Meal, MealStatus, User
from app.services.limits import (
    FREE_DAILY_SUMMARY_HISTORY_DAYS,
    can_run_nutrition_ai,
    consume_nutrition_ai,
    is_premium_active,
)
from app.prompts.common import user_ai_style
from app.prompts.nutrition import build_daily_summary_prompt as build_daily_summary_text
from app.prompts.versions import DAILY_PROMPT_VERSION
from app.services.day_completeness import (
    build_completeness_prompt_block,
    get_day_completeness,
)
from app.services.features import (
    FOOD_COMPLETENESS_ENABLED_KEY,
    is_feature_enabled,
)
from app.services.ai_vision import (
    clamp_sentences,
    count_sentences,
    format_amount,
    normalise_score,
    normalize_persona,
    run_text_cascade,
    strip_emojis,
)
from app.services.nutrition import (
    as_utc,
    day_bounds_utc,
    load_nutrition_trends,
    local_day_of,
    utcnow,
)
from app.services.nutrition_targets import reference_targets_for_user

logger = logging.getLogger(__name__)

# A recap is read, not studied: 1-3 short sentences is one glance on the phone.
# The upper bound is enforced by a clamp (a model that drifts into an essay is
# cut on a sentence end); the lower one is a prompt rule only, because padding a
# recap the model already wrote well is worse than a slightly short one.
SUMMARY_MIN_SENTENCES = 1
SUMMARY_MAX_SENTENCES = 3

# Wall-clock budget for one recap. `run_text_cascade` bounds every individual
# model call (40s per attempt) and this bounds the cascade as a whole: a single
# slow model must not consume the whole budget, and 150s leaves room for several
# fallbacks in the background task. The foreground GET never waits for this -
# it answers with the loading state and gets the result over WebSocket/polling.
DAILY_SUMMARY_TASK_TIMEOUT = 150.0

# After a background generation fails, a plain GET for the same day returns the
# "failed" reason for this long instead of immediately enqueueing another try.
# The user can still press the generate button (a forced run) to retry at once.
DAILY_SUMMARY_FAILURE_COOLDOWN_SECONDS = 300.0

# A day with a huge number of logged meals must not push the per-meal lines out
# of the prompt: the totals are passed separately and carry the picture, so the
# most recent meals are the ones worth spelling out.
MAX_MEALS_IN_PROMPT = 20

# Upper bound for the batch pass, so one run can never fan out into hundreds of
# model calls.
MAX_USERS_PER_BATCH = 50

REQUIRED_FIELDS = ["summary_text", "overall_score"]

# Legacy structured sections: the short-recap prompt no longer asks for them,
# but older rows still carry them in API responses and are normalised if a model
# happens to return them. Lists stay capped so nothing can turn the payload into
# a wall of text.
STRUCTURED_FIELDS = ("strengths", "attention", "risks")
MAX_STRUCTURED_ITEMS = 3
MAX_RISK_ITEMS = 2
MAX_STRUCTURED_ITEM_CHARS = 140
MAX_NEXT_STEP_CHARS = 200

MONTH_LABELS = ["янв", "фев", "мар", "апр", "мая", "июн", "июл", "авг", "сен", "окт", "ноя", "дек"]

# Reasons the card shows instead of a recap. They travel with the payload rather
# than living in the UI copy so the wording sits next to the rule that produced it.
REASON_NO_MEALS = "Нет данных за день"
REASON_DAY_NOT_FINISHED = "Итог дня появится завтра"
REASON_FAILED = "Не удалось составить итог дня"
# Shown while a background generation is in flight; the card treats it as a
# loading state and refreshes when the `daily_summary_ready` push lands.
REASON_GENERATING = "Формируем итог дня..."
REASON_HISTORY_PRO = (
    "Итоги за день старше недели доступны в PRO. "
    "Сохраните итог заранее или оформите подписку."
)


def day_label(target_date: date) -> str:
    """Readable date for the prompt: "4 окт 2026"."""
    return f"{target_date.day} {MONTH_LABELS[target_date.month - 1]} {target_date.year}"


async def load_day_meals(
    db: AsyncSession,
    user_id: int,
    target_date: date,
    tz_offset_minutes: int = 0,
) -> List[Meal]:
    """Analysed meals of one local day, oldest first.

    Only COMPLETED rows: a pending or failed meal carries no macros, and a recap
    that counted it would describe a day the user cannot see on screen.
    """
    start_dt, end_dt = day_bounds_utc(target_date, target_date, tz_offset_minutes)
    result = await db.execute(
        select(Meal)
        .where(
            Meal.user_id == user_id,
            Meal.eaten_at >= start_dt,
            Meal.eaten_at <= end_dt,
            Meal.status == MealStatus.COMPLETED,
        )
        .order_by(Meal.eaten_at.asc())
    )
    return list(result.scalars().all())


async def load_day_totals(
    db: AsyncSession,
    user_id: int,
    target_date: date,
    tz_offset_minutes: int = 0,
) -> Dict[str, Any]:
    """Exact KBZhU of one local day, added up by the database.

    These figures are arithmetic, never the model's: SQL sums the same COMPLETED
    meals over the same local window `load_day_meals` reads, so the totals a recap
    reasons about are the totals the nutrition ring shows for that day. They are
    what the prompt gets as context (and is forbidden from restating - rule 6), and
    what the response carries verbatim, so no digit in the product can come from a
    language model.

    `coalesce` turns a day with no analysed meal into zeros rather than a NULL, and
    a meal whose macros were never analysed contributes nothing to the sums, which
    is what the rest of the app already assumes of it.
    """
    start_dt, end_dt = day_bounds_utc(target_date, target_date, tz_offset_minutes)
    result = await db.execute(
        select(
            func.count(Meal.id).label("meals_count"),
            func.coalesce(func.sum(Meal.calories), 0).label("calories"),
            func.coalesce(func.sum(Meal.protein_g), 0).label("protein_g"),
            func.coalesce(func.sum(Meal.fat_g), 0).label("fat_g"),
            func.coalesce(func.sum(Meal.carbs_g), 0).label("carbs_g"),
            func.coalesce(func.sum(Meal.fiber_g), 0).label("fiber_g"),
            func.coalesce(func.sum(Meal.sugar_g), 0).label("sugar_g"),
            func.coalesce(func.sum(Meal.sodium_mg), 0).label("sodium_mg"),
        ).where(
            Meal.user_id == user_id,
            Meal.eaten_at >= start_dt,
            Meal.eaten_at <= end_dt,
            Meal.status == MealStatus.COMPLETED,
        )
    )
    row = result.one()
    return {
        "meals_count": int(row.meals_count or 0),
        "calories": float(row.calories or 0),
        "protein_g": float(row.protein_g or 0),
        "fat_g": float(row.fat_g or 0),
        "carbs_g": float(row.carbs_g or 0),
        "fiber_g": float(row.fiber_g or 0),
        "sugar_g": float(row.sugar_g or 0),
        "sodium_mg": float(row.sodium_mg or 0),
    }


# (label, totals key, targets key, unit, protein_is_always_plus)
NUTRIENT_PAIRS = (
    ("калории", "calories", "target_calories", "ккал", False),
    ("белки", "protein_g", "target_protein_g", "г", True),
    ("жиры", "fat_g", "target_fat_g", "г", False),
    ("углеводы", "carbs_g", "target_carbs_g", "г", False),
    ("клетчатка", "fiber_g", "target_fiber_g", "г", False),
    ("свободный сахар", "sugar_g", "target_sugar_g", "г", False),
    ("натрий", "sodium_mg", "target_sodium_mg", "мг", False),
)


def _number(value: Any) -> Optional[float]:
    try:
        return float(value) if value is not None else None
    except (TypeError, ValueError):
        return None


def _comparison_context(
    targets: Optional[Dict[str, Any]],
    totals: Optional[Dict[str, Any]],
) -> str:
    """Compute consumed vs target for every tracked nutrient, in plain words.

    The model is asked to reason about the day against the profile's targets;
    handing it the already-subtracted remainder or overage removes the mental
    arithmetic from the answer and lets the validator accept those derived
    figures (see `_allowed_figure_sets`). Missing targets are omitted rather
    than guessed, so a half-filled profile is graded only on what it declares.
    """
    if not isinstance(targets, dict) or not isinstance(totals, dict):
        return ""
    parts: List[str] = []
    for label, total_key, target_key, unit, protein_plus in NUTRIENT_PAIRS:
        target = _number(targets.get(target_key))
        if target is None:
            continue
        consumed = _number(totals.get(total_key))
        if consumed is None:
            consumed = 0.0
        diff = consumed - target
        if protein_plus:
            if diff >= 0:
                verdict = f"цель закрыта, сверх нормы {format_amount(diff)} {unit}"
            else:
                verdict = f"недобор {format_amount(-diff)} {unit}"
        elif diff > 0:
            verdict = f"перебор +{format_amount(diff)} {unit}"
        elif diff < 0:
            verdict = f"осталось {format_amount(-diff)} {unit}"
        else:
            verdict = "ровно в норме"
        parts.append(
            f"{label} {format_amount(consumed)} из {format_amount(target)} {unit} ({verdict})"
        )
    if not parts:
        return ""
    return (
        "Сверка с дневными нормами (посчитано системой, используй как данность): "
        + "; ".join(parts)
        + ". "
    )


def _meal_line(meal: Meal, tz_offset_minutes: int) -> str:
    """One prompt line per dish.

    The name is the model's own wording or the user's own edit, so it is
    flattened to a single line and capped rather than trusted to stay tidy
    inside a prompt. The time is read in the user's own clock, because "a heavy
    dinner" only means something next to the hour it was eaten at.
    """
    name = " ".join(str(meal.dish_name or "Блюдо без названия").split())[:80]
    time_label = ""
    if meal.eaten_at is not None:
        # Same conversion as `local_day_of`: the offset counts minutes behind UTC,
        # so the device's clock reading is the instant minus that offset.
        local = as_utc(meal.eaten_at) - timedelta(minutes=tz_offset_minutes)
        time_label = local.strftime("%H:%M")
    prefix = f"{time_label}: " if time_label else ""
    return (
        f"- {prefix}{name}: {format_amount(meal.calories)} ккал, "
        f"белки {format_amount(meal.protein_g)} г, жиры {format_amount(meal.fat_g)} г, "
        f"углеводы {format_amount(meal.carbs_g)} г"
    )


def build_daily_summary_prompt(
    target_date: date,
    totals: Dict[str, Any],
    meals: List[Meal],
    tz_offset_minutes: int = 0,
    user_goal: Optional[str] = None,
    targets: Optional[Dict[str, Any]] = None,
    persona: Optional[str] = None,
    persona_custom_text: Optional[str] = None,
    address_style: Optional[str] = None,
    response_length: Optional[str] = None,
    humor_enabled: Optional[bool] = None,
    user_name: Optional[str] = None,
    trends: Optional[Dict[str, Any]] = None,
    tone_kindness: Optional[int] = None,
    tone_directness: Optional[int] = None,
    tone_humor: Optional[int] = None,
    tone_sarcasm: Optional[int] = None,
    completeness_block: Optional[str] = None,
) -> str:
    """Prompt for one day's recap, in the user's own nutritionist voice.

    The totals and per-meal lines are assembled here because they are read from
    SQL rows; the wording, JSON contract and persona block live in
    :mod:`app.prompts.nutrition`, so the prompt is reviewable on its own.

    `totals` are the exact day sums the database produced (`load_day_totals`). They
    are context for the judgement: the short recap names at most a couple of key
    figures, while full numbers are rendered by the client from the same SQL sums
    outside the model.
    """
    t_cal = targets.get("target_calories") if targets else None
    t_pro = targets.get("target_protein_g") if targets else None
    t_fat = targets.get("target_fat_g") if targets else None
    t_carb = targets.get("target_carbs_g") if targets else None
    t_fib = targets.get("target_fiber_g") if targets else None
    t_sug = targets.get("target_sugar_g") if targets else None
    t_sod = targets.get("target_sodium_mg") if targets else None

    targets_text = (
        f"{format_amount(t_cal)} ккал, белки {format_amount(t_pro)} г, "
        f"жиры {format_amount(t_fat)} г, углеводы {format_amount(t_carb)} г"
    )
    reference_targets = []
    if t_fib is not None:
        reference_targets.append(f"клетчатка {format_amount(t_fib)} г")
    if t_sug is not None:
        reference_targets.append(f"свободный сахар {format_amount(t_sug)} г")
    if t_sod is not None:
        reference_targets.append(f"натрий {format_amount(t_sod)} мг")
    if reference_targets:
        targets_text += ", " + ", ".join(reference_targets)

    targets_line = (
        f"Дневные нормы пользователя: {targets_text}. "
        if any(
            value is not None
            for value in (t_cal, t_pro, t_fat, t_carb, t_fib, t_sug, t_sod)
        )
        else "Дневные нормы пользователя не заданы (знак '?' означает, что нормы нет): оценивай день без сравнения с нормами. "
    )

    totals_line = (
        f"Итого за {day_label(target_date)} ({totals['meals_count']} приёмов пищи), посчитано точно по базе: "
        f"{format_amount(totals['calories'])} ккал, белки {format_amount(totals['protein_g'])} г, "
        f"жиры {format_amount(totals['fat_g'])} г, углеводы {format_amount(totals['carbs_g'])} г, "
        f"клетчатка {format_amount(totals['fiber_g'])} г, свободный сахар {format_amount(totals['sugar_g'])} г, "
        f"натрий {format_amount(totals['sodium_mg'])} мг. "
    )

    shown = meals[-MAX_MEALS_IN_PROMPT:]
    dropped = len(meals) - len(shown)
    meals_block = "\n".join(_meal_line(meal, tz_offset_minutes) for meal in shown)
    meals_line = (
        f"Приёмы пищи по времени:\n{meals_block}\n"
        + (
            f"(показаны последние {len(shown)} из {len(meals)} приёмов, "
            "остальные уже учтены в итогах дня)\n"
            if dropped > 0
            else ""
        )
    )

    return build_daily_summary_text(
        user_goal=user_goal,
        targets_line=targets_line,
        totals_line=totals_line,
        meals_line=meals_line,
        comparison_line=_comparison_context(targets, totals),
        date_label=day_label(target_date),
        persona=persona,
        persona_custom_text=persona_custom_text,
        address_style=address_style,
        response_length=response_length,
        humor_enabled=humor_enabled,
        user_name=user_name,
        trends=trends,
        tone_kindness=tone_kindness,
        tone_directness=tone_directness,
        tone_humor=tone_humor,
        tone_sarcasm=tone_sarcasm,
        completeness_block=completeness_block,
    )


def _sanitize_summary(text: str) -> str:
    """Apply the recap rules the model is asked for but cannot be trusted with."""
    cleaned = strip_emojis(" ".join(str(text).split()))
    if count_sentences(cleaned) > SUMMARY_MAX_SENTENCES:
        cleaned = clamp_sentences(cleaned, SUMMARY_MAX_SENTENCES)
    if count_sentences(cleaned) < SUMMARY_MIN_SENTENCES:
        logger.info(
            f"[AI Summary] summary_text is shorter than {SUMMARY_MIN_SENTENCES} sentences: "
            f"{count_sentences(cleaned)}"
        )
    return cleaned


def _truncate_phrase(text: str, limit: int) -> str:
    """Cut on a word boundary so a long bullet does not end mid-word."""
    if len(text) <= limit:
        return text
    cut = text[:limit].rsplit(" ", 1)[0].rstrip(" ,.;:—-")
    return cut or text[:limit]


def _sanitize_phrases(value: Any, limit: int = MAX_STRUCTURED_ITEMS) -> List[str]:
    """Normalise one structured section into short, plain, de-duplicated lines.

    The model may answer with a bare string, a list of strings, or the
    `{text, tone}` shape used by other AI surfaces; all three are accepted so a
    small model slip does not cost the card its structure. Emoji and markup are
    stripped, and the list is capped at `limit`.
    """
    if value is None:
        return []

    raw_items = value if isinstance(value, (list, tuple)) else [value]
    phrases: List[str] = []
    seen = set()
    for item in raw_items:
        if isinstance(item, dict):
            item = item.get("text")
        if not isinstance(item, str):
            continue
        text = " ".join(strip_emojis(item).split()).strip()
        if not text:
            continue
        text = _truncate_phrase(text, MAX_STRUCTURED_ITEM_CHARS)
        key = text.casefold()
        if key in seen:
            continue
        seen.add(key)
        phrases.append(text)
        if len(phrases) >= limit:
            break
    return phrases


_SUMMARY_NUMBER_RE = re.compile(r"(\d+(?:[.,]\d+)?)\s*(ккал|г|мг)\b", re.IGNORECASE)


def _allowed_figure_sets(
    totals: Dict[str, Any],
    targets: Optional[Dict[str, Any]] = None,
    meals: Optional[List[Meal]] = None,
    trends: Optional[Dict[str, Any]] = None,
):
    """Every figure with a unit that the narrative may legitimately quote.

    The recap is a reasoning text, not just a restatement of the totals: it may
    cite the day's totals, the profile targets, the remainder or overage those
    produce ("осталось 2423 ккал", "перебор на 20 г"), the dishes' own macros,
    and the historical averages it compares against. All of those are known to
    the system; a figure outside these sets is a model invention and is rejected
    so a cascade model gets another try.
    """
    kcal: set[float] = set()
    grams: set[float] = set()
    mg: set[float] = set()

    def add(bucket: set[float], value: Any) -> None:
        number = _number(value)
        if number is not None:
            bucket.add(number)

    # Day totals and profile targets.
    add(kcal, totals.get("calories"))
    add(grams, totals.get("protein_g"))
    add(grams, totals.get("fat_g"))
    add(grams, totals.get("carbs_g"))
    add(grams, totals.get("fiber_g"))
    add(grams, totals.get("sugar_g"))
    add(mg, totals.get("sodium_mg"))
    if isinstance(targets, dict):
        add(kcal, targets.get("target_calories"))
        add(grams, targets.get("target_protein_g"))
        add(grams, targets.get("target_fat_g"))
        add(grams, targets.get("target_carbs_g"))
        add(grams, targets.get("target_fiber_g"))
        add(grams, targets.get("target_sugar_g"))
        add(mg, targets.get("target_sodium_mg"))

    # System-computed remainder / overage between today's totals and targets.
    bucket_by_total_key = {
        "calories": kcal,
        "protein_g": grams,
        "fat_g": grams,
        "carbs_g": grams,
        "fiber_g": grams,
        "sugar_g": grams,
        "sodium_mg": mg,
    }
    if isinstance(targets, dict):
        for _, total_key, target_key, _, _ in NUTRIENT_PAIRS:
            total_value = _number(totals.get(total_key))
            target_value = _number(targets.get(target_key))
            if total_value is None or target_value is None:
                continue
            add(bucket_by_total_key[total_key], abs(total_value - target_value))

    # Individual dishes the narrative may cite by name and figures.
    for meal in meals or []:
        add(kcal, getattr(meal, "calories", None))
        add(grams, getattr(meal, "protein_g", None))
        add(grams, getattr(meal, "fat_g", None))
        add(grams, getattr(meal, "carbs_g", None))
        add(grams, getattr(meal, "fiber_g", None))
        add(grams, getattr(meal, "sugar_g", None))
        add(mg, getattr(meal, "sodium_mg", None))

    # Historical averages from the trend context, and today's gap to them.
    windows = trends.get("windows") if isinstance(trends, dict) else None
    if isinstance(windows, dict):
        avg_map = (
            ("avg_calories", "calories", kcal),
            ("avg_protein_g", "protein_g", grams),
            ("avg_fat_g", "fat_g", grams),
            ("avg_carbs_g", "carbs_g", grams),
            ("avg_fiber_g", "fiber_g", grams),
            ("avg_sugar_g", "sugar_g", grams),
            ("avg_sodium_mg", "sodium_mg", mg),
        )
        for window in windows.values():
            if not isinstance(window, dict):
                continue
            for avg_key, total_key, bucket in avg_map:
                avg_value = _number(window.get(avg_key))
                if avg_value is None:
                    continue
                add(bucket, avg_value)
                today_value = _number(totals.get(total_key))
                if today_value is not None:
                    add(bucket, abs(today_value - avg_value))

    return kcal, grams, mg


def _validate_daily_summary_against_totals(
    totals: Optional[Dict[str, Any]],
    targets: Optional[Dict[str, Any]] = None,
    meals: Optional[List[Meal]] = None,
    trends: Optional[Dict[str, Any]] = None,
    completeness: Optional[Dict[str, Any]] = None,
):
    """Wrap the base validator and reject figures that contradict the context.

    Every number with a unit (ккал/г/мг) must belong to the known context: day
    totals, profile targets, a dish's macros, the historical averages, or a
    simple remainder/overage the system itself computed from those. A figure
    outside that whitelist is rejected so the cascade tries another model
    instead of showing a card that contradicts the ring.
    """
    def validate(result: Dict[str, Any]) -> Dict[str, Any]:
        result = _validate_daily_summary(result)
        if not totals:
            return result
        text = result["summary_text"]
        kcal_values, gram_values, mg_values = _allowed_figure_sets(
            totals, targets, meals, trends
        )
        if completeness:
            for extra_key in ("typical_calories", "reference_calories"):
                extra_value = _number(completeness.get(extra_key))
                if extra_value is not None:
                    kcal_values.add(round(extra_value))

        def matches(value: float, allowed: set[float], floor: float, fraction: float) -> bool:
            return any(
                abs(value - candidate) <= max(floor, candidate * fraction)
                for candidate in allowed
            )

        for raw_number, unit in _SUMMARY_NUMBER_RE.findall(text):
            value = float(raw_number.replace(",", "."))
            unit = unit.lower()
            if unit == "ккал":
                if kcal_values and not matches(value, kcal_values, 25.0, 0.04):
                    raise ValueError("summary_text calorie figure does not match the day context")
            elif unit == "мг":
                if mg_values and not matches(value, mg_values, 60.0, 0.06):
                    raise ValueError("summary_text sodium figure does not match the day context")
            else:
                if gram_values and not matches(value, gram_values, 2.0, 0.06):
                    raise ValueError("summary_text gram figure does not match the day context")
        return result

    return validate


def _validate_daily_summary(result: Dict[str, Any]) -> Dict[str, Any]:
    """Check the answer is a usable recap and normalise its ranges.

    Raising here keeps a malformed answer inside the cascade: the caller treats
    it like any other model failure and moves on to the next model.
    """
    if not isinstance(result, dict):
        raise ValueError(f"Response must be a JSON object, got {type(result).__name__}")

    for field in REQUIRED_FIELDS:
        if field not in result:
            raise ValueError(f"Missing required field: {field}")

    if not isinstance(result.get("summary_text"), str) or not result["summary_text"].strip():
        raise ValueError("summary_text must be a non-empty string")

    sanitized = _sanitize_summary(result["summary_text"])
    if not sanitized.strip():
        raise ValueError("summary_text is empty after removing emoji")
    result["summary_text"] = sanitized
    result["overall_score"] = normalise_score(result["overall_score"])

    # Structured sections are legacy: a stored recap written before the short
    # format simply renders without them, and a model that skips them is fine.
    for field in STRUCTURED_FIELDS:
        limit = MAX_RISK_ITEMS if field == "risks" else MAX_STRUCTURED_ITEMS
        result[field] = _sanitize_phrases(result.get(field), limit)

    next_step = result.get("next_step")
    if isinstance(next_step, str) and next_step.strip():
        cleaned = " ".join(strip_emojis(next_step).split()).strip()
        result["next_step"] = _truncate_phrase(cleaned, MAX_NEXT_STEP_CHARS) or None
    else:
        result["next_step"] = None
    return result


async def generate_daily_summary_payload(
    target_date: date,
    totals: Dict[str, Any],
    meals: List[Meal],
    tz_offset_minutes: int = 0,
    user_goal: Optional[str] = None,
    targets: Optional[Dict[str, Any]] = None,
    persona: Optional[str] = None,
    persona_custom_text: Optional[str] = None,
    address_style: Optional[str] = None,
    response_length: Optional[str] = None,
    humor_enabled: Optional[bool] = None,
    user_name: Optional[str] = None,
    trends: Optional[Dict[str, Any]] = None,
    tone_kindness: Optional[int] = None,
    tone_directness: Optional[int] = None,
    tone_humor: Optional[int] = None,
    tone_sarcasm: Optional[int] = None,
    completeness: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    """Ask the cascade for one day's recap, bounded as a whole."""
    completeness_block = build_completeness_prompt_block(completeness) or None
    prompt = build_daily_summary_prompt(
        target_date=target_date,
        totals=totals,
        meals=meals,
        tz_offset_minutes=tz_offset_minutes,
        user_goal=user_goal,
        targets=targets,
        persona=persona,
        persona_custom_text=persona_custom_text,
        address_style=address_style,
        response_length=response_length,
        humor_enabled=humor_enabled,
        user_name=user_name,
        trends=trends,
        tone_kindness=tone_kindness,
        tone_directness=tone_directness,
        tone_humor=tone_humor,
        tone_sarcasm=tone_sarcasm,
        completeness_block=completeness_block,
    )
    result = await run_text_cascade(
        prompt,
        _validate_daily_summary_against_totals(
            totals, targets, meals, trends, completeness
        ),
        timeout=DAILY_SUMMARY_TASK_TIMEOUT,
    )
    # In the in-memory result only: the stored row is written from named fields,
    # so the version becomes a column in the migration PR.
    result["prompt_version"] = DAILY_PROMPT_VERSION
    return result


async def get_daily_summary(
    db: AsyncSession,
    user_id: int,
    target_date: date,
) -> Optional[DailySummary]:
    """The stored recap of one day, or None when it was never written."""
    result = await db.execute(
        select(DailySummary).where(
            DailySummary.user_id == user_id,
            DailySummary.date == target_date,
        )
    )
    return result.scalar_one_or_none()


async def store_daily_summary(
    db: AsyncSession,
    user: User,
    target_date: date,
    payload: Dict[str, Any],
) -> DailySummary:
    """Write (or rewrite in place) the recap of one day.

    One row per (user, date), so a regenerated recap replaces the old one instead
    of racing it on read. Two writers can still meet on the same day - the batch
    pass and the user opening that day at the same moment - and the second insert
    would lose to the unique constraint, so that collision is resolved by reading
    the winner back rather than reported as a failure.
    """
    summary = await get_daily_summary(db, user.id, target_date)
    if summary is None:
        summary = DailySummary(user_id=user.id, date=target_date)
        db.add(summary)

    summary.summary_text = payload["summary_text"]
    summary.overall_score = payload["overall_score"]
    # Structured sections travel in one JSON column: the prose stays the source
    # of truth for older rows, and a recap written before the sections existed
    # simply has NULL here.
    summary.details_json = _details_json(payload)
    # Resolved once here, so the recap keeps the voice it was actually written in
    # even if the profile changes later - the same reason meals carry their persona.
    summary.ai_persona = normalize_persona(user.ai_persona)
    summary.prompt_version = payload.get("prompt_version") or DAILY_PROMPT_VERSION
    summary.updated_at = utcnow()

    try:
        await db.commit()
    except IntegrityError:
        logger.info(
            f"[AI Summary] Day {target_date} for user {user.id} was written concurrently, keeping the stored recap"
        )
        await db.rollback()
        stored = await get_daily_summary(db, user.id, target_date)
        if stored is not None:
            return stored
        raise

    await db.refresh(summary)
    return summary


async def write_daily_summary(
    db: AsyncSession,
    user: User,
    target_date: date,
    tz_offset_minutes: int = 0,
) -> Optional[DailySummary]:
    """Generate and store the recap of a day, or None when there is nothing to recap.

    Raises on model failure: callers that must not fail (the read path, the batch
    pass) catch it themselves and decide what the user sees.
    """
    meals = await load_day_meals(db, user.id, target_date, tz_offset_minutes)
    if not meals:
        return None

    # The exact sums the prompt reasons about and the response carries, straight
    # from SQL: the recap never gets to invent a calorie.
    totals = await load_day_totals(db, user.id, target_date, tz_offset_minutes)

    reference = reference_targets_for_user(user)
    targets = {
        "target_calories": user.target_calories,
        "target_protein_g": user.target_protein_g,
        "target_fat_g": user.target_fat_g,
        "target_carbs_g": user.target_carbs_g,
        "target_fiber_g": reference.fiber_g,
        "target_sugar_g": reference.sugar_g,
        "target_sodium_mg": reference.sodium_mg,
    }
    # Prior days are the baseline this day is judged against: the recap can call
    # an overrun "не первый день" only because the averages are real numbers.
    trends = await load_nutrition_trends(db, user.id, target_date, tz_offset_minutes)
    completeness = None
    if await is_feature_enabled(db, FOOD_COMPLETENESS_ENABLED_KEY):
        try:
            completeness = await get_day_completeness(
                db,
                user.id,
                target_date,
                tz_offset_minutes,
                targets=targets,
                record_events=True,
            )
        except Exception:
            logger.warning("[AI Summary] Day completeness lookup failed", exc_info=True)
            completeness = None
    style = user_ai_style(user)
    payload = await generate_daily_summary_payload(
        target_date=target_date,
        totals=totals,
        meals=meals,
        tz_offset_minutes=tz_offset_minutes,
        user_goal=user.goal,
        targets=targets,
        persona=style.persona,
        persona_custom_text=style.persona_custom_text,
        address_style=style.address_style,
        response_length=style.response_length,
        humor_enabled=style.humor_enabled,
        user_name=style.user_name,
        trends=trends,
        tone_kindness=style.tone_kindness,
        tone_directness=style.tone_directness,
        tone_humor=style.tone_humor,
        tone_sarcasm=style.tone_sarcasm,
        completeness=completeness,
    )
    user.total_ai_requests = (getattr(user, "total_ai_requests", 0) or 0) + 1
    logger.info(
        f"[AI Summary] Day {target_date} summarised for user {user.id} "
        f"from {len(meals)} meal(s), score {payload['overall_score']}"
    )
    summary = await store_daily_summary(db, user, target_date, payload)
    _clear_daily_summary_failed(user.id, target_date)
    return summary


def _details_json(payload: Dict[str, Any]) -> Optional[str]:
    """Serialise the structured sections for storage, or NULL when there are none."""
    details = {
        "strengths": payload.get("strengths") or [],
        "attention": payload.get("attention") or [],
        "risks": payload.get("risks") or [],
        "next_step": payload.get("next_step") or None,
    }
    if not any(details.values()):
        return None
    return json.dumps(details, ensure_ascii=False)


def _load_details(summary: Optional[DailySummary]) -> Dict[str, Any]:
    """Read the structured sections back, tolerating old and malformed rows."""
    raw = getattr(summary, "details_json", None) if summary is not None else None
    if not raw:
        return {}
    try:
        data = json.loads(raw)
    except (TypeError, ValueError):
        logger.warning("[AI Summary] Stored details_json is not valid JSON; falling back to prose")
        return {}
    return data if isinstance(data, dict) else {}


def _summary_payload(
    summary: Optional[DailySummary],
    target_date: date,
    *,
    available: bool,
    reason: Optional[str],
    totals: Optional[Dict[str, Any]] = None,
    generated: bool = False,
    regenerated: bool = False,
) -> Dict[str, Any]:
    """Shape of the daily-summary response, for both the read and the empty path.

    `totals` are the day's exact KBZhU as the database summed them, and they travel
    with every answer - including the "no recap" ones - so a client never has to
    add the day up itself and the figures can never disagree with the ring.

    The structured sections ride along when the recap was written with them; an
    older row answers with empty lists so the card can keep its prose layout.
    """
    details = _load_details(summary)
    prompt_version = getattr(summary, "prompt_version", None) if summary is not None else None
    return {
        "date": target_date,
        "summary_text": summary.summary_text if summary else None,
        "overall_score": summary.overall_score if summary else None,
        "ai_persona": summary.ai_persona if summary else None,
        "strengths": _sanitize_phrases(details.get("strengths")),
        "attention": _sanitize_phrases(details.get("attention")),
        "risks": _sanitize_phrases(details.get("risks"), MAX_RISK_ITEMS),
        "next_step": details.get("next_step") if isinstance(details.get("next_step"), str) else None,
        "prompt_version": prompt_version,
        "prompt_outdated": bool(summary is not None and prompt_version != DAILY_PROMPT_VERSION),
        "totals": totals,
        "available": available,
        "generated": generated,
        "regenerated": regenerated,
        "generating": reason == REASON_GENERATING,
        "reason": reason,
    }


# ===== Background generation (finished-day miss) =====
# A finished day with no stored recap used to be generated inline in the GET,
# blocking the response for up to a minute and letting parallel misses each call
# the model. It is now produced by a background task guarded by a per-(user, day)
# lock, and the caller is answered immediately with `reason: "generating"`.
_daily_summary_locks: Dict[tuple[int, date], "asyncio.Lock"] = {}
_daily_summary_locks_guard = threading.Lock()

# Recent background failures, keyed like the locks. Purely in-memory: it is a
# short cooldown so a failed day does not get auto-retried on every GET, while
# an explicit regenerate still bypasses it.
_daily_summary_failures: Dict[tuple[int, date], float] = {}
_daily_summary_failures_guard = threading.Lock()


def _mark_daily_summary_failed(user_id: int, target_date: date) -> None:
    with _daily_summary_failures_guard:
        _daily_summary_failures[(user_id, target_date)] = time.monotonic()


def _clear_daily_summary_failed(user_id: int, target_date: date) -> None:
    with _daily_summary_failures_guard:
        _daily_summary_failures.pop((user_id, target_date), None)


def _recent_daily_summary_failure(user_id: int, target_date: date) -> bool:
    key = (user_id, target_date)
    with _daily_summary_failures_guard:
        marked_at = _daily_summary_failures.get(key)
        if marked_at is None:
            return False
        if time.monotonic() - marked_at > DAILY_SUMMARY_FAILURE_COOLDOWN_SECONDS:
            _daily_summary_failures.pop(key, None)
            return False
        return True

# Holds the in-flight background tasks so they are not garbage-collected mid-run.
_daily_summary_tasks: set["asyncio.Task"] = set()


def _get_daily_summary_lock(user_id: int, target_date: date) -> "asyncio.Lock":
    with _daily_summary_locks_guard:
        key = (user_id, target_date)
        lock = _daily_summary_locks.get(key)
        if lock is None:
            lock = asyncio.Lock()
            _daily_summary_locks[key] = lock
        return lock


def _release_daily_summary_lock(user_id: int, target_date: date) -> None:
    with _daily_summary_locks_guard:
        key = (user_id, target_date)
        lock = _daily_summary_locks.get(key)
        if lock is not None and not lock.locked():
            _daily_summary_locks.pop(key, None)


async def _notify_daily_summary_ready(user_id: int, target_date: date) -> None:
    """Best-effort WS push so an open card refreshes without a poll."""
    try:
        from app.schemas import WSMessage, WSMessageType
        from app.ws.manager import manager

        await manager.send_personal_message(
            WSMessage(
                type=WSMessageType.DAILY_SUMMARY_READY,
                payload={"date": target_date.isoformat()},
            ),
            user_id,
        )
    except Exception as ws_err:
        logger.warning(f"[AI Summary] daily_summary_ready push failed: {ws_err}")


async def _generate_daily_summary_background(
    user_id: int,
    target_date: date,
    tz_offset_minutes: int,
) -> None:
    """Generate one day's recap in its own session, then notify the client.

    Never raises: a failure is logged and the lock is released in ``finally`` so
    a later request can retry. The per-(user, day) lock serializes concurrent
    generations of the same day.
    """
    lock = _get_daily_summary_lock(user_id, target_date)
    has_user = False
    try:
        async with lock:
            async with async_session_maker() as db:
                user = await db.get(User, user_id)
                if user is None:
                    return
                has_user = True
                # Another writer (batch pass, a forced run) may have landed while
                # we waited for the lock: keep the stored recap if so.
                if await get_daily_summary(db, user_id, target_date) is None:
                    await write_daily_summary(db, user, target_date, tz_offset_minutes)
    except Exception as e:
        _mark_daily_summary_failed(user_id, target_date)
        logger.exception(
            f"[AI Summary] Background day {target_date} for user {user_id} failed: {e}"
        )
    finally:
        _release_daily_summary_lock(user_id, target_date)
        # Notify regardless of outcome: the client re-reads and renders whatever
        # is now stored (a recap, a no-meals line, or the failed state), so it
        # never stays on the loading state because a background run failed.
        if has_user:
            await _notify_daily_summary_ready(user_id, target_date)


def _schedule_daily_summary_background(
    user_id: int,
    target_date: date,
    tz_offset_minutes: int,
) -> None:
    """Fire-and-forget the background generation, keeping a task reference."""
    task = asyncio.create_task(
        _generate_daily_summary_background(user_id, target_date, tz_offset_minutes)
    )
    _daily_summary_tasks.add(task)
    task.add_done_callback(_daily_summary_tasks.discard)


async def get_or_create_daily_summary(
    db: AsyncSession,
    user: User,
    target_date: date,
    tz_offset_minutes: int = 0,
    force: bool = False,
) -> Dict[str, Any]:
    """The recap of a day, generated on demand when it is missing.

    Only a finished day is generated: today is still being eaten, so a recap of
    it would be judged on meals the user has not logged yet and would then be
    wrong by the time they read it. Today's row (written by the previous run, if
    any) is still returned when it exists.

    `force` re-reads the day and rewrites the stored recap in place - the
    manual trigger on the card. A day that is still being eaten is never
    re-judged even when forced: the stored row is returned as-is, or the
    not-finished reason when there is nothing stored. A forced regeneration
    that fails keeps the last known recap instead of dropping the card to an
    empty state.

    Every answer carries the day's exact totals, read once from SQL and computed
    whether or not a recap exists.

    Never raises. A failed generation returns the empty payload with a reason so
    the nutrition screen keeps rendering with an empty card.
    """
    existing = await get_daily_summary(db, user.id, target_date)
    totals = await load_day_totals(db, user.id, target_date, tz_offset_minutes)
    if existing is not None and not force:
        return _summary_payload(existing, target_date, available=True, reason=None, totals=totals)

    local_today = local_day_of(utcnow(), tz_offset_minutes)
    premium = is_premium_active(user)

    # Free users keep every recap that has already been written, but the
    # backfill window is bounded: generating a fresh recap for an old day is an
    # AI call just like today's, and "scroll a year back and press generate" is
    # exactly the pattern the paid tier is meant to lift.
    if not premium and target_date < local_today - timedelta(
        days=FREE_DAILY_SUMMARY_HISTORY_DAYS
    ):
        if existing is not None:
            return _summary_payload(
                existing, target_date, available=True, reason=None, totals=totals
            )
        return _summary_payload(
            None,
            target_date,
            available=False,
            reason=REASON_HISTORY_PRO,
            totals=totals,
        )

    # A manual regeneration is the one recap action that spends the weekly
    # nutrition-AI allowance on Free. The automatic first recap of a finished
    # day stays free: it is what makes the daily card useful before paying.
    if force and not premium:
        decision = can_run_nutrition_ai(user)
        if not decision.allowed:
            if existing is not None:
                return _summary_payload(
                    existing,
                    target_date,
                    available=True,
                    reason=decision.message,
                    totals=totals,
                )
            return _summary_payload(
                None,
                target_date,
                available=False,
                reason=decision.message,
                totals=totals,
            )

    if target_date >= local_today:
        if existing is not None:
            return _summary_payload(existing, target_date, available=True, reason=None, totals=totals)
        return _summary_payload(
            None, target_date, available=False, reason=REASON_DAY_NOT_FINISHED, totals=totals
        )

    # Finished day with no stored recap. The automatic first recap is generated
    # in the background so the GET returns immediately; the card shows a loading
    # state and refreshes on the `daily_summary_ready` push. `force` (the manual
    # trigger) stays synchronous below. A generation already running for this day
    # is not duplicated.
    if not force:
        # A recent failure must not be auto-retried on every GET: show the failed
        # state instead, while the regenerate button still triggers a fresh run.
        if _recent_daily_summary_failure(user.id, target_date):
            return _summary_payload(
                None, target_date, available=False, reason=REASON_FAILED, totals=totals
            )
        # A day with nothing analysed has nothing to recap: answer that straight
        # away instead of scheduling a background task that would produce no row
        # and leave the card "generating" forever.
        meals = await load_day_meals(db, user.id, target_date, tz_offset_minutes)
        if not meals:
            return _summary_payload(
                None, target_date, available=False, reason=REASON_NO_MEALS, totals=totals
            )
        lock = _get_daily_summary_lock(user.id, target_date)
        from app.services.job_queue import (
            enqueue_job,
            has_active_daily_summary_job,
            run_job,
        )

        if not lock.locked() and not await has_active_daily_summary_job(
            db, user.id, target_date
        ):
            # Persist the job first (survives a restart), then kick it in-process.
            job_id = await enqueue_job(
                db,
                "daily_summary",
                {
                    "user_id": user.id,
                    "target_date": target_date.isoformat(),
                    "tz_offset_minutes": tz_offset_minutes,
                },
            )
            task = asyncio.create_task(run_job(job_id))
            _daily_summary_tasks.add(task)
            task.add_done_callback(_daily_summary_tasks.discard)
        return _summary_payload(
            None, target_date, available=False, reason=REASON_GENERATING, totals=totals
        )

    try:
        written = await write_daily_summary(db, user, target_date, tz_offset_minutes)
    except Exception as e:
        # The failing statement may have left the session mid-transaction; the
        # rollback keeps this session usable for the rest of the request.
        _mark_daily_summary_failed(user.id, target_date)
        logger.exception(f"[AI Summary] Day {target_date} failed for user {user.id}: {e}")
        await db.rollback()
        if existing is not None:
            return _summary_payload(existing, target_date, available=True, reason=None, totals=totals)
        return _summary_payload(None, target_date, available=False, reason=REASON_FAILED, totals=totals)

    if written is None:
        return _summary_payload(
            None, target_date, available=False, reason=REASON_NO_MEALS, totals=totals
        )

    if force and not premium:
        consume_nutrition_ai(user)
        await db.commit()

    return _summary_payload(
        written,
        target_date,
        available=True,
        reason=None,
        totals=totals,
        generated=True,
        regenerated=force and existing is not None,
    )


async def generate_pending_daily_summaries(
    db: AsyncSession,
    target_date: Optional[date] = None,
    tz_offset_minutes: int = 0,
    limit: int = MAX_USERS_PER_BATCH,
) -> int:
    """Write the missing recaps of one day for everyone who ate that day.

    The cron entry point (and what the app runs once at startup, for the day
    that just ended). Idempotent by construction: a day that already has a recap
    is skipped, and a user whose day holds no analysed meal is skipped too, so a
    second run on the same day costs nothing.

    One bad user never stops the pass, and the whole run is bounded by `limit`.
    """
    recap_date = target_date or (local_day_of(utcnow(), tz_offset_minutes) - timedelta(days=1))
    start_dt, end_dt = day_bounds_utc(recap_date, recap_date, tz_offset_minutes)

    result = await db.execute(
        select(Meal.user_id)
        .where(
            Meal.eaten_at >= start_dt,
            Meal.eaten_at <= end_dt,
            Meal.status == MealStatus.COMPLETED,
        )
        .group_by(Meal.user_id)
        .limit(limit)
    )
    user_ids = [int(value) for value in result.scalars().all()]

    written = 0
    for user_id in user_ids:
        try:
            if await get_daily_summary(db, user_id, recap_date) is not None:
                continue
            user = await db.get(User, user_id)
            if user is None:
                continue
            if await write_daily_summary(db, user, recap_date, tz_offset_minutes) is not None:
                written += 1
        except Exception as e:
            logger.exception(
                f"[AI Summary] Batch recap for user {user_id} on {recap_date} failed: {e}"
            )
            await db.rollback()

    logger.info(
        f"[AI Summary] Batch for {recap_date}: {written} recap(s) written "
        f"out of {len(user_ids)} user(s) with meals"
    )
    return written


__all__ = [
    "DAILY_SUMMARY_TASK_TIMEOUT",
    "MAX_MEALS_IN_PROMPT",
    "MAX_USERS_PER_BATCH",
    "REASON_NO_MEALS",
    "REASON_DAY_NOT_FINISHED",
    "REASON_FAILED",
    "REASON_GENERATING",
    "REASON_HISTORY_PRO",
    "SUMMARY_MAX_SENTENCES",
    "SUMMARY_MIN_SENTENCES",
    "build_daily_summary_prompt",
    "generate_daily_summary_payload",
    "generate_pending_daily_summaries",
    "get_daily_summary",
    "get_or_create_daily_summary",
    "load_day_meals",
    "load_day_totals",
    "store_daily_summary",
    "write_daily_summary",
]