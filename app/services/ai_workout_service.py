"""AI workout coach: the plan before a session, the verdict after it.

Same two halves as the nutrition side, built on the same primitives: the model
cascade (`run_text_cascade`), the persona keys (`normalize_persona`), the verdict
rules (`strip_emojis`, `clamp_sentences`, `normalise_score`) and the tier gate
(`can_run_workout_ai`). Only the domain differs - there is no photo and no
per-meal verdict, there is a session with sets in it.

The two answers are deliberately asymmetric:

- the **preview** is advice for the workout in progress. It is not stored, it
  never raises, and it never consumes the quota: a user who asked for a plan and
  then got a model error must still be able to lift.
- the **summary** is the retrospective verdict. It is written on the session, so
  re-opening the history costs no quota, and it is the one call that moves the
  Free tier's weekly cooldown (`last_workout_ai_analysis_at`).

Every number the coach speaks about is arithmetic, never the model's: tonnage,
set counts and per-muscle-group volume are summed by SQL and handed to the prompt
as context, and the response is forbidden from restating them (rule 6). The only
figures the model is allowed to produce are the *proposed* ones in the preview
and in the recommendations, which are advice rather than a reading of the past.
"""

import asyncio
import json
import logging
import math
import re
import threading
from datetime import date, datetime, timedelta, timezone
from typing import Any, Dict, List, Optional, Sequence, Tuple

from sqlalchemy import case, func, literal, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.db.session import async_session_maker

from app.models import (
    ExerciseCatalog,
    User,
    WorkoutProgram,
    WorkoutSession,
    WorkoutSessionExercise,
    WorkoutSessionStatus,
    WorkoutSet,
    WorkoutTemplate,
)
from app.prompts.common import user_ai_style
from app.prompts.versions import (
    WORKOUT_PREVIEW_PROMPT_VERSION,
    WORKOUT_SUMMARY_PROMPT_VERSION,
)
from app.prompts.workout import (
    TIP_MAX_WORDS,
    TIP_MIN_WORDS,
    WORKOUT_GOAL_LABELS,
    build_workout_preview_prompt,
    build_workout_summary_prompt,
)
from app.services.ai_text import (
    COACH_PERSONA_PROMPTS,
    flatten,
    format_weight,
    normalize_persona,
)
from app.services.ai_vision import (
    clamp_sentences,
    count_sentences,
    normalise_score,
    run_text_cascade,
    strip_emojis,
)
from app.services.limits import LimitDecision, can_run_workout_ai
from app.services.muscle_balance import (
    goal_target_multiplier,
    range_status,
    target_range_for_goal,
)
from app.services.muscle_load import build_muscle_map
from app.services.muscle_map import BODY_MUSCLE_GROUPS
from app.services.nutrition import utcnow
from app.services.workout import (
    WORKOUT_GOAL_SETTINGS,
    as_utc,
    measured_rest_times,
    select_quick_start_exercises,
)

logger = logging.getLogger(__name__)


def _json_default(obj: Any) -> str:
    """Serialize values json.dumps cannot handle natively (datetimes in history)."""
    if isinstance(obj, (datetime, date)):
        return obj.isoformat()
    return str(obj)

# Wall-clock budget for one coach answer. `run_text_cascade` bounds every single
# model call; this bounds the cascade as a whole, so the request that asked for a
# verdict always gets an answer - a stored one, or an empty state.
WORKOUT_AI_TASK_TIMEOUT = 90.0

# A verdict on a session is a short piece of advice, not a report: 2-4 sentences
# is one glance on the phone. The upper bound is enforced by a clamp (a model
# drifting into an essay is cut on a sentence end); the lower one is a prompt
# rule only, because padding a verdict the model already wrote well is worse
# than a slightly short one.
SUMMARY_MIN_SENTENCES = 2
SUMMARY_MAX_SENTENCES = 4

# Upper bounds on a prompt, not on the workout: a template with 30 exercises must
# not crowd the exercises the user actually picked out of the answer, and a long
# personal note must not crowd out the rules.
MAX_EXERCISES_IN_PROMPT = 12
MAX_NOTES_CHARS = 400
MAX_RECENT_SESSIONS = 8
# Working sets spelled out per exercise in the prompt, newest first: the last few
# sessions of "weight x reps" are what makes a weight going up while the reps go
# down visible, which a single "last weight" figure cannot show.
MAX_HISTORY_SETS = 3
# Length of the coach's per-exercise lines on the active workout card. The card is
# one exercise wide between two set rows, so a line the model writes at length
# pushes the set list off the screen on a phone and shrinks to nothing on a
# desktop. 12-15 words is what fits there without being cut mid-thought. The upper
# bound is enforced by a clamp; the lower one is a prompt rule only, because
# padding a tip the model already wrote well is worse than a slightly short one.
MAX_MUSCLE_GROUPS = 8
MAX_HIGHLIGHTS = 4
MAX_RECOMMENDATIONS = 2
MAX_POSITIVES = 2
MAX_MISTAKES = 2

# Upper bounds on the new structured report fields. These are advice sections,
# not prose dumps: one line each, clamped so a chatty model cannot push the
# card off the screen.
MAX_COMPARISON_ANALYSIS_CHARS = 500
MAX_INTENSITY_CONCLUSIONS_CHARS = 400
MAX_BALANCE_ANALYSIS_CHARS = 400
MAX_NEXT_WORKOUT_FOCUS_CHARS = 200
MAX_NEXT_WORKOUT_FOCUS_ITEMS = 2

# Plausible ranges for the figures the model proposes. A value outside one of them
# is dropped rather than clamped: printing "340 кг" as a working weight would be
# worse advice than printing no weight at all.
PREVIEW_MAX_SETS = 10
PREVIEW_MAX_REPS = 60
PREVIEW_MAX_WEIGHT_KG = 500.0
PREVIEW_MAX_REST_SECONDS = 600

# A per-exercise line is a target, not a manual.
MAX_NOTE_CHARS = 200
MAX_RECOVERY_CHARS = 400
MAX_HIGHLIGHT_CHARS = 180
MAX_RECOMMENDATION_CHARS = 400

# Reasons the cards show instead of a verdict. They travel with the payload rather
# than living in the UI copy, so the wording sits next to the rule that produced it.
REASON_NO_EXERCISES = "Нет упражнений для плана"
REASON_PREVIEW_FAILED = "Не удалось составить план тренировки"
REASON_NO_SETS = "Нет выполненных подходов"
REASON_FAILED = "Не удалось разобрать тренировку"
REASON_NOT_ANALYZED = "Тренировка ещё не разобрана"
REASON_NOT_FOUND = "Тренировка не найдена"

# Status values for the async AI plan generation on WorkoutSession.ai_plan_status.
AI_PLAN_STATUS_PENDING = "pending"
AI_PLAN_STATUS_AVAILABLE = "available"
AI_PLAN_STATUS_FAILED = "failed"
AI_PLAN_STATUS_NO_EXERCISES = "no_exercises"

# How long the preview endpoint waits for a background-generated plan to land
# before falling back to generating one on the fly. The background task that
# started with the session is the one that should answer; a second caller only
# waits long enough to avoid a redundant model round-trip, never long enough to
# stall the workout screen behind a slow model.
AI_PREVIEW_STORE_WAIT_SECONDS = 45.0

# Per-session locks for the preview endpoint. The background task that started
# with the session writes the plan to `ai_plan_json`; a second caller that finds
# the session still `pending` must not also call the model. The lock is process-
# local (the app runs in one worker) and is keyed by session id, so two
# different sessions never block each other and a session that is never asked
# for again costs nothing. It is an asyncio lock because the guarded section is
# the model call itself, which is async: a threading lock held across an await
# would freeze the event loop for every other coroutine in the same loop.
_ai_preview_locks: Dict[int, "asyncio.Lock"] = {}
_ai_preview_locks_guard = threading.Lock()


def _get_ai_preview_lock(session_id: int) -> "asyncio.Lock":
    """Return the lock for one session, creating it on first use."""
    logger.debug(f"[AI Workout Preview] _get_ai_preview_lock called for session {session_id}")
    with _ai_preview_locks_guard:
        lock = _ai_preview_locks.get(session_id)
        if lock is None:
            lock = asyncio.Lock()
            _ai_preview_locks[session_id] = lock
            logger.debug(f"[AI Workout Preview] Created lock for session {session_id}")
        return lock


def _release_ai_preview_lock(session_id: int) -> None:
    """Drop the per-session lock once no preview request is using it.

    Without this the dict grows one asyncio.Lock per session for the life of the
    process. A lock that is still held (a sibling request is inside the guarded
    section) is left in place, so eviction never removes a lock another caller
    is waiting on; the next request recreates it.
    """
    with _ai_preview_locks_guard:
        lock = _ai_preview_locks.get(session_id)
        if lock is not None and not lock.locked():
            _ai_preview_locks.pop(session_id, None)
            logger.debug(f"[AI Workout Preview] Released lock for session {session_id}")

# Which group an exercise that is not in the catalog is filed under. The session
# stores free-text names, so this is the honest bucket: it is counted, but the
# model is told it is an unnamed group rather than being given a fake name.
OTHER_MUSCLE_GROUP = "прочие мышцы"

# How the database's lowercase English muscle group keys read in Russian.
# The catalog stores `back`, `chest`, `quadriceps` and the rest; the user and
# the coach both speak Russian, so every line that names a group is translated
# here rather than in the markup. A key that is not in the map falls back to
# `OTHER_MUSCLE_GROUP` (which is already Russian), so an unknown group never
# reaches the prompt as raw English.
MUSCLE_GROUP_LABELS = {
    "back": "Спина",
    "chest": "Грудь",
    "quadriceps": "Квадрицепс",
    "hamstrings": "Бицепс бедра",
    "glutes": "Ягодицы",
    "shoulders": "Плечи",
    "biceps": "Бицепс",
    "triceps": "Трицепс",
    "forearms": "Предплечья",
    "abs": "Пресс",
    "calves": "Икры",
    "cardio": "Кардио",
    "full_body": "Всё тело",
    OTHER_MUSCLE_GROUP: "Прочие мышцы",
}

