from datetime import datetime, timezone, timedelta
from typing import Optional, List, Dict, Iterable, Tuple, Any
import logging
from sqlalchemy import select, func, or_, and_
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.models import (
    WorkoutTemplate,
    WorkoutTemplateExercise,
    WorkoutSession,
    WorkoutSessionExercise,
    WorkoutSet,
    WorkoutSessionStatus,
    ExerciseCatalog,
)
from app.services.exercise_data import (
    ALL_RENAMES,
    CURATED_EXERCISE_SEED,
    DEPRECATED_EXERCISES,
)
from app.services import exercise_modes
from app.services.exercise_muscles import (
    assign_session_snapshot,
    default_targets_for_group,
    normalize_exercise_name,
    parse_targets_snapshot,
    resolve_session_catalog_row,
    set_exercise_targets,
    sync_global_exercise_targets,
    targets_from_orm,
    validate_targets,
)
from app.services.muscle_load import build_session_muscle_load
from app.services.muscle_map import MUSCLE_GROUPS
from app.schemas import (
    WorkoutSessionExerciseCreate,
    WorkoutSessionCreate,
    WorkoutSessionUpdate,
    WorkoutSetCreate,
    WorkoutTemplateCreate,
    WorkoutTemplateUpdate,
    ExerciseCatalogCreate,
    ExerciseCatalogUpdate,
    BuildWorkoutSessionRequest,
    OfflineSessionSyncRequest,
)
from app.core.timeutils import as_utc_optional as as_utc

logger = logging.getLogger(__name__)

CARDIO_EXERCISE_TYPES = ("duration_only", "duration_distance")
SUPERSET_GROUPS = ("A", "B", "C", "D")


def _is_cardio_type(exercise_type: Optional[str]) -> bool:
    return (exercise_type or "weight_reps") in CARDIO_EXERCISE_TYPES


def _normalize_superset_group(value: Optional[str]) -> Optional[str]:
    """Normalise a combo group label to A..D or None."""
    if value is None:
        return None
    text = str(value).strip().upper()
    if not text:
        return None
    if text not in SUPERSET_GROUPS:
        raise ValueError("Группа супер-сета должна быть одной из A, B, C, D")
    return text


def _catalog_notes(catalog: ExerciseCatalog) -> str:
    base = f"{catalog.muscle_group} / {catalog.equipment}"
    if getattr(catalog, "description", None):
        return f"{base} | {catalog.description}"
    return base


def _default_exercise_rest(exercise_type: Optional[str], requested: Optional[int] = None) -> Optional[int]:
    if _is_cardio_type(exercise_type):
        return None
    if requested is not None:
        return max(0, min(600, int(requested)))
    return 90


def _past_sets_for_mode(past_sets: Iterable, is_cardio: bool) -> List:
    """Keep only history recorded in the same load mode.

    A hybrid row shares one catalog id between its cardio and strength modes,
    so duration-only history must not seed weight/reps sets and vice versa.
    """
    rows = list(past_sets or [])
    if is_cardio:
        return [
            s for s in rows
            if (getattr(s, "duration_seconds", None) or 0) > 0
            or (getattr(s, "distance_m", None) or 0) > 0
        ]
    return [
        s for s in rows
        if (getattr(s, "reps", None) or 0) > 0
        or (getattr(s, "weight_kg", None) or 0) > 0
    ]


async def create_workout_template(
    db: AsyncSession,
    user_id: int,
    template_data: WorkoutTemplateCreate,
) -> WorkoutTemplate:
    """Create a new workout template with exercises"""
    template = WorkoutTemplate(
        user_id=user_id,
        name=template_data.name,
        description=template_data.description,
        is_default=template_data.is_default,
        source=getattr(template_data, "source", None) or "manual",
    )
    db.add(template)
    await db.flush()

    for i, exercise_data in enumerate(template_data.exercises):
        catalog_row = await resolve_session_catalog_row(
            db, user_id, getattr(exercise_data, "catalog_id", None), exercise_data.name
        )
        exercise = WorkoutTemplateExercise(
            template_id=template.id,
            name=exercise_data.name,
            catalog_id=catalog_row.id if catalog_row else None,
            order=exercise_data.order or i,
            target_sets=exercise_data.target_sets,
            target_reps=exercise_data.target_reps,
            target_weight_kg=exercise_data.target_weight_kg,
            target_duration_seconds=exercise_data.target_duration_seconds,
            target_distance_m=exercise_data.target_distance_m,
            exercise_type=exercise_data.exercise_type or "weight_reps",
            rest_seconds=exercise_data.rest_seconds,
            superset_group=_normalize_superset_group(getattr(exercise_data, "superset_group", None)),
            notes=exercise_data.notes,
        )
        db.add(exercise)

    await db.commit()
    return await get_workout_template(db, template.id, user_id)


async def get_workout_templates(db: AsyncSession, user_id: int) -> List[WorkoutTemplate]:
    """Get all workout templates for a user"""
    result = await db.execute(
        select(WorkoutTemplate)
        .where(WorkoutTemplate.user_id == user_id)
        .options(selectinload(WorkoutTemplate.exercises))
        .order_by(WorkoutTemplate.is_default.desc(), WorkoutTemplate.created_at.desc())
    )
    return result.scalars().all()


async def get_workout_template(db: AsyncSession, template_id: int, user_id: int) -> Optional[WorkoutTemplate]:
    """Get a specific workout template"""
    result = await db.execute(
        select(WorkoutTemplate)
        .where(WorkoutTemplate.id == template_id, WorkoutTemplate.user_id == user_id)
        .options(selectinload(WorkoutTemplate.exercises))
    )
    return result.scalar_one_or_none()


async def update_workout_template(
    db: AsyncSession,
    template_id: int,
    user_id: int,
    template_data: WorkoutTemplateUpdate,
) -> Optional[WorkoutTemplate]:
    """Update a workout template"""
    template = await get_workout_template(db, template_id, user_id)
    if not template:
        return None

    update_data = template_data.model_dump(exclude_unset=True, exclude={"exercises"})
    for field, value in update_data.items():
        setattr(template, field, value)

    # Handle exercises if provided
    if template_data.exercises is not None:
        # Delete existing exercises
        for exercise in template.exercises:
            await db.delete(exercise)
        await db.flush()

        # Add new exercises
        for i, exercise_data in enumerate(template_data.exercises):
            catalog_row = await resolve_session_catalog_row(
                db, user_id, getattr(exercise_data, "catalog_id", None), exercise_data.name
            )
            exercise = WorkoutTemplateExercise(
                template_id=template.id,
                name=exercise_data.name,
                catalog_id=catalog_row.id if catalog_row else None,
                order=exercise_data.order or i,
                target_sets=exercise_data.target_sets,
                target_reps=exercise_data.target_reps,
                target_weight_kg=exercise_data.target_weight_kg,
                target_duration_seconds=exercise_data.target_duration_seconds,
                target_distance_m=exercise_data.target_distance_m,
                exercise_type=exercise_data.exercise_type or "weight_reps",
                rest_seconds=exercise_data.rest_seconds,
                superset_group=_normalize_superset_group(getattr(exercise_data, "superset_group", None)),
                notes=exercise_data.notes,
            )
            db.add(exercise)

    template.updated_at = datetime.now(timezone.utc)
    await db.commit()
    return await get_workout_template(db, template.id, user_id)


async def delete_workout_template(db: AsyncSession, template_id: int, user_id: int) -> bool:
    """Delete a workout template.

    A deleted program day re-indexes the remaining days of that program so the
    `0..N-1` day numbering and the partial unique index stay consistent.
    """
    template = await get_workout_template(db, template_id, user_id)
    if not template:
        return False

    program_id = getattr(template, "program_id", None)
    await db.delete(template)
    await db.flush()
    if program_id is not None:
        result = await db.execute(
            select(WorkoutTemplate)
            .where(WorkoutTemplate.program_id == program_id)
            .order_by(WorkoutTemplate.program_day_index, WorkoutTemplate.id)
        )
        remaining = list(result.scalars().all())
        for offset, day in enumerate(remaining):
            day.program_day_index = -(offset + 1)
        await db.flush()
        for index, day in enumerate(remaining):
            day.program_day_index = index
    await db.commit()
    return True


async def create_workout_session(
    db: AsyncSession,
    user_id: int,
    session_data: WorkoutSessionCreate,
) -> WorkoutSession:
    """Create a new workout session.

    A client-supplied ``template_id`` is checked against the caller's own
    templates: accepting a foreign id linked the session to someone else's
    template (and leaked its target reps), and a missing id surfaced as a raw
    foreign-key 500 instead of a validation error.
    """
    template = None
    if session_data.template_id is not None:
        template = await get_workout_template(db, session_data.template_id, user_id)
        if template is None:
            raise ValueError("Template not found")

    # Resolve and validate every exercise BEFORE inserting the session row:
    # a validation error must not leave an uncommitted ACTIVE session behind
    # (which now also collides with the one-active-session unique index).
    resolved_exercises = []
    for exercise_data in session_data.exercises:
        catalog_row = await resolve_session_catalog_row(
            db, user_id, getattr(exercise_data, "catalog_id", None), exercise_data.name
        )
        exercise_type = exercise_modes.resolve_exercise_type(
            catalog_row,
            getattr(exercise_data, "exercise_type", None),
        )
        is_cardio = _is_cardio_type(exercise_type)
        superset_group = _normalize_superset_group(getattr(exercise_data, "superset_group", None))
        if is_cardio and superset_group:
            raise ValueError("Супер-сет доступен только для силовых упражнений")
        resolved_exercises.append(
            (exercise_data, catalog_row, exercise_type, is_cardio, superset_group)
        )

    session = WorkoutSession(
        user_id=user_id,
        template_id=session_data.template_id,
        program_id=getattr(template, "program_id", None) if template is not None else None,
        program_day_index=(
            getattr(template, "program_day_index", None) if template is not None else None
        ),
        name=session_data.name,
        notes=session_data.notes,
        started_at=datetime.now(timezone.utc),
        status=WorkoutSessionStatus.ACTIVE,
    )
    db.add(session)
    await db.flush()

    for i, (exercise_data, catalog_row, exercise_type, is_cardio, superset_group) in enumerate(resolved_exercises):
        past_sets = await get_last_exercise_sets(
            db, user_id, exercise_data.name,
            catalog_id=catalog_row.id if catalog_row is not None else None,
        ) or []
        exercise_rest = exercise_data.rest_seconds
        if exercise_rest is None and not is_cardio:
            exercise_rest = (
                past_sets[0].rest_seconds
                if past_sets and past_sets[0].rest_seconds is not None
                else 90
            )
        if is_cardio:
            exercise_rest = None
        else:
            exercise_rest = max(0, min(600, int(exercise_rest))) if exercise_rest is not None else 90
        exercise = WorkoutSessionExercise(
            session_id=session.id,
            name=exercise_data.name,
            order=exercise_data.order or i,
            notes=exercise_data.notes,
            exercise_type=exercise_type,
            equipment=exercise_data.equipment
            or (catalog_row.equipment if catalog_row is not None else None),
            rest_seconds=exercise_rest,
            superset_group=superset_group,
        )
        assign_session_snapshot(exercise, catalog_row, exercise_type)
        db.add(exercise)
        await db.flush()

        # Starting a workout from a draft does not invent a working weight:
        # a missing weight/reps target is filled from the user's last
        # completed sets for this exercise, or left at the neutral default.
        for set_index, set_data in enumerate(exercise_data.sets):
            past = past_sets[set_index] if set_index < len(past_sets) else None
            if is_cardio:
                weight_kg = None
                reps = None
                duration_seconds = (
                    set_data.duration_seconds
                    if set_data.duration_seconds is not None
                    else (past.duration_seconds if past is not None else None)
                )
                distance_m = (
                    set_data.distance_m
                    if set_data.distance_m is not None
                    else (past.distance_m if past is not None else None)
                )
            else:
                weight_kg = set_data.weight_kg
                if weight_kg is None:
                    weight_kg = past.weight_kg if past is not None and past.weight_kg is not None else 0.0
                reps = set_data.reps
                if reps is None:
                    reps = past.reps if past is not None and past.reps is not None else 10
                duration_seconds = set_data.duration_seconds
                distance_m = set_data.distance_m
            rest_seconds = set_data.rest_seconds
            if is_cardio:
                rest_seconds = None
            elif rest_seconds is None:
                rest_seconds = exercise_rest if exercise_rest is not None else (
                    past.rest_seconds
                    if past is not None and past.rest_seconds is not None
                    else 90
                )
            workout_set = WorkoutSet(
                exercise_id=exercise.id,
                set_number=set_data.set_number,
                weight_kg=weight_kg,
                reps=reps,
                rpe=set_data.rpe,
                is_completed=set_data.is_completed,
                set_type=getattr(set_data, "set_type", None) or "normal",
                rest_seconds=rest_seconds,
                rest_time_seconds=set_data.rest_time_seconds,
                duration_seconds=duration_seconds,
                distance_m=distance_m,
                incline_percent=set_data.incline_percent,
                resistance_level=set_data.resistance_level,
                calories=set_data.calories,
                avg_heart_rate=set_data.avg_heart_rate,
            )
            db.add(workout_set)

    await db.commit()
    return await get_workout_session(db, session.id, user_id)


async def sync_offline_session(
    db: AsyncSession,
    user_id: int,
    session_data: "OfflineSessionSyncRequest",
) -> WorkoutSession:
    """Create a server session from offline-completed workout data."""
    from app.models import WorkoutSession, WorkoutSessionExercise, WorkoutSet, WorkoutSessionStatus
    from app.core.timeutils import as_utc

    started_at = as_utc(session_data.started_at)
    completed_at = as_utc(session_data.completed_at)
    if started_at is None or completed_at is None or completed_at < started_at:
        raise ValueError("Дата завершения тренировки не может быть раньше начала")

    client_session_id = getattr(session_data, "client_session_id", None)
    if client_session_id:
        existing_result = await db.execute(
            select(WorkoutSession).where(
                WorkoutSession.user_id == user_id,
                WorkoutSession.client_session_id == client_session_id,
            )
        )
        existing = existing_result.scalar_one_or_none()
        if existing is not None:
            return await get_workout_session(db, existing.id, user_id)

    template = None
    if session_data.template_id is not None:
        template = await get_workout_template(db, session_data.template_id, user_id)
        if template is None:
            raise ValueError("Template not found")

    session = WorkoutSession(
        user_id=user_id,
        client_session_id=client_session_id,
        template_id=session_data.template_id,
        program_id=getattr(template, "program_id", None) if template is not None else None,
        program_day_index=(
            getattr(template, "program_day_index", None) if template is not None else None
        ),
        name=session_data.name,
        notes=session_data.notes,
        started_at=started_at,
        completed_at=completed_at,
        status=WorkoutSessionStatus.COMPLETED,
        duration_seconds=session_data.duration_seconds,
    )
    db.add(session)
    try:
        await db.flush()
    except IntegrityError:
        # Another retry of the same offline session won the race.
        await db.rollback()
        if client_session_id:
            existing_result = await db.execute(
                select(WorkoutSession).where(
                    WorkoutSession.user_id == user_id,
                    WorkoutSession.client_session_id == client_session_id,
                )
            )
            existing = existing_result.scalar_one_or_none()
            if existing is not None:
                return await get_workout_session(db, existing.id, user_id)
        raise

    for ex_data in session_data.exercises:
        catalog_row = await resolve_session_catalog_row(
            db, user_id, getattr(ex_data, "catalog_id", None), ex_data.name
        )
        exercise_type = exercise_modes.resolve_exercise_type(
            catalog_row,
            ex_data.exercise_type or None,
        )
        exercise_rest = _default_exercise_rest(
            exercise_type, getattr(ex_data, "rest_seconds", None)
        )
        exercise = WorkoutSessionExercise(
            session_id=session.id,
            name=ex_data.name,
            order=ex_data.order,
            notes=ex_data.notes,
            exercise_type=exercise_type,
            equipment=ex_data.equipment,
            rest_seconds=exercise_rest,
            superset_group=_normalize_superset_group(getattr(ex_data, "superset_group", None)),
        )
        assign_session_snapshot(exercise, catalog_row, exercise_type)
        db.add(exercise)
        await db.flush()

        for set_data in ex_data.sets:
            set_rest = set_data.rest_seconds
            if _is_cardio_type(exercise_type):
                set_rest = None
            elif set_rest is None:
                set_rest = exercise_rest if exercise_rest is not None else 90
            workout_set = WorkoutSet(
                exercise_id=exercise.id,
                set_number=set_data.set_number,
                weight_kg=set_data.weight_kg,
                reps=set_data.reps,
                rpe=set_data.rpe,
                is_completed=set_data.is_completed,
                set_type=getattr(set_data, "set_type", None) or "normal",
                rest_seconds=set_rest,
                rest_time_seconds=set_data.rest_time_seconds,
                duration_seconds=set_data.duration_seconds,
                distance_m=set_data.distance_m,
                incline_percent=set_data.incline_percent,
                resistance_level=set_data.resistance_level,
                calories=set_data.calories,
                avg_heart_rate=set_data.avg_heart_rate,
                completed_at=session_data.completed_at if set_data.is_completed else None,
            )
            db.add(workout_set)

    await db.commit()
    return await get_workout_session(db, session.id, user_id)


