/**
 * AI Synergy widgets: readiness tile, checklist sheet, weight tile/sheet,
 * launch sheet, sleep editor and the report modal.
 *
 * Methods are mixed into the `Components` singleton, so `this.aiSynergyFilters`
 * keeps resolving exactly as before.
 */
import { Utils } from '../utils.js';
import { escapeHtml } from '../html.js';

const SYNERGY_COOLDOWN_DAYS = 7;

function formatDayMonthISO(value) {
    if (!value) return '';
    const raw = String(value).slice(0, 10);
    const date = new Date(`${raw}T00:00:00`);
    if (Number.isNaN(date.getTime())) return raw;
    return Utils.formatDayMonth(date);
}

function periodRangeText(readiness, { period = '7', customStart = '', customEnd = '' } = {}) {
    const start = readiness?.period?.start || customStart;
    const end = readiness?.period?.end || customEnd;
    if (start && end) {
        const startLabel = formatDayMonthISO(start);
        const endLabel = formatDayMonthISO(end);
        return startLabel === endLabel ? startLabel : `${startLabel} — ${endLabel}`;
    }
    return period === 'custom' ? 'выбранный период' : `${period} дн.`;
}

function currentWeekNoteHtml(readiness) {
    const cw = readiness?.current_week;
    if (!cw) return '';
    const hasAny = (cw.nutrition_days || 0) > 0 || (cw.workouts || 0) > 0 || (cw.weight_points || 0) > 0;
    if (!hasAny) return '';
    const next = readiness?.next_report_at ? formatDayMonthISO(readiness.next_report_at) : '';
    const parts = [
        `питание ${cw.nutrition_days || 0}/${cw.required_nutrition_days || 5}`,
        `тренировки ${cw.workouts || 0}/${cw.required_workouts || 2}`,
        `вес ${cw.weight_points || 0}/${cw.required_weight_points || 2}`,
    ];
    // formatDayMonthISO already ends with a period ("28 дек."); do not append
    // a second sentence period after the date.
    const nextSentence = next
        ? ` Отчёт за неё откроется ${escapeHtml(next)}${next.endsWith('.') ? '' : '.'}`
        : '';
    return `<p class="ai-synergy__current-week text-[11px] leading-relaxed text-surface-500 dark:text-surface-400">Эта неделя: ${parts.join(' · ')}.${nextSentence}</p>`;
}

function renderFindingItem(item) {
    const isObject = typeof item === 'object' && item !== null;
    const text = isObject ? item.text : item;
    const tone = isObject ? (item.tone || 'warning') : 'warning';
    const toneClass = `ai-synergy-modal__finding--${tone}`;
    const safeText = escapeHtml(String(text ?? ''));
    return `
        <li class="ai-synergy-modal__finding ${toneClass}">
            <span class="ai-synergy-modal__finding-dot" aria-hidden="true"></span>
            <span class="ai-synergy-modal__finding-text">${safeText}</span>
        </li>`;
}

function progressRowsHtml(blocks = [], { hideExcluded = true } = {}) {
    const visible = (blocks || []).filter((block) => !hideExcluded || block.required > 0);
    if (!visible.length) return '';
    return visible.map((block) => {
        const required = Number(block.required) || 0;
        const current = Number(block.current) || 0;
        const isValid = block.valid !== false;
        const rawPct = required > 0
            ? Math.max(0, Math.min(100, Math.round((current / required) * 100)))
            : (isValid ? 100 : 0);
        // A block can be invalid even at full count (e.g. bad distribution or
        // missing start/end weighing). Never paint 100% for a failed block.
        const pct = isValid ? rawPct : Math.min(rawPct, 99);
        // Extra weighings are a bonus, not an overachievement to show as 4/3.
        const displayCurrent = required > 0 ? Math.min(current, required) : current;
        const reason = String(block.reason || '').trim();
        const countText = `${displayCurrent}/${required}${block.unit ? ` ${block.unit}` : ''}`;
        const ariaText = !isValid && reason ? `${countText} — ${reason}` : countText;
        const reasonHtml = !isValid && reason
            ? `<p class="ai-synergy__readiness-reason">${escapeHtml(reason)}</p>`
            : '';
        return `
            <div class="ai-synergy__readiness-item" data-synergy-block="${escapeHtml(block.key || '')}">
                <div class="ai-synergy__readiness-row${isValid ? '' : ' ai-synergy__readiness-row--invalid'}">
                    <span class="ai-synergy__readiness-label">${escapeHtml(block.label || '')}</span>
                    <div class="ai-synergy__bar${isValid ? '' : ' ai-synergy__bar--invalid'}" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}" aria-valuetext="${escapeHtml(ariaText)}" aria-label="${escapeHtml(block.label || '')}">
                        <div class="ai-synergy__bar-fill" style="width:${pct}%"></div>
                    </div>
                    <span class="ai-synergy__readiness-count tabular-nums">${displayCurrent}/${required}${block.unit ? ` ${escapeHtml(block.unit)}` : ''}</span>
                </div>
                ${reasonHtml}
            </div>`;
    }).join('');
}

function backfillCtaLabel(block) {
    if (!block) return 'Дозаполнить';
    const label = String(block.label || '').trim();
    const lower = label.toLowerCase();
    if (!lower) return 'Дозаполнить';
    const required = Number(block.required) || 0;
    const current = Number(block.current) || 0;
    const needed = required - current;
    if (!(needed > 0)) return `Дозаполнить: ${lower}`;
    let noun = '';
    if (block.key === 'nutrition' || lower.startsWith('питани')) {
        noun = needed === 1 ? 'дня' : 'дней';
    } else if (block.key === 'training' || lower.startsWith('трениров')) {
        noun = needed === 1 ? 'тренировки' : 'тренировок';
    } else if (block.key === 'weight' || lower.startsWith('вес')) {
        noun = needed === 1 ? 'взвешивания' : 'взвешиваний';
    }
    return noun
        ? `Дозаполнить: ${lower} — не хватает ${needed} ${noun}`
        : `Дозаполнить: ${lower} — не хватает ${needed}`;
}

function confidenceBadgeHtml(confidence) {
    if (confidence == null || !Number.isFinite(Number(confidence))) return '';
    const value = Math.round(Number(confidence));
    const level = value >= 75 ? 'high' : value >= 50 ? 'medium' : 'low';
    const label = level === 'low' ? `Низкая уверенность ${value}%` : `Уверенность ${value}%`;
    return `<span class="ai-synergy__confidence ai-synergy__confidence--${level}">${escapeHtml(label)}</span>`;
}

function checklistActionAttr(action) {
    switch (action) {
        case 'add_meal': return 'synergy-add-meal';
        case 'add_workout': return 'synergy-add-workout';
        case 'add_weight': return 'synergy-open-weight';
        case 'unlogged_workouts': return 'synergy-checkin-unlogged-workouts';
        case 'unlogged_meals': return 'synergy-checkin-unlogged-meals';
        case 'start_pause': return 'synergy-show-pause-form';
        case 'start_diary': return 'synergy-start-diary';
        default: return 'synergy-open-checklist';
    }
}

