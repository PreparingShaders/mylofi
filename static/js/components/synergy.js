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
        const pct = required > 0 ? Math.max(0, Math.min(100, Math.round((current / required) * 100))) : (block.valid ? 100 : 0);
        return `
            <div class="ai-synergy__readiness-row">
                <span class="ai-synergy__readiness-label">${escapeHtml(block.label || '')}</span>
                <div class="ai-synergy__bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}" aria-label="${escapeHtml(block.label || '')}">
                    <div class="ai-synergy__bar-fill" style="width:${pct}%"></div>
                </div>
                <span class="ai-synergy__readiness-count tabular-nums">${current}/${required}${block.unit ? ` ${escapeHtml(block.unit)}` : ''}</span>
            </div>`;
    }).join('');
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
    /**
     * Shared time-range filter block: 7/14/30/custom period chips plus custom
     * dates and cooldown note.
     */
    aiSynergyFilters({ period = '7', customStart = '', customEnd = '', todayISO = '', note = '' } = {}) {
        const periodOptions = [
            { value: '7', label: '7 дней' },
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
    } = {}) {
        const status = readiness?.status;
        const reportState = readiness?.report_state || 'none';

        let headerBadge = '';
        const scoreNum = hasResult && result ? result.verdict?.overall_score : null;
        const score = Number(scoreNum);
        if (scoreNum != null && Number.isFinite(score) && score > 0) {
            headerBadge = `<span class="daily-summary__score ai-shimmer ai-shimmer--text inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold tabular-nums bg-purple-500/10 dark:bg-purple-500/20 border border-purple-500/30 text-purple-600 dark:text-purple-300 font-medium"><span class="opacity-60">ИИ</span> ${score.toFixed(1)}<span class="opacity-60">/10</span></span>`;
        } else if (readiness) {
            const label = status === 'locked'
                ? `${readiness.readiness}% готово`
                : status === 'ready'
                ? `${readiness.confidence ?? 0}% уверенность`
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
                    <p class="text-sm font-medium text-surface-700 dark:text-zinc-200 leading-snug">${escapeHtml(readiness.hint || 'Пауза активна')}</p>
                </div>`;
                footer = `
                    <div class="flex flex-col gap-2">
                        <button type="button" data-action="synergy-resume-pause" class="ai-synergy__action w-full py-2.5 rounded-2xl bg-gradient-to-r from-purple-600 to-indigo-600 text-white font-semibold text-sm btn-press">Вернуться</button>
                        ${reportState !== 'none' ? '<button type="button" data-action="synergy-past-report" class="text-xs text-surface-500 dark:text-surface-400 underline">Посмотреть прошлый отчёт</button>' : ''}
                    </div>`;
            } else if (status === 'insufficient_activity') {
                body = `<div class="ai-synergy__readiness">
                    <p class="text-sm font-medium text-surface-700 dark:text-zinc-200">Нет данных за период</p>
                    <p class="text-xs text-surface-500 dark:text-surface-400 mt-1">Начни с одного приёма пищи и одного взвешивания.</p>
                </div>`;
                footer = `
                    <div class="flex flex-col gap-2">
                        <button type="button" data-action="synergy-open-checklist" class="ai-synergy__action w-full py-2.5 rounded-2xl bg-gradient-to-r from-purple-600 to-indigo-600 text-white font-semibold text-sm btn-press">Начать вести дневник</button>
                        ${reportState !== 'none' ? '<button type="button" data-action="synergy-past-report" class="text-xs text-surface-500 dark:text-surface-400 underline">Посмотреть прошлый отчёт</button>' : ''}
                    </div>`;
            } else if (status === 'ready') {
                if (reportState === 'stale') {
                    body = `<div class="ai-synergy__readiness">
                        <p class="text-sm font-medium text-surface-700 dark:text-zinc-200">Отчёт за прошлый период</p>
                        <p class="text-xs text-surface-500 dark:text-surface-400 mt-1">Данных достаточно — можно обновить анализ.</p>
                    </div>`;
                    footer = `<button type="button" data-action="launch-ai-synergy" class="ai-synergy__action w-full py-2.5 rounded-2xl bg-gradient-to-r from-purple-600 to-indigo-600 text-white font-semibold text-sm btn-press">Обновить отчёт</button>`;
                } else if (hasResult && result) {
                    const headline = result.verdict?.headline || '';
                    const analyzedAt = result.analyzed_at || '';
                    const dateLabel = analyzedAt ? Utils.formatDate(analyzedAt) : '';
                    body = `<div class="ai-synergy__readiness">
                        <p class="text-sm font-medium text-surface-700 dark:text-zinc-200 leading-snug">${escapeHtml(headline || 'Данных достаточно')}</p>
                        ${dateLabel ? `<p class="text-[10px] text-surface-400 dark:text-surface-500 mt-1">Анализ: ${escapeHtml(dateLabel)}</p>` : ''}
                    </div>`;
                    footer = `<button type="button" data-action="open-ai-synergy-modal" class="ai-synergy__action w-full py-2.5 rounded-2xl bg-gradient-to-r from-purple-600 to-indigo-600 text-white font-semibold text-sm btn-press">Посмотреть отчёт</button>`;
                } else {
                    body = `<div class="ai-synergy__readiness">
                        <p class="text-sm font-medium text-surface-700 dark:text-zinc-200">Данных достаточно</p>
                        <p class="text-xs text-surface-500 dark:text-surface-400 mt-1">Можно запускать полный анализ.</p>
                    </div>`;
                    footer = `<button type="button" data-action="launch-ai-synergy" class="ai-synergy__action w-full py-2.5 rounded-2xl bg-gradient-to-r from-purple-600 to-indigo-600 text-white font-semibold text-sm btn-press">Запустить анализ</button>`;
                }
            } else {
                const progress = progressRowsHtml(readiness.blocks || []);
                const firstInvalid = (readiness.blocks || []).find((block) => !block.valid && block.required > 0);
                const ctaLabel = firstInvalid ? `Дозаполнить: ${String(firstInvalid.label || '').toLowerCase()}` : 'Дозаполнить';
                const hint = readiness.hint || '';
                body = `<div class="ai-synergy__readiness">
                    ${progress || `<p class="text-sm text-surface-600 dark:text-zinc-300">${escapeHtml(hint)}</p>`}
                    ${progress && hint ? `<p class="ai-synergy__hint text-[11px] text-surface-500 dark:text-surface-400 mt-2">${escapeHtml(hint)}</p>` : ''}
                </div>`;
                footer = `<button type="button" data-action="synergy-open-checklist" class="ai-synergy__action w-full py-2.5 rounded-2xl bg-gradient-to-r from-purple-600 to-indigo-600 text-white font-semibold text-sm btn-press flex items-center justify-center gap-2">
                    <span>${escapeHtml(ctaLabel)}</span>
                    <span class="ai-synergy__period-tag opacity-70">${escapeHtml(period === 'custom' ? 'кастом' : `${period} дн.`)}</span>
                </button>`;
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
        const itemsHtml = items.map((item) => {
            const action = checklistActionAttr(item.action);
            return `<button type="button" data-action="${action}" class="ai-synergy__checklist-item">${escapeHtml(item.label || '')}</button>`;
        }).join('');
        const paused = readiness.status === 'paused';
        const fieldClass = 'ai-synergy__date-input block w-full min-w-0 max-w-full px-3 py-2.5 rounded-xl bg-zinc-100 dark:bg-zinc-800/80 border border-zinc-200 dark:border-white/10 text-zinc-900 dark:text-zinc-100 text-sm text-center focus:border-lime-500 focus:outline-none';
        const labelClass = 'block text-[11px] uppercase tracking-wider text-zinc-500 dark:text-zinc-400 font-semibold mb-1.5';
        const filters = this.aiSynergyFilters({
            period,
            customStart,
            customEnd,
            todayISO,
            note: 'Отчёт за выбранный период обновляется раз в 7 дней',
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
                        ${progress ? `<div class="ai-synergy__readiness">${progress}</div>` : ''}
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

    /** Exact weight entry fallback sheet. */
    synergyWeightSheet({ value = '', measuredOn = '' } = {}) {
        const safeValue = value === '' || value == null ? '' : String(value);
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
                            <input type="date" data-synergy-weight-date value="${escapeHtml(measuredOn)}" max="${escapeHtml(measuredOn)}" class="ai-synergy__date-input block w-full min-w-0 max-w-full px-3 py-2.5 rounded-xl bg-zinc-100 dark:bg-zinc-800/80 border border-zinc-200 dark:border-white/10 text-zinc-900 dark:text-zinc-100 text-sm text-center focus:border-lime-500 focus:outline-none"/>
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

    /** Sleep input drum-sheet modal for the AI Synergy flow. */
    aiSynergySleepModal({ value = '', period = '7', customStart = '', customEnd = '', todayISO = '' } = {}) {
        const sleepInputAttrs = 'type="number" min="4" max="12" step="0.5"';
        const sleepControlId = 'ai-synergy-sleep-input';
        const filters = this.aiSynergyFilters({
            period,
            customStart,
            customEnd,
            todayISO,
            note: 'Отчёт за выбранный период обновляется раз в 7 дней',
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
        const score = v.overall_score != null ? `${v.overall_score}` : '';
        const headline = v.headline || '';
        const analyzedAt = result?.analyzed_at || '';
        const periodDays = result?.period_days || '';
        const startDate = result?.start_date || '';
        const endDate = result?.end_date || '';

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

        const calValue = Number(metrics.avg_calories);
        let calCell;
        if (Number.isFinite(calValue)) {
            const pct = hasCalTarget ? Math.round((calValue / targetCalories) * 100) : null;
            const diff = hasCalTarget ? roundNum(calValue - targetCalories) : null;
            const hint = hasCalTarget
                ? `${pct}% от цели · цель ${roundNum(targetCalories)}`
                : 'среднее за день с записями';
            calCell = renderMetric('Ккал', roundNum(calValue), hint, diff != null ? signed(diff) : '');
        } else {
            calCell = renderMetric('Ккал', null, 'нет данных');
        }

        const proteinValue = Number(metrics.avg_protein);
        let proteinCell;
        if (Number.isFinite(proteinValue)) {
            const pct = hasProteinTarget ? Math.round((proteinValue / targetProtein) * 100) : null;
            const diff = hasProteinTarget ? roundNum(proteinValue - targetProtein) : null;
            const hint = hasProteinTarget
                ? `${pct}% от цели · цель ${roundNum(targetProtein)} г`
                : 'среднее за день с записями';
            proteinCell = renderMetric('Белок', `${roundNum(proteinValue)} г`, hint, diff != null ? signed(diff, 'г') : '');
        } else {
            proteinCell = renderMetric('Белок', null, 'нет данных');
        }

        const workoutsValue = Number(metrics.total_workouts);
        const hasWorkouts = Number.isFinite(workoutsValue) && workoutsValue > 0;
        const workoutsCell = hasWorkouts
            ? renderMetric('Тренировки', roundNum(workoutsValue), 'за период')
            : renderMetric('Тренировки', null, 'нет данных');

        const tonnage = metrics.tonnage_trend;
        const hasTonnage = tonnage != null && String(tonnage).trim() !== '' && String(tonnage).trim() !== '—';
        const tonnageCell = renderMetric(
            'Тоннаж',
            hasTonnage ? String(tonnage) : '—',
            hasTonnage ? 'динамика' : 'недостаточно данных',
        );

        // Weight row from result.weight, never from the LLM verdict.
        const weight = result?.weight || null;
        let weightRowHtml = '';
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
            const deltaLabel = hasStart && hasEnd ? `${signed(roundNum((endKg - startKg) * 10) / 10, 'кг')}` : '';
            weightRowHtml = `
                <div class="ai-synergy-modal__summary-row ai-synergy-modal__summary-row--weight">
                    <span class="ai-synergy-modal__summary-caption">Вес</span>
                    <div class="ai-synergy-modal__summary-metrics">
                        ${renderMetric('Вес', rangeLabel, trendLabel, deltaLabel)}
                    </div>
                </div>`;
        }

        const summaryHtml = hasMetrics || weightRowHtml ? `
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
                ${weightRowHtml}
            </div>
        ` : '';

        const dq = result?.data_quality || {};
        const qualityFlags = [];
        if (dq.unlogged_workouts) qualityFlags.push('Тренировки отмечались как незаписанные — объём не оценён');
        if (dq.unlogged_meals) qualityFlags.push('Приёмы пищи отмечались как незаписанные — рацион оценён по записям');
        if (dq.duplicate_workouts) qualityFlags.push('Обнаружены дубли тренировок — они не учитывались');
        if (dq.nutrition_coverage != null && Number(dq.nutrition_coverage) < 0.7) qualityFlags.push('Покрытие питания ниже 70% — выводы по записям');
        if (dq.weight_intake_mismatch) qualityFlags.push('Расчётный баланс калорий расходится с динамикой веса');
        const qualityHtml = qualityFlags.length
            ? `<div class="ai-synergy-modal__block">
                   <div class="ai-synergy-modal__analysis-section">
                       <div class="ai-synergy-modal__section-title"><span>Качество данных</span></div>
                       <ul class="ai-synergy__quality-list">${qualityFlags.map((line) => `<li>${escapeHtml(line)}</li>`).join('')}</ul>
                   </div>
               </div>`
            : '';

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
            footerPrimary = `<button type="button" class="ai-synergy-modal__footer-btn ai-synergy-modal__footer-btn--primary ai-synergy-modal__footer-btn--disabled" disabled>
                                 <span>Доступно после ${reanalyzeCooldownDateStr}</span>
                              </button>`;
        } else {
            footerPrimary = `<button type="button" class="ai-synergy-modal__footer-btn ai-synergy-modal__footer-btn--primary" data-action="reanalyze-ai-synergy">Пересчитать</button>`;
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
                        <div class="flex items-center gap-1.5">
                            ${score
                                 ? `<span class="ai-synergy-modal__score inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold tabular-nums bg-purple-500/10 dark:bg-purple-500/20 border border-purple-500/30 text-purple-600 dark:text-purple-300 font-medium"><span class="opacity-60">ИИ</span> ${score}<span class="opacity-60">/10</span></span>`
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
                            note: 'Отчёт за выбранный период обновляется раз в 7 дней',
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
                            : `${summaryHtml ? `<div class="ai-synergy-modal__block">${summaryHtml}</div>` : ''}
                               ${qualityHtml}
                               <div class="ai-synergy-modal__block">${analysisHtml}</div>`}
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
