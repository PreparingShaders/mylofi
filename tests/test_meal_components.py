"""Per-component calorie breakdown for the meal card photo overlay.

The breakdown is optional: malformed or mismatched rows are dropped so the
analysis still succeeds, while valid rows are normalised to whole kcal and made
to sum to the dish total shown in the KBZhU ring.
"""

import json
from datetime import datetime, timezone

from app.models import Meal, MealStatus
from app.schemas import MealResponse
from app.services.ai_vision import _validate_analysis
from app.services.food_clarification import snapshot_analysis
from app.services.nutrition import _apply_analysis_to_meal, meal_to_response


def _payload(**overrides):
    payload = {
        "dish_name": "Котлета по-киевски с зелёным горошком",
        "dish_summary": "Сытное блюдо с заметным количеством жира.",
        "dish_description": "Котлета с масляной начинкой, горошек и хлеб.",
        "calories": 520.0,
        "protein_g": 32.0,
        "fat_g": 34.0,
        "carbs_g": 22.0,
        "fiber_g": 4.0,
        "sugar_g": 3.0,
        "sodium_mg": 680.0,
        "tags": ["котлета", "ужин"],
        "quality_score": 5.0,
        "quality_metrics": [
            {"label": "Белок", "score": 7.0},
            {"label": "Клетчатка", "score": 4.0},
            {"label": "Обработка", "score": 5.0},
        ],
        "recommendation": "Оставь котлету до лучших времён.",
        "components": [
            {"name": "Котлета по-киевски", "kcal": 410, "dominant": "fat"},
            {"name": "Зелёный горошек", "kcal": 70, "dominant": "carbs"},
            {"name": "Хлеб", "kcal": 40, "dominant": "carbs"},
        ],
    }
    payload.update(overrides)
    return payload


def test_valid_components_are_normalised_and_sum_to_calories():
    result = _validate_analysis(_payload())

    assert result["components"] == [
        {"name": "Котлета по-киевски", "kcal": 410.0, "dominant": "fat"},
        {"name": "Зелёный горошек", "kcal": 70.0, "dominant": "carbs"},
        {"name": "Хлеб", "kcal": 40.0, "dominant": "carbs"},
    ]
    assert sum(item["kcal"] for item in result["components"]) == round(result["calories"])


def test_small_residual_is_applied_to_the_largest_component():
    result = _validate_analysis(_payload(components=[
        {"name": "Котлета по-киевски", "kcal": 400, "dominant": "fat"},
        {"name": "Зелёный горошек", "kcal": 70, "dominant": "carbs"},
        {"name": "Хлеб", "kcal": 40, "dominant": "carbs"},
    ]))

    # 510 vs 520 is inside the tolerance band -> the largest row absorbs the 10 kcal.
    kcal = {item["name"]: item["kcal"] for item in result["components"]}
    assert kcal == {"Котлета по-киевски": 410.0, "Зелёный горошек": 70.0, "Хлеб": 40.0}
    assert sum(kcal.values()) == 520.0


def test_components_sum_far_from_calories_are_dropped_without_failing_analysis():
    result = _validate_analysis(_payload(components=[
        {"name": "Котлета по-киевски", "kcal": 300, "dominant": "fat"},
        {"name": "Зелёный горошек", "kcal": 100, "dominant": "carbs"},
    ]))

    assert result["components"] == []
    assert result["calories"] == 520.0


def test_single_component_is_kept_for_homogeneous_dishes():
    result = _validate_analysis(_payload(components=[
        {"name": "Творог", "kcal": 520, "dominant": "protein"},
    ]))
    assert result["components"] == [{"name": "Творог", "kcal": 520.0, "dominant": "protein"}]


def test_malformed_components_are_dropped_not_rejected():
    for bad in (
        None,
        "Котлета: 400",
        [{"name": "Котлета", "kcal": "много"}],
        [
            {"name": "Котлета", "kcal": "много"},
            {"name": "Хлеб", "kcal": "много"},
        ],
        [
            {"name": "", "kcal": 400},
            {"name": "Хлеб", "kcal": 120},
        ],
        [
            {"name": "Котлета", "kcal": -400},
            {"name": "Хлеб", "kcal": 920},
        ],
    ):
        result = _validate_analysis(_payload(components=bad))
        assert result["components"] == []


def test_component_name_and_dominant_are_sanitised():
    result = _validate_analysis(_payload(components=[
        {"name": "  🍗 Котлета   по-киевски  ", "kcal": 400.4, "dominant": "Жиры"},
        {"name": "Хлеб", "kcal": 100, "dominant": "неизвестно"},
        {"name": "котлета по-киевски", "kcal": 100, "dominant": "fat"},  # duplicate
    ]))

    # The duplicate is ignored; the 20 kcal residual is absorbed by the largest row.
    assert result["components"] == [
        {"name": "Котлета по-киевски", "kcal": 420.0, "dominant": "fat"},
        {"name": "Хлеб", "kcal": 100.0, "dominant": "mixed"},
    ]
    assert sum(item["kcal"] for item in result["components"]) == 520.0


