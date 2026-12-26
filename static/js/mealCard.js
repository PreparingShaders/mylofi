import { Utils } from './utils.js';
import { DB } from './db.js';
import { Components, escapeHtml } from './components.js';
import { MEAL_ANALYSIS } from './constants.js';

const BREAKDOWN_ICONS = {
    list: '<path d="M9 6h11M9 12h11M9 18h11"/><circle cx="4.5" cy="6" r="1" fill="currentColor" stroke="none"/><circle cx="4.5" cy="12" r="1" fill="currentColor" stroke="none"/><circle cx="4.5" cy="18" r="1" fill="currentColor" stroke="none"/>',
    chevronDown: '<path d="m6 9 6 6 6-6"/>',
    chevronUp: '<path d="m18 15-6-6-6 6"/>',
};

const COMPONENT_DOMINANTS = new Set(['protein', 'fat', 'carbs', 'mixed']);

export class MealCard {
    constructor(nutritionModule) {
        this.nutrition = nutritionModule;
    }

    /**
     * Compute meal status flags (pending, failed, stuck) in one place.
     * Returns an object with the computed status flags.
     */
    _getStatus(meal) {
        if (!meal) return { isPending: false, isFailed: false, isStuck: false, isAlert: false };

        const serverStatus = meal.status;
        const isPending = serverStatus === 'pending' || serverStatus === 'processing' || meal.sync_status === DB.SYNC_STATUS.PENDING;
        const isFailed = serverStatus === 'failed' || meal.sync_status === DB.SYNC_STATUS.FAILED;
        const createdAt = meal.created_at ? new Date(meal.created_at).getTime() : (meal.eaten_at ? new Date(meal.eaten_at).getTime() : Date.now());
        const updatedAt = meal.updated_at ? new Date(meal.updated_at).getTime() : createdAt;
        const isStuck = (serverStatus === 'pending' || serverStatus === 'processing') &&
            (Date.now() - Math.max(createdAt, updatedAt) > MEAL_ANALYSIS.STUCK_THRESHOLD_MS);
        const isAlert = isFailed || isStuck;

        return { isPending, isFailed, isStuck, isAlert };
    }

    /**
     * Validated per-component calorie rows from the analysis. Corrupt rows are
     * ignored here too (defence in depth for cached/offline payloads) and a
     * single row is not a breakdown - it just repeats the dish total.
     */
    _mealComponents(meal) {
        const raw = Array.isArray(meal?.ai_components) ? meal.ai_components : [];
        const out = [];
        const seen = new Set();
        for (const item of raw) {
            if (!item || typeof item !== 'object') continue;
            const name = typeof item.name === 'string' ? item.name.trim() : '';
            const kcal = Number(item.kcal);
            if (!name || !Number.isFinite(kcal) || kcal <= 0) continue;
            const key = name.toLocaleLowerCase('ru-RU');
            if (seen.has(key)) continue;
            seen.add(key);
            out.push({
                name,
                kcal,
                dominant: COMPONENT_DOMINANTS.has(item.dominant) ? item.dominant : 'mixed',
            });
            if (out.length >= 5) break;
        }
        return out;
    }

    /**
     * Fibre / sugar / sodium values for the photo overlay: value only, no
     * daily target (the dashboard above already shows it) and no status words
     * ("мало"/"много"): the tone is carried by the value colour alone.
     */
    _mealPhotoNutrients(meal, context) {
        const limits = Components.extraNutrientTargets(context?.targets || {});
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
            let tone = '';
            if (limits.fiber > 0) {
                const ratio = fiber / limits.fiber;
                if (ratio < 0.2) tone = 'low';
                else if (ratio < 0.85) tone = 'warn';
                else tone = 'good';
            }
            entries.push({ label: 'Клетчатка', value: fmt(fiber, 'г'), tone });
        }