# Warmup sets are not working volume and must not reach AI metrics/prompts.
WARMUP_SET_FILTER = or_(
    WorkoutSet.set_type.is_(None),
    func.lower(WorkoutSet.set_type) != "warmup",
)

_MUSCLE_RU_RE = re.compile(
    r"\b(" + "|".join(re.escape(k) for k in MUSCLE_GROUP_LABELS if k != OTHER_MUSCLE_GROUP) + r")\b",
    re.IGNORECASE,
)
_MUSCLE_RU_MAP = {k.lower(): v for k, v in MUSCLE_GROUP_LABELS.items() if k != OTHER_MUSCLE_GROUP}


def _russianize_muscle_groups(text: str) -> str:
    """Replace known English muscle group keys in text with Russian labels."""
    if not text:
        return text

    def _replace(match: re.Match) -> str:
        return _MUSCLE_RU_MAP.get(match.group(0).lower(), match.group(0))

    return _MUSCLE_RU_RE.sub(_replace, text)


def _translate_muscle_group(value: Any) -> str:
    """The Russian label for a muscle group key, or the honest fallback.

    The database stores lowercase English slugs (`back`, `chest`); everything
    the user sees - the volume pills, the balance analysis, the prompt's
    context block - is Russian. Unknown keys keep their own text rather than
    being mapped to the fallback, so a typo in the catalog does not silently
    rename a group.
    """
    key = " ".join(str(value or "").split()).lower()
    if not key:
        return OTHER_MUSCLE_GROUP
    return MUSCLE_GROUP_LABELS.get(key, key)

# ===== text helpers ============================================================

def _exercise_key(value: Any) -> str:
    """The comparison key of an exercise name.

    Session exercises are free-text names the user typed or picked from the
    catalog, so the same movement arrives with different spacing or casing
    depending on where it was created. Everything that matches names across rows
    goes through this key, the same way `get_last_exercise_sets` compares them.
    """
    return " ".join(str(value or "").split()).lower()


# One bounded line: newlines flattened, capped, no leading or trailing space.
# The model is asked for single sentences, but a chatty answer turns a prompt
# field into a paragraph or a bullet list, and a bullet list on a set row reads
# as a rendering bug. Flattening keeps the card's layout the prompt promised.
_flatten = flatten


def _clean_line(value: Any, limit: int) -> Optional[str]:
    """A single emoji-free line, or None when nothing usable is left."""
    cleaned = strip_emojis(_flatten(value, limit))
    if not cleaned.strip():
        return None
    # A field the model filled with a bare list marker reads as a broken card.
    return cleaned.lstrip("-•*— ").strip() or None


def _clean_tip(value: Any) -> Optional[str]:
    """A coach's line for one exercise, cut to TIP_MAX_WORDS words.

    The rule is asked for in the prompt and applied here, because a model that
    ignores the length still has to produce a card that fits: the cut lands on a
    word end so the line stays readable, and a tip that already fits is left
    exactly as written rather than rephrased.
    """
    cleaned = _clean_line(value, MAX_NOTE_CHARS)
    if not cleaned:
        return None
    if count_sentences(cleaned) > 1:
        logger.info(
            f"[AI Workout] Exercise tip is {count_sentences(cleaned)} sentences, clamping to 1: {cleaned!r}"
        )
        cleaned = clamp_sentences(cleaned, 1)
    words = cleaned.split()
    if len(words) <= TIP_MAX_WORDS:
        return cleaned
    logger.info(
        f"[AI Workout] Exercise tip is {len(words)} words, cutting to {TIP_MAX_WORDS}: {cleaned!r}"
    )
    return " ".join(words[:TIP_MAX_WORDS])


def _clean_optional_number(value: Any, low: float, high: float) -> Optional[float]:
    """A proposed figure inside its plausible range, or None.

    Dropped rather than clamped: a weight of 900 kg is not "a very heavy squat",
    it is the model inventing a number, and printing it as a target would be worse
    than printing nothing.
    """
    if value is None or isinstance(value, bool):
        return None
    try:
        number = float(value)
    except (TypeError, ValueError):
        return None
    if not math.isfinite(number) or number < low or number > high:
        return None
    # Tenths are what the plate maths of the tracker works in, so a weight is
    # rounded there and everything else to whole units.
    return round(number, 1)


def _clean_int(value: Any, low: int, high: int) -> Optional[int]:
    if value is None or isinstance(value, bool):
        return None
    try:
        number = int(round(float(value)))
    except (TypeError, ValueError):
        return None
    if number < low or number > high:
        return None
    return number


def _sanitize_verdict(text: Any) -> str:
    """Apply the verdict rules the model is asked for but cannot be trusted with.

    Same treatment as the dish verdict: emoji stripped, length clamped on a
    sentence end. A verdict that came back short is left short rather than padded
    with filler.
    """
    cleaned = strip_emojis(_flatten(text, 1200))
    if count_sentences(cleaned) > SUMMARY_MAX_SENTENCES:
        cleaned = clamp_sentences(cleaned, SUMMARY_MAX_SENTENCES)
    if count_sentences(cleaned) < SUMMARY_MIN_SENTENCES:
        logger.info(
            f"[AI Workout] ai_summary is shorter than {SUMMARY_MIN_SENTENCES} sentences: "
            f"{count_sentences(cleaned)}"
        )
    return cleaned


# A weight for the prompt: "50", "62.5", or "?" when there is none. `:g` rather
# than `str(float)`, so 50.0 reads as 50 and the model is not shown a precision the
# tracker itself does not use (plates move in 1.25 kg steps).
_fmt_weight = format_weight


def _athlete_line(user: User) -> str:
    """Who the coach is talking to, in the words the profile stores.

    A missing figure is printed as "?" rather than omitted, so the model can tell
    "not set" from "zero" - the difference between "nobody told me anything about
    this lifter" and "a lifter who weighs nothing".
    """
    return (
        f"Профиль: пол {user.gender or '?'}, возраст {user.age if user.age is not None else '?'} лет, "
        f"рост {user.height_cm if user.height_cm is not None else '?'} см, "
        f"вес {user.weight_kg if user.weight_kg is not None else '?'} кг, "
        f"активность {user.activity_level or '?'}. "
        f"Цель по телу: {user.goal or 'не определена'}. "
    )


# ===== context read from the database ===========================================

async def load_workout_metrics(db: AsyncSession, session_id: int) -> Dict[str, Any]:
    """Exact figures of one session, added up by the database.

    Tonnage, set counts, the heaviest completed set: all arithmetic, so the coach
    reasons about the same numbers the history card and the tonnage chart show.
    `coalesce` turns a session with no sets into zeros rather than a NULL row.
    """
    result = await db.execute(
        select(
            func.coalesce(
                func.sum(
                    case(
                        (WorkoutSet.is_completed.is_(True), WorkoutSet.weight_kg * WorkoutSet.reps),
                        else_=0,
                    )
                ),
                0,
            ).label("tonnage_kg"),
            func.count(WorkoutSet.id).label("sets_count"),
            func.coalesce(
                func.sum(case((WorkoutSet.is_completed.is_(True), 1), else_=0)),
                0,
            ).label("completed_sets"),
            func.max(
                case(
                    (WorkoutSet.is_completed.is_(True), WorkoutSet.weight_kg),
                )
            ).label("top_weight_kg"),
            func.coalesce(func.sum(WorkoutSet.reps), 0).label("reps"),
            # The stored duration is filled in when the timer closes the session;
            # the timestamps are the fallback for a session closed another way.
            # `greatest(0, ...)` is the backstop for a row written before the
            # duration was normalised: a negative epoch would otherwise reach the
            # prompt and be quoted back to the user as a negative workout length.
            func.greatest(
                func.coalesce(
                    func.nullif(WorkoutSession.duration_seconds, 0),
                    func.extract("epoch", WorkoutSession.completed_at - WorkoutSession.started_at),
                ),
                0,
            ).label("duration_seconds"),
            WorkoutSession.name.label("name"),
        )
        .select_from(WorkoutSession)
        .join(WorkoutSessionExercise, WorkoutSessionExercise.session_id == WorkoutSession.id)
        .join(WorkoutSet, WorkoutSet.exercise_id == WorkoutSessionExercise.id)
        .where(WorkoutSession.id == session_id, WARMUP_SET_FILTER)
        .group_by(WorkoutSession.id)
    )
    row = result.first()
    if row is None:
        return {
            "tonnage_kg": 0.0,
            "sets_count": 0,
            "completed_sets": 0,
            "top_weight_kg": 0.0,
            "reps": 0,
            "duration_seconds": 0,
            "name": None,
        }
    return {
        "tonnage_kg": float(row.tonnage_kg or 0),
        "sets_count": int(row.sets_count or 0),
        "completed_sets": int(row.completed_sets or 0),
        "top_weight_kg": float(row.top_weight_kg or 0),
        "reps": int(row.reps or 0),
        "duration_seconds": int(row.duration_seconds or 0),
        "name": row.name,
    }


async def load_muscle_volume(db: AsyncSession, session_id: int, user_id: int) -> List[Dict[str, Any]]:
    """Tonnage and set count per muscle group, as the database summed them.

    Session exercises are free-text names, so the group is resolved through the
    catalog (a global entry or the user's own), the same join the tonnage filter
    uses. An exercise nobody catalogued lands in `OTHER_MUSCLE_GROUP` instead of
    being dropped: its tonnage is still real work, and the verdict is told the
    group has no name rather than being given an invented one.
    """
    # An outer join is what makes the fallback reachable: an inner one silently
    # drops every exercise missing from the catalog, which is exactly the case the
    # fallback exists for.
    muscle_group = func.coalesce(ExerciseCatalog.muscle_group, literal(OTHER_MUSCLE_GROUP))
    result = await db.execute(
        select(
            muscle_group.label("muscle_group"),
            func.coalesce(func.sum(WorkoutSet.weight_kg * WorkoutSet.reps), 0).label("tonnage_kg"),
            func.count(WorkoutSet.id).label("sets_count"),
        )
        .select_from(WorkoutSessionExercise)
        .join(WorkoutSet, WorkoutSet.exercise_id == WorkoutSessionExercise.id)
        .outerjoin(
            ExerciseCatalog,
            (func.lower(ExerciseCatalog.name) == func.lower(WorkoutSessionExercise.name))
            & or_(ExerciseCatalog.user_id.is_(None), ExerciseCatalog.user_id == user_id),
        )
        .where(
            WorkoutSessionExercise.session_id == session_id,
            WorkoutSet.is_completed.is_(True),
            WorkoutSet.weight_kg.isnot(None),
            WorkoutSet.reps.isnot(None),
            WARMUP_SET_FILTER,
        )
        .group_by(muscle_group)
        .order_by(func.sum(WorkoutSet.weight_kg * WorkoutSet.reps).desc())
        .limit(MAX_MUSCLE_GROUPS)
    )
    return [
        {
            "muscle_group": _translate_muscle_group(row.muscle_group),
            "tonnage_kg": round(float(row.tonnage_kg or 0), 1),
            "sets_count": int(row.sets_count or 0),
        }
        for row in result.all()
    ]