def test_components_stay_out_of_required_fields():
    payload = _payload()
    del payload["components"]
    result = _validate_analysis(payload)
    assert result["components"] == []


def test_refine_snapshot_keeps_components():
    snapshot = snapshot_analysis({
        "calories": 520.0,
        "components": [{"name": "Хлеб", "kcal": 40.0, "dominant": "carbs"}],
        "dish_name": "Котлета",
    })
    assert snapshot["components"] == [{"name": "Хлеб", "kcal": 40.0, "dominant": "carbs"}]


def test_meal_property_and_response_expose_components():
    details = {
        "summary": "Итог.",
        "components": [
            {"name": "Котлета", "kcal": 410.0, "dominant": "fat"},
            {"name": "Горошек", "kcal": 70.0, "dominant": "carbs"},
        ],
    }
    now = datetime(2026, 12, 26, 18, 30, tzinfo=timezone.utc)
    meal = Meal(
        id=7,
        user_id=1,
        status=MealStatus.COMPLETED,
        dish_name="Котлета по-киевски",
        calories=480.0,
        protein_g=30.0,
        fat_g=30.0,
        carbs_g=30.0,
        ai_details_json=json.dumps(details, ensure_ascii=False),
        eaten_at=now,
        created_at=now,
        updated_at=now,
    )

    assert meal.ai_components == [
        {"name": "Котлета", "kcal": 410.0, "dominant": "fat"},
        {"name": "Горошек", "kcal": 70.0, "dominant": "carbs"},
    ]
    response = meal_to_response(meal)
    assert isinstance(response, MealResponse)
    assert [item.model_dump() for item in response.ai_components] == meal.ai_components


def test_corrupt_components_json_never_break_the_response():
    now = datetime(2026, 12, 26, 18, 30, tzinfo=timezone.utc)
    meal = Meal(
        id=8,
        user_id=1,
        status=MealStatus.COMPLETED,
        ai_details_json=json.dumps({"components": [
            {"name": "", "kcal": 100},
            {"name": "Хлеб", "kcal": "abc"},
            {"name": "Горошек", "kcal": 70, "dominant": "weird"},
        ]}),
        eaten_at=now,
        created_at=now,
        updated_at=now,
    )

    assert meal.ai_components == [
        {"name": "Горошек", "kcal": 70.0, "dominant": "mixed"},
    ]
    assert meal_to_response(meal).ai_components[0].name == "Горошек"


def test_apply_analysis_stores_components_in_details():
    result = _validate_analysis(_payload())
    result["prompt_version"] = "dish-test"
    now = datetime(2026, 12, 26, 18, 30, tzinfo=timezone.utc)
    meal = Meal(eaten_at=now, created_at=now, updated_at=now)

    _apply_analysis_to_meal(meal, result, persona="sarcastic")

    details = json.loads(meal.ai_details_json)
    assert details["components"] == result["components"]
    assert meal.ai_components == result["components"]




def test_photo_box_is_normalised_from_grid_percent_and_list():
    from app.services.ai_vision import _sanitize_photo_box

    expected = {"x1": 0.0, "y1": 0.41, "x2": 1.0, "y2": 0.92}
    assert _sanitize_photo_box({"x1": 0, "y1": 410, "x2": 1000, "y2": 920}) == expected
    assert _sanitize_photo_box({"x1": 0, "y1": 41, "x2": 100, "y2": 92}) == expected
    assert _sanitize_photo_box([0, 410, 1000, 920]) == expected
    # Swapped corners are sorted rather than rejected.
    assert _sanitize_photo_box({"x1": 1000, "y1": 920, "x2": 0, "y2": 410}) == expected
    # Values outside the grid are clamped.
    assert _sanitize_photo_box({"x1": -50, "y1": 300, "x2": 1200, "y2": 1100}) == {
        "x1": 0.0, "y1": 0.3, "x2": 1.0, "y2": 1.0,
    }
    for bad in (
        None,
        {},
        "plate",
        {"x1": 0, "y1": 0, "x2": 100},
        {"x1": 0, "y1": 0, "x2": 4, "y2": 4},  # too small to be a plate
        {"x1": 500, "y1": 500, "x2": 500, "y2": 500},
        {"x1": "a", "y1": 0, "x2": 900, "y2": 900},
        {"x1": True, "y1": 0, "x2": 900, "y2": 900},
    ):
        assert _sanitize_photo_box(bad) is None