async def get_workout_session(
    db: AsyncSession,
    session_id: int,
    user_id: int,
) -> Optional[WorkoutSession]:
    """Get a workout session with all exercises and sets.

    ``populate_existing`` is deliberate: callers re-read a session after
    writing to it in the same unit of work (adding an exercise or a set), and
    the identity map would otherwise hand back the stale collections that were
    loaded before the write.
    """
    result = await db.execute(
        select(WorkoutSession)
        .where(WorkoutSession.id == session_id, WorkoutSession.user_id == user_id)
        .options(
            selectinload(WorkoutSession.template).selectinload(WorkoutTemplate.exercises),
            selectinload(WorkoutSession.exercises).selectinload(WorkoutSessionExercise.sets)
        )
        .execution_options(populate_existing=True)
    )
    return result.scalar_one_or_none()


async def get_active_workout_session(db: AsyncSession, user_id: int) -> Optional[WorkoutSession]:
    """Get the currently active workout session for a user"""
    result = await db.execute(
        select(WorkoutSession)
        .where(
            WorkoutSession.user_id == user_id,
            WorkoutSession.status == WorkoutSessionStatus.ACTIVE,
        )
        .options(
            selectinload(WorkoutSession.exercises).selectinload(WorkoutSessionExercise.sets)
        )
        .order_by(WorkoutSession.started_at.desc())
        # Two concurrent starts used to be able to insert two ACTIVE rows.
        # ``scalar_one_or_none`` then turned every workout request into a 500
        # (MultipleResultsFound); the newest row is the one the user is on.
        .limit(1)
    )
    session = result.scalar_one_or_none()
    logger.info(
        "[get_active_workout_session] user_id=%s found=%s session_id=%s status=%s",
        user_id, session is not None, session.id if session else None, session.status if session else None,
    )
    return session


async def update_workout_session(
    db: AsyncSession,
    session_id: int,
    user_id: int,
    session_data: WorkoutSessionUpdate,
) -> Optional[WorkoutSession]:
    """Update a workout session"""
    session = await get_workout_session(db, session_id, user_id)
    if not session:
        return None
    if getattr(session, "status", None) != WorkoutSessionStatus.ACTIVE:
        raise ValueError("Изменять можно только активную тренировку")

    update_data = session_data.model_dump(exclude_unset=True, exclude={"exercises"})
    for field, value in update_data.items():
        setattr(session, field, value)

    # Handle exercises if provided
    if session_data.exercises is not None:
        for exercise_data in session_data.exercises:
            if exercise_data.id:
                # Update existing exercise
                exercise_result = await db.execute(
                    select(WorkoutSessionExercise)
                    .where(
                        WorkoutSessionExercise.id == exercise_data.id,
                        WorkoutSessionExercise.session_id == session_id,
                    )
                )
                exercise = exercise_result.scalar_one_or_none()
                if exercise:
                    old_name = exercise.name
                    old_type = exercise.exercise_type
                    name_changed = (
                        exercise_data.name is not None
                        and exercise_data.name != old_name
                    )
                    type_changed = (
                        exercise_data.exercise_type is not None
                        and exercise_data.exercise_type != old_type
                    )
                    if exercise_data.name is not None:
                        exercise.name = exercise_data.name
                    if exercise_data.order is not None:
                        exercise.order = exercise_data.order
                    if exercise_data.notes is not None:
                        exercise.notes = exercise_data.notes
                    if exercise_data.exercise_type is not None:
                        exercise.exercise_type = exercise_data.exercise_type
                    if exercise_data.equipment is not None:
                        exercise.equipment = exercise_data.equipment

                    fields_set = getattr(exercise_data, "model_fields_set", set())
                    if "superset_group" in fields_set:
                        group = _normalize_superset_group(exercise_data.superset_group)
                        if group and _is_cardio_type(exercise.exercise_type):
                            raise ValueError("Супер-сет доступен только для силовых упражнений")
                        exercise.superset_group = group
                    if "rest_seconds" in fields_set and exercise_data.rest_seconds is not None:
                        if _is_cardio_type(exercise.exercise_type):
                            exercise.rest_seconds = None
                        else:
                            exercise.rest_seconds = max(0, min(600, int(exercise_data.rest_seconds)))
                            # Running/planned sets follow the exercise target;
                            # completed sets keep the goal they were done against.
                            sets_result = await db.execute(
                                select(WorkoutSet).where(WorkoutSet.exercise_id == exercise.id)
                            )
                            for existing_set in sets_result.scalars().all():
                                if not existing_set.is_completed:
                                    existing_set.rest_seconds = exercise.rest_seconds
                    if name_changed or "catalog_id" in fields_set or type_changed:
                        if name_changed:
                            # Manual rename breaks the old catalog identity and
                            # snapshot; resolve the new name fresh.
                            exercise.catalog_id = None
                            exercise.muscle_targets_json = None
                        explicit_catalog_id = (
                            exercise_data.catalog_id
                            if "catalog_id" in fields_set
                            else None
                        )
                        catalog_row = await resolve_session_catalog_row(
                            db, user_id, explicit_catalog_id, exercise.name
                        )
                        if type_changed:
                            exercise.exercise_type = exercise_modes.resolve_exercise_type(
                                catalog_row, exercise_data.exercise_type
                            )
                        assign_session_snapshot(exercise, catalog_row, exercise.exercise_type)

                    # Handle sets
                    if exercise_data.sets is not None:
                        for set_data in exercise_data.sets:
                            if set_data.id:
                                # Scope the lookup to this exercise: the id
                                # arrives from the client, and a set that
                                # belongs to another session (or another user)
                                # must not be editable through this payload.
                                set_result = await db.execute(
                                    select(WorkoutSet).where(
                                        WorkoutSet.id == set_data.id,
                                        WorkoutSet.exercise_id == exercise.id,
                                    )
                                )
                                workout_set = set_result.scalar_one_or_none()
                                if workout_set:
                                    set_fields = getattr(set_data, "model_fields_set", set())
                                    if "weight_kg" in set_fields:
                                        workout_set.weight_kg = set_data.weight_kg
                                    if "reps" in set_fields:
                                        workout_set.reps = set_data.reps
                                    if "rpe" in set_fields:
                                        workout_set.rpe = set_data.rpe
                                    if "is_completed" in set_fields:
                                        if set_data.is_completed and not workout_set.is_completed:
                                            workout_set.completed_at = datetime.now(timezone.utc)
                                        elif not set_data.is_completed:
                                            workout_set.completed_at = None
                                            workout_set.rest_time_seconds = None
                                        workout_set.is_completed = set_data.is_completed
                                    if "set_type" in set_fields and set_data.set_type:
                                        workout_set.set_type = set_data.set_type
                                    if "rest_seconds" in set_fields:
                                        workout_set.rest_seconds = set_data.rest_seconds
                                    if "rest_time_seconds" in set_fields:
                                        workout_set.rest_time_seconds = set_data.rest_time_seconds
                                    if "duration_seconds" in set_fields:
                                        workout_set.duration_seconds = set_data.duration_seconds
                                    if "distance_m" in set_fields:
                                        workout_set.distance_m = set_data.distance_m
                                    if "incline_percent" in set_fields:
                                        workout_set.incline_percent = set_data.incline_percent
                                    if "resistance_level" in set_fields:
                                        workout_set.resistance_level = set_data.resistance_level
                                    if "calories" in set_fields:
                                        workout_set.calories = set_data.calories
                                    if "avg_heart_rate" in set_fields:
                                        workout_set.avg_heart_rate = set_data.avg_heart_rate
                            else:
                                # New set
                                new_set_rest = set_data.rest_seconds
                                if new_set_rest is None and not _is_cardio_type(exercise.exercise_type):
                                    new_set_rest = (
                                        exercise.rest_seconds
                                        if exercise.rest_seconds is not None
                                        else 90
                                    )
                                workout_set = WorkoutSet(
                                    exercise_id=exercise.id,
                                    set_number=set_data.set_number,
                                    weight_kg=set_data.weight_kg,
                                    reps=set_data.reps,
                                    rpe=set_data.rpe,
                                    is_completed=set_data.is_completed,
                                    set_type=getattr(set_data, "set_type", None) or "normal",
                                    rest_seconds=new_set_rest,
                                    rest_time_seconds=set_data.rest_time_seconds,
                                    duration_seconds=set_data.duration_seconds,
                                    distance_m=set_data.distance_m,
                                    incline_percent=set_data.incline_percent,
                                    resistance_level=set_data.resistance_level,
                                    calories=set_data.calories,
                                    avg_heart_rate=set_data.avg_heart_rate,
                                )
                                db.add(workout_set)
            else:
                # New exercise
                if not exercise_data.name or not str(exercise_data.name).strip():
                    raise ValueError("Укажите название упражнения")
                catalog_row = await resolve_session_catalog_row(
                    db,
                    user_id,
                    getattr(exercise_data, "catalog_id", None),
                    exercise_data.name,
                )
                new_type = exercise_modes.resolve_exercise_type(
                    catalog_row, exercise_data.exercise_type
                )
                new_group = _normalize_superset_group(getattr(exercise_data, "superset_group", None))
                if new_group and _is_cardio_type(new_type):
                    raise ValueError("Супер-сет доступен только для силовых упражнений")
                new_rest = _default_exercise_rest(
                    new_type, getattr(exercise_data, "rest_seconds", None)
                )
                exercise = WorkoutSessionExercise(
                    session_id=session.id,
                    name=exercise_data.name,
                    order=exercise_data.order if exercise_data.order is not None else 0,
                    notes=exercise_data.notes,
                    exercise_type=new_type,
                    equipment=exercise_data.equipment,
                    rest_seconds=new_rest,
                    superset_group=new_group,
                )
                assign_session_snapshot(exercise, catalog_row, new_type)
                db.add(exercise)
                await db.flush()

                for set_data in (exercise_data.sets or []):
                    set_rest = set_data.rest_seconds
                    if set_rest is None and not _is_cardio_type(new_type):
                        set_rest = new_rest
                    workout_set = WorkoutSet(
                        exercise_id=exercise.id,
                        set_number=set_data.set_number,
                        weight_kg=set_data.weight_kg,
                        reps=set_data.reps,
                        rpe=set_data.rpe,
                        is_completed=set_data.is_completed,
                        set_type=getattr(set_data, "set_type", None) or "normal",
                        rest_seconds=set_rest,
                        rest_time_seconds=set_data.rest_time_seconds,
                        duration_seconds=set_data.duration_seconds,
                        distance_m=set_data.distance_m,
                        incline_percent=set_data.incline_percent,
                        resistance_level=set_data.resistance_level,
                        calories=set_data.calories,
                        avg_heart_rate=set_data.avg_heart_rate,
                    )
                    db.add(workout_set)

        await db.flush()
        # A combo group needs at least two participants; a lone member is
        # dissolved rather than kept as a misleading badge.
        all_exercises_result = await db.execute(
            select(WorkoutSessionExercise)
            .where(WorkoutSessionExercise.session_id == session.id)
            .execution_options(populate_existing=True)
        )
        all_exercises = list(all_exercises_result.scalars().all())
        group_counts: Dict[str, int] = {}
        for ex in all_exercises:
            if ex.superset_group:
                group_counts[ex.superset_group] = group_counts.get(ex.superset_group, 0) + 1
        for ex in all_exercises:
            if ex.superset_group and group_counts.get(ex.superset_group, 0) < 2:
                ex.superset_group = None

    session.updated_at = datetime.now(timezone.utc)
    await db.commit()
    return await get_workout_session(db, session.id, user_id)


async def complete_workout_session(
    db: AsyncSession,
    session_id: int,
    user_id: int,
    duration_seconds: Optional[int] = None,
) -> Optional[WorkoutSession]:
    """Mark a workout session as completed.

    The duration is measured on the server, from the completion stamps of the
    sets that were performed, so the figure describes the workout and not the
    time the app was open. A client that timed the session on its own clock is
    only trusted for the case the server cannot measure - a session that was
    worked out offline and reached the server as a replay of the offline queue.

    The measured rests are re-derived from the same stamps: a client that
    measured one across an exercise change stored the changeover as a break.
    """
    session = await get_workout_session(db, session_id, user_id)
    if not session:
        return None

    # Completion is idempotent: a double tap or a retried request must not
    # move completed_at forward or recompute the duration from a later clock.
    if getattr(session, "status", None) == WorkoutSessionStatus.COMPLETED:
        return session
    if getattr(session, "status", None) == WorkoutSessionStatus.CANCELLED:
        raise ValueError("Нельзя завершить отменённую тренировку")

    completed_sets = [s for ex in session.exercises for s in ex.sets if s.is_completed]
    total_sets = [s for ex in session.exercises for s in ex.sets]
    completed_ids = [s.id for s in completed_sets]
    pending_ids = [s.id for s in total_sets if not s.is_completed]
    logger.info(
        "[complete_workout_session] session_id=%s user_id=%s completed=%d/%d "
        "completed_set_ids=%s pending_set_ids=%s",
        session_id, user_id, len(completed_sets), len(total_sets),
        completed_ids, pending_ids,
    )
    if pending_ids:
        logger.warning(
            "[complete_workout_session] session_id=%s has %d incomplete set(s): %s — "
            "these were not flushed before completion",
            session_id, len(pending_ids), pending_ids,
        )

    session.status = WorkoutSessionStatus.COMPLETED
    completed_at = datetime.now(timezone.utc)
    session.completed_at = completed_at
    resolve_rest_times(session)
    session.duration_seconds = resolve_completed_duration(
        session,
        client_duration_seconds=duration_seconds,
        completed_at=completed_at,
    )
    session.updated_at = datetime.now(timezone.utc)

    await db.commit()
    logger.info(
        "[complete_workout_session] session_id=%s user_id=%s status changed to COMPLETED, committed",
        session_id, user_id,
    )
    return await get_workout_session(db, session.id, user_id)


async def cancel_workout_session(db: AsyncSession, session_id: int, user_id: int) -> Optional[WorkoutSession]:
    """Cancel a workout session"""
    session = await get_workout_session(db, session_id, user_id)
    if not session:
        return None
    if getattr(session, "status", None) == WorkoutSessionStatus.CANCELLED:
        return session
    if getattr(session, "status", None) != WorkoutSessionStatus.ACTIVE:
        raise ValueError("Нельзя отменить завершённую тренировку")

    session.status = WorkoutSessionStatus.CANCELLED
    completed_at = datetime.now(timezone.utc)
    session.completed_at = completed_at
    # The same measure as for a closed session: the time the sets took.
    session.duration_seconds = resolve_completed_duration(session, completed_at=completed_at)
    session.updated_at = datetime.now(timezone.utc)

    await db.commit()
    return await get_workout_session(db, session.id, user_id)


async def delete_workout_session(db: AsyncSession, session_id: int, user_id: int) -> bool:
    """Delete a workout session and all related data"""
    session = await get_workout_session(db, session_id, user_id)
    if not session:
        return False

    await db.delete(session)
    await db.commit()
    return True


async def get_workout_history(
    db: AsyncSession,
    user_id: int,
    limit: int = 50,
    offset: int = 0,
) -> tuple[List[WorkoutSession], int]:
    """Get workout history with pagination"""
    # Get total count
    count_result = await db.execute(
        select(func.count(WorkoutSession.id)).where(
            WorkoutSession.user_id == user_id,
            WorkoutSession.status != WorkoutSessionStatus.CANCELLED,
        )
    )
    total = count_result.scalar()

    # Get sessions
    result = await db.execute(
        select(WorkoutSession)
        .where(
            WorkoutSession.user_id == user_id,
            WorkoutSession.status != WorkoutSessionStatus.CANCELLED,
        )
        .options(
            selectinload(WorkoutSession.exercises).selectinload(WorkoutSessionExercise.sets)
        )
        .order_by(WorkoutSession.started_at.desc())
        .limit(limit)
        .offset(offset)
    )
    sessions = result.scalars().all()

    return sessions, total


