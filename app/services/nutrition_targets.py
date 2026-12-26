"""Target energy (KBZhU) and macro calculation.

The baseline energy expenditure uses the Mifflin-St Jeor equation, which is the
formula the Profile form previews live and the API persists. The JS mirror in
``static/js/utils.js`` (``Utils.calculateKBZhU``) implements the same constants
so the preview and the stored targets never disagree.
"""
from dataclasses import dataclass
from typing import Optional

import math

ACTIVITY_FACTORS = {
    "sedentary": 1.2,
    "light": 1.375,
    "moderate": 1.55,
    "active": 1.725,
    "athlete": 1.9,
}
DEFAULT_ACTIVITY_LEVEL = "moderate"

GOAL_CALORIE_FACTORS = {
    "lose": 0.85,
    "maintain": 1.0,
    "gain": 1.15,
}
DEFAULT_GOAL = "maintain"

GENDER_BMR_OFFSETS = {
    "male": 5.0,
    "female": -161.0,
}

# Protein keeps muscle mass up on a cut and stays ample on a bulk; fat takes a
# fixed share of the energy budget and carbs absorb the remainder.
PROTEIN_GRAMS_PER_KG = {
    "lose": 2.0,
    "maintain": 1.8,
    "gain": 1.8,
}
FAT_CALORIE_RATIO = 0.25

# Reference targets for the three nutrients beyond KBZhU. Fibre follows the
# common 14 g per 1000 kcal guideline but never drops below the WHO adult
# minimum of 25 g/day on low-calorie targets; free sugars follow the WHO
# 10%-of-energy ceiling, and sodium uses the public-health ceiling adopted by
# the app. Only the first two are derived from the user's calorie target;
# sodium is a population ceiling rather than a per-calorie number.
FIBER_GRAMS_PER_1000_KCAL = 14.0
FIBER_MIN_GRAMS = 25.0
FREE_SUGAR_CALORIE_RATIO = 0.10
SODIUM_MG_DEFAULT = 2000.0

KCAL_PER_G = {"protein": 4, "fat": 9, "carbs": 4}

AGE_MIN, AGE_MAX = 18, 100
HEIGHT_MIN_CM, HEIGHT_MAX_CM = 100.0, 250.0
WEIGHT_MIN_KG, WEIGHT_MAX_KG = 30.0, 300.0
# Mifflin-St Jeor is an adult formula; below this floor a target is unsafe to
# present as a daily norm without medical supervision.
MIN_CALORIES = 1200

__all__ = [
    "ACTIVITY_FACTORS",
    "DEFAULT_ACTIVITY_LEVEL",
    "GOAL_CALORIE_FACTORS",
    "DEFAULT_GOAL",
    "GENDER_BMR_OFFSETS",
    "PROTEIN_GRAMS_PER_KG",
    "FAT_CALORIE_RATIO",
    "FIBER_GRAMS_PER_1000_KCAL",
    "FIBER_MIN_GRAMS",
    "FREE_SUGAR_CALORIE_RATIO",
    "SODIUM_MG_DEFAULT",
    "AGE_MIN",
    "AGE_MAX",
    "HEIGHT_MIN_CM",
    "HEIGHT_MAX_CM",
    "WEIGHT_MIN_KG",
    "WEIGHT_MAX_KG",
    "MacroTargets",
    "ReferenceNutrientTargets",
    "normalize_gender",
    "normalize_activity_level",
    "normalize_goal",
    "calculate_macro_targets",
    "apply_formula_targets",
    "calculate_reference_nutrient_targets",
    "reference_targets_for_user",
]


@dataclass(frozen=True)
class MacroTargets:
    """Daily energy and macro targets derived from the anthropometrics."""

    bmr: float
    tdee: float
    calories: int
    protein_g: float
    fat_g: float
    carbs_g: float


@dataclass(frozen=True)
class ReferenceNutrientTargets:
    """Daily reference limits for fibre, free sugars and sodium.

    Fibre and sugar are ``None`` when the profile has no calorie target: the
    browser then keeps its legacy 2000-kcal fallback. Sodium has a fixed
    public-health default, so it is always present.
    """

    fiber_g: Optional[float]
    sugar_g: Optional[float]
    sodium_mg: float


