# Add a soft purple/indigo/lilac AI shimmer to AI elements

## Goal
Give AI-related elements (badges/indicators, blocks/actions) a smooth purple-indigo/lilac
shimmer (animated gradient shift) — continuous soft at rest, intensifying on hover/active.
Keep strict minimalism, dark/light themes, high text contrast, no emoji. Do NOT apply the
shimmer to the "Добавить приём пищи" pill (keep it calm graphite, no blue/AI tint).

## Scope
Frontend CSS only (plus tiny markup hook if needed):
- `static/css/styles.css` — add `.ai-shimmer` utility + apply to AI selectors; keyframes;
  reduced-motion fallback. Restyle `.ai-workout__analyze` from lime → purple/indigo AI accent.
- `static/js/components.js` — only if a class hook is required (e.g. add `ai-shimmer` to AI
  badges/buttons). No logic/handler changes.
Do NOT touch `.meal-add-pill` / `addMealActionCard` styling (calm graphite stays).

## Current state (evidence)
- AI purple tokens exist: `--nut-score-text/bg/glow` (`styles.css:156-176`),
  `.daily-summary__score` (2241), `.ai-workout__score` (2406), `.ai-workout__icon` (2389),
  `.nutrition-ring__score` + `.nutrition-ring__spark` (275-309), `.ai-plan` (2698), `.ai-tip`.
- `.ai-workout__analyze` (2664-2694) is lime/green — an AI action that should be purple/indigo.
- `.meal-add-pill` (graphite/emerald) must stay excluded from shimmer.
- `.btn-press:active { scale(.98) }` (`styles.css:1543`); reduced-motion pattern already used
  for `.nutrition-ring__spark` (307-309).

## Decisions (confirmed)
- Shimmer = continuous soft at rest + intensify on hover/active; static gradient under
  `prefers-reduced-motion: reduce`.
- Palette: purple `#7c3aed` → indigo `#6366f1` → lilac `#a78bfa` (deep, not acidic).
- Text/numbers stay high-contrast (light theme dark purple text on pale gradient; dark theme
  light lilac text on deep gradient).
- Exclude `.meal-add-pill` entirely.

## Implementation tasks (ordered)
1. **Shimmer utility** (`styles.css`, add near AI styles ~line 2241 or a new block):
   - `.ai-shimmer`: `background-image: linear-gradient(100deg, #7c3aed 0%, #6366f1 35%,
     #a78bfa 55%, #6366f1 75%, #7c3aed 100%); background-size: 220% 100%;
     background-position: 0% 0; animation: ai-shimmer-shift 6s linear infinite;`
   - `@keyframes ai-shimmer-shift { to { background-position: 220% 0; } }`
   - Hover/active intensify: `.ai-shimmer:hover, .ai-shimmer.is-active,
     .ai-shimmer[aria-pressed="true"] { animation-duration: 3s; filter: brightness(1.05); }`
   - Reduced motion: `@media (prefers-reduced-motion: reduce){ .ai-shimmer{ animation:none;
     background-position:50% 0; } }`
   - Text contrast helpers: `.ai-shimmer--text { color:#4c1d95; } .dark .ai-shimmer--text
     { color:#ede9fe; }` (apply to badges so digits stay readable).
2. **Apply to AI badges/indicators** (`components.js` + CSS):
   - Add `ai-shimmer` (+ `ai-shimmer--text`) to: `.daily-summary__score`, `.ai-workout__score`,
     `.nutrition-ring__score` (keep spark), `.meal-card-quality` (AI quality badge),
     `.ai-workout__icon` (indicator). Keep existing pill sizing; only background/anim changes.
   - Ensure `.daily-summary__score`/`.ai-workout__score` keep `color` from `--nut-score-text`
     or the new text helper (whichever wins contrast) — verify both themes.
3. **Restyle AI action `.ai-workout__analyze`** (`styles.css`):
   - Replace lime bg/border/text with purple/indigo AI accent + `ai-shimmer` (calm, not lime);
     keep disabled opacity; keep `data-action="analyze-workout-ai"` and icon.
4. **AI blocks** (`.ai-plan`, `.ai-tip`, `.ai-synergy-widget` accents):
   - Add a subtle animated gradient border/edge via `.ai-shimmer` on hover/active only
     (avoid constant motion on large blocks); keep text contrast; reduced-motion static.
5. **Exclude add-meal pill**: confirm `.meal-add-pill` has no `ai-shimmer` and no blue tint;
   leave its graphite/emerald styling as-is.
6. **Validation**:
   - `node --check static/js/components.js`.
   - Manual: dark + light; 320 / 375 / desktop; badges readable (digits), shimmer smooth not
     acidic; hover/active intensify; reduced-motion static; add-meal pill unchanged (no blue).

## Risks / constraints
- CSS-first; markup class hooks only, no logic/handler edits.
- Keep `data-action`/`aria-*`; no emoji; both themes; minimalism.
- Do not animate large blocks constantly (noise) — hover/active only for blocks.
- `.meal-add-pill` must remain calm graphite (no indigo/blue, no shimmer).

## Out of scope
- Backend, new-meal sheet, add-meal pill restyle, report modal, other non-AI elements.