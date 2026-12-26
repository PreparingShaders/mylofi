import asyncio
import json
import logging
import math
import re
import time
from typing import Awaitable, Callable, Optional, Dict, Any, List
import httpx

from app.core.config import get_settings
from app.services.ai_telemetry import (
    new_trace_id,
    persist_cascade_attempts,
    provider_for_model,
    record_cascade_failure,
    task_from_prefix,
)

settings = get_settings()
logger = logging.getLogger(__name__)

from app.prompts.nutrition import build_dish_prompt  # noqa: E402,F401
from app.prompts.versions import (  # noqa: E402,F401
    DISH_PROMPT_VERSION,
    DISH_REFINE_PROMPT_VERSION,
)
from app.services.food_clarification import (  # noqa: E402
    generate_clarification,
    validate_clarification,
)
from app.services.food_habits import (  # noqa: E402
    normalize_dish_key,
    sanitize_attributes,
)
from app.services.ai_text import (  # noqa: E402,F401
    DEFAULT_PERSONA,
    EMOJI_PATTERN,
    GOAL_LABELS,
    MAX_PERSONA_TEXT_CHARS,
    MAX_USER_NOTES_CHARS,
    PERSONA_PROMPTS,
    SENTENCE_SPLIT_PATTERN,
    VERDICT_MAX_SENTENCES,
    VERDICT_MIN_SENTENCES,
    clamp_sentences,
    count_sentences,
    describe_goal,
    format_amount,
    normalise_score,
    normalize_persona,
    sanitize_persona_text,
    sanitize_user_notes,
    strip_emojis,
    strip_macro_numbers,
)

# Every single upstream call is bounded. Without a hard timeout a hanging
# worker keeps the background task (and the frontend poll loop) alive
# indefinitely, which is exactly the failure mode this module must not have.
MODEL_REQUEST_TIMEOUT = 90.0
MODEL_CONNECT_TIMEOUT = 30.0
# When the caller passes an overall cascade budget, attempts split it: a model
# only gets what is left, and a remainder below this floor is not worth a new
# attempt, so the cascade fails cleanly instead of being cancelled mid-request.
MIN_MODEL_ATTEMPT_TIMEOUT = 5.0
# Text-only answers are short, so one hanging text model must not consume the
# whole cascade budget: cap each attempt and leave time for the next fallback.
TEXT_MODEL_ATTEMPT_TIMEOUT = 40.0
# The focused text-only clarification pass runs after the photo analysis; the
# overall task budget is split so the main analysis keeps the larger share.
CLARIFICATION_PASS_TIMEOUT = 20.0

# WORKER_URL often carries a trailing slash from the env file.
WORKER_BASE_URL = (settings.WORKER_URL or "").rstrip("/")

# Room for the whole answer, not just the numbers: the JSON carries a verdict of
# 2-3 sentences plus a quality breakdown, and a tighter cap cut the response off
# mid-string, which threw away an otherwise complete analysis.
LLM_MAX_OUTPUT_TOKENS = 4096

# Priority order is deliberate: the first five are the fastest verified Gemini
# models, then the remaining working Gemini models, then the live free-vision
# OpenRouter tail. The list is verified against scripts/test_AI_model.py (which
# probes every model through the worker): retired/unserved slugs start answering
# 404 and burn cascade attempts past the client timeout, so only models that
# actually answered are listed here. All OpenRouter entries accept images, so
# run_text_cascade can reuse them.
UNIFIED_MODEL_CASCADE = [
    "gemini-3.5-flash-lite",
    "gemini-3.1-flash-lite-preview",
    "gemini-3.1-flash-lite",
    "gemini-2.5-flash-lite",
    "gemini-2.5-flash",
    "gemini-3.6-flash",
    "gemini-3-flash-preview",
    "gemini-flash-lite-latest",
    "particle-ai/particle-1:free",
    "nvidia/nemotron-3.5-super-vl:free",
    "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free",
]


def build_prompt(
    user_goal: Optional[str] = None,
    targets: Optional[Dict[str, Any]] = None,
    current_balance: Optional[Dict[str, Any]] = None,
    user_notes: Optional[str] = None,
    persona: Optional[str] = None,
    persona_custom_text: Optional[str] = None,
    meal_type: Optional[str] = None,
    address_style: Optional[str] = None,
    response_length: Optional[str] = None,
    humor_enabled: Optional[bool] = None,
    user_name: Optional[str] = None,
    trends: Optional[Dict[str, Any]] = None,
    tone_kindness: Optional[int] = None,
    tone_directness: Optional[int] = None,
    tone_humor: Optional[int] = None,
    tone_sarcasm: Optional[int] = None,
    today_meals: Optional[List[Dict[str, Any]]] = None,
    enable_clarification: bool = False,
    habit_context: Optional[str] = None,
    previous_analysis: Optional[Dict[str, Any]] = None,
    clarification_note: Optional[str] = None,
) -> str:
    """Backward-compatible wrapper around the versioned dish prompt builder."""
    return build_dish_prompt(
        user_goal=user_goal,
        targets=targets,
        current_balance=current_balance,
        user_notes=user_notes,
        persona=persona,
        persona_custom_text=persona_custom_text,
        meal_type=meal_type,
        address_style=address_style,
        response_length=response_length,
        humor_enabled=humor_enabled,
        user_name=user_name,
        trends=trends,
        tone_kindness=tone_kindness,
        tone_directness=tone_directness,
        tone_humor=tone_humor,
        tone_sarcasm=tone_sarcasm,
        today_meals=today_meals,
        enable_clarification=enable_clarification,
        habit_context=habit_context,
        previous_analysis=previous_analysis,
        clarification_note=clarification_note,
    )


def _strip_markdown_json(text: str) -> str:
    """Remove markdown code fences from LLM response."""
    text = text.strip()
    if text.startswith("```"):
        lines = text.split("\n")
        if lines[0].startswith("```"):
            lines = lines[1:]
        if lines and lines[-1].startswith("```"):
            lines = lines[:-1]
        text = "\n".join(lines)
    return text.strip()