def normalize_gender(value: Optional[str]) -> Optional[str]:
    """Map a stored gender string onto ``male`` / ``female``."""
    if value is None:
        return None
    value = str(value).strip().lower()
    if value in ("m", "male", "man", "муж", "мужской", "мужчина"):
        return "male"
    if value in ("f", "female", "woman", "жен", "женский", "женщина"):
        return "female"
    return None


def normalize_activity_level(value: Optional[str]) -> str:
    """Fall back to a moderate activity level for unknown stored values."""
    if value is None:
        return DEFAULT_ACTIVITY_LEVEL
    value = str(value).strip().lower()
    return value if value in ACTIVITY_FACTORS else DEFAULT_ACTIVITY_LEVEL


def normalize_goal(value: Optional[str]) -> str:
    """Fall back to weight maintenance for unknown stored goals."""
    if value is None:
        return DEFAULT_GOAL
    value = str(value).strip().lower()
    return value if value in GOAL_CALORIE_FACTORS else DEFAULT_GOAL


def _clamp(value: float, low: float, high: float) -> float:
    return max(low, min(high, value))


def _round_half_up(value: float) -> int:
    """Round halves towards +infinity, matching JS ``Math.round``.

    Python's built-in ``round`` uses banker's rounding, so 372.5 would become 372
    here and 373 in the browser. ``floor(x + 0.5)`` matches JS for the positive
    nutrition values and for negative halves too.
    """
    return int(math.floor(value + 0.5))


def _positive_finite(value: Optional[float]) -> Optional[float]:
    """A stored user override only counts when it is a positive finite number.

    Zero, negative, NaN and infinity all mean "no override, use the guideline",
    mirroring the browser fallback so a bad legacy value cannot hide the norm.
    """
    try:
        number = float(value) if value is not None and not isinstance(value, bool) else None
    except (TypeError, ValueError):
        return None
    if number is None or not math.isfinite(number) or number <= 0:
        return None
    return number


def calculate_macro_targets(
    weight_kg: Optional[float],
    height_cm: Optional[float],
    age: Optional[int],
    gender: Optional[str],
    activity_level: Optional[str] = None,
    goal: Optional[str] = None,
    target_weight_kg: Optional[float] = None,
) -> Optional[MacroTargets]:
    """Mifflin-St Jeor BMR -> TDEE -> goal-adjusted calories and macros.

    Returns ``None`` when weight, height, age, or a recognized gender is
    missing, since the formula cannot be evaluated without all four.
    """
    if weight_kg is None or height_cm is None or age is None:
        return None

    resolved_gender = normalize_gender(gender)
    if resolved_gender is None:
        return None

    weight = _clamp(float(weight_kg), WEIGHT_MIN_KG, WEIGHT_MAX_KG)
    height = _clamp(float(height_cm), HEIGHT_MIN_CM, HEIGHT_MAX_CM)
    years = int(_clamp(float(age), AGE_MIN, AGE_MAX))
    activity = normalize_activity_level(activity_level)
    target = normalize_goal(goal)

    bmr = 10.0 * weight + 6.25 * height - 5.0 * years + GENDER_BMR_OFFSETS[resolved_gender]
    bmr = max(bmr, 0.0)

    tdee = bmr * ACTIVITY_FACTORS[activity]
    raw_calories = _round_half_up(tdee * GOAL_CALORIE_FACTORS[target])
    calories = max(raw_calories, MIN_CALORIES)

    # Protein is based on the target weight when the user set one: a 150 kg
    # person cutting to 90 kg does not need 300 g of protein, while a lean
    # person bulking gets a target appropriate to the goal weight.
    protein_basis = weight
    if target_weight_kg is not None:
        protein_basis = _clamp(float(target_weight_kg), WEIGHT_MIN_KG, WEIGHT_MAX_KG)
    protein = _round_half_up(protein_basis * PROTEIN_GRAMS_PER_KG[target])
    fat = _round_half_up(calories * FAT_CALORIE_RATIO / KCAL_PER_G["fat"])
    # Protein + fat must fit inside the energy budget. For very heavy profiles
    # on a deficit (or a clamped low target) the fixed gram targets can exceed
    # it; scale both down proportionally so the macro sum stays coherent.
    used = protein * KCAL_PER_G["protein"] + fat * KCAL_PER_G["fat"]
    budget = calories * 0.90
    if used > budget and used > 0:
        scale = budget / used
        protein = int(math.floor(protein * scale))
        fat = int(math.floor(fat * scale))
    carbs = _round_half_up(
        (calories - protein * KCAL_PER_G["protein"] - fat * KCAL_PER_G["fat"])
        / KCAL_PER_G["carbs"]
    )
    carbs = max(carbs, 0)

    return MacroTargets(
        bmr=_round_half_up(bmr),
        tdee=_round_half_up(tdee),
        calories=calories,
        protein_g=float(protein),
        fat_g=float(fat),
        carbs_g=float(carbs),
    )


