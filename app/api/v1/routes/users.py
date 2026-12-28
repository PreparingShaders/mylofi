import logging
from datetime import date, datetime, timedelta, timezone

from app.api.deps import get_current_user
from app.db.session import get_db
from app.models import User
from app.schemas import (
    AiAddressStyle,
    AiPersona,
    AiResponseLength,
    AnthropometricsResponse,
    AnthropometricsUpdate,
    MacroTargetsResponse,
    UsageResponse,
    UserMe,
    UserRole,
    UserUpdate,
)
from app.schemas.body_metrics import (
    WeightMeasurementCreate,
    WeightMeasurementResponse,
    WeightSeriesResponse,
)
from app.services.body_metrics import (
    build_weight_series,
    compute_weight_jump_flags,
    get_weight_points,
    record_weight,
    required_weight_points_for_window,
)
from app.services.limits import (
    build_usage_snapshot,
    count_workout_templates,
    is_premium_active,
)
from app.services.nutrition import (
    local_day_of,
    normalize_tz_offset,
    utcnow,
)
from app.services.telegram import is_placeholder_email
from app.services.nutrition_targets import (
    apply_formula_targets,
    calculate_macro_targets,
    normalize_activity_level,
    normalize_goal,
)
from app.services.synergy_readiness import (
    build_period_window,
    compute_synergy_readiness,
)
from fastapi import (
    APIRouter,
    Depends,
    HTTPException,
    Query,
    status,
)
from sqlalchemy.ext.asyncio import AsyncSession

router = APIRouter()
logger = logging.getLogger(__name__)

def _user_me(user: User) -> UserMe:
    """Serialize a user with the tier resolved through the expiry check."""
    payload = UserMe.model_validate(user)
    payload.is_premium = is_premium_active(user)
    payload.role = UserRole.ADMIN if user.is_admin else UserRole.USER
    payload.telegram_linked = user.telegram_id is not None
    payload.email_is_placeholder = is_placeholder_email(user.email)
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
    measured_on = update_data.pop("measured_on", None)
    tz_offset = update_data.pop("tz_offset", None)
    weight_present = "weight_kg" in update_data
    weight_kg = update_data.pop("weight_kg", None)

    if "push_subscription" in update_data:
        current_user.push_subscription = update_data.pop("push_subscription")

    # Explicitly writing target_* through this generic endpoint switches the
    # profile into manual mode; otherwise the next weighing would silently
    # overwrite these values with the formula again.
    target_fields = {
        "target_calories",
        "target_protein_g",
        "target_fat_g",
        "target_carbs_g",
        "target_fiber_g",
        "target_sugar_g",
        "target_sodium_mg",
    }
    if target_fields.intersection(update_data):
        current_user.targets_manual = True

    # Persona and manner keys are validated as enums, so they arrive as members:
    # store the plain values the columns and the prompt builder both work with.
    for field in ("ai_persona", "ai_address_style", "ai_response_length"):
        value = update_data.get(field)
        if isinstance(value, (AiPersona, AiAddressStyle, AiResponseLength)):
            update_data[field] = value.value

    # A persona switch to anything but "custom" retires the custom wording, so
    # switching back does not silently revive an instruction the user left behind.
    if (
        "ai_persona" in update_data
        and update_data["ai_persona"] != AiPersona.CUSTOM.value
    ):
        update_data["ai_persona_custom_text"] = None

    # Apply profile fields first so a weight update in the same request
    # recalculates the formula from the NEW goal/activity/height/age/gender.
    for field, value in update_data.items():
        setattr(current_user, field, value)

    if weight_present:
        if weight_kg is None:
            current_user.weight_kg = None
        else:
            try:
                await record_weight(
                    db,
                    current_user,
                    weight_kg=weight_kg,
                    measured_on=measured_on,
                    source="profile",
                    tz_offset_minutes=normalize_tz_offset(tz_offset),
                )
            except ValueError as exc:
                raise HTTPException(
                    status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                    detail=str(exc),
                )
    elif not current_user.targets_manual:
        # Goal/activity/body changes must not leave stale formula targets.
        apply_formula_targets(current_user)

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
    """Store the anthropometrics and either calculate or accept target KBZhU.

    Formula mode recalculates the targets with Mifflin-St Jeor, exactly as the
    live preview does. Manual mode stores the numbers the user typed and never
    overwrites them with the formula. Body inputs are optional in manual mode:
    a user who already knows their targets can save them alone.
    """
    provided = data.model_fields_set

    if data.gender is not None:
        current_user.gender = data.gender.value
    if data.age is not None:
        current_user.age = data.age
    if data.height_cm is not None:
        current_user.height_cm = data.height_cm
    if data.weight_kg is not None:
        try:
            await record_weight(
                db,
                current_user,
                weight_kg=data.weight_kg,
                measured_on=data.measured_on,
                source="profile",
                tz_offset_minutes=normalize_tz_offset(data.tz_offset),
            )
        except ValueError as exc:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail=str(exc),
            )
    if "target_weight_kg" in provided:
        current_user.target_weight_kg = data.target_weight_kg
    if "activity_level" in provided:
        current_user.activity_level = normalize_activity_level(data.activity_level)
    if "goal" in provided:
        current_user.goal = normalize_goal(data.goal.value)
    current_user.updated_at = datetime.now(timezone.utc)

    formula = calculate_macro_targets(
        weight_kg=current_user.weight_kg,
        height_cm=current_user.height_cm,
        age=current_user.age,
        gender=current_user.gender,
        activity_level=current_user.activity_level,
        goal=current_user.goal,
        target_weight_kg=current_user.target_weight_kg,
    )

    if data.manual_targets:
        # Keep BMR/TDEE as context when the body inputs allow it, but never
        # touch the four values the user entered. The optional reference
        # limits are stored verbatim; None means "derive automatically".
        current_user.targets_manual = True
        current_user.target_calories = data.target_calories
        current_user.target_protein_g = data.target_protein_g
        current_user.target_fat_g = data.target_fat_g
        current_user.target_carbs_g = data.target_carbs_g
        current_user.target_fiber_g = data.target_fiber_g
        current_user.target_sugar_g = data.target_sugar_g
        current_user.target_sodium_mg = data.target_sodium_mg
        targets = MacroTargetsResponse(
            bmr=formula.bmr if formula else None,
            tdee=formula.tdee if formula else None,
            calories=data.target_calories,
            protein_g=data.target_protein_g,
            fat_g=data.target_fat_g,
            carbs_g=data.target_carbs_g,
        )
    else:
        # The schema validates the four formula inputs, so a None result would
        # mean the stored profile is incomplete rather than that the client
        # sent bad data.
        if formula is None:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="Не удалось рассчитать норму калорий: проверьте пол, возраст, рост и вес",
            )
        current_user.targets_manual = False
        apply_formula_targets(current_user, formula=formula)
        # Formula mode owns all reference limits: switching back drops any
        # manual overrides so the derived values apply again.
        current_user.target_fiber_g = None
        current_user.target_sugar_g = None
        current_user.target_sodium_mg = None
        targets = MacroTargetsResponse(
            bmr=formula.bmr,
            tdee=formula.tdee,
            calories=formula.calories,
            protein_g=formula.protein_g,
            fat_g=formula.fat_g,
            carbs_g=formula.carbs_g,
        )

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