def _extract_json_object(text: str) -> Optional[str]:
    """Pull the outermost {...} block out of a chatty model answer.

    Free models like to wrap the JSON in a sentence of prose, or to fence it
    somewhere the fence stripper above cannot reach ("Here is the JSON: {...}").
    Returns None when there is no balanced-looking object to try.
    """
    start = text.find("{")
    end = text.rfind("}")
    if start == -1 or end <= start:
        return None
    return text[start:end + 1]


def _close_truncated_json(text: str) -> Optional[str]:
    """Close a JSON object the model cut off mid-value.

    A response that runs into the output-token limit ends inside a string -
    `"ai_verdict": "Серьезно, ты собрался...` - so `json.loads` reports
    "Unterminated string" and the whole answer is thrown away even though every
    field before the cut is intact. The fragment is therefore finished here:
    terminate the open string, drop a dangling comma, and close whatever
    containers are still open. The verdict is clamped and trimmed downstream
    anyway, so a shortened one is worth keeping.

    Returns None when the text is not a simple truncation (no opening brace,
    already balanced, or a closer that matches nothing), leaving the caller to
    report the failure as before.
    """
    start = text.find("{")
    if start == -1:
        return None

    fragment = text[start:]
    stack = []
    in_string = False
    escaped = False

    for char in fragment:
        if in_string:
            if escaped:
                escaped = False
            elif char == "\\":
                escaped = True
            elif char == '"':
                in_string = False
            continue
        if char == '"':
            in_string = True
        elif char in "{[":
            stack.append("}" if char == "{" else "]")
        elif char in "}]":
            if not stack or stack[-1] != char:
                return None
            stack.pop()

    if not stack:
        return None

    repaired = fragment.rstrip()
    if in_string:
        # An odd run of trailing backslashes would escape the quote we add.
        trailing_slashes = len(repaired) - len(repaired.rstrip("\\"))
        if trailing_slashes % 2 == 1:
            repaired = repaired[:-1]
        repaired += '"'
    repaired = repaired.rstrip().rstrip(",")
    if repaired.endswith(":"):
        repaired += " null"
    return repaired + "".join(reversed(stack))


def _parse_llm_json(text: str) -> Dict[str, Any]:
    """Parse JSON from LLM response, handling markdown wrappers and truncation."""
    cleaned = _strip_markdown_json(text)
    try:
        return json.loads(cleaned)
    except json.JSONDecodeError:
        candidate = _extract_json_object(cleaned)
        if candidate is not None:
            try:
                return json.loads(candidate)
            except json.JSONDecodeError:
                pass
        repaired = _close_truncated_json(cleaned)
        if repaired is not None:
            try:
                parsed = json.loads(repaired)
            except json.JSONDecodeError:
                pass
            else:
                logger.warning(
                    "[AI Vision] LLM answer was cut off; kept the complete fields "
                    f"and closed the JSON ({len(cleaned)} chars)"
                )
                return parsed
        logger.error(f"Failed to parse JSON from LLM, raw: {text[:500]}")
        raise


def _sanitize_verdict(verdict: str) -> str:
    """Apply the verdict rules the model is asked for but cannot be trusted with.

    The prompt asks for 2-3 emoji-free sentences without macro figures; this
    enforces the rules a user would actually notice being broken - an emoji or a
    stray "720 ккал" on a meal card, and a verdict that runs on for a dozen
    sentences. It never adds content: a verdict that came back too short is left
    short rather than padded with filler.
    """
    cleaned = strip_emojis(re.sub(r"\s+", " ", verdict).strip())
    cleaned = strip_macro_numbers(cleaned)
    cleaned = re.sub(r"\s+", " ", cleaned).strip()
    if count_sentences(cleaned) > VERDICT_MAX_SENTENCES:
        cleaned = clamp_sentences(cleaned)
    if count_sentences(cleaned) < VERDICT_MIN_SENTENCES:
        logger.info(
            f"[AI Vision] ai_verdict is shorter than {VERDICT_MIN_SENTENCES} sentences: "
            f"{count_sentences(cleaned)}"
        )
    return cleaned


def _sanitize_dish_text(
    value: Any,
    *,
    max_sentences: int,
    strip_numbers: bool = True,
) -> str:
    """Clean one structured dish field the same way for every model.

    The field rules are part of the contract, not a suggestion: emojis are
    removed everywhere, macro figures are removed from the summary and the
    advice, and a field that runs past its sentence budget is cut at a sentence
    end. `dish_description` keeps its digits because a portion in grams is
    allowed there.
    """
    if not isinstance(value, str):
        return ""
    cleaned = strip_emojis(re.sub(r"\s+", " ", value).strip())
    if strip_numbers:
        cleaned = strip_macro_numbers(cleaned)
    cleaned = re.sub(r"\s+", " ", cleaned).strip()
    if count_sentences(cleaned) > max_sentences:
        cleaned = clamp_sentences(cleaned, max_sentences=max_sentences)
    return cleaned.strip()



def _is_gemini_model(model_name: str) -> bool:
    return model_name.startswith("gemini-")


async def _call_gemini(model_name: str, base64_img: str, client: httpx.AsyncClient, prompt: str) -> Dict[str, Any]:
    url = f"{WORKER_BASE_URL}/v1beta/models/{model_name}:generateContent?key={settings.GEMINI_API_KEY}"
    payload = {
        "contents": [{
            "parts": [
                {"text": prompt},
                {"inline_data": {"mime_type": "image/jpeg", "data": base64_img}}
            ]
        }],
        "generationConfig": {
            "temperature": 0.1,
            "maxOutputTokens": LLM_MAX_OUTPUT_TOKENS,
            "topP": 0.95,
            "topK": 40,
        }
    }
    payload_size = len(json.dumps(payload))
    logger.debug(
        f"[AI Vision] Calling Gemini vision: model={model_name}, "
        f"payload_bytes={payload_size}, base64_chars={len(base64_img)}, url={url}"
    )
    start = time.perf_counter()
    response = await client.post(url, json=payload)
    elapsed = time.perf_counter() - start
    logger.debug(
        f"[AI Vision] Gemini response: status={response.status_code}, "
        f"elapsed={elapsed:.2f}s, body_preview={response.text[:500]}"
    )
    response.raise_for_status()
    data = response.json()
    candidates = data.get("candidates", [])
    if not candidates:
        raise ValueError("Empty candidates from Gemini")
    text = candidates[0]["content"]["parts"][0]["text"]
    return _parse_llm_json(text)