def test_photo_focus_frame_fits_the_plate_box():
    from app.services.ai_vision import compute_photo_focus_css

    # Portrait 473x1024, plate spans the full width and y=41%..92%:
    # crop stays full-width and shifts down so the visible band is 43%..90%.
    frame = compute_photo_focus_css(
        {"x1": 0.0, "y1": 0.41, "x2": 1.0, "y2": 0.92}, 473, 1024
    )
    assert frame is not None
    assert frame["x"] == 50.0
    assert 79.0 <= frame["y"] <= 82.0
    assert frame["width"] == 100.0
    assert frame["height"] == 216.5

    # Full-frame landscape box is equivalent to the normal cover crop.
    assert compute_photo_focus_css(
        {"x1": 0.0, "y1": 0.0, "x2": 1.0, "y2": 1.0}, 1200, 800
    ) == {"x": 50.0, "y": 50.0, "width": 150.0, "height": 100.0}

    # Centered square box on a landscape photo zooms into the plate.
    zoomed = compute_photo_focus_css(
        {"x1": 0.2, "y1": 0.25, "x2": 0.6, "y2": 0.75}, 1200, 800
    )
    assert zoomed is not None
    assert abs(zoomed["x"] - 32.6) <= 0.2
    assert zoomed["y"] == 50.0
    assert 234.0 <= zoomed["width"] <= 238.0
    assert 155.0 <= zoomed["height"] <= 159.0

    # A tiny box cannot zoom in more than 1.6x relative to cover.
    capped = compute_photo_focus_css(
        {"x1": 0.45, "y1": 0.45, "x2": 0.55, "y2": 0.55}, 1000, 1000
    )
    assert capped is not None
    assert capped["width"] == 160.0
    assert capped["height"] == 160.0

    # Malformed boxes never produce a frame.
    for bad in (None, {}, {"x1": 0.5, "y1": 0.5, "x2": 0.4, "y2": 0.6}):
        assert compute_photo_focus_css(bad, 1000, 1000) is None


def test_validate_analysis_keeps_photo_box_or_none():
    boxed = _validate_analysis(_payload(photo_box={"x1": 0, "y1": 410, "x2": 1000, "y2": 920}))
    assert boxed["photo_box"] == {"x1": 0.0, "y1": 0.41, "x2": 1.0, "y2": 0.92}

    missing = _validate_analysis(_payload())
    assert missing["photo_box"] is None


def test_apply_analysis_stores_focus_frame_from_actual_photo(tmp_path):
    from PIL import Image

    photo_path = tmp_path / "meal.webp"
    Image.new("RGB", (400, 800), (120, 90, 60)).save(photo_path, "WEBP")
    result = _validate_analysis(_payload(
        photo_box={"x1": 0, "y1": 400, "x2": 1000, "y2": 950},
    ))
    result["prompt_version"] = "dish-test"
    now = datetime(2026, 12, 26, 18, 30, tzinfo=timezone.utc)
    meal = Meal(
        id=10,
        user_id=1,
        status=MealStatus.COMPLETED,
        photo_path=str(photo_path),
        eaten_at=now,
        created_at=now,
        updated_at=now,
    )

    _apply_analysis_to_meal(meal, result, persona="sarcastic")

    details = json.loads(meal.ai_details_json)
    # 400x800, plate full width and y=40%..95%: cover crop shifted to y=85%.
    assert details["photo_focus"] == {"x": 50.0, "y": 85.0, "width": 100.0, "height": 200.0}
    assert meal.photo_focus == {"x": 50.0, "y": 85.0, "width": 100.0, "height": 200.0}
    response = meal_to_response(meal)
    assert response.photo_focus.x == 50.0
    assert response.photo_focus.y == 85.0
    assert response.photo_focus.width == 100.0
    assert response.photo_focus.height == 200.0


def test_corrupt_photo_focus_does_not_break_the_card():
    now = datetime(2026, 12, 26, 18, 30, tzinfo=timezone.utc)
    good = {"x": 50.0, "y": 80.0, "width": 100.0, "height": 216.5}
    for bad in (
        {"x": "nope", "y": 50, "width": 100, "height": 100},
        {"x": 150, "y": 50, "width": 100, "height": 100},
        {"x": 50, "y": 50},  # old point-only shape without size
        {"x": 50, "y": 50, "width": 50, "height": 100},
        {"x": 50, "y": 50, "width": 100, "height": 999},
        {"x": True, "y": 50, "width": 100, "height": 100},
        "center",
    ):
        meal = Meal(
            id=9,
            user_id=1,
            status=MealStatus.COMPLETED,
            ai_details_json=json.dumps({"photo_focus": bad}),
            eaten_at=now,
            created_at=now,
            updated_at=now,
        )
        assert meal.photo_focus is None
        assert meal_to_response(meal).photo_focus is None

    valid = Meal(
        id=9,
        user_id=1,
        status=MealStatus.COMPLETED,
        ai_details_json=json.dumps({"photo_focus": good}),
        eaten_at=now,
        created_at=now,
        updated_at=now,
    )
    assert valid.photo_focus == good
    assert meal_to_response(valid).photo_focus.model_dump() == good
