"""Guards for the shared AI model cascade list.

The OpenRouter tail must contain models that OpenRouter actually serves. Three
slugs that used to sit there started answering 404, which burned cascade
attempts and pushed the successful fallback past the client's request timeout.
"""

import asyncio

import pytest

import app.services.ai_vision as ai_vision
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


@pytest.mark.asyncio
async def test_cascade_per_attempt_cap_leaves_budget_for_fallback(monkeypatch):
    """A hanging first model is cut at its own cap, not at the whole budget."""
    monkeypatch.setattr(ai_vision, "UNIFIED_MODEL_CASCADE", ["gemini-slow", "gemini-fast"])
    monkeypatch.setattr(ai_vision, "MIN_MODEL_ATTEMPT_TIMEOUT", 0.01)
    monkeypatch.setattr(ai_vision.settings, "GEMINI_API_KEY", "test-key")
    calls = []

    async def call_model(model_name, client):
        calls.append(model_name)
        if model_name == "gemini-slow":
            await asyncio.sleep(10)
        return {"ok": True}

    result = await ai_vision._run_cascade(
        call_model,
        lambda result: result,
        timeout=1.0,
        per_attempt_timeout=0.05,
    )

    assert result == {"ok": True}
    assert calls == ["gemini-slow", "gemini-fast"]