async def get_workout_history_stats(
    db: AsyncSession,
    user_id: int,
    period: str = "all",
    now: Optional[datetime] = None,
) -> dict:
    """Get aggregate statistics for history period.

    Windows are rolling, not calendar-bound: "week" is the last 7 days and
    "month" the last 30 days ending at ``now``. A workout done on Sunday
    evening therefore still counts on Monday morning.

    Args:
        db: Database session
        user_id: User ID
        period: Time period filter - 'week', 'month', or 'all'

    Returns:
        Dictionary with total_workouts, total_tonnage_kg, total_duration_seconds,
        avg_duration_seconds, total_sets, completed_sets
    """
    now_dt = as_utc(now) or datetime.now(timezone.utc)
    if period == "week":
        start_date = now_dt - timedelta(days=7)
    elif period == "month":
        start_date = now_dt - timedelta(days=30)
    else:  # 'all'
        start_date = None

    # Base query for completed sessions
    base_query = (
        select(WorkoutSession)
        .where(
            WorkoutSession.user_id == user_id,
            WorkoutSession.status == WorkoutSessionStatus.COMPLETED,
        )
        .options(
            selectinload(WorkoutSession.exercises).selectinload(WorkoutSessionExercise.sets)
        )
    )

    if start_date:
        base_query = base_query.where(
            func.coalesce(WorkoutSession.completed_at, WorkoutSession.started_at) >= start_date
        )

    result = await db.execute(base_query.order_by(WorkoutSession.started_at.desc()))
    sessions = result.scalars().all()
    
    # Aggregate statistics
    total_workouts = len(sessions)
    total_tonnage_kg = 0
    total_duration_seconds = 0
    total_sets = 0
    completed_sets = 0
    working_reps = 0
    total_cardio_seconds = 0
    total_distance_m = 0.0
    active_days: set[str] = set()
    activity_sessions: list[tuple[datetime, int]] = []
    best_set: Optional[dict] = None

    for session in sessions:
        total_duration_seconds += session.duration_seconds or 0
        stamp = as_utc(session.completed_at) or as_utc(session.started_at)
        if stamp is not None:
            active_days.add(stamp.date().isoformat())
        session_completed_sets = 0
        for exercise in session.exercises or []:
            for set_ in exercise.sets or []:
                if _is_warmup_set(getattr(set_, "set_type", None)):
                    continue
                total_sets += 1
                if not set_.is_completed:
                    continue
                completed_sets += 1
                session_completed_sets += 1
                set_reps = int(set_.reps or 0)
                working_reps += set_reps
                set_weight = float(set_.weight_kg or 0)
                total_tonnage_kg += set_weight * set_reps
                total_cardio_seconds += set_.duration_seconds or 0
                total_distance_m += set_.distance_m or 0.0
                if set_weight > 0 and set_reps > 0 and (
                    best_set is None
                    or set_weight > best_set["weight_kg"]
                    or (set_weight == best_set["weight_kg"] and set_reps > best_set["reps"])
                ):
                    best_set = {
                        "exercise_name": exercise.name or "Упражнение",
                        "weight_kg": round(set_weight, 1),
                        "reps": set_reps,
                        "e1rm": round(estimate_one_rep_max(set_weight, set_reps), 1),
                        "achieved_at": stamp.isoformat() if stamp is not None else None,
                    }
        if stamp is not None:
            activity_sessions.append((stamp, session_completed_sets))

    avg_duration_seconds = (
        total_duration_seconds // total_workouts if total_workouts > 0 else 0
    )

    # Activity timeline: sessions and working sets per day (week/month) or per
    # month (all time), including bodyweight sessions that the tonnage chart
    # does not see because they carry no weight.
    activity: List[dict] = []
    if activity_sessions:
        granularity = "month" if period == "all" else "day"
        if period == "all":
            activity_start = min(stamp for stamp, _ in activity_sessions)
        else:
            # Exactly 7 / 30 calendar buckets including today.
            days_back = 6 if period == "week" else 29
            activity_start = (now_dt - timedelta(days=days_back)).replace(
                hour=0, minute=0, second=0, microsecond=0
            )
        buckets = build_tonnage_buckets(activity_start, now_dt, granularity)
        bucket_by_key = {bucket["key"]: bucket for bucket in buckets}
        for stamp, sets_count in activity_sessions:
            if stamp < activity_start:
                continue
            key = stamp.strftime("%Y-%m") if granularity == "month" else stamp.strftime("%Y-%m-%d")
            bucket = bucket_by_key.get(key)
            if bucket is None:
                continue
            bucket["workouts"] += 1
            bucket["sets_count"] += sets_count
        activity = [
            {
                "key": bucket["key"],
                "label": bucket["label"],
                "workouts": int(bucket["workouts"]),
                "sets": int(bucket["sets_count"]),
            }
            for bucket in buckets
        ]

    return {
        "total_workouts": total_workouts,
        "total_tonnage_kg": int(total_tonnage_kg),
        "total_duration_seconds": total_duration_seconds,
        "avg_duration_seconds": avg_duration_seconds,
        "total_sets": total_sets,
        "completed_sets": completed_sets,
        "working_reps": working_reps,
        "total_cardio_seconds": total_cardio_seconds,
        "total_distance_m": round(total_distance_m, 1),
        "active_days": len(active_days),
        "best_set": best_set,
        "activity": activity,
    }


async def update_set_completion(
    db: AsyncSession,
    set_id: int,
    user_id: int,
    is_completed: Optional[bool] = None,
    weight_kg: Optional[float] = None,
    reps: Optional[int] = None,
    rpe: Optional[float] = None,
    rest_time_seconds: Optional[int] = None,
    duration_seconds: Optional[int] = None,
    distance_m: Optional[float] = None,
    incline_percent: Optional[float] = None,
    resistance_level: Optional[int] = None,
    calories: Optional[int] = None,
    avg_heart_rate: Optional[int] = None,
    set_type: Optional[str] = None,
) -> Optional[WorkoutSet]:
    """Update a workout set completion status"""
    result = await db.execute(
        select(WorkoutSet)
        .join(WorkoutSessionExercise)
        .join(WorkoutSession)
        .where(
            WorkoutSet.id == set_id,
            WorkoutSession.user_id == user_id,
            WorkoutSession.status == WorkoutSessionStatus.ACTIVE,
        )
    )
    workout_set = result.scalar_one_or_none()
    if not workout_set:
        return None

    if is_completed is not None:
        if is_completed and not workout_set.is_completed:
            workout_set.completed_at = datetime.now(timezone.utc)
        elif not is_completed:
            workout_set.completed_at = None
            # Undoing the check means the set was not performed, so any break
            # measured after it belongs to a set that does not exist yet.
            workout_set.rest_time_seconds = None
        workout_set.is_completed = is_completed
    if weight_kg is not None:
        workout_set.weight_kg = weight_kg
    if reps is not None:
        workout_set.reps = reps
    if rpe is not None:
        workout_set.rpe = rpe
    if duration_seconds is not None:
        workout_set.duration_seconds = duration_seconds
    if distance_m is not None:
        workout_set.distance_m = distance_m
    if incline_percent is not None:
        workout_set.incline_percent = incline_percent
    if resistance_level is not None:
        workout_set.resistance_level = resistance_level
    if calories is not None:
        workout_set.calories = calories
    if avg_heart_rate is not None:
        workout_set.avg_heart_rate = avg_heart_rate
    if set_type:
        workout_set.set_type = set_type
    # Applied after the completion branch so an explicit measurement is never
    # dropped by the clear above; the client writes it on its own patch.
    if rest_time_seconds is not None:
        workout_set.rest_time_seconds = rest_time_seconds

    await db.commit()
    await db.refresh(workout_set)
    return workout_set


async def delete_workout_set(
    db: AsyncSession,
    set_id: int,
    user_id: int,
) -> bool:
    """Delete a workout set, renumbering subsequent sets in the same exercise."""
    result = await db.execute(
        select(WorkoutSet)
        .join(WorkoutSessionExercise)
        .join(WorkoutSession)
        .where(
            WorkoutSet.id == set_id,
            WorkoutSession.user_id == user_id,
            WorkoutSession.status == WorkoutSessionStatus.ACTIVE,
        )
    )
    workout_set = result.scalar_one_or_none()
    if not workout_set:
        return False

    exercise_id = workout_set.exercise_id
    set_number = workout_set.set_number

    await db.delete(workout_set)
    await db.flush()

    # Renumber any sets that came after the deleted one so set_number
    # stays a contiguous 1..N sequence.
    remaining = await db.execute(
        select(WorkoutSet)
        .where(
            WorkoutSet.exercise_id == exercise_id,
            WorkoutSet.set_number > set_number,
        )
        .order_by(WorkoutSet.set_number)
    )
    higher_sets = remaining.scalars().all()
    for i, ws in enumerate(higher_sets, start=set_number):
        ws.set_number = i

    await db.commit()
    return True


async def delete_session_exercise(
    db: AsyncSession,
    user_id: int,
    session_id: int,
    exercise_id: int,
) -> Optional[WorkoutSession]:
    """Remove one exercise (with its sets) from an active workout.

    Remaining exercises are renumbered 1..N and a superset left with a single
    member is dissolved, mirroring the client-side delete. Completed history is
    only removed with the exercise itself because it belongs to this active
    session, not to a finished workout.
    """
    session = await get_workout_session(db, session_id, user_id)
    if not session:
        return None
    if session.status != WorkoutSessionStatus.ACTIVE:
        raise ValueError("Удалять упражнения можно только в активной тренировке")
    exercises = list(session.exercises or [])
    target = next((ex for ex in exercises if ex.id == exercise_id), None)
    if target is None:
        return None

    for other in exercises:
        if other.id != target.id and other.substituted_for_id == target.id:
            other.substituted_for_id = None

    await db.delete(target)
    await db.flush()

    remaining = [ex for ex in exercises if ex.id != target.id]
    remaining.sort(key=lambda ex: (ex.order or 0, ex.id or 0))
    for index, ex in enumerate(remaining):
        ex.order = index

    counts: Dict[str, int] = {}
    for ex in remaining:
        if ex.superset_group:
            counts[ex.superset_group] = counts.get(ex.superset_group, 0) + 1
    for ex in remaining:
        if ex.superset_group and counts.get(ex.superset_group, 0) < 2:
            ex.superset_group = None

    if not remaining:
        # An empty workout cannot be "restored from template" by the tracker
        # recovery path: detach the template so the user's deletion of the last
        # exercise is not undone on the next render.
        session.template_id = None

    session.updated_at = datetime.now(timezone.utc)
    await db.commit()
    return await get_workout_session(db, session.id, user_id)


async def create_session_set(
    db: AsyncSession,
    user_id: int,
    exercise_id: int,
    set_number: Optional[int] = None,
    weight_kg: Optional[float] = None,
    reps: Optional[int] = None,
    rest_seconds: Optional[int] = None,
    duration_seconds: Optional[int] = None,
    distance_m: Optional[float] = None,
    incline_percent: Optional[float] = None,
    resistance_level: Optional[int] = None,
    calories: Optional[int] = None,
    avg_heart_rate: Optional[int] = None,
    set_type: Optional[str] = None,
    rpe: Optional[float] = None,
) -> Optional[WorkoutSet]:
    """Add a single set to an existing session exercise.

    Ownership is verified through the exercise → session → user join chain.
    Set number is always computed server-side to avoid race conditions.
    """
    result = await db.execute(
        select(WorkoutSessionExercise)
        .join(WorkoutSession)
        .where(
            WorkoutSessionExercise.id == exercise_id,
            WorkoutSession.user_id == user_id,
            WorkoutSession.status == WorkoutSessionStatus.ACTIVE,
        )
        .options(
            selectinload(WorkoutSessionExercise.sets),
            selectinload(WorkoutSessionExercise.session).selectinload(
                WorkoutSession.template
            ),
        )
    )
    exercise = result.scalar_one_or_none()
    if not exercise:
        return None

    # Always compute set_number server-side, ignoring frontend value
    existing_numbers = [s.set_number for s in (exercise.sets or [])]
    set_number = (max(existing_numbers) + 1) if existing_numbers else 1

    exercise_type = exercise.exercise_type or "weight_reps"
    if exercise_type in ("duration_only", "duration_distance"):
        # Cardio sets never carry repetitions. Missing measurements start from
        # the previous interval so "+ подход" is one tap, not a re-entry.
        reps = None
        last_set = (exercise.sets or [])[-1] if exercise.sets else None
        if last_set:
            if duration_seconds is None:
                duration_seconds = last_set.duration_seconds
            if distance_m is None:
                distance_m = last_set.distance_m
            if incline_percent is None:
                incline_percent = last_set.incline_percent
            if resistance_level is None:
                resistance_level = last_set.resistance_level
    elif reps is None:
        existing_sets = exercise.sets or []
        if existing_sets:
            reps = existing_sets[-1].reps
        else:
            session = exercise.session
            if session and session.template_id and session.template:
                template_exercise = next(
                    (te for te in (session.template.exercises or []) if te.name == exercise.name),
                    None,
                )
                if template_exercise:
                    reps = template_exercise.target_reps
        if reps is None:
            reps = 10

    if rest_seconds is None and not _is_cardio_type(exercise_type):
        rest_seconds = (
            exercise.rest_seconds if exercise.rest_seconds is not None else 90
        )
    elif _is_cardio_type(exercise_type):
        rest_seconds = None

    workout_set = WorkoutSet(
        exercise_id=exercise.id,
        set_number=set_number,
        weight_kg=weight_kg,
        reps=reps,
        rpe=rpe,
        set_type=set_type or "normal",
        rest_seconds=rest_seconds,
        duration_seconds=duration_seconds,
        distance_m=distance_m,
        incline_percent=incline_percent,
        resistance_level=resistance_level,
        calories=calories,
        avg_heart_rate=avg_heart_rate,
    )
    db.add(workout_set)
    await db.commit()
    await db.refresh(workout_set)
    return workout_set


async def add_exercise_to_session(
    db: AsyncSession,
    user_id: int,
    session_id: int,
    exercise_id: int,
    target_sets: Optional[int] = None,
    default_reps: Optional[int] = None,
    default_rest_seconds: Optional[int] = None,
    target_duration_seconds: Optional[int] = None,
    target_distance_m: Optional[float] = None,
    superset_group: Optional[str] = None,
    exercise_type: Optional[str] = None,
) -> Optional[WorkoutSession]:
    """Add a catalog exercise to an in-progress workout session.

    Sets are seeded the same way ``build_workout_session`` does: past
    completed sets for the exercise are reused as starting weights/reps, and
    any remaining sets are filled with the requested defaults.
    """
    session = await get_workout_session(db, session_id, user_id)
    if not session or session.status != WorkoutSessionStatus.ACTIVE:
        return None

    result = await db.execute(
        select(ExerciseCatalog)
        .where(
            ExerciseCatalog.id == exercise_id,
            or_(
                ExerciseCatalog.user_id.is_(None),
                ExerciseCatalog.user_id == user_id,
            ),
        )
        .options(selectinload(ExerciseCatalog.muscle_targets))
    )
    catalog_ex = result.scalar_one_or_none()
    if not catalog_ex:
        return None

    exercise_type = exercise_modes.resolve_exercise_type(catalog_ex, exercise_type)
    is_cardio = _is_cardio_type(exercise_type)
    normalization_group = _normalize_superset_group(superset_group)
    if is_cardio and normalization_group:
        raise ValueError("Супер-сет доступен только для силовых упражнений")
    sets_count = (target_sets or 1) if is_cardio else (target_sets or 3)
    reps = None if is_cardio else (default_reps or 10)
    # Cardio is one continuous effort: a rest target would make the client show
    # a break between intervals that the plan does not have.
    rest = None if is_cardio else (
        max(0, min(600, int(default_rest_seconds)))
        if default_rest_seconds is not None
        else 90
    )

    max_order = max(
        (ex.order for ex in (session.exercises or []) if ex.order is not None),
        default=-1,
    )

    exercise = WorkoutSessionExercise(
        session_id=session.id,
        name=catalog_ex.name,
        order=max_order + 1,
        exercise_type=exercise_type,
        equipment=catalog_ex.equipment,
        notes=_catalog_notes(catalog_ex),
        rest_seconds=rest,
        superset_group=normalization_group,
    )
    assign_session_snapshot(exercise, catalog_ex, exercise_type)
    db.add(exercise)
    await db.flush()

    past_sets = _past_sets_for_mode(await get_last_exercise_sets(
        db, user_id, catalog_ex.name, catalog_id=catalog_ex.id
    ), is_cardio)
    if past_sets:
        for ps in past_sets[:sets_count]:
            db.add(
                WorkoutSet(
                    exercise_id=exercise.id,
                    set_number=ps.set_number,
                    reps=None if is_cardio else ps.reps,
                    weight_kg=None if is_cardio else ps.weight_kg,
                    set_type=ps.set_type or "normal",
                    rest_seconds=rest,
                    duration_seconds=ps.duration_seconds if is_cardio else None,
                    distance_m=ps.distance_m if is_cardio else None,
                    incline_percent=ps.incline_percent if is_cardio else None,
                    resistance_level=ps.resistance_level if is_cardio else None,
                )
            )
    start_num = (past_sets[-1].set_number + 1) if past_sets else 1
    remaining = sets_count - len(past_sets) if past_sets else sets_count
    for set_num in range(start_num, start_num + remaining):
        db.add(
            WorkoutSet(
                exercise_id=exercise.id,
                set_number=set_num,
                reps=reps,
                weight_kg=None,
                rest_seconds=rest,
                duration_seconds=target_duration_seconds if is_cardio else None,
                distance_m=(
                    target_distance_m
                    if is_cardio and exercise_type == "duration_distance"
                    else None
                ),
            )
        )

    await db.commit()
    return await get_workout_session(db, session.id, user_id)


