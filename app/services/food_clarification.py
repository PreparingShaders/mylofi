"""Unobtrusive clarifying questions: validation, impact gate and state helpers.

The dish model may return an optional ``clarification`` block together with the
full analysis (the analysis always contains a complete estimate for the
assumed option). Everything here is pure and synchronous so the validator can
run inside the model cascade without touching the database:

* ``validate_clarification`` sanitises the model block, appends the server-owned
  "Не знаю" option, checks that the assumed estimate matches the main analysis,
  applies the impact gate (a question is only kept when the answer can move
  calories/fat/carbs materially) and lets a strong confirmed habit suppress it.
* ``public_clarification`` trims the stored state to the fields the client
  needs to render the question and answer it.
"""

from __future__ import annotations

import logging
import math
import re
from datetime import datetime
from typing import Any, Optional

from app.core.timeutils import utcnow
from app.services.ai_text import strip_emojis
from app.services.food_habits import HABIT_STRONG_CONFIRMATIONS, sanitize_attributes

logger = logging.getLogger(__name__)

# Impact gate: a question is kept unless the answer would change the estimate
# only negligibly. Spreads are max - min across the model's concrete options
# (the server-owned "Не знаю" option carries no estimate and is excluded).
# Calibrated on live outputs: a legitimate "butter vs butter+cheese" question
# for chicken Kiev had a 50 kcal / 4 g fat spread, so the old 80/6/10 gate
# silently dropped it. Thresholds are aligned with the prompt wording.
CLARIFY_MIN_KCAL_SPREAD = 40.0
CLARIFY_MIN_FAT_SPREAD = 3.0
CLARIFY_MIN_CARBS_SPREAD = 6.0
CLARIFY_MIN_PROTEIN_SPREAD = 6.0

# A strong confirmed habit is trusted by default; the question is skipped when
# even the worst case is below this higher bar.
HABIT_SKIP_KCAL_SPREAD = 150.0
HABIT_SKIP_FAT_SPREAD = 12.0

MAX_QUESTION_CHARS = 120
MAX_OPTION_LABEL_CHARS = 40
MAX_ASSUMPTION_LABEL_CHARS = 60
MIN_QUESTION_CHARS = 5
MAX_OPTIONS = 4
MIN_OPTIONS = 2

UNKNOWN_OPTION_ID = "unknown"
UNKNOWN_OPTION_LABEL = "Не знаю"

# Options the model sometimes adds on its own; the server always appends its
# own server-owned "unknown" option, so these are dropped from the model list.
_UNKNOWN_LIKE_RE = re.compile(
    r"^(не\s*знаю|не\s*уверен[а]?|затрудняюсь(?:\s+ответить)?|не\s*помню|хз|unknown|not\s+sure|skip)$",
    re.IGNORECASE,
)

ESTIMATE_LIMITS = {
    "calories": (0.0, 10000.0),
    "protein_g": (0.0, 1000.0),
    "fat_g": (0.0, 1000.0),
    "carbs_g": (0.0, 1500.0),
}


def _clean_text(value: Any, limit: int) -> str:
    if not isinstance(value, str):
        return ""
    text = strip_emojis(value).replace("\r", " ").replace("\n", " ")
    text = re.sub(r"\s+", " ", text).strip()
    # Strip a trailing question-mark-less fragment only by length, never mid
    # word: cut on a word boundary when the limit is exceeded.
    if len(text) > limit:
        text = text[:limit].rsplit(" ", 1)[0].rstrip(" ,.;:—-")
        if not text:
            text = value[:limit]
    return text.strip()


def _clean_number(value: Any) -> Optional[float]:
    if value is None or isinstance(value, bool):
        return None
    try:
        number = float(value)
    except (TypeError, ValueError):
        return None
    if not math.isfinite(number):
        return None
    return number


def validate_estimate(raw: Any) -> Optional[dict[str, float]]:
    """Validate a full per-option KBJU estimate; all four numbers are required."""
    if not isinstance(raw, dict):
        return None
    cleaned: dict[str, float] = {}
    for field, (low, high) in ESTIMATE_LIMITS.items():
        number = _clean_number(raw.get(field))
        if number is None or number < low or number > high:
            return None
        cleaned[field] = round(number, 1)
    return cleaned


def make_unknown_option() -> dict[str, Any]:
    """Server-owned fallback option, always appended last."""
    return {
        "id": UNKNOWN_OPTION_ID,
        "label": UNKNOWN_OPTION_LABEL,
        "attributes": {},
        "estimate": None,
        "is_unknown": True,
    }


def _analysis_numbers(analysis: dict[str, Any]) -> dict[str, float]:
    numbers: dict[str, float] = {}
    for field in ("calories", "protein_g", "fat_g", "carbs_g"):
        number = _clean_number(analysis.get(field))
        numbers[field] = number if number is not None else 0.0
    return numbers


