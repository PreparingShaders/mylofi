/**
 * Chart and ring renderers: the generic progress ring, the calorie donut and
 * the three-macro "Mercedes" summary, the tonnage sparkline and the tonnage
 * area chart.
 *
 * Methods are mixed into the `Components` singleton, so `this`-based cross
 * calls (e.g. the dashboard asking for a donut) resolve exactly as before.
 */
import { escapeHtml } from '../html.js';
import { NUTRIENT_INFO } from '../nutrition/nutrient-info.js';

let sparklineSeq = 0;
let tonnageChartSeq = 0;
let ringGradientSeq = 0;
let trendChartSeq = 0;

const MACRO_ICON_PATHS = {
    protein: '<path d="M4 9.5v5"/><path d="M7.5 7v10"/><path d="M16.5 7v10"/><path d="M20 9.5v5"/><path d="M7.5 12h9"/>',
    fat: '<path d="M12 3.4c2.9 3.7 4.9 6.3 4.9 9a4.9 4.9 0 0 1-9.8 0c0-2.7 2-5.3 4.9-9Z"/>',
    carbs: '<path d="M12 3.6c.7 4.3 1.9 5.5 6.1 6.2-4.2.7-5.4 1.9-6.1 6.2-.7-4.3-1.9-5.5-6.1-6.2 4.2-.7 5.4-1.9 6.1-6.2Z"/>',
};

function buildSmoothPath(pts, tension = 0.2) {
    if (!pts.length) return '';
    if (pts.length === 1) return `M ${pts[0].x} ${pts[0].y}`;
    const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
    let d = `M ${pts[0].x} ${pts[0].y}`;
    for (let i = 0; i < pts.length - 1; i++) {
        const p0 = pts[i - 1] || pts[i];
        const p1 = pts[i];
        const p2 = pts[i + 1];
        const p3 = pts[i + 2] || p2;
        const c1x = p1.x + (p2.x - p0.x) * tension;
        const c2x = p2.x - (p3.x - p1.x) * tension;
        // Keep the vertical control points inside the segment's own range so a
        // flat stretch next to a spike never bends the curve below the baseline.
        const lowY = Math.min(p1.y, p2.y);
        const highY = Math.max(p1.y, p2.y);
        const c1y = clamp(p1.y + (p2.y - p0.y) * tension, lowY, highY);
        const c2y = clamp(p2.y - (p3.y - p1.y) * tension, lowY, highY);
        d += ` C ${c1x.toFixed(2)} ${c1y.toFixed(2)}, ${c2x.toFixed(2)} ${c2y.toFixed(2)}, ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`;
    }
    return d;
}

/**
 * Paint tone for one macro, shared by the ring and the horizontal bars so the same
 * figure is never one colour in the dial and another in the legend.
 *
 * Protein is the macro whose colour carries meaning: neutral until the day's
 * target is reached, emerald from the target onwards. Its surplus is a good day,
 * so it never borrows the danger crimson - a user who overshoots protein must not
 * read the ring as a warning. Fat is the one macro whose overage is critical
 * enough to turn crimson, and an over-target calorie intake says the same thing
 * in the middle of the ring. Carbs stay carb-coloured either way: a day that is
 * over on carbs is not a day that failed.
 *
 * An unknown target (zero, missing, unset) leaves the macro in its own colour
 * rather than grading it against a norm the user never chose.
 */
function macroTone(key, current, target) {
    const value = Number.isFinite(Number(current)) ? Number(current) : 0;
    const goal = Number.isFinite(Number(target)) ? Number(target) : 0;
    if (goal <= 0) return key;
    if (key === 'protein') return value >= goal ? 'protein-goal' : 'protein';
    if (key === 'fat') return value > goal ? 'danger' : 'fat';
    return key;
}