async def replace_session_exercise(
    db: AsyncSession,
    user_id: int,
    session_id: int,
    exercise_id: int,
    catalog_id: int,
    client_request_id: Optional[str] = None,
    exercise_type: Optional[str] = None,
) -> Optional[WorkoutSession]:
    """Replace an exercise with another catalog row, preserving history.

    Mode A (no completed sets): the exercise row is updated in place.
    Mode B (completed sets exist): completed sets stay on A, incomplete sets are
    removed, and a new exercise B is inserted right after A with the remaining
    set count. A and B never share history, weights or recommendations.
    """
    session = await get_workout_session(db, session_id, user_id)
    if not session:
        return None
    if session.status != WorkoutSessionStatus.ACTIVE:
        raise ValueError("Session is not active")

    if client_request_id:
        existing_request = next(
            (
                ex
                for ex in (session.exercises or [])
                if getattr(ex, "substitution_request_id", None) == client_request_id
            ),
            None,
        )
        if existing_request is not None:
            return await get_workout_session(db, session_id, user_id)

    source = next(
        (ex for ex in (session.exercises or []) if ex.id == exercise_id),
        None,
    )
    if source is None:
        return None
    if source.catalog_id == catalog_id:
        raise ValueError("Упражнение уже выбрано")

    catalog_result = await db.execute(
        select(ExerciseCatalog)
        .where(
            ExerciseCatalog.id == catalog_id,
            or_(
                ExerciseCatalog.user_id.is_(None),
                ExerciseCatalog.user_id == user_id,
            ),
        )
        .options(selectinload(ExerciseCatalog.muscle_targets))
    )
    catalog_row = catalog_result.scalar_one_or_none()
    if catalog_row is None:
        raise ValueError("Упражнение каталога не найдено или недоступно")
    if getattr(catalog_row, "is_active", True) is False and catalog_row.user_id is None:
        raise ValueError("Упражнение каталога недоступно")

    source_type = source.exercise_type or "weight_reps"
    target_type = exercise_modes.resolve_exercise_type(catalog_row, exercise_type)
    source_cardio = _is_cardio_type(source_type)
    target_cardio = _is_cardio_type(target_type)
    if source_cardio != target_cardio:
        raise ValueError("Нельзя заменить силовое упражнение на кардио или наоборот")

    source_sets = sorted(list(source.sets or []), key=lambda s: s.set_number)
    completed_sets = [s for s in source_sets if s.is_completed]
    incomplete_sets = [s for s in source_sets if not s.is_completed]
    if not incomplete_sets:
        raise ValueError("Нет незавершённых подходов для замены")

    target_reps = next(
        (s.reps for s in incomplete_sets if s.reps is not None and s.reps > 0),
        10,
    )
    past_sets = _past_sets_for_mode(await get_last_exercise_sets(
        db, user_id, catalog_row.name, catalog_id=catalog_row.id
    ), target_cardio)

    def build_replacement_sets(
        ex_id: int,
        count: int,
        reference_sets: List[WorkoutSet],
        rest_value: Optional[int],
    ) -> None:
        for index in range(count):
            past = past_sets[index] if index < len(past_sets) else None
            reference = reference_sets[index] if index < len(reference_sets) else None
            if target_cardio:
                duration_seconds = (
                    past.duration_seconds if past is not None and past.duration_seconds is not None
                    else (reference.duration_seconds if reference is not None else None)
                )
                distance_m = (
                    past.distance_m if past is not None and past.distance_m is not None
                    else (reference.distance_m if reference is not None else None)
                )
                incline_percent = (
                    past.incline_percent if past is not None and past.incline_percent is not None
                    else (reference.incline_percent if reference is not None else None)
                )
                resistance_level = (
                    past.resistance_level if past is not None and past.resistance_level is not None
                    else (reference.resistance_level if reference is not None else None)
                )
                db.add(
                    WorkoutSet(
                        exercise_id=ex_id,
                        set_number=index + 1,
                        weight_kg=None,
                        reps=None,
                        set_type="normal",
                        rest_seconds=None,
                        duration_seconds=duration_seconds,
                        distance_m=distance_m,
                        incline_percent=incline_percent,
                        resistance_level=resistance_level,
                    )
                )
                continue
            weight_kg = None
            if past is not None and past.weight_kg is not None and past.weight_kg > 0:
                weight_kg = past.weight_kg
            reps = None
            if past is not None and past.reps is not None and past.reps > 0:
                reps = past.reps
            elif reference is not None and reference.reps is not None and reference.reps > 0:
                reps = reference.reps
            else:
                reps = target_reps
            db.add(
                WorkoutSet(
                    exercise_id=ex_id,
                    set_number=index + 1,
                    weight_kg=weight_kg,
                    reps=reps,
                    set_type="normal",
                    rest_seconds=rest_value,
                )
            )

    if not completed_sets:
        # Mode A: replace in the same position; history of A never appears.
        effective_rest = (
            None
            if target_cardio
            else (source.rest_seconds if source.rest_seconds is not None else 90)
        )
        for existing_set in list(source.sets or []):
            await db.delete(existing_set)
        await db.flush()
        source.name = catalog_row.name
        source.exercise_type = target_type
        source.equipment = catalog_row.equipment
        source.notes = _catalog_notes(catalog_row)
        if target_cardio:
            source.rest_seconds = None
        assign_session_snapshot(source, catalog_row, target_type)
        if client_request_id:
            source.substitution_request_id = client_request_id
        build_replacement_sets(
            source.id,
            len(source_sets),
            source_sets,
            effective_rest,
        )
    else:
        # Mode B: keep A's completed sets, create B for the remaining sets.
        for incomplete_set in incomplete_sets:
            await db.delete(incomplete_set)
        await db.flush()
        completed_sets.sort(key=lambda s: s.set_number)
        for new_number, completed_set in enumerate(completed_sets, start=1):
            completed_set.set_number = new_number
        await db.flush()

        for other in list(session.exercises or []):
            if other.id != source.id and (other.order or 0) > (source.order or 0):
                other.order = (other.order or 0) + 1
        await db.flush()

        new_rest = (
            None
            if target_cardio
            else (source.rest_seconds if source.rest_seconds is not None else 90)
        )
        replacement = WorkoutSessionExercise(
            session_id=session.id,
            name=catalog_row.name,
            order=(source.order or 0) + 1,
            exercise_type=target_type,
            equipment=catalog_row.equipment,
            notes=_catalog_notes(catalog_row),
            rest_seconds=new_rest,
            superset_group=source.superset_group,
            substituted_for_id=source.id,
            substitution_request_id=client_request_id,
        )
        assign_session_snapshot(replacement, catalog_row, target_type)
        db.add(replacement)
        await db.flush()
        build_replacement_sets(
            replacement.id,
            len(incomplete_sets),
            incomplete_sets,
            new_rest,
        )

    session.updated_at = datetime.now(timezone.utc)
    await db.commit()
    return await get_workout_session(db, session.id, user_id)


# ===== Exercise Catalog =====
WORKOUT_GOAL_SETTINGS = {
    "strength": {"default_sets": 3, "default_reps": 5, "default_rest_seconds": 150},
    "hypertrophy": {"default_sets": 3, "default_reps": 10, "default_rest_seconds": 90},
    "endurance": {"default_sets": 2, "default_reps": 15, "default_rest_seconds": 45},
}

MAJOR_MUSCLE_GROUPS = ["quadriceps", "glutes", "chest", "back", "shoulders"]


async def seed_exercise_catalog(db: AsyncSession) -> None:
    """Keep the global catalog in sync with the curated seed.

    Personal rows are never touched. Global rows listed in
    ``DEPRECATED_EXERCISES`` are archived instead of deleted, so history and the
    AI joins by exercise name keep resolving their muscle group.
    """
    result = await db.execute(
        select(ExerciseCatalog)
        .where(ExerciseCatalog.user_id.is_(None))
        .options(selectinload(ExerciseCatalog.muscle_targets))
    )
    by_name = {row.name: row for row in result.scalars().all()}

    # Rename before the upsert: a code deploy can reach this function before
    # migration 027 has run, and then the old vendor/English names are still in
    # the table. Renaming here keeps the seed and the migration convergent.
    for old_name, new_name in ALL_RENAMES.items():
        row = by_name.get(old_name)
        if row is not None and new_name not in by_name:
            row.name = new_name
            row.updated_at = datetime.now(timezone.utc)
            by_name[new_name] = row
            del by_name[old_name]

    for item in CURATED_EXERCISE_SEED:
        row = by_name.get(item["name"])
        if row is None:
            row = ExerciseCatalog(**item, is_active=True)
            db.add(row)
            by_name[item["name"]] = row
            continue
        row.muscle_group = item["muscle_group"]
        row.equipment = item["equipment"]
        row.is_compound = item.get("is_compound", True)
        row.exercise_type = item.get("exercise_type", "weight_reps")
        row.is_active = True
        if item.get("description"):
            row.description = item["description"]

    for name in DEPRECATED_EXERCISES:
        row = by_name.get(ALL_RENAMES.get(name, name))
        if row is not None:
            row.is_active = False

    # Legacy duplicates of a curated row with the other ё/е spelling (e.g. a
    # retired "Гребной тренажер" strength clone next to the curated hybrid
    # "Гребной тренажёр") are archived: the curated row now owns both modes.
    curated_names = {item["name"] for item in CURATED_EXERCISE_SEED}
    curated_by_norm: Dict[str, dict] = {}
    for item in CURATED_EXERCISE_SEED:
        curated_by_norm.setdefault(exercise_modes.normalize_catalog_name(item["name"]), item)
    for name, row in list(by_name.items()):
        if name in curated_names:
            continue
        item = curated_by_norm.get(exercise_modes.normalize_catalog_name(name))
        if item is None:
            continue
        allowed = exercise_modes.available_exercise_types(item)
        if (row.exercise_type or "weight_reps") in allowed:
            row.is_active = False

    # Seed-owned targets apply only to global catalog rows. Personal rows and
    # their targets are never part of ``by_name`` and stay untouched.
    for row in by_name.values():
        if row.muscle_group == "cardio":
            row.muscle_targets.clear()
        else:
            sync_global_exercise_targets(row)

    await db.commit()


async def get_exercises(
    db: AsyncSession,
    muscle_group: Optional[str] = None,
    equipment: Optional[str] = None,
    user_id: Optional[int] = None,
) -> List[ExerciseCatalog]:
    """Return exercises from the catalog, optionally filtered.

    Global rows are returned only while active. A user's personal rows are
    always returned: the archive flag is a curation tool for the shared
    catalog, not a way to hide somebody's own exercises.
    """
    query = select(ExerciseCatalog)
    if user_id is not None:
        query = query.where(
            or_(
                and_(
                    ExerciseCatalog.user_id.is_(None),
                    ExerciseCatalog.is_active.is_(True),
                ),
                ExerciseCatalog.user_id == user_id,
            )
        )
    else:
        query = query.where(
            ExerciseCatalog.user_id.is_(None),
            ExerciseCatalog.is_active.is_(True),
        )
    if muscle_group:
        query = query.where(ExerciseCatalog.muscle_group == muscle_group)
    if equipment:
        query = query.where(ExerciseCatalog.equipment == equipment)
    query = query.options(selectinload(ExerciseCatalog.muscle_targets)).order_by(
        ExerciseCatalog.muscle_group, ExerciseCatalog.name
    )
    result = await db.execute(query)
    rows = list(result.scalars().all())
    return exercise_modes.dedupe_catalog_rows(rows)


async def _reload_catalog_row(db: AsyncSession, exercise_id: int) -> Optional[ExerciseCatalog]:
    result = await db.execute(
        select(ExerciseCatalog)
        .where(ExerciseCatalog.id == exercise_id)
        .options(selectinload(ExerciseCatalog.muscle_targets))
        .execution_options(populate_existing=True)
    )
    return result.scalar_one_or_none()


async def create_exercise(
    db: AsyncSession,
    user_id: int,
    exercise_data: ExerciseCatalogCreate,
) -> ExerciseCatalog:
    """Create a personal exercise for the user.

    Names are compared case-insensitively against both the global catalog and
    the user's own rows. Allowing a personal copy of a global name made every
    tonnage/AI join by name match twice and double-counted the exercise; a
    clear validation error is better than that silent inflation.

    Both sides are folded by the database, not by Python: on a cluster whose
    default collation is C/POSIX, ``lower()`` leaves Cyrillic untouched, so a
    Python-folded name could never equal the stored one and the guard silently
    did nothing.
    """
    # Fold the optional ё to е too: "Гребной тренажер" and "Гребной тренажёр"
    # are the same exercise name for users and must not create two rows.
    existing = await db.execute(
        select(ExerciseCatalog.id)
        .where(
            func.replace(func.lower(func.trim(ExerciseCatalog.name)), "ё", "е")
            == func.replace(func.lower(func.trim(exercise_data.name)), "ё", "е"),
            or_(
                ExerciseCatalog.user_id.is_(None),
                ExerciseCatalog.user_id == user_id,
            ),
        )
        .limit(1)
    )
    if existing.first() is not None:
        raise ValueError("Упражнение с таким названием уже есть в каталоге")

    raw_targets = getattr(exercise_data, "targets", None) or []
    if raw_targets:
        target_dicts = validate_targets(raw_targets, muscle_group=exercise_data.muscle_group)
    else:
        target_dicts = default_targets_for_group(exercise_data.muscle_group)

    exercise = ExerciseCatalog(
        user_id=user_id,
        name=exercise_data.name,
        muscle_group=exercise_data.muscle_group,
        equipment=exercise_data.equipment,
        is_compound=exercise_data.is_compound,
        exercise_type=exercise_data.exercise_type or "weight_reps",
        description=exercise_data.description,
    )
    set_exercise_targets(exercise, target_dicts)
    db.add(exercise)
    await db.commit()
    return await _reload_catalog_row(db, exercise.id)


async def update_exercise(
    db: AsyncSession,
    exercise_id: int,
    user_id: int,
    exercise_data: ExerciseCatalogUpdate,
) -> Optional[ExerciseCatalog]:
    """Update a user's personal exercise."""
    result = await db.execute(
        select(ExerciseCatalog)
        .where(
            ExerciseCatalog.id == exercise_id,
            ExerciseCatalog.user_id == user_id,
        )
        .options(selectinload(ExerciseCatalog.muscle_targets))
    )
    exercise = result.scalar_one_or_none()
    if not exercise:
        return None

    fields_set = getattr(exercise_data, "model_fields_set", set())
    update_data = exercise_data.model_dump(exclude_unset=True, exclude={"targets"})
    old_group = exercise.muscle_group
    for field, value in update_data.items():
        setattr(exercise, field, value)

    target_dicts = None
    if "targets" in fields_set and exercise_data.targets is not None:
        raw_targets = exercise_data.targets or []
        if raw_targets:
            target_dicts = validate_targets(raw_targets, muscle_group=exercise.muscle_group)
        elif exercise.muscle_group in ("full_body", "cardio"):
            target_dicts = []
        else:
            raise ValueError("Нельзя очистить цели обычной группы мышц полностью")
    elif "muscle_group" in fields_set and exercise.muscle_group != old_group:
        existing = targets_from_orm(exercise)
        if exercise.muscle_group == "cardio":
            target_dicts = []
        elif existing:
            if exercise.muscle_group == "full_body":
                groups = {item["muscle_group"] for item in existing}
                target_dicts = existing if len(groups) >= 2 and any(
                    item["role"] == "primary" for item in existing
                ) else []
            else:
                target_dicts = existing
        else:
            target_dicts = default_targets_for_group(exercise.muscle_group)
    else:
        # Re-validate the existing targets against the (possibly edited) group
        # rules only when the group changed; otherwise keep them untouched.
        pass

    if target_dicts is not None:
        set_exercise_targets(exercise, target_dicts)

    exercise.updated_at = datetime.now(timezone.utc)
    await db.commit()
    return await _reload_catalog_row(db, exercise.id)


async def delete_exercise(
    db: AsyncSession,
    exercise_id: int,
    user_id: int,
) -> bool:
    """Delete a user's personal exercise."""
    result = await db.execute(
        select(ExerciseCatalog).where(
            ExerciseCatalog.id == exercise_id,
            ExerciseCatalog.user_id == user_id,
        )
    )
    exercise = result.scalar_one_or_none()
    if not exercise:
        return False
    await db.delete(exercise)
    await db.commit()
    return True


async def build_session_exercises_from_template(
    db: AsyncSession,
    template: WorkoutTemplate,
    user_id: int,
) -> list[WorkoutSessionExerciseCreate]:
    """Build ``WorkoutSessionExerciseCreate`` entries from a template.

    For each template exercise, past completed sets are reused as the starting
    weights/reps, and any remaining sets are filled with default targets.
    """
    session_exercises: list[WorkoutSessionExerciseCreate] = []
    # A template exercise does not store equipment, but the cardio row needs it
    # to decide between incline and resistance. Snapshot it from the catalog now,
    # so archiving the catalog cannot change how an old template plays back.
    # The catalog type is read too: a template saved before cardio existed keeps
    # the `weight_reps` column default, and starting it must still produce the
    # time/distance sets the catalog now describes.
    catalog_by_name: dict[str, ExerciseCatalog] = {}
    template_names = [ex.name for ex in template.exercises]
    if template_names:
        catalog_result = await db.execute(
            select(ExerciseCatalog)
            .where(
                ExerciseCatalog.user_id.is_(None),
                ExerciseCatalog.name.in_(template_names),
            )
            .options(selectinload(ExerciseCatalog.muscle_targets))
        )
        catalog_by_name = {
            row.name: row for row in catalog_result.scalars().all()
        }
    for ex in template.exercises:
        catalog_ex = catalog_by_name.get(ex.name)
        past_sets = await get_last_exercise_sets(
            db, user_id, ex.name,
            catalog_id=catalog_ex.id if catalog_ex is not None else getattr(ex, "catalog_id", None),
        ) or []
        target_sets = ex.target_sets
        exercise_type = ex.exercise_type or "weight_reps"
        # A pre-cardio template carries the weight_reps column default on a row
        # that is cardio-only. A row that genuinely supports both modes (a
        # rowing machine logged as strength) keeps its stored mode.
        if (
            catalog_ex is not None
            and exercise_type not in exercise_modes.available_exercise_types(catalog_ex)
        ):
            exercise_type = exercise_modes.resolve_exercise_type(catalog_ex, exercise_type)
        is_cardio = exercise_modes.is_cardio_type(exercise_type)
        past_sets = _past_sets_for_mode(past_sets, is_cardio)
        if is_cardio:
            sets_create: list[WorkoutSetCreate] = [
                WorkoutSetCreate(
                    set_number=ps.set_number,
                    reps=None,
                    weight_kg=None,
                    rest_seconds=None,
                    duration_seconds=ps.duration_seconds,
                    distance_m=ps.distance_m,
                    incline_percent=ps.incline_percent,
                    resistance_level=ps.resistance_level,
                )
                for ps in past_sets[:target_sets]
            ]
        else:
            sets_create = [
                WorkoutSetCreate(
                    set_number=ps.set_number,
                    reps=ps.reps,
                    weight_kg=ps.weight_kg,
                    set_type=ps.set_type or "normal",
                    rest_seconds=ex.rest_seconds,
                )
                for ps in past_sets[:target_sets]
            ]
        if len(past_sets) < target_sets:
            start_num = past_sets[-1].set_number + 1 if past_sets else 1
            sets_create += [
                WorkoutSetCreate(
                    set_number=set_num,
                    reps=None if is_cardio else ex.target_reps,
                    weight_kg=None if is_cardio else 0.0,
                    rest_seconds=None if is_cardio else ex.rest_seconds,
                    duration_seconds=ex.target_duration_seconds if is_cardio else None,
                    distance_m=ex.target_distance_m if is_cardio else None,
                )
                for set_num in range(
                    start_num, start_num + target_sets - len(past_sets)
                )
            ]
        session_exercises.append(
            WorkoutSessionExerciseCreate(
                name=ex.name,
                catalog_id=(
                    catalog_ex.id
                    if catalog_ex is not None
                    else getattr(ex, "catalog_id", None)
                ),
                order=ex.order,
                notes=ex.notes,
                exercise_type=exercise_type,
                equipment=catalog_ex.equipment if catalog_ex is not None else None,
                rest_seconds=None if is_cardio else ex.rest_seconds,
                superset_group=getattr(ex, "superset_group", None),
                sets=sets_create,
            )
        )
    return session_exercises