async def load_rest_stats(db: AsyncSession, session_id: int) -> Dict[str, Any]:
    """Rest intervals between consecutive completed sets, computed from timestamps.

    A break only counts inside one exercise: the time between the last set of
    an exercise and the first set of the next is the changeover, and counting
    it as a rest is what made the coach quote breaks the user never took. The
    same rules the session service applies to the stored measurements are used
    here, so the coach and the history card read the same numbers - including
    the rule that a set which was not performed breaks the chain of gaps.
    """
    result = await db.execute(
        select(
            WorkoutSessionExercise.id.label("exercise_id"),
            WorkoutSet.completed_at.label("completed_at"),
            WorkoutSet.rest_time_seconds.label("rest_time_seconds"),
        )
        .join(WorkoutSessionExercise, WorkoutSet.exercise_id == WorkoutSessionExercise.id)
        .where(WorkoutSessionExercise.session_id == session_id)
        .order_by(WorkoutSessionExercise.order, WorkoutSet.set_number)
    )
    rests = measured_rest_times(
        (row.exercise_id, row.completed_at, row.rest_time_seconds)
        for row in result.all()
    )
    intervals = [rest for rest in rests if rest is not None]
    if not intervals:
        return {
            "avg_rest_seconds": 0,
            "max_rest_seconds": 0,
            "min_rest_seconds": 0,
            "samples": 0,
        }

    return {
        "avg_rest_seconds": int(sum(intervals) / len(intervals)),
        "max_rest_seconds": int(max(intervals)),
        "min_rest_seconds": int(min(intervals)),
        "samples": len(intervals),
    }


async def _load_working_sets(
    db: AsyncSession,
    session_ids: Sequence[int],
    *,
    exclude_session_id: Optional[int] = None,
) -> Dict[Tuple[str, int], Dict[str, float]]:
    """The working set of every exercise in every given session, keyed by both.

    The aggregate above reports the heaviest weight and the highest reps of a
    session as two separate maxima, which can come from two different sets: a
    "60 kg on 12 reps" line that was never performed. This reads the sets of the
    same bounded window and keeps the heaviest one per exercise per session, so
    a "60x8" in the prompt is a set the user actually did.

    One query for the whole window, the same reason as the aggregate above: a
    12-exercise plan stays a fixed number of reads instead of one per exercise.
    """
    if not session_ids:
        return {}

    result = await db.execute(
        select(
            WorkoutSessionExercise.name.label("name"),
            WorkoutSession.id.label("session_id"),
            WorkoutSet.weight_kg.label("weight_kg"),
            WorkoutSet.reps.label("reps"),
        )
        .select_from(WorkoutSessionExercise)
        .join(WorkoutSet, WorkoutSet.exercise_id == WorkoutSessionExercise.id)
        .join(WorkoutSession, WorkoutSession.id == WorkoutSessionExercise.session_id)
        .where(
            WorkoutSessionExercise.session_id.in_(session_ids),
            WorkoutSet.is_completed.is_(True),
            WorkoutSet.weight_kg.isnot(None),
            WorkoutSet.reps.isnot(None),
            WARMUP_SET_FILTER,
            *(
                [WorkoutSession.id != exclude_session_id]
                if exclude_session_id is not None
                else []
            ),
        )
    )

    working: Dict[Tuple[str, int], Dict[str, float]] = {}
    for row in result.all():
        key = _exercise_key(row.name)
        if not key:
            continue
        pair = {"weight_kg": float(row.weight_kg or 0), "reps": int(row.reps or 0)}
        best = working.get((key, row.session_id))
        # Heaviest set wins, and equal weight is broken by reps, so a top set of
        # eight reads as the working set instead of the five that preceded it.
        if best is None or (pair["weight_kg"], pair["reps"]) > (best["weight_kg"], best["reps"]):
            working[(key, row.session_id)] = pair
    return working


async def load_recent_performance(
    db: AsyncSession,
    user_id: int,
    exercise_names: Sequence[str],
    *,
    exclude_session_id: Optional[int] = None,
) -> Dict[str, Dict[str, Any]]:
    """What the user actually lifts, per exercise, from the last few sessions.

    The preview may not invent a working weight, so it has to be told the real
    one. This is the history the plan reasons about: the last working set, the
    working sets of the last `MAX_HISTORY_SETS` sessions as weight x reps, the
    best estimated 1RM (Epley, the same formula the tonnage trend uses) and the
    tonnage of the recent sessions, oldest first, so "up" reads as up.

    The window is the last `MAX_RECENT_SESSIONS` completed sessions, read in two
    queries (aggregates, then the sets themselves) rather than one query per
    exercise, so a 12-exercise plan stays a fixed number of reads.

    `exclude_session_id` leaves one session out of both reads: when the verdict
    is built for a session, its own sets are already given exactly above, and
    counting them twice would make every trend end in the number being judged.
    """
    names = [str(name).strip() for name in exercise_names if str(name or "").strip()]
    if not names:
        return {}

    recent = select(WorkoutSession.id).where(
        WorkoutSession.user_id == user_id,
        WorkoutSession.status == WorkoutSessionStatus.COMPLETED,
    ).order_by(WorkoutSession.started_at.desc()).limit(MAX_RECENT_SESSIONS)
    session_ids = list((await db.execute(recent)).scalars().all())
    if not session_ids:
        return {}

    result = await db.execute(
        select(
            WorkoutSessionExercise.name.label("name"),
            WorkoutSession.id.label("session_id"),
            func.coalesce(func.sum(WorkoutSet.weight_kg * WorkoutSet.reps), 0).label("tonnage_kg"),
            func.count(WorkoutSet.id).label("sets_count"),
            func.max(WorkoutSet.weight_kg).label("top_weight_kg"),
            func.max(WorkoutSet.reps).label("top_reps"),
            func.max(WorkoutSet.weight_kg * (1 + WorkoutSet.reps / 30.0)).label("best_e1rm"),
            WorkoutSession.started_at.label("started_at"),
        )
        .select_from(WorkoutSessionExercise)
        .join(WorkoutSet, WorkoutSet.exercise_id == WorkoutSessionExercise.id)
        .join(WorkoutSession, WorkoutSession.id == WorkoutSessionExercise.session_id)
        .where(
            WorkoutSessionExercise.session_id.in_(session_ids),
            WorkoutSet.is_completed.is_(True),
            WorkoutSet.weight_kg.isnot(None),
            WorkoutSet.reps.isnot(None),
            WARMUP_SET_FILTER,
            *(
                [WorkoutSession.id != exclude_session_id]
                if exclude_session_id is not None
                else []
            ),
        )
        .group_by(WorkoutSessionExercise.name, WorkoutSession.id, WorkoutSession.started_at)
        # Newest first: `entries[0]` is read as the last performance of the
        # exercise, so the order has to come from the query and not from whatever
        # order the grouping happens to produce.
        .order_by(WorkoutSession.started_at.desc(), WorkoutSession.id.desc())
    )

    history: Dict[str, List[Dict[str, Any]]] = {}
    for row in result.all():
        name = _flatten(row.name, 255)
        key = _exercise_key(name)
        if not key:
            continue
        history.setdefault(key, []).append(
            {
                "name": name,
                "session_id": row.session_id,
                "tonnage_kg": float(row.tonnage_kg or 0),
                "sets_count": int(row.sets_count or 0),
                "top_weight_kg": float(row.top_weight_kg or 0),
                "top_reps": int(row.top_reps or 0),
                "best_e1rm": float(row.best_e1rm or 0),
                "started_at": as_utc(row.started_at),
            }
        )

    working_sets = await _load_working_sets(
        db, session_ids, exclude_session_id=exclude_session_id
    )

    profile: Dict[str, Dict[str, Any]] = {}
    # A session with no start time sorts first rather than crashing the
    # comparison between an aware and a naive datetime.
    epoch = datetime.min.replace(tzinfo=timezone.utc)
    for key, entries in history.items():
        newest = max(entries, key=lambda entry: (entry["started_at"] or epoch, entry["session_id"]))
        # Oldest first, so "up" in the prompt reads as up on screen.
        trend = sorted(entries, key=lambda entry: (entry["started_at"] or epoch, entry["session_id"]))
        # Newest first, because the next session starts from the last set: the
        # sequence is what shows a weight that went up while the reps went down.
        recent_sets: List[Dict[str, Any]] = []
        for entry in reversed(trend):
            pair = working_sets.get((key, entry["session_id"]))
            if pair:
                recent_sets.append(dict(pair))
            if len(recent_sets) >= MAX_HISTORY_SETS:
                break
        newest_pair = working_sets.get((key, newest["session_id"])) or {}
        profile[key] = {
            "name": newest["name"],
            # Use the actual top working set pair (weight and reps from the
            # same set), not independent maxima that may come from two sets.
            "last_weight_kg": newest_pair.get("weight_kg", newest["top_weight_kg"]),
            "last_reps": newest_pair.get("reps", newest["top_reps"]),
            "best_e1rm_kg": round(max((entry["best_e1rm"] for entry in entries), default=0.0), 1),
            "recent_sets": recent_sets,
            "tonnage_trend": [round(entry["tonnage_kg"], 1) for entry in trend],
            "sessions": len(entries),
            "total_sets": sum(entry["sets_count"] for entry in entries),
        }
    return profile


