import re

from app.services.exercise_data import (
    ALL_RENAMES,
    CURATED_EXERCISE_SEED,
    DEPRECATED_EXERCISES,
    EQUIPMENT,
    RUSSIAN_RENAMES,
)


def test_russian_renames_are_unambiguous() -> None:
    assert RUSSIAN_RENAMES
    assert all(old != new for old, new in ALL_RENAMES.items())
    assert len(set(ALL_RENAMES.values())) == len(ALL_RENAMES)
    assert not any(re.search(r"[A-Za-z]", new) for new in ALL_RENAMES.values())
    # A new name must not be another old name: the rename would then depend on
    # iteration order and could rename the same row twice.
    assert not (set(ALL_RENAMES.values()) & set(ALL_RENAMES))


def test_curated_catalog_and_equipment_are_russian() -> None:
    names = [item["name"] for item in CURATED_EXERCISE_SEED]

    assert len(names) == 217
    assert len(set(names)) == len(names)
    assert not any(re.search(r"[A-Za-z]", name) for name in names)
    assert not any(re.search(r"[A-Za-z]", label) for label in EQUIPMENT.values())


def test_archived_latin_names_are_covered() -> None:
    for name in DEPRECATED_EXERCISES:
        if re.search(r"[A-Za-z]", name):
            assert name in ALL_RENAMES
