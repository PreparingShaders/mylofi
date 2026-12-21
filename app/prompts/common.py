"""Blocks shared by several prompts.

The persona block is the same shape on every surface: one voice, then a rule
that keeps the JSON contract, length and formatting binding regardless of that
voice. The surface supplies its own persona wording and its own rule text so the
existing prompts stay byte-for-byte identical.

The manner block sits next to the voice, never instead of it: address, length,
humour and the four tone scales are refinements the profile can set for any
persona, and they are stated only when the profile actually chose something, so
an untouched profile renders the same prompt as before.
"""

from dataclasses import dataclass
from typing import Any, Mapping, Optional

from app.prompts.text import (
    ADDRESS_BY_NAME,
    ADDRESS_BY_NAME_WITHOUT_NAME,
    ADDRESS_STYLES,
    HUMOR_OFF,
    PERSONA_TONE_DEFAULTS,
    RESPONSE_LENGTHS,
    TONE_PRIORITY_RULE,
    TONE_SCALE_KEYS,
    TONE_SCALE_LABELS,
    flatten,
    normalize_address_style,
    normalize_persona,
    normalize_response_length,
    normalize_tone_level,
    sanitize_persona_text,
    tone_descriptor,
)


@dataclass(frozen=True)
class AiStyle:
    """Everything the profile can say about the AI's voice, collected once.

    Services read a `User` row (or a test double) through `user_ai_style` and
    hand the same object to every prompt builder, so a new style field cannot
    silently reach one surface and miss another.
    """

    persona: Optional[str] = None
    persona_custom_text: Optional[str] = None
    address_style: Optional[str] = None
    response_length: Optional[str] = None
    humor_enabled: Optional[bool] = None
    user_name: Optional[str] = None
    tone_kindness: Optional[int] = None
    tone_directness: Optional[int] = None
    tone_humor: Optional[int] = None
    tone_sarcasm: Optional[int] = None

    def prompt_kwargs(self) -> dict:
        return {
            "persona": self.persona,
            "persona_custom_text": self.persona_custom_text,
            "address_style": self.address_style,
            "response_length": self.response_length,
            "humor_enabled": self.humor_enabled,
            "user_name": self.user_name,
            "tone_kindness": self.tone_kindness,
            "tone_directness": self.tone_directness,
            "tone_humor": self.tone_humor,
            "tone_sarcasm": self.tone_sarcasm,
        }


def user_ai_style(user: Any) -> AiStyle:
    """Read the AI style fields from a User row or a lightweight test double."""
    if user is None:
        return AiStyle()
    return AiStyle(
        persona=getattr(user, "ai_persona", None),
        persona_custom_text=getattr(user, "ai_persona_custom_text", None),
        address_style=getattr(user, "ai_address_style", None),
        response_length=getattr(user, "ai_response_length", None),
        humor_enabled=getattr(user, "ai_humor_enabled", None),
        user_name=getattr(user, "full_name", None),
        tone_kindness=getattr(user, "ai_tone_kindness", None),
        tone_directness=getattr(user, "ai_tone_directness", None),
        tone_humor=getattr(user, "ai_tone_humor", None),
        tone_sarcasm=getattr(user, "ai_tone_sarcasm", None),
    )


def _address_fragment(address_style: Optional[str], user_name: Optional[str]) -> str:
    key = normalize_address_style(address_style)
    if key == "name":
        name = flatten(user_name, 60)
        return ADDRESS_BY_NAME.format(name=name) if name else ADDRESS_BY_NAME_WITHOUT_NAME
    return ADDRESS_STYLES[key]


def build_tone_line(
    *,
    persona: Optional[str] = None,
    tone_kindness: Optional[int] = None,
    tone_directness: Optional[int] = None,
    tone_humor: Optional[int] = None,
    tone_sarcasm: Optional[int] = None,
    humor_enabled: Optional[bool] = None,
) -> str:
    """Render the tone-scale fragments, or nothing when the profile left them unset.

    An empty string keeps every legacy profile on the exact prompt it had before
    tone scales existed. Once any scale is set, the four levels are printed with
    their qualitative descriptors; unset scales fall back to the persona's
    defaults. Legacy `ai_humor_enabled=False` forces humor and sarcasm to zero,
    and zero humor always silences sarcasm.
    """
    explicit = {
        "kindness": tone_kindness,
        "directness": tone_directness,
        "humor": tone_humor,
        "sarcasm": tone_sarcasm,
    }
    if all(value is None for value in explicit.values()):
        return ""

    defaults = PERSONA_TONE_DEFAULTS[normalize_persona(persona)]
    levels = {}
    for key in TONE_SCALE_KEYS:
        provided = normalize_tone_level(explicit[key])
        levels[key] = provided if provided is not None else defaults[key]

    if humor_enabled is False:
        levels["humor"] = 0
        levels["sarcasm"] = 0
    if levels["humor"] == 0:
        levels["sarcasm"] = 0

    fragments = [
        f"{TONE_SCALE_LABELS[key]} {levels[key]}/100: {tone_descriptor(key, levels[key])}."
        for key in TONE_SCALE_KEYS
    ]
    fragments.append(
        "Показывай выбранный тон в каждом текстовом поле ответа, а не только в одном."
    )
    fragments.append(TONE_PRIORITY_RULE)
    return " ".join(fragments)


def build_manner_line(
    *,
    address_style: Optional[str] = None,
    response_length: Optional[str] = None,
    humor_enabled: Optional[bool] = None,
    user_name: Optional[str] = None,
    tone_kindness: Optional[int] = None,
    tone_directness: Optional[int] = None,
    tone_humor: Optional[int] = None,
    tone_sarcasm: Optional[int] = None,
    persona: Optional[str] = None,
) -> str:
    """Render the manner refinements, or nothing when the profile left them unset.

    An empty string is deliberate: the default profile must produce the same
    prompt bytes as before the filters existed.
    """
    tone_line = build_tone_line(
        persona=persona,
        tone_kindness=tone_kindness,
        tone_directness=tone_directness,
        tone_humor=tone_humor,
        tone_sarcasm=tone_sarcasm,
        humor_enabled=humor_enabled,
    )
    fragments = [
        _address_fragment(address_style, user_name),
        RESPONSE_LENGTHS[normalize_response_length(response_length)],
        HUMOR_OFF if humor_enabled is False else "",
        tone_line,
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
    tone_kindness: Optional[int] = None,
    tone_directness: Optional[int] = None,
    tone_humor: Optional[int] = None,
    tone_sarcasm: Optional[int] = None,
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
            tone_kindness=tone_kindness,
            tone_directness=tone_directness,
            tone_humor=tone_humor,
            tone_sarcasm=tone_sarcasm,
            persona=persona_key,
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
