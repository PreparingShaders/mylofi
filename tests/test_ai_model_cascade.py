"""Guards for the shared AI model cascade list.

The OpenRouter tail must contain models that OpenRouter actually serves. Three
slugs that used to sit there started answering 404, which burned cascade
attempts and pushed the successful fallback past the client's request timeout.
"""

from app.services.ai_vision import UNIFIED_MODEL_CASCADE, _is_gemini_model


def test_cascade_has_no_duplicate_models():
    assert len(UNIFIED_MODEL_CASCADE) == len(set(UNIFIED_MODEL_CASCADE))


def test_retired_openrouter_slugs_are_not_in_the_cascade():
    retired = {
        "qwen/qwen3.8-27b:free",
        "dots-studio/dots-3-note-preview:free",
        "nvidia/nemotron-3.5-content-safety:free",
    }
    assert retired.isdisjoint(UNIFIED_MODEL_CASCADE)


def test_cascade_keeps_gemini_first_and_live_free_vision_fallbacks():
    openrouter = [model for model in UNIFIED_MODEL_CASCADE if not _is_gemini_model(model)]
    assert "nvidia/nemotron-3.5-super-vl:free" in openrouter
    assert "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free" in openrouter
    assert all(":free" in model for model in openrouter)

    first_openrouter_index = UNIFIED_MODEL_CASCADE.index(openrouter[0])
    assert all(_is_gemini_model(model) for model in UNIFIED_MODEL_CASCADE[:first_openrouter_index])


def test_cascade_priority_order_starts_with_the_agreed_fast_models():
    assert UNIFIED_MODEL_CASCADE[:5] == [
        "gemini-3.5-flash-lite",
        "gemini-3.1-flash-lite-preview",
        "gemini-3.1-flash-lite",
        "gemini-2.5-flash-lite",
        "gemini-2.5-flash",
    ]
