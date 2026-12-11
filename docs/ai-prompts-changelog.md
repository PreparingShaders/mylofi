# AI prompts changelog

Version format: `surface-YYYY-MM-DD.N`. The value changes whenever the prompt
text, the JSON contract or a rule that affects the answer changes. It is carried
on the generated result so a stored verdict can be matched to the prompt that
produced it.

| Surface | Version | Date | Change |
| --- | --- | --- | --- |
| Dish photo analysis | `dish-2026-12-11.2` | 2026-12-11 | PR-2: split the verdict into `dish_summary`, `dish_description` and `recommendation`; the legacy `ai_verdict` is assembled from summary + advice. |
| Dish photo analysis | `dish-2026-12-11.1` | 2026-12-11 | Baseline extracted from `ai_vision.build_prompt` into `app/prompts/nutrition.py`; wording unchanged. |
| Daily recap | `daily-2026-12-11.1` | 2026-12-11 | Baseline extracted from `ai_summary.build_daily_summary_prompt`; wording unchanged. |
| Nutrition/workout synergy | `synergy-2026-12-11.1` | 2026-12-11 | Baseline extracted from `ai_synergy_service.build_synergy_prompt`; wording unchanged. |
| Workout preview | `workout-preview-2026-12-11.1` | 2026-12-11 | Baseline extracted from `ai_workout_service.build_workout_preview_prompt`; wording unchanged. |
| Workout session summary | `workout-summary-2026-12-11.1` | 2026-12-11 | Baseline extracted from `ai_workout_service.build_workout_summary_prompt`; wording unchanged. |
| Workout program report | `workout-program-2026-12-11.1` | 2026-12-11 | Reserved for the program-report PR; not generated yet. |

## PR-2 structured dish (2026-12-11)

- The dish prompt now asks for `dish_summary` (one sentence), `dish_description`
  (1-2 sentences, portion grams allowed) and `recommendation` (one concrete
  action). The model is no longer asked for `ai_verdict`; the validator builds
  it from summary + advice for old clients.
- The validator strips emoji and macro figures from the summary and advice,
  clamps each field to its sentence budget, and still accepts a legacy
  `ai_verdict`-only payload by splitting it.
- `meals.ai_details_json` stores the three fields plus `prompt_version`;
  `Meal.ai_summary`, `ai_description`, `ai_recommendation` and
  `ai_prompt_version` fall back to `ai_insight` for old rows.
- `meals.ai_quota_reserved` makes the free photo quota reversible: reserve on
  upload/retry, commit after a successful analysis, release on failure,
  deletion or stale cleanup. `total_ai_requests` moves only on commit.
- `daily_summaries.prompt_version` is added for PR-3 to fill.

## PR-1 baseline

- Prompt builders moved to `app/prompts/` (`common.py`, `nutrition.py`,
  `workout.py`, `versions.py`) with **byte-for-byte identical** output.
- Shared pure helpers moved to `app/prompts/text.py`; `app/services/ai_text.py`
  remains the compatibility re-export so existing imports keep working.
- Old service functions remain wrappers: `build_prompt`,
  `build_daily_summary_prompt`, `build_synergy_prompt`,
  `build_workout_preview_prompt`, `build_workout_summary_prompt`.
- `tests/test_prompt_registry.py` freezes the rendered prompts in
  `tests/snapshots/`. Regenerate intentionally with
  `python tests/test_prompt_registry.py`.
- `prompt_version` is attached to in-memory results only; persistence columns
  arrive with the migrations in later PRs.