def _performance_line(profile: Dict[str, Any]) -> str:
    """One prompt line per exercise the user has done before."""
    name = _flatten(profile.get("name"), 80)
    trend = profile.get("tonnage_trend") or []
    trend_text = " -> ".join(_fmt_weight(value) for value in trend) if trend else "?"
    sets_text = (
        " -> ".join(
            f"{_fmt_weight(entry.get('weight_kg'))}x{entry.get('reps') or 0}"
            for entry in (profile.get("recent_sets") or [])
        )
        or "?"
    )
    return (
        f"- {name}: прошлый рабочий вес {_fmt_weight(profile.get('last_weight_kg'))} кг на "
        f"{profile.get('last_reps') or 0} повт., рабочие подходы последних тренировок "
        f"(от свежей к старой): {sets_text}, "
        f"лучшая оценка 1ПМ "
        f"{_fmt_weight(profile.get('best_e1rm_kg'))} кг, тоннаж последних "
        f"{profile.get('sessions') or 0} тренировок: {trend_text} кг, "
        f"всего подходов {profile.get('total_sets') or 0}."
    )


def _muscle_line(entry: Dict[str, Any]) -> str:
    return (
        f"- {entry['muscle_group']}: {_fmt_weight(entry['tonnage_kg'])} кг тоннажа, "
        f"{entry['sets_count']} подходов"
    )


def _is_warmup_session_set(workout_set: Any) -> bool:
    return str(getattr(workout_set, "set_type", None) or "normal").strip().lower() == "warmup"


def _current_exercise_lines(session: Any) -> List[str]:
    """What the user actually did in this session, exercise by exercise.

    Totals alone cannot support an objective verdict: to compare the session
    with previous ones and point at real mistakes, the coach needs the sets,
    working weight and tonnage of each exercise performed today. Built from
    the eager-loaded session tree; sessions detached from their sets simply
    produce an empty block instead of guessing.
    """
    exercises = list(getattr(session, "exercises", None) or [])
    exercises.sort(
        key=lambda ex: (
            getattr(ex, "order", 0) or 0,
            getattr(ex, "id", 0) or 0,
        )
    )
    lines: List[str] = []
    for exercise in exercises[:MAX_EXERCISES_IN_PROMPT]:
        name = _flatten(getattr(exercise, "name", ""), 80) or "Упражнение"
        raw_sets = list(getattr(exercise, "sets", None) or [])
        raw_sets = [item for item in raw_sets if not _is_warmup_session_set(item)]
        if not raw_sets:
            continue
        raw_sets.sort(key=lambda item: getattr(item, "set_number", 0) or 0)
        completed = [item for item in raw_sets if getattr(item, "is_completed", False)]
        parts = [f"выполнено {len(completed)} из {len(raw_sets)} подходов"]
        exercise_type = str(getattr(exercise, "exercise_type", "") or "weight_reps")
        if exercise_type in ("duration_only", "duration_distance"):
            seconds = sum(int(getattr(item, "duration_seconds", 0) or 0) for item in completed)
            meters = sum(float(getattr(item, "distance_m", 0) or 0) for item in completed)
            if seconds:
                parts.append(f"время {seconds} сек")
            if meters:
                parts.append(f"дистанция {int(meters)} м")
        else:
            working = [
                item for item in completed
                if getattr(item, "weight_kg", None) is not None
                and getattr(item, "reps", None) is not None
            ]
            if working:
                shown = working[:8]
                pairs = ", ".join(
                    f"{_fmt_weight(item.weight_kg)}x{int(item.reps)}"
                    for item in shown
                )
                if len(working) > len(shown):
                    pairs += ", ..."
                tonnage = sum(
                    float(item.weight_kg or 0) * int(item.reps or 0)
                    for item in working
                )
                best = max(
                    working,
                    key=lambda item: (float(item.weight_kg or 0), int(item.reps or 0)),
                )
                parts.append(f"рабочие подходы: {pairs}")
                parts.append(f"тоннаж {_fmt_weight(tonnage)} кг")
                parts.append(
                    f"лучший подход {_fmt_weight(best.weight_kg)} кг x {int(best.reps)}"
                )
            else:
                reps = sum(int(getattr(item, "reps", 0) or 0) for item in completed)
                if reps:
                    parts.append(f"повторений {reps}")
        lines.append(_flatten(f"- {name}: " + ", ".join(parts) + ".", 320))
    return lines


TRAINING_GOAL_LABELS = {
    "strength": "сила",
    "hypertrophy": "набор мышц (гипертрофия)",
    "fat_loss": "похудение и тонус",
    "endurance": "выносливость",
    "general": "общая форма и тонус",
}

USER_GOAL_TO_TRAINING_GOAL = {
    "gain": "hypertrophy",
    "lose": "fat_loss",
    "maintain": "general",
}

SPLIT_TYPE_LABELS = {
    "full_body": "всё тело",
    "upper_lower": "верх / низ",
    "ppl": "тяни / толкай / ноги",
    "bro": "сплит",
    "custom": "свой набор дней",
}

LOAD_STATUS_LABELS = {
    "below_target": "ниже цели",
    "within_target": "в пределах цели",
    "above_target": "выше цели",
    "insufficient_data": "недостаточно данных",
    "no_data": "нет данных",
}

LOAD_CONFIDENCE_LABELS = {
    "high": "высокая",
    "medium": "средняя",
    "low": "низкая",
}


def _format_target_range(target: Optional[Dict[str, Any]]) -> str:
    if not target:
        return "—"
    return f"{float(target['min']):g}–{float(target['max']):g}"


async def load_training_load_context(
    db: AsyncSession,
    user: User,
    *,
    now: Optional[datetime] = None,
) -> Dict[str, Any]:
    """Weekly/monthly muscle stimulus vs reference norms and the user's goal.

    The coach must not judge balance by one session: a split day naturally
    targets two or three groups. This context turns the same muscle-map
    aggregation the body map uses (primary set = 1, synergist = 0.5 stimulus
    sets) into 7-day and 28-day numbers per body group, compares them with the
    goal-adjusted weekly/monthly reference ranges and records the active
    program's split so a push/pull/legs day is read as planned work.

    Best-effort: a failed read returns an explicit "no statistics" note rather
    than breaking the verdict, and tests with stubbed DB sessions keep working.
    """
    moment = as_utc(now) if now is not None else utcnow()
    profile_goal = str(getattr(user, "goal", None) or "").strip().lower()
    goal_key = USER_GOAL_TO_TRAINING_GOAL.get(profile_goal, "general")
    program = None
    try:
        program_result = await db.execute(
            select(WorkoutProgram)
            .where(
                WorkoutProgram.user_id == user.id,
                WorkoutProgram.status == "active",
            )
            .limit(1)
        )
        program = program_result.scalar_one_or_none()
    except Exception as exc:  # pragma: no cover - defensive against stub/legacy db
        logger.warning("[AI Workout Summary] Active program read failed: %s", exc)
        program = None

    program_goal = str(getattr(program, "goal", None) or "").strip().lower() if program else ""
    if program_goal in TRAINING_GOAL_LABELS and program_goal != "general":
        goal_key = program_goal
    goal_label = TRAINING_GOAL_LABELS.get(goal_key, goal_key)
    factor = goal_target_multiplier(goal_key)

    goal_parts = [
        f"Цель пользователя для оценки нагрузки: {goal_label} (ключ: {goal_key}); "
        f"цель профиля по телу: {profile_goal or 'не указана'}."
    ]
    if program is not None:
        split_key = str(getattr(program, "split_type", None) or "custom").strip().lower()
        goal_parts.append(
            "Активная программа: "
            f"«{_flatten(getattr(program, 'name', ''), 100)}», "
            f"цель программы: {TRAINING_GOAL_LABELS.get(program_goal, program_goal or 'не указана')}, "
            f"сплит: {SPLIT_TYPE_LABELS.get(split_key, split_key)}, "
            f"тренировок в неделю: {getattr(program, 'days_per_week', None) or '?'}."
        )
    else:
        goal_parts.append("Активная программа не выбрана; ориентируйся на цель профиля и фактические данные.")

    goal_parts.append(
        "Нормы нагрузки даны в стимул-подходах: основная мышца получает 1.0 за подход, "
        "синергист — 0.5. Базовые недельные диапазоны: крупные мышцы (грудь, спина, квадрицепсы) — "
        "8–16, средние (бицепс бедра, ягодицы, плечи, бицепсы, трицепсы, икры) — 6–12, "
        "пресс и предплечья — 4–10 стимул-подходов в неделю. "
        f"Диапазоны скорректированы под цель (коэффициент {factor:g}); цель за 28 дней — "
        "недельный диапазон × 4. Это ориентир для оценки, а не медицинская норма."
    )

    context: Dict[str, Any] = {
        "available": False,
        "goal_key": goal_key,
        "goal_label": goal_label,
        "goal_factor": factor,
        "program_name": getattr(program, "name", None) if program else None,
        "program_goal": program_goal or None,
        "split_type": getattr(program, "split_type", None) if program else None,
        "confidence": "low",
        "history_days": 0.0,
        "mapping_coverage": 0.0,
        "context_note": " ".join(goal_parts),
        "group_lines": [],
        "groups": [],
        "cardio": None,
    }

    try:
        map_data = await build_muscle_map(db, user.id, now=moment)
    except Exception as exc:
        logger.warning("[AI Workout Summary] Muscle load context read failed: %s", exc)
        context["context_note"] = " ".join(goal_parts) + (
            " Недельная и месячная статистика по мышечным группам недоступна: "
            "не делай выводов о перекосе по группам."
        )
        return context

    overall = map_data.get("overall") or {}
    confidence = str(overall.get("confidence") or "low")
    history_days = float(overall.get("history_days") or 0.0)
    mapping_coverage = float(overall.get("mapping_coverage") or 0.0)
    groups = map_data.get("groups") or {}
    lines: List[str] = []
    load_groups: List[Dict[str, Any]] = []

    for group_key in BODY_MUSCLE_GROUPS:
        metrics = groups.get(group_key) or {}
        week_target = target_range_for_goal(group_key, goal_key)
        if not week_target:
            continue
        week_sets = float(metrics.get("stimulus_sets_7d") or 0.0)
        primary_sets = float(metrics.get("primary_sets_7d") or 0.0)
        secondary_sets = float(metrics.get("secondary_sets_7d") or 0.0)
        baseline_weekly = float(metrics.get("baseline_weekly_stimulus_sets") or 0.0)
        month_sets = round(week_sets + baseline_weekly * 3.0, 1)
        month_target = {
            "min": round(week_target["min"] * 4.0, 1),
            "max": round(week_target["max"] * 4.0, 1),
        }
        week_status_key = range_status(week_sets, week_target)
        month_status_key = range_status(month_sets, month_target)
        week_status = LOAD_STATUS_LABELS.get(week_status_key, "")
        month_status = LOAD_STATUS_LABELS.get(month_status_key, "")
        recovery = float(metrics.get("recovery_pct") or 0.0)
        label = _translate_muscle_group(group_key)
        lines.append(
            f"- {label}: 7 дней — {week_sets:g} стимул-подходов "
            f"(основных {primary_sets:g}, синергистских {secondary_sets:g}; "
            f"цель {_format_target_range(week_target)} — {week_status}); "
            f"28 дней — {month_sets:g} (цель {_format_target_range(month_target)} — {month_status}); "
            f"восстановление {recovery:g}%."
        )
        load_groups.append({
            "muscle_group": label,
            "muscle_key": group_key,
            "week_sets": round(week_sets, 1),
            "week_primary_sets": round(primary_sets, 1),
            "week_secondary_sets": round(secondary_sets, 1),
            "week_target_min": week_target["min"],
            "week_target_max": week_target["max"],
            "week_status": week_status_key,
            "month_sets": month_sets,
            "month_target_min": month_target["min"],
            "month_target_max": month_target["max"],
            "month_status": month_status_key,
            "recovery_pct": round(recovery, 1),
        })

    cardio = map_data.get("cardio") or {}
    cardio_entry = None
    if cardio.get("minutes_7d") is not None:
        cardio_target = cardio.get("target_weekly") or {}
        cardio_status_key = str(cardio.get("volume_status") or "")
        cardio_status = LOAD_STATUS_LABELS.get(cardio_status_key, "")
        baseline_cardio = float(cardio.get("baseline_weekly_minutes") or 0.0)
        minutes_7d = float(cardio.get("minutes_7d") or 0.0)
        minutes_28d = round(minutes_7d + baseline_cardio * 3.0, 1)
        lines.append(
            f"- Кардио: 7 дней — {minutes_7d:g} мин "
            f"(цель {_format_target_range(cardio_target)} мин/нед — {cardio_status}); "
            f"28 дней — {minutes_28d:g} мин."
        )
        cardio_entry = {
            "minutes_7d": round(minutes_7d, 1),
            "minutes_28d": minutes_28d,
            "target_min": cardio_target.get("min"),
            "target_max": cardio_target.get("max"),
            "status": cardio_status_key,
        }

    confidence_note = (
        f"Достоверность недельной и месячной статистики: "
        f"{LOAD_CONFIDENCE_LABELS.get(confidence, confidence)} "
        f"(история {history_days:g} дн., покрытие сопоставления упражнений "
        f"{round(mapping_coverage * 100)}%)."
    )
    if confidence == "low":
        confidence_note += (
            " При низкой достоверности не делай выводов о перекосе по группам — "
            "сообщи, что данных для такого вывода недостаточно."
        )
    goal_parts.append(confidence_note)

    context.update({
        "available": bool(lines),
        "confidence": confidence,
        "history_days": history_days,
        "mapping_coverage": mapping_coverage,
        "context_note": " ".join(goal_parts),
        "group_lines": lines,
        "groups": load_groups,
        "cardio": cardio_entry,
    })
    return context


