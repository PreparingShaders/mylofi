/**
 * Meal presentation: type labels and icons, quality metrics, macro rings,
 * carousels, nutrition summaries and the full meal card photo renderer.
 *
 * Methods are mixed into the `Components` singleton, so `this.mealMacroRing`
 * and the other sibling renderers keep resolving exactly as before.
 */
import { Utils } from '../utils.js';
import { DB } from '../db.js';
import { escapeHtml } from '../html.js';
import { buildSummaryProseSegments } from '../nutrition/summary-prose.js';

/**
 * Unified meal type configuration - single source of truth for labels and icons.
 */
const MEAL_TYPE_CONFIG = {
    breakfast: { label: 'Завтрак', icon: 'sunrise', iconPath: '<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9Z"/><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M10 4v4"/>' },
    lunch: { label: 'Обед', icon: 'utensils', iconPath: '<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 2v20"/><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M17 2v20"/><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M7 2v20"/><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M2 10h20"/><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M2 14h20"/>' },
    dinner: { label: 'Ужин', icon: 'moon', iconPath: '<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M18 8a2 2 0 0 0 0-4 2 2 0 0 0-4 0 2 2 0 0 0 4 0Z"/><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M2 8h20"/><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 16V12a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v4"/>' },
    snack: { label: 'Перекус', icon: 'cookie', iconPath: '<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Z"/><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 8v.01"/><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M8 12v.01"/><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M16 12v.01"/><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 16v.01"/>' },
};

/**
 * Icons for the card action buttons. They are stroke-based like the meal-type
 * icons so the top-right pair reads as one set on the photo.
 */
const MEAL_ACTION_ICON_PATHS = {
    edit: '<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 20h4l10.5-10.5a2.12 2.12 0 0 0-3-3L5 17v3Z"/><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M13.5 6.5l4 4"/>',
    trash: '<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 7h16"/><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M10 4h4"/><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 7l1 13h10l1-13"/><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M10 11v6"/><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M14 11v6"/>',
    retry: '<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M11.25 9v3.046a2.25 2.25 0 1 1-1.5 0V9h1.5z"/><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M18.75 9c0 4.877-3.82 8.867-8.75 9.646A9 9 0 0 1 4.5 7.318a8.96 8.96 0 0 1 14.25 1.69z"/>',
};
/* Verdict personas. The label is deliberately short: the badge shares a line
   with the "Вердикт нутрициолога" heading on a 375px screen, so anything longer
   wraps the header instead of sitting next to the score. An unknown key renders
   no badge at all rather than an empty pill - a meal analysed before personas
   existed simply has no voice to show. */
const AI_PERSONA_META = {
    kind: { label: 'Добрый нутрициолог' },
    strict: { label: 'Строгий тренер' },
    sarcastic: { label: 'Саркастичный нутрициолог' },
    jarvis: { label: 'J.A.R.V.I.S.' },
    mentor: { label: 'Наставник' },
    motivator: { label: 'Мотиватор' },
    scientist: { label: 'Аналитик' },
    custom: { label: 'Ваш стиль' },
};

