# Rework nutrition action/analysis layout + make "Добавить приём пищи" a real button

## Goal
On the nutrition screen (`mylofi.live`), restructure into a 3-zone layout and give the
"Добавить приём пищи" element a clear button affordance. Keep strict minimalism, dark/light
themes, accessibility (`aria-label`, `data-action`), and no emoji.

## Confirmed design (user)
3-zone structure inside the existing horizontal carousel:
- **Zone 1 (leftmost snap slot):** `ИИ-Синергия` as its own slot.
- **Zone 2 (second snap slot, one column):** `Добавить приём пищи` button on top, with
  `Итог дня` directly under it in the **same** column/slot.
- **Zone 3:** meal cards (pending + completed), unchanged.
Both columns must scroll correctly on mobile (carousel) and desktop, must not break the
`Анализ — Приёмы пищи` dot indicator, and must look right in dark and light themes.

## Current state (evidence)
- Carousel order built in `static/js/nutrition.js`:
  - `renderCarouselHtml` (~line 1128) renders `synergyStackSlot` → `addMealActionCard()` → meals.
  - `render` (~line 1457) and `updateCarouselInPlace` (~line 1203) build `synergyStackSlot`
    as one slot stacking `dailySummaryCard` + `aiSynergyWidget` (Итог дня above ИИ-Синергия).
- `addMealActionCard()` (`static/js/components.js:946`) is a `button.meal-action-slot`
  with icon left, text middle, `+` far right — reads as a neutral tile.
- `renderMealNav(totalMeals)` (`nutrition.js:1156`) emits one dot per meal and is hidden
  when `totalMeals <= 0`; `bindMealNav` maps dots 1:1 to `.meal-card-slot` (meals only).
  Non-meal slots do not affect it.
- CSS: `.meal-action-slot` min-height 132/140px (`styles.css:1278`); slot widths at
  `styles.css:1263-1294`; `.nut-card-outline` = 1px `var(--nut-border)` (`styles.css:2170`);
  lime accents already used (`#84cc16`, `rgba(132,204,22,...)`, `text-lime-600/400`).

## Implementation tasks (ordered)
1. **Split the combined slot into two zones** (`static/js/nutrition.js`):
   - Replace the single `synergyStackSlot` (daily-summary + synergy together) with:
     - `synergySlot` = `Components.aiSynergyWidget({...})` only (Zone 1).
     - `actionStackSlot` = a new column wrapper containing `Components.addMealActionCard()`
       followed by `Components.dailySummaryCard(...)` (Zone 2: button on top, Итог дня under).
   - Update `renderCarouselHtml` to emit order: `synergySlot` → `actionStackSlot` → pending
     meals → completed meals → empty state.
   - Apply the same change in both `render` (~line 1457) and `updateCarouselInPlace`
     (~line 1203) so poll updates keep the new order.
   - Keep `dailySummaryCard` options (`recapCardOptions()`) and `bindDailySummary` /
     `syncDailySummaryToggles` wiring intact (refresh + `Развернуть` keep working).
2. **Add the Zone-2 column wrapper style** (`static/css/styles.css`):
   - New class (e.g. `.meal-action-stack-slot`) mirroring `.ai-synergy-stack-slot`
     (flex column, `gap`, `align-self: start`, width matched to other slots via the existing
     `.meal-card-slot, .meal-action-slot, ...` width rules — add the new class to those
     selectors at lines 1263-1294 and the touch-action rule at line 396-403).
   - Ensure the inner `Добавить` button no longer carries `.meal-action-slot` width/min-height
     (move sizing to the wrapper) so the button reads as a compact control, not a full card.
3. **Make "Добавить приём пищи" a clear button** (`static/js/components.js` `addMealActionCard`):
   - Compact button geometry: `+` icon + title `Добавить приём пищи` + subtitle `Фото или галерея`
     grouped tightly (no far-edge `+`; remove the trailing separate `+` span).
   - Accent border/ring using existing lime tokens with correct light/dark contrast
     (e.g. `border-lime-500/60 dark:border-lime-400/40`, subtle lime tint bg).
   - Clear `:hover` (bg/border highlight) and `:active` (tactile `btn-press`, slight scale),
     `cursor-pointer`, keep `data-action="open-add-meal-modal"` and `aria-label`.
   - No emoji; keep `aria-hidden` on decorative svg.
4. **Verify meal-nav**: confirm dots still map only to `.meal-card-slot` and the bar stays
   hidden at 0 meals; no change needed unless selectors break — adjust `bindMealNav` only if
   the new wrapper class is picked up as a slot.
5. **Empty state copy**: `mealCarouselEmptyState` text references "кнопку ... слева"; update
   wording to match the new position (button is now in the second column, not far left) without
   emoji.

## Validation
- `node --check static/js/nutrition.js static/js/components.js` (and any other changed JS).
- Manual layout check at 320 / 375 / desktop widths, dark + light themes: two columns scroll,
  no gaps/skew, dot indicator intact, refresh + `Развернуть` work.
- Confirm no emoji in changed copy; `aria-label` / `data-action` preserved.

## Risks / constraints
- Do not break `bindDailySummary`, `syncDailySummaryToggles`, `renderDailySummaryCard`
  (in-place swap targets `.daily-summary` — still present inside Zone 2).
- Keep `scrollCarouselToSlot` / `settleCarouselScroll` behavior (`.meal-action-slot` selector
  used for initial scroll — update if the class moves to the wrapper).
- Preserve theme tokens and minimalism; no new palette.

## Out of scope
- Backend, schemas, AI prompts, other pages, meal card internals.