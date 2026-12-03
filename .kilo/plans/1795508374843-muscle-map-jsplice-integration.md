# Nutrition Screen: Macro-Bar Removal, Meal Card Polish, Concise Verdict + Extra Nutrients

Analysis + plan only. No source edits yet. Direction confirmed: refine in place; extra nutrients are advice-only (no visible rows).

## 1. Facts from code

### Macro bars under the ring (to remove)
- Render: `nutrition.js:967` → `${Components.macroBars(summary, targets)}` inside `renderNutritionSlide()` (nutrition.js:962), directly under `mercedesComboRing` + caption.
- Component: `Components.macroBars` defined **twice** in `components.js` — line 240 (unused inline variant) and line 522 (active `.macro-bar` / `.nutrition-macros` variant; later definition wins). Both become dead once the call is removed.
- Styles: `styles.css:1918–1974` (`.nutrition-macros`, `.macro-bar`, `.macro-bar__label/track/fill/value/target`, `.macro-bar__fill--*`, `.macro-bar__value--*`).
- Removal = delete the `macroBars(...)` call (nutrition.js:967), both `macroBars` methods (components.js 240 & 522), and the `.nutrition-macros`/`.macro-bar*` CSS block. Ring + caption stay.

### Meal card (active) vs legacy duplicate
- Active: `MealCard.render()` in `mealCard.js` (via `this._mealCard.render`, nutrition.js:1131). Hero photo + status overlay, macro pill row (Ккал/Белки/Жиры/Углеводы), collapsible "Состав" (`mealBreakdown` components.js:1012), verdict block (persona badge + quality badge + `qualityMetrics`/text).
- Legacy dead code: `Components.mealCardPhoto` (components.js:1147) defined but never called — do not edit it; target `mealCard.js`.
- Card CSS: `styles.css` meal-card block (~300–1113) with `--meal-*` tokens + `.dark .meal-card` overrides (both themes tokenized).

### Photo analysis data + prompt
- Prompt: `ai_vision.py build_prompt()` (line 174). JSON contract (235–254) already requires `dish_name, calories, protein_g, fat_g, carbs_g, fiber_g, sugar_g, sodium_mg, tags, quality_score, quality_metrics[3–5], ai_verdict`.
- Verdict length: `VERDICT_MIN_SENTENCES=5`, `VERDICT_MAX_SENTENCES=7` (36–37); enforced by `_sanitize_verdict`/`clamp_sentences` (351–367). Rules 1–8 at 256–264.
- DB `Meal` (models:151) stores `fiber_g, sugar_g, sodium_mg` (164–166), `quality_score`, `quality_reason` (JSON quality_metrics), `ai_insight` (=ai_verdict), `ai_persona`, `tags`.
- Persistence: `nutrition.py:968–975`. Exposure: `MealResponse` (schemas 448–471) + `meal_to_response` (nutrition.py:262–283) already return fiber/sugar/sodium.
- Frontend usage: **none** — fiber/sugar/sodium received but never rendered. Surfacing = additive, no contract/DB change.

## 2. Visual & meal-card proposals (both themes)
- Remove macro bars (§1) → top block = ring + caption only; tighter header.
- Meal card (mealCard.js + meal-card CSS; keep all ids/`data-action`/scroll):
  - Typography: single name size; macro pill value 13–14px tabular, label 9px uppercase; section rhythm 12→10px.
  - Composition: keep collapsible +N; slightly smaller row height; no layout stretch.
  - Status: reuse existing `--nut-status-*` tokens; single overlay style for pending/failed/stuck.
  - Verify light+dark contrast, 320/375/768 widths, carousel snap + in-place update intact.

## 3. Prompt advice + extra metrics (locked: advice-only)
- Keep JSON keys identical (no breaking change). Extra nutrients already flow end-to-end; they only drive the verdict tip.
- Verdict: **2–3 sentences** = 1 short assessment + **1 concrete applicable tip**; no macro digits, no emoji. Set `VERDICT_MIN_SENTENCES=2`, `VERDICT_MAX_SENTENCES=3`; update rules 1/4/5.
- Model picks the single most relevant lever from sugar_g / sodium_mg / fiber_g / balance and states one action (e.g. "сахар выше нормы — замените сладкий соус на лимон/специи").
- No visible nutrient rows on the card.

### Draft concise verdict rules (replace current 1/4/5 wording)
```
1. ДЛИНА: ai_verdict РОВНО 2–3 предложения: одно короткое заключение о блюде и ровно один конкретный прикладной совет. Без воды и повторов.
4. О ЧЁМ: одно главное по блюду (качество/баланс/сытость) и один совет. Опирайся на сахар, натрий, клетчатку и баланс БЖУ как на внутренний расчёт; называй проблему прямо, без цифр.
5. ПРЕВЫШЕНИЕ: если сахар/натрий/калории выше нормы — назови показатель словом и дай замену; не приуменьшай.
```
(JSON keys, quality_metrics 3–5, no-emoji, no-macro-digits unchanged.)

## 4. Risks & validation
- Removing `macroBars` must not touch ring/caption or period logic.
- Meal-card edits preserve ids/`data-action`/scroll + offline in-place update.
- Shortening verdict: keep `_sanitize_verdict` clamps consistent (2–3) so any legacy 5-sentence answer isn't cut mid-thought (clamp only trims to 3).
- Both-theme contrast re-check.
- Validation: `node --check` edited JS; manual light/dark at 320/375/768; offline add→reconnect; pending→complete live update. No `ruff` (no Python logic change beyond prompt/constants).

## 5. Implementation order
1. Remove macro bars (nutrition.js call, both components.js methods, CSS block).
2. Meal-card typography/spacing/status polish (mealCard.js + CSS).
3. Shorten verdict prompt + constants (ai_vision.py); keep JSON contract.
4. Validate themes/viewports/offline/`node --check`.