# ===== preview =================================================================

PREVIEW_REQUIRED_FIELDS = ["recommendations"]


def _preview_validator(requested: Sequence[str], performance: Optional[Dict[str, Dict[str, Any]]] = None) -> Any:
    """Build the validate callback that knows which exercises were asked for."""

    allowed = [" ".join(str(name).split()).lower() for name in requested]

    def validate(result: Dict[str, Any]) -> Dict[str, Any]:
        return _validate_workout_preview(result, allowed, performance)

    return validate


def _bounded_preview_weight(
    raw: Any,
    performance: Optional[Dict[str, Dict[str, Any]]],
    exercise_key: str,
) -> Optional[float]:
    """Never let the model invent or wildly inflate a working weight.

    Without performance context (legacy direct calls) keep the old 0..500
    validation. With context: no history -> no weight; history -> at most +10%
    of the user's last working weight.
    """
    if performance is None:
        return _clean_optional_number(raw, 0, PREVIEW_MAX_WEIGHT_KG)
    entry = performance.get(exercise_key) or {}
    last_weight = float(entry.get("last_weight_kg") or 0)
    if last_weight <= 0:
        return None
    ceiling = min(PREVIEW_MAX_WEIGHT_KG, last_weight * 1.10)
    return _clean_optional_number(raw, 0, ceiling)


def _validate_workout_preview(
    result: Dict[str, Any],
    allowed: Sequence[str],
    performance: Optional[Dict[str, Dict[str, Any]]] = None,
) -> Dict[str, Any]:
    """Check the answer is a usable plan and normalise its ranges.

    The plan is matched back onto the requested exercises by name and anything
    left over is dropped: the model answered, but it cannot change the workout.
    A plan that matches nothing is a failure rather than an empty one - the
    cascade then tries the next model, and an exercise-less card never reaches the
    screen.
    """
    if not isinstance(result, dict):
        raise ValueError(f"Response must be a JSON object, got {type(result).__name__}")

    for field in PREVIEW_REQUIRED_FIELDS:
        if field not in result:
            raise ValueError(f"Missing required field: {field}")

    raw = result["recommendations"]
    if not isinstance(raw, list):
        raise ValueError("recommendations must be a list")

    by_name: Dict[str, Dict[str, Any]] = {}
    for item in raw:
        if not isinstance(item, dict):
            continue
        name = _flatten(item.get("name"), 255)
        if not name:
            continue
        by_name.setdefault(_exercise_key(name), item)

    recommendations: List[Dict[str, Any]] = []
    for wanted in allowed:
        item = by_name.get(wanted)
        if item is None:
            logger.info(f"[AI Workout] Preview has no recommendation for {wanted!r}, leaving its targets to the template")
            continue
        recommendations.append(
            {
                "name": _flatten(item.get("name"), 255) or wanted,
                "sets": _clean_int(item.get("sets"), 1, PREVIEW_MAX_SETS),
                "reps": _clean_int(item.get("reps"), 1, PREVIEW_MAX_REPS),
                "weight_kg": _bounded_preview_weight(
                    item.get("weight_kg"), performance, wanted
                ),
                "rest_seconds": _clean_int(item.get("rest_seconds"), 0, PREVIEW_MAX_REST_SECONDS),
                "focus": _clean_tip(item.get("focus")),
                "motivation": _clean_tip(item.get("motivation")),
            }
        )

    if not recommendations:
        raise ValueError("recommendations matched none of the requested exercises")

    result["recommendations"] = recommendations
    result["focus"] = _clean_line(result.get("focus"), MAX_NOTE_CHARS)
    result["motivation"] = _clean_line(result.get("motivation"), MAX_NOTE_CHARS)
    return result


async def generate_workout_preview_payload(
    exercises: Sequence[Dict[str, Any]],
    *,
    session_name: Optional[str] = None,
    goal: Optional[str] = None,
    user: User,
    performance: Optional[Dict[str, Dict[str, Any]]] = None,
    reduce: bool = False,
) -> Dict[str, Any]:
    """Ask the cascade for one session plan, bounded as a whole."""
    performance = performance or {}
    # The exercise order is the contract: the plan is matched back onto the list in
    # the order the workout will be done in, so a set is only ever used for the
    # membership test and never for the answer's order.
    names = [_exercise_key(item.get("name")) for item in exercises]
    wanted = set(names)
    performance_lines = [
        _performance_line(entry) for key, entry in performance.items() if key in wanted
    ]
    style = user_ai_style(user)
    prompt = build_workout_preview_prompt(
        exercises,
        session_name=session_name,
        goal=goal,
        athlete_line=_athlete_line(user),
        performance_lines=performance_lines,
        persona=style.persona,
        persona_custom_text=style.persona_custom_text,
        address_style=style.address_style,
        response_length=style.response_length,
        humor_enabled=style.humor_enabled,
        user_name=style.user_name,
        reduce=reduce,
        tone_kindness=style.tone_kindness,
        tone_directness=style.tone_directness,
        tone_humor=style.tone_humor,
        tone_sarcasm=style.tone_sarcasm,
    )
    return await run_text_cascade(
        prompt,
        _preview_validator(names, performance),
        "[AI Workout Preview]",
        timeout=WORKOUT_AI_TASK_TIMEOUT,
    )


def _preview_payload(
    name: Optional[str],
    *,
    available: bool,
    reason: Optional[str] = None,
    recommendations: Optional[List[Dict[str, Any]]] = None,
    focus: Optional[str] = None,
    motivation: Optional[str] = None,
    limit: Optional[LimitDecision] = None,
) -> Dict[str, Any]:
    """Shape of the preview answer, for both the plan and the empty path.

    `name` travels even when there is no plan, so the user can still start the
    workout without the coach rather than being stopped by a missing answer.
    """
    return {
        "name": name,
        "available": available,
        "reason": reason,
        "recommendations": recommendations or [],
        "focus": focus,
        "motivation": motivation,
        "limit": _limit_entry(limit),
        "prompt_version": WORKOUT_PREVIEW_PROMPT_VERSION,
    }


