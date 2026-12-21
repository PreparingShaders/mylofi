"""Approximate muscle-group participation for cardio modalities.

Cardio is tracked as a separate soft layer on the body map: it never adds
``stimulus_sets`` or tonnage.  Each cardio modality distributes its minutes
across the muscle groups that do the work with a share factor (0..1).  The
weighted minutes per group are then shown as a soft highlight and a tooltip
line next to the main cardio minutes indicator.

The coefficients are configurable product heuristics, not EMG measurements.
"""

from __future__ import annotations

from app.services.muscle_map import BODY_MUSCLE_GROUPS

# equipment -> ((muscle_group, participation_share), ...)
# Shares are intentionally partial because one cardio minute is not one
# strength stimulus set for each working muscle.
CARDIO_EQUIPMENT_MUSCLES: dict[str, tuple[tuple[str, float], ...]] = {
    "treadmill": (
        ("quadriceps", 0.85),
        ("glutes", 0.50),
        ("hamstrings", 0.45),
        ("calves", 0.55),
    ),
    "outdoor": (
        ("quadriceps", 0.75),
        ("glutes", 0.50),
        ("hamstrings", 0.40),
        ("calves", 0.55),
    ),
    "bike": (
        ("quadriceps", 0.90),
        ("glutes", 0.60),
        ("hamstrings", 0.45),
        ("calves", 0.35),
    ),
    "air_bike": (
        ("quadriceps", 0.70),
        ("glutes", 0.45),
        ("hamstrings", 0.35),
        ("calves", 0.25),
        ("back", 0.35),
        ("shoulders", 0.25),
        ("triceps", 0.20),
        ("abs", 0.20),
    ),
    "elliptical": (
        ("quadriceps", 0.70),
        ("glutes", 0.50),
        ("hamstrings", 0.40),
        ("calves", 0.45),
        ("back", 0.20),
        ("shoulders", 0.20),
    ),
    "rower": (
        ("back", 0.80),
        ("quadriceps", 0.55),
        ("glutes", 0.45),
        ("hamstrings", 0.35),
        ("abs", 0.50),
        ("forearms", 0.40),
        ("biceps", 0.25),
        ("shoulders", 0.25),
    ),
    "stair_climber": (
        ("quadriceps", 0.85),
        ("glutes", 0.70),
        ("calves", 0.50),
        ("hamstrings", 0.30),
    ),
    "jump_rope": (
        ("calves", 0.70),
        ("quadriceps", 0.40),
        ("glutes", 0.30),
        ("shoulders", 0.30),
        ("forearms", 0.30),
        ("abs", 0.20),
    ),
    "skillmill": (
        ("quadriceps", 0.75),
        ("glutes", 0.50),
        ("hamstrings", 0.40),
        ("calves", 0.60),
    ),
    "ski_erg": (
        ("back", 0.80),
        ("triceps", 0.50),
        ("shoulders", 0.35),
        ("abs", 0.45),
        ("forearms", 0.30),
    ),
    "bodyweight": (
        ("calves", 0.55),
        ("quadriceps", 0.30),
        ("glutes", 0.25),
        ("shoulders", 0.30),
        ("forearms", 0.20),
        ("abs", 0.20),
    ),
}

# Name-keyword fallbacks used when an old session row has no equipment snapshot.
_NAME_EQUIPMENT_HINTS: tuple[tuple[tuple[str, ...], str], ...] = (
    (("лыж",), "ski_erg"),
    (("греб",), "rower"),
    (("аэробайк",), "air_bike"),
    (("велотренаж", "велосип", "велотрен"), "bike"),
    (("эллип",), "elliptical"),
    (("степпер", "лестниц"), "stair_climber"),
    (("скакал",), "jump_rope"),
    (("инерцион", "скиллмилл", "skillmill"), "skillmill"),
    (("дорожк",), "treadmill"),
    (("улиц",), "outdoor"),
    (("прыжк",), "bodyweight"),
)

_BODY_GROUPS = set(BODY_MUSCLE_GROUPS)


def _hint_equipment(name: str | None) -> str | None:
    text = str(name or "").casefold()
    if not text:
        return None
    for keywords, equipment in _NAME_EQUIPMENT_HINTS:
        if any(keyword in text for keyword in keywords):
            return equipment
    return None


def cardio_muscle_targets(
    exercise_name: str | None = None,
    equipment: str | None = None,
    exercise_type: str | None = None,
) -> list[tuple[str, float]]:
    """Return ``(muscle_group, share)`` pairs for one cardio modality.

    Unknown modalities return an empty list rather than inventing muscle load.
    """
    key = str(equipment or "").strip().lower()
    if key not in CARDIO_EQUIPMENT_MUSCLES:
        key = _hint_equipment(exercise_name) or ""
    targets = CARDIO_EQUIPMENT_MUSCLES.get(key, ())
    return [(group, share) for group, share in targets if group in _BODY_GROUPS]