def apply_formula_targets(user, formula: Optional[MacroTargets] = None) -> Optional[MacroTargets]:
    """Bring stored formula-mode targets back in line with the profile.

    For ``targets_manual == False`` the four target columns are a cache of the
    Mifflin-St Jeor calculation, so any change to weight, height, age, gender,
    activity or goal has to refresh them. Manual targets are never touched.
    Returns the applied formula, or ``None`` when the user is in manual mode or
    the body inputs are incomplete.
    """
    if user is None or bool(getattr(user, "targets_manual", False)):
        return None
    if formula is None:
        formula = calculate_macro_targets(
            weight_kg=getattr(user, "weight_kg", None),
            height_cm=getattr(user, "height_cm", None),
            age=getattr(user, "age", None),
            gender=getattr(user, "gender", None),
            activity_level=getattr(user, "activity_level", None),
            goal=getattr(user, "goal", None),
            target_weight_kg=getattr(user, "target_weight_kg", None),
        )
    if formula is None:
        return None
    user.target_calories = formula.calories
    user.target_protein_g = formula.protein_g
    user.target_fat_g = formula.fat_g
    user.target_carbs_g = formula.carbs_g
    return formula


def calculate_reference_nutrient_targets(
    calories: Optional[float],
    fiber_override: Optional[float] = None,
    sugar_override: Optional[float] = None,
    sodium_override: Optional[float] = None,
) -> ReferenceNutrientTargets:
    """Daily fibre, free-sugar and sodium limits for a calorie target.

    The browser used to derive these itself. Keeping the derivation here makes
    the API, the meal card and the AI prompt read the same numbers. Fibre and
    sugar are omitted when the profile has no calorie target, so the client can
    fall back to its legacy formula instead of showing a norm the user never
    received. Sodium is a population ceiling and does not depend on calories.

    Each limit can be overridden by a positive stored user value (manual mode);
    a blank/invalid override falls back to the standard derivation so clearing
    the field always restores the automatic norm.
    """
    try:
        kcal = float(calories) if calories is not None else None
    except (TypeError, ValueError):
        kcal = None

    if kcal is None or not math.isfinite(kcal) or kcal <= 0:
        fiber_g: Optional[float] = None
        sugar_g: Optional[float] = None
    else:
        fiber_g = float(
            max(
                _round_half_up(kcal * FIBER_GRAMS_PER_1000_KCAL / 1000.0),
                _round_half_up(FIBER_MIN_GRAMS),
            )
        )
        sugar_g = float(
            _round_half_up(kcal * FREE_SUGAR_CALORIE_RATIO / KCAL_PER_G["carbs"])
        )

    override_fiber = _positive_finite(fiber_override)
    override_sugar = _positive_finite(sugar_override)
    override_sodium = _positive_finite(sodium_override)
    if override_fiber is not None:
        fiber_g = override_fiber
    if override_sugar is not None:
        sugar_g = override_sugar

    return ReferenceNutrientTargets(
        fiber_g=fiber_g,
        sugar_g=sugar_g,
        sodium_mg=override_sodium if override_sodium is not None else SODIUM_MG_DEFAULT,
    )


def reference_targets_for_user(user) -> ReferenceNutrientTargets:
    """Reference limits for a User row, honouring its manual overrides."""
    if user is None:
        return calculate_reference_nutrient_targets(None)
    return calculate_reference_nutrient_targets(
        getattr(user, "target_calories", None),
        fiber_override=getattr(user, "target_fiber_g", None),
        sugar_override=getattr(user, "target_sugar_g", None),
        sodium_override=getattr(user, "target_sodium_mg", None),
    )
