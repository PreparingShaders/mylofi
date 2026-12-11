"""Blocks shared by several prompts.

The persona block is the same shape on every surface: one voice, then a rule
that keeps the JSON contract, length and formatting binding regardless of that
voice. The surface supplies its own persona wording and its own rule text so the
existing prompts stay byte-for-byte identical.
"""

from typing import Mapping, Optional

from app.prompts.text import normalize_persona, sanitize_persona_text


def build_persona_line(
    persona_prompts: Mapping[str, str],
    persona: Optional[str],
    persona_custom_text: Optional[str],
    *,
    rule: str,
) -> str:
    """Render the persona block used by the nutrition, synergy and coach prompts."""
    persona_key = normalize_persona(persona)
    persona_text = sanitize_persona_text(persona_custom_text)
    return (
        f"Персонализация: {persona_prompts[persona_key]}"
        + (
            f' Пользовательский стиль: "{persona_text}". '
            if persona_key == "custom" and persona_text
            else ""
        )
        + rule
    )


# Safety rules are kept here for the prompt revisions that add them. PR-1 only
# moves the existing text, so these blocks are not injected yet.
NUTRITION_SAFETY_RULES = (
    "Не ставь диагнозы, не назначай лечение, лекарства или БАДы. "
    "При беременности, расстройстве пищевого поведения, диабете, аллергиях, "
    "болезнях почек или ЖКТ направь пользователя к врачу."
)

COACH_SAFETY_RULES = (
    "Не ставь диагнозы и не рекомендуй тренироваться через острую боль. "
    "При боли или травме направь пользователя к врачу."
)