async def build_workout_session(
    db: AsyncSession,
    user_id: int,
    data: BuildWorkoutSessionRequest,
) -> WorkoutSession:
    """Build a workout session from exercises picked from the catalog."""
    exercise_result = await db.execute(
        select(ExerciseCatalog)
        .where(
            ExerciseCatalog.id.in_(data.exercise_ids),
            or_(
                ExerciseCatalog.user_id.is_(None),
                ExerciseCatalog.user_id == user_id,
            ),
        )
        .options(selectinload(ExerciseCatalog.muscle_targets))
    )
    exercises = exercise_result.scalars().all()
    if len(exercises) != len(data.exercise_ids):
        raise ValueError("One or more selected exercises were not found")

    session = WorkoutSession(
        user_id=user_id,
        name=data.name,
        started_at=datetime.now(timezone.utc),
        status=WorkoutSessionStatus.ACTIVE,
        notes=data.notes,
    )
    db.add(session)
    await db.flush()

    ex_by_id = {ex.id: ex for ex in exercises}
    for i, ex_id in enumerate(data.exercise_ids):
        ex = ex_by_id[ex_id]
        exercise_type = ex.exercise_type or "weight_reps"
        is_cardio = _is_cardio_type(exercise_type)
        rest_seconds = None if is_cardio else max(0, min(600, int(data.default_rest_seconds)))
        exercise = WorkoutSessionExercise(
            session_id=session.id,
            name=ex.name,
            order=i,
            exercise_type=exercise_type,
            equipment=ex.equipment,
            notes=_catalog_notes(ex),
            rest_seconds=rest_seconds,
        )
        assign_session_snapshot(exercise, ex, exercise_type)
        db.add(exercise)
        await db.flush()
        past_sets = _past_sets_for_mode(
            await get_last_exercise_sets(db, user_id, ex.name, catalog_id=ex.id),
            is_cardio,
        )
        target_sets = 1 if is_cardio else data.default_sets
        if past_sets:
            for ps in past_sets[:target_sets]:
                db.add(
                    WorkoutSet(
                        exercise_id=exercise.id,
                        set_number=ps.set_number,
                        reps=None if is_cardio else ps.reps,
                        weight_kg=None if is_cardio else ps.weight_kg,
                        set_type=ps.set_type or "normal",
                        rest_seconds=rest_seconds,
                        duration_seconds=ps.duration_seconds if is_cardio else None,
                        distance_m=ps.distance_m if is_cardio else None,
                        incline_percent=ps.incline_percent if is_cardio else None,
                        resistance_level=ps.resistance_level if is_cardio else None,
                    )
                )
        start_num = (past_sets[-1].set_number + 1) if past_sets else 1
        remaining = target_sets - len(past_sets) if past_sets else target_sets
        for set_num in range(start_num, start_num + remaining):
            db.add(
                WorkoutSet(
                    exercise_id=exercise.id,
                    set_number=set_num,
                    reps=None if is_cardio else data.default_reps,
                    weight_kg=None if is_cardio else 0.0,
                    rest_seconds=rest_seconds,
                )
            )

    await db.commit()
    return await get_workout_session(db, session.id, user_id)


QUICK_START_PREFERRED_KEYWORDS = {
    "quadriceps": ("фронтальные приседания", "приседания со штангой", "приседания в смите", "жим ногами"),
    "glutes": ("ягодичный мостик со штангой", "румынская тяга", "ягодичный мостик с гантелями", "жим ногами"),
    "chest": ("жим штанги лежа", "жим гантелей лежа", "жим в хаммере"),
    "back": ("подтягивания", "тяга штанги в наклоне", "тяга верхнего блока", "тяга т-грифа"),
    "shoulders": ("армейский жим стоя", "жим гантелей сидя", "жим арнольда", "армейский жим сидя"),
    "biceps": ("подъем штанги на бицепс", "подъём штанги на бицепс", "сгибания рук с гантелями", "молот"),
    "triceps": ("разгибания на блоке", "французский жим", "жим узким хватом"),
    "abs": ("подъем ног", "подъём ног", "скручивания", "планка"),
}
QUICK_START_EQUIPMENT_PRIORITY = {
    "barbell": 0,
    "dumbbell": 1,
    "machine": 2,
    "plate_loaded": 3,
    "smith_machine": 4,
    "hammer": 5,
    "cable": 6,
    "bodyweight": 7,
    "kettlebell": 8,
}


def _quick_start_rank(exercise: ExerciseCatalog, group: str) -> tuple:
    name = (exercise.name or "").lower()
    preferred = QUICK_START_PREFERRED_KEYWORDS.get(group, ())
    for index, keyword in enumerate(preferred):
        if keyword in name:
            return (0, index, QUICK_START_EQUIPMENT_PRIORITY.get(exercise.equipment, 99), exercise.id or 0)
    return (1, 0, QUICK_START_EQUIPMENT_PRIORITY.get(exercise.equipment, 99), exercise.id or 0)


async def select_quick_start_exercises(db: AsyncSession, goal: str, reduce: bool = False) -> List[ExerciseCatalog]:
    """The catalog picks a quick start is built from, for a goal.

    Shared with the AI preview: the plan has to talk about the movements the
    quick start will really create, not a guess at them, or the badges would
    describe a different workout than the one on screen.

    `reduce` asks for the lighter half of the catalogue picks - the strength
    variant, which keeps the compound lifts and drops the accessories. It is
    the same selection the coach is asked to trim, so the plan and the session
    agree on what "shorter" means.

    Selection is ranked by movement quality (barbell/base lifts first) instead
    of alphabetical order, which used to put Bulgarian split squats and
    machine presses into a "strength" quick start.
    """
    selected: List[ExerciseCatalog] = []
    for group in MAJOR_MUSCLE_GROUPS:
        result = await db.execute(
            select(ExerciseCatalog)
            .where(
                ExerciseCatalog.muscle_group == group,
                ExerciseCatalog.is_compound.is_(True),
                ExerciseCatalog.is_active.is_(True),
                ExerciseCatalog.user_id.is_(None),
            )
            .options(selectinload(ExerciseCatalog.muscle_targets))
        )
        candidates = list(result.scalars().all())
        if candidates:
            candidates.sort(key=lambda ex: _quick_start_rank(ex, group))
            selected.append(candidates[0])

    if not reduce and goal in ("hypertrophy", "endurance"):
        for group in ("biceps", "triceps", "abs"):
            result = await db.execute(
                select(ExerciseCatalog)
                .where(
                    ExerciseCatalog.muscle_group == group,
                    ExerciseCatalog.is_compound.is_(False),
                    ExerciseCatalog.is_active.is_(True),
                    ExerciseCatalog.exercise_type == "weight_reps",
                    ExerciseCatalog.user_id.is_(None),
                )
                .options(selectinload(ExerciseCatalog.muscle_targets))
            )
            candidates = list(result.scalars().all())
            if candidates:
                candidates.sort(key=lambda ex: _quick_start_rank(ex, group))
                selected.append(candidates[0])

    return selected


async def quick_start_workout(
    db: AsyncSession,
    user_id: int,
    goal: str,
    *,
    reduce: bool = False,
) -> WorkoutSession:
    """Create a workout session from catalog exercises for a given goal.

    Goal presets:
      - strength:   compound lifts, 1 per major muscle group, 3x5
      - hypertrophy: compound lifts + isolation accessories, 3x10
      - endurance:  compound lifts + abs, 2x15

    `reduce` asks for the lighter half of the catalogue picks (the strength
    variant), which keeps the compound lifts and drops the accessories. It is
    the same selection the coach is asked to trim, so the plan and the session
    agree on what "shorter" means.
    """
    settings = WORKOUT_GOAL_SETTINGS.get(goal, WORKOUT_GOAL_SETTINGS["hypertrophy"])

    selected = await select_quick_start_exercises(db, goal, reduce=reduce)

    if not selected:
        raise ValueError("Exercise catalog is empty")

    default_sets = settings["default_sets"]
    default_reps = settings["default_reps"]
    default_rest = settings["default_rest_seconds"]

    quick_labels = {"strength": "силовая тренировка", "hypertrophy": "гипертрофия", "endurance": "выносливость"}
    session = WorkoutSession(
        user_id=user_id,
        name=f"Quick-start: {quick_labels.get(goal, goal)}" + (" (сокращённая)" if reduce else ""),
        started_at=datetime.now(timezone.utc),
        status=WorkoutSessionStatus.ACTIVE,
    )
    db.add(session)
    await db.flush()

    for i, ex in enumerate(selected):
        ex_type = ex.exercise_type or "weight_reps"
        is_duration = ex_type in ("duration_only", "duration_distance")
        ex_rest = _default_exercise_rest(ex_type, default_rest)
        notes = (
            f"{ex.muscle_group} / {ex.equipment} | 1 подход"
            if is_duration
            else f"{ex.muscle_group} / {ex.equipment} | {default_sets}x{default_reps}"
        )
        exercise = WorkoutSessionExercise(
            session_id=session.id,
            name=ex.name,
            order=i,
            exercise_type=ex_type,
            equipment=ex.equipment,
            notes=notes,
            rest_seconds=ex_rest,
        )
        assign_session_snapshot(exercise, ex, ex_type)
        db.add(exercise)
        await db.flush()

        past_sets = await get_last_exercise_sets(db, user_id, ex.name, catalog_id=ex.id)
        if is_duration:
            default_duration = 60 if ex_type == "duration_only" else 600
            default_distance = 3000.0 if ex_type == "duration_distance" else None
            last = past_sets[0] if past_sets else None
            db.add(
                WorkoutSet(
                    exercise_id=exercise.id,
                    set_number=1,
                    reps=None,
                    weight_kg=None,
                    rest_seconds=0,
                    duration_seconds=(
                        (last.duration_seconds if last and last.duration_seconds else default_duration)
                    ),
                    distance_m=(
                        (last.distance_m if last and last.distance_m else default_distance)
                        if ex_type == "duration_distance" else None
                    ),
                )
            )
            continue

        target_sets = default_sets
        if past_sets:
            for ps in past_sets[:target_sets]:
                db.add(
                    WorkoutSet(
                        exercise_id=exercise.id,
                        set_number=ps.set_number,
                        reps=ps.reps,
                        weight_kg=ps.weight_kg,
                        set_type=ps.set_type or "normal",
                        rest_seconds=default_rest,
                    )
                )
        start_num = (past_sets[-1].set_number + 1) if past_sets else 1
        remaining = target_sets - len(past_sets) if past_sets else target_sets
        for set_num in range(start_num, start_num + remaining):
            db.add(
                WorkoutSet(
                    exercise_id=exercise.id,
                    set_number=set_num,
                    reps=default_reps,
                    weight_kg=0.0,
                    rest_seconds=default_rest,
                )
            )

    await db.commit()
    return await get_workout_session(db, session.id, user_id)


async def get_workout_statistics(
    db: AsyncSession,
    user_id: int,
) -> dict:
    """Get workout statistics for a user"""
    from sqlalchemy import func
    from datetime import datetime, timedelta

    now = datetime.now(timezone.utc)
    # Rolling windows: the last 7 and 30 days ending now, independent of the
    # calendar week/month boundary.
    this_week_start_dt = now - timedelta(days=7)
    month_start_dt = now - timedelta(days=30)

    # Total / this week / this month in one pass: the three counts share the
    # same filter, so a single conditional aggregate replaces three round-trips.
    counts_result = await db.execute(
        select(
            func.count(WorkoutSession.id).label("total"),
            func.count().filter(
                func.coalesce(WorkoutSession.completed_at, WorkoutSession.started_at) >= this_week_start_dt
            ).label("week"),
            func.count().filter(
                func.coalesce(WorkoutSession.completed_at, WorkoutSession.started_at) >= month_start_dt
            ).label("month"),
        ).where(
            WorkoutSession.user_id == user_id,
            WorkoutSession.status == WorkoutSessionStatus.COMPLETED,
        )
    )
    counts = counts_result.one()
    total_workouts = counts.total or 0
    workouts_this_week = counts.week or 0
    workouts_this_month = counts.month or 0

    # Total volume (weight * reps * sets)
    volume_result = await db.execute(
        select(
            func.sum(WorkoutSet.weight_kg * WorkoutSet.reps).label("total_volume"),
            func.count(WorkoutSet.id).label("total_sets"),
        )
        .join(WorkoutSessionExercise, WorkoutSet.exercise_id == WorkoutSessionExercise.id)
        .join(WorkoutSession, WorkoutSessionExercise.session_id == WorkoutSession.id)
        .where(
            WorkoutSession.user_id == user_id,
            WorkoutSession.status == WorkoutSessionStatus.COMPLETED,
            WorkoutSet.is_completed,
            WorkoutSet.weight_kg.isnot(None),
            WORKING_SET_FILTER,
        )
    )
    volume_data = volume_result.first()
    total_volume_kg = volume_data.total_volume or 0
    total_sets = volume_data.total_sets or 0

    # The duration belongs to the session, not to the set: summing it next to
    # the sets counted it once per set, so a 45-minute session of 9 sets was
    # reported as 6 hours and 45 minutes of training. It is summed on its own
    # query, one row per session, over the durations the server measured.
    duration_result = await db.execute(
        select(
            func.coalesce(func.sum(WorkoutSession.duration_seconds), 0).label("total_duration"),
            func.count(WorkoutSession.id).label("measured_sessions"),
        ).where(
            WorkoutSession.user_id == user_id,
            WorkoutSession.status == WorkoutSessionStatus.COMPLETED,
            WorkoutSession.duration_seconds > 0,
            WorkoutSession.duration_seconds <= 86400,
        )
    )
    duration_data = duration_result.first()
    total_duration_seconds = duration_data.total_duration or 0
    measured_sessions = duration_data.measured_sessions or 0

    # Workouts by muscle group
    muscle_group_result = await db.execute(
        select(
            WorkoutSessionExercise.name,
            func.count(WorkoutSet.id).label("sets_count"),
            func.sum(WorkoutSet.weight_kg * WorkoutSet.reps).label("volume"),
        )
        .join(WorkoutSet, WorkoutSessionExercise.id == WorkoutSet.exercise_id)
        .join(WorkoutSession, WorkoutSessionExercise.session_id == WorkoutSession.id)
        .where(
            WorkoutSession.user_id == user_id,
            WorkoutSession.status == WorkoutSessionStatus.COMPLETED,
            WorkoutSet.is_completed,
            WorkoutSet.weight_kg.isnot(None),
            WORKING_SET_FILTER,
        )
        .group_by(WorkoutSessionExercise.name)
        .order_by(
            func.coalesce(func.sum(WorkoutSet.weight_kg * WorkoutSet.reps), 0).desc(),
            func.count(WorkoutSet.id).desc(),
            WorkoutSessionExercise.name.asc(),
        )
        .limit(10)
    )
    top_exercises = [
        {
            "name": row.name,
            "sets": row.sets_count,
            "volume_kg": float(row.volume or 0),
        }
        for row in muscle_group_result.all()
    ]

    # Personal records: all fields come from the single set with the best
    # estimated 1RM. Independent MAX(weight), MAX(reps) and MAX(date) could
    # stitch together a combination the user never performed.
    e1rm_expr = WorkoutSet.weight_kg * (1 + WorkoutSet.reps / 30.0)
    pr_subq = (
        select(
            WorkoutSessionExercise.name.label("name"),
            e1rm_expr.label("best_e1rm"),
            WorkoutSet.weight_kg.label("best_weight"),
            WorkoutSet.reps.label("best_reps"),
            WorkoutSession.completed_at.label("achieved_at"),
            func.row_number()
            .over(
                partition_by=WorkoutSessionExercise.name,
                order_by=(
                    e1rm_expr.desc(),
                    WorkoutSet.weight_kg.desc(),
                    WorkoutSet.reps.desc(),
                    WorkoutSession.completed_at.desc(),
                ),
            )
            .label("rn"),
        )
        .select_from(WorkoutSessionExercise)
        .join(WorkoutSet, WorkoutSet.exercise_id == WorkoutSessionExercise.id)
        .join(WorkoutSession, WorkoutSessionExercise.session_id == WorkoutSession.id)
        .where(
            WorkoutSession.user_id == user_id,
            WorkoutSession.status == WorkoutSessionStatus.COMPLETED,
            WorkoutSet.is_completed.is_(True),
            WorkoutSet.weight_kg.isnot(None),
            WorkoutSet.weight_kg > 0,
            WorkoutSet.reps.isnot(None),
            WORKING_SET_FILTER,
        )
        .subquery()
    )
    records_result = await db.execute(
        select(
            pr_subq.c.name,
            pr_subq.c.best_e1rm,
            pr_subq.c.best_weight,
            pr_subq.c.best_reps,
            pr_subq.c.achieved_at,
        )
        .where(pr_subq.c.rn == 1)
        .order_by(pr_subq.c.best_e1rm.desc())
        .limit(10)
    )
    personal_records = [
        {
            "name": row.name,
            "best_e1rm": round(float(row.best_e1rm or 0), 1),
            "best_weight_kg": float(row.best_weight or 0),
            "best_reps": int(row.best_reps or 0),
            "achieved_at": row.achieved_at.isoformat() if row.achieved_at else None,
        }
        for row in records_result.all()
    ]

    # Workout streak (consecutive ISO weeks with at least 1 completed workout)
    # No time window limit - streak can span years. We only need completed_at dates.
    streak_result = await db.execute(
        select(
            WorkoutSession.completed_at,
        )
        .where(
            WorkoutSession.user_id == user_id,
            WorkoutSession.status == WorkoutSessionStatus.COMPLETED,
            WorkoutSession.completed_at.isnot(None),
        )
    )
    active_week_starts = set()
    for row in streak_result.all():
        completed_utc = as_utc(row.completed_at)
        if completed_utc:
            # ISO week start = Monday of that week
            d = completed_utc.date()
            week_start = d - timedelta(days=d.weekday())
            active_week_starts.add(week_start)

    current_streak = 0
    today = now.date()
    this_week_start = today - timedelta(days=today.weekday())  # Monday of current week

    # If this week has no workout yet, check if last week had one to keep the streak alive
    anchor_week_start = this_week_start
    if this_week_start not in active_week_starts:
        last_week_start = this_week_start - timedelta(days=7)
        if last_week_start in active_week_starts:
            anchor_week_start = last_week_start
        else:
            # No workout this week or last week = streak is 0
            current_streak = 0

    # Count consecutive weeks backwards from anchor
    cursor = anchor_week_start
    while cursor in active_week_starts:
        current_streak += 1
        cursor -= timedelta(days=7)

    return {
        "total_workouts": total_workouts,
        "workouts_this_week": workouts_this_week,
        "workouts_this_month": workouts_this_month,
        "total_volume_kg": round(total_volume_kg, 1),
        "total_sets": total_sets,
        "total_duration_seconds": total_duration_seconds,
        "avg_workout_duration_seconds": round(total_duration_seconds / measured_sessions) if measured_sessions > 0 else 0,
        "current_streak_weeks": current_streak,
        "top_exercises": top_exercises,
        "personal_records": personal_records,
    }