async def build_workout_preview(
    db: AsyncSession,
    user: User,
    *,
    template=None,
    exercises: Optional[Sequence[str]] = None,
    goal: Optional[str] = None,
    name: Optional[str] = None,
    reduce: bool = False,
) -> Dict[str, Any]:
    """The plan for the session about to start, or the reason there is none.

    Never raises. A model failure degrades to an empty plan and the user starts
    the workout without the coach - a plan is an addition to a workout, and losing
    it must never cost the workout itself.

    The quota is reported, not consumed. The Free tier's weekly allowance is for
    the retrospective analysis, which is the expensive half and the one the limits
    table names; a plan for a workout that is about to happen stays available so
    the user is not met with a paywall between two presses of the same button.

    `reduce` asks the coach for a shorter plan: the session it describes is the
    strength variant, which keeps the compound lifts and drops the accessories,
    so the plan has to talk about the same movements the user will actually do.
    """
    limit = can_run_workout_ai(user)

    if template is not None:
        planned = [
            {
                "name": ex.name,
                "sets": ex.target_sets,
                "reps": ex.target_reps,
                "weight_kg": ex.target_weight_kg,
                "rest_seconds": ex.rest_seconds,
            }
            for ex in sorted(template.exercises or [], key=lambda e: (e.order or 0, e.id))
        ]
        session_name = name or template.name
    else:
        seen = set()
        planned = []
        for raw in exercises or []:
            clean = _flatten(raw, 255)
            key = _exercise_key(clean)
            if not clean or key in seen:
                continue
            seen.add(key)
            planned.append({"name": clean})
        session_name = name

        # A goal-only preview is the quick start: the session picks its exercises
        # from the catalog by goal, so the plan resolves them the same way instead
        # of arriving with nothing to say about.
        if not planned and goal:
            settings = WORKOUT_GOAL_SETTINGS.get(
                (goal or "").strip().lower(), WORKOUT_GOAL_SETTINGS["hypertrophy"]
            )
            try:
                catalog_result = await select_quick_start_exercises(db, goal, reduce=reduce)
            except TypeError:
                catalog_result = await select_quick_start_exercises(db, goal)
            planned = [
                {
                    "name": ex.name,
                    "sets": settings["default_sets"],
                    "reps": settings["default_reps"],
                    "rest_seconds": settings["default_rest_seconds"],
                }
                for ex in catalog_result
            ]

    if len(planned) > MAX_EXERCISES_IN_PROMPT:
        logger.info(
            f"[AI Workout Preview] {len(planned)} exercises asked for, showing the first {MAX_EXERCISES_IN_PROMPT}"
        )
        planned = planned[:MAX_EXERCISES_IN_PROMPT]

    if not planned:
        return _preview_payload(session_name, available=False, reason=REASON_NO_EXERCISES, limit=limit)

    performance = await load_recent_performance(db, user.id, [item["name"] for item in planned])

    try:
        payload = await generate_workout_preview_payload(
            planned,
            session_name=session_name,
            goal=goal,
            user=user,
            performance=performance,
        )
    except Exception as e:
        logger.exception(f"[AI Workout Preview] Plan for user {user.id} failed: {e}")
        await db.rollback()
        return _preview_payload(session_name, available=False, reason=REASON_PREVIEW_FAILED, limit=limit)

    return _preview_payload(
        session_name,
        available=True,
        recommendations=payload.get("recommendations") or [],
        focus=payload.get("focus"),
        motivation=payload.get("motivation"),
        limit=limit,
    )


async def build_workout_preview_and_store(
    session_id: int,
    db: Optional[AsyncSession] = None,
) -> None:
    """Generate a preview plan for a session and persist it.

    Called as a background task when a session is started with
    `with_ai_plan=true`. The plan is generated from the session's template (or
    its exercises) and stored on `ai_plan_json` with the status on
    `ai_plan_status`. A failure sets the status to `failed` but never raises:
    the workout must start regardless of whether the coach answered.

    `db` is accepted only for backward compatibility / test stubs; when omitted
    (the normal background-task path), a fresh session is opened via
    `async_session_maker()` so the request-scoped session is not shared across
    the task boundary.
    """
    logger.info(f"[AI Workout Preview] Background task starting for session {session_id}")
    
    # For test compatibility, detect if this is a test stub
    async def _use_session(session_obj):
        nonlocal session_id
        # session_obj is the db/session to use
        fresh_db = session_obj
        # Bound before the first query: if that query itself raises, the
        # handler below still needs a value to test instead of hitting
        # UnboundLocalError and leaving ai_plan_status stuck on "pending".
        session = None
        try:
            result = await fresh_db.execute(
                select(WorkoutSession)
                .where(WorkoutSession.id == session_id)
                .options(
                    selectinload(WorkoutSession.template).selectinload(WorkoutTemplate.exercises),
                    selectinload(WorkoutSession.exercises).selectinload(WorkoutSessionExercise.sets),
                )
            )
            session = result.scalar_one_or_none()
            if session is None:
                logger.warning(f"[AI Workout Preview] Session {session_id} not found")
                return

            user = await fresh_db.get(User, session.user_id)
            if user is None:
                logger.warning(f"[AI Workout Preview] User {session.user_id} for session {session_id} not found")
                return

            session.ai_plan_status = AI_PLAN_STATUS_PENDING
            await fresh_db.commit()

            template = session.template

            exercise_names: Optional[List[str]] = None
            if session.exercises:
                exercise_names = [
                    ex.name
                    for ex in sorted(session.exercises, key=lambda e: (e.order or 0, e.id))
                ]

            payload = await build_workout_preview(
                fresh_db,
                user,
                template=template,
                exercises=exercise_names,
                goal=None,
                name=session.name,
            )

            if payload.get("available"):
                session.ai_plan_json = json.dumps(payload, ensure_ascii=False, default=_json_default)
                session.ai_plan_status = AI_PLAN_STATUS_AVAILABLE
                logger.info(f"[AI Workout Preview] Stored plan for session {session_id} (available=true, status=available)")
            else:
                session.ai_plan_json = None
                session.ai_plan_status = AI_PLAN_STATUS_FAILED
                logger.info(f"[AI Workout Preview] Plan unavailable for session {session_id}, status=failed")

            await fresh_db.commit()

            if payload.get("available"):
                try:
                    from app.schemas import WSMessage, WSMessageType
                    from app.ws.manager import manager
                    await manager.send_personal_message(
                        WSMessage(
                            type=WSMessageType.WORKOUT_PLAN_READY,
                            payload={
                                "session_id": session_id,
                                "plan": payload,
                            },
                        ),
                        session.user_id,
                    )
                except Exception as ws_err:
                    logger.warning(
                        f"[AI Workout Preview] WebSocket push failed for session {session_id}: {ws_err}"
                    )
        except Exception as e:
            logger.exception(
                f"[AI Workout Preview] Failed to store plan for session {session_id}: {e}"
            )
            # Roll back first so the FAILED status is not discarded by the
            # rollback that follows it (which used to leave "pending" forever).
            try:
                await fresh_db.rollback()
            except Exception:
                pass
            if session is not None:
                try:
                    session.ai_plan_status = AI_PLAN_STATUS_FAILED
                    session.ai_plan_json = None
                    await fresh_db.commit()
                except Exception:
                    pass
    
    is_test_stub = db is not None
    if is_test_stub:
        await _use_session(db)
        return
    
    async with async_session_maker() as fresh_db:
        await _use_session(fresh_db)



async def wait_for_stored_ai_plan(
    db: AsyncSession,
    session_id: int,
    user_id: int,
    *,
    timeout: float = AI_PREVIEW_STORE_WAIT_SECONDS,
) -> Optional[Dict[str, Any]]:
    """Wait for a background-generated plan to land, then return it.

    The preview endpoint is asked for a plan after the session starts. When the
    session was started with `with_ai_plan`, a background task is generating it
    in parallel; a caller that arrives while it is still `pending` must not also
    call the model. This polls the stored plan for up to `timeout` seconds and
    returns it the moment it is available, or None when the wait expires or the
    plan never lands.

    The wait is short by design: the workout screen renders with or without the
    coach, and a slow model must not block it.
    """
    deadline = asyncio.get_running_loop().time() + timeout
    while asyncio.get_running_loop().time() < deadline:
        # The background task writes the plan in its own session and commits it,
        # so the two columns it writes are read again on every poll - the
        # instance this request loaded earlier still carries the state it had
        # then. Reading the columns is enough, and it is what keeps the poll
        # safe: expiring the session's cached state would expire the user and
        # the template with it, and the next access to either of them would be
        # a lazy load, which an async session cannot do without a greenlet.
        row = (
            await db.execute(
                select(WorkoutSession.ai_plan_status, WorkoutSession.ai_plan_json).where(
                    WorkoutSession.id == session_id,
                    WorkoutSession.user_id == user_id,
                )
            )
        ).first()
        if row is None:
            logger.debug(f"[AI Workout Preview] wait_for_stored_ai_plan: session {session_id} not found")
            return None
        stored = _parse_stored_plan(row.ai_plan_json, session_id)
        if stored is not None:
            logger.debug(f"[AI Workout Preview] wait_for_stored_ai_plan: session {session_id} got stored plan (status={row.ai_plan_status})")
            return stored
        # `failed` is terminal: the background task already tried and gave up, so
        # there is nothing left to wait for.
        if row.ai_plan_status == AI_PLAN_STATUS_FAILED:
            logger.debug(f"[AI Workout Preview] wait_for_stored_ai_plan: session {session_id} terminal FAILED")
            return None
        logger.debug(f"[AI Workout Preview] wait_for_stored_ai_plan: session {session_id} still {row.ai_plan_status}, waiting...")
        await asyncio.sleep(0.25)
    logger.debug(f"[AI Workout Preview] wait_for_stored_ai_plan: session {session_id} timed out after {timeout}s")
    return None


def _parse_stored_plan(raw: Optional[str], session_id: Optional[int] = None) -> Optional[Dict[str, Any]]:
    """The stored plan as a dict, or None when there is nothing readable there."""
    if not raw:
        return None
    try:
        parsed = json.loads(raw)
    except (TypeError, ValueError):
        logger.warning(f"[AI Workout Preview] Stored plan for session {session_id} is not readable JSON")
        return None
    return parsed if isinstance(parsed, dict) else None