def _estimate_matches_analysis(
    estimate: dict[str, float], analysis: dict[str, float]
) -> bool:
    """The assumed option must describe the same dish as the main analysis."""
    for field, base in analysis.items():
        diff = abs(float(estimate[field]) - float(base))
        if field == "calories":
            tolerance = max(60.0, 0.15 * float(base))
        else:
            tolerance = max(5.0, 0.15 * float(base))
        if diff > tolerance:
            return False
    return True


def _option_spreads(options: list[dict[str, Any]]) -> dict[str, float]:
    spreads: dict[str, float] = {}
    for field in ("calories", "fat_g", "carbs_g", "protein_g"):
        values = [
            float(option["estimate"][field])
            for option in options
            if isinstance(option.get("estimate"), dict) and field in option["estimate"]
        ]
        spreads[field] = round(max(values) - min(values), 1) if values else 0.0
    return spreads


def _matching_habit_option(
    options: list[dict[str, Any]], attributes: dict[str, Any]
) -> Optional[int]:
    """Index of the option that matches a strong confirmed habit attribute."""
    if not attributes:
        return None
    for index, option in enumerate(options):
        option_attrs = option.get("attributes") or {}
        for key, value in option_attrs.items():
            hint = attributes.get(key)
            if not isinstance(hint, dict):
                continue
            if (
                hint.get("strong")
                and hint.get("value") == value
                and int(hint.get("confirmations") or 0) >= HABIT_STRONG_CONFIRMATIONS
            ):
                return index
    return None


def snapshot_analysis(analysis: dict[str, Any]) -> dict[str, Any]:
    """Compact previous-analysis payload passed to the refine pass."""
    keys = (
        "dish_name",
        "dish_summary",
        "dish_description",
        "recommendation",
        "dish_key",
        "dish_attributes",
        "portion_g",
        "calories",
        "protein_g",
        "fat_g",
        "carbs_g",
        "fiber_g",
        "sugar_g",
        "sodium_mg",
        "tags",
        "quality_score",
        "quality_metrics",
        "components",
        "photo_box",
    )
    snapshot: dict[str, Any] = {}
    for key in keys:
        if key in analysis and analysis[key] is not None:
            snapshot[key] = analysis[key]
    return snapshot