# ===== Tonnage =====
# None means "no lower bound" for the `all` preset, which is bounded by the
# earliest session instead of a fixed number of days.
TONNAGE_PERIOD_DAYS = {"week": 7, "month": 30, "all": None}
# Day buckets stay readable for the 7/30 day presets; a multi-year "all time"
# range would otherwise produce thousands of unusable bars.
TONNAGE_BUCKET = {"week": "day", "month": "day", "all": "month"}
# A custom tonnage range is bounded like the nutrition range: a request for
# year 0001 to 9999 used to build millions of daily buckets in one worker.
MAX_TONNAGE_RANGE_DAYS = 366
MONTH_LABELS = ["янв", "фев", "мар", "апр", "мая", "июн", "июл", "авг", "сен", "окт", "ноя", "дек"]


def resolve_duration_seconds(started_at: Optional[datetime], completed_at: Optional[datetime]) -> int:
    """How long a session took, in seconds, never negative.

    `started_at` reaches the database from a client clock while `completed_at` is
    the server's, so a session opened with a local wall clock and closed in UTC
    comes back as an inverted interval - that is how a 177-minute workout was
    stored as -177 minutes and shown back to the user as such. Both stamps are
    normalised to UTC first, and the magnitude is taken, so a mismatched offset
    costs the verdict its sign but not its length. A missing stamp has no
    duration to report, so it reads as 0.
    """
    start = as_utc(started_at)
    end = as_utc(completed_at)
    if start is None or end is None:
        return 0
    seconds = abs(int((end - start).total_seconds()))
    return max(0, min(86400, seconds))


# ===== Session timing =====
# The length of a workout and the breaks inside it are measured twice: the
# client times them on its own clock, and the server can re-derive them from
# the completion stamps of the sets. The server's figures are the ones that go
# into the database, with the client's kept for the case the server cannot
# measure - a session that was worked out offline and reached the server as a
# replay of the offline queue.


def _ordered_session_exercises(session: WorkoutSession) -> List[WorkoutSessionExercise]:
    """The exercises of a session in the order they were performed."""
    return sorted(
        session.exercises or [],
        key=lambda exercise: (exercise.order or 0, exercise.id or 0),
    )


def _ordered_sets(exercise: WorkoutSessionExercise) -> List[WorkoutSet]:
    """The sets of an exercise in the order they were performed."""
    return sorted(
        exercise.sets or [],
        key=lambda workout_set: (workout_set.set_number or 0, workout_set.id or 0),
    )


def measured_rest_times(
    sets: Iterable[Tuple[Optional[int], Optional[datetime], Optional[int]]],
) -> List[Optional[int]]:
    """The measured rest of every set, in the order the sets were given.

    Each set is given as (exercise id, completion stamp, the rest the client
    measured), in the order the sets were performed.

    A break belongs to the set it was taken after: the rest between set N and
    set N+1 is the rest of set N, the one whose break ended when set N+1 was
    completed. That is what the client stores - it saves the elapsed timer onto
    the set that started it, the one that just finished its rest.

    The gap stops at every exercise change: the time between the last set of one
    exercise and the first set of the next is spent changing equipment, not
    resting, so the interval belongs to no set.

    A set without a completion stamp was not performed: it anchors nothing, and
    the gap behind it stays empty instead of being measured against the set
    before it.

    A break the server cannot confirm is left as the client measured it. A
    session worked out offline reaches the server as a replay, in which every
    set carries the same second; those stamps describe the replay and not the
    workout, so the break the client measured is the honest one.
    """
    rests: List[Optional[int]] = []
    previous_exercise: Optional[int] = None
    previous_stamp: Optional[datetime] = None
    for exercise_id, completed_at, measured in sets:
        stamp = as_utc(completed_at)
        if stamp is not None and previous_stamp is not None and previous_exercise == exercise_id:
            gap = int((stamp - previous_stamp).total_seconds())
            if gap < 0:
                # The stamps are out of order, so the gap means nothing.
                rest = None
            elif measured is not None and measured > gap:
                # The client measured a longer break than the stamps show,
                # which is what a replayed session looks like: its own
                # measurement is the honest one.
                rest = measured
            else:
                rest = gap
            # The gap between the previous set and this one is the rest of the
            # previous set: the break that ended when this set was completed.
            rests[-1] = rest
        # The current set's rest is not known yet - it depends on the next
        # set that gets completed.
        rests.append(None)
        previous_exercise = exercise_id
        previous_stamp = stamp
    return rests


def resolve_rest_times(session: WorkoutSession) -> List[WorkoutSet]:
    """Re-derive the measured rest of every set from the completion stamps.

    The rules are the ones `measured_rest_times` applies: a break belongs to
    the exercise it was taken in, a set that was not performed anchors nothing,
    and a break the server cannot confirm is left as the client measured it.
    """
    ordered: List[Tuple[WorkoutSessionExercise, WorkoutSet]] = [
        (exercise, workout_set)
        for exercise in _ordered_session_exercises(session)
        for workout_set in _ordered_sets(exercise)
    ]
    rests = measured_rest_times(
        (exercise.id, workout_set.completed_at, workout_set.rest_time_seconds)
        for exercise, workout_set in ordered
    )
    for (_, workout_set), rest in zip(ordered, rests):
        workout_set.rest_time_seconds = rest
    return [workout_set for _, workout_set in ordered]


def resolve_session_duration(session: WorkoutSession) -> Optional[int]:
    """The working time of a session in seconds, or None when it cannot be measured.

    The span runs from the first set that carries a completion stamp to the
    last one, so the setup before the first set and the cool-down after the
    last stay out of it: the figure is the time the sets themselves took. A
    session with fewer than two stamped sets has no span to measure and reads
    as None, which leaves the caller to fall back to the clock it has.
    """
    stamps = [
        stamp
        for stamp in (
            as_utc(workout_set.completed_at)
            for exercise in _ordered_session_exercises(session)
            for workout_set in _ordered_sets(exercise)
        )
        if stamp is not None
    ]
    if len(stamps) < 2:
        return None
    seconds = int((max(stamps) - min(stamps)).total_seconds())
    return max(0, min(86400, seconds))


MIN_TRUSTED_SET_SPAN_SECONDS = 60


def resolve_completed_duration(
    session: WorkoutSession,
    client_duration_seconds: Optional[int] = None,
    completed_at: Optional[datetime] = None,
) -> int:
    """The duration to store for a session that is being closed.

    The server measures the workout from the stamps of the sets that were
    performed: the span from the first one to the last is the working time,
    with the setup before the first set and the cool-down after the last kept
    out of it. The client timed the session on its own clock, and that timer
    counts the whole time the app was open - the server's figure is the one
    that describes the workout.

    A set span of a few seconds is not a workout: it is what a burst of
    checkmarks on two sets leaves behind while the session itself ran for
    minutes. Such a span is rejected in favour of the session clock, capped by
    the client's own measurement, so a two-minute session is no longer stored
    as one second.

    A session worked out offline is the exception: it reaches the server as a
    replay, created and stamped within the same second, so its stamps describe
    the replay and not the workout. The client measured that workout for real,
    and the two clocks disagreeing by that much is what gives the replay away.
    """
    audited = resolve_session_duration(session)
    wall_span = resolve_duration_seconds(session.started_at, completed_at)

    client_duration: Optional[int] = None
    if client_duration_seconds is not None:
        measured = max(0, min(86400, int(client_duration_seconds)))
        # A zero is not a measurement: it means the client could not time the
        # session, so it must not pull the fallback down to zero.
        if measured > 0:
            client_duration = measured

    if client_duration is not None and wall_span * 2 < client_duration:
        # Offline replay: the stamps describe the flush, not the workout.
        return client_duration

    if audited is not None and (
        audited >= MIN_TRUSTED_SET_SPAN_SECONDS
        or wall_span < 2 * MIN_TRUSTED_SET_SPAN_SECONDS
    ):
        return audited

    fallback = min(client_duration, wall_span) if client_duration is not None else wall_span
    return max(0, min(86400, max(audited or 0, fallback)))


def parse_iso_datetime(value: Optional[str]) -> Optional[datetime]:
    """Parse an ISO-8601 date or datetime, returning None for unusable input."""
    if not value:
        return None
    try:
        parsed = datetime.fromisoformat(str(value).strip().replace("Z", "+00:00"))
    except ValueError:
        return None
    # A bare YYYY-MM-DD parses as midnight naive; treat it as UTC so date
    # filters coming from the browser do not shift by the client offset.
    return as_utc(parsed)


def month_start(value: datetime) -> datetime:
    return value.replace(day=1, hour=0, minute=0, second=0, microsecond=0)


def resolve_tonnage_range(
    period: Optional[str] = None,
    start_date: Optional[str] = None,
    end_date: Optional[str] = None,
    now: Optional[datetime] = None,
) -> tuple[datetime, datetime]:
    """Resolve the effective [start, end] window for a tonnage query.

    Period presets are rolling windows ending at ``now``: "week" is the last
    7 days and "month" the last 30 days, so the summary never resets on Monday
    or on the first day of a month.

    An explicit range always wins over the `period` preset so the bottom sheet
    overrides can narrow or widen the window the inline tabs selected. When only
    one bound is explicit the other is filled in from the preset.
    """
    now = as_utc(now) or datetime.now(timezone.utc)
    explicit_start = parse_iso_datetime(start_date)
    explicit_end = parse_iso_datetime(end_date)

    if explicit_start and explicit_end:
        start, end = explicit_start, explicit_end
        if end <= start:
            end = start + timedelta(days=1)
        if (end - start).days > MAX_TONNAGE_RANGE_DAYS:
            end = start + timedelta(days=MAX_TONNAGE_RANGE_DAYS)
        return start, end

    if period == "month":
        preset_start = now - timedelta(days=TONNAGE_PERIOD_DAYS["month"])
    elif period == "all":
        preset_start = datetime(1970, 1, 1, tzinfo=timezone.utc)
    else:
        preset_start = now - timedelta(days=TONNAGE_PERIOD_DAYS["week"])

    if explicit_start:
        start = explicit_start
        end = explicit_end or now
    elif explicit_end:
        start = preset_start
        end = explicit_end
    else:
        start, end = preset_start, now

    if end <= start:
        end = start + timedelta(days=1)

    # Only explicit custom bounds need the cap: the "all" preset intentionally
    # starts at the epoch but uses monthly buckets, which stay small.
    if (explicit_start or explicit_end) and (end - start).days > MAX_TONNAGE_RANGE_DAYS:
        if explicit_start and not explicit_end:
            start = end - timedelta(days=MAX_TONNAGE_RANGE_DAYS)
        else:
            end = start + timedelta(days=MAX_TONNAGE_RANGE_DAYS)

    return start, end


def build_tonnage_buckets(start: datetime, end: datetime, granularity: str) -> List[dict]:
    """Build a dense, zero-filled bucket list covering [start, end]."""
    buckets: List[dict] = []
    if granularity == "month":
        year, month = start.year, start.month
        last_year, last_month = end.year, end.month
        while (year, month) <= (last_year, last_month):
            cursor = datetime(year, month, 1, tzinfo=timezone.utc)
            buckets.append(
                {
                    "key": cursor.strftime("%Y-%m"),
                    "label": f"{MONTH_LABELS[month - 1]} {year}",
                    "start": cursor,
                    "tonnage_kg": 0.0,
                    "sets_count": 0,
                    "workouts": 0,
                }
            )
            month += 1
            if month > 12:
                month = 1
                year += 1
        return buckets

    cursor = start.replace(hour=0, minute=0, second=0, microsecond=0)
    last = end.replace(hour=0, minute=0, second=0, microsecond=0)
    while cursor <= last:
        buckets.append(
            {
                "key": cursor.strftime("%Y-%m-%d"),
                "label": f"{cursor.day} {MONTH_LABELS[cursor.month - 1]}",
                "start": cursor,
                "tonnage_kg": 0.0,
                "sets_count": 0,
                "workouts": 0,
            }
        )
        cursor += timedelta(days=1)
    return buckets