async def _call_openrouter(model_name: str, base64_img: str, client: httpx.AsyncClient, prompt: str) -> Dict[str, Any]:
    url = f"{WORKER_BASE_URL}/v1/chat/completions"
    headers = {
        "Authorization": f"Bearer {settings.OPEN_ROUTER_API_KEY}",
        "Content-Type": "application/json",
    }
    payload = {
        "model": model_name,
        "messages": [{
            "role": "user",
            "content": [
                {"type": "text", "text": prompt},
                {"type": "image_url", "image_url": {"url": f"data:image/jpeg;base64,{base64_img}"}}
            ]
        }],
        "temperature": 0.1,
        "max_tokens": LLM_MAX_OUTPUT_TOKENS,
        "top_p": 0.95,
    }
    payload_size = len(json.dumps(payload))
    logger.debug(
        f"[AI Vision] Calling OpenRouter vision: model={model_name}, "
        f"payload_bytes={payload_size}, base64_chars={len(base64_img)}, url={url}"
    )
    start = time.perf_counter()
    response = await client.post(url, headers=headers, json=payload)
    elapsed = time.perf_counter() - start
    logger.debug(
        f"[AI Vision] OpenRouter response: status={response.status_code}, "
        f"elapsed={elapsed:.2f}s, body_preview={response.text[:500]}"
    )
    response.raise_for_status()
    data = response.json()
    choices = data.get("choices", [])
    if not choices:
        raise ValueError("Empty choices from OpenRouter")
    text = choices[0]["message"]["content"]
    return _parse_llm_json(text)


# Text-only twins of the two calls above. Same endpoints, same credentials, same
# parsing - the only difference is that there is no image part in the payload, so
# the daily summary can reuse this cascade instead of growing a second list of
# models, timeouts and fallbacks next to the vision one.
async def _call_gemini_text(model_name: str, client: httpx.AsyncClient, prompt: str) -> Dict[str, Any]:
    url = f"{WORKER_BASE_URL}/v1beta/models/{model_name}:generateContent?key={settings.GEMINI_API_KEY}"
    payload = {
        "contents": [{"parts": [{"text": prompt}]}],
        "generationConfig": {
            "temperature": 0.1,
            "maxOutputTokens": LLM_MAX_OUTPUT_TOKENS,
            "topP": 0.95,
            "topK": 40,
        }
    }
    logger.debug(
        f"[AI Summary] Calling Gemini text: model={model_name}, "
        f"prompt_size={len(prompt)} chars, timeout={MODEL_REQUEST_TIMEOUT}s"
    )
    response = await client.post(url, json=payload)
    response.raise_for_status()
    data = response.json()
    candidates = data.get("candidates", [])
    if not candidates:
        raise ValueError("Empty candidates from Gemini")
    text = candidates[0]["content"]["parts"][0]["text"]
    return _parse_llm_json(text)


async def _call_openrouter_text(model_name: str, client: httpx.AsyncClient, prompt: str) -> Dict[str, Any]:
    url = f"{WORKER_BASE_URL}/v1/chat/completions"
    headers = {
        "Authorization": f"Bearer {settings.OPEN_ROUTER_API_KEY}",
        "Content-Type": "application/json",
    }
    payload = {
        "model": model_name,
        "messages": [{"role": "user", "content": prompt}],
        "temperature": 0.1,
        "max_tokens": LLM_MAX_OUTPUT_TOKENS,
        "top_p": 0.95,
    }
    logger.debug(
        f"[AI Summary] Calling OpenRouter text: model={model_name}, "
        f"prompt_size={len(prompt)} chars, timeout={MODEL_REQUEST_TIMEOUT}s"
    )
    response = await client.post(url, headers=headers, json=payload)
    response.raise_for_status()
    data = response.json()
    choices = data.get("choices", [])
    if not choices:
        raise ValueError("Empty choices from OpenRouter")
    text = choices[0]["message"]["content"]
    return _parse_llm_json(text)


REQUIRED_FIELDS = [
    "dish_name", "calories", "protein_g", "fat_g", "carbs_g",
    "fiber_g", "sugar_g", "sodium_mg", "tags", "quality_score",
    "quality_metrics",
]

COMPONENT_DOMINANT_ALIASES = {
    "protein": "protein",
    "белок": "protein",
    "белки": "protein",
    "protein_g": "protein",
    "fat": "fat",
    "жир": "fat",
    "жиры": "fat",
    "fat_g": "fat",
    "carbs": "carbs",
    "carb": "carbs",
    "carbohydrates": "carbs",
    "углеводы": "carbs",
    "carbohydrate": "carbs",
    "carbs_g": "carbs",
    "mixed": "mixed",
    "mix": "mixed",
    "смешанный": "mixed",
}
MAX_COMPONENTS = 5


