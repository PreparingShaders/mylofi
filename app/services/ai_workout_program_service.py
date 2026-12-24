"""Background AI generation of multi-day workout programs.

The service builds a deterministic blueprint, hands the model a closed catalog,
validates the answer, retries once with the validation error and falls back to
a deterministic plan when the model still fails. A fallback does not spend the
weekly `program_ai` quota.
"""
from __future__ import annotations

import asyncio
import json
import logging
import threading
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional

from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.db.session import async_session_maker
from app.models import User, WorkoutProgram, WorkoutTemplate, WorkoutTemplateExercise
from app.prompts.common import user_ai_style
from app.prompts.versions import WORKOUT_PROGRAM_PROMPT_VERSION
from app.prompts.workout import build_workout_program_prompt
from app.services.ai_vision import run_text_cascade
from app.services.limits import consume_workout_program
from app.services.workout_program import (
    build_fallback_program,
    build_history_hints,
    build_program_blueprint,
    build_profile_hints,
    catalog_to_prompt_dicts,
    filter_allowed_exercises,
    load_program_preferences,
    validate_workout_program,
)

logger = logging.getLogger(__name__)

WORKOUT_PROGRAM_TASK_TIMEOUT = 45.0
MIN_CATALOG_EXERCISES = 3
FALLBACK_WARNING = (
    "ИИ не ответил, собрали базовый план из каталога — его можно отредактировать"
)
ERROR_NO_EXERCISES = (
    "Мало упражнений под выбранный инвентарь/ограничения. "
    "Добавьте инвентарь или снимите ограничение"
)
ERROR_GENERIC = "Не удалось создать план. Попробуйте ещё раз"
ERROR_STALE = "Генерация прервана, попробуйте ещё раз"

_ai_program_locks: Dict[int, asyncio.Lock] = {}
_ai_program_locks_guard = threading.Lock()


def _get_program_lock(program_id: int) -> asyncio.Lock:
    with _ai_program_locks_guard:
        lock = _ai_program_locks.get(program_id)
        if lock is None:
            lock = asyncio.Lock()
            _ai_program_locks[program_id] = lock
        return lock


def _release_program_lock(program_id: int) -> None:
    with _ai_program_locks_guard:
        lock = _ai_program_locks.get(program_id)
        if lock is not None and not lock.locked():
            _ai_program_locks.pop(program_id, None)


def _history_lines(profile_hints, history_hints) -> List[str]:
    lines: List[str] = []
    if profile_hints.summary:
        lines.append(f"Профиль: {profile_hints.summary}")
    if history_hints.total_workouts:
        lines.append(f"Завершённых тренировок в истории: {history_hints.total_workouts}")
    if history_hints.sessions_per_week:
        lines.append(f"Обычно тренировок в неделю: {history_hints.sessions_per_week}")
    if history_hints.avg_duration_minutes:
        lines.append(f"Средняя длительность тренировки: {history_hints.avg_duration_minutes} мин")
    if history_hints.frequent_exercises:
        names = ", ".join(
            f"{item.get('name')} ({item.get('count')})"
            for item in history_hints.frequent_exercises
            if item.get("name")
        )
        if names:
            lines.append(f"Чаще всего выбирает: {names}")
    return lines


async def _send_program_ws(user_id: int, program_id: int, ai_status: str) -> None:
    try:
        from app.schemas import WSMessage, WSMessageType
        from app.ws.manager import manager

        await manager.send_personal_message(
            WSMessage(
                type=WSMessageType.WORKOUT_PROGRAM_READY,
                payload={"program_id": program_id, "ai_status": ai_status},
            ),
            user_id,
        )
    except Exception as exc:  # pragma: no cover - push is best effort
        logger.warning(
            "[AI Workout Program] WebSocket push failed for program %s: %s",
            program_id,
            exc,
        )


async def _mark_failed(
    db: AsyncSession,
    program_id: int,
    user_id: int,
    message: str,
) -> None:
    program = await db.get(WorkoutProgram, program_id)
    if program is None or program.user_id != user_id:
        return
    program.ai_status = "failed"
    program.ai_error = message[:255]
    program.updated_at = datetime.now(timezone.utc)
    await db.commit()
    await _send_program_ws(user_id, program_id, "failed")