async def get_filtered_tonnage(
    db: AsyncSession,
    user_id: int,
    period: Optional[str] = "week",
    start_date: Optional[str] = None,
    end_date: Optional[str] = None,
    muscle_group: Optional[str] = None,
    exercise_name: Optional[str] = None,
    template_id: Optional[int] = None,
    now: Optional[datetime] = None,
) -> dict:
    """Aggregate exact tonnage (weight_kg * reps) over completed sets.

    Supports the inline rolling period presets as well as the bottom sheet
    filters (date range, muscle group, exercise, template). The comparison
    window is the immediately preceding span of equal length, so the UI can
    show a delta. The response also carries a per-muscle-group breakdown and
    the two most recent matching workouts for the summary comparison card.

    All figures (totals, series, breakdown, recent workouts and the muscle
    filter) are derived from the same per-exercise rows and the same resolved
    muscle group, so a muscle-group filter can never disagree with breakdown.
    """
    start, end = resolve_tonnage_range(period, start_date, end_date, now=now)
    unbounded = (period or "week") == "all" and not start_date and not end_date

    needle = ""
    if exercise_name:
        needle = exercise_name.strip().replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")

    breakdown_query = (
        select(
            WorkoutSession.id.label("session_id"),
            WorkoutSession.name.label("session_name"),
            WorkoutSession.completed_at.label("completed_at"),
            WorkoutSession.started_at.label("started_at"),
            WorkoutSession.duration_seconds.label("duration_seconds"),
            WorkoutSessionExercise.name.label("exercise_name"),
            WorkoutSessionExercise.catalog_id.label("catalog_id"),
            WorkoutSessionExercise.muscle_targets_json.label("muscle_targets_json"),
            func.coalesce(func.sum(WorkoutSet.weight_kg * WorkoutSet.reps), 0).label("tonnage"),
            func.count(WorkoutSet.id).label("sets_count"),
        )
        .select_from(WorkoutSession)
        .join(WorkoutSessionExercise, WorkoutSessionExercise.session_id == WorkoutSession.id)
        .join(WorkoutSet, WorkoutSet.exercise_id == WorkoutSessionExercise.id)
        .where(
            WorkoutSession.user_id == user_id,
            WorkoutSession.status == WorkoutSessionStatus.COMPLETED,
            WorkoutSet.is_completed.is_(True),
            WorkoutSet.weight_kg.isnot(None),
            WorkoutSet.reps.isnot(None),
            WORKING_SET_FILTER,
        )
        .group_by(
            WorkoutSession.id,
            WorkoutSession.name,
            WorkoutSession.completed_at,
            WorkoutSession.started_at,
            WorkoutSession.duration_seconds,
            WorkoutSessionExercise.id,
            WorkoutSessionExercise.name,
            WorkoutSessionExercise.catalog_id,
            WorkoutSessionExercise.muscle_targets_json,
        )
    )
    if exercise_name:
        breakdown_query = breakdown_query.where(WorkoutSessionExercise.name.ilike(f"%{needle}%"))
    if template_id:
        breakdown_query = breakdown_query.where(WorkoutSession.template_id == template_id)

    catalog_result = await db.execute(
        select(
            ExerciseCatalog.id,
            ExerciseCatalog.name,
            ExerciseCatalog.muscle_group,
            ExerciseCatalog.user_id,
        )
        .where(or_(ExerciseCatalog.user_id.is_(None), ExerciseCatalog.user_id == user_id))
    )
    catalog_groups: Dict[str, str] = {}
    catalog_by_id: Dict[int, str] = {}
    for row in catalog_result.all():
        if not row.name or not row.muscle_group:
            continue
        catalog_by_id[row.id] = row.muscle_group
        key = normalize_exercise_name(row.name)
        if row.user_id == user_id or key not in catalog_groups:
            catalog_groups[key] = row.muscle_group

    def resolve_group(row) -> str:
        snapshot = parse_targets_snapshot(row.muscle_targets_json)
        if snapshot:
            primary = next(
                (target for target in snapshot if target.get("role") == "primary"),
                snapshot[0],
            )
            group = primary.get("muscle_group")
            if group in MUSCLE_GROUPS:
                return group
        if row.catalog_id is not None and row.catalog_id in catalog_by_id:
            group = catalog_by_id[row.catalog_id]
            if group in MUSCLE_GROUPS:
                return group
        group = catalog_groups.get(normalize_exercise_name(row.exercise_name))
        if group in MUSCLE_GROUPS:
            return group
        return "other"

    def group_label(key: str) -> str:
        if key == "other":
            return "Другое"
        return MUSCLE_GROUPS.get(key, key)

    breakdown_result = await db.execute(breakdown_query)
    rows = breakdown_result.all()

    # `all` starts at the epoch so no data is missed; pull it back to the
    # earliest session so the chart does not open with decades of empty bars.
    if unbounded:
        stamps = []
        for row in rows:
            stamp = as_utc(row.completed_at) or as_utc(row.started_at)
            if stamp is not None:
                stamps.append(stamp)
        start = month_start(min(stamps)) if stamps else month_start(end)

    window_seconds = max(1.0, (end - start).total_seconds())
    previous_start = start - timedelta(seconds=window_seconds)

    session_totals: Dict[int, dict] = {}
    group_current: Dict[str, dict] = {}
    group_previous: Dict[str, dict] = {}
    recent_sessions: Dict[int, dict] = {}

    for row in rows:
        stamp = as_utc(row.completed_at) or as_utc(row.started_at)
        if stamp is None:
            continue
        group = resolve_group(row)
        if muscle_group and group != muscle_group:
            continue
        tonnage = float(row.tonnage or 0)
        sets_count = int(row.sets_count or 0)
        in_current = start <= stamp <= end
        in_previous = previous_start <= stamp < start

        bucket_session = session_totals.get(row.session_id)
        if bucket_session is None:
            bucket_session = {
                "session_id": row.session_id,
                "name": row.session_name,
                "timestamp": stamp,
                "duration_seconds": int(row.duration_seconds or 0),
                "tonnage": 0.0,
                "sets_count": 0,
            }
            session_totals[row.session_id] = bucket_session
        bucket_session["tonnage"] += tonnage
        bucket_session["sets_count"] += sets_count

        if in_current or in_previous:
            bucket = group_current if in_current else group_previous
            acc = bucket.setdefault(group, {"tonnage": 0.0, "sets": 0})
            acc["tonnage"] += tonnage
            acc["sets"] += sets_count

        if not in_current and not in_previous and (start_date or end_date):
            # Explicit date bounds also scope the latest-workout comparison;
            # the inline week/month tabs do not, so the previous-workout card
            # keeps working when the rolling window has no sessions yet.
            continue
        session = recent_sessions.get(row.session_id)
        if session is None:
            session = {
                "session_id": row.session_id,
                "name": row.session_name,
                "timestamp": stamp,
                "duration_seconds": int(row.duration_seconds or 0),
                "tonnage": 0.0,
                "sets_count": 0,
                "groups": {},
            }
            recent_sessions[row.session_id] = session
        session["tonnage"] += tonnage
        session["sets_count"] += sets_count
        session["groups"][group] = session["groups"].get(group, 0.0) + tonnage

    session_rows = list(session_totals.values())

    total_tonnage = 0.0
    total_sets = 0
    total_workouts = 0
    total_duration = 0
    previous_tonnage = 0.0
    previous_workouts = 0
    previous_duration = 0
    for entry in session_rows:
        stamp = entry["timestamp"]
        if previous_start <= stamp < start:
            previous_tonnage += entry["tonnage"]
            previous_duration += entry["duration_seconds"]
            previous_workouts += 1
        elif start <= stamp <= end:
            total_tonnage += entry["tonnage"]
            total_sets += entry["sets_count"]
            total_workouts += 1
            total_duration += entry["duration_seconds"]

    granularity = TONNAGE_BUCKET.get(period or "week", "day")
    buckets = build_tonnage_buckets(start, end, granularity)
    bucket_index = {bucket["key"]: bucket for bucket in buckets}

    def bucket_key_for(stamp: datetime, granularity_key: str) -> Optional[str]:
        if granularity_key == "month":
            return stamp.strftime("%Y-%m")
        return stamp.strftime("%Y-%m-%d")

    for entry in session_rows:
        if not (start <= entry["timestamp"] <= end):
            continue
        bucket = bucket_index.get(bucket_key_for(entry["timestamp"], granularity))
        if bucket is None:
            continue
        bucket["tonnage_kg"] += entry["tonnage"]
        bucket["sets_count"] += entry["sets_count"]
        bucket["workouts"] += 1

    for bucket in buckets:
        bucket["start"] = bucket["start"].isoformat()
        bucket["tonnage_kg"] = round(bucket["tonnage_kg"], 1)

    # ---- Per-muscle-group breakdown + latest workouts --------------------
    breakdown = []
    for group in set(group_current) | set(group_previous):
        cur = group_current.get(group, {"tonnage": 0.0, "sets": 0})
        prev = group_previous.get(group, {"tonnage": 0.0, "sets": 0})
        breakdown.append(
            {
                "key": group,
                "label": group_label(group),
                "tonnage_kg": round(cur["tonnage"], 1),
                "previous_tonnage_kg": round(prev["tonnage"], 1),
                "sets_count": int(cur["sets"]),
                "share": round(cur["tonnage"] / total_tonnage, 3) if total_tonnage else 0.0,
            }
        )
    breakdown.sort(
        key=lambda item: (max(item["tonnage_kg"], item["previous_tonnage_kg"]), item["key"]),
        reverse=True,
    )

    recent_workouts = []
    ordered_sessions = sorted(
        recent_sessions.values(), key=lambda item: item["timestamp"], reverse=True
    )[:2]
    for session in ordered_sessions:
        groups = [
            {"key": group, "label": group_label(group), "tonnage_kg": round(value, 1)}
            for group, value in sorted(
                session["groups"].items(), key=lambda pair: pair[1], reverse=True
            )
        ]
        recent_workouts.append(
            {
                "session_id": session["session_id"],
                "name": session["name"],
                "timestamp": session["timestamp"].astimezone(timezone.utc).isoformat().replace("+00:00", "Z"),
                "tonnage_kg": round(session["tonnage"], 1),
                "sets_count": session["sets_count"],
                "duration_seconds": session["duration_seconds"],
                "groups": groups,
            }
        )

    delta_kg = total_tonnage - previous_tonnage
    has_previous = previous_tonnage > 0

    return {
        "period": period if period in TONNAGE_PERIOD_DAYS else "week",
        "range": {"start": start.isoformat(), "end": end.isoformat()},
        "total_tonnage_kg": round(total_tonnage, 1),
        "workouts_count": total_workouts,
        "sets_count": total_sets,
        "avg_tonnage_kg": round(total_tonnage / total_workouts, 1) if total_workouts else 0.0,
        "duration_seconds": int(total_duration),
        "avg_duration_seconds": int(total_duration // total_workouts) if total_workouts else 0,
        "previous_total_tonnage_kg": round(previous_tonnage, 1) if has_previous else None,
        "previous_workouts_count": previous_workouts,
        "previous_duration_seconds": int(previous_duration),
        "delta_kg": round(delta_kg, 1) if has_previous else None,
        "delta_percent": round((delta_kg / previous_tonnage) * 100, 1) if has_previous else None,
        "granularity": granularity,
        "series": buckets,
        "breakdown": breakdown,
        "recent_workouts": recent_workouts,
        "filters": {
            "start_date": start_date or None,
            "end_date": end_date or None,
            "muscle_group": muscle_group or None,
            "exercise_name": exercise_name or None,
            "template_id": template_id,
        },
    }


def _is_warmup_set(set_type: Optional[str]) -> bool:
    return (set_type or "normal").strip().lower() == "warmup"


# SQL predicate matching working (non-warmup) sets. NULL legacy rows are kept.
WORKING_SET_FILTER = or_(
    WorkoutSet.set_type.is_(None),
    func.lower(WorkoutSet.set_type) != "warmup",
)


CARDIO_EQUIPMENT = {
    "treadmill", "bike", "elliptical", "rower", "stair_climber",
    "jump_rope", "outdoor", "air_bike", "ski_erg", "skillmill",
}


def _is_cardio_exercise(exercise: Any) -> bool:
    ex_type = getattr(exercise, "exercise_type", None) or "weight_reps"
    if ex_type == "weight_reps":
        return False
    if ex_type == "duration_distance":
        return True
    return (getattr(exercise, "equipment", None) or "") in CARDIO_EQUIPMENT


def estimate_one_rep_max(weight_kg: Optional[float], reps: Optional[int]) -> float:
    """Epley formula: estimated 1RM from a single set."""
    if not weight_kg or not reps:
        return 0.0
    return weight_kg * (1 + reps / 30)


def _session_tonnage(exercises: List[WorkoutSessionExercise], only_completed: bool = True) -> float:
    total = 0.0
    for exercise in exercises or []:
        for workout_set in exercise.sets or []:
            if _is_warmup_set(getattr(workout_set, "set_type", None)):
                continue
            if only_completed and not workout_set.is_completed:
                continue
            total += (workout_set.weight_kg or 0) * (workout_set.reps or 0)
    return total


def _session_best_set(exercises: List[WorkoutSessionExercise]) -> Optional[dict]:
    best = None
    for exercise in exercises or []:
        for workout_set in exercise.sets or []:
            if _is_warmup_set(getattr(workout_set, "set_type", None)):
                continue
            if not workout_set.is_completed:
                continue
            if not workout_set.weight_kg or not workout_set.reps:
                continue
            if best is None or workout_set.weight_kg > best["weight_kg"]:
                best = {
                    "weight_kg": workout_set.weight_kg,
                    "reps": workout_set.reps,
                    "rpe": workout_set.rpe,
                }
    return best


def _format_clock(seconds: int) -> str:
    seconds = max(0, int(seconds or 0))
    hours, remainder = divmod(seconds, 3600)
    minutes, secs = divmod(remainder, 60)
    if hours:
        return f"{hours}:{minutes:02d}:{secs:02d}"
    return f"{minutes}:{secs:02d}"


def build_session_summary_text(detail: dict) -> str:
    """Rule-based workout summary used where no AI provider is configured.

    Mirrors what an LLM prompt would return for this payload, so the history
    view always has a readable narrative to show.
    """
    metrics = detail.get("metrics", {})
    delta = detail.get("delta", {})
    name = detail.get("name") or "Тренировка"
    tonnage = metrics.get("tonnage_kg", 0)
    sets_done = metrics.get("completed_sets", 0)
    sets_total = metrics.get("total_sets", 0)
    duration_min = metrics.get("duration_min", 0)
    cardio_seconds = metrics.get("cardio_duration_seconds", 0) or 0
    cardio_distance_m = metrics.get("cardio_distance_m", 0) or 0

    if tonnage <= 0 and sets_done == 0:
        return f"«{name}»: выполненных подходов нет."

    if tonnage <= 0 and cardio_seconds > 0:
        cardio_parts = [f"«{name}»: кардио {_format_clock(cardio_seconds)}"]
        if cardio_distance_m > 0:
            cardio_parts.append(f"{round(cardio_distance_m / 1000, 2)} км")
        cardio_parts.append(f"{sets_done} из {sets_total} подходов")
        if duration_min:
            cardio_parts.append(f"время {round(duration_min)} мин")
        return ", ".join(cardio_parts) + "."

    parts = [f"«{name}»: {sets_done} из {sets_total} подходов, тоннаж {round(tonnage)} кг"]

    top = detail.get("top_exercise")
    if top:
        parts.append(f"основная работа — {top['name']} ({round(top['tonnage_kg'])} кг)")

    best = detail.get("best_set")
    if best:
        parts.append(f"лучший подход {best['weight_kg']}×{best['reps']}")

    if duration_min:
        parts.append(f"время {round(duration_min)} мин")

    # A mixed session keeps its strength narrative but still reports the cardio
    # block, instead of hiding it because the tonnage is non-zero.
    if cardio_seconds > 0:
        cardio_text = f"кардио {_format_clock(cardio_seconds)}"
        if cardio_distance_m > 0:
            cardio_text += f" / {round(cardio_distance_m / 1000, 2)} км"
        parts.append(cardio_text)

    delta_percent = delta.get("percent")
    if delta_percent is not None:
        direction = "выше" if delta_percent >= 0 else "ниже"
        parts.append(
            f"тоннаж на {abs(delta_percent)}% {direction} прошлой тренировки этого типа"
        )

    completion = metrics.get("completion_percent", 0)
    if completion < 100:
        parts.append(f"выполнено {completion}% плана")

    return ", ".join(parts) + "."


async def get_workout_session_detail(
    db: AsyncSession,
    user_id: int,
    session_id: int,
) -> Optional[dict]:
    """Detailed history payload for a single workout session.

    Includes summary metrics, the tonnage delta against the previous session,
    a generated summary, and per-exercise tonnage / estimated-1RM trend lines
    built from the most recent completed sessions.
    """
    session = await get_workout_session(db, session_id, user_id)
    if not session:
        return None

    # The breaks are re-derived from the completion stamps for the payload, so
    # a session closed before the stamps were the source of truth shows the
    # break each exercise really took. The session is not committed here, so
    # this only corrects what is on screen.
    resolve_rest_times(session)

    exercises = sorted(session.exercises or [], key=lambda ex: (ex.order or 0, ex.id))
    session_muscle_load = await build_session_muscle_load(db, user_id, exercises)
    metrics = {"tonnage_kg": 0.0, "total_sets": 0, "completed_sets": 0, "exercises_count": len(exercises)}
    cardio_duration_seconds = 0
    cardio_distance_m = 0.0
    cardio_exercises_count = 0
    for exercise in exercises:
        # duration_only holds (planks) are not cardio: count cardio only for
        # actual cardio movements so a strength session with a plank is not
        # reported as "кардио 1:00".
        if _is_cardio_exercise(exercise):
            cardio_exercises_count += 1
        for workout_set in exercise.sets or []:
            if _is_warmup_set(getattr(workout_set, "set_type", None)):
                continue
            metrics["total_sets"] += 1
            if not workout_set.is_completed:
                continue
            metrics["completed_sets"] += 1
            metrics["tonnage_kg"] += (workout_set.weight_kg or 0) * (workout_set.reps or 0)
            cardio_duration_seconds += workout_set.duration_seconds or 0
            cardio_distance_m += workout_set.distance_m or 0.0
    metrics["completion_percent"] = (
        round((metrics["completed_sets"] / metrics["total_sets"]) * 100) if metrics["total_sets"] else 0
    )
    metrics["tonnage_kg"] = round(metrics["tonnage_kg"], 1)
    metrics["cardio_duration_seconds"] = cardio_duration_seconds
    metrics["cardio_distance_m"] = round(cardio_distance_m, 1)
    metrics["cardio_exercises_count"] = cardio_exercises_count
    # A session closed before durations were normalised can still hold a negative
    # value, and the history card prints this figure as it is.
    duration_seconds = abs(session.duration_seconds or 0)
    metrics["duration_seconds"] = duration_seconds
    metrics["duration_min"] = round(duration_seconds / 60, 1) if duration_seconds else 0

    completed_sessions_result = await db.execute(
        select(
            WorkoutSession.id,
            WorkoutSession.name,
            WorkoutSession.template_id,
            WorkoutSession.started_at,
            WorkoutSession.completed_at,
        )
        .where(
            WorkoutSession.user_id == user_id,
            WorkoutSession.status == WorkoutSessionStatus.COMPLETED,
        )
        .order_by(WorkoutSession.started_at.desc())
        .limit(20)
    )
    history_rows = [
        {
            "id": row.id,
            "name": row.name,
            "template_id": row.template_id,
            "timestamp": as_utc(row.completed_at) or as_utc(row.started_at),
        }
        for row in completed_sessions_result.all()
    ]
    history_ids = [row["id"] for row in history_rows]

    # The trend window is the N most recent sessions, so opening an old session
    # would otherwise leave its own point out of its trend lines.
    if session.id not in history_ids:
        own_timestamp = as_utc(session.completed_at) or as_utc(session.started_at)
        history_rows.append({
            "id": session.id,
            "name": session.name,
            "template_id": session.template_id,
            "timestamp": own_timestamp,
        })
        history_ids.append(session.id)

    # One query for every exercise/set of the recent sessions, then group in
    # Python: cheaper and more predictable than a query per exercise.
    per_session: dict[int, Dict[str, dict]] = {}
    if history_ids:
        trend_result = await db.execute(
            select(
                WorkoutSessionExercise.session_id.label("session_id"),
                WorkoutSessionExercise.name.label("name"),
                func.coalesce(func.sum(WorkoutSet.weight_kg * WorkoutSet.reps), 0).label("tonnage"),
                func.max(WorkoutSet.weight_kg * (1 + WorkoutSet.reps / 30.0)).label("e1rm"),
                func.max(WorkoutSet.weight_kg).label("max_weight"),
            )
            .select_from(WorkoutSessionExercise)
            .join(WorkoutSet, WorkoutSet.exercise_id == WorkoutSessionExercise.id)
            .where(
                WorkoutSessionExercise.session_id.in_(history_ids),
                WorkoutSet.is_completed.is_(True),
                WorkoutSet.weight_kg.isnot(None),
                WorkoutSet.reps.isnot(None),
                WORKING_SET_FILTER,
            )
            .group_by(WorkoutSessionExercise.session_id, WorkoutSessionExercise.name)
        )
        for trend_row in trend_result.all():
            trend_key = (trend_row.name or "").strip().lower()
            if not trend_key:
                continue
            per_session.setdefault(trend_row.session_id, {})[trend_key] = {
                "tonnage_kg": float(trend_row.tonnage or 0),
                "e1rm": float(trend_row.e1rm or 0),
                "max_weight": float(trend_row.max_weight or 0),
            }

    history_chronological: List[dict] = sorted(
        (entry for entry in history_rows if entry["timestamp"] is not None),
        key=lambda entry: entry["timestamp"],
    )

    def session_metrics_for(session_id_value: int) -> dict:
        """Tonnage, sets count and session name for one history entry."""
        for entry in history_chronological:
            if entry["id"] == session_id_value:
                entries = per_session.get(session_id_value, {})
                return {
                    "name": entry["name"],
                    "timestamp": entry["timestamp"],
                    "tonnage_kg": round(sum(item["tonnage_kg"] for item in entries.values()), 1),
                }
        return {"name": None, "timestamp": None, "tonnage_kg": 0.0}

    current_tonnage = metrics["tonnage_kg"]

    # The fair comparison is the previous session of the *same type*: the latest
    # one that finished before this session and shares its template, or - for a
    # free-form session with no template - its normalised name. Comparing every
    # session with whatever happened to come before it made "legs" always beat
    # "back" simply because the user alternates the two.
    current_template_id = session.template_id
    current_name_key = (session.name or "").strip().lower()
    current_index = next(
        (index for index, entry in enumerate(history_chronological) if entry["id"] == session.id),
        len(history_chronological),
    )

    previous_entry: Optional[dict] = None
    for entry in reversed(history_chronological[:current_index]):
        if current_template_id is not None:
            same_type = entry.get("template_id") == current_template_id
        else:
            # A free-form session has no template to match, so its name is the
            # only available type marker. It must also be free-form: a
            # template-based session that happens to share the generic name
            # "Свободная тренировка" is a different kind of workout.
            same_type = entry.get("template_id") is None and bool(current_name_key) and (
                (entry.get("name") or "").strip().lower() == current_name_key
            )
        if same_type:
            previous_entry = entry
            break

    previous_tonnage = None
    delta_percent = None
    if previous_entry:
        previous_tonnage = session_metrics_for(previous_entry["id"])["tonnage_kg"]
        if previous_tonnage > 0:
            delta_percent = round(((current_tonnage - previous_tonnage) / previous_tonnage) * 100, 1)

    exercise_details: List[dict] = []
    for exercise in exercises:
        exercise_key = (exercise.name or "").strip().lower()
        tonnage = 0.0
        completed = 0
        total = 0
        best_e1rm = 0.0
        working_weight = 0.0
        working_weight_reps = 0
        volume_reps = 0
        cardio_duration = 0
        cardio_distance = 0.0
        for workout_set in exercise.sets or []:
            if _is_warmup_set(getattr(workout_set, "set_type", None)):
                continue
            total += 1
            if not workout_set.is_completed:
                continue
            completed += 1
            tonnage += (workout_set.weight_kg or 0) * (workout_set.reps or 0)
            volume_reps += workout_set.reps or 0
            cardio_duration += workout_set.duration_seconds or 0
            cardio_distance += workout_set.distance_m or 0.0
            best_e1rm = max(best_e1rm, estimate_one_rep_max(workout_set.weight_kg, workout_set.reps))
            set_weight = float(workout_set.weight_kg or 0)
            set_reps = int(workout_set.reps or 0)
            if set_weight > 0 and (
                set_weight > working_weight
                or (set_weight == working_weight and set_reps > working_weight_reps)
            ):
                working_weight = set_weight
                working_weight_reps = set_reps

        tonnage_series = []
        e1rm_series = []
        weight_series = []
        for history_entry in history_chronological:
            exercise_entry = per_session.get(history_entry["id"], {}).get(exercise_key)
            if not exercise_entry:
                continue
            ts = history_entry["timestamp"]
            ts_iso = ts.isoformat() if ts else None
            tonnage_series.append({"session_id": history_entry["id"], "value": round(exercise_entry["tonnage_kg"], 1), "timestamp": ts_iso})
            e1rm_series.append({"session_id": history_entry["id"], "value": round(exercise_entry["e1rm"], 1), "timestamp": ts_iso})
            if float(exercise_entry.get("max_weight") or 0) > 0:
                weight_series.append({"session_id": history_entry["id"], "value": round(exercise_entry["max_weight"], 1), "timestamp": ts_iso})

        target_info = session_muscle_load["exercise_targets"].get(exercise.id) or {}
        exercise_details.append(
            {
                "id": exercise.id,
                "name": exercise.name,
                "catalog_id": exercise.catalog_id,
                "muscle_targets": target_info.get("targets", []),
                "muscle_mapping_source": target_info.get("mapping_source"),
                "notes": exercise.notes,
                "exercise_type": exercise.exercise_type or "weight_reps",
                "equipment": exercise.equipment,
                "rest_seconds": exercise.rest_seconds,
                "superset_group": exercise.superset_group,
                "substituted_for_id": exercise.substituted_for_id,
                "substituted_by_id": next(
                    (
                        other.id
                        for other in exercises
                        if other.substituted_for_id == exercise.id
                    ),
                    None,
                ),
                "total_sets": total,
                "completed_sets": completed,
                "reps": volume_reps,
                "tonnage_kg": round(tonnage, 1),
                "best_e1rm": round(best_e1rm, 1),
                "working_weight_kg": round(working_weight, 1),
                "working_weight_reps": working_weight_reps,
                "cardio_duration_seconds": cardio_duration,
                "cardio_distance_m": round(cardio_distance, 1),
                "best_set": _session_best_set([exercise]),
                "sets": [
                    {
                        "set_number": workout_set.set_number,
                        "weight_kg": workout_set.weight_kg,
                        "reps": workout_set.reps,
                        "rpe": workout_set.rpe,
                        "set_type": workout_set.set_type,
                        "is_completed": workout_set.is_completed,
                        "rest_seconds": workout_set.rest_seconds,
                        "rest_time_seconds": workout_set.rest_time_seconds,
                        "duration_seconds": workout_set.duration_seconds,
                        "distance_m": workout_set.distance_m,
                        "incline_percent": workout_set.incline_percent,
                        "resistance_level": workout_set.resistance_level,
                        "calories": workout_set.calories,
                        "avg_heart_rate": workout_set.avg_heart_rate,
                    }
                    for workout_set in sorted(exercise.sets or [], key=lambda s: s.set_number)
                ],
                "tonnage_series": tonnage_series,
                "e1rm_series": e1rm_series,
                "weight_series": weight_series,
            }
        )

    top_exercise: Optional[dict] = None
    if exercise_details:
        top_exercise = max(exercise_details, key=lambda item: float(item["tonnage_kg"]))

    started_at_utc = as_utc(session.started_at)
    completed_at_utc = as_utc(session.completed_at)

    detail = {
        "id": session.id,
        "name": session.name,
        "status": session.status.value if hasattr(session.status, "value") else session.status,
        "template_id": session.template_id,
        "notes": session.notes,
        "started_at": started_at_utc.isoformat() if started_at_utc else None,
        "completed_at": completed_at_utc.isoformat() if completed_at_utc else None,
        "metrics": metrics,
        "delta": {
            "previous_session_id": previous_entry["id"] if previous_entry else None,
            "previous_session_name": previous_entry["name"] if previous_entry else None,
            "previous_tonnage_kg": previous_tonnage,
            "tonnage_kg": round(current_tonnage - previous_tonnage, 1) if previous_tonnage is not None else None,
            "percent": delta_percent,
        },
        "best_set": _session_best_set(exercises),
        "top_exercise": top_exercise,
        "muscle_load": {
            "groups": session_muscle_load["groups"],
            "regions": session_muscle_load["regions"],
            "mapped_sets": session_muscle_load["mapped_sets"],
            "unmapped_sets": session_muscle_load["unmapped_sets"],
            "unmapped_exercises": session_muscle_load["unmapped_exercises"],
        },
        "exercises": exercise_details,
    }
    detail["summary"] = build_session_summary_text(detail)
    return detail


def _exercise_matches_history_identity(
    exercise: WorkoutSessionExercise,
    target_name: str,
    catalog_id: Optional[int],
) -> bool:
    """Strict identity match: catalog_id wins, legacy NULL rows fall back to name.

    Two different catalog exercises that happen to share a name (or muscle
    group) must never exchange history, weights or records.
    """
    if catalog_id is not None and exercise.catalog_id is not None:
        return exercise.catalog_id == catalog_id
    return (exercise.name or "").strip().lower() == target_name


async def get_last_exercise_sets(
    db: AsyncSession,
    user_id: int,
    exercise_name: str,
    catalog_id: Optional[int] = None,
) -> Optional[List[WorkoutSet]]:
    """Get sets of the last completed workout session containing the given exercise."""
    target = (exercise_name or "").strip().lower()
    if catalog_id is not None:
        identity_filter = or_(
            WorkoutSessionExercise.catalog_id == catalog_id,
            and_(
                WorkoutSessionExercise.catalog_id.is_(None),
                func.lower(func.trim(WorkoutSessionExercise.name)) == target,
            ),
        )
    else:
        identity_filter = WorkoutSessionExercise.name.ilike((exercise_name or "").strip())

    matching_session_ids = (
        select(WorkoutSession.id)
        .join(WorkoutSessionExercise, WorkoutSessionExercise.session_id == WorkoutSession.id)
        .where(
            WorkoutSession.user_id == user_id,
            WorkoutSession.status == WorkoutSessionStatus.COMPLETED,
            identity_filter,
        )
    )

    # One statement (plus the eager-load queries) instead of one query per
    # session: load every candidate session up front, newest first.
    result = await db.execute(
        select(WorkoutSession)
        .where(WorkoutSession.id.in_(matching_session_ids))
        .options(selectinload(WorkoutSession.exercises).selectinload(WorkoutSessionExercise.sets))
        .order_by(WorkoutSession.started_at.desc())
    )
    sessions = result.scalars().all()

    if not sessions:
        return []

    def matching_exercises(session: WorkoutSession):
        return [
            ex
            for ex in session.exercises
            if _exercise_matches_history_identity(ex, target, catalog_id)
        ]

    def working_sets(sets):
        # Only performed working sets are history to prefill from: a planned
        # but unchecked weight or a warmup set must not become next session's
        # working target.
        usable = [
            s for s in sets
            if s.is_completed and not _is_warmup_set(getattr(s, "set_type", None))
        ]
        if any(
            (s.weight_kg is not None and s.weight_kg > 0)
            or (s.duration_seconds is not None and s.duration_seconds > 0)
            or (s.distance_m is not None and s.distance_m > 0)
            for s in usable
        ):
            return sorted(usable, key=lambda s: s.set_number)
        return []

    # Last session (started_at desc) that has any completed working set.
    for session in sessions:
        for ex in matching_exercises(session):
            usable = working_sets(ex.sets or [])
            if usable:
                return usable

    return []



async def get_exercise_progress(
    db: AsyncSession,
    user_id: int,
    exercise_name: str,
    limit_sessions: int = 20,
    catalog_id: Optional[int] = None,
) -> Optional[dict]:
    """Get comprehensive progress data for a specific exercise.

    Returns 1RM trend, volume trend, best sets, weekly volume, and progression alerts.
    Exercises are matched strictly by catalog id, falling back to a normalized
    name only for legacy rows that predate catalog links.
    """
    target = (exercise_name or "").strip().lower()
    if catalog_id is not None:
        identity_filter = or_(
            WorkoutSessionExercise.catalog_id == catalog_id,
            and_(
                WorkoutSessionExercise.catalog_id.is_(None),
                func.lower(func.trim(WorkoutSessionExercise.name)) == target,
            ),
        )
    else:
        identity_filter = WorkoutSessionExercise.name.ilike((exercise_name or "").strip())

    # Get all completed sessions with this exercise, ordered chronologically
    sessions_result = await db.execute(
        select(WorkoutSession)
        .join(WorkoutSessionExercise, WorkoutSessionExercise.session_id == WorkoutSession.id)
        .where(
            WorkoutSession.user_id == user_id,
            WorkoutSession.status == WorkoutSessionStatus.COMPLETED,
            identity_filter,
        )
        .options(selectinload(WorkoutSession.exercises).selectinload(WorkoutSessionExercise.sets))
        .order_by(WorkoutSession.started_at.asc())
        .distinct()
    )
    sessions = sessions_result.scalars().all()

    if not sessions:
        return None

    # Build progress data points
    e1rm_points = []
    weight_points = []
    volume_points = []
    best_sets = []
    weekly_volume = {}  # iso_week_key -> volume_kg

    for session in sessions:
        session_date = session.started_at
        if not session_date:
            continue

        # Find every occurrence of the exercise in this session (a replaced or
        # repeated exercise can appear twice); aggregate their sets instead of
        # losing the second one.
        matching = [
            ex for ex in session.exercises
            if _exercise_matches_history_identity(ex, target, catalog_id)
        ]
        if not matching:
            continue

        completed_sets = [
            s for ex in matching for s in (ex.sets or [])
            if s.is_completed
            and not _is_warmup_set(getattr(s, "set_type", None))
            and s.weight_kg and s.weight_kg > 0 and s.reps
        ]
        if not completed_sets:
            # Bodyweight or no weighted sets
            continue

        # Calculate 1RM for each set, take the best
        session_best_e1rm = 0
        session_best_weight = 0
        session_best_reps = 0
        session_best_rpe = None
        session_max_weight = 0
        session_max_weight_reps = 0
        session_volume = 0

        for s in completed_sets:
            e1rm = estimate_one_rep_max(s.weight_kg, s.reps)
            if e1rm > session_best_e1rm:
                session_best_e1rm = e1rm
                session_best_weight = s.weight_kg
                session_best_reps = s.reps
                session_best_rpe = s.rpe
            if s.weight_kg > session_max_weight or (
                s.weight_kg == session_max_weight and (s.reps or 0) > session_max_weight_reps
            ):
                session_max_weight = s.weight_kg
                session_max_weight_reps = s.reps or 0
            session_volume += s.weight_kg * s.reps

        # Add to trend points (with session date)
        ts_iso = session_date.isoformat() if session_date else None
        e1rm_points.append({
            "session_id": session.id,
            "value": round(session_best_e1rm, 1),
            "timestamp": ts_iso,
            "date": session_date.strftime("%d.%m"),
        })
        weight_points.append({
            "session_id": session.id,
            "value": round(session_max_weight, 1),
            "reps": session_max_weight_reps,
            "timestamp": ts_iso,
            "date": session_date.strftime("%d.%m"),
        })
        volume_points.append({
            "session_id": session.id,
            "value": round(session_volume, 1),
            "timestamp": ts_iso,
            "date": session_date.strftime("%d.%m"),
        })

        # Track best sets overall
        best_sets.append({
            "session_id": session.id,
            "weight_kg": session_best_weight,
            "reps": session_best_reps,
            "e1rm": round(session_best_e1rm, 1),
            "rpe": session_best_rpe,
            "date": session_date.strftime("%d.%m.%Y"),
        })

        # Weekly volume aggregation
        if session_date:
            iso_year, iso_week, _ = session_date.isocalendar()
            week_key = f"{iso_year}-W{iso_week:02d}"
            weekly_volume[week_key] = weekly_volume.get(week_key, 0) + session_volume

    # Sort best sets by e1rm descending
    best_sets.sort(key=lambda x: x["e1rm"], reverse=True)
    top_best_sets = best_sets[:5]

    # Weekly volume array for chart
    weekly_volume_series = [
        {"week": week, "volume_kg": round(vol, 1)}
        for week, vol in sorted(weekly_volume.items())
    ]

    # Progression alert: compare last two sessions
    progression_alert = None
    if len(e1rm_points) >= 2:
        last = e1rm_points[-1]
        prev = e1rm_points[-2]
        if last["value"] > 0 and prev["value"] > 0:
            delta = last["value"] - prev["value"]
            delta_pct = (delta / prev["value"]) * 100
            if delta > 0:
                progression_alert = {
                    "type": "progress",
                    "message": f"1RM вырос на {delta:.1f} кг (+{delta_pct:.0f}%) с прошлой тренировки",
                    "last_e1rm": last["value"],
                    "prev_e1rm": prev["value"],
                }
            elif delta < 0:
                progression_alert = {
                    "type": "regress",
                    "message": f"1RM снизился на {abs(delta):.1f} кг ({delta_pct:.0f}%) с прошлой тренировки",
                    "last_e1rm": last["value"],
                    "prev_e1rm": prev["value"],
                }

    # The active workout screen computes recommendations deterministically from
    # the full history (recommendation.js). The old +2.5 kg heuristic ignored
    # plateaus, RPE and exercise identity, so it is no longer emitted here.
    suggested_next = None

    return {
        "exercise_name": exercise_name,
        "total_sessions": len(sessions),
        "sessions_with_weight": len(e1rm_points),
        "e1rm_series": e1rm_points[-limit_sessions:],
        "weight_series": weight_points[-limit_sessions:],
        "volume_series": volume_points[-limit_sessions:],
        "best_sets": top_best_sets,
        "weekly_volume": weekly_volume_series,
        "current_1rm": round(e1rm_points[-1]["value"], 1) if e1rm_points else 0,
        "current_weight": round(weight_points[-1]["value"], 1) if weight_points else 0,
        "current_weight_reps": weight_points[-1]["reps"] if weight_points else 0,
        "progression_alert": progression_alert,
        "suggested_next": suggested_next,
    }