async def fail_stale_workout_plans(
    db: AsyncSession,
    *,
    older_than_minutes: int = 5,
    now: Optional[datetime] = None,
) -> int:
    """Fail AI workout previews left `pending` by a crashed/lost worker.

    Without this a session whose background job died stays "Готовится…"
    forever and the preview endpoint keeps waiting on it.
    """
    moment = now or utcnow()
    cutoff = moment - timedelta(minutes=older_than_minutes)
    result = await db.execute(
        update(WorkoutSession)
        .where(
            WorkoutSession.ai_plan_status == AI_PLAN_STATUS_PENDING,
            WorkoutSession.updated_at < cutoff,
        )
        .values(
            ai_plan_status=AI_PLAN_STATUS_FAILED,
            ai_plan_json=None,
            updated_at=moment,
        )
        .execution_options(synchronize_session="fetch")
    )
    await db.commit()
    return int(result.rowcount or 0)


def load_stored_ai_plan(session: WorkoutSession) -> Optional[Dict[str, Any]]:
    """Read the stored AI plan from a session, or None if not yet generated."""
    return _parse_stored_plan(
        getattr(session, "ai_plan_json", None), getattr(session, "id", None)
    )
# ===== summary =================================================================

SUMMARY_REQUIRED_FIELDS = ["ai_summary", "overall_score"]


def _validate_workout_summary(result: Dict[str, Any]) -> Dict[str, Any]:
    """Check the answer is a usable verdict and normalise its ranges.

    Raising here keeps a malformed answer inside the cascade: the caller treats
    it like any other model failure and moves on to the next model.
    """
    if not isinstance(result, dict):
        raise ValueError(f"Response must be a JSON object, got {type(result).__name__}")

    for field in SUMMARY_REQUIRED_FIELDS:
        if field not in result:
            raise ValueError(f"Missing required field: {field}")

    summary = _sanitize_verdict(result["ai_summary"])
    if not summary.strip():
        raise ValueError("ai_summary is empty after removing emoji")
    result["ai_summary"] = _russianize_muscle_groups(summary)

    result["overall_score"] = normalise_score(result["overall_score"])

    def _clean_points(raw: Any, limit: int) -> List[str]:
        items: List[str] = []
        if not isinstance(raw, list):
            return items
        for item in raw[:limit]:
            clean = _clean_line(item, MAX_HIGHLIGHT_CHARS)
            if clean:
                items.append(_russianize_muscle_groups(clean))
        return items

    comparison = _clean_line(result.get("comparison_analysis"), MAX_COMPARISON_ANALYSIS_CHARS)
    result["comparison_analysis"] = _russianize_muscle_groups(comparison) if comparison else None

    # New explicit sections: what went well and what went wrong. `highlights`
    # stays as a legacy alias when the model (or an old test) answers with it.
    raw_positives = result.get("positives")
    if raw_positives is None:
        raw_positives = result.get("highlights")
    if raw_positives is not None and not isinstance(raw_positives, list):
        raise ValueError("positives must be a list")
    positives = _clean_points(raw_positives, MAX_POSITIVES)
    if not positives:
        raise ValueError("positives are empty after cleaning")
    result["positives"] = positives

    raw_mistakes = result.get("mistakes")
    if raw_mistakes is not None and not isinstance(raw_mistakes, list):
        raise ValueError("mistakes must be a list")
    result["mistakes"] = _clean_points(raw_mistakes, MAX_MISTAKES)

    # Keep the legacy field clean for old consumers (synergy summary cards).
    result["highlights"] = _clean_points(result.get("highlights"), MAX_HIGHLIGHTS)

    recovery = _clean_line(result.get("recovery_advice"), MAX_RECOVERY_CHARS)
    result["recovery_advice"] = _russianize_muscle_groups(recovery) if recovery else None

    recommendations: List[Dict[str, str]] = []
    raw_recommendations = result.get("recommendations")
    if raw_recommendations is not None and not isinstance(raw_recommendations, list):
        raise ValueError("recommendations must be a list")
    for item in (raw_recommendations or [])[:MAX_RECOMMENDATIONS]:
        if not isinstance(item, dict):
            continue
        title = _clean_line(item.get("title"), MAX_HIGHLIGHT_CHARS)
        text = _clean_line(item.get("text"), MAX_RECOMMENDATION_CHARS)
        if title and text:
            recommendations.append({"title": _russianize_muscle_groups(title), "text": _russianize_muscle_groups(text)})
    result["recommendations"] = recommendations

    # Structured sections: intensity_conclusions, balance_analysis and
    # next_workout_focus. They stay optional so a headline-only answer still
    # stores a usable verdict.
    result["intensity_conclusions"] = _russianize_muscle_groups(
        _clean_line(result.get("intensity_conclusions"), MAX_INTENSITY_CONCLUSIONS_CHARS)
    )

    result["balance_analysis"] = _russianize_muscle_groups(
        _clean_line(result.get("balance_analysis"), MAX_BALANCE_ANALYSIS_CHARS)
    )

    raw_focus = result.get("next_workout_focus")
    if raw_focus is None:
        result["next_workout_focus"] = []
    elif isinstance(raw_focus, list):
        focus_items: List[str] = []
        for item in raw_focus[:MAX_NEXT_WORKOUT_FOCUS_ITEMS]:
            clean = _clean_line(item, MAX_NEXT_WORKOUT_FOCUS_CHARS)
            if clean:
                focus_items.append(_russianize_muscle_groups(clean))
        result["next_workout_focus"] = focus_items
    else:
        result["next_workout_focus"] = []

    return result


