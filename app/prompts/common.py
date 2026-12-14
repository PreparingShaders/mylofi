"""Blocks shared by several prompts.

The persona block is the same shape on every surface: one voice, then a rule
that keeps the JSON contract, length and formatting binding regardless of that
voice. The surface supplies its own persona wording and its own rule text so the
existing prompts stay byte-for-byte identical.

The manner block sits next to the voice, never instead of it: address, length and
humour are refinements the profile can set for any persona, and they are stated
only when the profile actually chose something, so an untouched profile renders
the same prompt as before.
"""

from typing import Mapping, Optional

from app.prompts.text import (
    ADDRESS_BY_NAME,
    ADDRESS_BY_NAME_WITHOUT_NAME,
    ADDRESS_STYLES,
    HUMOR_OFF,
    RESPONSE_LENGTHS,
    flatten,
    normalize_address_style,
    normalize_persona,
    normalize_response_length,
    sanitize_persona_text,
)


def _address_fragment(address_style: Optional[str], user_name: Optional[str]) -> str:
    key = normalize_address_style(address_style)
    if key == "name":
        name = flatten(user_name, 60)
        return ADDRESS_BY_NAME.format(name=name) if name else ADDRESS_BY_NAME_WITHOUT_NAME
    return ADDRESS_STYLES[key]


def build_manner_line(
    *,
    address_style: Optional[str] = None,
    response_length: Optional[str] = None,
    humor_enabled: Optional[bool] = None,
    user_name: Optional[str] = None,
) -> str:
    """Render the manner refinements, or nothing when the profile left them unset.

    An empty string is deliberate: the default profile must produce the same
    prompt bytes as before the filters existed.
    """
    fragments = [
        _address_fragment(address_style, user_name),
        RESPONSE_LENGTHS[normalize_response_length(response_length)],
        HUMOR_OFF if humor_enabled is False else "",
    ]
    fragments = [fragment for fragment in fragments if fragment]
    if not fragments:
        return ""
    return (
        " Манера общения: "
        + " ".join(fragments)
        + " Манера важнее характера: если характер задаёт другое обращение, "
        "длину или тон, следуй манере, но не выходи за правила формата выше."
    )


def build_persona_line(
    persona_prompts: Mapping[str, str],
    persona: Optional[str],
    persona_custom_text: Optional[str],
    *,
    rule: str,
    address_style: Optional[str] = None,
    response_length: Optional[str] = None,
    humor_enabled: Optional[bool] = None,
    user_name: Optional[str] = None,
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
        + build_manner_line(
            address_style=address_style,
            response_length=response_length,
            humor_enabled=humor_enabled,
            user_name=user_name,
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
