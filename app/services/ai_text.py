"""Compatibility path for the shared AI text helpers.

The implementation lives in :mod:`app.prompts.text` so the prompt builders can
import it without pulling in this package's eager `__init__` (which would create
an import cycle). Service modules and tests keep importing from here.
"""

from app.prompts.text import (
    COACH_PERSONA_PROMPTS,
    DEFAULT_PERSONA,
    EMOJI_PATTERN,
    GOAL_LABELS,
    MAX_PERSONA_TEXT_CHARS,
    MAX_USER_NOTES_CHARS,
    PERSONA_PROMPTS,
    SENTENCE_SPLIT_PATTERN,
    SYNERGY_PERSONA_PROMPTS,
    VERDICT_MAX_SENTENCES,
    VERDICT_MIN_SENTENCES,
    clamp_sentences,
    count_sentences,
    describe_goal,
    flatten,
    format_amount,
    format_weight,
    normalise_score,
    normalize_persona,
    sanitize_persona_text,
    sanitize_user_notes,
    strip_emojis,
    strip_macro_numbers,
)

__all__ = [
    "COACH_PERSONA_PROMPTS",
    "DEFAULT_PERSONA",
    "EMOJI_PATTERN",
    "GOAL_LABELS",
    "MAX_PERSONA_TEXT_CHARS",
    "MAX_USER_NOTES_CHARS",
    "PERSONA_PROMPTS",
    "SENTENCE_SPLIT_PATTERN",
    "SYNERGY_PERSONA_PROMPTS",
    "VERDICT_MAX_SENTENCES",
    "VERDICT_MIN_SENTENCES",
    "clamp_sentences",
    "count_sentences",
    "describe_goal",
    "flatten",
    "format_amount",
    "format_weight",
    "normalise_score",
    "normalize_persona",
    "sanitize_persona_text",
    "sanitize_user_notes",
    "strip_emojis",
    "strip_macro_numbers",
]