def _sanitize_components(raw: Any, calories: float) -> List[Dict[str, Any]]:
    """Validate the optional per-component calorie breakdown.

    The breakdown is a card nicety, never a reason to reject an analysis or
    fail a meal: anything malformed is dropped and the meal simply renders
    without the overlay. A single row is kept for homogeneous dishes (cottage
    cheese, porridge, a smoothie) - the UI renders it without a duplicate
    "Итого" line. Multi-row breakdowns must add up to the dish total (within a
    generous model-error band); the small residual is applied to the largest
    row so the numbers shown on the card always sum to the figure in the ring.
    """
    if not isinstance(raw, list):
        return []
    target = int(round(float(calories or 0)))
    if target <= 0:
        return []

    cleaned: List[Dict[str, Any]] = []
    seen = set()
    for item in raw:
        if not isinstance(item, dict):
            continue
        raw_name = item.get("name")
        if not isinstance(raw_name, str):
            continue
        name = re.sub(r"\s+", " ", strip_emojis(raw_name)).strip()
        name = name.strip(" .,;:—-")
        if not name:
            continue
        name = name[:48].rstrip()
        key = name.casefold()
        if key in seen:
            continue
        raw_kcal = item.get("kcal")
        if raw_kcal is None or isinstance(raw_kcal, bool):
            continue
        try:
            kcal = float(raw_kcal)
        except (TypeError, ValueError):
            continue
        if not math.isfinite(kcal) or kcal <= 0 or kcal > 10000:
            continue
        kcal_int = int(round(kcal))
        if kcal_int <= 0:
            continue
        raw_dominant = item.get("dominant")
        dominant_key = (
            str(raw_dominant).strip().lower() if isinstance(raw_dominant, str) else ""
        )
        dominant = COMPONENT_DOMINANT_ALIASES.get(dominant_key, "mixed")
        seen.add(key)
        cleaned.append({"name": name, "kcal": float(kcal_int), "dominant": dominant})

    if not cleaned:
        return []
    # Keep the biggest components if a chatty model returned more than five.
    if len(cleaned) > MAX_COMPONENTS:
        cleaned = sorted(cleaned, key=lambda item: item["kcal"], reverse=True)[:MAX_COMPONENTS]

    total = sum(item["kcal"] for item in cleaned)
    tolerance = max(25.0, target * 0.10)
    if abs(total - target) > tolerance:
        return []

    residual = float(target) - total
    if abs(residual) >= 0.5:
        largest = max(cleaned, key=lambda item: item["kcal"])
        adjusted = largest["kcal"] + residual
        if adjusted <= 0:
            return []
        largest["kcal"] = float(adjusted)
    return cleaned


def _sanitize_photo_box(raw: Any) -> Optional[Dict[str, float]]:
    """Normalise the model's plate/food bounding box to fractions (0..1).

    The prompt asks for a 0-1000 grid with named corners; a lenient model
    answering 0-100 percentages is scaled too, and a bare 4-item list is read
    in the documented x1,y1,x2,y2 order. Anything malformed returns None so
    the card simply keeps its cover crop.
    """
    if isinstance(raw, dict):
        raw_coords = [raw.get("x1"), raw.get("y1"), raw.get("x2"), raw.get("y2")]
    elif isinstance(raw, (list, tuple)) and len(raw) == 4:
        raw_coords = list(raw)
    else:
        return None
    if any(isinstance(value, bool) for value in raw_coords):
        return None
    try:
        x1, y1, x2, y2 = (float(value) for value in raw_coords)
    except (TypeError, ValueError):
        return None
    if not all(math.isfinite(value) for value in (x1, y1, x2, y2)):
        return None
    # Accept a 0-100 percentage answer from a lenient model as well as 0-1000.
    if max(abs(x1), abs(y1), abs(x2), abs(y2)) <= 100.0:
        x1, y1, x2, y2 = (value * 10.0 for value in (x1, y1, x2, y2))
    left, right = sorted((max(0.0, min(1000.0, x1)), max(0.0, min(1000.0, x2))))
    top, bottom = sorted((max(0.0, min(1000.0, y1)), max(0.0, min(1000.0, y2))))
    if right - left < 50.0 or bottom - top < 50.0:
        return None
    return {
        "x1": left / 1000.0,
        "y1": top / 1000.0,
        "x2": right / 1000.0,
        "y2": bottom / 1000.0,
    }


def compute_photo_focus_css(
    box: Optional[Dict[str, float]],
    width: int,
    height: int,
) -> Optional[Dict[str, float]]:
    """Turn a normalised plate box into CSS cover-crop values for the square hero.

    Returns `x`/`y` (background-position %, 0..100) and `width`/`height`
    (background-size %, relative to the hero box) that centre a square crop on
    the box. The crop never zooms out beyond the normal cover scale and caps
    zoom at 1.6x so a too-tight model box cannot turn the dish into a blurry
    fragment.
    """
    if not isinstance(box, dict) or width <= 0 or height <= 0:
        return None
    try:
        x1 = float(box["x1"])
        y1 = float(box["y1"])
        x2 = float(box["x2"])
        y2 = float(box["y2"])
    except (KeyError, TypeError, ValueError):
        return None
    if not all(math.isfinite(value) for value in (x1, y1, x2, y2)):
        return None
    x1, y1 = max(0.0, min(1.0, x1)), max(0.0, min(1.0, y1))
    x2, y2 = max(0.0, min(1.0, x2)), max(0.0, min(1.0, y2))
    if x2 <= x1 or y2 <= y1:
        return None

    box_w = (x2 - x1) * width
    box_h = (y2 - y1) * height
    center_x = (x1 + x2) * 0.5 * width
    center_y = (y1 + y2) * 0.5 * height

    cover_side = float(min(width, height))
    side = max(box_w, box_h) * 1.06
    # Keep the plate readable: zoom at most 1.6x relative to the cover crop.
    side = max(side, cover_side / 1.6)
    side = min(side, cover_side)

    left = max(0.0, min(width - side, center_x - side * 0.5))
    top = max(0.0, min(height - side, center_y - side * 0.5))

    pos_x = 0.5 if width <= side else left / (width - side)
    pos_y = 0.5 if height <= side else top / (height - side)
    return {
        "x": round(max(0.0, min(1.0, pos_x)) * 100.0, 1),
        "y": round(max(0.0, min(1.0, pos_y)) * 100.0, 1),
        "width": round((width / side) * 100.0, 1),
        "height": round((height / side) * 100.0, 1),
    }