def validate_clarification(
    raw: Any,
    analysis: dict[str, Any],
    *,
    allow_clarification: bool = True,
    habit_profiles: Optional[dict[str, dict[str, Any]]] = None,
    now: Optional[datetime] = None,
) -> tuple[Optional[dict[str, Any]], Optional[str]]:
    """Validate the model's clarification block and apply the impact gate.

    Returns ``(clarification, drop_reason)``. ``(None, None)`` means the model
    did not ask a question at all. Any invalid block is dropped with a reason
    instead of failing the whole meal analysis.
    """
    if not isinstance(raw, dict) or not raw.get("needed"):
        return None, None
    if not allow_clarification:
        return None, "disabled"

    question = _clean_text(raw.get("question"), MAX_QUESTION_CHARS)
    if len(question) < MIN_QUESTION_CHARS:
        return None, "invalid"

    raw_options = raw.get("options")
    if not isinstance(raw_options, list):
        return None, "invalid"

    options: list[dict[str, Any]] = []
    seen_labels: set[str] = set()
    for raw_option in raw_options:
        if not isinstance(raw_option, dict):
            continue
        label = _clean_text(raw_option.get("label"), MAX_OPTION_LABEL_CHARS)
        if not label or _UNKNOWN_LIKE_RE.match(label):
            continue
        label_key = label.casefold()
        if label_key in seen_labels:
            continue
        estimate = validate_estimate(raw_option.get("estimate"))
        if estimate is None:
            continue
        seen_labels.add(label_key)
        options.append(
            {
                "id": f"opt_{len(options)}",
                "label": label,
                "attributes": sanitize_attributes(raw_option.get("attributes")),
                "estimate": estimate,
                "is_unknown": False,
            }
        )
        if len(options) >= MAX_OPTIONS:
            break

    if len(options) < MIN_OPTIONS:
        return None, "invalid"

    try:
        assumed_index = int(raw.get("assumed_option"))
    except (TypeError, ValueError):
        return None, "invalid"
    if assumed_index < 0 or assumed_index >= len(options):
        return None, "invalid"

    numbers = _analysis_numbers(analysis)

    # --- habit prior: a strong confirmed attribute sets the default ----------
    dish_key = analysis.get("dish_key")
    profile = (habit_profiles or {}).get(dish_key) if isinstance(dish_key, str) else None
    habit_attributes = profile.get("attributes") if isinstance(profile, dict) else None
    habit_used = False
    habit_index: Optional[int] = None
    if isinstance(habit_attributes, dict):
        habit_index = _matching_habit_option(options, habit_attributes)

    if not _estimate_matches_analysis(options[assumed_index]["estimate"], numbers):
        # The assumed estimate disagrees with the main analysis. If a strong
        # habitual option *does* match the analysis, treat that mismatch as a
        # wrong assumed_option and recover using the habit as the default.
        if habit_index is not None and _estimate_matches_analysis(
            options[habit_index]["estimate"], numbers
        ):
            assumed_index = habit_index
            habit_used = True
        else:
            return None, "inconsistent"
    elif habit_index is not None:
        if habit_index == assumed_index:
            habit_used = True
        elif _estimate_matches_analysis(options[habit_index]["estimate"], numbers):
            # The main analysis is close enough to the habitual option to
            # treat it as the assumed default without a second call.
            assumed_index = habit_index
            habit_used = True

    spreads = _option_spreads(options)
    if habit_used and (
        spreads["calories"] < HABIT_SKIP_KCAL_SPREAD
        and spreads["fat_g"] < HABIT_SKIP_FAT_SPREAD
    ):
        return None, "habit_default"

    if (
        spreads["calories"] < CLARIFY_MIN_KCAL_SPREAD
        and spreads["fat_g"] < CLARIFY_MIN_FAT_SPREAD
        and spreads["carbs_g"] < CLARIFY_MIN_CARBS_SPREAD
        and spreads["protein_g"] < CLARIFY_MIN_PROTEIN_SPREAD
    ):
        return None, "low_impact"

    now_dt = now or utcnow()
    options.append(make_unknown_option())
    assumption_label = _clean_text(
        raw.get("assumption_label"), MAX_ASSUMPTION_LABEL_CHARS
    ) or options[assumed_index]["label"].lower()

    return (
        {
            "state": "pending",
            "question": question,
            "options": options,
            "assumed_option": options[assumed_index]["id"],
            "assumption_label": assumption_label,
            "habit_used": habit_used,
            "impact": {
                "kcal_spread": spreads["calories"],
                "fat_spread": spreads["fat_g"],
                "carbs_spread": spreads["carbs_g"],
                "protein_spread": spreads["protein_g"],
            },
            "asked_at": now_dt.isoformat(),
            "answer": None,
            "resolved_at": None,
            "refine_job_token": None,
            "previous_analysis": snapshot_analysis(analysis),
        },
        None,
    )


def public_clarification(payload: Any) -> Optional[dict[str, Any]]:
    """Reduce stored clarification state to the public card payload."""
    if isinstance(payload, str):
        import json

        try:
            payload = json.loads(payload)
        except (TypeError, ValueError):
            return None
    if not isinstance(payload, dict):
        return None
    state = payload.get("state")
    question = payload.get("question")
    if not isinstance(state, str) or not isinstance(question, str) or not question:
        return None
    options = []
    for option in payload.get("options") or []:
        if not isinstance(option, dict) or not option.get("id") or not option.get("label"):
            continue
        estimate = option.get("estimate")
        options.append(
            {
                "id": str(option["id"]),
                "label": str(option["label"]),
                "attributes": option.get("attributes")
                if isinstance(option.get("attributes"), dict)
                else {},
                "estimate": estimate if isinstance(estimate, dict) else None,
                "is_unknown": bool(option.get("is_unknown")),
            }
        )
    if not options:
        return None
    assumed = payload.get("assumed_option")
    if not isinstance(assumed, str) or not assumed:
        return None
    answer = payload.get("answer")
    impact = payload.get("impact")
    return {
        "state": state,
        "question": question,
        "options": options,
        "assumed_option": assumed,
        "assumption_label": payload.get("assumption_label"),
        "habit_used": bool(payload.get("habit_used")),
        "impact": impact if isinstance(impact, dict) else None,
        "answer": answer if isinstance(answer, dict) else None,
    }


def find_option(payload: dict[str, Any], option_id: str) -> Optional[dict[str, Any]]:
    if not isinstance(payload, dict):
        return None
    for option in payload.get("options") or []:
        if isinstance(option, dict) and option.get("id") == option_id:
            return option
    return None


class ClarificationError(Exception):
    """Domain error for the answer endpoint (mapped to HTTP status codes)."""

    def __init__(self, detail: str, status_code: int = 400):
        super().__init__(detail)
        self.detail = detail
        self.status_code = status_code