export const synergyComponents = {
    /** Human note under the period chips explaining the report cadence. */
    aiSynergyPeriodNote(period = '7') {
        if (String(period) === '7') {
            return 'Отчёт за календарную неделю (пн–вс). Новый отчёт открывается по понедельникам.';
        }
        return 'Отчёт за выбранный период обновляется раз в 7 дней';
    },

    /**
     * Shared time-range filter block: 7/14/30/custom period chips plus custom
     * dates and cooldown note.
     */
    aiSynergyFilters({ period = '7', customStart = '', customEnd = '', todayISO = '', note = '' } = {}) {
        const periodOptions = [
            { value: '7', label: 'Неделя' },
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

        const dateInputClass = 'ai-synergy__date-input block w-full min-w-0 max-w-full px-3 py-2.5 rounded-xl bg-zinc-100 dark:bg-zinc-800/80 border border-zinc-200 dark:border-white/10 text-zinc-900 dark:text-zinc-100 text-sm text-center focus:border-lime-500 focus:outline-none';
        const dateLabelClass = 'block text-[11px] uppercase tracking-wider text-zinc-500 dark:text-zinc-400 font-semibold mb-1.5';
        const customInputs = isCustom
            ? `<div class="ai-synergy__custom mt-2.5 grid grid-cols-2 gap-2.5">
                   <div class="min-w-0">
                       <label class="${dateLabelClass}">С начала</label>
                       <input type="date" data-ai-synergy-date="start" aria-label="Дата начала" value="${escapeHtml(customStart)}" max="${escapeHtml(todayISO)}"
                              class="${dateInputClass}"/>
                   </div>
                   <div class="min-w-0">
                       <label class="${dateLabelClass}">По</label>
                       <input type="date" data-ai-synergy-date="end" aria-label="Дата окончания" value="${escapeHtml(customEnd)}" max="${escapeHtml(todayISO)}"
                              class="${dateInputClass}"/>
                   </div>
               </div>
               <p class="ai-synergy__range-error text-[11px] font-medium text-red-500 mt-1.5" data-ai-synergy-range-error hidden>Пользовательский диапазон не может превышать 90 дней</p>`
            : '';

        const noteHtml = note
            ? `<p class="ai-synergy__note text-[11px] leading-relaxed text-zinc-500 dark:text-zinc-400 mt-2.5">${escapeHtml(note)}</p>`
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
     * Compact AI Synergy tile driven by readiness and report_state.
     */
    aiSynergyWidget({
        isPremium = false,
        isRunning = false,
        hasResult = false,
        result = null,
        readiness = null,
        readinessLoading = false,
        period = '7',
        customStart = '',
        customEnd = '',
    } = {}) {
        const status = readiness?.status;
        const reportState = readiness?.report_state || 'none';
        const reportLevel = readiness?.report_level || 'none';
        const isPreliminary = reportLevel === 'preliminary';
        const upgradeAvailable = !!readiness?.upgrade_available;
        const nextReportAt = readiness?.next_report_at || '';
        const periodRange = readiness
            ? periodRangeText(readiness, { period, customStart, customEnd })
            : '';
        const periodMeta = periodRange
            ? `<p class="ai-synergy__period text-[10px] text-surface-400 dark:text-surface-500">${escapeHtml(periodRange)}</p>`
            : '';
        const currentWeekNote = currentWeekNoteHtml(readiness);

        let headerBadge = '';
        const scoreNum = hasResult && result ? result.verdict?.overall_score : null;
        const score = Number(scoreNum);
        if (scoreNum != null && Number.isFinite(score) && score > 0) {
            headerBadge = `<span class="daily-summary__score ai-shimmer ai-shimmer--text inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold tabular-nums bg-purple-500/10 dark:bg-purple-500/20 border border-purple-500/30 text-purple-600 dark:text-purple-300 font-medium"><span class="opacity-60">ИИ</span> ${score.toFixed(1)}<span class="opacity-60">/10</span></span>`;
        } else if (readiness) {
            const label = status === 'locked'
                ? `${readiness.readiness}% готово`
                : status === 'ready'
                ? (isPreliminary ? 'Предварительный' : `${readiness.confidence ?? 0}% уверенность`)
                : status === 'paused' ? 'Пауза' : 'Нет данных';
            headerBadge = `<span class="ai-synergy__badge ai-synergy__badge--purple">${escapeHtml(label)}</span>`;
        }

        let body = '';
        let footer = '';
        let bodyClass = '';

        if (!isPremium) {
            body = `<div class="ai-synergy__gate rounded-xl border border-amber-500/20 bg-amber-500/10 px-3 py-2">
                    <p class="text-xs font-semibold text-amber-600 dark:text-amber-400">Только для подписчиков Premium</p>
                    <p class="text-xs text-zinc-600 dark:text-zinc-400 mt-0.5">Глубокая связь питания и тренировок доступна по подписке Premium.</p>
                </div>`;
        } else if (isRunning) {
            body = `<div class="ai-synergy__running flex items-center justify-center gap-2 py-3 text-surface-500 dark:text-zinc-400">
                 <svg class="animate-spin w-4 h-4" fill="none" viewBox="0 0 24 24"><circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4"></circle><path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path></svg>
                 <span class="text-sm">Анализируем связь питания и тренировок…</span>
             </div>`;
        } else if (readinessLoading && !readiness) {
            bodyClass = 'ai-synergy__readiness--loading';
            body = `<div class="ai-synergy__readiness-placeholder"><div class="ai-synergy__bar"><div class="ai-synergy__bar-fill" style="width:35%"></div></div><p class="text-xs text-surface-500 dark:text-surface-400">Проверяем данные за период…</p></div>`;
        } else if (readiness) {
            if (status === 'paused') {
                body = `<div class="ai-synergy__readiness">
                    ${periodMeta}
                    <p class="text-sm font-medium text-surface-700 dark:text-zinc-200 leading-snug">${escapeHtml(readiness.hint || 'Пауза активна')}</p>
                    ${currentWeekNote}
                </div>`;
                footer = `
                    <div class="flex flex-col gap-2">
                        <button type="button" data-action="synergy-resume-pause" class="ai-synergy__action w-full py-2.5 rounded-2xl bg-gradient-to-r from-purple-600 to-indigo-600 text-white font-semibold text-sm btn-press">Вернуться</button>
                        ${reportState !== 'none' ? '<button type="button" data-action="synergy-past-report" class="text-xs text-surface-500 dark:text-surface-400 underline">Посмотреть прошлый отчёт</button>' : ''}
                    </div>`;
            } else if (status === 'insufficient_activity') {
                body = `<div class="ai-synergy__readiness">
                    ${periodMeta}
                    <p class="text-sm font-medium text-surface-700 dark:text-zinc-200">Нет данных за период</p>
                    <p class="text-xs text-surface-500 dark:text-surface-400 mt-1">Нужны дни с 3+ приёмами пищи с фото, 2 взвешивания и тренировки. Начни с одного дня.</p>
                    ${currentWeekNote}
                </div>`;
                footer = `
                    <div class="flex flex-col gap-2">
                        <button type="button" data-action="synergy-open-checklist" class="ai-synergy__action w-full py-2.5 rounded-2xl bg-gradient-to-r from-purple-600 to-indigo-600 text-white font-semibold text-sm btn-press">Начать вести дневник</button>
                        ${reportState !== 'none' ? '<button type="button" data-action="synergy-past-report" class="text-xs text-surface-500 dark:text-surface-400 underline">Посмотреть прошлый отчёт</button>' : ''}
                    </div>`;
            } else if (status === 'ready') {
                if (reportState === 'stale') {
                    body = `<div class="ai-synergy__readiness">
                        ${periodMeta}
                        <p class="text-sm font-medium text-surface-700 dark:text-zinc-200">${isPreliminary ? 'Предварительный отчёт за прошлую неделю' : 'Отчёт за прошлую неделю'}</p>
                        <p class="text-xs text-surface-500 dark:text-surface-400 mt-1">${isPreliminary ? 'Данных немного, но отчёт уже можно запустить.' : 'Данных достаточно — можно обновить анализ.'}</p>
                        ${currentWeekNote}
                    </div>`;
                    const label = isPreliminary ? 'Запустить предварительный анализ' : (hasResult ? 'Обновить отчёт' : 'Запустить анализ');
                    footer = `
                        <div class="flex flex-col gap-2">
                            <button type="button" data-action="launch-ai-synergy" class="ai-synergy__action w-full py-2.5 rounded-2xl bg-gradient-to-r from-purple-600 to-indigo-600 text-white font-semibold text-sm btn-press">${label}</button>
                            ${hasResult ? '<button type="button" data-action="open-ai-synergy-modal" class="text-xs text-surface-500 dark:text-surface-400 underline">Посмотреть прошлый отчёт</button>' : ''}
                        </div>`;
                } else if (hasResult && result) {
                    const headline = result.verdict?.headline || '';
                    const analyzedAt = result.analyzed_at || '';
                    const dateLabel = analyzedAt ? Utils.formatDate(analyzedAt) : '';
                    const resultPreliminary = (result.report_level || reportLevel) === 'preliminary';
                    const nextLabel = nextReportAt ? formatDayMonthISO(nextReportAt) : '';
                    body = `<div class="ai-synergy__readiness">
                        <p class="text-sm font-medium text-surface-700 dark:text-zinc-200 leading-snug">${escapeHtml(headline || 'Данных достаточно')}</p>
                        <p class="text-[10px] text-surface-400 dark:text-surface-500 mt-1">
                            ${resultPreliminary ? 'Предварительный отчёт' : 'Полный отчёт'}${dateLabel ? ` · анализ: ${escapeHtml(dateLabel)}` : ''}
                        </p>
                        ${upgradeAvailable ? '<p class="text-[11px] text-surface-500 dark:text-surface-400">Данных стало больше — можно пересчитать до полного.</p>' : ''}
                        ${!upgradeAvailable && nextLabel && !readiness.report_available ? `<p class="text-[11px] text-surface-500 dark:text-surface-400">Следующий отчёт — ${escapeHtml(nextLabel)}</p>` : ''}
                    </div>`;
                    footer = `
                        <div class="flex flex-col gap-2">
                            <button type="button" data-action="open-ai-synergy-modal" class="ai-synergy__action w-full py-2.5 rounded-2xl bg-gradient-to-r from-purple-600 to-indigo-600 text-white font-semibold text-sm btn-press">Посмотреть отчёт</button>
                            ${upgradeAvailable ? '<button type="button" data-action="reanalyze-ai-synergy" class="text-xs text-surface-500 dark:text-surface-400 underline">Обновить до полного отчёта</button>' : ''}
                        </div>`;
                } else if (reportState === 'fresh') {
                    body = `<div class="ai-synergy__readiness">
                        ${periodMeta}
                        <p class="text-sm font-medium text-surface-700 dark:text-zinc-200">Отчёт готов</p>
                        <p class="text-xs text-surface-500 dark:text-surface-400 mt-1">${isPreliminary ? 'Предварительный разбор за неделю уже сохранён.' : 'Полный разбор за неделю уже сохранён.'}</p>
                    </div>`;
                    footer = `<button type="button" data-action="open-ai-synergy-modal" class="ai-synergy__action w-full py-2.5 rounded-2xl bg-gradient-to-r from-purple-600 to-indigo-600 text-white font-semibold text-sm btn-press">Посмотреть отчёт</button>`;
                } else {
                    body = `<div class="ai-synergy__readiness">
                        ${periodMeta}
                        <p class="text-sm font-medium text-surface-700 dark:text-zinc-200">${isPreliminary ? 'Можно сделать предварительный отчёт' : 'Данных достаточно'}</p>
                        <p class="text-xs text-surface-500 dark:text-surface-400 mt-1">${isPreliminary ? 'Дней с питанием немного — выводы будут осторожнее.' : 'Можно запускать полный анализ за неделю.'}</p>
                    </div>`;
                    const label = isPreliminary ? 'Запустить предварительный анализ' : 'Запустить анализ';
                    footer = `<button type="button" data-action="launch-ai-synergy" class="ai-synergy__action w-full py-2.5 rounded-2xl bg-gradient-to-r from-purple-600 to-indigo-600 text-white font-semibold text-sm btn-press">${label}</button>`;
                }
            } else {
                const progress = progressRowsHtml(readiness.blocks || []);
                const firstInvalid = (readiness.blocks || []).find((block) => !block.valid && block.required > 0);
                const ctaLabel = backfillCtaLabel(firstInvalid);
                const hint = readiness.hint || '';
                body = `<div class="ai-synergy__readiness">
                    ${periodMeta}
                    ${progress || `<p class="text-sm text-surface-600 dark:text-zinc-300">${escapeHtml(hint)}</p>`}
                    ${progress && hint ? `<p class="ai-synergy__hint text-[11px] text-surface-500 dark:text-surface-400 mt-2">${escapeHtml(hint)}</p>` : ''}
                    ${currentWeekNote}
                </div>`;
                footer = `
                    <div class="flex flex-col gap-2">
                        <button type="button" data-action="synergy-open-checklist" class="ai-synergy__action w-full py-2.5 rounded-2xl bg-gradient-to-r from-purple-600 to-indigo-600 text-white font-semibold text-sm btn-press flex items-center justify-center gap-2">
                            <span>${escapeHtml(ctaLabel)}</span>
                            <span class="ai-synergy__period-tag opacity-70">${escapeHtml(period === 'custom' ? 'кастом' : `${period} дн.`)}</span>
                        </button>
                        ${reportState !== 'none' ? '<button type="button" data-action="synergy-past-report" class="text-xs text-surface-500 dark:text-surface-400 underline">Посмотреть прошлый отчёт</button>' : ''}
                    </div>`;
            }
        } else if (hasResult && result) {
            const headline = result.verdict?.headline || '';
            body = `<p class="ai-synergy__verdict text-sm font-medium text-surface-700 dark:text-zinc-200 leading-snug">${escapeHtml(headline || 'Вердикт готов')}</p>`;
            footer = `<button type="button" data-action="open-ai-synergy-modal" class="ai-synergy__action w-full py-2.5 rounded-2xl bg-gradient-to-r from-purple-600 to-indigo-600 text-white font-semibold text-sm btn-press">Посмотреть отчёт</button>`;
        } else {
            footer = `<button type="button" data-action="launch-ai-synergy" class="ai-synergy__action w-full py-2.5 rounded-2xl bg-gradient-to-r from-purple-600 to-indigo-600 text-white font-semibold text-sm btn-press">Запустить анализ</button>`;
        }

        return `
            <section class="ai-synergy-widget glass rounded-2xl p-3.5" aria-label="ИИ-Синергия">
                <div class="ai-synergy__head flex items-center justify-between gap-2 min-w-0">
                    <h3 class="ai-synergy__title text-sm font-semibold text-surface-900 dark:text-zinc-100 truncate">ИИ-Синергия</h3>
                    ${headerBadge}
                </div>

                <div class="ai-synergy__body ${bodyClass}" data-ai-synergy-body>
                    ${body}
                </div>

                ${footer ? `<div class="ai-synergy__footer">${footer}</div>` : ''}
            </section>
        `;
    },

    /** Checklist sheet with progress, hint, checklist actions and pause form. */
    aiSynergyReadinessSheet(
        readiness,
        { period = '7', customStart = '', customEnd = '', todayISO = '' } = {},
    ) {
        if (!readiness) return '';
        const progress = progressRowsHtml(readiness.blocks || [], { hideExcluded: true });
        const hint = readiness.hint || '';
        const items = readiness.checklist || [];
        const periodEnd = String(readiness?.period?.end || '').slice(0, 10);
        const itemsHtml = items.map((item) => {
            const action = checklistActionAttr(item.action);
            // Backfill actions opened from the checklist default to the end of
            // the period being filled, not today.
            const dateAttr = periodEnd && (item.action === 'add_workout' || item.action === 'add_weight')
                ? ` data-date="${escapeHtml(periodEnd)}"`
                : '';
            return `<button type="button" data-action="${action}"${dateAttr} class="ai-synergy__checklist-item">${escapeHtml(item.label || '')}</button>`;
        }).join('');
        const paused = readiness.status === 'paused';
        const periodLabel = periodRangeText(readiness, { period, customStart, customEnd });
        const missingDays = Array.isArray(readiness.missing_nutrition_days)
            ? readiness.missing_nutrition_days
            : [];
        const missingHtml = missingDays.length
            ? `<div class="ai-synergy__missing">
                   <span class="ai-synergy__missing-label">Не хватает дней с питанием</span>
                   <div class="ai-synergy__missing-list">
                       ${missingDays.map((day) => `<button type="button" data-action="synergy-add-meal" data-date="${escapeHtml(String(day).slice(0, 10))}" class="ai-synergy__missing-day">${escapeHtml(formatDayMonthISO(day))}</button>`).join('')}
                   </div>
                   <p class="ai-synergy__missing-note">В день нужно 3+ приёма пищи, каждый добавляется только с фото: выбери пропущенный день и прикрепи фото.</p>
               </div>`
            : '';
        const fieldClass = 'ai-synergy__date-input block w-full min-w-0 max-w-full px-3 py-2.5 rounded-xl bg-zinc-100 dark:bg-zinc-800/80 border border-zinc-200 dark:border-white/10 text-zinc-900 dark:text-zinc-100 text-sm text-center focus:border-lime-500 focus:outline-none';
        const labelClass = 'block text-[11px] uppercase tracking-wider text-zinc-500 dark:text-zinc-400 font-semibold mb-1.5';
        const filters = this.aiSynergyFilters({
            period,
            customStart,
            customEnd,
            todayISO,
            note: this.aiSynergyPeriodNote(period),
        });
        return `
            <div class="drum-sheet fixed inset-0 z-50 pointer-events-auto ai-synergy__checklist-overlay" role="dialog" aria-modal="true" aria-labelledby="ai-synergy-checklist-title">
                <div class="drum-sheet-backdrop absolute inset-0 bg-black/40 dark:bg-black/60" data-action="synergy-close-checklist"></div>
                <div class="drum-sheet-panel absolute bottom-0 left-0 right-0 bg-white text-zinc-900 dark:bg-zinc-900 dark:text-zinc-100 rounded-t-2xl border-t border-zinc-200 dark:border-white/10 flex flex-col drum-sheet-safe ai-synergy__checklist-panel">
                    <div class="flex flex-col gap-3.5 px-4 pt-0 pb-2">
                        <div class="w-10 h-1 rounded-full bg-zinc-300 dark:bg-white/20 mx-auto drum-sheet-handle flex-shrink-0"></div>

                        <div class="flex items-start justify-between gap-3">
                            <div class="min-w-0">
                                <div class="text-[11px] uppercase tracking-wider text-zinc-500 dark:text-zinc-500 font-semibold truncate">ИИ-СИНЕРГИЯ</div>
                                <h3 id="ai-synergy-checklist-title" class="text-base font-bold text-zinc-900 dark:text-zinc-100 truncate">Данные для отчёта</h3>
                            </div>
                            <button type="button" data-action="synergy-close-checklist" aria-label="Закрыть" class="sheet-close-btn w-8 h-8 rounded-xl bg-zinc-100 text-zinc-500 dark:bg-white/5 dark:text-zinc-400 text-sm flex-shrink-0 flex items-center justify-center hover:text-zinc-900 dark:hover:text-zinc-50 transition-colors">
                                <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 6l12 12M18 6L6 18"/></svg>
                            </button>
                        </div>
                        ${periodLabel ? `<p class="ai-synergy__period text-[10px] text-zinc-500 dark:text-zinc-400">${escapeHtml(periodLabel)}</p>` : ''}
                        ${progress ? `<div class="ai-synergy__readiness">${progress}</div>` : ''}
                        ${missingHtml}
                        ${hint ? `<p class="ai-synergy__hint text-[11px] leading-relaxed text-zinc-500 dark:text-zinc-400">${escapeHtml(hint)}</p>` : ''}
                        ${itemsHtml ? `<div class="ai-synergy__checklist">${itemsHtml}</div>` : ''}
                        <div class="ai-synergy__pause-form hidden" data-synergy-pause-form>
                            <div class="flex gap-1.5 flex-wrap">
                                ${[
                                    ['pause', 'Пауза'],
                                    ['sick', 'Болезнь'],
                                    ['injury', 'Травма'],
                                ].map(([value, label], idx) => `
                                    <button type="button" data-action="synergy-set-pause-kind" data-pause-kind="${value}" aria-pressed="${idx === 0}"
                                            class="ai-synergy__chip ${idx === 0 ? 'is-active' : ''} px-3 py-1.5 rounded-full text-xs">${label}</button>`).join('')}
                            </div>
                            <div class="grid grid-cols-2 gap-2.5 mt-3">
                                <div class="min-w-0">
                                    <label class="${labelClass}">С</label>
                                    <input type="date" data-pause-start value="${escapeHtml(todayISO)}" max="${escapeHtml(todayISO)}" class="${fieldClass}"/>
                                </div>
                                <div class="min-w-0">
                                    <label class="${labelClass}">По</label>
                                    <input type="date" data-pause-end value="${escapeHtml(todayISO)}" class="${fieldClass}"/>
                                </div>
                            </div>
                            <label class="flex items-center gap-2 mt-3 text-xs text-zinc-500 dark:text-zinc-400">
                                <input type="checkbox" data-pause-indefinite/> Бессрочно
                            </label>
                            <button type="button" data-action="synergy-set-pause" class="mt-3 w-full py-3 rounded-2xl bg-lime-500 text-zinc-950 font-bold text-sm shadow-md btn-press">Начать паузу</button>
                        </div>
                        ${paused ? '<button type="button" data-action="synergy-resume-pause" class="w-full py-3 rounded-2xl bg-lime-500 text-zinc-950 font-bold text-sm shadow-md btn-press">Вернуться</button>' : ''}
                        ${readiness.report_state && readiness.report_state !== 'none' ? '<button type="button" data-action="synergy-past-report" class="w-full py-3 rounded-2xl glass text-sm font-semibold">Посмотреть прошлый отчёт</button>' : ''}
                        <div class="pt-3.5 border-t border-zinc-200 dark:border-white/10">${filters}</div>
                    </div>
                </div>
            </div>
        `;
    },

    /** Weight tile shown between the add-meal button and the daily recap. */
    weightTile({
        due = false,
        reason = 'Вес сегодня',
        lastWeight = null,
        draftWeight = null,
        direction = null,
    } = {}) {
        if (!due) return '';
        const value = Number(draftWeight ?? lastWeight);
        const display = Number.isFinite(value) && value > 0 ? value.toFixed(1) : '0.0';
        const dirs = [
            ['down', 'Ниже'],
            ['same', 'Так же'],
            ['up', 'Выше'],
        ];
        return `
            <section class="ai-synergy__weight-tile glass rounded-2xl p-3.5" aria-label="Вес">
                <h3 class="ai-synergy__title text-sm font-semibold text-surface-900 dark:text-zinc-100">${escapeHtml(reason)}</h3>
                <div class="ai-synergy__weight-value-row">
                    <button type="button" data-action="synergy-open-weight" class="ai-synergy__weight-value tabular-nums" aria-label="Ввести точный вес">${escapeHtml(display)} кг</button>
                    <button type="button" data-action="synergy-weight-step" data-delta="-0.1" class="ai-synergy__weight-step" aria-label="Минус 0,1 кг">−</button>
                    <button type="button" data-action="synergy-weight-step" data-delta="0.1" class="ai-synergy__weight-step" aria-label="Плюс 0,1 кг">+</button>
                </div>
                <div class="ai-synergy__weight-directions">
                    <span class="text-[11px] text-surface-500 dark:text-surface-400">Стрелка:</span>
                    ${dirs.map(([value, label]) => `
                        <button type="button" data-action="synergy-weight-direction" data-direction="${value}"
                                aria-pressed="${direction === value}"
                                class="ai-synergy__chip ${direction === value ? 'is-active' : ''} px-2.5 py-1 rounded-full text-[11px]">${label}</button>`).join('')}
                </div>
                <div class="ai-synergy__weight-footer">
                    <button type="button" data-action="synergy-weight-dismiss" class="text-[11px] text-surface-500 dark:text-surface-400 underline">Мне лень</button>
                    <div class="flex items-center gap-2">
                        <button type="button" data-action="synergy-weight-later" class="text-[11px] text-surface-500 dark:text-surface-400 underline">Позже</button>
                        <button type="button" data-action="synergy-weight-save" class="px-3 py-1.5 rounded-xl bg-gradient-to-r from-purple-600 to-indigo-600 text-white text-xs font-semibold">Готово</button>
                    </div>
                </div>
            </section>
        `;
    },

    /** Exact weight entry fallback sheet (supports backfilling past dates). */
    synergyWeightSheet({ value = '', measuredOn = '', todayISO = '' } = {}) {
        const safeValue = value === '' || value == null ? '' : String(value);
        const maxDate = todayISO || measuredOn;
        return `
            <div class="drum-sheet fixed inset-0 z-50 pointer-events-auto" role="dialog" aria-modal="true" aria-labelledby="synergy-weight-sheet-title">
                <div class="drum-sheet-backdrop absolute inset-0 bg-black/40 dark:bg-black/60" data-action="synergy-close-weight-sheet"></div>
                <div class="drum-sheet-panel absolute bottom-0 left-0 right-0 bg-white text-zinc-900 dark:bg-zinc-900 dark:text-zinc-100 rounded-t-2xl border-t border-zinc-200 dark:border-white/10 flex flex-col drum-sheet-safe">
                    <div class="flex flex-col gap-3.5 px-4 pt-0 pb-2">
                        <div class="w-10 h-1 rounded-full bg-zinc-300 dark:bg-white/20 mx-auto drum-sheet-handle flex-shrink-0"></div>
                        <div class="flex items-start justify-between gap-3">
                            <h3 id="synergy-weight-sheet-title" class="text-base font-bold">Вес</h3>
                            <button type="button" data-action="synergy-close-weight-sheet" aria-label="Закрыть" class="sheet-close-btn w-8 h-8 rounded-xl bg-zinc-100 text-zinc-500 dark:bg-white/5 dark:text-zinc-400 flex items-center justify-center">
                                <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 6l12 12M18 6L6 18"/></svg>
                            </button>
                        </div>
                        <div class="ai-synergy__weight-sheet">
                            <label class="block text-xs text-zinc-500 dark:text-zinc-400 font-semibold mb-1">Вес, кг</label>
                            <input type="number" inputmode="decimal" step="0.1" min="30" max="300" data-synergy-weight-input value="${escapeHtml(safeValue)}" class="w-full px-3 py-2 rounded-xl glass-input text-sm"/>
                            <p class="text-[11px] text-zinc-500 dark:text-zinc-400 mt-1">Допустимый диапазон: 30–300 кг</p>
                            <label class="block text-[11px] uppercase tracking-wider text-zinc-500 dark:text-zinc-400 font-semibold mt-3 mb-1.5">Дата</label>
                            <input type="date" data-synergy-weight-date value="${escapeHtml(measuredOn)}" max="${escapeHtml(maxDate)}" class="ai-synergy__date-input block w-full min-w-0 max-w-full px-3 py-2.5 rounded-xl bg-zinc-100 dark:bg-zinc-800/80 border border-zinc-200 dark:border-white/10 text-zinc-900 dark:text-zinc-100 text-sm text-center focus:border-lime-500 focus:outline-none"/>
                            <p class="text-[11px] text-zinc-500 dark:text-zinc-400 mt-1">Можно указать прошедшую дату, чтобы дозаполнить период.</p>
                        </div>
                        <div class="flex gap-2 pt-1">
                            <button type="button" data-action="synergy-close-weight-sheet" class="flex-1 py-3 rounded-2xl glass text-sm font-semibold">Отмена</button>
                            <button type="button" data-action="synergy-weight-sheet-save" class="flex-1 py-3 rounded-2xl bg-zinc-900 dark:bg-zinc-800 text-white font-semibold text-sm">Сохранить</button>
                        </div>
                    </div>
                </div>
            </div>
        `;
    },

    /**
     * Lightweight backfill sheet for a completed workout. It collects only the
     * data the synergy validity rules need: duration, kind and either 3
     * exercises with sets/reps or a cardio activity. The payload mirrors the
     * normal offline sync schema.
     */
    synergyWorkoutSheet({
        date = '',
        todayISO = '',
        name = '',
        kind = 'strength',
        durationMin = 45,
        exercises = [],
    } = {}) {
        const safeKind = kind === 'cardio' ? 'cardio' : 'strength';
        const maxDate = todayISO || date;
        const safeDuration = Number.isFinite(Number(durationMin)) && Number(durationMin) > 0
            ? Math.round(Number(durationMin))
            : 45;
        const rows = Array.isArray(exercises) && exercises.length
            ? exercises
            : [
                { name: '', sets: 2, reps: 10 },
                { name: '', sets: 2, reps: 10 },
                { name: '', sets: 2, reps: 10 },
            ];
        const strengthRows = rows.map((row) => `
            <div class="ai-synergy__exercise-row" data-synergy-exercise-row>
                <input type="text" data-synergy-exercise-name value="${escapeHtml(row?.name || '')}"
                       placeholder="Упражнение" maxlength="255"
                       class="ai-synergy__workout-input ai-synergy__exercise-name"/>
                <input type="number" inputmode="numeric" min="1" max="20" step="1"
                       data-synergy-exercise-sets value="${escapeHtml(String(row?.sets ?? 2))}"
                       aria-label="Подходы" class="ai-synergy__workout-input"/>
                <input type="number" inputmode="numeric" min="1" max="500" step="1"
                       data-synergy-exercise-reps value="${escapeHtml(String(row?.reps ?? 10))}"
                       aria-label="Повторения" class="ai-synergy__workout-input"/>
            </div>`).join('');
        const kindChip = (value, label) => {
            const active = value === safeKind;
            return `<button type="button" data-synergy-workout-kind="${value}"
                            aria-pressed="${active}"
                            class="ai-synergy__chip ${active ? 'is-active' : ''} px-3 py-1.5 rounded-full text-xs">${label}</button>`;
        };
        return `
            <div class="drum-sheet fixed inset-0 z-50 pointer-events-auto" role="dialog" aria-modal="true" aria-labelledby="synergy-workout-sheet-title">
                <div class="drum-sheet-backdrop absolute inset-0 bg-black/40 dark:bg-black/60" data-action="synergy-close-workout-sheet"></div>
                <div class="drum-sheet-panel absolute bottom-0 left-0 right-0 bg-white text-zinc-900 dark:bg-zinc-900 dark:text-zinc-100 rounded-t-2xl border-t border-zinc-200 dark:border-white/10 flex flex-col drum-sheet-safe ai-synergy__workout-panel">
                    <div class="flex flex-col gap-3.5 px-4 pt-0 pb-2">
                        <div class="w-10 h-1 rounded-full bg-zinc-300 dark:bg-white/20 mx-auto drum-sheet-handle flex-shrink-0"></div>
                        <div class="flex items-start justify-between gap-3">
                            <div class="min-w-0">
                                <div class="text-[11px] uppercase tracking-wider text-zinc-500 dark:text-zinc-500 font-semibold truncate">ИИ-СИНЕРГИЯ</div>
                                <h3 id="synergy-workout-sheet-title" class="text-base font-bold text-zinc-900 dark:text-zinc-100 truncate">Добавить тренировку</h3>
                            </div>
                            <button type="button" data-action="synergy-close-workout-sheet" aria-label="Закрыть" class="sheet-close-btn w-8 h-8 rounded-xl bg-zinc-100 text-zinc-500 dark:bg-white/5 dark:text-zinc-400 flex items-center justify-center flex-shrink-0">
                                <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 6l12 12M18 6L6 18"/></svg>
                            </button>
                        </div>
                        <div class="ai-synergy__workout-sheet">
                            <div class="grid grid-cols-2 gap-2.5">
                                <div class="min-w-0">
                                    <label class="block text-[11px] uppercase tracking-wider text-zinc-500 dark:text-zinc-400 font-semibold mb-1">Дата</label>
                                    <input type="date" data-synergy-workout-date value="${escapeHtml(date)}" max="${escapeHtml(maxDate)}"
                                           class="ai-synergy__date-input block w-full min-w-0 max-w-full px-3 py-2.5 rounded-xl bg-zinc-100 dark:bg-zinc-800/80 border border-zinc-200 dark:border-white/10 text-zinc-900 dark:text-zinc-100 text-sm text-center focus:border-lime-500 focus:outline-none"/>
                                </div>
                                <div class="min-w-0">
                                    <label class="block text-[11px] uppercase tracking-wider text-zinc-500 dark:text-zinc-400 font-semibold mb-1">Длительность, мин</label>
                                    <input type="number" inputmode="numeric" min="10" max="1440" step="1"
                                           data-synergy-workout-duration value="${escapeHtml(String(safeDuration))}"
                                           class="ai-synergy__workout-input w-full px-3 py-2.5 rounded-xl"/>
                                </div>
                            </div>
                            <div>
                                <label class="block text-[11px] uppercase tracking-wider text-zinc-500 dark:text-zinc-400 font-semibold mb-1.5">Тип</label>
                                <div class="flex gap-1.5 flex-wrap" role="group" aria-label="Тип тренировки">
                                    ${kindChip('strength', 'Силовая')}
                                    ${kindChip('cardio', 'Кардио')}
                                </div>
                            </div>
                            <div>
                                <label class="block text-[11px] uppercase tracking-wider text-zinc-500 dark:text-zinc-400 font-semibold mb-1">Название</label>
                                <input type="text" data-synergy-workout-name value="${escapeHtml(name)}"
                                       placeholder="${safeKind === 'cardio' ? 'Кардио' : 'Силовая тренировка'}"
                                       maxlength="255" class="ai-synergy__workout-input w-full px-3 py-2.5 rounded-xl"/>
                            </div>
                            <div data-workout-strength-fields ${safeKind === 'strength' ? '' : 'hidden'}>
                                <div class="ai-synergy__exercise-head">
                                    <span>Упражнение</span><span>Подходы</span><span>Повторы</span>
                                </div>
                                <div class="ai-synergy__exercise-list">
                                    ${strengthRows}
                                </div>
                            </div>
                            <div data-workout-cardio-fields ${safeKind === 'cardio' ? '' : 'hidden'}>
                                <label class="block text-[11px] uppercase tracking-wider text-zinc-500 dark:text-zinc-400 font-semibold mb-1">Упражнение</label>
                                <input type="text" data-synergy-cardio-name value="${escapeHtml(rows[0]?.name || '')}"
                                       placeholder="Бег, велотренажёр…" maxlength="255"
                                       class="ai-synergy__workout-input w-full px-3 py-2.5 rounded-xl"/>
                            </div>
                            <p class="ai-synergy__workout-hint">Для зачёта: от 10 минут. Силовая — минимум 3 упражнения и 6 рабочих подходов (разминка не считается). Кардио — любая активность с длительностью.</p>
                        </div>
                        <div class="flex gap-2 pt-1">
                            <button type="button" data-action="synergy-close-workout-sheet" class="flex-1 py-3 rounded-2xl glass text-sm font-semibold">Отмена</button>
                            <button type="button" data-action="synergy-workout-sheet-save" class="flex-1 py-3 rounded-2xl bg-zinc-900 dark:bg-zinc-800 text-white font-semibold text-sm">Сохранить</button>
                        </div>
                    </div>
                </div>
            </div>
        `;
    },

    /** Sleep input drum-sheet modal for the AI Synergy flow. */
    aiSynergySleepModal({ value = '', period = '7', customStart = '', customEnd = '', todayISO = '' } = {}) {
        const sleepInputAttrs = 'type="number" min="4" max="12" step="0.5"';
        const sleepControlId = 'ai-synergy-sleep-input';
        const filters = this.aiSynergyFilters({
            period,
            customStart,
            customEnd,
            todayISO,
            note: this.aiSynergyPeriodNote(period),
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

    /** Full-screen modal for the AI Synergy report. */
    aiSynergyModal(
        result,
        { targets = {}, period = '7', customStart = '', customEnd = '', todayISO = '', readiness = null } = {},
    ) {
        const v = result?.verdict || {};
        const isEmpty = !result || !result.verdict;
        const scoreValue = v.overall_score != null && Number.isFinite(Number(v.overall_score))
            ? Number(v.overall_score)
            : null;
        const score = scoreValue != null ? scoreValue.toFixed(1) : '';
        const headline = v.headline || '';
        const analyzedAt = result?.analyzed_at || '';
        const periodDays = result?.period_days || '';
        const startDate = result?.start_date || '';
        const endDate = result?.end_date || '';
        const resultReportLevel = result?.report_level || 'full';
        const isPreliminaryResult = resultReportLevel === 'preliminary';
        const dailySummaries = Array.isArray(result?.daily_summaries) ? result.daily_summaries : [];
        const workoutSummaries = Array.isArray(result?.workout_summaries) ? result.workout_summaries : [];

        let isReanalyzeDisabled = false;
        let reanalyzeCooldownDateStr = '';
        const selectedPeriodType = period === 'custom'
            ? 'custom'
            : (Number(period) >= 30 ? 'month' : 'week');
        const samePeriod = period === 'custom'
            ? (String(result?.start_date || '').slice(0, 10) === String(customStart)
                && String(result?.end_date || '').slice(0, 10) === String(customEnd))
            : (result?.period_days != null
                ? Number(result.period_days) === Number(period)
                : result?.period_type === selectedPeriodType);
        if (readiness) {
            // Calendar-week cadence is owned by the server: report_available
            // is true for a first report, a stale report, or a preliminary ->
            // full upgrade; otherwise the next window opens next Monday.
            if (readiness.status === 'ready' && readiness.report_available === false) {
                isReanalyzeDisabled = true;
                const nextDate = readiness.next_report_at || '';
                reanalyzeCooldownDateStr = nextDate ? formatDayMonthISO(nextDate) : '';
            }
        } else if (analyzedAt && samePeriod) {
            const analyzedDate = new Date(analyzedAt);
            if (!isNaN(analyzedDate.getTime())) {
                const cooldownEnd = new Date(analyzedDate.getTime() + SYNERGY_COOLDOWN_DAYS * 24 * 60 * 60 * 1000);
                if (Date.now() < cooldownEnd.getTime()) {
                    isReanalyzeDisabled = true;
                    reanalyzeCooldownDateStr = Utils.formatDate(cooldownEnd.toISOString());
                }
            }
        }

        let periodRangeLabel = '';
        if (startDate && endDate) {
            const startFmt = Utils.formatDate(startDate);
            const endFmt = Utils.formatDate(endDate);
            periodRangeLabel = startFmt === endFmt ? startFmt : `${startFmt} — ${endFmt}`;
        } else if (periodDays) {
            periodRangeLabel = `${periodDays} дней`;
        }

        const metaParts = [];
        if (analyzedAt) metaParts.push(Utils.formatDate(analyzedAt));
        if (periodRangeLabel) metaParts.push(periodRangeLabel);
        const metaLabel = metaParts.join(' · ');

        const metrics = result?.metrics_snapshot || {};
        const roundNum = (n) => Math.round(Number(n));
        const signed = (n, unit = '') => `${n > 0 ? '+' : ''}${n}${unit ? ' ' + unit : ''}`;
        const formatScore = (value) => {
            const n = Number(value);
            return Number.isFinite(n) && n > 0 ? n.toFixed(1) : '';
        };
        const formatDayLabel = (value) => formatDayMonthISO(value) || String(value || '');

        const targetCalories = Number(targets?.calories);
        const targetProtein = Number(targets?.protein);
        const hasCalTarget = Number.isFinite(targetCalories) && targetCalories > 0;
        const hasProteinTarget = Number.isFinite(targetProtein) && targetProtein > 0;

        const metricCard = ({ label, value, unit = '', hint = '', deviation = '' }) => `
            <div class="ai-synergy-report__metric-card">
                <span class="ai-synergy-report__metric-label">${escapeHtml(label)}</span>
                <span class="ai-synergy-report__metric-value">
                    ${escapeHtml(String(value))}${unit ? `<span class="ai-synergy-report__metric-unit">${escapeHtml(unit)}</span>` : ''}
                    ${deviation ? `<span class="ai-synergy-report__metric-delta">${escapeHtml(deviation)}</span>` : ''}
                </span>
                ${hint ? `<span class="ai-synergy-report__metric-hint">${escapeHtml(hint)}</span>` : ''}
            </div>`;

        const metricCards = [];
        const calValue = Number(metrics.avg_calories);
        if (Number.isFinite(calValue)) {
            const pct = hasCalTarget ? Math.round((calValue / targetCalories) * 100) : null;
            const diff = hasCalTarget ? roundNum(calValue - targetCalories) : null;
            metricCards.push(metricCard({
                label: 'Калории',
                value: roundNum(calValue),
                unit: 'ккал/день',
                hint: hasCalTarget ? `${pct}% от цели ${roundNum(targetCalories)}` : 'среднее за день с записями',
                deviation: diff != null ? signed(diff) : '',
            }));
        }
        const proteinValue = Number(metrics.avg_protein);
        if (Number.isFinite(proteinValue)) {
            const pct = hasProteinTarget ? Math.round((proteinValue / targetProtein) * 100) : null;
            const diff = hasProteinTarget ? roundNum(proteinValue - targetProtein) : null;
            metricCards.push(metricCard({
                label: 'Белок',
                value: roundNum(proteinValue),
                unit: 'г/день',
                hint: hasProteinTarget ? `${pct}% от цели ${roundNum(targetProtein)} г` : 'среднее за день с записями',
                deviation: diff != null ? signed(diff, 'г') : '',
            }));
        }
        // Only valid workouts count in the report; older saved reports may
        // still carry just total_workouts.
        const workoutsRaw = metrics.valid_workouts ?? metrics.total_workouts;
        const workoutsValue = Number(workoutsRaw);
        const hasWorkouts = Number.isFinite(workoutsValue) && workoutsValue > 0;
        const tonnage = metrics.tonnage_trend;
        const hasTonnage = tonnage != null && String(tonnage).trim() !== '' && String(tonnage).trim() !== '—';
        metricCards.push(metricCard({
            label: 'Тренировки',
            value: hasWorkouts ? roundNum(workoutsValue) : '—',
            unit: hasWorkouts ? 'за период' : '',
            hint: hasWorkouts
                ? (hasTonnage ? `тоннаж ${tonnage}` : 'динамика тоннажа не рассчитана')
                : 'нет данных',
        }));

        const weight = result?.weight || null;
        if (weight) {
            const startKg = Number(weight.start_kg);
            const endKg = Number(weight.end_kg);
            const trend = weight.trend_kg_week;
            const hasStart = weight.start_kg != null && Number.isFinite(startKg);
            const hasEnd = weight.end_kg != null && Number.isFinite(endKg);
            const rangeLabel = hasStart && hasEnd
                ? `${startKg.toFixed(1)} → ${endKg.toFixed(1)}`
                : hasStart ? `${startKg.toFixed(1)} → —`
                : hasEnd ? `— → ${endKg.toFixed(1)}` : '—';
            let trendLabel = '—';
            if (trend != null && Number.isFinite(Number(trend))) {
                const t = Number(trend);
                trendLabel = `${t > 0 ? '+' : ''}${t.toFixed(1)} кг/нед`;
            } else if (weight.qualitative_trend) {
                const q = { down: 'снижение', same: 'стабильно', up: 'рост' }[weight.qualitative_trend] || '—';
                trendLabel = q;
            } else if ((weight.points || 0) < 2) {
                trendLabel = 'по записям';
            }
            const deltaLabel = hasStart && hasEnd ? signed(roundNum((endKg - startKg) * 10) / 10, 'кг') : '';
            metricCards.push(metricCard({
                label: 'Вес',
                value: rangeLabel,
                unit: 'кг',
                hint: trendLabel,
                deviation: deltaLabel,
            }));
        }
        const metricsHtml = metricCards.length
            ? `<section class="ai-synergy-report__metrics">${metricCards.join('')}</section>`
            : '';

        const sourceCounts = [];
        if (dailySummaries.length) sourceCounts.push(`${dailySummaries.length} дн. итогов`);
        if (workoutSummaries.length) sourceCounts.push(`${workoutSummaries.length} разборов тренировок`);
        const heroChips = [];
        if (periodRangeLabel) heroChips.push(`<span class="ai-synergy-report__chip">${escapeHtml(periodRangeLabel)}</span>`);
        if (isPreliminaryResult) heroChips.push('<span class="ai-synergy-report__chip ai-synergy-report__chip--warn">Мало данных</span>');
        if (sourceCounts.length) heroChips.push(`<span class="ai-synergy-report__chip">${escapeHtml(sourceCounts.join(' · '))}</span>`);

        const heroHtml = `
            <section class="ai-synergy-report__hero">
                ${score ? `<div class="ai-synergy-report__score" aria-label="Оценка синергии ${escapeHtml(score)} из 10">
                    <span class="ai-synergy-report__score-value">${escapeHtml(score)}</span>
                    <span class="ai-synergy-report__score-max">/10</span>
                    <span class="ai-synergy-report__score-label">синергия</span>
                </div>` : ''}
                <div class="ai-synergy-report__hero-body">
                    <span class="ai-synergy-report__eyebrow">${isPreliminaryResult ? 'Предварительный отчёт' : 'Отчёт за период'}</span>
                    <p class="ai-synergy-report__headline">${escapeHtml(headline || '—')}</p>
                    ${heroChips.length ? `<div class="ai-synergy-report__chips">${heroChips.join('')}</div>` : ''}
                </div>
            </section>`;

        const renderSourceCard = (item, kind) => {
            const isWorkout = kind === 'workout';
            const itemScore = formatScore(item.overall_score);
            const dateLabel = formatDayLabel(item.date);
            const headLabel = isWorkout
                ? [dateLabel, item.name].filter(Boolean).join(' · ')
                : dateLabel;
            const tags = [];
            if (!isWorkout) {
                if (Array.isArray(item.strengths) && item.strengths.length) {
                    tags.push(`<span class="ai-synergy-source-card__tag ai-synergy-source-card__tag--good">${escapeHtml(item.strengths[0])}</span>`);
                }
                if (Array.isArray(item.attention) && item.attention.length) {
                    tags.push(`<span class="ai-synergy-source-card__tag ai-synergy-source-card__tag--warn">${escapeHtml(item.attention[0])}</span>`);
                }
            } else {
                if (Array.isArray(item.highlights) && item.highlights.length) {
                    tags.push(`<span class="ai-synergy-source-card__tag ai-synergy-source-card__tag--good">${escapeHtml(item.highlights[0])}</span>`);
                }
                if (Array.isArray(item.next_workout_focus) && item.next_workout_focus.length) {
                    tags.push(`<span class="ai-synergy-source-card__tag ai-synergy-source-card__tag--warn">${escapeHtml(item.next_workout_focus[0])}</span>`);
                }
            }
            const meta = isWorkout && item.duration_min
                ? `<span class="ai-synergy-source-card__meta">${escapeHtml(String(Math.round(Number(item.duration_min))))} мин</span>`
                : '';
            return `
                <article class="ai-synergy-source-card${isWorkout ? ' ai-synergy-source-card--workout' : ''}">
                    <div class="ai-synergy-source-card__head">
                        <span class="ai-synergy-source-card__date">${escapeHtml(headLabel)}</span>
                        ${itemScore ? `<span class="ai-synergy-source-card__score">${escapeHtml(itemScore)}</span>` : ''}
                    </div>
                    ${item.summary ? `<p class="ai-synergy-source-card__text">${escapeHtml(item.summary)}</p>` : ''}
                    ${(meta || tags.length) ? `<div class="ai-synergy-source-card__tags">${meta}${tags.join('')}</div>` : ''}
                </article>`;
        };

        const sourceGroupHtml = (title, items, kind) => {
            if (!items.length) return '';
            return `
                <div class="ai-synergy-report__source-group">
                    <div class="ai-synergy-report__source-title">${escapeHtml(title)} <span>${items.length}</span></div>
                    <div class="ai-synergy-report__source-scroll">${items.map((item) => renderSourceCard(item, kind)).join('')}</div>
                </div>`;
        };

        const sourcesHtml = (dailySummaries.length || workoutSummaries.length) ? `
            <section class="ai-synergy-report__section ai-synergy-report__sources">
                <div class="ai-synergy-report__section-title">Основа отчёта</div>
                ${sourceGroupHtml('Дневные итоги', dailySummaries, 'daily')}
                ${sourceGroupHtml('Разборы тренировок', workoutSummaries, 'workout')}
            </section>` : '';

        const renderFindingCards = (list) => {
            if (!list || list.length === 0) return '';
            return `<div class="ai-synergy-report__findings">${list.map((item) => {
                const isObject = typeof item === 'object' && item !== null;
                const text = isObject ? item.text : item;
                const tone = isObject ? (item.tone || 'warning') : 'warning';
                const safeTone = ['success', 'warning', 'risk'].includes(tone) ? tone : 'warning';
                return `<div class="ai-synergy-report__finding ai-synergy-report__finding--${safeTone}">
                    <span class="ai-synergy-report__finding-dot" aria-hidden="true"></span>
                    <p>${escapeHtml(String(text ?? ''))}</p>
                </div>`;
            }).join('')}</div>`;
        };

        const keyFindingsHtml = renderFindingCards(v.key_findings);
        const growthHtml = renderFindingCards(v.growth_points);
        const riskHtml = renderFindingCards(v.risk_factors);
        const recommendationsHtml = (v.nutrition_adjustment || v.workout_adjustment) ? `
            <section class="ai-synergy-report__section">
                <div class="ai-synergy-report__section-title">Рекомендации</div>
                <div class="ai-synergy-report__recommendations">
                    ${v.nutrition_adjustment ? `<div class="ai-synergy-report__rec"><span class="ai-synergy-report__rec-label">Питание</span><p>${escapeHtml(String(v.nutrition_adjustment))}</p></div>` : ''}
                    ${v.workout_adjustment ? `<div class="ai-synergy-report__rec"><span class="ai-synergy-report__rec-label">Тренировки</span><p>${escapeHtml(String(v.workout_adjustment))}</p></div>` : ''}
                </div>
            </section>` : '';

        const analysisHtml = `
            <div class="ai-synergy-report__analysis">
                ${keyFindingsHtml ? `<section class="ai-synergy-report__section"><div class="ai-synergy-report__section-title">Ключевые выводы</div>${keyFindingsHtml}</section>` : ''}
                ${(growthHtml || riskHtml) ? `<div class="ai-synergy-report__two-col">
                    ${growthHtml ? `<section class="ai-synergy-report__section"><div class="ai-synergy-report__section-title">Точки роста</div>${growthHtml}</section>` : ''}
                    ${riskHtml ? `<section class="ai-synergy-report__section"><div class="ai-synergy-report__section-title">Факторы риска</div>${riskHtml}</section>` : ''}
                </div>` : ''}
                ${recommendationsHtml}
            </div>`;

        const dq = result?.data_quality || {};
        const qualityFlags = [];
        if (dq.unlogged_workouts) qualityFlags.push('Тренировки отмечались как незаписанные — объём не оценён');
        if (dq.unlogged_meals) qualityFlags.push('Приёмы пищи отмечались как незаписанные — рацион оценён по записям');
        if (dq.duplicate_workouts) qualityFlags.push('Обнаружены дубли тренировок — они не учитывались');
        if (dq.nutrition_coverage != null && Number(dq.nutrition_coverage) < 0.7) qualityFlags.push('Покрытие питания ниже 70% — выводы по записям');
        if (dq.weight_intake_mismatch) qualityFlags.push('Расчётный баланс калорий расходится с динамикой веса');
        const qualityHtml = qualityFlags.length
            ? `<details class="ai-synergy-report__quality">
                   <summary>Качество данных <span>${qualityFlags.length}</span></summary>
                   <ul class="ai-synergy__quality-list">${qualityFlags.map((line) => `<li>${escapeHtml(line)}</li>`).join('')}</ul>
               </details>`
            : '';

        const readinessStatus = readiness?.status;
        const confidenceHtml = confidenceBadgeHtml(result?.confidence ?? result?.readiness);

        let footerPrimary;
        if (isEmpty) {
            if (readinessStatus === 'ready') {
                footerPrimary = `<button type="button" class="ai-synergy-modal__footer-btn ai-synergy-modal__footer-btn--primary" data-action="reanalyze-ai-synergy">Запустить анализ</button>`;
            } else {
                footerPrimary = `<button type="button" class="ai-synergy-modal__footer-btn ai-synergy-modal__footer-btn--primary" data-action="synergy-open-checklist">Дозаполнить данные</button>`;
            }
        } else if (readinessStatus !== 'ready') {
            footerPrimary = `<button type="button" class="ai-synergy-modal__footer-btn ai-synergy-modal__footer-btn--primary" data-action="synergy-open-checklist">Дозаполнить данные</button>`;
        } else if (isReanalyzeDisabled) {
            const cooldownLabel = reanalyzeCooldownDateStr
                ? `Следующий отчёт — ${reanalyzeCooldownDateStr}`
                : 'Следующий отчёт — понедельник';
            footerPrimary = `<button type="button" class="ai-synergy-modal__footer-btn ai-synergy-modal__footer-btn--primary ai-synergy-modal__footer-btn--disabled" disabled>
                                 <span>${escapeHtml(cooldownLabel)}</span>
                              </button>`;
        } else {
            const reanalyzeLabel = readiness?.upgrade_available
                ? 'Обновить до полного'
                : 'Пересчитать';
            footerPrimary = `<button type="button" class="ai-synergy-modal__footer-btn ai-synergy-modal__footer-btn--primary" data-action="reanalyze-ai-synergy">${reanalyzeLabel}</button>`;
        }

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
                        <div class="flex items-center gap-1.5 flex-wrap justify-end">
                            ${isPreliminaryResult ? '<span class="ai-synergy__confidence ai-synergy__confidence--medium">Предварительный</span>' : ''}
                            ${score
                                 ? `<span class="ai-synergy-modal__score inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold tabular-nums bg-purple-500/10 dark:bg-purple-500/20 border border-purple-500/30 text-purple-600 dark:text-purple-300 font-medium"><span class="opacity-60">ИИ</span> ${escapeHtml(score)}<span class="opacity-60">/10</span></span>`
                                : ''}
                            ${confidenceHtml}
                        </div>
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
                            note: this.aiSynergyPeriodNote(period),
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
                            : `<div class="ai-synergy-report">
                                   ${heroHtml}
                                   ${isPreliminaryResult ? '<div class="ai-synergy-modal__preliminary-note">Предварительный отчёт: за неделю набралось мало дней с питанием, поэтому выводы осторожные и оценка ограничена.</div>' : ''}
                                   ${metricsHtml}
                                   ${sourcesHtml}
                                   ${analysisHtml}
                                   ${qualityHtml}
                               </div>`}
                    </div>

                    <div class="ai-synergy-modal__footer">
                        <button type="button" class="ai-synergy-modal__footer-btn ai-synergy-modal__footer-btn--secondary" data-action="close-ai-synergy-modal">
                            Закрыть
                        </button>
                        ${footerPrimary}
                    </div>
                </div>
            </div>
        `;
    },
};