async def generate_workout_summary_payload(
    *,
    session_name: str,
    metrics: Dict[str, Any],
    muscle_lines: Sequence[str],
    performance_lines: Sequence[str] = (),
    exercise_lines: Sequence[str] = (),
    load_balance_lines: Sequence[str] = (),
    load_context_note: str = "",
    notes: Optional[str] = None,
    goal: Optional[str] = None,
    user: User,
    rest_stats: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    """Ask the cascade for one session verdict, bounded as a whole."""
    style = user_ai_style(user)
    prompt = build_workout_summary_prompt(
        session_name=session_name,
        metrics=metrics,
        muscle_lines=muscle_lines,
        performance_lines=performance_lines,
        exercise_lines=exercise_lines,
        load_balance_lines=load_balance_lines,
        load_context_note=load_context_note,
        notes=notes,
        goal=goal,
        athlete_line=_athlete_line(user),
        persona=style.persona,
        persona_custom_text=style.persona_custom_text,
        address_style=style.address_style,
        response_length=style.response_length,
        humor_enabled=style.humor_enabled,
        user_name=style.user_name,
        rest_stats=rest_stats,
        tone_kindness=style.tone_kindness,
        tone_directness=style.tone_directness,
        tone_humor=style.tone_humor,
        tone_sarcasm=style.tone_sarcasm,
    )
    result = await run_text_cascade(
        prompt,
        _validate_workout_summary,
        "[AI Workout Summary]",
        timeout=WORKOUT_AI_TASK_TIMEOUT,
    )
    # In-memory only: `store_workout_analysis` writes a fixed set of columns, so
    # the version is available to loggers now and becomes a column in the
    # migration PR.
    result["prompt_version"] = WORKOUT_SUMMARY_PROMPT_VERSION
    return result


# ===== persistence =============================================================

def _stored_breakdown(session: WorkoutSession) -> Optional[Dict[str, Any]]:
    """The stored verdict's breakdown, or None when there is nothing stored.

    The column is JSON-encoded text (`Meal.tags` does the same), and a row that
    cannot be read back is treated as "no analysis" rather than raising: a
    corrupted card must not take the history screen down with it.
    """
    raw = getattr(session, "ai_recommendations_json", None)
    if not raw:
        return None
    try:
        parsed = json.loads(raw)
    except (TypeError, ValueError):
        logger.warning(f"[AI Workout] Stored analysis of session {session.id} is not readable JSON")
        return None
    return parsed if isinstance(parsed, dict) else None


def load_stored_analysis(session: WorkoutSession) -> Optional[Dict[str, Any]]:
    """The verdict of a session as it was stored, or None when it was never analysed."""
    summary = getattr(session, "ai_summary", None)
    breakdown = _stored_breakdown(session)
    if not summary and not breakdown:
        return None
    breakdown = breakdown or {}
    return {
        "ai_summary": summary,
        "overall_score": breakdown.get("overall_score"),
        "recovery_advice": breakdown.get("recovery_advice"),
        "highlights": breakdown.get("highlights") or [],
        "positives": breakdown.get("positives") or [],
        "mistakes": breakdown.get("mistakes") or [],
        "comparison_analysis": breakdown.get("comparison_analysis"),
        "recommendations": breakdown.get("recommendations") or [],
        "intensity_conclusions": breakdown.get("intensity_conclusions"),
        "balance_analysis": breakdown.get("balance_analysis"),
        "next_workout_focus": breakdown.get("next_workout_focus") or [],
        "load_balance": breakdown.get("load_balance"),
    }


async def store_workout_analysis(
    db: AsyncSession,
    user: User,
    session: WorkoutSession,
    payload: Dict[str, Any],
    now: Optional[Any] = None,
) -> None:
    """Write the verdict on the session and move the weekly cooldown.

    The analysis is the one coach call that costs quota, so `last_workout_ai_analysis_at`
    is stamped here and nowhere else: a plan never spends the week's allowance, and
    a re-analysis spends it exactly like a first one.
    """
    session.ai_summary = payload["ai_summary"]
    session.ai_recommendations_json = json.dumps(
        {
            "overall_score": payload.get("overall_score"),
            "recovery_advice": payload.get("recovery_advice"),
            "highlights": payload.get("highlights") or [],
            "positives": payload.get("positives") or [],
            "mistakes": payload.get("mistakes") or [],
            "comparison_analysis": payload.get("comparison_analysis"),
            "recommendations": payload.get("recommendations") or [],
            "intensity_conclusions": payload.get("intensity_conclusions"),
            "balance_analysis": payload.get("balance_analysis"),
            "next_workout_focus": payload.get("next_workout_focus") or [],
            "load_balance": payload.get("load_balance"),
        },
        ensure_ascii=False,
        default=_json_default,
    )
    session.analyzed_at = now or utcnow()
    # Resolved once here, so the verdict keeps the voice it was actually written in
    # even if the profile changes later - the same reason meals carry theirs.
    session.ai_persona = normalize_persona(user.ai_persona)
    user.last_workout_ai_analysis_at = session.analyzed_at
    user.total_ai_requests = (getattr(user, "total_ai_requests", 0) or 0) + 1
    user.updated_at = utcnow()
    await db.commit()


def _limit_entry(decision: Optional[LimitDecision]) -> Optional[Dict[str, Any]]:
    """The quota as the tier sees it, for the payload that renders it."""
    if decision is None:
        return None
    return {
        "code": decision.code,
        "used": decision.used,
        "limit": decision.limit,
        "remaining": decision.remaining,
        "percent_used": decision.percent_used,
        "allowed": decision.allowed,
        "message": decision.message,
        "resets_at": decision.resets_at,
    }


async def build_summary_payload(
    db: AsyncSession,
    session: WorkoutSession,
    *,
    available: bool,
    reason: Optional[str] = None,
    limit: Optional[LimitDecision] = None,
    generated: bool = False,
    reanalyzed: bool = False,
    with_muscle_volume: bool = True,
) -> Dict[str, Any]:
    """Shape of the verdict answer, for the stored one and for the empty path.

    The per-muscle-group volume is recomputed from the database rather than stored
    with the verdict: it is arithmetic, and a stored copy would go stale the
    moment a set is edited. It travels on every answer, verdict or not, so the
    card can render the breakdown even before the model has been asked.
    """
    stored = load_stored_analysis(session) or {}
    muscle_groups = await load_muscle_volume(db, session.id, session.user_id) if with_muscle_volume else []
    return {
        "workout_id": session.id,
        "available": available,
        "reason": reason,
        "ai_summary": stored.get("ai_summary"),
        "overall_score": stored.get("overall_score"),
        "muscle_groups": muscle_groups,
        "recovery_advice": stored.get("recovery_advice"),
        "highlights": stored.get("highlights") or [],
        "positives": stored.get("positives") or [],
        "mistakes": stored.get("mistakes") or [],
        "comparison_analysis": stored.get("comparison_analysis"),
        "recommendations": stored.get("recommendations") or [],
        "intensity_conclusions": stored.get("intensity_conclusions"),
        "balance_analysis": stored.get("balance_analysis"),
        "next_workout_focus": stored.get("next_workout_focus") or [],
        "load_balance": stored.get("load_balance"),
        "ai_persona": getattr(session, "ai_persona", None),
        "analyzed_at": session.analyzed_at,
        "generated": generated,
        "reanalyzed": reanalyzed,
        "limit": _limit_entry(limit),
    }


async def get_workout_analysis(
    db: AsyncSession,
    user: User,
    session: WorkoutSession,
) -> Dict[str, Any]:
    """The verdict of a session as it is stored, without asking the model.

    Never generates: re-opening a session in the history costs no quota, and a
    session that was never analysed is an empty card with a reason.
    """
    available = load_stored_analysis(session) is not None
    return await build_summary_payload(
        db,
        session,
        available=available,
        reason=None if available else REASON_NOT_ANALYZED,
        limit=can_run_workout_ai(user),
    )


async def analyze_workout_session_task(
    session_id: int,
    user_id: int,
    notes: Optional[str] = None,
    force: bool = False,
) -> None:
    """Background runner for `analyze_workout_session` with an isolated DB session.

    The request-scoped `db` is closed when the HTTP endpoint returns, so the
    background task must open its own session rather than reusing one that may
    already be orphaned.
    """
    async with async_session_maker() as db:
        try:
            result = await db.execute(
                select(WorkoutSession)
                .where(WorkoutSession.id == session_id)
                .options(
                    selectinload(WorkoutSession.exercises).selectinload(WorkoutSessionExercise.sets)
                )
            )
            session = result.scalar_one_or_none()
            if session is None:
                logger.warning(f"[AI Workout Summary] Session {session_id} not found for background task")
                return

            user = await db.get(User, user_id)
            if user is None:
                logger.warning(f"[AI Workout Summary] User {user_id} not found for background task")
                return

            await analyze_workout_session(db, user, session, notes=notes, force=force)
        except Exception as e:
            logger.exception(f"[AI Workout Summary] Background task failed for session {session_id}: {e}")
            await db.rollback()


async def analyze_workout_session(
    db: AsyncSession,
    user: User,
    session: WorkoutSession,
    *,
    notes: Optional[str] = None,
    force: bool = False,
) -> Dict[str, Any]:
    """The verdict of one session, generated on demand when it is missing.

    A stored verdict is returned as it is unless `force` asks for a new one, so
    re-opening a session costs no quota. `force` is the re-analyze button on the
    history card, and it is gated like a first analysis: on the Free tier it
    spends the same weekly allowance.

    A quota that is not available, a session with no completed weighted set, and a
    model that failed are all empty states with a reason rather than errors, and
    all three keep the last known verdict when there is one - a failed re-analysis
    must never leave the user with less than they had.

    Never raises.
    """
    stored = load_stored_analysis(session)
    if stored is not None and not force:
        return await build_summary_payload(
            db, session, available=True, limit=can_run_workout_ai(user)
        )

    decision = can_run_workout_ai(user)
    if not decision.allowed:
        logger.info(
            f"[AI Workout Summary] Session {session.id} for user {user.id} is waiting for the weekly AI allowance"
        )
        return await build_summary_payload(
            db,
            session,
            available=stored is not None,
            reason=decision.message,
            limit=decision,
        )

    metrics = await load_workout_metrics(db, session.id)
    if metrics["completed_sets"] == 0:
        # Bodyweight and cardio sessions have zero tonnage but are still valid
        # workouts for a coach verdict.
        return await build_summary_payload(
            db,
            session,
            available=stored is not None,
            reason=REASON_NO_SETS,
            limit=decision,
        )

    exercise_names = sorted({ex.name for ex in (session.exercises or []) if ex.name})
    performance = await load_recent_performance(db, user.id, exercise_names, exclude_session_id=session.id)
    performance_lines = [
        _performance_line(entry) for entry in performance.values()
    ]

    muscle_lines = [_muscle_line(entry) for entry in await load_muscle_volume(db, session.id, user.id)]
    rest_stats = await load_rest_stats(db, session.id)
    exercise_lines = _current_exercise_lines(session)
    # Anchor the weekly/monthly window to the session being reviewed: a
    # re-analysis of an old workout must see the load around that workout, not
    # the load of today.
    analysis_moment = (
        getattr(session, "completed_at", None)
        or getattr(session, "started_at", None)
        or utcnow()
    )
    load_context = await load_training_load_context(db, user, now=analysis_moment)

    try:
        payload = await generate_workout_summary_payload(
            session_name=session.name or "Тренировка",
            metrics=metrics,
            muscle_lines=muscle_lines,
            performance_lines=performance_lines,
            exercise_lines=exercise_lines,
            load_balance_lines=load_context.get("group_lines") or (),
            load_context_note=load_context.get("context_note") or "",
            notes=notes,
            goal=load_context.get("goal_key"),
            user=user,
            rest_stats=rest_stats,
        )
    except Exception as e:
        # The failing statement may have left the session mid-transaction; the
        # rollback keeps this session usable for the rest of the request.
        logger.exception(f"[AI Workout Summary] Session {session.id} for user {user.id} failed: {e}")
        await db.rollback()
        return await build_summary_payload(
            db,
            session,
            available=stored is not None,
            reason=REASON_FAILED,
            limit=decision,
        )

    if load_context.get("groups"):
        payload["load_balance"] = {
            "goal_key": load_context.get("goal_key"),
            "goal_label": load_context.get("goal_label"),
            "confidence": load_context.get("confidence"),
            "history_days": load_context.get("history_days"),
            "mapping_coverage": load_context.get("mapping_coverage"),
            "program_name": load_context.get("program_name"),
            "program_goal": load_context.get("program_goal"),
            "split_type": load_context.get("split_type"),
            "groups": load_context.get("groups") or [],
            "cardio": load_context.get("cardio"),
        }
    await store_workout_analysis(db, user, session, payload)
    logger.info(
        f"[AI Workout Summary] Session {session.id} analysed for user {user.id}, "
        f"score {payload['overall_score']}"
    )
    return await build_summary_payload(
        db,
        session,
        available=True,
        limit=decision,
        generated=True,
        reanalyzed=force and stored is not None,
    )


__all__ = [
    "WORKOUT_AI_TASK_TIMEOUT",
    "SUMMARY_MAX_SENTENCES",
    "SUMMARY_MIN_SENTENCES",
    "TIP_MAX_WORDS",
    "TIP_MIN_WORDS",
    "MAX_EXERCISES_IN_PROMPT",
    "MAX_HIGHLIGHTS",
    "MAX_HISTORY_SETS",
    "MAX_MUSCLE_GROUPS",
    "MAX_RECENT_SESSIONS",
    "MAX_RECOMMENDATIONS",
    "MAX_POSITIVES",
    "MAX_MISTAKES",
    "load_training_load_context",
    "OTHER_MUSCLE_GROUP",
    "AI_PLAN_STATUS_PENDING",
    "AI_PLAN_STATUS_AVAILABLE",
    "AI_PLAN_STATUS_FAILED",
    "AI_PLAN_STATUS_NO_EXERCISES",
    "REASON_FAILED",
    "REASON_NO_EXERCISES",
    "REASON_NO_SETS",
    "REASON_NOT_ANALYZED",
    "REASON_PREVIEW_FAILED",
    "COACH_PERSONA_PROMPTS",
    "WORKOUT_GOAL_LABELS",
    "analyze_workout_session",
    "analyze_workout_session_task",
    "build_summary_payload",
    "build_workout_preview",
    "build_workout_preview_and_store",
    "build_workout_preview_prompt",
    "build_workout_summary_prompt",
    "fail_stale_workout_plans",
    "generate_workout_preview_payload",
    "generate_workout_summary_payload",
    "get_workout_analysis",
    "load_muscle_volume",
    "load_recent_performance",
    "load_rest_stats",
    "load_stored_analysis",
    "load_stored_ai_plan",
    "load_workout_metrics",
    "store_workout_analysis",
]