def select_clarification_answer(
    clarification: Optional[dict[str, Any]],
    option_id: str,
    text: Optional[str] = None,
    *,
    now: Optional[datetime] = None,
) -> dict[str, Any]:
    """Compute the next clarification state for a user's answer.

    Returns a new dict (the caller stores it back as JSON). Raises
    ``ClarificationError`` when the question is absent, already resolved, or
    the option id is unknown.
    """
    if not isinstance(clarification, dict):
        raise ClarificationError("У этого блюда нет уточняющего вопроса", 404)
    state = clarification.get("state")
    if state in ("refined", "answered_assumed", "refining"):
        raise ClarificationError("Уточнение уже обработано", 409)
    if state not in ("pending", "refine_failed"):
        raise ClarificationError("Уточнение недоступно", 409)

    option = find_option(clarification, option_id)
    if option is None:
        raise ClarificationError("Неизвестный вариант ответа", 422)

    now_dt = now or utcnow()
    is_unknown = bool(option.get("is_unknown")) or option_id == UNKNOWN_OPTION_ID
    is_assumed = option_id == clarification.get("assumed_option")

    answer = {
        "option_id": option_id,
        "label": option.get("label"),
        "attributes": option.get("attributes") or {},
        "is_unknown": is_unknown,
        "is_assumed": is_assumed,
        "text": _clean_text(text, 200) if text else None,
        "answered_at": now_dt.isoformat(),
    }
    if text and not answer["text"]:
        answer["text"] = None

    updated = dict(clarification)
    updated["answer"] = answer
    if is_unknown or is_assumed:
        updated["state"] = "answered_assumed"
        updated["resolved_at"] = now_dt.isoformat()
        updated["refine_job_token"] = None
    else:
        updated["state"] = "refining"
        updated["resolved_at"] = None
        updated["refine_job_token"] = None  # assigned by the service with a fresh UUID
    return updated


def build_refine_context(payload: dict[str, Any]) -> Optional[dict[str, Any]]:
    """Everything the refine prompt needs from the stored clarification."""
    if not isinstance(payload, dict):
        return None
    answer = payload.get("answer")
    if not isinstance(answer, dict):
        return None
    return {
        "question": payload.get("question"),
        "answer_label": answer.get("label"),
        "answer_text": answer.get("text"),
        "answer_attributes": answer.get("attributes") or {},
        "assumption_label": payload.get("assumption_label"),
        "previous_analysis": payload.get("previous_analysis") or {},
    }


def question_for_prompt(clarification: dict[str, Any]) -> str:
    """Short block describing the answered clarification for the refine prompt."""
    answer = clarification.get("answer") or {}
    lines = [
        f"Вопрос пользователю: {clarification.get('question', '')}",
        f"Ответ пользователя: {answer.get('label') or answer.get('option_id', '')}",
    ]
    if answer.get("text"):
        lines.append(f"Комментарий пользователя к ответу: {answer.get('text')}")
    attributes = answer.get("attributes") or {}
    if attributes:
        lines.append(
            "Подтверждённые свойства блюда: "
            + ", ".join(f"{key}={value}" for key, value in attributes.items())
        )
    return "\n".join(lines)


async def generate_clarification(
    analysis: dict[str, Any],
    *,
    user_notes: Optional[str] = None,
    habit_context: Optional[str] = None,
    habit_profiles: Optional[dict[str, dict[str, Any]]] = None,
    timeout: float = 20.0,
) -> tuple[Optional[dict[str, Any]], Optional[str]]:
    """Focused text-only clarification pass over an already computed analysis.

    Reuses the shared text cascade. Returns ``(clarification, drop_reason)``;
    a "no question needed" answer is ``(None, None)``. Model failures raise so
    the caller can fail-open (the meal keeps its analysis without a question).
    """
    from app.prompts.nutrition import build_clarification_prompt
    from app.services.ai_vision import run_text_cascade

    prompt = build_clarification_prompt(
        dish=analysis,
        user_notes=user_notes,
        habit_context=habit_context,
    )

    def validate(raw: Any) -> dict[str, Any]:
        if not isinstance(raw, dict) or "needed" not in raw:
            raise ValueError("Clarification response must be a JSON object with needed")
        if not raw.get("needed"):
            return {"clarification": None, "drop_reason": None}
        cleaned, reason = validate_clarification(
            raw,
            analysis,
            allow_clarification=True,
            habit_profiles=habit_profiles,
        )
        if cleaned is None and reason in ("invalid", "inconsistent"):
            # Malformed question: reject this model answer so the cascade can
            # try the next text model instead of silently losing the question.
            raise ValueError(f"Invalid clarification: {reason}")
        return {"clarification": cleaned, "drop_reason": reason}

    result = await run_text_cascade(
        prompt,
        validate,
        log_prefix="[AI Clarify]",
        timeout=timeout,
    )
    return result.get("clarification"), result.get("drop_reason")
