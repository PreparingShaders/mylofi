import { Utils } from './utils.js';
import { DB } from './db.js';
import { Components, escapeHtml } from './components.js';
import { MEAL_ANALYSIS } from './constants.js';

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
     * Render a meal card photo tile.
     */
    render(meal, { showDate = false, goalContexts = null, targets = null } = {}) {
        if (!meal) return '';

        // Present only in the day view: a card is judged by the running day as
        // it stood after this meal, so the check answers "does this meal keep me
        // inside my goal", not "is the whole day over". Week/month cards pass
        // no map, and the goal strip simply does not render there. The nutrient
        // strip still gets the profile targets in every view.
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

        // New analyses carry three separate text blocks. Older rows only have
        // the combined ai_insight, which falls back to one paragraph below.
        const aiSummary = typeof meal.ai_summary === 'string' ? meal.ai_summary.trim() : '';
        const aiDescription = typeof meal.ai_description === 'string' ? meal.ai_description.trim() : '';
        const aiRecommendation = typeof meal.ai_recommendation === 'string' ? meal.ai_recommendation.trim() : '';

        const heroBackground = safeSrc
            ? `style="background-image: url('${safeSrc}');"`
            : 'class="meal-card-hero__fallback"';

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

        // One answer, read top-down: the plain-spoken verdict first, then how
        // the meal fits the day, then the one advice strip, then the structured
        // nutrient strip, with the composition note and criterion scores folded
        // behind a single disclosure row. Each block has one job, so metrics no
        // longer sit in the middle of prose and advice.
        const legacyInsight = typeof meal.ai_insight === 'string' ? meal.ai_insight.trim() : '';
        const clarificationBlock = this._renderClarification(meal);
        const hasStructuredText = Boolean(aiSummary || aiDescription || aiRecommendation);
        const verdictMeta = Components.mealQualityMeta(qualityScore);
        const verdictLabel = verdictMeta.label
            ? `<p class="meal-card-verdict__verdict meal-card-verdict__verdict--${verdictMeta.tone}">${escapeHtml(verdictMeta.label)}</p>`
            : '';
        const summaryBlock = (aiSummary || verdictLabel)
            ? `
                <div class="meal-card-verdict__summary">
                    ${verdictLabel}
                    ${aiSummary ? `<p class="meal-card-verdict__lead">${escapeHtml(aiSummary)}</p>` : ''}
                </div>
            `
            : '';

        const goalStatus = Components.mealGoalStatus(meal, goalContext);
        const goalBlock = goalStatus
            ? `
                <div class="meal-card-goal-block">
                    <p class="meal-card-block__label">Твой день</p>
                    ${Components.mealGoalRow(goalStatus)}
                </div>
            `
            : '';
        const adviceTone = goalStatus?.tone || 'neutral';
        const adviceBlock = aiRecommendation
            ? `
                <div class="meal-card-verdict__advice meal-card-verdict__advice--${adviceTone}">
                    ${Components.mealAdviceIcon('neutral')}
                    <p class="meal-card-verdict__advice-text">${escapeHtml(aiRecommendation)}</p>
                </div>
            `
            : '';
        const nutrientsBlock = Components.mealExtraNutrients(meal, nutrientContext);
        // The sub-scores are AI quality grades out of ten, not grams. The label
        // above them says so, so "Обработка 4/10" no longer reads as a quantity.
        const metricsHtml = Components.qualityMetrics(meal.quality_reason);
        const metricsBlock = metricsHtml
            ? `
                <div class="meal-card-details__scores">
                    <p class="meal-card-details__scores-label">Оценки по критериям · 0–10</p>
                    ${metricsHtml}
                </div>
            `
            : '';
        const detailsBody = [
            aiDescription
                ? `<p class="meal-card-ai__text meal-card-description__text">${escapeHtml(aiDescription)}</p>`
                : '',
            metricsBlock,
        ].filter(Boolean).join('');
        const descriptionBlock = detailsBody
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
        // Old rows only have the combined ai_insight. It is a verdict, not a
        // separate description or advice, so it prints as one paragraph.
        const legacyBlock = !hasStructuredText && legacyInsight
            ? `<p class="meal-card-ai__text">${escapeHtml(legacyInsight)}</p>`
            : '';
        const structuredContent = [summaryBlock, clarificationBlock, adviceBlock, goalBlock, nutrientsBlock, descriptionBlock, legacyBlock]
            .filter(Boolean)
            .join('');

        const verdictContent = isPending
            ? `<div class="flex items-center gap-2"><div class="w-4 h-4 rounded-full border-2 border-white/20 border-t-lime-400 animate-spin"></div><span class="text-xs text-surface-500 dark:text-surface-400">Анализируем...</span></div>`
            : isAlert
            ? `<p class="meal-card-ai__text">${escapeHtml(meal.quality_reason || meal.error_message || 'Анализ не удался. Попробуйте повторить.')}</p>`
            : structuredContent || metricsHtml;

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
