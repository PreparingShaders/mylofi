"""Versioned prompt builders for every AI surface.

Prompts are pure functions: they receive context that has already been read and
formatted by a service and return the text sent to the model. Keeping them out
of the service modules makes the wording reviewable on its own and lets the
validators and the model cascade stay where they belong.
"""

from app.prompts.versions import (
    DAILY_PROMPT_VERSION,
    DISH_CLARIFY_PROMPT_VERSION,
    DISH_PROMPT_VERSION,
    DISH_REFINE_PROMPT_VERSION,
    HABIT_INSIGHT_PROMPT_VERSION,
    SYNERGY_PROMPT_VERSION,
    WORKOUT_PREVIEW_PROMPT_VERSION,
    WORKOUT_PROGRAM_PROMPT_VERSION,
    WORKOUT_SUMMARY_PROMPT_VERSION,
)

__all__ = [
    "DISH_PROMPT_VERSION",
    "DISH_CLARIFY_PROMPT_VERSION",
    "DISH_REFINE_PROMPT_VERSION",
    "HABIT_INSIGHT_PROMPT_VERSION",
    "DAILY_PROMPT_VERSION",
    "SYNERGY_PROMPT_VERSION",
    "WORKOUT_PREVIEW_PROMPT_VERSION",
    "WORKOUT_SUMMARY_PROMPT_VERSION",
    "WORKOUT_PROGRAM_PROMPT_VERSION",
]
