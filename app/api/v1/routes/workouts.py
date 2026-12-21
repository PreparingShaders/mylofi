import logging

from app.api.deps import get_current_user
from app.db.session import get_db
from app.models import User
from app.schemas import (
    BuildWorkoutSessionRequest,
    ExerciseCatalogCreate,
    ExerciseCatalogResponse,
    ExerciseCatalogUpdate,
    WorkoutSessionResponse,
    WorkoutTemplateCreate,
    WorkoutTemplateResponse,
    WorkoutTemplateUpdate,
)
from app.services.exercise_data import EQUIPMENT
from app.services.muscle_map import registry_payload
from app.services.limits import (
    count_workout_templates,
)
from app.services.workout import (
    build_workout_session,
    create_exercise,
    create_workout_template,
    delete_exercise,
    delete_workout_template,
    get_active_workout_session,
    get_exercises,
    get_workout_template,
    get_workout_templates,
    update_exercise,
    update_workout_template,
)
from fastapi import (
    APIRouter,
    Depends,
    HTTPException,
    Query,
    status,
)
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

router = APIRouter()
logger = logging.getLogger(__name__)

# ===== Exercise Catalog Routes =====
@router.get("/workouts/exercises", response_model=list[ExerciseCatalogResponse])
async def list_exercises(
    muscle_group: str | None = Query(None, description="Filter by muscle group"),
    equipment: str | None = Query(None, description="Filter by equipment"),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Get exercises from the catalog (global + personal)"""
    return await get_exercises(
        db, muscle_group=muscle_group, equipment=equipment, user_id=current_user.id
    )


@router.get("/workouts/exercises/meta")
async def list_exercise_categories():
    """Categories reference (muscle groups + equipment + body map registry) for filters/UI"""
    payload = registry_payload()
    payload["equipment"] = EQUIPMENT
    return payload


@router.post(
    "/workouts/exercises",
    response_model=ExerciseCatalogResponse,
    status_code=status.HTTP_201_CREATED,
)
async def create_exercise_endpoint(
    exercise_data: ExerciseCatalogCreate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Create a personal exercise for the current user"""
    try:
        return await create_exercise(db, current_user.id, exercise_data)
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)
        ) from exc
    except IntegrityError as exc:
        # The per-user unique index on (user_id, name) rejected a duplicate.
        # A 400 with a readable message is the correct answer, not a 500.
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="У вас уже есть упражнение с таким названием",
        ) from exc


@router.put("/workouts/exercises/{exercise_id}", response_model=ExerciseCatalogResponse)
async def update_exercise_endpoint(
    exercise_id: int,
    exercise_data: ExerciseCatalogUpdate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Update a personal exercise"""
    try:
        exercise = await update_exercise(db, exercise_id, current_user.id, exercise_data)
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)
        ) from exc
    if not exercise:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Exercise not found"
        )
    return exercise


@router.delete("/workouts/exercises/{exercise_id}")
async def delete_exercise_endpoint(
    exercise_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Delete a personal exercise"""
    success = await delete_exercise(db, exercise_id, current_user.id)
    if not success:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Exercise not found"
        )
    return {"message": "Exercise deleted"}


@router.post(
    "/workouts/sessions/build",
    response_model=WorkoutSessionResponse,
    status_code=status.HTTP_201_CREATED,
)
async def build_workout_session_endpoint(
    session_data: BuildWorkoutSessionRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Build a workout session from exercises picked from the catalog"""
    active = await get_active_workout_session(db, current_user.id)
    if active:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="You already have an active workout session. Complete or cancel it first.",
        )
    try:
        session = await build_workout_session(db, current_user.id, session_data)
    except ValueError as e:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))
    return session


# ===== Workout Template Routes =====
@router.post(
    "/workouts/templates",
    response_model=WorkoutTemplateResponse,
    status_code=status.HTTP_201_CREATED,
)
async def create_workout_template_endpoint(
    template_data: WorkoutTemplateCreate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Create a new workout template.

    Templates are unlimited on every tier: they do not spend an AI call, so the
    product has no reason to gate them. The counter stays on the user row only
    because the admin panel shows it as an activity figure.
    """
    template_count = await count_workout_templates(db, current_user.id)
    try:
        template = await create_workout_template(db, current_user.id, template_data)
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)
        ) from exc
    current_user.created_workouts_count = template_count + 1
    await db.commit()
    return template


@router.get("/workouts/templates", response_model=list[WorkoutTemplateResponse])
async def get_workout_templates_endpoint(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Get all workout templates for current user"""
    templates = await get_workout_templates(db, current_user.id)
    return templates


@router.get("/workouts/templates/{template_id}", response_model=WorkoutTemplateResponse)
async def get_workout_template_endpoint(
    template_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Get a specific workout template"""
    template = await get_workout_template(db, template_id, current_user.id)
    if not template:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Template not found"
        )
    return template


@router.patch(
    "/workouts/templates/{template_id}", response_model=WorkoutTemplateResponse
)
async def update_workout_template_endpoint(
    template_id: int,
    template_data: WorkoutTemplateUpdate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Update a workout template"""
    try:
        template = await update_workout_template(
            db, template_id, current_user.id, template_data
        )
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)
        ) from exc
    if not template:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Template not found"
        )
    return template


@router.delete("/workouts/templates/{template_id}")
async def delete_workout_template_endpoint(
    template_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Delete a workout template"""
    success = await delete_workout_template(db, template_id, current_user.id)
    if not success:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Template not found"
        )
    return {"message": "Template deleted"}