        const sugar = num(meal.sugar_g);
        if (sugar !== null) {
            let tone = '';
            if (limits.sugar > 0) {
                const ratio = sugar / limits.sugar;
                if (ratio > 1) tone = 'low';
                else if (ratio >= 0.35) tone = 'warn';
            }
            entries.push({ label: 'Сахар', value: fmt(sugar, 'г'), tone });
        }

        const sodium = num(meal.sodium_mg);
        if (sodium !== null) {
            let tone = '';
            if (limits.sodium > 0) {
                const ratio = sodium / limits.sodium;
                if (ratio > 1) tone = 'low';
                else if (ratio >= 0.25) tone = 'warn';
            }
            entries.push({ label: 'Натрий', value: fmt(sodium, 'мг'), tone });
        }
        return entries;
    }

    /** The overlay layer: closed-state pill trigger + open-state glass panel. */
    _renderBreakdown({ components, nutrients, calories, mealId }) {
        if (!components.length && !nutrients.length) return '';
        const safeId = String(mealId ?? '').replace(/[^a-zA-Z0-9_-]/g, '');
        const panelId = safeId ? `meal-breakdown-${safeId}` : '';
        const hasComponents = components.length > 0;
        const title = hasComponents ? '≈ Калории по компонентам' : '≈ Нутриенты';

        const rows = hasComponents
            ? `
                    <div class="meal-card-breakdown__rows">
                        ${components.map((item) => `
                            <div class="meal-card-breakdown__row">
                                <span class="meal-card-breakdown__dot meal-card-breakdown__dot--${escapeHtml(item.dominant)}" aria-hidden="true"></span>
                                <span class="meal-card-breakdown__name">${escapeHtml(item.name)}</span>
                                <span class="meal-card-breakdown__kcal">${escapeHtml(Math.round(item.kcal).toLocaleString('ru-RU'))}<span class="meal-card-breakdown__unit"> ккал</span></span>
                            </div>`).join('')}
                    </div>
                    ${components.length >= 2 ? `
                    <div class="meal-card-breakdown__total">
                        <span class="meal-card-breakdown__total-label">Итого</span>
                        <span class="meal-card-breakdown__total-value">${escapeHtml(Math.round(calories).toLocaleString('ru-RU'))}<span class="meal-card-breakdown__unit"> ккал</span></span>
                    </div>` : ''}`
            : '';

        const nutrientGrid = nutrients.length
            ? `
                    <div class="meal-card-breakdown__nutrients">
                        ${nutrients.map((entry) => `
                            <div class="meal-card-breakdown__nutrient${entry.tone ? ` meal-card-breakdown__nutrient--${entry.tone}` : ''}">
                                <span class="meal-card-breakdown__nutrient-label">${escapeHtml(entry.label)}</span>
                                <span class="meal-card-breakdown__nutrient-value">${escapeHtml(entry.value)}</span>
                            </div>`).join('')}
                    </div>`
            : '';

        return `
                <div class="meal-card-breakdown-layer" data-breakdown-section data-expanded="false">
                    <button type="button" class="meal-card-breakdown__trigger" data-breakdown-toggle aria-expanded="false"${panelId ? ` aria-controls="${panelId}"` : ''}>
                        <svg class="meal-card-breakdown__trigger-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">${BREAKDOWN_ICONS.list}</svg>
                        <span>Состав и нутриенты</span>
                        <svg class="meal-card-breakdown__trigger-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${BREAKDOWN_ICONS.chevronDown}</svg>
                    </button>
                    <div class="meal-card-breakdown"${panelId ? ` id="${panelId}"` : ''} data-meal-breakdown>
                        <div class="meal-card-breakdown__head">
                            <span class="meal-card-breakdown__title">${escapeHtml(title)}</span>
                            <button type="button" class="meal-card-breakdown__collapse" data-breakdown-toggle aria-expanded="false" aria-label="Свернуть состав" title="Свернуть">
                                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${BREAKDOWN_ICONS.chevronUp}</svg>
                            </button>
                        </div>
                        ${rows}${nutrientGrid}
                    </div>
                </div>`;
    }

    _upperFirst(text) {
        if (!text) return text;
        return text.charAt(0).toLocaleUpperCase('ru-RU') + text.slice(1);
    }

    /**
     * The model often prefixes the summary with the verdict label
     * ("Спорный выбор: жиры..."). The card already prints that label as the
     * heading, so the repeat is stripped from the narrative.
     */
    _stripVerdictPrefix(text, label) {
        const trimmed = typeof text === 'string' ? text.trim() : '';
        const cleanLabel = typeof label === 'string' ? label.trim() : '';
        if (!trimmed || !cleanLabel) return trimmed;
        const lower = trimmed.toLocaleLowerCase('ru-RU');
        const prefix = cleanLabel.toLocaleLowerCase('ru-RU');
        if (!lower.startsWith(prefix)) return trimmed;
        const rest = trimmed.slice(cleanLabel.length);
        if (!/^[\s:—–.-]/.test(rest)) return trimmed;
        return this._upperFirst(rest.replace(/^[\s:—–.-]+/, '').trim());
    }

    /**
     * Render a meal card photo tile.
     */
    render(meal, { showDate = false, goalContexts = null, targets = null } = {}) {
        if (!meal) return '';

        // Present only in the day view: a card is judged by the running day as
        // it stood after this meal, so the check answers "does this meal keep me
        // inside my goal", not "is the whole day over". Week/month cards pass
        // no map, and the goal strip simply does not render there.
        const goalContext = goalContexts?.get(String(meal.id)) || null;
        const nutrientContext = goalContext || (targets ? { targets } : null);

        const { isPending, isFailed, isStuck, isAlert } = this._getStatus(meal);
        const createdAt = meal.created_at ? new Date(meal.created_at).getTime() : (meal.eaten_at ? new Date(meal.eaten_at).getTime() : Date.now());
        const updatedAt = meal.updated_at ? new Date(meal.updated_at).getTime() : createdAt;
        const day = meal.eaten_at ? new Date(meal.eaten_at) : (meal.created_at ? new Date(meal.created_at) : null);

        const dishName = meal.dish_name || (isPending ? '' : 'Блюдо');
        const timeLabel = day ? Utils.formatTime(day) : '';
        const dateLabel = showDate && day ? Utils.formatDayMonth(day) : '';
        const chipLabel = [dateLabel, timeLabel]
            .filter(Boolean)
            .map(escapeHtml)
            .join(' · ');

        const calories = Math.round(meal.calories || 0);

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

        const photoSrc = Components.mealPhotoUrl(meal);
        const safeSrc = photoSrc ? String(photoSrc).replace(/'/g, '%27').replace(/"/g, '%22') : null;
        const mealId = meal.id ?? '';
        const escName = escapeHtml(dishName);
        const rawFocus = meal.photo_focus && typeof meal.photo_focus === 'object' ? meal.photo_focus : null;
        const focusX = rawFocus ? Number(rawFocus.x) : NaN;
        const focusY = rawFocus ? Number(rawFocus.y) : NaN;
        const focusW = rawFocus ? Number(rawFocus.width) : NaN;
        const focusH = rawFocus ? Number(rawFocus.height) : NaN;
        let focusVars = '';
        if (Number.isFinite(focusX) && Number.isFinite(focusY)) {
            focusVars = `--meal-focus-x: ${Math.min(100, Math.max(0, focusX))}%; --meal-focus-y: ${Math.min(100, Math.max(0, focusY))}%;`;
            if (Number.isFinite(focusW) && Number.isFinite(focusH) && focusW > 0 && focusH > 0) {
                focusVars += ` --meal-photo-size: ${Math.min(500, Math.max(100, focusW))}% ${Math.min(500, Math.max(100, focusH))}%;`;
            }
        }
        const photoStyle = safeSrc
            ? ` style="--meal-photo: url('${safeSrc}');${focusVars ? ` ${focusVars}` : ''}"`
            : '';
        const heroImage = safeSrc
            ? `<div class="meal-card-hero__image" style="background-image: url('${safeSrc}');"></div>`
            : '<div class="meal-card-hero__image meal-card-hero__fallback"></div>';

        // New analyses carry three separate text blocks. Older rows only have
        // the combined ai_insight, which falls back to one paragraph below.
        const aiSummary = typeof meal.ai_summary === 'string' ? meal.ai_summary.trim() : '';
        const aiDescription = typeof meal.ai_description === 'string' ? meal.ai_description.trim() : '';
        const aiRecommendation = typeof meal.ai_recommendation === 'string' ? meal.ai_recommendation.trim() : '';
        const legacyInsight = typeof meal.ai_insight === 'string' ? meal.ai_insight.trim() : '';
        const hasStructuredText = Boolean(aiSummary || aiDescription || aiRecommendation);
        const completed = !isPending && !isAlert;

        const components = completed ? this._mealComponents(meal) : [];
        const photoNutrients = completed ? this._mealPhotoNutrients(meal, nutrientContext) : [];
        const breakdownLayer = completed
            ? this._renderBreakdown({ components, nutrients: photoNutrients, calories, mealId })
            : '';

        const heroOverlay = isPending
            ? `
                <div class="meal-card-hero__status meal-card-hero__status--pending">
                    <div class="meal-card-hero__status-spinner"></div>
                    <span class="meal-card-hero__status-label">Анализируем...</span>
                </div>
            `
            : isAlert
            ? `
                <div class="meal-card-hero__status meal-card-hero__status--failed">
                    <div class="meal-card-hero__status-glyph">
                        <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 9v2m0 4h.01M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0z"/></svg>
                    </div>
                    <span class="meal-card-hero__status-label">${isStuck ? 'Анализ завис' : 'Ошибка анализа'}</span>
                </div>
            `
            : `<h3 class="meal-card-hero__name">${escName}</h3>`;

        // Compact KBZhU ring with the B/J/U labels placed around it. It is a
        // non-shrinking flex sibling of the name in the hero's bottom row, so it
        // keeps its square whatever the name does and the two never overlap.
        const ringsCluster = `
            <div class="meal-card-rings">
                ${Components.mealMacroCluster(meal, { size: 44 })}
            </div>
        `;

        // One answer, read top-down: the plain-spoken verdict heading, then the
        // single narrative (summary + advice in one paragraph, without a canned
        // label), then the day impact, description and criterion grades folded
        // behind one disclosure row. Fibre, sugar and sodium live on the photo
        // overlay together with the calorie breakdown by component.
        const clarificationBlock = this._renderClarification(meal);
        const verdictMeta = Components.mealQualityMeta(qualityScore);
        const verdictLabel = verdictMeta.label
            ? `<p class="meal-card-verdict__verdict meal-card-verdict__verdict--${verdictMeta.tone}">${escapeHtml(verdictMeta.label)}</p>`
            : '';

        let leadHtml = '';
        if (hasStructuredText) {
            const summaryText = aiSummary ? this._stripVerdictPrefix(aiSummary, verdictMeta.label) : '';
            const adviceText = aiRecommendation || '';
            const parts = [];
            if (summaryText) {
                parts.push(`<span class="meal-card-verdict__lead-muted">${escapeHtml(summaryText)}</span>`);
            }
            if (adviceText) {
                parts.push(`<span class="meal-card-verdict__lead-advice">${escapeHtml(adviceText)}</span>`);
            }
            if (parts.length) {
                leadHtml = `<p class="meal-card-verdict__lead">${parts.join(' ')}</p>`;
            }
        } else if (legacyInsight) {
            const legacyText = this._stripVerdictPrefix(legacyInsight, verdictMeta.label);
            leadHtml = `<p class="meal-card-verdict__lead">${escapeHtml(legacyText)}</p>`;
        }

        const summaryBlock = (verdictLabel || leadHtml)
            ? `
                <div class="meal-card-verdict__summary">
                    ${verdictLabel}
                    ${leadHtml}
                </div>
            `
            : '';

        const goalStatus = Components.mealGoalStatus(meal, goalContext);
        const goalGroup = goalStatus
            ? `
                <div class="meal-card-details__group">
                    <p class="meal-card-details__label">Твой день</p>
                    ${Components.mealGoalRow(goalStatus)}
                </div>
            `
            : '';
        const metricsHtml = Components.qualityMetrics(meal.quality_reason);
        const descriptionGroup = aiDescription
            ? `
                <div class="meal-card-details__group">
                    <p class="meal-card-details__label">О блюде</p>
                    <p class="meal-card-ai__text meal-card-description__text">${escapeHtml(aiDescription)}</p>
                </div>
            `
            : '';
        const metricsGroup = metricsHtml
            ? `
                <div class="meal-card-details__group meal-card-details__scores">
                    <p class="meal-card-details__label">Оценки по критериям · 0–10</p>
                    ${metricsHtml}
                </div>
            `
            : '';
        const detailsBody = [goalGroup, descriptionGroup, metricsGroup].filter(Boolean).join('');
        const detailsBlock = detailsBody
            ? `
                <div class="meal-card-details meal-card-description-section" data-meal-description-section>
                    <button type="button" class="meal-card-details__toggle" data-description-toggle aria-expanded="false">
                        <span>Подробнее о блюде</span>
                        <svg class="meal-card-details__chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>
                    </button>
                    <div class="meal-card-description" data-meal-description data-expanded="false">
                        ${detailsBody}
                    </div>
                </div>
            `
            : '';

        const structuredContent = [summaryBlock, clarificationBlock, detailsBlock]
            .filter(Boolean)
            .join('');

        const verdictContent = isPending
            ? `<div class="flex items-center gap-2"><div class="w-4 h-4 rounded-full border-2 border-white/20 border-t-lime-400 animate-spin"></div><span class="text-xs text-surface-500 dark:text-surface-400">Анализируем...</span></div>`
            : isAlert
            ? `<p class="meal-card-ai__text">${escapeHtml(meal.quality_reason || meal.error_message || 'Анализ не удался. Попробуйте повторить.')}</p>`
            : structuredContent;

        // Persona and score share the header line. The persona used to sit on its
        // own row above the box, and the box repeated it with a "Разбор блюда"
        // title, so the first two rows said the same thing twice. The score stays
        // on the right where it reads as the verdict's grade.
        const personaChip = Components.personaBadge(meal.ai_persona);
        const verdictHeading = isPending || isAlert
            ? `<span class="meal-card-verdict__title">Анализ</span>`
            : (personaChip || `<span class="meal-card-verdict__title">Разбор блюда</span>`);
        const verdictBlock = verdictContent
            ? `
                <div class="meal-card-verdict-group">
                    <div class="meal-card-verdict">
                        <div class="meal-card-verdict__header">
                            ${verdictHeading}
                            ${Components.qualityBadge(qualityScore)}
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
                        ? `<button type="button" data-action="retry-analysis" data-meal-id="${mealId}" class="glass-badge meal-card-hero__action meal-card-hero__action--retry" aria-label="Повторить анализ" title="Повторить анализ">${Components.mealActionIcon('retry')}</button>`
                        : ''}
                    <button type="button" data-action="edit-meal" data-meal-id="${mealId}" class="glass-badge meal-card-hero__action" aria-label="Редактировать блюдо" title="Редактировать">${Components.mealActionIcon('edit')}</button>
                    <button type="button" data-action="delete-meal" data-meal-id="${mealId}" class="glass-badge meal-card-hero__action meal-card-hero__action--danger" aria-label="Удалить блюдо" title="Удалить">${Components.mealActionIcon('trash')}</button>
                </div>
            `
            : '';

        return `
            <article class="meal-card-slot snap-center shrink-0" data-meal-id="${mealId}"${photoStyle}>
                <div class="meal-card ${isAlert ? 'meal-card--alert' : ''}" data-meal-id="${mealId}">
                    <div class="meal-card-hero meal-card-hero--tall">
                        ${heroImage}
                        <div class="meal-card-scrim meal-card-scrim--heavy"></div>

                        <div class="meal-card-hero__top">
                            <div class="glass-badge inline-flex items-center rounded-full px-2.5 py-1 min-w-0">
                                <span class="text-[11px] font-semibold text-white truncate">${chipLabel}</span>
                            </div>
                            ${actionsBlock}
                        </div>

                        ${breakdownLayer}

                        <div class="meal-card-hero__bottom">
                            ${heroOverlay}
                            ${ringsCluster}
                        </div>
                    </div>

                    ${verdictBlock}
                </div>
            </article>
        `;
    }

    /**
     * Inline clarifying question: one tap answers it, "Не знаю" keeps the
     * assumed estimate. The popup is deliberately not a modal: the analysis
     * runs in the background and the user may be on another screen.
     */
    _renderClarification(meal) {
        const clarification = meal?.clarification;
        if (!clarification || meal.status !== 'completed') return '';
        const state = clarification.state;
        const mealId = escapeHtml(meal.id ?? '');
        const question = escapeHtml(clarification.question || '');
        const assumption = clarification.assumption_label
            ? `<p class="meal-card-clarify__assumption">Пока оценено как: ${escapeHtml(clarification.assumption_label)}</p>`
            : '';
        if (state === 'pending') {
            const options = Array.isArray(clarification.options) ? clarification.options : [];
            if (!options.length) return '';
            const buttons = options.map((option) => {
                const optionId = escapeHtml(option.id);
                const unknown = option.is_unknown ? ' meal-card-clarify__option--unknown' : '';
                return `<button type="button" class="meal-card-clarify__option${unknown}" data-action="clarify-meal" data-meal-id="${mealId}" data-option-id="${optionId}">${escapeHtml(option.label)}</button>`;
            }).join('');
            return `
                <div class="meal-card-clarify" data-meal-clarification>
                    <p class="meal-card-clarify__eyebrow">Уточнить состав</p>
                    <p class="meal-card-clarify__question">${question}</p>
                    ${assumption}
                    <div class="meal-card-clarify__options">${buttons}</div>
                </div>`;
        }
        if (state === 'refining') {
            return `
                <div class="meal-card-clarify meal-card-clarify--busy" data-meal-clarification>
                    <span class="meal-card-clarify__spinner" aria-hidden="true"></span>
                    <span class="meal-card-clarify__question">Уточняем оценку…</span>
                </div>`;
        }
        if (state === 'refine_failed') {
            const answer = clarification.answer || {};
            const retryId = escapeHtml(answer.option_id || clarification.assumed_option || 'unknown');
            return `
                <div class="meal-card-clarify meal-card-clarify--failed" data-meal-clarification>
                    <p class="meal-card-clarify__question">Не удалось уточнить оценку — цифры остались прежними.</p>
                    <div class="meal-card-clarify__options">
                        <button type="button" class="meal-card-clarify__option" data-action="clarify-meal" data-meal-id="${mealId}" data-option-id="${retryId}">Повторить</button>
                    </div>
                </div>`;
        }
        return '';
    }

    /**
     * Update a single meal card in place.
     */
    update(cardElement, meal, { showDate = false, goalContexts = null, targets = null } = {}) {
        // For now, re-render the whole card. In the future this could do granular updates.
        const newHtml = this.render(meal, { showDate, goalContexts, targets });
        const host = document.createElement('div');
        host.innerHTML = newHtml;
        const freshCard = host.firstElementChild;
        if (freshCard) {
            cardElement.replaceWith(freshCard);
            // Note: event binding is handled by the parent Nutrition module
        }
        return freshCard;
    }

    /**
     * Check if a meal is pending/analyzing.
     */
    isPending(meal) {
        return this._getStatus(meal).isPending;
    }

    /**
     * Check if a meal has failed.
     */
    isFailed(meal) {
        return this._getStatus(meal).isFailed;
    }

    /**
     * Check if a meal is stuck (pending for too long).
     */
    isStuck(meal) {
        return this._getStatus(meal).isStuck;
    }
}