export const mealComponents = {
    mealTypeLabel(type) {
        return MEAL_TYPE_CONFIG[type]?.label || 'Приём пищи';
    },

    mealTypeIcon(type, className = 'w-4 h-4') {
        const iconPath = MEAL_TYPE_CONFIG[type]?.iconPath || MEAL_TYPE_CONFIG.lunch.iconPath;
        return `<svg class="${className}" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">${iconPath}</svg>`;
    },

    /**
     * Icon for a card action button. The buttons on the photo are icon-only, so
     * the name lives in the button's own `aria-label`/`title` rather than in
     * text next to the glyph.
     */
    mealActionIcon(icon, className = 'w-3.5 h-3.5') {
        const paths = MEAL_ACTION_ICON_PATHS[icon];
        if (!paths) return '';
        return `<svg class="${className}" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">${paths}</svg>`;
    },

    /**
     * AI quality badge for a single meal, as a whole number out of ten: "8/10".
     * Any raw score is normalised first, so a float 0-1 answer, the 0-100 macro
     * fallback and the 1-10 API value all land on the same integer; a meal with
     * nothing to score keeps the neutral placeholder instead of a hard "1/10".
     *
     * A themed chip from the card's own tokens rather than the black glass pill:
     * the score sits in the verdict header, on the card background, and a black
     * pill there read as a system badge floating over a white card.
     */
    /**
     * Plain-spoken verdict for a meal score, so a non-expert does not have to
     * translate "5/10" into "нормальная это еда или нет". The four bands match
     * the prompt's scoring scale and share one tone with the score chip.
     */
    mealQualityMeta(score) {
        const value = Number(score);
        if (!Number.isFinite(value) || value <= 0) return { tone: 'none', label: '' };
        if (value >= 8) return { tone: 'good', label: 'Хороший выбор' };
        if (value >= 6) return { tone: 'ok', label: 'Нормальный выбор' };
        if (value >= 4) return { tone: 'warn', label: 'Спорный выбор' };
        return { tone: 'low', label: 'Не лучший выбор' };
    },

    qualityBadge(score) {
        const value = Utils.qualityScoreFromAI(score);
        const meta = this.mealQualityMeta(value);
        const baseClasses = `meal-card-quality meal-card-quality--${meta.tone} inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold tabular-nums font-medium`;
        if (value === null) {
            return `<span class="${baseClasses}" aria-label="ИИ-качество не рассчитано">✦ ИИ —<span class="opacity-60">/10</span></span>`;
        }
        return `<span class="${baseClasses}" aria-label="ИИ-качество ${value} из 10">✦ ИИ ${value}<span class="opacity-60">/10</span></span>`;
    },

    /**
     * Deterministic goal check for one meal.
     *
     * The AI prose is not allowed to repeat macro digits, so the card itself
     * states the one thing the user actually asks: does this meal keep the day
     * inside the targets, come close to a limit, or push it over? The check is
     * run against the running day totals at the moment the meal was eaten, not
     * the final day totals, so a late dinner cannot be blamed on breakfast.
     *
     * Returns `{ tone, label, detail }` or null when there is no daily target
     * (or no context, e.g. the week/month view where per-day goals do not
     * apply). The reference ceilings arrive from the API with the profile
     * targets: free sugars at 10% of energy, sodium at the public-health
     * ceiling, fibre from the 14 g per 1000 kcal guideline with a 25 g floor.
     */
    /**
     * Daily reference limits for the three nutrients beyond KBZhU.
     *
     * The API derives these from the user's calorie target and returns them
     * next to the four macros. The formula below is only a fallback for an old
     * payload or an offline cache, so both the meal card and the dashboard use
     * the same numbers whenever the server answered.
     */
    extraNutrientTargets(targets = {}) {
        const calories = Number(targets.target_calories) || 0;
        const positive = (value) => {
            const number = Number(value);
            return Number.isFinite(number) && number > 0 ? number : null;
        };
        const apiFiber = positive(targets.target_fiber_g ?? targets.target_fiber);
        const apiSugar = positive(targets.target_sugar_g ?? targets.target_sugar);
        const apiSodium = positive(targets.target_sodium_mg ?? targets.target_sodium);
        return {
            fiber: apiFiber ?? (calories > 0 ? Math.max(Math.round((calories / 1000) * 14), 25) : 0),
            sugar: apiSugar ?? (calories > 0 ? Math.round((calories * 0.1) / 4) : 0),
            sodium: apiSodium ?? 2000,
        };
    },

    mealGoalStatus(meal, context) {
        if (!meal || !context) return null;
        const targets = context.targets || {};
        const after = context.after || {};
        const num = (value) => (Number.isFinite(Number(value)) ? Number(value) : 0);
        const fmt = (value) => String(Math.round(num(value)));

        const targetCalories = num(targets.target_calories);
        const targetProtein = num(targets.target_protein);
        const targetFat = num(targets.target_fat);
        const targetCarbs = num(targets.target_carbs);
        if (!targetCalories && !targetProtein && !targetFat && !targetCarbs) return null;

        const checks = [];
        const addCheck = (label, limit, unit, value) => {
            if (!limit || !Number.isFinite(value)) return;
            checks.push({ label, limit, unit, value, ratio: value / limit });
        };
        const extraLimits = this.extraNutrientTargets(targets);
        addCheck('Калории', targetCalories, 'ккал', num(after.calories));
        addCheck('Жиры', targetFat, 'г', num(after.fat));
        addCheck('Углеводы', targetCarbs, 'г', num(after.carbs));
        if (extraLimits.sugar) {
            addCheck('Сахар', extraLimits.sugar, 'г', num(after.sugar));
        }
        addCheck('Натрий', extraLimits.sodium, 'мг', num(after.sodium));

        const worst = (list) => list.slice().sort((a, b) => b.ratio - a.ratio)[0];
        const overList = checks
            .filter((c) => c.ratio > 1)
            .sort((a, b) => b.ratio - a.ratio);
        if (overList.length) {
            // Name every exceeded nutrient, but without repeating the day's
            // numbers: the dashboard already shows them, and the card should
            // read as one short line instead of a numeric report.
            const detail = overList
                .map((c) => c.label.toLowerCase())
                .join(' · ');
            return {
                tone: 'low',
                label: 'Выше нормы',
                detail,
            };
        }

        const near = worst(checks.filter((c) => c.label !== 'Калории' && c.ratio >= 0.85));
        if (near) {
            return {
                tone: 'warn',
                label: 'Почти лимит',
                detail: `${near.label.toLowerCase()} ${fmt(near.value)} из ${fmt(near.limit)} ${near.unit} · осталось ${fmt(Math.max(0, near.limit - near.value))} ${near.unit}`,
            };
        }

        const remaining = [];
        if (targetCalories) remaining.push(`${fmt(Math.max(0, targetCalories - num(after.calories)))} ккал`);
        if (targetProtein) remaining.push(`${fmt(Math.max(0, targetProtein - num(after.protein)))} г белка`);
        return {
            tone: 'good',
            label: 'В рамках цели',
            detail: remaining.length ? `осталось ${remaining.join(' · ')}` : 'дневные лимиты не превышены',
        };
    },

    /**
     * Icon for the goal/advice strip. The tone decides the glyph, so the strip
     * reads as good / warning / violation before the text is parsed.
     */
    mealAdviceIcon(tone) {
        const paths = {
            good: '<circle cx="12" cy="12" r="9"/><path d="m8.5 12.5 2.5 2.5 4.5-5"/>',
            warn: '<path d="M12 9v4"/><path d="M12 17h.01"/><path d="M10.3 3.9 2.4 18a2 2 0 0 0 1.7 3h15.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z"/>',
            low: '<circle cx="12" cy="12" r="9"/><path d="m15 9-6 6"/><path d="m9 9 6 6"/>',
            neutral: '<path d="M9 18h6"/><path d="M10 22h4"/><path d="M12 2a7 7 0 0 0-4 12.7V17h8v-2.3A7 7 0 0 0 12 2Z"/>',
        };
        return `<svg class="meal-card-verdict__advice-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[tone] || paths.neutral}</svg>`;
    },

    /**
     * One-line goal status above the advice: a coloured label plus the running
     * remainder or the overrun. Kept out of the advice box so the box stays a
     * single actionable sentence and the status reads as a scannable data row.
     */
    mealGoalRow(status) {
        if (!status) return '';
        return `
            <div class="meal-card-goal meal-card-goal--${status.tone}">
                ${this.mealAdviceIcon(status.tone)}
                <span class="meal-card-goal__label">${escapeHtml(status.label)}</span>
                <span class="meal-card-goal__detail">${escapeHtml(status.detail)}</span>
            </div>
        `;
    },

    /**
     * Structured "Пищевая ценность" strip for the meal card: fibre, free sugars
     * and sodium, each shown as "fact / daily norm" plus a plain status word
     * ("мало", "в норме", "много", "перебор"). Giving every number a target
     * and a verdict turns a cryptic line of figures into something a non-expert
     * can read; a nutrient the analysis did not return is omitted rather than
     * printed as a zero. Sugar and sodium are judged against the dish's own
     * share of the daily ceiling, not the running day total.
     */
    mealExtraNutrients(meal, context) {
        if (!meal) return '';
        const limits = this.extraNutrientTargets(context?.targets || {});
        const num = (value) => {
            if (value === null || value === undefined || value === '') return null;
            const parsed = Number(value);
            return Number.isFinite(parsed) ? parsed : null;
        };
        const fmt = (value, unit) => {
            const rounded = unit === 'мг' ? Math.round(value) : Math.round(value * 10) / 10;
            const text = Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1).replace('.', ',');
            return `${text} ${unit}`;
        };

        const entries = [];
        const fiber = num(meal.fiber_g);
        if (fiber !== null) {
            let status = '';
            let tone = '';
            if (limits.fiber > 0) {
                const ratio = fiber / limits.fiber;
                if (ratio < 0.2) { status = 'мало'; tone = 'low'; }
                else if (ratio < 0.85) { status = 'мало'; tone = 'warn'; }
                else { status = 'норма'; tone = 'good'; }
            }
            entries.push({
                label: 'Клетчатка',
                value: fiber,
                unit: 'г',
                target: limits.fiber > 0 ? limits.fiber : null,
                status,
                tone,
                title: 'Клетчатка в этом блюде. Норма за день: 14 г на 1000 ккал',
            });
        }

        const sugar = num(meal.sugar_g);
        if (sugar !== null) {
            let status = '';
            let tone = '';
            if (limits.sugar > 0) {
                const ratio = sugar / limits.sugar;
                if (ratio > 1) { status = 'перебор'; tone = 'low'; }
                else if (ratio >= 0.35) { status = 'много'; tone = 'warn'; }
                else { status = 'немного'; tone = ''; }
            }
            entries.push({
                label: 'Сахар',
                value: sugar,
                unit: 'г',
                target: limits.sugar > 0 ? limits.sugar : null,
                status,
                tone,
                title: 'Свободный (добавленный) сахар в этом блюде',
            });
        }

        const sodium = num(meal.sodium_mg);
        if (sodium !== null) {
            let status = '';
            let tone = '';
            if (limits.sodium > 0) {
                const ratio = sodium / limits.sodium;
                if (ratio > 1) { status = 'перебор'; tone = 'low'; }
                // A dish giving a quarter of the daily sodium ceiling is
                // already worth an amber flag (580 / 2000 mg = 29%).
                else if (ratio >= 0.25) { status = 'много'; tone = 'warn'; }
                else { status = 'немного'; tone = ''; }
            }
            entries.push({
                label: 'Натрий',
                value: sodium,
                unit: 'мг',
                target: limits.sodium > 0 ? limits.sodium : null,
                status,
                tone,
                title: 'Натрий в этом блюде. Верхняя граница за день',
            });
        }

        if (!entries.length) return '';
        return `
            <div class="meal-card-nutrients">
                <p class="meal-card-nutrients__title">Пищевая ценность</p>
                <div class="meal-card-nutrients__grid">
                    ${entries.map((entry) => `
                        <div class="meal-card-nutrient ${entry.tone ? `meal-card-nutrient--${entry.tone}` : ''}"${entry.title ? ` title="${escapeHtml(entry.title)}"` : ''}>
                            <div class="meal-card-nutrient__head">
                                <span class="meal-card-nutrient__label">${escapeHtml(entry.label)}</span>
                                ${entry.status ? `<span class="meal-card-nutrient__status">${escapeHtml(entry.status)}</span>` : ''}
                            </div>
                            <span class="meal-card-nutrient__value">${escapeHtml(fmt(entry.value, entry.unit))}${entry.target ? `<span class="meal-card-nutrient__target"> / ${escapeHtml(fmt(entry.target, entry.unit))}</span>` : ''}</span>
                        </div>
                    `).join('')}
                </div>
            </div>
        `;
    },

    /**
     * Parse quality_reason JSON and render the three criteria as compact score
     * chips. The card only ever shows the first three (the validator caps the
     * stored list too), so no "+1" chip competes with the actual grades.
     * Falls back to plain text if JSON parsing fails.
     */
    qualityMetrics(qualityReason, { limit = 3 } = {}) {
        if (!qualityReason) return '';
        let metrics = [];
        try {
            metrics = JSON.parse(qualityReason);
        } catch (e) {
            return `<p class="meal-card-ai__text text-white/70">${escapeHtml(qualityReason)}</p>`;
        }
        if (!Array.isArray(metrics) || metrics.length === 0) return '';
        const maxScore = 10;
        const shown = metrics.slice(0, limit);

        return `
            <div class="meal-card-metrics">
                ${shown.map(m => {
                    const score = Math.max(0, Math.min(maxScore, Number(m.score) || 0));
                    const tone = score / maxScore >= 0.8 ? 'good' : (score / maxScore >= 0.6 ? 'mid' : 'low');
                    const scoreLabel = Number.isInteger(score) ? String(score) : score.toFixed(1);
                    return `
                        <span class="meal-card-metric meal-card-metric--${tone}" title="${escapeHtml(m.label || 'Метрика')}: ${scoreLabel} из 10">
                            <span class="meal-card-metric__name">${escapeHtml(m.label || 'Метрика')}</span>
                            <span class="meal-card-metric__score">${scoreLabel}<span class="meal-card-metric__out">/10</span></span>
                        </span>
                    `;
                }).join('')}
            </div>
        `;
    },

    /**
     * Small neutral chip naming the voice a verdict was written in: an accent dot
     * plus the label, no emoji. Empty string when the meal carries no persona
     * (analysed before the feature, or still pending), so the caller can put it
     * unconditionally where it belongs.
     */
    personaBadge(persona) {
        const key = String(persona ?? '').trim().toLowerCase();
        const meta = AI_PERSONA_META[key];
        if (!meta) return '';
        return `<span class="meal-card-persona" role="note" title="Стиль нутрициолога: ${escapeHtml(meta.label)}"><span class="meal-card-persona__dot" aria-hidden="true"></span><span class="truncate">${escapeHtml(meta.label)}</span></span>`;
    },

    /**
     * One compact KBZhU ring for a meal card, drawn in the main-ring visual
     * language: a background track plus up to three round-cap arcs (protein /
     * fat / carbs) whose lengths are each macro's share of the dish's macro
     * calories (4/9/4 kcal per g), so the three together fill exactly one ring
     * and no per-meal target is needed. The dish calories sit in the centre as
     * a bare number;
     * the unit lives once in the surrounding cluster's header, not inside the
     * ring, so the figure stays legible at this small size.
     *
     * When the dish has no macros yet (total <= 0, which covers pending /
     * failed meals that carry no figures) the ring falls back to an empty track
     * with a dash in the centre. All colours, track and glow come from the
     * shared --macro-* tokens, so a macro is one colour in either theme.
     */
    mealMacroRing(meal, { size = 44, stroke = 4 } = {}) {
        const safeNum = (value) => (Number.isFinite(Number(value)) ? Number(value) : 0);
        const protein = Math.round(safeNum(meal?.protein_g ?? meal?.protein));
        const fat = Math.round(safeNum(meal?.fat_g ?? meal?.fat));
        const carbs = Math.round(safeNum(meal?.carbs_g ?? meal?.carbs));
        const calories = Math.round(safeNum(meal?.calories));

        const center = size / 2;
        const radius = (size - stroke) / 2;
        const circumference = 2 * Math.PI * radius;

        // Arc length reflects each macro's share of energy (4/9/4 kcal per g),
        // not raw grams: 20 g fat and 40 g carbs are nearly equal in calories,
        // not a 1:2 ratio. The legend below still prints grams. The ratios must
        // sum to 1 over energy, not grams, or an arc can exceed the full circle
        // and the last segment paints over the others.
        const segments = [
            { tone: 'protein', value: protein * 4 },
            { tone: 'fat', value: fat * 9 },
            { tone: 'carbs', value: carbs * 4 },
        ];
        const total = segments.reduce((sum, segment) => sum + segment.value, 0);
        const empty = total <= 0;

        // Each arc starts where the previous one ended, the first at 172deg so the
        // protein arc sits top-left exactly like the dashboard summary ring, then
        // clockwise through fat (top-right) and carbs (bottom); it spans its own
        // share of the circle. A dash of the full circumference as the gap keeps
        // exactly one segment visible per circle. Round caps bleed half a stroke
        // past each end, so the visible arc is a touch longer than its share - at
        // this size that reads as a soft join, which is intended.
        let cumulative = 0;
        const arcs = empty ? '' : segments.map((segment) => {
            const ratio = segment.value / total;
            const arcLength = ratio * circumference;
            const rotation = cumulative * 360 + 172;
            cumulative += ratio;
            if (arcLength <= 0.05) return '';
            return `<circle class="meal-macro-ring__arc meal-macro-ring__arc--${segment.tone}"
                            cx="${center}" cy="${center}" r="${radius}" fill="none" stroke-width="${stroke}"
                            stroke-linecap="round" stroke-dasharray="${arcLength.toFixed(2)} ${circumference.toFixed(2)}"
                            transform="rotate(${rotation.toFixed(2)} ${center} ${center})"/>`;
        }).join('');

        const centerValue = empty ? '—' : calories.toLocaleString('ru-RU');

        return `
            <span class="meal-macro-ring${empty ? ' meal-macro-ring--empty' : ''}" style="width: ${size}px; height: ${size}px;">
                <svg viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" aria-hidden="true">
                    <circle class="meal-macro-ring__track" cx="${center}" cy="${center}" r="${radius}" fill="none" stroke-width="${stroke}"/>
                    ${arcs}
                </svg>
                <span class="meal-macro-ring__center">
                    <span class="meal-macro-ring__center-value">${escapeHtml(centerValue)}</span>
                </span>
            </span>
        `;
    },

    /**
     * Compact B/J/U cluster: the meal ring followed by a vertical legend of three
     * labels (protein -> fat -> carbs, top to bottom, the same order the arcs are
     * drawn clockwise from the top-left, matching the dashboard summary ring), so a `Б 45г` / `Ж 18г` / `У 42г` label
     * always carries the colour of the arc it names. The unit is carried per
     * label, so there is no lone header "г". The cluster is a non-shrinking flex
     * sibling of the dish name, so it can never overlap the time, the actions or
     * the name. A dish with no macros yet (pending / failed) shows dashes in
     * every label.
     */
    mealMacroCluster(meal, { size = 44 } = {}) {
        const safeNum = (value) => (Number.isFinite(Number(value)) ? Number(value) : 0);
        const protein = Math.round(safeNum(meal?.protein_g ?? meal?.protein));
        const fat = Math.round(safeNum(meal?.fat_g ?? meal?.fat));
        const carbs = Math.round(safeNum(meal?.carbs_g ?? meal?.carbs));
        const total = protein + fat + carbs;
        const empty = total <= 0;

        const segments = [
            { tone: 'protein', letter: 'Б', value: protein },
            { tone: 'fat', letter: 'Ж', value: fat },
            { tone: 'carbs', letter: 'У', value: carbs },
        ];

        const items = segments.map((s) => `
            <span class="meal-macro-label meal-macro-label--${s.tone}">
                <span class="meal-macro-label__dot meal-macro-label__dot--${s.tone}" aria-hidden="true"></span><span class="meal-macro-label__text">${escapeHtml(`${s.letter} ${empty ? '—' : `${s.value}г`}`)}</span>
            </span>`).join('');
        return `
            <span class="meal-macro-cluster" role="img"
                  aria-label="Белки ${empty ? '—' : protein}, жиры ${empty ? '—' : fat}, углеводы ${empty ? '—' : carbs}, граммы">
                ${this.mealMacroRing(meal, { size })}
                <span class="meal-macro-cluster__legend">${items}</span>
            </span>
        `;
    },

    /**
     * The recap prose with its figures marked up.
     *
     * The paragraph is the only part of the card that carries numbers (the
     * tone-coded sections are deliberately digit-free), so the digits wear the
     * same accent as the AI score instead of disappearing into a grey block.
     * Escaping happens per fragment, around the highlighted spans, so a quote
     * or an apostrophe can never be turned into an entity mid-highlight.
     */
    dailySummaryProse(text, context = {}) {
        const segments = buildSummaryProseSegments(text, context);
        if (!segments.length) return '';
        return segments.map((segment) => {
            if (segment.type === 'number') {
                return `<span class="daily-summary__num daily-summary__num--${segment.tone}">${escapeHtml(segment.text)}</span>`;
            }
            return escapeHtml(segment.text);
        }).join('');
    },

    /**
     * One metric tile of the daily recap: a compact donut whose fill is the
     * share of the day's target, with label, consumed value and target stacked
     * in the middle. Four of them fit one row on a phone, matching the reference
     * card layout without borrowing the dashboard's larger ring.
     */
    dailySummaryRing({ label, value, target, unit = '', tone = 'calories', format = (v) => Math.round(v).toLocaleString('ru-RU') }) {
        const safeNum = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
        const consumed = safeNum(value);
        const goal = safeNum(target);
        const ratio = goal > 0 ? Math.max(0, Math.min(1, consumed / goal)) : 0;
        const radius = 30;
        const circumference = 2 * Math.PI * radius;
        const offset = circumference * (1 - ratio);
        const valueText = format(consumed);
        const targetText = goal > 0 ? format(goal) : null;
        const unitMarkup = unit ? `<span class="daily-summary__ring-unit"> ${escapeHtml(unit)}</span>` : '';
        const targetMarkup = unit ? ` ${unit}` : '';
        const aria = `${label}: ${valueText}${unit ? ` ${unit}` : ''}${targetText ? ` из ${targetText}${unit ? ` ${unit}` : ''}` : ''}`;
        return `
            <div class="daily-summary__ring daily-summary__ring--${tone}" role="img" aria-label="${escapeHtml(aria)}">
                <svg viewBox="0 0 72 72" aria-hidden="true">
                    <circle class="daily-summary__ring-track" cx="36" cy="36" r="${radius}" />
                    <circle class="daily-summary__ring-arc" cx="36" cy="36" r="${radius}"
                            stroke-dasharray="${circumference.toFixed(2)}"
                            stroke-dashoffset="${offset.toFixed(2)}"
                            transform="rotate(-90 36 36)" />
                </svg>
                <span class="daily-summary__ring-center">
                    <span class="daily-summary__ring-label">${escapeHtml(label)}</span>
                    <span class="daily-summary__ring-value">${escapeHtml(valueText)}${unitMarkup}</span>
                    ${targetText ? `<span class="daily-summary__ring-target">из ${escapeHtml(targetText)}${escapeHtml(targetMarkup)}</span>` : ''}
                </span>
            </div>
        `;
    },

    dailySummaryRings(totals, targets) {
        if (!totals || !targets) return '';
        const safeNum = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
        const num = (v) => Math.round(safeNum(v)).toLocaleString('ru-RU');
        const ring = (label, value, target, unit, tone) =>
            this.dailySummaryRing({ label, value, target, unit, tone, format: num });
        const targetProtein = targets.target_protein ?? targets.target_protein_g;
        const targetFat = targets.target_fat ?? targets.target_fat_g;
        const targetCarbs = targets.target_carbs ?? targets.target_carbs_g;
        return `
            <div class="daily-summary__rings">
                ${ring('Ккал', totals.calories, targets.target_calories, '', 'calories')}
                ${ring('Белки', totals.protein_g, targetProtein, 'г', 'protein')}
                ${ring('Жиры', totals.fat_g, targetFat, 'г', 'fat')}
                ${ring('Углеводы', totals.carbs_g, targetCarbs, 'г', 'carbs')}
            </div>
        `;
    },

    dailySummaryCheckIcon(tone) {
        const paths = {
            good: '<rect x="3" y="3" width="18" height="18" rx="4"/><path d="m8.5 12.5 2.5 2.5 4.5-5"/>',
            warn: '<path d="M12 9v4"/><path d="M12 17h.01"/><path d="M10.3 3.9 2.4 18a2 2 0 0 0 1.7 3h15.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z"/>',
            risk: '<path d="M12 9v4"/><path d="M12 17h.01"/><path d="M10.3 3.9 2.4 18a2 2 0 0 0 1.7 3h15.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z"/>',
        };
        return `<svg class="daily-summary__check-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[tone] || paths.warn}</svg>`;
    },

    /**
     * One flat checklist of what went well and where the miscalculation was:
     * green check for strengths, orange warning for attention items, red
     * warning for what directly fights the goal. Duplicates across lists are
     * collapsed so the same flaw is not printed twice.
     */
    dailySummaryChecklist(strengths, attention, risks) {
        const items = [
            ...strengths.map((text) => ({ text, tone: 'good' })),
            ...attention.map((text) => ({ text, tone: 'warn' })),
            ...risks.map((text) => ({ text, tone: 'risk' })),
        ];
        const seen = new Set();
        const unique = items.filter((item) => {
            const key = item.text.toLocaleLowerCase('ru-RU');
            if (seen.has(key)) return false;
            seen.add(key);
            return true;
        });
        if (!unique.length) return '';
        return `
            <ul class="daily-summary__checklist">
                ${unique.map((item) => `
                    <li class="daily-summary__check daily-summary__check--${item.tone}">
                        ${this.dailySummaryCheckIcon(item.tone)}
                        <span class="daily-summary__check-text">${escapeHtml(item.text)}</span>
                    </li>`).join('')}
            </ul>
        `;
    },

    /**
     * Daily AI recap of one day, as a card under the dashboard.
     *
     * The card has two states and no third: the recap, or the reason there is
     * none ("the day is not over", "no meals that day", "the model did not
     * answer"). A failed recap therefore still occupies the same slot with the
     * same height class, instead of the page silently losing a section or
     * growing one once the upstream recovers.
     *
     * A recap the user can ask for carries its own trigger: a finished day
     * without a recap offers the generation button, a stored recap a
     * refresh glyph that re-reads the day (`force=true`). A day still being
     * eaten never offers either.
     *
     * A recap written with the structured sections renders the reference layout:
     * goal status, four day rings, a flat plus/mistake checklist, tomorrow's
     * plan, and the full narrative breakdown (with fibre, sugar and sodium
     * figures) folded behind one disclosure row. Older prose-only rows keep the
     * previous layout: goal status and the paragraph in the open.
     *
     * `payload` is the /nutrition/daily-summary response. `dateLabel` names the
     * day ("3 окт"), `allowGenerate` is the controller's verdict that the day
     * is finished, `generateLabel` drives the empty-state button.
     *
     * `retry` turns the empty state into "could not load" with a reload
     * trigger, for a payload that never arrived at all.
     */
    dailySummaryCard(payload = {}, { dateLabel = '', allowGenerate = false, generateLabel = 'Сформировать итог дня', targets = null, retry = false } = {}) {
        const available = payload?.available === true;
        const text = typeof payload.summary_text === 'string' ? payload.summary_text.trim() : '';
        const score = Number(payload.overall_score);
        const hasScore = Number.isFinite(score) && score > 0;
        // The server prints the score on its 1-10 scale; the ring shows the same
        // figure with one decimal, so the card matches it rather than inventing a
        // second precision.
        const scoreText = hasScore ? score.toFixed(1) : null;

        const phrases = (value) => (Array.isArray(value) ? value : [])
            .filter((item) => typeof item === 'string' && item.trim())
            .map((item) => item.trim());
        const strengths = phrases(payload.strengths);
        const attention = phrases(payload.attention);
        const risks = phrases(payload.risks);
        const nextStep = typeof payload.next_step === 'string' ? payload.next_step.trim() : '';
        const hasStructure = available && Boolean(
            strengths.length || attention.length || risks.length || nextStep
        );

        const goalStatus = available ? this.dailySummaryGoal(payload.totals, targets) : null;
        const ringsHtml = hasStructure ? this.dailySummaryRings(payload.totals, targets) : '';
        const checklistHtml = hasStructure
            ? this.dailySummaryChecklist(strengths, attention, risks)
            : '';
        const nextStepBlock = hasStructure && nextStep
            ? `
                <div class="daily-summary__next daily-summary__next--${goalStatus?.tone || 'neutral'}">
                    ${this.mealAdviceIcon('neutral')}
                    <div class="daily-summary__next-body">
                        <span class="daily-summary__next-label">План на завтра</span>
                        <p class="daily-summary__next-text">${escapeHtml(nextStep)}</p>
                    </div>
                </div>
            `
            : '';

        const head = `
            <div class="daily-summary__head flex items-center justify-between gap-2 min-w-0">
                <span class="daily-summary__title min-w-0 truncate">
                    Итог дня
                </span>
                ${dateLabel ? `<span class="daily-summary__date min-w-0 truncate">· ${escapeHtml(dateLabel)}</span>` : ''}
                ${available && scoreText
                    ? `<span class="daily-summary__score ai-shimmer ai-shimmer--text inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold tabular-nums bg-purple-500/10 dark:bg-purple-500/20 border border-purple-500/30 text-purple-600 dark:text-purple-300 font-medium"><span class="opacity-60">ИИ</span> ${scoreText}<span class="opacity-60">/10</span></span>`
                    : ''}
                ${available
                    ? `<button type="button" data-action="regenerate-daily-summary" class="daily-summary__refresh btn-press"
                              aria-label="Пересчитать итог дня" title="Пересчитать итог дня">
                          <svg fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M21 12a9 9 0 11-2.64-6.36M21 3v6h-6"/></svg>
                      </button>`
                    : ''}
            </div>
        `;

        if (!available || !text) {
            const reason = typeof payload.reason === 'string' && payload.reason.trim()
                ? payload.reason.trim()
                : 'Нет данных за день';
            const isGenerating = payload?.generating === true
                || payload?.reason === 'generating'
                || payload?.reason === 'Формируем итог дня...';
            // While the recap is being generated there is nothing to press;
            // otherwise the empty state carries at most one trigger: generate
            // the recap of a finished day, or reload when it never arrived.
            const action = isGenerating
                ? ''
                : allowGenerate
                    ? `<button type="button" data-action="generate-daily-summary" class="daily-summary__generate btn-press">
                              <svg class="daily-summary__generate-icon" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 5v14M5 12h14"/></svg>
                              <span>${escapeHtml(generateLabel)}</span>
                          </button>`
                    : retry
                        ? `<button type="button" data-action="load-daily-summary" class="daily-summary__generate btn-press">
                              <svg class="daily-summary__generate-icon" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M21 12a9 9 0 11-2.64-6.36M21 3v6h-6"/></svg>
                              <span>Повторить</span>
                          </button>`
                        : '';
            return `
                <section class="daily-summary daily-summary--empty glass rounded-3xl" aria-label="Итог дня">
                    ${head}
                    <p class="daily-summary__empty">${escapeHtml(reason)}</p>
                    ${action}
                </section>
            `;
        }

        // The narrative carries every figure (including fibre, sugar and sodium)
        // and sits behind one quiet disclosure row once the card has a
        // structured verdict. A recap written before the sections existed has
        // nothing else to show, so its prose stays open.
        const proseBlock = hasStructure
            ? `
                <details class="daily-summary__details">
                    <summary class="daily-summary__details-toggle">
                        <span>Подробный разбор от ИИ</span>
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>
                    </summary>
                    <p class="daily-summary__text">${this.dailySummaryProse(text, { totals: payload.totals, targets })}</p>
                </details>
            `
            : `<p class="daily-summary__text">${this.dailySummaryProse(text, { totals: payload.totals, targets })}</p>`;

        return `
            <section class="daily-summary glass rounded-3xl" aria-label="Итог дня">
                ${head}
                <div class="daily-summary__content">
                    ${goalStatus ? this.dailySummaryGoalRow(goalStatus) : ''}
                    ${ringsHtml}
                    ${checklistHtml}
                    ${nextStepBlock}
                    ${proseBlock}
                </div>
            </section>
        `;
    },

    /**
     * Day-level goal status for the recap: a day-specific reading of the same
     * targets the meal cards use. Limits are checked first (calories, fat,
     * carbs, sugar, sodium; protein is a plus and never an overage), then a
     * calorie deficit deep enough to matter, then near-limit macros, and only
     * then the in-target state. Returns null when the profile has no targets.
     */
    dailySummaryGoal(totals, targets) {
        if (!totals || !targets) return null;
        const num = (value) => (Number.isFinite(Number(value)) ? Number(value) : 0);
        const fmt = (value) => Math.round(num(value)).toLocaleString('ru-RU');
        const targetCalories = num(targets.target_calories);
        const targetProtein = num(targets.target_protein ?? targets.target_protein_g);
        const targetFat = num(targets.target_fat ?? targets.target_fat_g);
        const targetCarbs = num(targets.target_carbs ?? targets.target_carbs_g);
        if (!targetCalories && !targetProtein && !targetFat && !targetCarbs) return null;

        const calories = num(totals.calories);
        const extraLimits = this.extraNutrientTargets(targets);
        const checks = [];
        const addCheck = (label, limit, unit, value) => {
            if (!limit || !Number.isFinite(value)) return;
            checks.push({ label, limit, unit, value, ratio: value / limit });
        };
        addCheck('Калории', targetCalories, 'ккал', calories);
        addCheck('Жиры', targetFat, 'г', num(totals.fat_g));
        addCheck('Углеводы', targetCarbs, 'г', num(totals.carbs_g));
        if (extraLimits.sugar) addCheck('Сахар', extraLimits.sugar, 'г', num(totals.sugar_g));
        addCheck('Натрий', extraLimits.sodium, 'мг', num(totals.sodium_mg));

        const worst = (list) => list.slice().sort((a, b) => b.ratio - a.ratio)[0];
        const overList = checks
            .filter((c) => c.ratio > 1)
            .sort((a, b) => b.ratio - a.ratio);
        if (overList.length) {
            // The daily recap is the place for numbers: show the worst overrun
            // with its exact figures (the compact meal card names the overages
            // without repeating them).
            const over = overList[0];
            return {
                tone: 'low',
                label: 'Выше нормы',
                detail: `${over.label.toLowerCase()} ${fmt(over.value)} из ${fmt(over.limit)} ${over.unit} (+${fmt(over.value - over.limit)} ${over.unit})`,
            };
        }

        if (targetCalories > 0) {
            const remaining = targetCalories - calories;
            const ratio = calories / targetCalories;
            if (ratio < 0.7) {
                return {
                    tone: 'warn',
                    label: 'Глубокий дефицит',
                    detail: `осталось ${fmt(Math.max(0, remaining))} ккал`,
                };
            }
            if (ratio < 0.85) {
                return {
                    tone: 'warn',
                    label: 'Умеренный дефицит',
                    detail: `осталось ${fmt(Math.max(0, remaining))} ккал`,
                };
            }
        }

        const near = worst(checks.filter((c) => c.label !== 'Калории' && c.ratio >= 0.85));
        if (near) {
            return {
                tone: 'warn',
                label: 'Почти лимит',
                detail: `${near.label.toLowerCase()} ${fmt(near.value)} из ${fmt(near.limit)} ${near.unit} · осталось ${fmt(Math.max(0, near.limit - near.value))} ${near.unit}`,
            };
        }

        const remaining = [];
        if (targetCalories) remaining.push(`${fmt(Math.max(0, targetCalories - calories))} ккал`);
        if (targetProtein) remaining.push(`${fmt(Math.max(0, targetProtein - num(totals.protein_g)))} г белка`);
        return {
            tone: 'good',
            label: 'В рамках цели',
            detail: remaining.length ? `осталось ${remaining.join(' · ')}` : 'дневные лимиты не превышены',
        };
    },

    /** One-line goal status on the recap, visually identical to the meal card's. */
    dailySummaryGoalRow(status) {
        if (!status) return '';
        return `
            <div class="daily-summary__goal daily-summary__goal--${status.tone}">
                ${this.mealAdviceIcon(status.tone)}
                <span class="daily-summary__goal-label">${escapeHtml(status.label)}</span>
                <span class="daily-summary__goal-detail">${escapeHtml(status.detail)}</span>
            </div>
        `;
    },

    /**
     * AI coach verdict on one workout session.
     *
     * `payload` is the /ai/workout-summary response and the card has the same
     * two states as the daily recap: the verdict, or the reason there is none.
     * A session that was never analysed, a spent quota and a model that failed
     * all render the same empty slot, so the history screen keeps its layout
     * whatever the tier or the upstream did.
     *
     * The breakdown is collapsed by default: the verdict is the one glance, and
     * the tonnage per muscle group, the recovery advice and the recommendations
     * are the study material behind it. Every figure on the card is the
     * arithmetic the server rendered - the card prints `muscle_groups[].tonnage_kg`
     * rather than counting anything itself, so it can never disagree with the
     * tonnage chart.
     *
     * `allowAnalyze` is the controller's verdict that asking is worth it (a real
     * connection and a spent-or-free tier state it has already decided on), and
     * `analyzeLabel`/`busy` drive the trigger: the same button reads
     * "Разобрать с ИИ" on an unanalysed session and "Разбираем..." while the
     * request is in flight.
     */
    aiWorkoutCard(payload = {}, {
        allowAnalyze = false,
        analyzeLabel = 'Разобрать с ИИ',
        reanalyzeLabel = 'Пересчитать разбор',
        busy = false,
        title = 'Разбор от ИИ-тренера',
    } = {}) {
        const available = payload?.available === true;
        const text = typeof payload.ai_summary === 'string' ? payload.ai_summary.trim() : '';
        const score = Number(payload.overall_score);
        const hasScore = Number.isFinite(score) && score > 0;
        const scoreText = hasScore ? score.toFixed(1).replace('.', ',') : null;

        const limit = payload?.limit || null;
        const quotaLine = limit && limit.allowed === false && typeof limit.message === 'string' && limit.message.trim()
            ? `<p class="ai-workout__quota">${escapeHtml(limit.message.trim())}</p>`
            : '';

        const head = `
            <div class="ai-workout__head">
                <span class="ai-workout__title">
                    <svg class="ai-workout__icon ai-shimmer" fill="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.5l1.9 5.6 5.6 1.9-5.6 1.9L12 17.5l-1.9-5.6L4.5 10l5.6-1.9L12 2.5z"/></svg>
                    ${escapeHtml(title)}
                </span>
                <span class="ai-workout__meta">
                    ${payload?.analyzed_at
                        ? `<span class="ai-workout__date">${escapeHtml(Utils.formatDate(payload.analyzed_at))}</span>`
                        : ''}
                    ${available && scoreText
                        ? `<span class="ai-workout__score ai-shimmer ai-shimmer--text"><span class="ai-workout__score-prefix">ИИ</span><span class="ai-workout__score-value">${scoreText}</span><span class="ai-workout__score-max">/10</span></span>`
                        : ''}
                </span>
            </div>
        `;

        const trigger = allowAnalyze
            ? `<button type="button" data-action="analyze-workout-ai" class="ai-workout__analyze ai-shimmer btn-press${available ? ' ai-workout__analyze--secondary' : ''}"${busy ? ' disabled' : ''}>
                  <svg class="ai-workout__analyze-icon${busy ? ' animate-spin' : ''}" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 5v14M5 12h14"/></svg>
                  <span>${escapeHtml(busy ? 'Разбираем...' : (available ? reanalyzeLabel : analyzeLabel))}</span>
              </button>`
            : '';

        if (!available || !text) {
            const reason = typeof payload?.reason === 'string' && payload.reason.trim()
                ? payload.reason.trim()
                : 'Тренировка ещё не разобрана';
            return `
                <section class="ai-workout ai-workout--empty glass rounded-3xl" aria-label="${escapeHtml(title)}">
                    ${head}
                    <p class="ai-workout__empty">${escapeHtml(reason)}</p>
                    ${quotaLine}
                    ${trigger}
                </section>
            `;
        }

        const textValue = (value) => (typeof value === 'string' ? value.trim() : '');
        const listValue = (value) => (Array.isArray(value) ? value.filter(Boolean) : []);

        // Split the coach verdict into a lead sentence and a supporting
        // paragraph, and bold measurements so the key numbers are scannable
        // without reading a wall of gray text.
        const verdictParagraphs = (() => {
            const raw = String(text || '').trim();
            if (!raw) return [];
            const explicit = raw.split(/\n{2,}/).map(part => part.replace(/\s+/g, ' ').trim()).filter(Boolean);
            if (explicit.length > 1) return explicit;
            const flat = raw.replace(/\s+/g, ' ').trim();
            const sentences = flat.split(/(?<=[.!?…])\s+(?=[А-ЯЁA-Z«"0-9])/u);
            if (sentences.length <= 2) return [flat];
            return [sentences[0], sentences.slice(1).join(' ')];
        })();
        const formatCopy = (value) => escapeHtml(
            String(value ?? '').replace(
                /(\d+)\.(\d+)(?=\s?(?:кг|мин|сек|%|повтор|подход|раз))/gi,
                '$1,$2',
            ),
        );
        const emphasizeMeasurements = (value) => {
            let safe = escapeHtml(value);
            safe = safe.replace(
                /\b(\d+)\.(\d+)(?=\s?(?:кг|мин|сек|%|повтор|подход))/gi,
                '$1,$2',
            );
            return safe.replace(
                /(\d+(?:[.,]\d+)?(?:\s?[–-]\s?\d+(?:[.,]\d+)?)?\s?(?:кг|мин|сек|%|повтор[а-яё]*|подход[а-яё]*|тренировк[а-яё]*))/gi,
                '<strong class="ai-workout__metric">$1</strong>',
            );
        };
        const verdictHtml = verdictParagraphs.length
            ? `<div class="ai-workout__verdict">${verdictParagraphs.map((paragraph, index) => `
                    <p class="${index === 0 ? 'ai-workout__lead' : 'ai-workout__para'}">${emphasizeMeasurements(paragraph)}</p>
                `).join('')}</div>`
            : '';

        const sectionLabel = (label) => (label ? `<h4 class="ai-workout__section-label">${escapeHtml(label)}</h4>` : '');
        const pointList = (items, kind) => `
            <ul class="ai-workout__points ai-workout__points--${kind}">
                ${items.map(item => `
                    <li class="ai-workout__point">
                        <span class="ai-workout__point-marker" aria-hidden="true">${kind === 'bad'
                            ? '<svg fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2.4" d="M12 8v5m0 3.5h.01"/></svg>'
                            : kind === 'neutral'
                                ? '<svg fill="currentColor" viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/></svg>'
                                : '<svg fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2.5" d="M5 13l4 4L19 7"/></svg>'}</span>
                        <span class="ai-workout__point-text">${formatCopy(item)}</span>
                    </li>
                `).join('')}
            </ul>
        `;
        const pointsBlock = (label, items, kind) => (items.length
            ? `<section class="ai-workout__section ai-workout__section--${kind}">${sectionLabel(label)}${pointList(items, kind)}</section>`
            : '');

        const positives = listValue(payload.positives);
        const mistakes = listValue(payload.mistakes);
        const legacyHighlights = listValue(payload.highlights);
        const comparison = textValue(payload.comparison_analysis);
        const recovery = textValue(payload.recovery_advice);
        const intensity = textValue(payload.intensity_conclusions);
        const balance = textValue(payload.balance_analysis);

        const formatLoadNumber = (value) => {
            const number = Number(value);
            if (!Number.isFinite(number)) return '—';
            return Math.abs(number - Math.round(number)) < 0.05
                ? String(Math.round(number))
                : String(Math.round(number * 10) / 10).replace('.', ',');
        };
        const formatLoadRange = (min, max) => (
            min != null && max != null
                ? `${formatLoadNumber(min)}–${formatLoadNumber(max)}`
                : '—'
        );
        const loadStatusClass = (status) => {
            if (status === 'within_target') return 'is-within';
            if (status === 'below_target') return 'is-below';
            if (status === 'above_target') return 'is-above';
            return '';
        };
        const deriveLoadStatus = (actual, min, max) => {
            const value = Number(actual) || 0;
            const low = Number(min) || 0;
            const high = Number(max) || 0;
            if (value < low) return 'is-below';
            if (high > 0 && value > high) return 'is-above';
            return 'is-within';
        };
        const loadBalance = payload.load_balance && Array.isArray(payload.load_balance.groups) && payload.load_balance.groups.length
            ? payload.load_balance
            : null;
        const loadBalanceBlock = loadBalance ? (() => {
            const metaBits = [];
            if (loadBalance.goal_label) metaBits.push(`Цель: ${escapeHtml(loadBalance.goal_label)}`);
            if (loadBalance.confidence) {
                const confidenceRu = { high: 'высокая', medium: 'средняя', low: 'низкая' }[loadBalance.confidence] || loadBalance.confidence;
                metaBits.push(`Достоверность: ${escapeHtml(confidenceRu)}`);
            }
            if (loadBalance.program_name) metaBits.push(`Программа: ${escapeHtml(loadBalance.program_name)}`);
            const loadRow = ({ label, actual, min, max, statusClass, unit = '' }) => {
                const value = Number(actual) || 0;
                const maxTarget = Number(max) || 0;
                const width = maxTarget > 0
                    ? Math.max(4, Math.min(100, Math.round((value / maxTarget) * 100)))
                    : 4;
                return `
                    <div class="ai-load-row ${statusClass}">
                        <span class="ai-load-row__group">${escapeHtml(label)}</span>
                        <span class="ai-load-row__bar" aria-hidden="true"><span style="width: ${width}%"></span></span>
                        <span class="ai-load-row__value">
                            <strong>${formatLoadNumber(actual)}</strong>
                            <span class="ai-load-row__target">/ ${formatLoadRange(min, max)}${escapeHtml(unit)}</span>
                        </span>
                    </div>
                `;
            };
            const weekRows = loadBalance.groups.map(group => loadRow({
                label: group.muscle_group,
                actual: group.week_sets,
                min: group.week_target_min,
                max: group.week_target_max,
                statusClass: loadStatusClass(group.week_status) || deriveLoadStatus(group.week_sets, group.week_target_min, group.week_target_max),
            })).join('');
            const monthRows = loadBalance.groups.map(group => loadRow({
                label: group.muscle_group,
                actual: group.month_sets,
                min: group.month_target_min,
                max: group.month_target_max,
                statusClass: loadStatusClass(group.month_status) || deriveLoadStatus(group.month_sets, group.month_target_min, group.month_target_max),
            })).join('');
            let weekCardio = '';
            let monthCardio = '';
            if (loadBalance.cardio && loadBalance.cardio.minutes_7d != null) {
                const cardio = loadBalance.cardio;
                const weekMin = Number(cardio.target_min) || 0;
                const weekMax = Number(cardio.target_max) || 0;
                weekCardio = loadRow({
                    label: 'Кардио',
                    actual: cardio.minutes_7d,
                    min: cardio.target_min,
                    max: cardio.target_max,
                    statusClass: loadStatusClass(cardio.status) || deriveLoadStatus(cardio.minutes_7d, weekMin, weekMax),
                    unit: ' мин',
                });
                const monthMin = weekMin * 4;
                const monthMax = weekMax * 4;
                monthCardio = loadRow({
                    label: 'Кардио',
                    actual: cardio.minutes_28d,
                    min: monthMin,
                    max: monthMax,
                    statusClass: deriveLoadStatus(cardio.minutes_28d, monthMin, monthMax),
                    unit: ' мин',
                });
            }
            return `
                <section class="ai-workout__section ai-load" aria-label="Нагрузка по мышечным группам">
                    <div class="ai-load__head">
                        <div class="min-w-0">
                            ${sectionLabel('Нагрузка по мышцам')}
                            ${metaBits.length ? `<p class="ai-load__meta">${metaBits.join(' · ')}</p>` : ''}
                        </div>
                        <div class="ai-load__switch" role="tablist" aria-label="Период нагрузки">
                            <button type="button" role="tab" data-ai-load-period="week" class="is-active" aria-selected="true">7 дней</button>
                            <button type="button" role="tab" data-ai-load-period="month" aria-selected="false">28 дней</button>
                        </div>
                    </div>
                    <div class="ai-load__panel" data-ai-load-panel="week" role="tabpanel">
                        ${weekRows}
                        ${weekCardio}
                    </div>
                    <div class="ai-load__panel" data-ai-load-panel="month" role="tabpanel" hidden>
                        ${monthRows}
                        ${monthCardio}
                    </div>
                    <div class="ai-load__foot">
                        <span class="ai-load__legend">
                            <i class="is-within"></i>в норме
                            <i class="is-below"></i>ниже
                            <i class="is-above"></i>выше
                        </span>
                        <span class="ai-load__hint">Стимул-подходы: целевая мышца 1, синергист 0,5</span>
                    </div>
                </section>
            `;
        })() : '';

        const positivesBlock = positives.length
            ? pointsBlock('Получилось', positives, 'good')
            : (legacyHighlights.length ? pointsBlock('Главное', legacyHighlights, 'neutral') : '');
        const mistakesBlock = pointsBlock('Что улучшить', mistakes, 'bad');

        const insights = [
            ['Сравнение', comparison, 'blue'],
            ['Темп и интенсивность', intensity, 'amber'],
            ['Баланс нагрузки', balance, 'violet'],
            ['Восстановление', recovery, 'lime'],
        ].filter(([, value]) => value);
        const insightsBlock = insights.length ? `
            <section class="ai-workout__section ai-insights">
                ${sectionLabel('Что важно знать')}
                <ul class="ai-insights__list">
                    ${insights.map(([label, value, tone]) => `
                        <li class="ai-insights__item ai-insights__item--${tone}">
                            <span class="ai-insights__label">${escapeHtml(label)}</span>
                            <p class="ai-insights__text">${formatCopy(value)}</p>
                        </li>
                    `).join('')}
                </ul>
            </section>
        ` : '';

        const recommendations = (Array.isArray(payload.recommendations) ? payload.recommendations : [])
            .filter(r => r && r.title && r.text);
        const recommendationsBlock = recommendations.length ? `
            <section class="ai-workout__advice">
                <h4 class="ai-workout__section-label ai-workout__section-label--accent">Совет тренера</h4>
                <ul class="ai-workout__advice-list">
                    ${recommendations.map(r => `
                        <li class="ai-workout__advice-item">
                            <span class="ai-workout__advice-icon" aria-hidden="true">
                                <svg fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2.5" d="M5 13l4 4L19 7"/></svg>
                            </span>
                            <span class="ai-workout__advice-body">
                                <strong class="ai-workout__advice-title">${formatCopy(r.title)}</strong>
                                <span class="ai-workout__advice-text">${formatCopy(r.text)}</span>
                            </span>
                        </li>
                    `).join('')}
                </ul>
            </section>
        ` : '';

        const focus = listValue(payload.next_workout_focus);
        const focusBlock = focus.length ? `
            <section class="ai-workout__section ai-workout__focus-wrap">
                ${sectionLabel('Фокус на следующей тренировке')}
                <ul class="ai-workout__focus-list">
                    ${focus.map(item => `
                        <li class="ai-workout__focus-item">
                            <span class="ai-workout__focus-check" aria-hidden="true">
                                <svg fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2.5" d="M5 13l4 4L19 7"/></svg>
                            </span>
                            <span>${formatCopy(item)}</span>
                        </li>
                    `).join('')}
                </ul>
            </section>
        ` : '';

        // The main card is a short coach's advice: verdict, what went well,
        // what to fix and the next step. The load table, supporting notes and
        // next-workout focus stay one tap away so the card does not turn into
        // a wall of numbers.
        const mainAdviceBlock = recommendationsBlock || focusBlock;
        const detailsFocusBlock = recommendationsBlock ? focusBlock : '';
        const detailsParts = [
            loadBalanceBlock,
            insightsBlock,
            detailsFocusBlock,
        ].filter(Boolean);
        const detailsBlock = detailsParts.length ? `
            <details class="ai-workout__details">
                <summary class="ai-workout__details-summary">
                    <span class="ai-workout__details-icon" aria-hidden="true">
                        <svg fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 19V5m0 10l5-4 4 3 7-6"/><path stroke-linecap="round" stroke-width="2" d="M4 19h16"/></svg>
                    </span>
                    <span class="ai-workout__details-copy">
                        <span class="ai-workout__details-title">Подробная статистика</span>
                        <span class="ai-workout__details-hint">нагрузка по мышцам, сравнение, восстановление</span>
                    </span>
                    <span class="ai-workout__details-chevron" aria-hidden="true">
                        <svg fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2.2" d="M6 9l6 6 6-6"/></svg>
                    </span>
                </summary>
                <div class="ai-workout__details-body">${detailsParts.join('')}</div>
            </details>
        ` : '';

        const hasFeedback = positivesBlock || mistakesBlock;
        const mainBody = hasFeedback || mainAdviceBlock ? `
            <div class="ai-workout__body ai-workout__body--main">
                ${hasFeedback ? `<div class="ai-workout__feedback">${positivesBlock}${mistakesBlock}</div>` : ''}
                ${mainAdviceBlock}
            </div>
        ` : '';

        return `
            <section class="ai-workout glass rounded-3xl" aria-label="${escapeHtml(title)}">
                ${head}
                ${verdictHtml}
                ${mainBody}
                ${detailsBlock}
                ${trigger}
            </section>
        `;
    },

    /**
     * Wire the small interactions inside an AI workout card (currently the
     * 7 / 28 day switch of the load table). Call once after the card is
     * inserted; re-calling on the same host is harmless.
     */
    bindAiWorkoutCard(root) {
        const card = root?.classList?.contains('ai-workout') ? root : root?.querySelector?.('.ai-workout');
        if (!card || card._aiWorkoutBound) return;
        card._aiWorkoutBound = true;
        card.querySelectorAll('[data-ai-load-period]').forEach(btn => {
            btn.addEventListener('click', (event) => {
                event.stopPropagation();
                const period = btn.dataset.aiLoadPeriod === 'month' ? 'month' : 'week';
                card.querySelectorAll('[data-ai-load-period]').forEach(item => {
                    const active = item.dataset.aiLoadPeriod === period;
                    item.classList.toggle('is-active', active);
                    item.setAttribute('aria-selected', active ? 'true' : 'false');
                });
                card.querySelectorAll('[data-ai-load-panel]').forEach(panel => {
                    panel.hidden = panel.dataset.aiLoadPanel !== period;
                });
            });
        });
    },

    /**
     * The coach's plan for one exercise, as a badge on the active workout card.
     *
     * The targets are the first thing read and the focus line the second, so the
     * weight sits in the badge and the sentence under it stays quiet. A
     * recommendation the model left without a weight (an exercise the user has
     * never loaded) prints the sets and reps alone rather than a dash: there is
     * no target to show, and "—" would read as a broken value.
     */
    aiWorkoutPlanBadge(recommendation = {}) {
        if (!recommendation) return '';
        const targets = [
            recommendation.sets ? `${recommendation.sets}×${recommendation.reps ?? '—'}` : null,
            Number(recommendation.weight_kg) > 0 ? `${recommendation.weight_kg} кг` : null,
        ].filter(Boolean).join(' · ');
        const focus = typeof recommendation.focus === 'string' ? recommendation.focus.trim() : '';
        const motivation = typeof recommendation.motivation === 'string' ? recommendation.motivation.trim() : '';
        if (!targets && !focus && !motivation) return '';

        return `
            <div class="ai-plan">
                ${targets ? `<span class="ai-plan__targets">${escapeHtml(targets)}</span>` : ''}
                ${focus ? `<span class="ai-plan__focus">${escapeHtml(focus)}</span>` : ''}
                ${motivation ? `<span class="ai-plan__motivation">${escapeHtml(motivation)}</span>` : ''}
            </div>
        `;
        },
        aiWorkoutPlanTip(recommendation = {}) {
            const focus = typeof recommendation?.focus === 'string' ? recommendation.focus.trim() : '';
            const motivation = typeof recommendation?.motivation === 'string' ? recommendation.motivation.trim() : '';
            if (!focus && !motivation) return '';
            return `<div class="ai-tip" data-ai-tip>${focus ? `<div class="ai-tip__focus">${escapeHtml(focus)}</div>` : ''}${motivation ? `<div class="ai-tip__motivation">${escapeHtml(motivation)}</div>` : ''}</div>`;
},

    /**
     * Failed sync queue item card with retry/delete actions.
     * Used in the nutrition page to show items that failed to sync.
     */
    failedSyncItem(item) {
        const endpointLabel = getFriendlyEndpointLabel(item.endpoint);
        const errorMsg = item.error || 'Неизвестная ошибка';
        const createdAt = item.createdAt ? new Date(item.createdAt).toLocaleString('ru-RU') : '—';
        const retryCount = item.retryCount ?? 0;
        const itemId = item.id ?? '';

        return `
            <div class="failed-sync-item glass rounded-lg p-3 mb-2 nut-card-outline--danger" data-sync-item-id="${itemId}">
                <div class="flex items-start justify-between gap-2">
                    <div class="flex-1 min-w-0">
                        <p class="text-sm font-medium text-surface-900 dark:text-zinc-100">${escapeHtml(endpointLabel)}</p>
                        <p class="nut-status--failed inline-block rounded px-1.5 py-0.5 text-xs truncate mt-0.5">${escapeHtml(errorMsg)}</p>
                        <p class="text-[10px] text-surface-500 mt-1">Попыток: ${retryCount} • В очереди с: ${escapeHtml(createdAt)}</p>
                    </div>
                    <div class="flex items-center gap-1.5 shrink-0">
                        <button type="button" data-action="retry-failed-sync-item" data-sync-item-id="${itemId}"
                                class="btn-press glass-badge p-2 text-surface-600 dark:text-surface-300 hover:bg-lime-500/10 hover:text-lime-600 dark:hover:text-lime-400"
                                aria-label="Повторить синхронизацию" title="Повторить">
                            ${this.mealActionIcon('retry', 'w-4 h-4')}
                        </button>
                        <button type="button" data-action="delete-failed-sync-item" data-sync-item-id="${itemId}"
                                class="btn-press glass-badge p-2 text-surface-600 dark:text-surface-300 hover:bg-rose-500/10 hover:text-rose-600 dark:hover:text-rose-400"
                                aria-label="Удалить из очереди" title="Удалить">
                            ${this.mealActionIcon('trash', 'w-4 h-4')}
                        </button>
                    </div>
                </div>
            </div>
        `;
    },

    /**
         * Nutrition dashboard: title row with the period switcher, then a single
     * ring slide for the selected period. The period tabs live in the title
     * row, so switching granularity costs no extra vertical space - the card
     * stays as compact as it was while the swipe carousel was there.
     */
    nutritionDashboardCard({
        title = 'Питание',
        tabs = '',
        body = '',
        tone = 'neutral',
    } = {}) {
        const toneClass = typeof tone === 'string' && tone !== 'neutral'
            ? ` nutrition-dashboard--${tone}`
            : '';
        return `
            <div class="nutrition-dashboard glass rounded-3xl p-3.5 shadow-xl${toneClass}" data-nutrition-tone="${escapeHtml(tone)}" role="region" aria-label="Панель питания">
                <div class="flex items-center justify-between gap-2 mb-1.5">
                    <h3 class="text-[11px] font-semibold text-surface-500 dark:text-surface-400 uppercase tracking-wider truncate">${escapeHtml(title)}</h3>
                    ${tabs}
                </div>
                ${body}
            </div>
        `;
    },

    /**
     * Period switcher for the nutrition dashboard. Text tabs carry the common
     * presets; the trailing icon tab opens the custom range sheet. The row stays
     * shrinkable (see .period-tabs), so a narrow screen pans it instead of
     * pushing it past the card border.
     */
    periodTabs(items = []) {
        const buttons = items.map((tab) => {
            const active = tab.active;
            const classes = `period-tab ${tab.icon ? 'period-tab--icon' : ''}`;
            const icon = tab.icon
                ? `<svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 8h13l-3-3M20 16H7l3 3"/></svg>`
                : '';
            return `
                <button type="button" data-action="set-period" data-period="${escapeHtml(tab.value)}"
                        aria-pressed="${active}" aria-label="${escapeHtml(tab.ariaLabel || tab.label || '')}"
                        class="${classes}">${icon}${tab.label ? `<span>${escapeHtml(tab.label)}</span>` : ''}</button>
            `;
        }).join('');

        return `<div class="period-tabs" role="group" aria-label="Период">${buttons}</div>`;
    },

    /**
     * Zone-2 action control: opens the new-meal sheet.
     *
     * A full-width pill capsule CTA rather than a tall tile: calm outline style
     * with a quiet app-surface fill (light in light theme, dark graphite in dark
     * theme) and a thin violet/indigo/lilac gradient border plus a soft
     * restrained edge shadow — no acid halo. The lilac border sweeps only on
     * hover/active. The content is a single centered line (plus icon + label);
     * sizing lives on the Zone-2 wrapper (.meal-action-stack-slot), so this
     * element stays a tight control.
     */
    addMealActionCard() {
        return `
            <button type="button" data-action="open-add-meal-modal" aria-label="Добавить приём пищи"
                    class="meal-add-pill btn-press w-full cursor-pointer">
                <svg class="w-5 h-5 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 5v14M5 12h14"/></svg>
                <span class="whitespace-nowrap">Добавить приём пищи</span>
            </button>
        `;
    },

    /**
     * Carousel tile shown when the day has no logged meals yet. It wears the same
     * soft rounded-3xl card as the add tile so an empty carousel still reads as
     * one row of cards rather than a bare placeholder next to a solid tile.
     */
    mealCarouselEmptyState() {
        return `
            <div class="meal-empty-slot flex flex-col items-center justify-center p-6 text-center
                        rounded-3xl bg-white/80 dark:bg-zinc-900/60 nut-card-outline">
                <span class="w-14 h-14 rounded-full glass flex items-center justify-center mb-3 shrink-0">
                    <svg class="w-7 h-7 text-surface-400 dark:text-surface-500" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 6v6l4 2M4 12a8 8 0 1116 0 8 8 0 01-16 0z"/></svg>
                </span>
                <span class="text-base font-bold text-surface-900 dark:text-zinc-100">Нет приёмов пищи</span>
                <span class="text-xs text-surface-500 dark:text-surface-400 mt-1">Нажмите кнопку «Добавить приём пищи», чтобы добавить первое блюдо</span>
            </div>
        `;
    },

    /**
     * Resolves a displayable photo URL for a meal. Server-side paths are
     * stored on disk (e.g. "./uploads/thumbnails/ab12.jpg") and served by
     * the authorised /uploads endpoint, so only the tail after "uploads/" is
     * needed: the browser sends the session cookie with the image request.
     */
    mealPhotoUrl(meal) {
        if (meal.blob) {
            try {
                return URL.createObjectURL(meal.blob);
            } catch (error) {
                console.warn('[Components] Failed to create object URL for meal blob:', error);
            }
        }
        const direct = meal.image_url || meal.photo_url;
        if (direct) return direct;

        const stored = meal.photo_thumbnail_path || meal.photo_path;
        if (!stored) return null;
        const normalized = String(stored).replace(/\\/g, '/');
        const marker = normalized.lastIndexOf('/uploads/');
        const relative = marker >= 0 ? normalized.slice(marker + '/uploads/'.length) : normalized.replace(/^\/+/, '');
        if (!relative || relative.includes('..')) return null;
        return `/uploads/${relative}`;
    },

    /**
     * One tile of the meal macro bar: the amount over its caption, the amount
     * carrying the accent colour. The four accents are fixed brand colours
     * rather than theme tokens, so the bar reads the same in either theme.
     *
     * `pending` swaps the amount for a shimmer line: a meal still being analysed
     * has no numbers yet and must not print zeroes.
     */
    macroTile(label, value, tone, { unit = 'г', pending = false } = {}) {
        return `
            <div class="meal-card-macro meal-card-macro--${tone}">
                ${pending
                    ? `<span class="meal-skeleton__line w-[70%]"></span>`
                    : `<span class="meal-card-macro__value">${escapeHtml(String(value))}<span class="meal-card-macro__unit">${escapeHtml(unit)}</span></span>`}
                <span class="meal-card-macro__label">${escapeHtml(label)}</span>
            </div>
        `;
    },

    /**
     * Composition of a meal, read as the items the analysis recognised plus, when
     * those items carry weights, the total portion.
     *
     * The vision model returns plain tags, while a richer analysis may hand over
     * {name, amount} objects. Objects win, because only they carry the weights
     * the portion is summed from. Notes are the last resort, so a card never
     * shows a "Состав" heading over nothing.
     *
     * A list longer than the card can show is truncated behind a `+N` control
     * that is tappable: everything past the limit is rendered but stays hidden
     * until the control is pressed, so nothing is lost and the collapsed card
     * keeps its height. `data-expanded` on the list is the whole state - the
     * labels of the control are both in the markup and CSS picks one - so
     * expanding is a single attribute write instead of a DOM rebuild.
     */
    mealBreakdown(meal, { limit = 3 } = {}) {
        // Collapsed and expanded wording for the same control.
        const toggleLabels = (collapsed, expanded) => `
            <span class="composition-label composition-label--collapsed">${escapeHtml(collapsed)}</span>
            <span class="composition-label composition-label--expanded">${escapeHtml(expanded)}</span>
        `;

        const items = Array.isArray(meal?.ingredients)
            ? meal.ingredients.filter((ing) => ing && (ing.name || ing.amount))
            : [];

        if (items.length > 0) {
            const total = items.reduce((sum, ing) => sum + (Number(ing.amount) || 0), 0);
            const hiddenFrom = Math.min(limit, items.length);
            const overflow = Math.max(0, items.length - hiddenFrom);
            return {
                portion: total > 0 ? Math.round(total) : null,
                body: `
                    <div class="meal-card-rows" data-composition data-expanded="false">
                        ${items.map((ing, index) => `
                            <div class="meal-card-row ${index >= hiddenFrom ? 'meal-card-row--overflow' : ''}">
                                <span class="meal-card-row__name">${escapeHtml(ing.name || 'Ингредиент')}</span>
                                <span class="meal-card-row__value">${escapeHtml(String(Math.round(Number(ing.amount) || 0)))} г</span>
                            </div>
                        `).join('')}
                        ${overflow > 0 ? `
                            <button type="button" class="meal-card-row meal-card-row--toggle" data-composition-toggle
                                    aria-expanded="false" aria-label="Показать весь состав">
                                <span class="meal-card-row__name meal-card-row__more">${toggleLabels(`Ещё ${overflow}`, 'Свернуть')}</span>
                                <span class="meal-card-row__value">${toggleLabels('показать', 'свернуть')}</span>
                            </button>
                        ` : ''}
                    </div>
                `,
            };
        }

        const tags = Array.isArray(meal?.tags) ? meal.tags.filter(Boolean).map(String) : [];
        if (tags.length > 0) {
            const hiddenFrom = Math.min(limit + 1, tags.length);
            const overflow = Math.max(0, tags.length - hiddenFrom);
            return {
                portion: null,
                body: `
                    <div class="meal-card-tags" data-composition data-expanded="false">
                        ${tags.map((tag, index) => `
                            <span class="meal-card-tag ${index >= hiddenFrom ? 'meal-card-tag--overflow' : ''}">${escapeHtml(tag)}</span>
                        `).join('')}
                        ${overflow > 0 ? `
                            <button type="button" class="meal-card-tag meal-card-tag--more meal-card-tag--toggle" data-composition-toggle
                                    aria-expanded="false" aria-label="Показать весь состав">${toggleLabels(`+${overflow}`, 'Свернуть')}</button>
                        ` : ''}
                    </div>
                `,
            };
        }

        const notes = typeof meal.notes === 'string' ? meal.notes.trim() : '';
        if (notes) {
            return { portion: null, body: `<p class="meal-card-note">${escapeHtml(notes)}</p>` };
        }

        return { portion: null, body: '<p class="meal-card-note meal-card-note--empty">Детали недоступны</p>' };
    },

    /**
     * Shimmer lines shown while a meal is still being analysed. The pulse is
     * dropped under prefers-reduced-motion, which leaves a static placeholder.
     */
    mealSkeleton(lines = 2) {
        const widths = ['w-[85%]', 'w-[60%]'];
        return `
            <div class="meal-skeleton" aria-hidden="true">
                ${Array.from({ length: lines }, (_, i) => `
                    <span class="meal-skeleton__line ${widths[i] || 'w-[70%]'}"></span>
                `).join('')}
            </div>
        `;
    },

    /**
     * Optimistic carousel tile shown between tapping "send" and the server
     * echoing the meal back. An analysis takes tens of seconds, so the slot is
     * claimed straight away: the user watches a card instead of a screen that
     * does not react. It keeps the meal card footprint, so the carousel does not
     * resize when the real card replaces it.
     */
    mealCardAnalyzingSkeleton() {
        const pill = (label) => `
            <div class="meal-card-pill meal-card-pill--pending">
                <span class="meal-skeleton__line w-[60%]"></span>
                <span class="meal-card-pill__label">${escapeHtml(label)}</span>
            </div>
        `;

        return `
            <article class="meal-card-slot snap-center shrink-0" data-meal-skeleton="true" role="status">
                <div class="meal-card meal-card--analyzing">
                    <div class="meal-card-hero meal-card-hero--tall meal-card-hero__fallback">
                        <div class="meal-card-hero__bottom flex flex-col items-center gap-2 text-center">
                            <div class="w-7 h-7 rounded-full border-2 border-white/25 border-t-transparent animate-spin"></div>
                            <h3 class="meal-card-hero__name">Анализируем блюдо</h3>
                            <p class="meal-card-hero__note">Нейросеть анализирует состав и КБЖУ...</p>
                        </div>
                    </div>
                    <div class="meal-card-pills">
                        ${pill('Ккал')}${pill('Белки')}${pill('Жиры')}${pill('Углеводы')}
                    </div>
                    ${this.mealSkeleton(2)}
                </div>
            </article>
        `;
    },

    /**
      * Photo meal card used by the nutrition carousel.
      *
      * One monolithic card carries the whole meal top to bottom: a tall photo
      * hero with the eaten-at time on the left of its top row and the edit and
      * delete icon buttons on the right, the dish name plus portion on its
      * bottom overlay, then the macro pill row, the recognised composition and
      * the AI verdict box. Nothing hides behind a flip or a second page, so a
      * single screenshot of the card is a complete record of the meal. The
      * quality score lives only in the verdict box: a second copy over the
      * photo was the same number twice.
      *
      * A meal that is still being analysed swaps its figures for shimmer lines
      * instead of printing zeroes, while keeping a neutral "Анализируем..." status.
      *
      * `showDate` adds the eaten date in front of the time, which is what makes
      * the same card readable across a week or month carousel. The chip carries
      * the time as plain text and nothing else: the meal-type glyph that used to
      * sit in front of it read as a stray `#` at 10px, and the spelled-out label
      * made the header read like a sentence and pushed the time out of view.
      */
    mealCardPhoto(meal, { showDate = false, goalContexts = null } = {}) {
        // Day view only: the running totals at the moment this meal was eaten.
        const goalContext = goalContexts?.get(String(meal.id)) || null;
        const serverStatus = meal.status;
        const isPending = serverStatus === 'pending' || serverStatus === 'processing' || meal.sync_status === DB.SYNC_STATUS.PENDING;
        const isFailed = serverStatus === 'failed' || meal.sync_status === DB.SYNC_STATUS.FAILED;
        const createdAt = meal.created_at ? new Date(meal.created_at).getTime() : (meal.eaten_at ? new Date(meal.eaten_at).getTime() : Date.now());
        const updatedAt = meal.updated_at ? new Date(meal.updated_at).getTime() : createdAt;
        const isStuck = (serverStatus === 'pending' || serverStatus === 'processing') &&
            (Date.now() - Math.max(createdAt, updatedAt) > 3 * 60 * 1000);
        const isAlert = isFailed || isStuck;
        const day = meal.eaten_at ? new Date(meal.eaten_at) : (meal.created_at ? new Date(meal.created_at) : null);

        const dishName = meal.dish_name || (isPending ? '' : 'Блюдо');
        const timeLabel = day ? Utils.formatTime(day) : '';
        const dateLabel = showDate && day ? Utils.formatDayMonth(day) : '';
        const chipLabel = [dateLabel, timeLabel]
            .filter(Boolean)
            .map(escapeHtml)
            .join(' · ');

        const calories = Math.round(meal.calories || 0);
        const protein = Math.round(meal.protein_g || meal.protein || 0);
        const fat = Math.round(meal.fat_g || meal.fat || 0);
        const carbs = Math.round(meal.carbs_g || meal.carbs || 0);
        const formatNum = (value) => Math.round(value).toLocaleString('ru-RU');

        // The AI score and the macro-only fallback arrive on different scales,
        // so both go through the same normalisation before the badge prints it.
        const macroScore = Utils.computeQualityScore({
            calories,
            protein: meal.protein_g ?? meal.protein,
            fat: meal.fat_g ?? meal.fat,
            carbs: meal.carbs_g ?? meal.carbs,
        });
        const hasAIScore = meal.quality_score !== undefined && meal.quality_score !== null;
        const qualityScore = Utils.qualityScoreFromAI(hasAIScore ? meal.quality_score : (macroScore === null ? null : macroScore / 10));

        const photoSrc = this.mealPhotoUrl(meal);
        const safeSrc = photoSrc ? String(photoSrc).replace(/'/g, '%27').replace(/"/g, '%22') : null;
        const mealId = meal.id ?? '';
        const escName = escapeHtml(dishName);

        // New analyses carry three separate text blocks. Older rows only have
        // the combined ai_insight, which falls back to one paragraph below.
        const aiSummary = typeof meal.ai_summary === 'string' ? meal.ai_summary.trim() : '';
        const aiDescription = typeof meal.ai_description === 'string' ? meal.ai_description.trim() : '';
        const aiRecommendation = typeof meal.ai_recommendation === 'string' ? meal.ai_recommendation.trim() : '';

        const breakdown = isPending ? null : this.mealBreakdown(meal);

        const heroBackground = safeSrc
            ? `style="background-image: url('${safeSrc}');"`
            : 'class="meal-card-hero__fallback"';

        const heroOverlay = isPending
            ? `
                <div class="flex flex-col items-center justify-center gap-2">
                    <div class="w-7 h-7 rounded-full border-2 border-white/20 border-t-lime-400 animate-spin"></div>
                    <span class="text-xs font-semibold text-white bg-black/50 px-3 py-1 rounded-full backdrop-blur-sm">Анализируем...</span>
                </div>
            `
            : isAlert
            ? `
                <div class="flex flex-col items-center justify-center gap-2">
                    <div class="w-6 h-6 rounded-full border-2 border-red-500/30 bg-red-500/10 flex items-center justify-center shrink-0">
                        <svg class="w-3.5 h-3.5 text-red-400" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 9v2m0 4h.01M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0z"/></svg>
                    </div>
                    <span class="text-xs font-semibold text-white bg-black/50 px-3 py-1 rounded-full backdrop-blur-sm">${isStuck ? 'Анализ завис' : 'Ошибка анализа'}</span>
                </div>
            `
            : `
                <h3 class="meal-card-hero__name">${escName}</h3>
                ${breakdown?.portion
                    ? `<p class="meal-card-hero__note">${escapeHtml(String(breakdown.portion))} г</p>`
                    : ''}
            `;

        const macroPill = (label, value, pending) => `
            <div class="meal-card-pill ${pending ? 'meal-card-pill--pending' : ''}">
                ${pending
                    ? `<span class="meal-skeleton__line w-[60%]"></span>`
                    : `<span class="meal-card-pill__value">${escapeHtml(String(value))}</span>`}
                <span class="meal-card-pill__label">${escapeHtml(label)}</span>
            </div>
        `;

        const macroBar = `
            <div class="meal-card-pills">
                ${macroPill('Ккал', formatNum(calories), isPending)}
                ${macroPill('Белки', formatNum(protein), isPending)}
                ${macroPill('Жиры', formatNum(fat), isPending)}
                ${macroPill('Углеводы', formatNum(carbs), isPending)}
            </div>
        `;

        const compositionBlock = breakdown
            ? `
                <div class="meal-card-section">
                    <p class="meal-card-section__label">Состав</p>
                    ${breakdown.body}
                </div>
            `
            : '';

        // One answer, read top-down: verdict, then the actionable advice as the
        // only accented strip, then the long composition note folded behind a
        // single disclosure row. Equally weighted labelled sections made the
        // panel tall and gave the reference text the same pull as the verdict.
        const legacyInsight = typeof meal.ai_insight === 'string' ? meal.ai_insight.trim() : '';
        const hasStructuredText = Boolean(aiSummary || aiDescription || aiRecommendation);
        const summaryBlock = aiSummary
            ? `<p class="meal-card-verdict__lead">${escapeHtml(aiSummary)}</p>`
            : '';

        // Status, action and reference data are three different jobs, so they
        // get three rows: a scannable goal line, one advice box, and one muted
        // data line. Inside a single box the status competed with the advice.
        const goalStatus = this.mealGoalStatus(meal, goalContext);
        const goalBlock = this.mealGoalRow(goalStatus);
        const adviceTone = goalStatus?.tone || 'neutral';
        const adviceBlock = aiRecommendation
            ? `
                <div class="meal-card-verdict__advice meal-card-verdict__advice--${adviceTone}">
                    ${this.mealAdviceIcon('neutral')}
                    <p class="meal-card-verdict__advice-text">${escapeHtml(aiRecommendation)}</p>
                </div>
            `
            : '';
        const nutrientsBlock = this.mealExtraNutrients(meal, goalContext);
        // The sub-scores are AI quality grades out of ten, not grams. The label
        // above them says so, so "Обработка 4/10" no longer reads as a quantity.
        const metricsHtml = this.qualityMetrics(meal.quality_reason);
        const metricsBlock = metricsHtml
            ? `
                <div class="meal-card-details__scores">
                    <p class="meal-card-details__scores-label">Оценки по критериям · 0–10</p>
                    ${metricsHtml}
                </div>
            `
            : '';
        const descriptionBlock = aiDescription
            ? `
                <div class="meal-card-details meal-card-description-section" data-meal-description-section>
                    <button type="button" class="meal-card-details__toggle" data-description-toggle aria-expanded="false">
                        <span>Состав и детали</span>
                        <svg class="meal-card-details__chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>
                    </button>
                    <p class="meal-card-ai__text meal-card-description" data-meal-description data-expanded="false">${escapeHtml(aiDescription)}</p>
                    ${metricsBlock}
                </div>
            `
            : '';
        const legacyBlock = !hasStructuredText && legacyInsight
            ? `<p class="meal-card-ai__text">${escapeHtml(legacyInsight)}</p>`
            : '';
        const structuredContent = [summaryBlock, goalBlock, adviceBlock, nutrientsBlock, descriptionBlock, legacyBlock]
            .filter(Boolean)
            .join('');

        const verdictContent = isPending
            ? `<div class="flex items-center gap-2"><div class="w-4 h-4 rounded-full border-2 border-white/20 border-t-lime-400 animate-spin"></div><span class="text-xs text-surface-500 dark:text-surface-400">Анализируем...</span></div>`
            : isAlert
            ? `<p class="meal-card-ai__text">${escapeHtml(meal.quality_reason || meal.error_message || 'Анализ не удался. Попробуйте повторить.')}</p>`
            : structuredContent || metricsHtml;

        // Persona and score share the header line. The persona used to sit on its
        // own row above the box, and the box repeated it with a "Разбор блюда"
        // title, so the first two rows said the same thing twice.
        const personaChip = this.personaBadge(meal.ai_persona);
        const verdictHeading = isPending || isAlert
            ? `<span class="meal-card-verdict__title">Анализ</span>`
            : (personaChip || `<span class="meal-card-verdict__title">Разбор блюда</span>`);
        const verdictBlock = verdictContent
            ? `
                <div class="meal-card-verdict-group">
                    <div class="meal-card-verdict">
                        <div class="meal-card-verdict__header">
                            ${verdictHeading}
                            ${this.qualityBadge(qualityScore)}
                        </div>
                        <div class="meal-card-verdict__body">
                            ${verdictContent}
                        </div>
                    </div>
                </div>
            `
            : '';

        const actionsBlock = mealId
            ? `
                <div class="meal-card-hero__actions">
                    ${isAlert
                        ? `<button type="button" data-action="retry-analysis" data-meal-id="${mealId}" class="glass-badge meal-card-hero__action meal-card-hero__action--retry" aria-label="Повторить анализ" title="Повторить анализ">${this.mealActionIcon('retry')}</button>`
                        : ''}
                    <button type="button" data-action="edit-meal" data-meal-id="${mealId}" class="glass-badge meal-card-hero__action" aria-label="Редактировать блюдо" title="Редактировать">${this.mealActionIcon('edit')}</button>
                    <button type="button" data-action="delete-meal" data-meal-id="${mealId}" class="glass-badge meal-card-hero__action meal-card-hero__action--danger" aria-label="Удалить блюдо" title="Удалить">${this.mealActionIcon('trash')}</button>
                </div>
            `
            : '';

        return `
            <article class="meal-card-slot snap-center shrink-0" data-meal-id="${mealId}">
                <div class="meal-card ${isAlert ? 'meal-card--alert' : ''}" data-meal-id="${mealId}">
                    <div class="meal-card-hero meal-card-hero--tall">
                        <div ${heroBackground} class="meal-card-hero__image"></div>
                        <div class="meal-card-scrim meal-card-scrim--heavy"></div>

                        <div class="meal-card-hero__top">
                            <div class="glass-badge inline-flex items-center rounded-full px-2.5 py-1 min-w-0">
                                <span class="text-[11px] font-semibold text-white truncate">${chipLabel}</span>
                            </div>
                            ${actionsBlock}
                        </div>

                        <div class="meal-card-hero__bottom">${heroOverlay}</div>
                    </div>

                    ${macroBar}
                    ${compositionBlock}
                    ${verdictBlock}
                </div>
            </article>
        `;
    },

};