async def _process_program(
    db: AsyncSession,
    program_id: int,
    user_id: int,
) -> None:
    result = await db.execute(
        select(WorkoutProgram)
        .where(WorkoutProgram.id == program_id, WorkoutProgram.user_id == user_id)
        .options(selectinload(WorkoutProgram.days).selectinload(WorkoutTemplate.exercises))
    )
    program = result.scalar_one_or_none()
    if program is None:
        logger.warning("[AI Workout Program] Program %s not found", program_id)
        return
    user = await db.get(User, user_id)
    if user is None:
        logger.warning("[AI Workout Program] User %s not found", user_id)
        return

    lock = _get_program_lock(program_id)
    async with lock:
        try:
            if program.ai_status != "pending":
                program.ai_status = "pending"
                program.ai_error = None
                program.updated_at = datetime.now(timezone.utc)
                await db.commit()

            preferences = load_program_preferences(program)
            allowed = await filter_allowed_exercises(db, user_id, preferences)
            if len(allowed) < MIN_CATALOG_EXERCISES:
                await _mark_failed(db, program_id, user_id, ERROR_NO_EXERCISES)
                return

            blueprint = build_program_blueprint(preferences, allowed)
            day_minimum = max(
                int(day.get("min_exercises") or 2) for day in blueprint.get("days") or [{"min_exercises": 2}]
            )
            if len(allowed) < max(MIN_CATALOG_EXERCISES, day_minimum):
                await _mark_failed(db, program_id, user_id, ERROR_NO_EXERCISES)
                return

            program.goal = preferences.goal
            program.split_type = blueprint.get("split_type") or program.split_type
            program.duration_minutes = preferences.duration_minutes
            program.days_per_week = preferences.days_per_week

            profile_hints = await build_profile_hints(db, user)
            history_hints = await build_history_hints(db, user_id)
            history_lines = _history_lines(profile_hints, history_hints)
            allowed_by_id = {row.id: row for row in allowed}
            catalog_dicts = catalog_to_prompt_dicts(allowed)
            profile_dict = profile_hints.model_dump()

            style = user_ai_style(user)
            prompt_kwargs = dict(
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

            validated: Optional[Dict[str, Any]] = None
            repair_hint = ""
            for attempt in range(2):
                prompt = build_workout_program_prompt(
                    profile_dict,
                    history_lines,
                    preferences,
                    blueprint,
                    catalog_dicts,
                    repair_hint=repair_hint,
                    **prompt_kwargs,
                )

                def _validator(result, _blueprint=blueprint, _allowed=allowed_by_id):
                    return validate_workout_program(result, _blueprint, _allowed)

                try:
                    validated = await run_text_cascade(
                        prompt,
                        _validator,
                        "[AI Workout Program]",
                        timeout=WORKOUT_PROGRAM_TASK_TIMEOUT,
                    )
                    break
                except Exception as exc:
                    logger.warning(
                        "[AI Workout Program] Program %s attempt %s failed: %s",
                        program_id,
                        attempt + 1,
                        exc,
                    )
                    if attempt == 0:
                        repair_hint = str(exc)[:300]
                        validated = None
                        continue
                    validated = None

            blueprint_warnings = list(blueprint.get("warnings") or [])
            warnings = list(blueprint_warnings)
            if validated is None:
                try:
                    fallback = build_fallback_program(blueprint, allowed, preferences)
                except ValueError as exc:
                    await _mark_failed(db, program_id, user_id, str(exc) or ERROR_NO_EXERCISES)
                    return
                generation_mode = "fallback"
                result_payload = fallback
                warnings.append(FALLBACK_WARNING)
                warnings.extend(fallback.get("warnings") or [])
            else:
                generation_mode = "ai"
                result_payload = validated
                warnings.extend(validated.get("warnings") or [])

            # Deduplicate warnings while preserving order.
            deduped_warnings: List[str] = []
            for item in warnings:
                text = str(item or "").strip()
                if text and text not in deduped_warnings:
                    deduped_warnings.append(text[:300])

            # Replace any previous day templates for this program.
            existing_days_result = await db.execute(
                select(WorkoutTemplate)
                .where(WorkoutTemplate.program_id == program.id)
                .options(selectinload(WorkoutTemplate.exercises))
            )
            for old_day in existing_days_result.scalars().all():
                await db.delete(old_day)
            await db.flush()

            for day_index, day in enumerate(result_payload.get("days") or []):
                title = str(day.get("title") or f"День {day_index + 1}")[:255]
                focus = day.get("focus") or None
                template = WorkoutTemplate(
                    user_id=user_id,
                    name=title,
                    description=focus,
                    is_default=False,
                    program_id=program.id,
                    program_day_index=day_index,
                    source="ai",
                )
                db.add(template)
                await db.flush()
                for order, ex_spec in enumerate(day.get("exercises") or []):
                    catalog_row = allowed_by_id.get(int(ex_spec.get("catalog_id")))
                    if catalog_row is None:
                        continue
                    ex_type = catalog_row.exercise_type or "weight_reps"
                    cardio = ex_type in ("duration_only", "duration_distance")
                    target_sets = 1 if cardio else max(1, int(ex_spec.get("sets") or 3))
                    target_reps = None if cardio else ex_spec.get("reps")
                    target_duration = ex_spec.get("duration_seconds") if cardio else None
                    target_distance = (
                        ex_spec.get("distance_m")
                        if ex_type == "duration_distance"
                        else None
                    )
                    rest_seconds = 0 if cardio else int(ex_spec.get("rest_seconds") or 90)
                    db.add(
                        WorkoutTemplateExercise(
                            template_id=template.id,
                            name=catalog_row.name,
                            catalog_id=catalog_row.id,
                            order=order,
                            target_sets=target_sets,
                            target_reps=target_reps,
                            # Weight is deliberately never invented by the model.
                            target_weight_kg=None,
                            target_duration_seconds=target_duration,
                            target_distance_m=target_distance,
                            exercise_type=ex_type,
                            rest_seconds=rest_seconds,
                            notes=ex_spec.get("note"),
                        )
                    )

            now = datetime.now(timezone.utc)
            program.name = str(result_payload.get("name") or program.name or "Мой план тренировок")[:255]
            program.description = result_payload.get("description") or program.description
            program.generation_mode = generation_mode
            program.ai_status = "ready"
            program.ai_error = None
            program.warnings_json = json.dumps(deduped_warnings, ensure_ascii=False)
            program.ai_prompt_version = WORKOUT_PROGRAM_PROMPT_VERSION
            program.generated_at = now
            program.updated_at = now

            if generation_mode == "ai":
                # Successful model answers spend the weekly allowance; a
                # fallback is free.
                consume_workout_program(user, now)

            await db.commit()
            await _send_program_ws(user_id, program.id, "ready")
        except Exception as exc:
            logger.exception(
                "[AI Workout Program] Failed to generate program %s: %s",
                program_id,
                exc,
            )
            try:
                await db.rollback()
            except Exception:
                pass
            try:
                await _mark_failed(db, program_id, user_id, ERROR_GENERIC)
            except Exception:
                logger.exception("[AI Workout Program] Could not persist failure for %s", program_id)
        finally:
            _release_program_lock(program_id)


async def _run_with_guard(
    db: AsyncSession, program_id: int, user_id: int
) -> None:
    """Never leave a program stuck in `pending` because of an unexpected error."""
    try:
        await _process_program(db, program_id, user_id)
    except Exception as exc:
        logger.exception(
            "[AI Workout Program] Unhandled failure for program %s: %s",
            program_id,
            exc,
        )
        try:
            await db.rollback()
        except Exception:
            pass
        try:
            program = await db.get(WorkoutProgram, program_id)
            if program is not None and program.ai_status == "pending":
                program.ai_status = "failed"
                program.ai_error = ERROR_GENERIC
                program.updated_at = datetime.now(timezone.utc)
                await db.commit()
                await _send_program_ws(user_id, program_id, "failed")
        except Exception:
            logger.exception(
                "[AI Workout Program] Could not persist failure for %s", program_id
            )


async def generate_workout_program_task(
    program_id: int,
    user_id: int,
    db: Optional[AsyncSession] = None,
) -> None:
    """Background runner; opens its own session unless a test session is passed."""
    if db is not None:
        await _run_with_guard(db, program_id, user_id)
        return
    async with async_session_maker() as fresh_db:
        await _run_with_guard(fresh_db, program_id, user_id)


async def fail_stale_workout_programs(
    db: AsyncSession,
    *,
    older_than_minutes: int = 5,
    now: Optional[datetime] = None,
) -> int:
    """Fail pending programs orphaned by a restart or a dead worker."""
    moment = now or datetime.now(timezone.utc)
    cutoff = moment - timedelta(minutes=older_than_minutes)
    result = await db.execute(
        update(WorkoutProgram)
        .where(
            WorkoutProgram.ai_status == "pending",
            WorkoutProgram.updated_at < cutoff,
        )
        .values(
            ai_status="failed",
            ai_error=ERROR_STALE,
            updated_at=moment,
        )
        .execution_options(synchronize_session="fetch")
    )
    await db.commit()
    return int(result.rowcount or 0)


__all__ = [
    "generate_workout_program_task",
    "fail_stale_workout_programs",
    "FALLBACK_WARNING",
    "ERROR_NO_EXERCISES",
    "ERROR_GENERIC",
    "ERROR_STALE",
    "WORKOUT_PROGRAM_TASK_TIMEOUT",
]