export const chartComponents = {
    /**
     * Nutrient name rendered as the tooltip trigger itself: there is no
     * separate "i" badge, the label is clickable and opens its reference card.
     */
    nutrientInfoTrigger(key, label, extraClass = '') {
        const info = NUTRIENT_INFO[key];
        if (!info) return '';
        const classes = `nutrient-info-trigger${extraClass ? ` ${extraClass}` : ''}`;
        return `<button type="button" class="${classes}" data-nutrient-info="${escapeHtml(key)}"
                        aria-label="Пояснение: ${escapeHtml(info.title)}" aria-haspopup="dialog" aria-expanded="false">${escapeHtml(label ?? info.title)}</button>`;
    },

    progressRing(value, max, size = 120, strokeWidth = 10, color = 'primary-600 dark:text-zinc-200', bgColor = 'surface-300 dark:text-zinc-800', label = null) {
        const radius = (size - strokeWidth) / 2;
        const circumference = 2 * Math.PI * radius;
        const progress = Math.min(value / max, 1);
        const offset = circumference - progress * circumference;
        return `
            <div class="relative flex items-center justify-center" style="width: ${size}px; height: ${size}px;">
                <svg class="absolute" width="${size}" height="${size}"><circle stroke="currentColor" stroke-width="${strokeWidth}" fill="transparent" r="${radius}" cx="${size / 2}" cy="${size / 2}" class="text-${bgColor}"/><circle stroke="currentColor" stroke-width="${strokeWidth}" fill="transparent" r="${radius}" cx="${size / 2}" cy="${size / 2}" class="text-${color}" stroke-dasharray="${circumference} ${circumference}" stroke-dashoffset="${offset}"/></svg>
                <div class="absolute text-center"><p class="text-xl font-bold">${label || Math.round(progress * 100) + '%'}</p></div>
            </div>
        `;
    },

    /**
     * Calorie ring for the dashboard slide. The fill is clamped to a full
     * circle, but the number in the middle stays true to the real intake so an
     * over-target day still reads 2 400 / 2 000 instead of a capped value.
     */
    calorieDonut(summary = {}, targets = {}, size = 116, strokeWidth = 11) {
        const safeNum = (value) => (Number.isFinite(Number(value)) ? Number(value) : 0);
        const formatNum = (value) => Math.round(value).toLocaleString('ru-RU');

        const calories = safeNum(summary.calories);
        const target = safeNum(targets.target_calories);

        const radius = (size - strokeWidth) / 2;
        const circumference = 2 * Math.PI * radius;
        const ratio = target > 0 ? calories / target : 0;
        const progress = Math.max(0, Math.min(1, ratio));
        const offset = circumference - progress * circumference;

        // Ring colour tracks the fill: amber while under, rose once over.
        const ringColor = target <= 0
            ? 'text-surface-300 dark:text-zinc-700'
            : (ratio >= 1 ? 'text-rose-500 dark:text-rose-400' : 'text-amber-500 dark:text-amber-400');

        const remaining = Math.round(target - calories);
        const remainingChip = target <= 0
            ? `<span class="text-[10px] font-semibold text-surface-400 dark:text-surface-500">Цель не задана</span>`
            : `<span class="inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-semibold ${remaining < 0
                ? 'bg-rose-500/15 text-rose-500 dark:text-rose-400'
                : 'bg-lime-500/15 text-lime-600 dark:text-lime-400'}">
                   ${remaining < 0 ? `Перебор ${formatNum(-remaining)}` : `Осталось ${formatNum(remaining)}`}
               </span>`;

        return `
            <div class="flex flex-col items-center shrink-0">
                <div class="relative flex items-center justify-center" style="width: ${size}px; height: ${size}px;">
                    <svg class="absolute inset-0 -rotate-90" width="${size}" height="${size}" aria-hidden="true">
                        <circle cx="${size / 2}" cy="${size / 2}" r="${radius}" fill="transparent"
                                stroke="currentColor" stroke-width="${strokeWidth}" class="text-surface-200 dark:text-white/10"/>
                        <circle cx="${size / 2}" cy="${size / 2}" r="${radius}" fill="transparent"
                                stroke="currentColor" stroke-width="${strokeWidth}" class="${ringColor} transition-all duration-700 ease-out"
                                stroke-linecap="round"
                                stroke-dasharray="${circumference.toFixed(2)} ${circumference.toFixed(2)}"
                                stroke-dashoffset="${offset.toFixed(2)}"/>
                    </svg>
                    <div class="absolute inset-0 flex flex-col items-center justify-center text-center px-3">
                        <p class="text-lg font-bold leading-none text-surface-900 dark:text-zinc-100">${formatNum(calories)}</p>
                        <p class="text-[10px] text-surface-400 dark:text-surface-500 mt-0.5">из ${formatNum(target)} ккал</p>
                    </div>
                </div>
                <div class="mt-1.5">${remainingChip}</div>
            </div>
        `;
    },

    /**
     * Compact single-ring "Mercedes" summary for the dashboard slides.
     *
     * The ring is one circle cut into three 120 degree sectors - proteins, fats
     * and carbs. Every sector draws its own faint rounded track and its own filled
     * arc on top, so the three macros float as separate thick pills instead of
     * sharing one continuous circle. Each pill takes its tone from `macroTone`,
     * so a saturated orange fat and a saturated cyan carb are always the vivid
     * accents, protein is neutral until it reaches its target and emerald from
     * there on, and crimson is spent only on a fat overage or on the over-target
     * calorie figure in the middle.
     *
     * Each pill is painted with its own gradient (a highlight stop down to the
     * accent) plus a drop-shadow glow in the same colour, which is what gives the
     * dial its lit depth instead of a flat stroke. Both live in CSS and are keyed
     * off the macro, so a theme switch recolours the ring without re-rendering it.
     * Protein is white on the dark theme; the light theme uses the darkened
     * relative of the same neutral, since the pill would otherwise be invisible on
     * a white card.
     *
     * Round line caps bleed half a stroke past each end of an arc, so the drawn
     * path is shortened by that much on both sides; sectorGapDeg therefore stays
     * the real visible gap between neighbouring pills rather than the gap
     * between their raw path endpoints.
     *
     * The whole layout is rotated 165 degrees so the pill middles land at 10:30,
     * 2:45 and 6:45 - that is what lets each macro label sit outside the ring in
     * the direction its own pill points to (proteins top-left, fats right, carbs
     * bottom) instead of the old macro table underneath, which is what keeps the
     * header inside ~200-220px.
     *
     * Each filled pill carries a small line-art glyph (dumbbell, oil drop, spark)
     * parked at its leading edge, so the icon travels as the value grows. Its ink
     * follows the pill it sits on, or it would vanish into the near-white protein
     * arc on the dark theme.
     */
    mercedesComboRing(summary = {}, targets = {}, qualityScore = null, size = null, strokeWidth = null, sectorGapDeg = 14) {
        // Scale the dial to the phone width instead of pinning it at 140px:
        // small phones get a compact ring with room for the side labels, large
        // phones a fuller one. Explicit size/strokeWidth callers still win.
        const viewportWidth = (typeof window !== 'undefined' && Number.isFinite(window.innerWidth))
            ? window.innerWidth
            : 390;
        const resolvedSize = Number.isFinite(Number(size)) && Number(size) > 0
            ? Number(size)
            : Math.round(Math.max(112, Math.min(160, viewportWidth * 0.36)));
        size = resolvedSize;
        strokeWidth = Number.isFinite(Number(strokeWidth)) && Number(strokeWidth) > 0
            ? Number(strokeWidth)
            : Math.round(Math.max(14, Math.min(22, resolvedSize * 0.143)));
        const safeNum = (val) => (Number.isFinite(Number(val)) ? Number(val) : 0);
        const formatNum = (val) => Math.round(val).toLocaleString('ru-RU');
        const clamp01 = (val) => Math.max(0, Math.min(1, val));

        const calories = safeNum(summary.calories);
        const targetCalories = safeNum(targets.target_calories);

        // `tone` is a macro key, not a Tailwind colour: the arc, the glyph ink and
        // the label all resolve it through the same CSS token.
        const macros = [
            { key: 'protein', label: 'Белки', icon: 'protein', tone: 'protein', position: 'macro-label-protein', current: safeNum(summary.protein), target: safeNum(targets.target_protein) },
            { key: 'fat', label: 'Жиры', icon: 'fat', tone: 'fat', position: 'macro-label-fat', current: safeNum(summary.fat), target: safeNum(targets.target_fat) },
            { key: 'carbs', label: 'Углеводы', icon: 'carbs', tone: 'carbs', position: 'macro-label-carbs', current: safeNum(summary.carbs), target: safeNum(targets.target_carbs) },
        ].map((macro) => ({
            ...macro,
            ratio: macro.target > 0 ? macro.current / macro.target : 0,
            // Resolved once, so the arc, the glyph, the number and the legend dot
            // can never disagree about which side of the target the day is on.
            tone: macroTone(macro.key, macro.current, macro.target),
        }));

        const calOver = targetCalories > 0 && calories > targetCalories;

        const center = size / 2;
        const radius = (size - strokeWidth) / 2;
        const circumference = 2 * Math.PI * radius;
        const sectorDeg = 360 / macros.length;
        const arcSpanDeg = sectorDeg - sectorGapDeg;
        // Half a stroke of cap overhang, expressed in degrees, is what the drawn
        // arc has to give up on each end for the visible gap to stay honest.
        const capDeg = ((strokeWidth / 2) / radius) * (180 / Math.PI);
        const pathDeg = Math.max(0, arcSpanDeg - capDeg * 2);
        const glyphSize = strokeWidth * 0.6;
        const rotation = 165;

        // Gradient ids must be unique per instance: the dashboard ring and any
        // other ring on the page would otherwise share one definition and repaint
        // each other when a theme switch changed the stop colours. Allocated once
        // per tone, so the arc and the <defs> that paints it agree on the id.
        const paintedTones = [...new Set(macros.map((macro) => macro.tone))];
        const gradientIds = Object.fromEntries(
            paintedTones.map((tone) => [tone, `ring-${tone}-${++ringGradientSeq}`])
        );

        const point = (deg) => {
            const rad = (deg * Math.PI) / 180;
            return [center + radius * Math.cos(rad), center + radius * Math.sin(rad)];
        };

        const arc = (startDeg, sweepDeg) => {
            if (sweepDeg <= 0.05) return '';
            const [x1, y1] = point(startDeg);
            const [x2, y2] = point(startDeg + sweepDeg);
            return `M ${x1.toFixed(2)} ${y1.toFixed(2)} A ${radius.toFixed(2)} ${radius.toFixed(2)} 0 ${sweepDeg > 180 ? 1 : 0} 1 ${x2.toFixed(2)} ${y2.toFixed(2)}`;
        };

        const glyph = (macro, tone, deg, index = 0) => {
            const [x, y] = point(deg);
            const offset = glyphSize / 2;
            return `<svg x="${(x - offset).toFixed(2)}" y="${(y - offset).toFixed(2)}"
                             width="${glyphSize.toFixed(2)}" height="${glyphSize.toFixed(2)}" viewBox="0 0 24 24"
                             class="nutrition-ring__glyph nutrition-ring__glyph--${tone}"
                             style="--nutr-delay: ${(index * 0.08).toFixed(2)}s"
                             fill="none" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"
                             aria-hidden="true">${MACRO_ICON_PATHS[macro.icon]}</svg>`;
        };

        const sector = (macro, index) => {
            // Half the gap opens the sector so the visible gap sits evenly between
            // neighbouring pills; the drawn arc then starts one cap further in.
            const sectorStart = rotation + index * sectorDeg + sectorGapDeg / 2;
            const drawStart = sectorStart + capDeg;
            const progressDeg = clamp01(macro.ratio) * pathDeg;
            const tone = macro.tone;
            const track = arc(drawStart, pathDeg);
            // The glyph needs a pill at least one stroke wide around it,
            // otherwise it would spill over the leading cap.
            const showGlyph = (progressDeg / 360) * circumference >= strokeWidth;
            const gradient = gradientIds[tone];
            return `
                <g>
                    ${track ? `<path d="${track}" class="nutrition-ring__track" fill="none" stroke-width="${strokeWidth}" stroke-linecap="round"/>` : ''}
                    ${progressDeg > 0.05 ? `
                        <path d="${arc(drawStart, progressDeg)}" class="nutrition-ring__pill nutrition-ring__pill--${tone}"
                              fill="none" stroke="url(#${gradient})" stroke-width="${strokeWidth}" stroke-linecap="round"
                              pathLength="1" style="--nutr-pill-delay: ${(index * 0.08).toFixed(2)}s"/>
                    ` : ''}
                    ${showGlyph ? glyph(macro, tone, drawStart + progressDeg, index) : ''}
                </g>
            `;
        };

        // One gradient per tone in play, defined before the arcs that reference it.
        // An arc with nothing to show draws no path, and an unused gradient costs
        // nothing to have defined.
        const gradientDefs = paintedTones.map((tone) => `
            <linearGradient id="${gradientIds[tone]}" class="nutrition-ring__gradient--${tone}"
                            x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stop-opacity="0.95"></stop>
                <stop offset="100%" stop-opacity="1"></stop>
            </linearGradient>
        `).join('');

        // Labels live inside the ring frame and are anchored outside its bounding
        // box (side labels to the left/right of the frame, carbs below it), so
        // they can never sit on top of an arc regardless of their height or the
        // number of digits. Vertical / horizontal anchors still track the pill
        // middles so each label points at its own sector.
        const labelGap = Math.max(5, Math.round(size * 0.05));
        const pillMiddle = (index) => point(rotation + index * sectorDeg + sectorGapDeg / 2 + arcSpanDeg / 2);
        const labelAnchors = {
            protein: `top: ${pillMiddle(0)[1].toFixed(2)}px;`,
            fat: `top: ${pillMiddle(1)[1].toFixed(2)}px;`,
            carbs: `margin-left: ${(pillMiddle(2)[0] - center).toFixed(2)}px;`,
        };

        const scoreText = qualityScore === null || qualityScore === undefined
            ? '—'
            : (Number(qualityScore) / 10).toFixed(1);

        const share = (macro) => (macro.target > 0 ? `${Math.round(clamp01(macro.ratio) * 100)}%` : '—');

        const macroLabels = macros.map((macro) => {
            const tone = macro.tone;
            return `
                <div class="macro-label ${macro.position}" style="${labelAnchors[macro.key]}" role="group"
                     aria-label="${escapeHtml(macro.label)} ${share(macro)} от цели">
                    <span class="macro-label__value macro-label__value--${tone}">${formatNum(macro.current)}<span class="macro-label__target">${macro.target > 0 ? `/ ${formatNum(macro.target)} г` : ' г'}</span></span>
                    <span class="macro-label__name">
                        <span class="macro-label__dot macro-label__dot--${tone}"></span>
                        ${this.nutrientInfoTrigger(macro.key, macro.label, 'macro-label__name-text')}
                    </span>
                </div>
            `;
        }).join('');

        return `
            <div class="nutrition-ring-container">
                <div class="relative flex items-center justify-center shrink-0 nutrition-ring-frame"
                     style="width: ${size}px; height: ${size}px; --ring-label-gap: ${labelGap}px;">
                    <div class="nutrition-ring__aura" aria-hidden="true"></div>
                    <svg class="absolute inset-0" width="${size}" height="${size}" role="img"
                         aria-label="Белки ${share(macros[0])}, жиры ${share(macros[1])}, углеводы ${share(macros[2])}">
                        <defs>${gradientDefs}</defs>
                        ${macros.map(sector).join('')}
                    </svg>
                    <div class="nutrition-ring__center">
                        <span class="nutrition-ring__score ai-shimmer ai-shimmer--text"><svg class="nutrition-ring__spark" fill="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.5l1.9 5.6 5.6 1.9-5.6 1.9L12 17.5l-1.9-5.6L4.5 10l5.6-1.9L12 2.5z"/></svg>✦ ИИ ${scoreText}<span class="opacity-60">/10</span></span>
                        <span class="nutrition-ring__calories tabular-nums ${calOver ? 'text-red-500 dark:text-red-400' : 'text-surface-900 dark:text-zinc-100'}">${formatNum(calories)}<span class="nutrition-ring__calories-target">/ ${formatNum(targetCalories)} ккал</span></span>
                    </div>
                    ${macroLabels}
                </div>
            </div>
        `;
    },

    /**
     * One quiet footer line under the dashboard ring: fibre, free sugars and
     * sodium against their daily reference limits. The ring stays a four-figure
     * macro summary; these three are reference data, so they get text, not more
     * arcs or tiles. The limits come from `extraNutrientTargets`, the same
     * helper the meal card uses, so the card and the dashboard cannot disagree.
     */
    nutritionExtraMetrics(summary = {}, targets = {}) {
        const num = (value) => (Number.isFinite(Number(value)) ? Number(value) : 0);
        const limits = this.extraNutrientTargets(targets);
        const fiber = num(summary.fiber);
        const sugar = num(summary.sugar);
        const sodium = num(summary.sodium);
        // The row stays on screen even on a fresh day with all zeros: hiding
        // it until the first meal made the dashboard look like the metrics
        // were missing, then they suddenly appeared after logging food.

        const fmt = (value) => Math.round(value).toLocaleString('ru-RU');
        const toneFor = (value, limit) => {
            if (!limit) return '';
            const ratio = value / limit;
            return ratio > 1 ? 'low' : (ratio >= 0.85 ? 'warn' : '');
        };
        // Free-sugar limit is 10% of energy, so 50% of the limit = 5% of
        // energy. Green up to 5%, amber between 5% and 10%, red above 10%.
        const sugarToneFor = (value, limit) => {
            if (!limit) return '';
            const ratio = value / limit;
            if (ratio > 1) return 'low';
            return ratio <= 0.5 ? 'good' : 'warn';
        };
        const item = (key, label, value, limit, unit, tone = '') => {
            // Current and target share one token, like the ring labels ("52/149 г"),
            // so the line stays on one row on a 340px card.
            const target = limit > 0
                ? `<span class="nutrition-extras__target">/${fmt(limit)} ${escapeHtml(unit)}</span>`
                : `<span class="nutrition-extras__target">${escapeHtml(unit)}</span>`;
            return `
                <span class="nutrition-extras__item">
                    <span class="nutrition-extras__label">
                        ${this.nutrientInfoTrigger(key, label, 'nutrition-extras__label-text')}
                    </span>
                    <span class="nutrition-extras__value ${tone ? `nutrition-extras__value--${tone}` : ''}">${fmt(value)}${target}</span>
                </span>
            `;
        };

        const parts = [];
        // Always render all three fixed columns, even with zero values: hiding
        // the row on a fresh day and revealing it after the first meal made the
        // footer look like it was jumping in and out of the layout.
        const fiberTone = limits.fiber && fiber >= limits.fiber ? 'good' : '';
        parts.push(item('fiber', 'Клетчатка', fiber, limits.fiber, 'г', fiberTone));
        parts.push(item('sugar', 'Сахар', sugar, limits.sugar, 'г', sugarToneFor(sugar, limits.sugar)));
        parts.push(item('sodium', 'Натрий', sodium, limits.sodium, 'мг', toneFor(sodium, limits.sodium)));

        return `<div class="nutrition-extras" role="group" aria-label="Клетчатка, добавленный сахар и натрий">${parts.join('')}</div>`;
    },

    /**
     * Sparkline for exercise progress (tonnage or e1RM).
     * Accepts either an array of numbers or an array of objects { value, timestamp, session_id }.
     * Shows first/last dates, period, and delta from previous point.
     */
    sparkline(data, height = 72, label = 'Динамика тоннажа (кг)') {
        if (!data || data.length === 0) return '<div class="text-xs text-surface-400 h-20 flex items-center justify-center">Нет истории тренировок</div>';

        // Normalize data to array of { value, label, timestamp }
        const points = data.map(d => {
            if (typeof d === 'number') return { value: d, label: '', timestamp: null };
            return {
                value: d.value ?? d,
                label: d.label ?? '',
                timestamp: d.timestamp ?? d.date ?? null,
            };
        });

        const formatNum = (n) => Math.round(n).toLocaleString();
        const values = points.map(p => Number(p.value) || 0);
        const min = Math.min(...values);
        const max = Math.max(...values);
        const range = max - min || 1;
        const last = values[values.length - 1];
        const first = values[0];
        const trend = last > first ? '↑' : last < first ? '↓' : '→';
        const trendColor = last > first ? 'text-lime-600 dark:text-lime-400' : last < first ? 'text-rose-500 dark:text-rose-400' : 'text-surface-500 dark:text-surface-400';

        // Delta from previous point (not from first)
        const prev = values.length > 1 ? values[values.length - 2] : first;
        const deltaAbs = last - prev;
        const deltaPct = prev !== 0 ? Math.round((deltaAbs / prev) * 100) : 0;
        const deltaStr = deltaAbs !== 0 ? `${deltaAbs > 0 ? '+' : ''}${formatNum(deltaAbs)} кг (${deltaPct > 0 ? '+' : ''}${deltaPct}%)` : 'без изменений';

        // First/last dates for period context
        const firstDate = points[0].timestamp ? new Date(points[0].timestamp).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' }) : '';
        const lastDate = points[points.length - 1].timestamp ? new Date(points[points.length - 1].timestamp).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' }) : '';
        const periodLabel = firstDate && lastDate ? `${firstDate} — ${lastDate}` : '';

        const toY = (v) => 85 - ((v - min) / range) * 60;

        const coords = points.map((_, i) => ({
            x: points.length > 1 ? 5 + (i / (points.length - 1)) * 90 : 50,
            y: toY(values[i])
        }));

        const gradientId = `sparkline-gradient-${++sparklineSeq}`;
        const lastPoint = coords[coords.length - 1];
        const linePath = buildSmoothPath(coords);
        const areaPath = `${linePath} L ${lastPoint.x} 100 L ${coords[0].x} 100 Z`;

        const lastX = points.length === 1 ? 50 : lastPoint.x;
        const lastY = points.length === 1 ? 55 : lastPoint.y;

        return `
            <div class="w-full text-surface-500 dark:text-zinc-200">
                <div class="pb-2 mb-2 border-b border-surface-200 dark:border-white/10">
                    <div class="text-xs text-surface-500 dark:text-surface-400 font-medium mb-1">${label}</div>
                    ${periodLabel ? `<div class="text-[10px] text-surface-400 dark:text-surface-500 mb-1">${periodLabel} (${points.length} тренировок)</div>` : ''}
                    <div class="flex justify-between items-baseline flex-wrap gap-1">
                        <span class="text-[10px] text-surface-400 dark:text-surface-500 font-mono">${formatNum(min)} кг</span>
                        <div class="flex items-center gap-1 flex-wrap">
                            <span class="text-xs text-surface-400 dark:text-surface-500">Последняя:</span>
                            <span class="text-sm font-bold font-mono ${trendColor}">${formatNum(last)} ${trend}</span>
                            <span class="text-[10px] text-surface-400 dark:text-surface-500">(${deltaStr})</span>
                        </div>
                        <span class="text-[10px] text-surface-400 dark:text-surface-500 font-mono">${formatNum(max)} кг</span>
                    </div>
                </div>
                <div class="pt-2">
                    <div class="relative w-full">
                        <svg class="block w-full" width="100%" height="${height}" viewBox="0 0 100 100" preserveAspectRatio="none">
                            <defs>
                                <linearGradient id="${gradientId}" x1="0%" y1="100%" x2="0%" y2="0%">
                                    <stop offset="0%" stop-color="currentColor" stop-opacity="0.22"/>
                                    <stop offset="100%" stop-color="currentColor" stop-opacity="0"/>
                                </linearGradient>
                            </defs>
                            <g stroke="currentColor" stroke-opacity="0.10" stroke-width="0.5" stroke-dasharray="3 3" vector-effect="non-scaling-stroke">
                                <line x1="0" y1="35" x2="100" y2="35"/>
                                <line x1="0" y1="65" x2="100" y2="65"/>
                            </g>
                            ${points.length === 1
                                ? ''
                                : `
                                    <path d="${areaPath}" fill="url(#${gradientId})" stroke="none"/>
                                    <path d="${linePath}" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke"/>
                                `}
                        </svg>
                        <div class="absolute pointer-events-none -translate-x-1/2 -translate-y-1/2 w-2.5 h-2.5 rounded-full border-2 border-surface-50 dark:border-zinc-900 bg-surface-500 dark:bg-zinc-200 shadow-[0_0_4px_rgba(113,113,122,0.55)] dark:shadow-[0_0_8px_rgba(228,228,231,0.45)]" style="left: ${lastX}%; top: ${lastY}%;"></div>
                    </div>
                </div>
            </div>
        `;
    },

    /**
     * Smooth area line chart for the tonnage module. `series` is the dense
     * bucket list from /workouts/tonnage ({ key, label, tonnage_kg }).
     *
     * Points are laid out in equal-width slots so the invisible hover/tap hit
     * zones tile the plot without overlapping, while the bezier curve and the
     * marker share the exact same coordinates. Label thinning keeps long ranges
     * readable on narrow screens. Interaction is bound by the caller on
     * `[data-role="tonnage-chart"]` (see Workouts.bindTonnageChart).
     */
    tonnageLineChart(series = [], { valueKey = 'tonnage_kg', height = 128, emptyText = 'Нет данных за период' } = {}) {
        const points = (series || []).filter(p => p && p[valueKey] !== undefined && p[valueKey] !== null);
        if (points.length === 0) {
            return `<div class="text-xs text-surface-400 h-20 flex items-center justify-center">${escapeHtml(emptyText)}</div>`;
        }

        const values = points.map(p => Number(p[valueKey]) || 0);
        const max = Math.max(...values);
        // Anchor the baseline at zero so empty buckets stay visibly flat.
        const min = Math.min(0, ...values);
        const range = (max - min) || 1;
        const total = values.reduce((sum, v) => sum + v, 0);

        const slot = 100 / points.length;
        const top = 10;
        const bottom = 90;
        const coords = values.map((value, i) => ({
            x: slot * (i + 0.5),
            y: bottom - ((value - min) / range) * (bottom - top),
        }));

        const gradientId = `tonnage-area-${++tonnageChartSeq}`;
        const linePath = buildSmoothPath(coords);
        const first = coords[0];
        const last = coords[coords.length - 1];
        const areaPath = `${linePath} L ${last.x.toFixed(2)} ${bottom} L ${first.x.toFixed(2)} ${bottom} Z`;

        // Thin labels so long ranges never overlap on mobile. The last bucket
        // label is skipped (its value is available in the readout). Labels are
        // positioned at the bucket centres instead of equal flex cells, so a
        // 30-day range never truncates "21 ноя" into "2...".
        const maxLabels = points.length > 14 ? 5 : 6;
        const step = Math.max(1, Math.ceil(points.length / maxLabels));
        const lastIndex = points.length - 1;

        const chartPoints = points.map((point, i) => ({
            x: coords[i].x,
            y: coords[i].y,
            label: String(point.label ?? point.key ?? ''),
            value: values[i],
        }));

        const hits = chartPoints.map((_, i) => `
            <div class="absolute inset-y-0 cursor-pointer" data-tonnage-hit="${i}"
                 style="left: ${(i * slot).toFixed(2)}%; width: ${slot.toFixed(2)}%;"></div>
        `).join('');

        const labels = [];
        for (let i = 0; i < lastIndex; i += step) {
            const x = coords[i].x;
            const align = x < 9 ? 'translateX(0)' : x > 91 ? 'translateX(-100%)' : 'translateX(-50%)';
            labels.push(`
                <span class="absolute top-0 whitespace-nowrap text-[9.5px] leading-none tabular-nums text-surface-400 dark:text-surface-500 sm:text-[10px]"
                      style="left: ${x.toFixed(2)}%; transform: ${align};">${escapeHtml(String(points[i].label ?? ''))}</span>
            `);
        }

        const lastPoint = chartPoints[lastIndex];
        // Readout shows period total, not just the last point's value
        const defaultReadout = `За период: ${Math.round(total).toLocaleString('ru-RU')} кг`;

        // Y-axis labels: min, mid, max
        const yAxisLabels = `
            <div class="absolute left-0 top-0 bottom-0 w-16 flex flex-col justify-between pr-2 pointer-events-none">
                <span class="text-[9.5px] tabular-nums text-surface-400 dark:text-surface-500 text-right sm:text-[10px]">${max > 0 ? Math.round(max).toLocaleString('ru-RU') : '0'} кг</span>
                <span class="text-[9.5px] tabular-nums text-surface-400 dark:text-surface-500 text-right sm:text-[10px]">${max > 0 ? Math.round(max / 2).toLocaleString('ru-RU') : '0'} кг</span>
                <span class="text-[9.5px] tabular-nums text-surface-400 dark:text-surface-500 text-right sm:text-[10px]">0 кг</span>
            </div>
        `;

        return `
            <div class="w-full select-none text-primary-600 dark:text-zinc-100" data-role="tonnage-chart" data-points='${escapeHtml(JSON.stringify(chartPoints))}'>
                <div class="relative w-full touch-pan-y" style="height: ${height}px">
                    <div class="absolute left-0 top-0 bottom-0 w-16">${yAxisLabels}</div>
                    <svg class="block w-full h-full" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
                        <defs>
                            <linearGradient id="${gradientId}" x1="0%" y1="100%" x2="0%" y2="0%">
                                <stop offset="0%" stop-color="currentColor" stop-opacity="0.26"/>
                                <stop offset="100%" stop-color="currentColor" stop-opacity="0"/>
                            </linearGradient>
                        </defs>
                        <g stroke="currentColor" stroke-opacity="0.10" stroke-width="0.5" stroke-dasharray="3 3" vector-effect="non-scaling-stroke">
                            <line x1="0" y1="36" x2="100" y2="36"/>
                            <line x1="0" y1="63" x2="100" y2="63"/>
                        </g>
                        ${points.length > 1 ? `
                            <path d="${areaPath}" fill="url(#${gradientId})" stroke="none"/>
                            <path d="${linePath}" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke"/>
                        ` : ''}
                    </svg>

                    <div data-tonnage-guide class="pointer-events-none absolute inset-y-0 w-px bg-current transition-opacity duration-150"
                         style="left: ${last.x.toFixed(2)}%;"></div>
                    <div data-tonnage-marker class="pointer-events-none absolute w-2.5 h-2.5 rounded-full -translate-x-1/2 -translate-y-1/2 border-2 border-surface-50 dark:border-zinc-900 bg-primary-600 dark:bg-zinc-100 shadow-[0_0_6px_rgba(163,230,53,0.5)] transition-opacity duration-150"
                         style="left: ${last.x.toFixed(2)}%; top: ${last.y.toFixed(2)}%;"></div>

                    <div data-tonnage-surface class="absolute inset-0">${hits}</div>
                </div>

                <div class="relative mt-1.5 h-3.5">${labels.join('')}</div>

                <div class="mt-2 flex items-center justify-between gap-2 pl-16 text-[10.5px] text-surface-400 dark:text-surface-500 sm:text-[11px]">
                    <span data-tonnage-readout class="font-mono truncate" aria-live="polite">${escapeHtml(defaultReadout)}</span>
                    <span class="font-mono flex-shrink-0">${points.length > 1 ? `Макс: ${Math.round(max).toLocaleString('ru-RU')} кг` : ''}</span>
                </div>
            </div>
        `;
    },

    /**
     * Compact progression chart for a single exercise in the history detail.
     *
     * `points` is the server's tonnage/e1RM series:
     * `[{ value, session_id, timestamp }]`. The point that belongs to the
     * session being viewed is highlighted (the latest one stands in when the
     * series has no match, e.g. a legacy session without a stable id).
     * Unlike the dashboard area chart this keeps a straight polyline so sparse
     * measurements are not visually invented between sessions.
     */
    exerciseTrendChart(points = [], { unit = 'кг', currentSessionId = null, height = 104 } = {}) {
        const clean = (Array.isArray(points) ? points : [])
            .map((point) => ({
                value: Number(point?.value),
                session_id: point?.session_id ?? null,
                timestamp: point?.timestamp ?? null,
            }))
            .filter((point) => Number.isFinite(point.value));

        if (clean.length < 2) {
            return '<div class="history-trend-empty">Пока недостаточно данных для графика — это первая тренировка с таким результатом.</div>';
        }

        const values = clean.map((point) => point.value);
        const rawMin = Math.min(...values);
        const rawMax = Math.max(...values);
        const span = rawMax - rawMin;
        const pad = span > 0 ? span * 0.18 : Math.max(1, Math.abs(rawMax) * 0.08);
        const min = Math.max(0, rawMin - pad);
        const max = rawMax + pad;
        const range = max - min || 1;

        const W = 320;
        const H = Math.max(72, Number(height) || 104);
        const left = 34;
        const right = 10;
        const top = 12;
        const bottom = 22;
        const plotW = W - left - right;
        const plotH = H - top - bottom;

        const xAt = (index) => left + (index / (clean.length - 1)) * plotW;
        const yAt = (value) => top + (1 - (value - min) / range) * plotH;
        const coords = clean.map((point, index) => ({
            ...point,
            x: xAt(index),
            y: yAt(point.value),
        }));

        const linePath = coords
            .map((point, index) => `${index === 0 ? 'M' : 'L'} ${point.x.toFixed(2)} ${point.y.toFixed(2)}`)
            .join(' ');
        const baseY = (H - bottom).toFixed(2);
        const areaPath = `${linePath} L ${coords[coords.length - 1].x.toFixed(2)} ${baseY} L ${coords[0].x.toFixed(2)} ${baseY} Z`;

        let currentIndex = clean.findIndex(
            (point) => currentSessionId != null && point.session_id != null
                && String(point.session_id) === String(currentSessionId),
        );
        if (currentIndex < 0) currentIndex = clean.length - 1;

        const formatValue = (value) => {
            const rounded = Math.round(value * 10) / 10;
            if (Math.abs(rounded - Math.round(rounded)) < 0.05) {
                return Math.round(rounded).toLocaleString('ru-RU');
            }
            return rounded.toFixed(1).replace('.', ',');
        };
        const formatAxisDate = (timestamp) => {
            if (!timestamp) return '';
            const date = new Date(timestamp);
            if (Number.isNaN(date.getTime())) return '';
            return date.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' }).replace('.', '');
        };

        const yTicks = span > 0
            ? [
                { value: rawMax, y: yAt(rawMax) },
                { value: (rawMax + rawMin) / 2, y: yAt((rawMax + rawMin) / 2) },
                { value: rawMin, y: yAt(rawMin) },
            ]
            : [{ value: rawMax, y: yAt(rawMax) }];

        const firstDate = formatAxisDate(clean[0].timestamp);
        const lastDate = formatAxisDate(clean[clean.length - 1].timestamp);
        const xLabelIndexes = [0];
        if (clean.length >= 5) xLabelIndexes.push(Math.round((clean.length - 1) / 2));
        xLabelIndexes.push(clean.length - 1);
        const xLabels = [...new Set(xLabelIndexes)].map((index) => {
            const coord = coords[index];
            const label = formatAxisDate(coord.timestamp);
            if (!label) return '';
            const anchor = index === 0 ? 'start' : index === clean.length - 1 ? 'end' : 'middle';
            return `<text class="history-trend-label" x="${coord.x.toFixed(2)}" y="${(H - 5).toFixed(2)}" text-anchor="${anchor}">${escapeHtml(label)}</text>`;
        }).join('');

        const gradientId = `exercise-trend-area-${++trendChartSeq}`;
        const current = coords[currentIndex];
        const currentValue = formatValue(clean[currentIndex].value);
        const ariaLabel = `Динамика: ${formatValue(clean[0].value)} — ${formatValue(clean[clean.length - 1].value)} ${unit}, тренировок: ${clean.length}`;

        return `
            <div class="history-trend-chart">
                <svg class="history-trend-chart__svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="${escapeHtml(ariaLabel)}">
                    <defs>
                        <linearGradient id="${gradientId}" x1="0%" y1="0%" x2="0%" y2="100%">
                            <stop offset="0%" class="history-trend-area-stop" stop-opacity="0.28"/>
                            <stop offset="100%" class="history-trend-area-stop" stop-opacity="0"/>
                        </linearGradient>
                    </defs>
                    ${yTicks.map((tick) => `
                        <line class="history-trend-grid" x1="${left}" x2="${W - right}" y1="${tick.y.toFixed(2)}" y2="${tick.y.toFixed(2)}"/>
                        <text class="history-trend-axis" x="${left - 6}" y="${(tick.y + 3).toFixed(2)}" text-anchor="end">${escapeHtml(formatValue(tick.value))}</text>
                    `).join('')}
                    <line class="history-trend-current-line" x1="${current.x.toFixed(2)}" x2="${current.x.toFixed(2)}" y1="${top}" y2="${(H - bottom).toFixed(2)}"/>
                    <path class="history-trend-area" d="${areaPath}" fill="url(#${gradientId})"/>
                    <path class="history-trend-line" d="${linePath}"/>
                    ${coords.map((point, index) => index === currentIndex
                        ? `<circle class="history-trend-dot-halo" cx="${point.x.toFixed(2)}" cy="${point.y.toFixed(2)}" r="7"/>
                           <circle class="history-trend-dot history-trend-dot--current" cx="${point.x.toFixed(2)}" cy="${point.y.toFixed(2)}" r="3.6"/>`
                        : `<circle class="history-trend-dot" cx="${point.x.toFixed(2)}" cy="${point.y.toFixed(2)}" r="2.2"/>`).join('')}
                    ${xLabels}
                </svg>
                <span class="sr-only">Текущее значение: ${escapeHtml(currentValue)} ${escapeHtml(unit)}</span>
            </div>
        `;
    },
};