@router.post("/users/me/weight", response_model=WeightMeasurementResponse)
async def create_weight_measurement(
    data: WeightMeasurementCreate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Record or update one weight measurement for a local calendar day."""
    tz = normalize_tz_offset(data.tz_offset)
    try:
        record = await record_weight(
            db,
            current_user,
            weight_kg=data.weight_kg,
            direction=data.direction,
            measured_on=data.measured_on,
            source="manual",
            tz_offset_minutes=tz,
        )
        await db.commit()
        await db.refresh(record)
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc)
        )

    nearby = await get_weight_points(
        db,
        current_user.id,
        record.measured_on - timedelta(days=1),
        record.measured_on,
    )
    jump_flags = compute_weight_jump_flags(nearby)
    return WeightMeasurementResponse(
        id=record.id,
        measured_on=record.measured_on,
        weight_kg=record.weight_kg,
        direction=record.direction,
        is_approximate=record.is_approximate,
        source=record.source,
        weight_jump=bool(jump_flags.get(record.id, False)),
    )


@router.get("/users/me/weight", response_model=WeightSeriesResponse)
async def get_weight_measurements(
    start_date: date | None = Query(None),
    end_date: date | None = Query(None),
    tz_offset: int | None = Query(None),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Weight journal for a range, with trend, coverage and adaptive TDEE."""
    tz = normalize_tz_offset(tz_offset)
    local_today = local_day_of(utcnow(), tz)
    resolved_end = end_date or local_today
    resolved_start = start_date or (resolved_end - timedelta(days=29))
    if resolved_start > resolved_end:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="start_date не может быть позже end_date",
        )
    if resolved_end > local_today:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Нельзя запросить вес за будущую дату",
        )
    if (resolved_end - resolved_start).days > 366:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Диапазон не может превышать 366 дней",
        )

    try:
        window = build_period_window(
            start_date=resolved_start,
            end_date=resolved_end,
            tz_offset_minutes=tz,
        )
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc)
        )

    readiness = await compute_synergy_readiness(db, current_user, window=window)
    measurements = await get_weight_points(
        db,
        current_user.id,
        window.start_date - timedelta(days=10),
        window.end_date,
    )
    coverage = float(readiness.data_quality.get("nutrition_coverage", 0.0) or 0.0)
    required_weight_points = required_weight_points_for_window(
        window.days, window.days
    )
    series = build_weight_series(
        measurements,
        window,
        required_weight_points,
        excluded_dates=readiness.paused_dates,
        avg_period_calories=readiness.avg_valid_day_calories,
        coverage=coverage,
        user=current_user,
    )
    jump_flags = compute_weight_jump_flags(measurements)
    points = [
        WeightMeasurementResponse(
            id=point.id,
            measured_on=point.measured_on,
            weight_kg=point.weight_kg,
            direction=point.direction,
            is_approximate=point.is_approximate,
            source=point.source,
            weight_jump=bool(jump_flags.get(point.id, False)),
        )
        for point in measurements
        if window.start_date <= point.measured_on <= window.end_date
    ]
    return WeightSeriesResponse(
        points=points,
        start_weight_kg=series.start_kg,
        end_weight_kg=series.end_kg,
        trend_kg_week=series.trend_kg_week,
        qualitative_trend=series.qualitative_trend,
        adaptive_tdee=series.adaptive_tdee,
        coverage=round(float(coverage), 2),
        confidence=series.weight_confidence,
    )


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