def _validate_analysis(
    result: Dict[str, Any],
    *,
    allow_clarification: bool = True,
    habit_profiles: Optional[Dict[str, Dict[str, Any]]] = None,
) -> Dict[str, Any]:
    """Check the model answer is a usable nutrition payload and normalise ranges.

    Raising here keeps a malformed answer inside the cascade: the caller treats
    it like any other model failure and moves on to the next model.

    ``allow_clarification`` switches the optional clarifying-question block on;
    ``habit_profiles`` maps dish_key -> confirmed attributes so a strong habit
    can supply the assumed option and suppress a low-impact question. A dropped
    or invalid clarification never fails the meal: the reason is stashed in
    ``clarification_drop_reason`` for telemetry and the analysis is kept.
    """
    if not isinstance(result, dict):
        raise ValueError(f"Response must be a JSON object, got {type(result).__name__}")

    for field in REQUIRED_FIELDS:
        if field not in result:
            raise ValueError(f"Missing required field: {field}")

    # Validate the nutrition numbers here, not later in the background task:
    # a null/"62 г"/NaN/negative value must reject this model answer and let
    # the cascade try the next model instead of failing the meal or poisoning
    # the daily totals with impossible values.
    numeric_limits = {
        "calories": (0.0, 10000.0),
        "protein_g": (0.0, 1000.0),
        "fat_g": (0.0, 1000.0),
        "carbs_g": (0.0, 1500.0),
        "fiber_g": (0.0, 500.0),
        "sugar_g": (0.0, 1000.0),
        "sodium_mg": (0.0, 50000.0),
    }
    for field, (low, high) in numeric_limits.items():
        raw = result.get(field)
        if raw is None or isinstance(raw, bool):
            raise ValueError(f"{field} must be a finite number")
        try:
            number = float(raw)
        except (TypeError, ValueError):
            raise ValueError(f"{field} must be a finite number")
        if not math.isfinite(number) or number < low or number > high:
            raise ValueError(f"{field} is out of range")
        result[field] = number

    # Calories must roughly agree with the macro sum (4P + 9F + 4C). Allow
    # rounding, fiber/alcohol differences and model estimation error.
    macro_kcal = (
        result["protein_g"] * 4.0
        + result["fat_g"] * 9.0
        + result["carbs_g"] * 4.0
    )
    if result["calories"] > 0 and macro_kcal > 0:
        tolerance = max(80.0, result["calories"] * 0.25)
        if abs(macro_kcal - result["calories"]) > tolerance:
            raise ValueError("calories do not match the macro sum")

    # `tags` is stored as JSON and later validated as List[str] by the response
    # schema. A model that answers a bare string or a list of numbers used to
    # poison the meal: every later read of that card and its day answered 500.
    tags = result.get("tags")
    if not isinstance(tags, list) or any(not isinstance(tag, str) for tag in tags):
        raise ValueError("tags must be a list of strings")

    result["quality_score"] = normalise_score(result["quality_score"])

    qm = result.get("quality_metrics", [])
    if not isinstance(qm, list):
        raise ValueError("quality_metrics must be a list")
    for item in qm:
        if not isinstance(item, dict) or "label" not in item or "score" not in item:
            raise ValueError("Each quality_metric must have label and score")
        item["score"] = normalise_score(item["score"], low=0.0)
    # The card shows exactly three fixed criteria; a chatty model returning a
    # fourth would only add a "+1" chip next to them, so keep the first three.
    result["quality_metrics"] = qm[:3]

    # Optional per-component calorie breakdown and dish-centre hint for the
    # photo overlay. Bad rows are dropped instead of rejecting the analysis.
    result["components"] = _sanitize_components(result.get("components"), result["calories"])
    result["photo_box"] = _sanitize_photo_box(result.get("photo_box"))

    summary = _sanitize_dish_text(result.get("dish_summary"), max_sentences=1)
    description = _sanitize_dish_text(
        result.get("dish_description"), max_sentences=3, strip_numbers=False
    )
    recommendation = _sanitize_dish_text(result.get("recommendation"), max_sentences=1)

    legacy = result.get("ai_verdict")
    legacy_verdict = (
        _sanitize_verdict(legacy)
        if isinstance(legacy, str) and legacy.strip()
        else ""
    )

    # Old models answered with ai_verdict only. Keep that payload usable by
    # splitting it into the two structured fields the card now renders: the
    # first sentence is the summary, the rest is the advice.
    if (not summary or not recommendation) and legacy_verdict:
        sentences = [
            sentence
            for sentence in SENTENCE_SPLIT_PATTERN.split(legacy_verdict)
            if sentence.strip()
        ]
        if not summary and sentences:
            summary = sentences[0].strip()
        if not recommendation and len(sentences) > 1:
            recommendation = " ".join(sentences[1:]).strip()

    if not summary:
        raise ValueError("dish_summary must be a non-empty string")
    if not recommendation and not legacy_verdict:
        raise ValueError("recommendation must be a non-empty string")

    # Prefer a verdict the model wrote itself (it may be legacy-shaped); build
    # the compatibility text only when it did not. Either path ends sanitised,
    # so old clients keep receiving ai_verdict.
    verdict = legacy_verdict or _sanitize_verdict(f"{summary} {recommendation}")
    if not verdict.strip():
        raise ValueError("ai_verdict is empty after sanitizing")

    result["dish_summary"] = summary
    result["dish_description"] = description or None
    result["recommendation"] = recommendation or None
    result["ai_verdict"] = verdict

    # --- dish identity (habits) --------------------------------------------
    result["dish_key"] = normalize_dish_key(result.get("dish_key"), result.get("dish_name"))
    result["dish_attributes"] = sanitize_attributes(result.get("dish_attributes"))
    # Deterministic guardrail for the quality score: a deep-fried or heavily
    # processed dish cannot be presented as a "normal choice" (6+) just because
    # it contains protein. Rubric band 4.0-5.9 is "спорный выбор"; cap at 5.5
    # so even a generous model answer lands in the right band and UI label.
    if (
        result["dish_attributes"].get("cooking") == "deep_fried"
        or result["dish_attributes"].get("processed") is True
    ):
        result["quality_score"] = min(float(result["quality_score"]), 5.5)
    raw_portion = result.get("portion_g")
    portion_g: Optional[float] = None
    if raw_portion is not None and not isinstance(raw_portion, bool):
        try:
            number = float(raw_portion)
        except (TypeError, ValueError):
            number = float("nan")
        if math.isfinite(number) and 0.0 < number <= 5000.0:
            portion_g = round(number, 1)
    result["portion_g"] = portion_g

    # --- optional clarifying question --------------------------------------
    cleaned_clarification, drop_reason = validate_clarification(
        result.get("clarification"),
        result,
        allow_clarification=allow_clarification,
        habit_profiles=habit_profiles,
    )
    result["clarification"] = cleaned_clarification
    result["clarification_drop_reason"] = drop_reason

    return result


