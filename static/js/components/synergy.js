/**
 * AI Synergy widgets: the launch sheet, the sleep editor and the report modal
 * (filters, cooldown note, macro verdict and findings list).
 *
 * Methods are mixed into the `Components` singleton, so `this.aiSynergyFilters`
 * keeps resolving exactly as before.
 */
import { Utils } from '../utils.js';
import { escapeHtml } from '../html.js';

const SYNERGY_COOLDOWN_DAYS = 7;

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

/**
 * Render one finding line. `item` is expected to be `{ text, tone }` from the
 * backend contract; a bare string is accepted for backward compatibility with
 * older saved reports.
 */
function renderFindingItem(item, category) {
    const isObject = typeof item === 'object' && item !== null;
    const text = isObject ? item.text : item;
    const tone = isObject ? (item.tone || 'warning') : 'warning';
    const toneClass = `ai-synergy-modal__finding--${tone}`;
    const safeText = escapeHtml(String(text ?? ''));
    return `
        <li class="ai-synergy-modal__finding ${toneClass}">
            <span class="ai-synergy-modal__finding-dot" aria-hidden="true"></span>
            <span class="ai-synergy-modal__finding-text">${safeText}</span>
        </li>`
}

export const synergyComponents = {
    /**
     * Shared time-range filter block for the AI Synergy flow: the 14/30/custom
     * period chips plus the custom start/end date inputs and the cooldown note.
     * Rendered inside the report modal and the launch sheet - never in the
     * widget tile itself, which stays compact.
     *
     * The custom dates use a `grid-cols-2` with `min-w-0` children: a native
     * `input[type=date]` carries an intrinsic min width that overflows a flex
     * row on iOS, and the grid track plus `min-w-0` is what keeps it inside the
     * card.
     */
    aiSynergyFilters({ period = '14', customStart = '', customEnd = '', todayISO = '', note = '' } = {}) {
        const periodOptions = [
            { value: '14', label: '14 дней' },
            { value: '30', label: '30 дней' },
            { value: 'custom', label: 'Кастомный' },
        ];
        const isCustom = period === 'custom';

        const chips = periodOptions.map((opt) => {
            const active = opt.value === period;
            return `<button type="button" data-action="ai-synergy-period" data-period="${escapeHtml(opt.value)}"
                    aria-pressed="${active}"
                    class="ai-synergy__chip select-none px-3 py-1.5 rounded-full text-xs font-medium transition-colors btn-press
                           ${active
                                ? 'is-active text-surface-900 dark:text-zinc-100'
                                : 'glass text-surface-500 dark:text-surface-400 border border-surface-200 dark:border-white/10 hover:bg-surface-100 dark:hover:bg-zinc-800'}">
                    ${opt.label}
                </button>`;
        }).join('');

        const dateInputClass = 'w-full min-w-0 px-2.5 py-1.5 rounded-xl glass-input text-sm text-surface-900 dark:text-zinc-100 focus:border-lime-500 focus:outline-none';
        const customInputs = isCustom
            ? `<div class="ai-synergy__custom mt-2.5 grid grid-cols-2 gap-2.5">
                   <div class="min-w-0">
                       <label class="block text-[10px] font-semibold text-surface-500 dark:text-zinc-400 mb-1">С начала</label>
                       <input type="date" data-ai-synergy-date="start" value="${escapeHtml(customStart)}" max="${escapeHtml(todayISO)}"
                              class="${dateInputClass}"/>
                   </div>
                   <div class="min-w-0">
                       <label class="block text-[10px] font-semibold text-surface-500 dark:text-zinc-400 mb-1">По</label>
                       <input type="date" data-ai-synergy-date="end" value="${escapeHtml(customEnd)}" max="${escapeHtml(todayISO)}"
                              class="${dateInputClass}"/>
                   </div>
               </div>
               <p class="ai-synergy__range-error text-[10px] font-medium text-red-500 mt-1" data-ai-synergy-range-error hidden>Пользовательский диапазон не может превышать 90 дней</p>`
            : '';

        const noteHtml = note
            ? `<p class="ai-synergy__note text-[10px] text-surface-500 dark:text-surface-400 mt-2.5">${escapeHtml(note)}</p>`
            : '';

        return `
            <div class="ai-synergy__filters" data-ai-synergy-filters>
                <div class="ai-synergy__periods flex items-center gap-1.5 flex-wrap">
                    ${chips}
                </div>
                ${customInputs}
                ${noteHtml}
            </div>
        `;
    },

    /**
     * Compact AI Synergy tile: a header (title + optional score), a body
     * (verdict / running spinner / premium gate) and one full-width action.
     * The time-range filters live in the report modal and the launch sheet, not
     * here, so the tile never overflows and never shifts the carousel.
     */
aiSynergyWidget({
        isPremium = false,
        isRunning = false,
        hasResult = false,
        result = null,
    } = {}) {
        let scoreBadge = '';
        if (hasResult && result) {
            const scoreNum = result.verdict?.overall_score;
            const score = Number(scoreNum);
            const hasScore = Number.isFinite(score) && score > 0;
            if (hasScore) {
                const scoreFormatted = score.toFixed(1);
                scoreBadge = `<span class="daily-summary__score ai-shimmer ai-shimmer--text inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold tabular-nums bg-purple-500/10 dark:bg-purple-500/20 border border-purple-500/30 text-purple-600 dark:text-purple-300 font-medium"><span class="opacity-60">ИИ</span> ${scoreFormatted}<span class="opacity-60">/10</span></span>`;
            }
        }

        let body;
        if (hasResult && result) {
            const headline = result.verdict?.headline || '';
            const analyzedAt = result.analyzed_at || '';
            const dateLabel = analyzedAt ? Utils.formatDate(analyzedAt) : '';
            body = `
                ${headline ? `<p class="ai-synergy__verdict text-sm font-medium text-surface-700 dark:text-zinc-200 leading-snug">${escapeHtml(headline)}</p>` : '<p class="text-xs text-surface-500 dark:text-surface-400">Вердикт готов</p>'}
                ${dateLabel
                     ? `<p class="text-[10px] text-surface-400 dark:text-surface-500">Анализ: ${escapeHtml(dateLabel)}</p>`
                     : ''}
            `;
        } else if (isRunning) {
            body = `<div class="ai-synergy__running flex items-center justify-center gap-2 py-3 text-surface-500 dark:text-zinc-400">
                 <svg class="animate-spin w-4 h-4" fill="none" viewBox="0 0 24 24"><circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4"></circle><path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path></svg>
                 <span class="text-sm">Анализируем связь питания и тренировок…</span>
             </div>`;
        } else if (!isPremium) {
            body = `<div class="ai-synergy__gate rounded-xl border border-amber-500/20 bg-amber-500/10 px-3 py-2">
                    <p class="text-xs font-semibold text-amber-600 dark:text-amber-400">Только для подписчиков Premium</p>
                    <p class="text-xs text-zinc-600 dark:text-zinc-400 mt-0.5">Глубокая связь питания и тренировок доступна по подписке Premium.</p>
                </div>`;
        } else {
            body = '';
        }

        let footer = '';
        if (hasResult && result) {
            footer = `<button type="button" data-action="open-ai-synergy-modal"
                    class="ai-synergy__action w-full py-2.5 rounded-2xl bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-500 hover:to-indigo-500 text-white font-semibold text-sm shadow-md btn-press flex items-center justify-center gap-2 transition-all">
                <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 17v-2a4 4 0 01.88-3.35M15 17v-2a4 4 0 00-.88-3.35M12 3v1m0 16v1M5.6 5.6l.7.7m11.4 11.4l.7.7M3 12h1m16 0h1M5.6 18.4l.7-.7M17.7 6.3l.7-.7"/></svg>
                <span>Посмотреть отчёт</span>
            </button>`;
        } else if (!isRunning && isPremium) {
            footer = `<button type="button" data-action="launch-ai-synergy"
                    class="ai-synergy__action w-full py-2.5 rounded-2xl bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-500 hover:to-indigo-500 text-white font-semibold text-sm shadow-md btn-press flex items-center justify-center gap-2 transition-all">
                <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 3v4M3 5h4M19 17v4m-2-2h4M13 3l1.5 4.5L19 9l-4.5 1.5L13 15l-1.5-4.5L7 9l4.5-1.5L13 3z"/></svg>
                <span>Запустить анализ</span>
            </button>`;
        }

        return `
            <section class="ai-synergy-widget glass rounded-2xl p-3.5" aria-label="ИИ-Синергия">
                <div class="ai-synergy__head flex items-center justify-between gap-2 min-w-0">
                    <h3 class="ai-synergy__title text-sm font-semibold text-surface-900 dark:text-zinc-100 truncate">ИИ-Синергия</h3>
                    ${scoreBadge}
                </div>

                <div class="ai-synergy__body" data-ai-synergy-body>
                    ${body}
                </div>

                ${footer ? `<div class="ai-synergy__footer">${footer}</div>` : ''}
            </section>
        `;
    },

    /**
      * Sleep input drum-sheet modal for the AI Synergy flow. The period is
      * already chosen in the widget; this sheet only collects the optional
      * average-sleep figure (4–12 h). The analysis itself is kicked off by the
      * caller once the user confirms or skips.
      */
    aiSynergySleepModal({ value = '', period = '14', customStart = '', customEnd = '', todayISO = '' } = {}) {
        const sleepInputAttrs = 'type="number" min="4" max="12" step="0.5"';
        const sleepControlId = 'ai-synergy-sleep-input';
        const filters = this.aiSynergyFilters({
            period,
            customStart,
            customEnd,
            todayISO,
            note: 'Отчет за выбранный период обновляется раз в 7 дней',
        });

        return `
            <div class="drum-sheet fixed inset-0 z-50 pointer-events-auto">
                <div class="drum-sheet-backdrop absolute inset-0 bg-black/40 dark:bg-black/60" data-action="close-ai-synergy-sleep-modal"></div>
                <div class="drum-sheet-panel absolute bottom-0 left-0 right-0 bg-white text-zinc-900 dark:bg-zinc-900 dark:text-zinc-100 rounded-t-2xl border-t border-zinc-200 dark:border-white/10 flex flex-col drum-sheet-safe" role="dialog" aria-modal="true" aria-labelledby="ai-synergy-sleep-title">
                    <div class="flex flex-col gap-3.5 px-4 pt-0 pb-1">
                        <div class="w-10 h-1 rounded-full bg-zinc-300 dark:bg-white/20 mx-auto drum-sheet-handle flex-shrink-0"></div>

                        <div class="flex items-start justify-between gap-3">
                            <div class="min-w-0">
                                <div class="text-[11px] uppercase tracking-wider text-zinc-500 dark:text-zinc-500 font-semibold truncate">ИИ-СИНЕРГИЯ</div>
                                <h3 id="ai-synergy-sleep-title" class="text-base font-bold text-zinc-900 dark:text-zinc-100 truncate">Период и сон</h3>
                            </div>
                            <button type="button" data-action="close-ai-synergy-sleep-modal" aria-label="Закрыть" class="sheet-close-btn w-8 h-8 rounded-xl bg-zinc-100 text-zinc-500 dark:bg-white/5 dark:text-zinc-400 text-sm flex-shrink-0 flex items-center justify-center hover:text-zinc-900 dark:hover:text-zinc-100 transition-colors">
                                <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 6l12 12M18 6L6 18"/></svg>
                            </button>
                        </div>

                        ${filters}

                        <div class="space-y-3" data-ai-synergy-sleep-form>
                            <div>
                                <label for="${sleepControlId}" class="block text-xs text-zinc-500 dark:text-zinc-400 font-semibold mb-1.5">Средний сон (часы)</label>
                                <div class="flex items-center gap-3">
                                    <input id="${sleepControlId}" name="avg_sleep_hours" ${sleepInputAttrs} value="${escapeHtml(value === '' ? '' : String(value))}" placeholder="— пропустить"
                                            class="w-24 px-3 py-2 rounded-xl glass-input text-zinc-900 dark:text-zinc-100 text-sm focus:border-purple-500 focus:outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"/>
                                    <span class="text-xs text-zinc-500 dark:text-zinc-400">ч</span>
                                </div>
                                <p class="mt-1 text-[11px] text-zinc-500 dark:text-zinc-400">Опционально: от 4 до 12 часов. Оставьте пустым, чтобы пропустить.</p>
                            </div>

                            <div class="flex gap-2 pt-1">
                                <button type="button" data-action="close-ai-synergy-sleep-modal"
                                        class="flex-1 py-3 rounded-2xl glass text-sm font-semibold">
                                    Пропустить
                                </button>
                                <button type="button" id="ai-synergy-sleep-confirm" data-action="confirm-ai-synergy-sleep"
                                        class="flex-1 py-3 rounded-2xl bg-zinc-900 dark:bg-zinc-800 border border-zinc-700 text-zinc-100 font-semibold text-sm transition-colors hover:bg-zinc-800 dark:hover:bg-zinc-700">
                                    Готово
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        `;
    },

    /**
      * Full-screen modal for the AI Synergy report.
      *
      * Opens as a bottom-sheet on mobile and a centered modal on desktop.
      * Contains the full breakdown: detailed verdict, metrics snapshot,
      * color-coded key findings (emerald for successes, rose for risks,
      * amber for warnings / growth points), and nutrition/workout adjustments.
      *
      * `result` is the /ai/synergy payload saved by `setAiSynergyResult`.
      */
    aiSynergyModal(result, { targets = {}, period = '14', customStart = '', customEnd = '', todayISO = '' } = {}) {
        const v = result?.verdict || {};
        const isEmpty = !result || !result.verdict;
        const score = v.overall_score != null ? `${v.overall_score}` : '';
        const headline = v.headline || '';
        const analyzedAt = result?.analyzed_at || '';
        const periodDays = result?.period_days || '';
        const startDate = result?.start_date || '';
        const endDate = result?.end_date || '';

        // Cooldown: reanalyze is blocked for 7 days after the last analysis.
        // Only the report for the *selected* bucket may block: switching the
        // period must not inherit another bucket's cooldown, or a fresh 14-day
        // report would keep the 30-day analysis unreachable for a week.
        let isReanalyzeDisabled = false;
        let reanalyzeCooldownDateStr = '';
        const selectedPeriodType = period === 'custom'
            ? 'custom'
            : (Number(period) >= 30 ? 'month' : 'week');
        const samePeriod = period === 'custom'
            ? (String(result?.start_date || '').slice(0, 10) === String(customStart)
                && String(result?.end_date || '').slice(0, 10) === String(customEnd))
            : result?.period_type === selectedPeriodType;
        if (analyzedAt && samePeriod) {
            const analyzedDate = new Date(analyzedAt);
            if (!isNaN(analyzedDate.getTime())) {
                const cooldownEnd = new Date(analyzedDate.getTime() + SYNERGY_COOLDOWN_DAYS * 24 * 60 * 60 * 1000);
                if (Date.now() < cooldownEnd.getTime()) {
                    isReanalyzeDisabled = true;
                    reanalyzeCooldownDateStr = Utils.formatDate(cooldownEnd.toISOString());
                }
            }
        }

        // Build period range label
        let periodRangeLabel = '';
        if (startDate && endDate) {
            const startFmt = Utils.formatDate(startDate);
            const endFmt = Utils.formatDate(endDate);
            periodRangeLabel = startFmt === endFmt ? startFmt : `${startFmt} — ${endFmt}`;
        } else if (periodDays) {
            periodRangeLabel = `${periodDays} дней`;
        }

        // Compose a single meta line: report date + period range
        const metaParts = [];
        if (analyzedAt) metaParts.push(Utils.formatDate(analyzedAt));
        if (periodRangeLabel) metaParts.push(periodRangeLabel);
        const metaLabel = metaParts.join(' · ');

        // Metrics snapshot
        const metrics = result?.metrics_snapshot || {};
        const hasMetrics = metrics.avg_calories != null || metrics.avg_protein != null
            || metrics.total_workouts != null || metrics.tonnage_trend != null;

        const renderFindings = (list) => {
            if (!list || list.length === 0) return '';
            return `<ul>${list.map((x) => renderFindingItem(x)).join('')}</ul>`;
        };

        const targetCalories = Number(targets?.calories);
        const targetProtein = Number(targets?.protein);
        const hasCalTarget = Number.isFinite(targetCalories) && targetCalories > 0;
        const hasProteinTarget = Number.isFinite(targetProtein) && targetProtein > 0;

        const roundNum = (n) => Math.round(Number(n));
        const signed = (n, unit = '') => `${n > 0 ? '+' : ''}${n}${unit ? ' ' + unit : ''}`;

        // One metric cell: label / value (+ muted deviation) / hint
        const renderMetric = (label, value, hint, deviation) => {
            const displayValue = value != null && value !== '' ? escapeHtml(String(value)) : '—';
            const deviationHtml = deviation
                ? `<span class="ai-synergy-modal__metric-deviation">${escapeHtml(deviation)}</span>`
                : '';
            const hintHtml = hint
                ? `<span class="ai-synergy-modal__metric-hint">${escapeHtml(hint)}</span>`
                : '';
            return `
                <div class="ai-synergy-modal__metric">
                    <span class="ai-synergy-modal__metric-label">${escapeHtml(label)}</span>
                    <span class="ai-synergy-modal__metric-value">${displayValue}${deviationHtml}</span>
                    ${hintHtml}
                </div>
            `;
        };

        // Ккал: value + % of target + signed deviation
        const calValue = Number(metrics.avg_calories);
        let calCell;
        if (Number.isFinite(calValue)) {
            const pct = hasCalTarget ? Math.round((calValue / targetCalories) * 100) : null;
            const diff = hasCalTarget ? roundNum(calValue - targetCalories) : null;
            const hint = hasCalTarget
                ? `${pct}% от цели · цель ${roundNum(targetCalories)}`
                : 'среднее за период';
            calCell = renderMetric('Ккал', roundNum(calValue), hint, diff != null ? signed(diff) : '');
        } else {
            calCell = renderMetric('Ккал', null, 'нет данных');
        }

        // Белок: value in grams + % of target + signed deviation
        const proteinValue = Number(metrics.avg_protein);
        let proteinCell;
        if (Number.isFinite(proteinValue)) {
            const pct = hasProteinTarget ? Math.round((proteinValue / targetProtein) * 100) : null;
            const diff = hasProteinTarget ? roundNum(proteinValue - targetProtein) : null;
            const hint = hasProteinTarget
                ? `${pct}% от цели · цель ${roundNum(targetProtein)} г`
                : 'среднее за период';
            proteinCell = renderMetric('Белок', `${roundNum(proteinValue)} г`, hint, diff != null ? signed(diff, 'г') : '');
        } else {
            proteinCell = renderMetric('Белок', null, 'нет данных');
        }

        // Тренировки: count with "за период"; never a bare 0
        const workoutsValue = Number(metrics.total_workouts);
        const hasWorkouts = Number.isFinite(workoutsValue) && workoutsValue > 0;
        const workoutsCell = hasWorkouts
            ? renderMetric('Тренировки', roundNum(workoutsValue), 'за период')
            : renderMetric('Тренировки', null, 'нет данных');

        // Тоннаж: trend string with "динамика"; never a bare hole
        const tonnage = metrics.tonnage_trend;
        const hasTonnage = tonnage != null && String(tonnage).trim() !== '';
        const tonnageCell = hasTonnage
            ? renderMetric('Тоннаж', String(tonnage), 'динамика')
            : renderMetric('Тоннаж', null, 'нет данных');

        // Block A: one summary panel, two captioned rows
        const summaryHtml = hasMetrics ? `
            <div class="ai-synergy-modal__summary">
                <div class="ai-synergy-modal__summary-row ai-synergy-modal__summary-row--nutrition">
                    <span class="ai-synergy-modal__summary-caption">Питание</span>
                    <div class="ai-synergy-modal__summary-metrics">
                        ${calCell}
                        ${proteinCell}
                    </div>
                </div>
                <div class="ai-synergy-modal__summary-row ai-synergy-modal__summary-row--training">
                    <span class="ai-synergy-modal__summary-caption">Тренировки</span>
                    <div class="ai-synergy-modal__summary-metrics">
                        ${workoutsCell}
                        ${tonnageCell}
                    </div>
                </div>
            </div>
        ` : '';

        const renderAdjustment = (subhead, text) => `
            <div class="ai-synergy-modal__adjustment-block">
                <span class="ai-synergy-modal__adjustment-subhead">${escapeHtml(subhead)}</span>
                <p class="ai-synergy-modal__adjustment-text">${escapeHtml(String(text || '—'))}</p>
            </div>
        `;

        const adjustmentsHtml = v.nutrition_adjustment || v.workout_adjustment
            ? `<div class="ai-synergy-modal__adjustment">
                   ${v.nutrition_adjustment ? renderAdjustment('Питание', v.nutrition_adjustment) : ''}
                   ${v.workout_adjustment ? renderAdjustment('Тренировки', v.workout_adjustment) : ''}
               </div>`
            : '';

        // Block B: one analysis narrative, hairline-separated sections
        const analysisSection = (title, inner) => inner
            ? `<div class="ai-synergy-modal__analysis-section">
                   <div class="ai-synergy-modal__section-title">
                       <span>${escapeHtml(title)}</span>
                   </div>
                   ${inner}
               </div>`
            : '';

        const analysisHtml = `
            <div class="ai-synergy-modal__analysis">
                <p class="ai-synergy-modal__verdict-headline leading-relaxed text-surface-600 dark:text-surface-300">${escapeHtml(headline || '—')}</p>
                ${analysisSection('Ключевые выводы', renderFindings(v.key_findings))}
                ${analysisSection('Точки роста', renderFindings(v.growth_points))}
                ${analysisSection('Факторы риска', renderFindings(v.risk_factors))}
                ${analysisSection('Рекомендации', adjustmentsHtml)}
            </div>
        `;

return `
            <div class="ai-synergy-modal" role="dialog" aria-modal="true" aria-labelledby="ai-synergy-modal-title" tabindex="-1">
                <div class="ai-synergy-modal__backdrop"></div>
                <div class="ai-synergy-modal__panel">
                    <div class="ai-synergy-modal__header">
                        <div class="ai-synergy-modal__header-left">
                            <div class="ai-synergy-modal__title-group">
                                <h2 id="ai-synergy-modal-title" class="ai-synergy-modal__title">ИИ-Синергия</h2>
                                <span class="ai-synergy-modal__subtitle">Питание + Спорт</span>
                                ${metaLabel ? `<span class="ai-synergy-modal__meta">${escapeHtml(metaLabel)}</span>` : ''}
                            </div>
                        </div>
                        ${score
                             ? `<span class="ai-synergy-modal__score inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold tabular-nums bg-purple-500/10 dark:bg-purple-500/20 border border-purple-500/30 text-purple-600 dark:text-purple-300 font-medium"><span class="opacity-60">ИИ</span> ${score}<span class="opacity-60">/10</span></span>`
                            : ''}
                        <button type="button" class="ai-synergy-modal__close" data-action="close-ai-synergy-modal" aria-label="Закрыть">
                            <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 6l12 12M18 6L6 18"/></svg>
                        </button>
                    </div>

                    <div class="ai-synergy-modal__filters">
                        ${this.aiSynergyFilters({
                            period,
                            customStart,
                            customEnd,
                            todayISO,
                            note: 'Отчет за выбранный период обновляется раз в 7 дней',
                        })}
                    </div>

                    <div class="ai-synergy-modal__body">
                        ${isEmpty
                            ? `<div class="ai-synergy-modal__block">
                                   <div class="ai-synergy-modal__empty flex flex-col items-center text-center gap-2 py-8 px-4">
                                       <div class="w-12 h-12 rounded-full bg-purple-500/10 border border-purple-500/20 flex items-center justify-center text-purple-500 dark:text-purple-300">
                                           <svg class="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 3v4M3 5h4M19 17v4m-2-2h4M13 3l1.5 4.5L19 9l-4.5 1.5L13 15l-1.5-4.5L7 9l4.5-1.5L13 3z"/></svg>
                                       </div>
                                       <p class="text-sm font-semibold text-surface-800 dark:text-zinc-100">За выбранный период отчёта пока нет</p>
                                       <p class="text-xs text-surface-500 dark:text-zinc-400 max-w-[280px]">Запустите анализ, чтобы увидеть разбор питания и тренировок за этот период.</p>
                                   </div>
                               </div>`
                            : `${summaryHtml ? `<div class="ai-synergy-modal__block">
                                   ${summaryHtml}
                               </div>` : ''}

                               <div class="ai-synergy-modal__block">
                                   ${analysisHtml}
                               </div>`}
                    </div>

                    <div class="ai-synergy-modal__footer">
                        <button type="button" class="ai-synergy-modal__footer-btn ai-synergy-modal__footer-btn--secondary" data-action="close-ai-synergy-modal">
                            Закрыть
                        </button>
                         ${isEmpty
                         ? `<button type="button" class="ai-synergy-modal__footer-btn ai-synergy-modal__footer-btn--primary" data-action="reanalyze-ai-synergy">
                                  Запустить анализ
                              </button>`
                         : isReanalyzeDisabled
                         ? `<button type="button" class="ai-synergy-modal__footer-btn ai-synergy-modal__footer-btn--primary ai-synergy-modal__footer-btn--disabled" disabled>
                                 <span>Доступно после ${reanalyzeCooldownDateStr}</span>
                              </button>`
                            : `<button type="button" class="ai-synergy-modal__footer-btn ai-synergy-modal__footer-btn--primary" data-action="reanalyze-ai-synergy">
                                  Пересчитать
                              </button>`}
                    </div>
                </div>
            </div>
`;
    },
};

