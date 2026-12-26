"""Prompt versions stored next to every generated result.

The value changes whenever the wording, the JSON contract or a rule that
affects the answer changes. It is deliberately a plain string: the database
column is nullable, old rows keep working, and a log line can be matched to the
exact prompt that produced a verdict.
"""

DISH_PROMPT_VERSION = "dish-2026-12-26.7"
DISH_CLARIFY_PROMPT_VERSION = "dish-clarify-2026-12-26.2"
DISH_REFINE_PROMPT_VERSION = "dish-refine-2026-12-26.2"
DAILY_PROMPT_VERSION = "daily-2026-12-26.1"
SYNERGY_PROMPT_VERSION = "synergy-2026-12-24.4"
WORKOUT_PREVIEW_PROMPT_VERSION = "workout-preview-2026-12-15.2"
WORKOUT_SUMMARY_PROMPT_VERSION = "workout-summary-2026-12-25.4"
WORKOUT_PROGRAM_PROMPT_VERSION = "workout-program-2026-12-21.3"
HABIT_INSIGHT_PROMPT_VERSION = "habit-insight-2026-12-26.1"
