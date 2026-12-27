# AI prompts changelog

Version format: `surface-YYYY-MM-DD.N`. The value changes whenever the prompt
text, the JSON contract or a rule that affects the answer changes. It is carried
on the generated result so a stored verdict can be matched to the prompt that
produced it.

| Surface | Version | Date | Change |
| --- | --- | --- | --- |
| Dish clarification pass | `dish-clarify-2026-12-26.2` | 2026-12-26 | New focused text-only prompt (separate from the main photo prompt) deciding whether one hidden-nutrient question is needed and building it; receives dish name, portion, macros, tags, user notes and confirmed habit prior - deliberately NOT the first pass's inferred `dish_attributes` or prose, which anchored the model into treating assumptions as facts. |
| Dish photo analysis | `dish-2026-12-26.6` | 2026-12-26 | Clarification block removed from the main photo prompt (moved to a separate focused pass); quality rubric tightened: dishes with >~45% fat calories, deep-fried, heavily processed or high in sugar/salt score at most 5.9 ("спорный выбор") even with good protein. |
| Dish photo analysis | `dish-2026-12-26.5` | 2026-12-26 | Clarification rules reframed around hidden nutrients (hidden fats, sugars, carbs, portion; salt is not asked) instead of dish lists: all three checks must pass (hidden nutrient is realistic for the dish, user can answer in plain terms, material impact), with explicit "don't invent hidden nutrients" and "user answer, not lab numbers" guidance (e.g. sausage type, not fat grams). |
| Dish photo analysis | `dish-2026-12-26.4` | 2026-12-26 | Impact criteria in the clarification rules recalibrated to match the backend gate (>= ~40-50 kcal or >= 3-4 g fat/protein/carbs or a verdict change), so legitimate questions like chicken Kiev butter vs cheese are not rejected as low-impact. |
| Dish photo analysis | `dish-2026-12-26.3` | 2026-12-26 | Reworked clarifying-question rules into a general decision procedure (hidden from photo + knowable by user + material impact >= ~80 kcal / 5-6 g fat or verdict change), a catalog of question types with examples (filling/hidden fat, cooking method, dairy fat, sauce, sugar, meat type, portion), explicit "doubt is the reason to ask" guidance and when NOT to ask. The hardcoded cottage-cheese code fallback was removed: questions are decided by the model from these rules. |
| Dish photo analysis | `dish-2026-12-26.2` | 2026-12-26 | Clarification rules now require asking about fat content of dairy products (cottage cheese, sour cream, cream cheese) when it is not in the user's notes or habit prior; "средняя жирность" is no longer accepted as a confident assumption. Backend adds a deterministic cottage-cheese fat question fallback when the model still skips it. |
| Habit insight | `habit-insight-2026-12-27.4` | 2026-12-27 | Supports daily-ration facts without a single dish profile: the model reasons from daily totals too (e.g. calories/carbs shortfall on a gain goal), and for a shortfall `swap_text` suggests a realistic way to add carbs/calories (a side dish, snack or larger portion) while keeping the same soft, no-moralising tone. |
| Habit insight | `habit-insight-2026-12-27.3` | 2026-12-27 | Removed hardcoded products/nutrients and precomputed swaps (`swap_line`/`format_swap_line` gone): the prompt receives the day contrast (days with the dish vs without, overage frequency, share, coverage) and a dish profile (macros, fat share of calories, attributes, meal slot, tags), then the model itself explains why the dish may work against the user's goal and invents a realistic close alternative for `swap_text` (concrete foods allowed but not as the only option, no invented numbers); `dish_overage_source` replaces `breakfast_processed_meat`/`fat_overage_source` as a data-driven causal trigger; fallback advice is generic and neutral. |
| Habit insight | `habit-insight-2026-12-27.2` | 2026-12-27 | Advice is now a soft observation/recommendation, not an action promise: corrective `swap_text` suggests a similar but lighter alternative («Можно попробовать...», «Как вариант — ...») and bans «заменим»/«попробуем заменить»; adds a gentle mayonnaise-is-fat-rich note; `fat_overage_source` builds a close swap by fatty component (mayo/sausage/deep-frying); `whole_foods_week` reports the share of whole-food meals and KBJU adherence on complete days; fallback templates mirror the same wording. |
| Habit insight | `habit-insight-2026-12-27.1` | 2026-12-27 | Fixed to the «факт → смысл для цели → одно действие» structure: `text` is 1-2 sentences, `swap_text` is one concrete action question; the corrective rule no longer tells the model to call a pattern a one-off accident and bans «случайность»; added a plain-language rule against odd epithets/slang about food and a rule not to swap numbers between facts («4 приёма в 3 днях»); fallback templates follow the same structure with correct Russian plurals. |
| Habit insight | `habit-insight-2026-12-26.1` | 2026-12-26 | New wording prompt for one nutrition habit insight (positive praise or corrective pattern): strict JSON `{text, swap_text}`, 1-2 sentences, numbers only from the system-computed evidence/swap block, forbidden shaming phrases, persona affects tone only. Falls back to deterministic templates when the cascade is unavailable. |
| Dish photo refinement | `dish-refine-2026-12-26.1` | 2026-12-26 | Refine pass after a clarification answer: previous analysis JSON + the user's answer are passed in, the model recalcs only what follows from the answer, keeps the rest close, and must not return a new question. |
| Daily recap | `daily-2026-12-26.1` | 2026-12-26 | Optional day-completeness block for days that look incompletely logged: the recap gently says data is incomplete, avoids deficit/overage conclusions and praises, and caps `overall_score` at 6. Prompt unchanged when the completeness feature is off. |
| Dish photo analysis | `dish-2026-12-26.1` | 2026-12-26 | Added canonical `dish_key`, `portion_g`, controlled `dish_attributes` (cooking, hidden_fat, fat_pct, added_sugar, sauce, protein_source, vegetables, whole_grain, processed) and an optional clarifying-question block `clarification` (2-4 options with attributes + full KBJU estimate, assumed_option, assumption_label) gated by impact in code; rule 11 now records the assumed option instead of silently guessing. |
| Dish photo analysis | `dish-2026-12-24.4` | 2026-12-24 | `dish_description` becomes a 2-3 sentence explanation of the verdict: what is in the dish and portion, then why it is good or bad (processing, frying, excess fat/salt/sugar, low fibre/protein, or whole foods/vegetables/lean protein); no repetition of `dish_summary` and no advice. |
| Dish photo analysis | `dish-2026-12-24.3` | 2026-12-24 | Plain-language rule now bans vague/odd phrases ("хлопоты с натрием", "добавит проблем") and asks for the concrete nutrient effect ("почти доберёт дневной лимит натрия"). |
| Dish photo analysis | `dish-2026-12-24.2` | 2026-12-24 | Numbers in `dish_description` (portion weight and volume) must be written as digits (`180 г`, `300 мл`, `40 г`), never spelled out in words. |
| Dish photo analysis | `dish-2026-12-24.1` | 2026-12-24 | Split field jobs to remove repetition: `dish_summary` is a short plain-language verdict, `dish_description` is factual composition/portion only, `recommendation` is one sentence of advice; added non-expert language rules, 4-band `quality_score` scale and exactly three fixed `quality_metrics` (Белок, Клетчатка, Обработка); persona now affects summary and advice only. |
| Daily recap | `daily-2026-12-24.2` | 2026-12-24 | Narrative metrics now use the compact "fact/target" format everywhere (`6330 мг/2000 мг`, `158 г/80 г`, `25 г/46 г`); a missing target keeps only the fact. |
| Daily recap | `daily-2026-12-24.1` | 2026-12-24 | Reworked into a 5-7 sentence narrative with the date, system-computed comparison against all targets (including fibre, sugar and sodium), dish/time references and a concrete conclusion; internal reasoning checklist and 1-10 score rubric; persona/manner affects wording only. |
| Dish photo analysis | `dish-2026-12-15.3` | 2026-12-15 | Today's dishes, server-computed remaining targets before the meal, and the 7/14/30-day trend metrics (fiber, sugar, sodium, off-target day counts) are passed in context; rule 18 requires saying when the meal breaks the day and recommending skipping/replacing it instead of calling it "almost at the limit". |
| Daily recap | `daily-2026-12-15.3` | 2026-12-15 | Trend context gains the 14-day window and fiber/sugar/sodium averages with off-target counts. |
| Dish photo analysis | `dish-2026-12-15.2` | 2026-12-15 | Voice and assessment in every text field: `dish_summary` and `dish_description` now require a persona-toned judgement of the dish and the user's choice instead of a neutral description; sarcastic persona wording aligned with the friendly-teasing red lines. |
| Daily recap | `daily-2026-12-15.2` | 2026-12-15 | Tone instruction now applies to every text field; sarcastic persona wording aligned with the friendly-teasing red lines. |
| Nutrition/workout synergy | `synergy-2026-12-15.2` | 2026-12-15 | Tone instruction now applies to every text field; sarcastic persona wording aligned with the friendly-teasing red lines. |
| Workout preview | `workout-preview-2026-12-15.2` | 2026-12-15 | Tone instruction now applies to every text field; sarcastic persona wording aligned with the friendly-teasing red lines. |
| Workout session summary | `workout-summary-2026-12-15.2` | 2026-12-15 | Tone instruction now applies to every text field; sarcastic persona wording aligned with the friendly-teasing red lines. |
| Dish photo analysis | `dish-2026-12-15.1` | 2026-12-15 | Unified AI style: four 0-100 tone scales (kindness, directness, humor, sarcasm) appended to the manner block when set. Legacy profiles without tone levels keep byte-for-byte the previous prompt. |
| Daily recap | `daily-2026-12-15.1` | 2026-12-15 | Unified AI style: tone scale fragments in the persona/manner block; legacy prompt unchanged. |
| Nutrition/workout synergy | `synergy-2026-12-15.1` | 2026-12-15 | Unified AI style: tone scale fragments in the persona/manner block; legacy prompt unchanged. |
| Workout preview | `workout-preview-2026-12-15.1` | 2026-12-15 | Unified AI style: tone scale fragments in the persona/manner block; legacy prompt unchanged. |
| Workout session summary | `workout-summary-2026-12-15.1` | 2026-12-15 | Unified AI style: tone scale fragments in the persona/manner block; legacy prompt unchanged. |
| Dish photo analysis | `dish-2026-12-11.2` | 2026-12-11 | PR-2: split the verdict into `dish_summary`, `dish_description` and `recommendation`; the legacy `ai_verdict` is assembled from summary + advice. |
| Dish photo analysis | `dish-2026-12-11.1` | 2026-12-11 | Baseline extracted from `ai_vision.build_prompt` into `app/prompts/nutrition.py`; wording unchanged. |
| Daily recap | `daily-2026-12-11.1` | 2026-12-11 | Baseline extracted from `ai_summary.build_daily_summary_prompt`; wording unchanged. |
| Nutrition/workout synergy | `synergy-2026-12-11.1` | 2026-12-11 | Baseline extracted from `ai_synergy_service.build_synergy_prompt`; wording unchanged. |
| Workout preview | `workout-preview-2026-12-11.1` | 2026-12-11 | Baseline extracted from `ai_workout_service.build_workout_preview_prompt`; wording unchanged. |
| Workout session summary | `workout-summary-2026-12-11.1` | 2026-12-11 | Baseline extracted from `ai_workout_service.build_workout_summary_prompt`; wording unchanged. |
| Workout program report | `workout-program-2026-12-11.1` | 2026-12-11 | Reserved for the program-report PR; not generated yet. |

## Unified AI style (2026-12-15)

- Added four nullable tone scales to `users`: `ai_tone_kindness`,
  `ai_tone_directness`, `ai_tone_humor`, `ai_tone_sarcasm` (`0..100`, migration
  `035_ai_style_traits`). `NULL` keeps the persona preset defaults and renders
  the previous prompt byte-for-byte.
- `build_tone_line` appends one qualitative descriptor per scale to the shared
  manner block when any scale is set; zero humour forces sarcasm to zero and
  legacy `ai_humor_enabled=false` still turns both off.
- All five surfaces (dish, daily recap, synergy, workout preview, workout
  summary) forward the scales through `user_ai_style` and `build_persona_line`.
  Prompt versions were bumped to `2026-12-15.1`; legacy snapshots are unchanged
  and five new snapshot cases freeze configured tone profiles.
- Sarcasm wording now explicitly allows friendly teasing of the user's choices
  (Jarvis/Stark spirit) while naming the red lines: no attacks on the person,
  humiliation, bullying, discrimination or vulnerable medical topics; real
  setbacks keep support and concrete action ahead of sarcasm.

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