async def _run_cascade(
    call_model: Callable[[str, httpx.AsyncClient], Awaitable[Dict[str, Any]]],
    validate: Callable[[Dict[str, Any]], Dict[str, Any]],
    log_prefix: str = "[AI Vision]",
    timeout: Optional[float] = None,
    per_attempt_timeout: Optional[float] = None,
) -> Dict[str, Any]:
    """Walk UNIFIED_MODEL_CASCADE until one model returns a usable payload.

    `call_model` performs the request for a single model and `validate` checks
    and normalises its answer. A `validate` that raises is treated like any other
    model failure: the cascade moves on to the next model, so one chatty free
    model cannot cost the user their analysis.

    `timeout` bounds the cascade as a whole. Each attempt is capped at what is
    left of that budget and never more than `per_attempt_timeout` (or
    MODEL_REQUEST_TIMEOUT when unset), so a slow first model consumes its own
    attempt and the fallbacks still get a chance instead of an outer
    `asyncio.wait_for` cancelling the whole loop mid-request.

    Credential checks, the hard per-call timeouts and the error classification
    live here so the vision and the text-only callers fail the same way and log
    under the same prefix.

    Telemetry: every attempt is remembered in memory and flushed to
    ``ai_call_logs`` in one transaction at the end of the walk (the last row
    carries the end-to-end latency and attempt count). A finished walk without
    an answer additionally writes one ``error_logs`` row. Persistence is
    best-effort and can never fail the cascade.
    """
    last_error: Optional[BaseException] = None
    skipped: List[str] = []
    attempted = 0
    deadline = time.monotonic() + timeout if timeout is not None else None
    budget_exhausted = False
    max_attempt_timeout = MODEL_REQUEST_TIMEOUT
    if per_attempt_timeout is not None:
        max_attempt_timeout = max(
            MIN_MODEL_ATTEMPT_TIMEOUT,
            min(MODEL_REQUEST_TIMEOUT, per_attempt_timeout),
        )

    task = task_from_prefix(log_prefix)
    trace_id = new_trace_id()
    cascade_started = time.perf_counter()
    attempts_log: List[Dict[str, Any]] = []

    def remember_attempt(
        model_name: str,
        attempt_no: int,
        started_at: float,
        success: bool,
        *,
        error_type: Optional[str] = None,
        error_message: Optional[str] = None,
        status_code: Optional[int] = None,
    ) -> None:
        attempts_log.append(
            {
                "model": model_name,
                "provider": provider_for_model(model_name),
                "attempt": attempt_no,
                "success": success,
                "duration_ms": int((time.perf_counter() - started_at) * 1000),
                "error_type": error_type,
                "error_message": (error_message or None) and str(error_message)[:1000],
                "status_code": status_code,
            }
        )

    async def flush_telemetry() -> None:
        await persist_cascade_attempts(
            trace_id=trace_id,
            task=task,
            attempts=attempts_log,
            total_ms=int((time.perf_counter() - cascade_started) * 1000),
            attempts_count=attempted,
        )

    request_timeout = httpx.Timeout(
        MODEL_REQUEST_TIMEOUT,
        connect=MODEL_CONNECT_TIMEOUT,
    )
    limits = httpx.Limits(max_connections=1, max_keepalive_connections=1)

    async with httpx.AsyncClient(timeout=request_timeout, limits=limits) as client:
        for model_name in UNIFIED_MODEL_CASCADE:
            is_gemini = _is_gemini_model(model_name)
            required_key = settings.GEMINI_API_KEY if is_gemini else settings.OPEN_ROUTER_API_KEY
            if not required_key:
                skipped.append(model_name)
                logger.warning(
                    f"{log_prefix} Skipping {model_name}: "
                    f"{'GEMINI_API_KEY' if is_gemini else 'OPEN_ROUTER_API_KEY'} not set"
                )
                continue

            attempt_timeout = max_attempt_timeout
            if deadline is not None:
                remaining = deadline - time.monotonic()
                if remaining <= MIN_MODEL_ATTEMPT_TIMEOUT:
                    budget_exhausted = True
                    logger.warning(
                        f"{log_prefix} Overall budget {timeout:g}s exhausted "
                        f"before trying {model_name}"
                    )
                    break
                attempt_timeout = min(max_attempt_timeout, remaining)

            attempted += 1
            started = time.perf_counter()
            try:
                logger.info(
                    f"{log_prefix} Trying model {model_name} "
                    f"(attempt {attempted}/{len(UNIFIED_MODEL_CASCADE)})"
                )
                result = validate(
                    await asyncio.wait_for(
                        call_model(model_name, client), timeout=attempt_timeout
                    )
                )
                elapsed = time.perf_counter() - started
                remember_attempt(model_name, attempted, started, True)
                await flush_telemetry()
                logger.info(f"{log_prefix} Success with {model_name} in {elapsed:.1f}s")
                return result

            except asyncio.CancelledError:
                remember_attempt(
                    model_name,
                    attempted,
                    started,
                    False,
                    error_type="cancelled",
                    error_message="cascade was cancelled",
                )
                await flush_telemetry()
                raise
            except asyncio.TimeoutError as e:
                last_error = e
                elapsed = time.perf_counter() - started
                remember_attempt(
                    model_name,
                    attempted,
                    started,
                    False,
                    error_type="timeout",
                    error_message=str(e) or f"cut off after {attempt_timeout:g}s",
                )
                logger.warning(
                    f"{log_prefix} {model_name} cut off after {elapsed:.1f}s "
                    f"(attempt budget {attempt_timeout:.1f}s): {str(e) or type(e).__name__}"
                )
                continue
            except httpx.HTTPStatusError as e:
                last_error = e
                status = e.response.status_code
                elapsed = time.perf_counter() - started
                remember_attempt(
                    model_name,
                    attempted,
                    started,
                    False,
                    error_type="credentials" if status in (401, 403) else "http_status",
                    error_message=f"HTTP {status}: {e.response.text[:200]}",
                    status_code=status,
                )
                logger.warning(
                    f"{log_prefix} {model_name} failed after {elapsed:.1f}s "
                    f"with HTTP {status}: {e.response.text[:200]}"
                )
                if status in (401, 403):
                    logger.error(
                        f"{log_prefix} {model_name} rejected credentials "
                        f"({'GEMINI_API_KEY' if is_gemini else 'OPEN_ROUTER_API_KEY'} is invalid)"
                    )
                continue
            except (
                httpx.ConnectTimeout,
                httpx.ReadTimeout,
                httpx.WriteTimeout,
                httpx.PoolTimeout,
            ) as e:
                last_error = e
                elapsed = time.perf_counter() - started
                remember_attempt(
                    model_name,
                    attempted,
                    started,
                    False,
                    error_type="timeout",
                    error_message=f"{type(e).__name__}: {e}",
                )
                logger.warning(
                    f"{log_prefix} {model_name} timed out after {elapsed:.1f}s "
                    f"({type(e).__name__}, connect={MODEL_CONNECT_TIMEOUT}s, "
                    f"request={MODEL_REQUEST_TIMEOUT}s): {e}"
                )
                continue
            except (httpx.RemoteProtocolError, httpx.LocalProtocolError) as e:
                last_error = e
                elapsed = time.perf_counter() - started
                remember_attempt(
                    model_name,
                    attempted,
                    started,
                    False,
                    error_type="protocol",
                    error_message=f"{type(e).__name__}: {e}",
                )
                logger.warning(
                    f"{log_prefix} {model_name} protocol error after {elapsed:.1f}s "
                    f"({type(e).__name__}): {e}"
                )
                continue
            except httpx.RequestError as e:
                last_error = e
                elapsed = time.perf_counter() - started
                remember_attempt(
                    model_name,
                    attempted,
                    started,
                    False,
                    error_type="network",
                    error_message=f"{type(e).__name__}: {e}",
                )
                logger.warning(
                    f"{log_prefix} {model_name} request failed after {elapsed:.1f}s "
                    f"({type(e).__name__}): {e}"
                )
                continue
            except (ValueError, KeyError, TypeError, IndexError, json.JSONDecodeError) as e:
                last_error = e
                elapsed = time.perf_counter() - started
                remember_attempt(
                    model_name,
                    attempted,
                    started,
                    False,
                    error_type="invalid_response",
                    error_message=f"{type(e).__name__}: {e}",
                )
                logger.warning(
                    f"{log_prefix} {model_name} returned an unusable response after {elapsed:.1f}s: {e}"
                )
                continue
            except Exception as e:
                last_error = e
                elapsed = time.perf_counter() - started
                remember_attempt(
                    model_name,
                    attempted,
                    started,
                    False,
                    error_type="unexpected",
                    error_message=f"{type(e).__name__}: {e}",
                )
                logger.exception(
                    f"{log_prefix} Unexpected error from {model_name} after {elapsed:.1f}s"
                )
                continue

    await flush_telemetry()
    detail = f"{type(last_error).__name__}: {last_error}" if last_error else "no error captured"
    if budget_exhausted:
        message = (
            f"Overall budget {timeout:g}s exhausted after {attempted} attempt(s). "
            f"Last error -> {detail}"
        )
        await record_cascade_failure(
            trace_id=trace_id,
            task=task,
            message=message,
            attempts=attempts_log,
            kind="ai_budget_exhausted",
            extra_details={"budget_seconds": timeout, "log_prefix": log_prefix},
        )
        raise TimeoutError(message)
    if attempted == 0:
        skipped_detail = ", ".join(skipped) or "cascade is empty"
        message = (
            f"No model was attempted: every model in the cascade was skipped ({skipped_detail}). "
            "Check GEMINI_API_KEY / OPEN_ROUTER_API_KEY and WORKER_URL."
        )
        await record_cascade_failure(
            trace_id=trace_id,
            task=task,
            message=message,
            attempts=attempts_log,
            kind="ai_misconfigured",
            extra_details={"skipped": skipped, "log_prefix": log_prefix},
        )
        raise RuntimeError(message)
    message = f"All {attempted} attempted models failed. Last error -> {detail}"
    await record_cascade_failure(
        trace_id=trace_id,
        task=task,
        message=message,
        attempts=attempts_log,
        kind="ai_cascade_failed",
        extra_details={"log_prefix": log_prefix},
    )
    raise RuntimeError(message)


