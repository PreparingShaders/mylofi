import logging
from datetime import datetime, timezone

from app.api.deps import get_current_user
from app.db.session import get_db
from app.models import User
from app.schemas import (
    AiPersona,
    AnthropometricsResponse,
    AnthropometricsUpdate,
    UsageResponse,
    UserMe,
    UserUpdate,
)
from app.services.limits import (
    build_usage_snapshot,
    count_workout_templates,
    is_premium_active,
)
from app.services.nutrition import (
    utcnow,
)
from app.services.nutrition_targets import (
    calculate_macro_targets,
    normalize_activity_level,
    normalize_goal,
)
from fastapi import (
    APIRouter,
    Depends,
    HTTPException,
    status,
)
from sqlalchemy.ext.asyncio import AsyncSession

router = APIRouter()
logger = logging.getLogger(__name__)

def _user_me(user: User) -> UserMe:
    """Serialize a user with the tier resolved through the expiry check."""
    payload = UserMe.model_validate(user)
    payload.is_premium = is_premium_active(user)
    return payload

# ===== User Routes =====
@router.get("/users/me", response_model=UserMe)
async def get_current_user_info(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Get current user profile"""
    await db.refresh(current_user)
    return _user_me(current_user)


@router.patch("/users/me", response_model=UserMe)
async def update_current_user(
    user_data: UserUpdate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Update current user profile"""
    update_data = user_data.model_dump(exclude_unset=True)

    if "push_subscription" in update_data:
        current_user.push_subscription = update_data.pop("push_subscription")

    # The persona is validated as an enum, so it arrives as a member: store the
    # plain key the column and the prompt builder both work with.
    persona = update_data.get("ai_persona")
    if isinstance(persona, AiPersona):
        update_data["ai_persona"] = persona.value

    # A persona switch to anything but "custom" retires the custom wording, so
    # switching back does not silently revive an instruction the user left behind.
    if (
        "ai_persona" in update_data
        and update_data["ai_persona"] != AiPersona.CUSTOM.value
    ):
        update_data["ai_persona_custom_text"] = None

    for field, value in update_data.items():
        setattr(current_user, field, value)

    current_user.updated_at = utcnow()
    await db.commit()
    await db.refresh(current_user)
    return _user_me(current_user)


@router.patch("/users/me/anthropometrics", response_model=AnthropometricsResponse)
async def update_anthropometrics(
    data: AnthropometricsUpdate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Store the anthropometrics and recalculate the target KBZhU and macros"""
    activity_level = normalize_activity_level(data.activity_level)
    goal = normalize_goal(data.goal.value)

    current_user.gender = data.gender.value
    current_user.age = data.age
    current_user.height_cm = data.height_cm
    current_user.weight_kg = data.weight_kg
    current_user.activity_level = activity_level
    current_user.goal = goal
    current_user.target_weight_kg = data.target_weight_kg
    current_user.updated_at = datetime.now(timezone.utc)

    targets = calculate_macro_targets(
        weight_kg=current_user.weight_kg,
        height_cm=current_user.height_cm,
        age=current_user.age,
        gender=current_user.gender,
        activity_level=activity_level,
        goal=goal,
    )

    # The schema validates the four formula inputs, so a None result would mean
    # the service contract broke rather than that the client sent bad data.
    if targets is None:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Не удалось рассчитать норму калорий: проверьте пол, возраст, рост и вес",
        )

    current_user.target_calories = targets.calories
    current_user.target_protein_g = targets.protein_g
    current_user.target_fat_g = targets.fat_g
    current_user.target_carbs_g = targets.carbs_g

    await db.commit()
    await db.refresh(current_user)

    return {
        "user": _user_me(current_user),
        "targets": {
            "bmr": targets.bmr,
            "tdee": targets.tdee,
            "calories": targets.calories,
            "protein_g": targets.protein_g,
            "fat_g": targets.fat_g,
            "carbs_g": targets.carbs_g,
        },
    }


@router.get("/users/me/usage", response_model=UsageResponse)
async def get_usage_info(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Get tiered usage counters and remaining quota for the current user"""
    template_count = await count_workout_templates(db, current_user.id)
    snapshot = build_usage_snapshot(current_user, template_count)
    # The snapshot may have rolled the daily counter over to the current UTC day.
    await db.commit()
    return snapshot
