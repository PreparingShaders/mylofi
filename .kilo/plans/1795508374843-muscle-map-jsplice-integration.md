# Meal Ring Fix: Arc↔Label Alignment + Tighter Labels, No Stray "г"

Plan only. No source edits yet. Fixes the two screenshot issues in the meal-card KBZhU cluster.

## 1. Facts (current code)
- `Components.mealMacroRing` (components.js:245): arcs built in order **protein → fat → carbs** (segments 258–262), each starting at `cumulative*360 - 90` (12 o'clock) and sweeping clockwise by its gram share. Tone→token mapping is correct (`--macro-protein/fat/carbs` for both arc and dot).
- `Components.mealMacroCluster` (components.js:309): fixed 96×96 square (CSS 1032), ring 46px centered; labels are **fixed corners** — protein `top:0;left:0`, fat `top:0;right:0`, carbs `bottom:0;center` (CSS 1108–1110). A standalone unit span `__unit` sits `top:0;left:50%` (components.js:324, CSS 1035) → the lone hanging "г" between the top labels.
- Mismatch: protein arc starts at top and sweeps right, but the protein label is pinned top-**left** → arc color/position doesn't line up with its label; large 25px air ring-to-label.
- Both themes already token-based; no id/offline/carousel impact.

## 2. Fix 1 — align labels to their arcs (predictable order)
- In `mealMacroRing`/`mealMacroCluster`, compute each segment's **mid-angle** = `cumulativeMid*360 - 90` (same math the main ring uses via `pillMiddle`) and place each label at that angle on a small radius from center, via inline `style="top:${y}px;left:${x}px;transform:translate(-50%,-50%)"` (clamped to the square). This guarantees every `Б/Ж/У` label sits next to its own arc for any macro ratio, and the clockwise order protein→fat→carbs is preserved and predictable.
- Keep tone→token mapping unchanged (arc stroke + dot background already share `--macro-*`).
- Empty (pending/failed, total≤0): keep the 3 labels (dashes) at the same computed slots (or fixed top/left/bottom fallback) — no arcs, center `—`.

## 3. Fix 2 — tighter cluster, unit per value, no stray "г"
- Shrink cluster to ~**68px** (CSS `.meal-macro-cluster` width/height) and ring to **44px** (mealCard.js call + default); reduce label↔ring gap accordingly.
- Remove the standalone `__unit` span (components.js:324) and its CSS (1035–1046).
- Append the unit uniformly per label: `Б 45г · Ж 18г · У 42г` (each label `__text` = `${letter} ${value}г`; empty → `Б —`). Keeps it clean and consistent in both themes; verify no wrap at 320px (font 9–10px, `white-space:nowrap`).
- Ensure labels stay inside the square and never touch the ring center, time, actions or dish name (cluster is a non-shrinking flex sibling of the name).

## 4. Constraints
- Token-based colors/glow/track/text (no hardcoded hex) → both themes.
- Do not change API/offline/`data-*`/carousel; only components.js + styles.css (+ the size arg in mealCard.js:96).

## 5. Validation (after Code)
- `node --check static/js/components.js static/js/mealCard.js`; `ruff check`; relevant `pytest`.
- Manual: normal meal, long name, no-photo fallback, pending, failed, light+dark, 375px & 320px, offline add→reconnect. Confirm: each label sits on its arc's side with matching color; order clockwise Б→Ж→У; no lone "г"; tighter cluster; no overlap with name/time/actions.
- Report files changed + per-scenario results.

## 6. Order
1. Compute mid-angle label positions in `mealMacroCluster` (inline styles).
2. Remove `__unit`; per-label `г`; shrink cluster/ring.
3. CSS updates (cluster size, label slots, drop `__unit`).
4. Validate.