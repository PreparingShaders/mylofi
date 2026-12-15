"""Reference limits for the nutrients beyond KBZhU.

Fibre, free sugars and sodium used to be derived in the browser from the
calorie target. These tests pin the single server-side derivation so the day
view, the period view and the AI prompt cannot drift apart.
"""

import pytest

from app.services.nutrition_targets import (
    SODIUM_MG_DEFAULT,
    calculate_reference_nutrient_targets,
)


@pytest.mark.parametrize(
    ("calories", "fiber_g", "sugar_g"),
    [
        (1200, 25, 30),  # 16.8 g by calories, lifted to the 25 g floor
        (1500, 25, 38),  # 21 g by calories, still under the floor
        (2000, 28, 50),
        (2500, 35, 63),
        (3000, 42, 75),
    ],
)
def test_reference_targets_scale_with_the_calorie_target(
    calories, fiber_g, sugar_g
):
    target = calculate_reference_nutrient_targets(calories)

    assert target.fiber_g == fiber_g
    assert target.sugar_g == sugar_g
    assert target.sodium_mg == SODIUM_MG_DEFAULT == 2000.0


@pytest.mark.parametrize("calories", [None, 0, -100, "no target"])
def test_missing_calorie_target_leaves_fibre_and_sugar_unset(calories):
    target = calculate_reference_nutrient_targets(calories)

    assert target.fiber_g is None
    assert target.sugar_g is None
    assert target.sodium_mg == 2000.0
