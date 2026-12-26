"""Reference limits for the nutrients beyond KBZhU.

Fibre, free sugars and sodium used to be derived in the browser from the
calorie target. These tests pin the single server-side derivation so the day
view, the period view and the AI prompt cannot drift apart.
"""

import pytest

from app.services.nutrition_targets import (
    SODIUM_MG_DEFAULT,
    calculate_reference_nutrient_targets,
    reference_targets_for_user,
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


def test_positive_overrides_replace_only_their_own_limit():
    target = calculate_reference_nutrient_targets(
        2000,
        fiber_override=40,
        sugar_override=30,
        sodium_override=1500,
    )

    assert target.fiber_g == 40.0
    assert target.sugar_g == 30.0
    assert target.sodium_mg == 1500.0


@pytest.mark.parametrize("bad", [None, 0, -10, float("nan"), float("inf"), "abc"])
def test_blank_or_invalid_override_falls_back_to_automatic(bad):
    target = calculate_reference_nutrient_targets(
        2000,
        fiber_override=bad,
        sugar_override=bad,
        sodium_override=bad,
    )

    assert target.fiber_g == 28.0
    assert target.sugar_g == 50.0
    assert target.sodium_mg == 2000.0


def test_reference_targets_for_user_reads_only_valid_stored_overrides():
    from types import SimpleNamespace

    user = SimpleNamespace(
        target_calories=2000,
        target_fiber_g=35,
        target_sugar_g=None,
        target_sodium_mg=1600,
    )
    target = reference_targets_for_user(user)

    assert target.fiber_g == 35.0
    assert target.sugar_g == 50.0
    assert target.sodium_mg == 1600.0