async def run_text_cascade(
    prompt: str,
    validate: Callable[[Dict[str, Any]], Dict[str, Any]],
    log_prefix: str = "[AI Summary]",
    timeout: Optional[float] = None,
    per_attempt_timeout: Optional[float] = TEXT_MODEL_ATTEMPT_TIMEOUT,
) -> Dict[str, Any]:
    """Run the same cascade as the photo analysis, without an image.

    Text-only tasks (the daily recap) reuse the vision model list rather than
    keeping their own: one place decides which models exist, which key each of
    them needs and how long it may take. An optional `timeout` is the overall
    budget for the whole cascade, split across attempts; each attempt is capped
    at `per_attempt_timeout` so a hanging model leaves time for a fallback.

    Raises RuntimeError only once every model has failed, exactly like
    `analyze_meal_photo`; raises TimeoutError when the overall budget is spent.
    """
    if not settings.WORKER_URL:
        raise ValueError("WORKER_URL not configured")

    def call_model(model_name: str, client: httpx.AsyncClient) -> Awaitable[Dict[str, Any]]:
        if _is_gemini_model(model_name):
            return _call_gemini_text(model_name, client, prompt)
        return _call_openrouter_text(model_name, client, prompt)

    return await _run_cascade(
        call_model,
        validate,
        log_prefix,
        timeout=timeout,
        per_attempt_timeout=per_attempt_timeout,
    )


async def analyze_meal_photo(
    base64_img: str,
    user_goal: Optional[str] = None,
    targets: Optional[Dict[str, Any]] = None,
    current_balance: Optional[Dict[str, Any]] = None,
    user_notes: Optional[str] = None,
    persona: Optional[str] = None,
    persona_custom_text: Optional[str] = None,
    meal_type: Optional[str] = None,
    address_style: Optional[str] = None,
    response_length: Optional[str] = None,
    humor_enabled: Optional[bool] = None,
    user_name: Optional[str] = None,
    trends: Optional[Dict[str, Any]] = None,
    tone_kindness: Optional[int] = None,
    tone_directness: Optional[int] = None,
    tone_humor: Optional[int] = None,
    tone_sarcasm: Optional[int] = None,
    today_meals: Optional[List[Dict[str, Any]]] = None,
    timeout: Optional[float] = None,
    enable_clarification: bool = False,
    habit_context: Optional[str] = None,
    habit_profiles: Optional[Dict[str, Dict[str, Any]]] = None,
    previous_analysis: Optional[Dict[str, Any]] = None,
    clarification_note: Optional[str] = None,
    allow_clarification: Optional[bool] = None,
) -> Dict[str, Any]:
    """
    Analyze meal photo using cascading model fallback.
    Returns parsed nutrition data with quality_score, quality_metrics and ai_verdict.

    `user_notes` is the comment the user typed when adding the meal: context the
    photo cannot carry (portion, hidden oil, what the dish actually was).
    `persona` / `persona_custom_text` set the voice of ai_verdict; an unknown
    persona falls back to the default one instead of failing the analysis.
    `timeout` is the overall budget for the whole cascade, split across attempts.

    `enable_clarification` allows the optional clarifying-question block (the
    impact gate in ``validate_clarification`` decides whether the question is
    kept). ``habit_context`` is the compact habit block for the prompt and
    ``habit_profiles`` the structured map for the gate. When
    ``previous_analysis`` + ``clarification_note`` are passed this is the refine
    pass: a new question is forbidden and the result is stamped with the refine
    prompt version.

    Raises RuntimeError only once every model in the cascade has failed, so the
    caller always gets either a valid payload or an actionable error.
    """
    if not settings.WORKER_URL:
        raise ValueError("WORKER_URL not configured")

    is_refine = previous_analysis is not None or bool(clarification_note)
    allow_question = (not is_refine) if allow_clarification is None else bool(allow_clarification)
    if is_refine:
        allow_question = False

    prompt = build_prompt(
        user_goal,
        targets,
        current_balance,
        user_notes,
        persona,
        persona_custom_text,
        meal_type,
        address_style,
        response_length,
        humor_enabled,
        user_name,
        trends,
        tone_kindness=tone_kindness,
        tone_directness=tone_directness,
        tone_humor=tone_humor,
        tone_sarcasm=tone_sarcasm,
        today_meals=today_meals,
        enable_clarification=enable_clarification and allow_question,
        habit_context=habit_context,
        previous_analysis=previous_analysis,
        clarification_note=clarification_note,
    )

    def call_model(model_name: str, client: httpx.AsyncClient) -> Awaitable[Dict[str, Any]]:
        if _is_gemini_model(model_name):
            return _call_gemini(model_name, base64_img, client, prompt)
        return _call_openrouter(model_name, base64_img, client, prompt)

    def validate_result(result: Dict[str, Any]) -> Dict[str, Any]:
        # The main photo prompt no longer asks for a clarification block; the
        # focused pass below owns the question. Allow the block only when a
        # direct caller/test hands one in without a clarification pass.
        return _validate_analysis(
            result,
            allow_clarification=False,
            habit_profiles=habit_profiles,
        )

    log_prefix = "[AI Refine]" if is_refine else "[AI Vision]"
    ask_question = bool(enable_clarification) and allow_question and not is_refine
    main_timeout = timeout
    if ask_question and timeout is not None:
        main_timeout = max(
            MIN_MODEL_ATTEMPT_TIMEOUT,
            timeout - CLARIFICATION_PASS_TIMEOUT,
        )
    result = await _run_cascade(
        call_model, validate_result, log_prefix, timeout=main_timeout
    )
    logger.info(f"{log_prefix} Analysis answered: {result['dish_name']}")
    if ask_question:
        try:
            clarification, drop_reason = await generate_clarification(
                result,
                user_notes=user_notes,
                habit_context=habit_context,
                habit_profiles=habit_profiles,
                timeout=CLARIFICATION_PASS_TIMEOUT,
            )
            result["clarification"] = clarification
            result["clarification_drop_reason"] = drop_reason
        except Exception as exc:  # fail-open: a meal without a question is valid
            logger.info(
                "[AI Vision] Clarification pass unavailable (%s); continuing without a question",
                type(exc).__name__,
            )
            result["clarification"] = None
            result["clarification_drop_reason"] = "error"
    # Stamped by the code that built the prompt, not by the model, so the stored
    # meal always names the prompt version that produced this answer.
    result["prompt_version"] = (
        DISH_REFINE_PROMPT_VERSION if is_refine else DISH_PROMPT_VERSION
    )
    return result