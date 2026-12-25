/**
 * Progress blocks used by the workouts home and the two progress sub-screens
 * (personal records and per-exercise progress).
 *
 * The screens are read-only: they render what the existing endpoints already
 * aggregate. Period state is shared through `progressPeriod`.
 */
import { API } from '../api.js';
import { Components } from '../components.js';
import { Utils } from '../utils.js';

const PERIOD_LABELS = { week: 'Неделя', month: 'Месяц', all: 'Всё время' };
const PERIOD_TITLES = { week: 'Тоннаж за 7 дней', month: 'Тоннаж за 30 дней', all: 'Тоннаж за всё время' };
const PERIOD_WINDOW_LABELS = { week: '7 дней', month: '30 дней', all: 'всё время' };
const PERIOD_PREVIOUS_LABELS = { week: 'к предыдущим 7 дням', month: 'к предыдущим 30 дням', all: '' };

export const progressMethods = {
    progressPeriod: 'week',
    summaryCompareMode: 'groups',
    _progressData: null,

    renderPeriodTabs(active) {
        return `
            <div class="workout-period-tabs" role="tablist" aria-label="Период">
                ${['week', 'month', 'all'].map(key => `
                    <button type="button" role="tab" data-progress-period="${key}"
                            class="workout-period-tab ${key === active ? 'is-active' : ''}"
                            aria-selected="${key === active}">${PERIOD_LABELS[key]}</button>
                `).join('')}
            </div>
        `;
    },

    renderProgressKpis(summary, tonnage, period, { hasFilters = false } = {}) {
        // Without filters the history stats count every completed session
        // (cardio-only included); once filters narrow the summary, the tonnage
        // payload is the single filtered source for all four cards.
        const filtered = hasFilters && tonnage;
        const workouts = Number(filtered
            ? (tonnage.workouts_count || 0)
            : (summary?.total_workouts || tonnage?.workouts_count || 0));
        const total = Number(filtered
            ? (tonnage.total_tonnage_kg || 0)
            : (summary?.total_tonnage_kg || tonnage?.total_tonnage_kg || 0));
        const duration = Number(filtered
            ? (tonnage.duration_seconds || 0)
            : (summary?.total_duration_seconds || 0));
        const average = Number(filtered
            ? (tonnage.avg_duration_seconds || 0)
            : (summary?.avg_duration_seconds || 0));
        const formatDuration = (seconds) => (Number(seconds) > 0 ? Utils.formatDurationHuman(seconds) : '—');
        return `
            <div class="workouts-summary__kpis">
                <div class="workout-kpi-card">
                    <div class="workout-kpi-card__value">${workouts}</div>
                    <div class="workout-kpi-card__label">${Utils.pluralize(workouts, 'тренировка', 'тренировки', 'тренировок')}</div>
                </div>
                <div class="workout-kpi-card">
                    <div class="workout-kpi-card__value">${Utils.formatTonnage(total, { forceTons: total >= 1000 })}</div>
                    <div class="workout-kpi-card__label">тоннаж</div>
                </div>
                <div class="workout-kpi-card">
                    <div class="workout-kpi-card__value">${formatDuration(duration)}</div>
                    <div class="workout-kpi-card__label">общее время</div>
                </div>
                <div class="workout-kpi-card">
                    <div class="workout-kpi-card__value">${formatDuration(average)}</div>
                    <div class="workout-kpi-card__label">в среднем</div>
                </div>
            </div>
        `;
    },

    renderProgressChart(tonnage, period, { hasFilters = false } = {}) {
        const total = Number(tonnage?.total_tonnage_kg || 0);
        const delta = tonnage?.delta_percent;
        const previous = Number(tonnage?.previous_total_tonnage_kg || 0);
        const hasSeries = (tonnage?.series || []).some(point => Number(point.tonnage_kg) > 0);
        const periodLabel = PERIOD_WINDOW_LABELS[period] || PERIOD_WINDOW_LABELS.week;
        const hasDelta = total > 0 && delta !== null && delta !== undefined;
        return `
            <section class="glass workouts-chart-card" aria-labelledby="progress-chart-title">
                <div class="flex items-start justify-between gap-3">
                    <div>
                        <h3 id="progress-chart-title" class="workouts-chart-card__title">${PERIOD_TITLES[period] || PERIOD_TITLES.week}</h3>
                        <p class="workouts-chart-card__total">${Utils.formatTonnage(total)}</p>
                    </div>
                    ${!hasDelta
                        ? '<span class="text-[11px] text-surface-400">Нет сравнения</span>'
                        : `<span class="workouts-chart-card__delta ${delta >= 0 ? 'is-up' : 'is-down'}">${delta >= 0 ? '+' : ''}${delta}%</span>`}
                </div>
                <div class="mt-3">
                    ${Components.tonnageLineChart(tonnage?.series || [], { emptyText: 'Нет данных за период' })}
                </div>
                ${hasSeries && previous > 0 ? `
                    <p class="mt-2 text-[11px] text-surface-500 dark:text-surface-400">
                        Предыдущие ${periodLabel}: ${Utils.formatTonnage(previous)}
                    </p>
                ` : ''}
                ${hasFilters ? `
                    <p class="mt-1.5 text-[10px] text-surface-400">Показан тоннаж только по выбранным фильтрам</p>
                ` : ''}
            </section>
        `;
    },

    renderProgressRecords(records, { limit = 3, showAll = true } = {}) {
        const list = Array.isArray(records) ? records : [];
        const visible = limit ? list.slice(0, limit) : list;
        return `
            <section id="workouts-records" class="workouts-section workouts-subsection" aria-labelledby="progress-records-title">
                <div class="workouts-section__head">
                    <h2 id="progress-records-title" class="workouts-section__title">Личные рекорды</h2>
                    ${showAll && list.length > limit
                        ? '<button type="button" data-progress-all-records class="workouts-link-btn">Все →</button>'
                        : ''}
                </div>
                ${list.length === 0
                    ? '<div class="glass rounded-2xl px-3 py-3 text-xs text-surface-500 dark:text-surface-400">Рекорды появятся после тренировок с весами.</div>'
                    : `<div class="glass divide-y divide-surface-200/70 overflow-hidden rounded-2xl dark:divide-white/10">
                        ${visible.map(record => `
                            <div class="flex items-center justify-between gap-3 px-3 py-2.5">
                                <div class="min-w-0 flex-1">
                                    <p class="truncate text-sm font-semibold">${this.escapeHtml(record.name)}</p>
                                    <p class="text-[11px] text-surface-500 dark:text-surface-400">${record.weight_kg} кг × ${record.reps}${record.date ? ` · ${Utils.formatRelativeDate(record.date)}` : ''}</p>
                                </div>
                                <div class="flex-shrink-0 text-right">
                                    <p class="text-sm font-bold text-lime-600 dark:text-lime-400 tabular-nums">≈${Math.round(record.e1rm)} кг</p>
                                    <p class="text-[10px] text-surface-400">на 1 повтор</p>
                                </div>
                            </div>
                        `).join('')}
                    </div>`}
            </section>
        `;
    },

    renderSummarySection({
        summary = null,
        tonnage = null,
        period = 'week',
        freshRecord = null,
        loading = false,
        filters = [],
    } = {}) {
        const e = (value) => this.escapeHtml(value == null ? '' : String(value));
        const filterCount = Array.isArray(filters) ? filters.length : 0;
        const filtered = filterCount > 0 && !!tonnage;
        const periodLabel = PERIOD_LABELS[period] || PERIOD_LABELS.week;
        const periodPhrase = period === 'week' ? 'за 7 дней' : period === 'month' ? 'за 30 дней' : 'за всё время';
        const fmtNumber = (value) => {
            const number = Number(value || 0);
            if (!Number.isFinite(number)) return '0';
            return (Math.round(number * 10) / 10).toLocaleString('ru-RU', { maximumFractionDigits: 1 });
        };
        const fmtClock = (seconds) => {
            const total = Math.max(0, Math.round(Number(seconds) || 0));
            const h = Math.floor(total / 3600);
            const m = Math.floor((total % 3600) / 60);
            const s = total % 60;
            return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
        };
        const fmtKm = (meters) => {
            const km = (Number(meters) || 0) / 1000;
            return km > 0 ? `${Number(km.toFixed(2))} км` : '';
        };

        const workouts = Number(summary?.total_workouts ?? tonnage?.workouts_count ?? 0);
        const totalTonnage = Number(summary?.total_tonnage_kg ?? tonnage?.total_tonnage_kg ?? 0);
        const completedSets = Number(summary?.completed_sets ?? tonnage?.sets_count ?? 0);
        const totalSets = Number(summary?.total_sets ?? completedSets);
        const totalDuration = Number(summary?.total_duration_seconds ?? tonnage?.duration_seconds ?? 0);
        const avgDuration = Number(summary?.avg_duration_seconds ?? tonnage?.avg_duration_seconds ?? 0);
        const activeDays = Number(summary?.active_days ?? 0);
        const cardioSeconds = Number(summary?.total_cardio_seconds ?? 0);
        const cardioMeters = Number(summary?.total_distance_m ?? 0);
        const bestSet = summary?.best_set && Number(summary.best_set.weight_kg) > 0 ? summary.best_set : null;
        const summaryActivity = Array.isArray(summary?.activity) ? summary.activity : [];
        const hasActivity = summaryActivity.some(item => Number(item?.sets) > 0 || Number(item?.workouts) > 0)
            || (tonnage?.series || []).some(item => Number(item?.sets_count) > 0 || Number(item?.workouts) > 0);
        const hasData = workouts > 0 || totalTonnage > 0 || completedSets > 0 || !!bestSet || hasActivity;
        const emptyText = filterCount > 0
            ? 'По выбранным фильтрам ничего не найдено.'
            : 'За этот период пока нет тренировок.';

        // Active filters scope the volume/activity figures; the personal-best
        // lift is always the period's overall achievement.
        const display = filtered
            ? {
                workouts: Number(tonnage?.workouts_count) || 0,
                sets: Number(tonnage?.sets_count) || 0,
                duration: Number(tonnage?.duration_seconds) || 0,
                avgDuration: Number(tonnage?.avg_duration_seconds) || 0,
                tonnage: Number(tonnage?.total_tonnage_kg) || 0,
            }
            : {
                workouts,
                sets: completedSets,
                duration: totalDuration,
                avgDuration,
                tonnage: totalTonnage,
            };

        const filterButton = `
            <button type="button" data-summary-filters-open
                    class="workouts-filter-btn ${filterCount ? 'is-active' : ''}"
                    aria-label="Фильтры статистики" title="Фильтры статистики">
                <svg class="h-3.5 w-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                    <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M3 4a1 1 0 011-1h16a1 1 0 011 1v2.586a1 1 0 01-.293.707l-6.414 6.414a1 1 0 00-.293.707V17l-4 2v-5.586a1 1 0 00-.293-.707L3.293 7.293A1 1 0 013 6.586V4z"/>
                </svg>
                ${filterCount ? `<span class="workouts-filter-btn__count">${filterCount}</span>` : ''}
            </button>
        `;

        const sectionHead = `
            <div class="workouts-section__head stats-head">
                <h2 id="workouts-summary-title" class="workouts-section__title">Статистика</h2>
                <div class="workouts-summary__head-actions">${filterButton}</div>
            </div>
            <span id="workouts-progress" class="workouts-anchor" aria-hidden="true"></span>
        `;

        const filterChips = filterCount ? `
            <div class="workouts-summary__filters stats-filters">
                ${filters.map(chip => `
                    <button type="button" class="workouts-filter-chip" data-summary-filter-remove="${e(chip.key)}">
                        ${e(chip.label)} <span aria-hidden="true">✕</span>
                    </button>
                `).join('')}
                <button type="button" class="workouts-filter-clear" data-summary-filter-clear>Сбросить</button>
            </div>
        ` : '';

        if (loading) {
            return `
                <section id="workouts-summary" class="workouts-section workouts-section--summary stats-section" aria-labelledby="workouts-summary-title">
                    ${sectionHead}
                    <div class="glass stats-card">
                        <div class="stats-card__top">${this.renderPeriodTabs(period)}</div>
                        <div class="stats-card__loading">${this.workoutSkeleton(5)}</div>
                    </div>
                </section>
            `;
        }

        if (!hasData) {
            return `
                <section id="workouts-summary" class="workouts-section workouts-section--summary stats-section" aria-labelledby="workouts-summary-title">
                    ${sectionHead}
                    <div class="glass stats-card stats-card--empty">
                        <div class="stats-card__top">${this.renderPeriodTabs(period)}</div>
                        ${filterChips}
                        <div class="workouts-empty workouts-empty--summary">
                            <p class="workouts-empty__text">${e(emptyText)}</p>
                            <p class="workouts-empty__hint">Начните тренировку — здесь появится статистика за период.</p>
                        </div>
                    </div>
                </section>
            `;
        }

        // ── Personal-best lift ──────────────────────────────────────────────
        const lift = freshRecord && Number(freshRecord.weight) > 0 && Number(freshRecord.reps) > 0
            ? {
                isFresh: true,
                name: freshRecord.name || 'Упражнение',
                weight: Number(freshRecord.weight),
                reps: Number(freshRecord.reps),
                e1rm: Number(freshRecord.e1rm) || 0,
            }
            : bestSet
                ? {
                    isFresh: false,
                    name: bestSet.exercise_name || 'Упражнение',
                    weight: Number(bestSet.weight_kg) || 0,
                    reps: Number(bestSet.reps) || 0,
                    e1rm: Number(bestSet.e1rm) || 0,
                }
                : null;
        const liftHtml = lift ? `
            <div class="stats-lift ${lift.isFresh ? 'is-fresh' : ''}">
                <div class="stats-lift__main">
                    <span class="stats-lift__eyebrow">${lift.isFresh ? 'Новый рекорд' : 'Лучший подход'}</span>
                    <div class="stats-lift__value">${fmtNumber(lift.weight)} кг <span>× ${e(lift.reps)}</span></div>
                    <p class="stats-lift__name" title="${e(lift.name)}">${e(lift.name)}</p>
                </div>
                ${lift.e1rm > 0 ? `
                    <div class="stats-lift__side">
                        <span class="stats-lift__e1rm">≈${Math.round(lift.e1rm)} кг</span>
                        <span class="stats-lift__e1rm-label">на 1 повтор</span>
                    </div>
                ` : ''}
            </div>
        ` : '';

        // ── Key numbers ─────────────────────────────────────────────────────
        const avgSets = display.workouts > 0 ? Math.round(display.sets / display.workouts) : 0;
        const completionPct = !filtered && totalSets > 0 ? Math.round((completedSets / totalSets) * 100) : null;
        const setsHint = !filtered && totalSets > completedSets
            ? `выполнено ${completionPct}%`
            : (display.workouts > 1 && avgSets > 0
                ? `в среднем ${avgSets} ${Utils.pluralize(avgSets, 'подход', 'подхода', 'подходов')} за тренировку`
                : (completionPct === 100 ? '100% выполнено' : ''));
        const workoutsHint = activeDays > 0 && !filtered
            ? `${activeDays} ${Utils.pluralize(activeDays, 'активный день', 'активных дня', 'активных дней')}`
            : periodPhrase;
        const timeValue = display.duration > 0 ? Utils.formatDurationHuman(display.duration) : '—';
        const timeHint = display.avgDuration >= 60 && display.workouts > 1
            ? `в среднем ${Utils.formatDurationHuman(display.avgDuration)}`
            : (display.duration > 0 ? periodPhrase : 'нет данных');
        const rawDelta = tonnage?.delta_percent;
        const delta = rawDelta !== null && rawDelta !== undefined && Number.isFinite(Number(rawDelta)) ? Number(rawDelta) : null;
        const prevHint = period === 'week' ? 'к прошлой неделе' : period === 'month' ? 'к прошлому месяцу' : '';
        const tonnageHint = delta !== null && delta !== 0
            ? `${delta > 0 ? '▲ +' : '▼ '}${String(delta).replace('.', ',')}%${prevHint ? ` ${prevHint}` : ''}`
            : (display.tonnage > 0 ? (prevHint ? 'нет сравнения' : 'объём нагрузки') : 'силовых подходов нет');
        const tonnageValue = display.tonnage > 0
            ? Utils.formatTonnage(display.tonnage, { forceTons: display.tonnage >= 1000 })
            : '—';
        const metricIcon = (paths) => `<svg class="stats-metric__icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
        const metricTile = (key, icon, label, value, hint) => `
            <div class="stats-metric stats-metric--${key}">
                <span class="stats-metric__label">${metricIcon(icon)}${e(label)}</span>
                <strong class="stats-metric__value">${e(value)}</strong>
                ${hint ? `<span class="stats-metric__hint">${e(hint)}</span>` : ''}
            </div>
        `;
        const metricsHtml = `
            <div class="stats-metrics">
                ${metricTile('workouts', '<path d="M4 9v6M7 7v10M17 7v10M20 9v6M7 12h10"/>', 'Тренировки', display.workouts, workoutsHint)}
                ${metricTile('sets', '<path d="M4 7l2 2 3-4M4 15l2 2 3-4M12 7h8M12 16h8"/>', 'Подходы', display.sets, setsHint)}
                ${metricTile('time', '<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 2M9 2h6"/>', 'Время', timeValue, timeHint)}
                ${metricTile('tonnage', '<path d="M5 19V10M10 19V5M15 19v-7M20 19v-4"/>', 'Тоннаж', tonnageValue, tonnageHint)}
            </div>
        `;
        const cardioHtml = (cardioSeconds || cardioMeters) ? `
            <div class="stats-cardio">
                <span class="stats-cardio__icon" aria-hidden="true">♥</span>
                <span class="stats-cardio__label">Кардио</span>
                <strong class="stats-cardio__value">${cardioSeconds ? fmtClock(cardioSeconds) : '—'}${cardioMeters ? ` · ${fmtKm(cardioMeters)}` : ''}</strong>
            </div>
        ` : '';

        // ── Activity bars ───────────────────────────────────────────────────
        const activityRaw = filtered
            ? (tonnage?.series || []).map(item => ({
                key: item.key,
                label: item.label,
                workouts: Number(item.workouts) || 0,
                sets: Number(item.sets_count) || 0,
            }))
            : (summaryActivity.length
                ? summaryActivity.map(item => ({
                    key: item.key,
                    label: item.label,
                    workouts: Number(item.workouts) || 0,
                    sets: Number(item.sets) || 0,
                }))
                : (tonnage?.series || []).map(item => ({
                    key: item.key,
                    label: item.label,
                    workouts: Number(item.workouts) || 0,
                    sets: Number(item.sets_count) || 0,
                })));
        const maxSets = Math.max(1, ...activityRaw.map(item => item.sets));
        const barsHtml = activityRaw.map((item) => {
            const sets = Math.max(0, Number(item.sets) || 0);
            const height = sets > 0 ? Math.max(14, Math.round((sets / maxSets) * 100)) : 4;
            const label = `${item.label || ''}: ${sets} ${Utils.pluralize(sets, 'подход', 'подхода', 'подходов')}`;
            return `<span class="stats-bar${sets > 0 ? ' has-data' : ''}" title="${e(label)}"><i style="height: ${height}%"></i></span>`;
        }).join('');
        const axisIndexes = activityRaw.length <= 1
            ? [0]
            : [0, Math.floor((activityRaw.length - 1) / 2), activityRaw.length - 1];
        const axisLabels = [...new Set(axisIndexes)]
            .filter(index => activityRaw[index])
            .map((index, position, list) => {
                const align = list.length === 1 ? 'center' : position === 0 ? 'left' : position === list.length - 1 ? 'right' : 'center';
                return `<span class="stats-bars__label is-${align}">${e(activityRaw[index].label || '')}</span>`;
            }).join('');
        const activityTitle = period === 'all' ? 'Подходы по месяцам' : 'Подходы по дням';
        const activityHtml = activityRaw.length ? `
            <div class="stats-activity">
                <div class="stats-activity__head">
                    <div>
                        <h3 class="stats-activity__title">Активность</h3>
                        <p class="stats-activity__sub">${e(activityTitle)}${filtered ? ' · по фильтрам' : ''}</p>
                    </div>
                    <span class="stats-activity__total">${display.sets} ${Utils.pluralize(display.sets, 'подход', 'подхода', 'подходов')}</span>
                </div>
                <div class="stats-bars" role="img" aria-label="${e(`Активность: ${display.sets} подходов, ${activityTitle.toLowerCase()}`)}">${barsHtml}</div>
                <div class="stats-bars__axis">${axisLabels}</div>
            </div>
        ` : '';

        return `
            <section id="workouts-summary" class="workouts-section workouts-section--summary stats-section" aria-labelledby="workouts-summary-title">
                ${sectionHead}
                <div class="glass stats-card">
                    <div class="stats-card__top">${this.renderPeriodTabs(period)}</div>
                    ${filterChips}
                    ${liftHtml}
                    ${metricsHtml}
                    ${cardioHtml}
                    ${activityHtml}
                    <button type="button" class="stats-more" data-summary-details>
                        <span>Сравнение и прогресс</span>
                        <span class="stats-more__arrow" aria-hidden="true">→</span>
                    </button>
                </div>
            </section>
        `;
    },

    /**
     * Build the comparison card from the tonnage payload: either tonnage by
     * muscle group for the rolling period vs the previous equal window, or the
     * two latest matching workouts compared side by side.
     */
    buildTonnageComparison(tonnage, period = 'week', mode = 'groups') {
        const windowLabel = PERIOD_WINDOW_LABELS[period] || PERIOD_WINDOW_LABELS.week;
        const previousLabel = PERIOD_PREVIOUS_LABELS[period] ?? '';
        if (mode === 'workouts') {
            const workouts = Array.isArray(tonnage?.recent_workouts) ? tonnage.recent_workouts : [];
            const latest = workouts[0] || null;
            const previous = workouts[1] || null;
            let rows = [];
            if (latest && previous) {
                const merged = new Map();
                (previous.groups || []).forEach((group) => {
                    merged.set(group.key, {
                        key: group.key,
                        label: group.label || group.key,
                        previous: Number(group.tonnage_kg) || 0,
                        current: 0,
                    });
                });
                (latest.groups || []).forEach((group) => {
                    const entry = merged.get(group.key) || {
                        key: group.key,
                        label: group.label || group.key,
                        previous: 0,
                        current: 0,
                    };
                    entry.label = group.label || entry.label;
                    entry.current = Number(group.tonnage_kg) || 0;
                    merged.set(group.key, entry);
                });
                rows = [...merged.values()].map((entry) => ({
                    ...entry,
                    delta: entry.previous > 0
                        ? Math.round(((entry.current - entry.previous) / entry.previous) * 100)
                        : null,
                }));
                rows.sort((a, b) => Math.abs(b.current - b.previous) - Math.abs(a.current - a.previous) || b.current - a.current);
            }
            const previousTonnage = Number(previous?.tonnage_kg || 0);
            const latestTonnage = Number(latest?.tonnage_kg || 0);
            const delta = latest && previous && previousTonnage > 0
                ? Math.round(((latestTonnage - previousTonnage) / previousTonnage) * 100)
                : null;
            return {
                mode: 'workouts',
                title: 'Последняя тренировка',
                caption: previous ? 'с предыдущей тренировкой' : '',
                empty: latest ? 'Нужна ещё одна тренировка для сравнения.' : 'Пока нет тренировок для сравнения.',
                latest,
                previous,
                delta,
                rows: rows.slice(0, 3),
            };
        }
        const breakdown = Array.isArray(tonnage?.breakdown) ? tonnage.breakdown : [];
        const rows = breakdown
            .map((item) => {
                const current = Number(item.tonnage_kg) || 0;
                const previous = Number(item.previous_tonnage_kg) || 0;
                const delta = previous > 0
                    ? Math.round(((current - previous) / previous) * 100)
                    : null;
                return {
                    key: item.key,
                    label: item.label || item.key,
                    current,
                    previous,
                    delta,
                    share: Number(item.share) || 0,
                };
            })
            .filter((row) => row.current > 0 || row.previous > 0);
        return {
            mode: 'groups',
            title: `Тоннаж по мышцам · ${windowLabel}`,
            caption: period === 'all' ? 'доля в общем тоннаже' : previousLabel,
            empty: 'Пока нет данных для сравнения.',
            rows: rows.slice(0, 4),
        };
    },

    renderProgressComparison(comparison, { mode = 'groups', period = 'week', interactive = true } = {}) {
        if (!comparison) return '';
        const e = (value) => this.escapeHtml(value == null ? '' : String(value));
        const rows = Array.isArray(comparison.rows) ? comparison.rows : [];
        const activeMode = comparison.mode || mode;
        const periodLabel = PERIOD_LABELS[period] || PERIOD_LABELS.week;
        const modeButton = (key, label) => `
            <button type="button" data-summary-compare="${key}" aria-pressed="${activeMode === key}"
                    class="workouts-compare__mode ${activeMode === key ? 'is-active' : ''}">${label}</button>
        `;
        const deltaBadge = (value, isNewLabel = 'новое') => {
            if (value === null || value === undefined) {
                return `<span class="progress-delta is-new">${isNewLabel}</span>`;
            }
            const number = Number(value);
            const tone = number > 0 ? 'is-up' : number < 0 ? 'is-down' : 'is-flat';
            const text = `${number > 0 ? '+' : ''}${String(Math.round(number * 10) / 10).replace('.', ',')}%`;
            return `<span class="progress-delta ${tone}">${text}</span>`;
        };

        let body = '';
        if (activeMode === 'workouts' && comparison.latest) {
            const latest = comparison.latest;
            const delta = comparison.delta;
            const hasLatestLoad = Number(latest.tonnage_kg || 0) > 0;
            const safeDelta = !hasLatestLoad && delta === -100 ? null : delta;
            const meta = [
                Utils.formatRelativeDate(latest.timestamp),
                latest.sets_count ? `${latest.sets_count} ${Utils.pluralize(latest.sets_count, 'подход', 'подхода', 'подходов')}` : '',
                latest.duration_seconds ? Utils.formatDurationHuman(latest.duration_seconds) : '',
            ].filter(Boolean).join(' · ');
            body += `
                <div class="progress-latest">
                    <div class="progress-latest__main">
                        <p class="progress-latest__name">${e(latest.name || 'Тренировка')}</p>
                        <p class="progress-latest__meta">${e(meta)}</p>
                    </div>
                    <div class="progress-latest__side">
                        <strong class="progress-latest__value">${Utils.formatTonnage(latest.tonnage_kg)}</strong>
                        ${deltaBadge(safeDelta)}
                    </div>
                </div>
                ${comparison.previous ? `<p class="progress-balance__caption">Предыдущая: ${e(comparison.previous.name || 'Тренировка')} · ${Utils.formatTonnage(comparison.previous.tonnage_kg)}</p>` : ''}
            `;
            if (rows.length) {
                body += `
                    <div class="progress-balance__rows progress-balance__rows--workouts">
                        ${rows.map(row => {
                            const hasCurrent = Number(row.current) > 0;
                            const valueText = row.previous > 0
                                ? (hasCurrent
                                    ? `${Utils.formatTonnage(row.previous)} → ${Utils.formatTonnage(row.current)}`
                                    : `было ${Utils.formatTonnage(row.previous)}`)
                                : Utils.formatTonnage(row.current);
                            return `
                                <div class="progress-balance__row progress-balance__row--compact">
                                    <div class="progress-balance__row-head">
                                        <span class="progress-balance__name">${e(row.label)}</span>
                                        <span class="progress-balance__value">${valueText}${deltaBadge(row.delta, 'новое')}</span>
                                    </div>
                                </div>
                            `;
                        }).join('')}
                    </div>
                `;
            }
        }

        if (activeMode === 'groups' && rows.length) {
            const maxShare = Math.max(0.01, ...rows.map(row => Number(row.share) || 0));
            body += `
                <div class="progress-balance__rows">
                    ${rows.map(row => {
                        const current = Number(row.current) || 0;
                        const previous = Number(row.previous) || 0;
                        const share = Number(row.share) || 0;
                        const width = Math.max(8, Math.round((share / maxShare) * 100));
                        const badge = period === 'all'
                            ? `<span class="progress-delta is-new">${Math.round(share * 100)}%</span>`
                            : deltaBadge(row.delta, previous > 0 ? '0%' : 'новое');
                        return `
                            <div class="progress-balance__row">
                                <div class="progress-balance__row-head">
                                    <span class="progress-balance__name">${e(row.label)}</span>
                                    <span class="progress-balance__value">${Utils.formatTonnage(current)}${badge}</span>
                                </div>
                                <div class="progress-balance__bar"><span style="width: ${width}%"></span></div>
                                ${previous > 0 && period !== 'all' ? `<span class="progress-balance__was">было ${Utils.formatTonnage(previous)}</span>` : ''}
                            </div>
                        `;
                    }).join('')}
                </div>
            `;
        }

        if (!body) return '';
        const title = activeMode === 'groups' ? 'Баланс нагрузки' : 'Последняя тренировка';
        const subtitle = activeMode === 'groups'
            ? `${periodLabel}${period === 'all' ? ' · доля в объёме' : ' · к предыдущему периоду'}`
            : (comparison.caption || 'с предыдущей тренировкой');
        return `
            <section class="glass progress-card progress-balance" aria-labelledby="home-compare-title">
                <div class="progress-card__head">
                    <div class="min-w-0">
                        <h3 id="home-compare-title" class="progress-card__title">${title}</h3>
                        <p class="progress-card__sub">${e(subtitle)}</p>
                    </div>
                    <div class="workouts-compare__modes" role="group" aria-label="Вид сравнения">
                        ${modeButton('groups', 'Мышцы')}
                        ${modeButton('workouts', 'Тренировка')}
                    </div>
                </div>
                ${body}
            </section>
        `;
    },

    renderProgressSection({ exerciseProgress = [], records = [] } = {}) {
        return `
            ${this.renderExerciseProgressList(exerciseProgress)}
            ${this.renderProgressRecords(records, { limit: 3 })}
        `;
    },

    // ── Progress details subscreen ─────────────────────────────────────────
    // Deep analytics moved off the home page: tonnage comparison by muscle
    // group / workout, per-exercise trends and the full personal-record list.

    renderProgressDetailsSkeleton() {
        return `
            <div class="progress-details" data-progress-details>
                <div class="glass rounded-2xl p-3">${this.workoutSkeleton(4)}</div>
                <div class="glass mt-3 rounded-2xl p-3">${this.workoutSkeleton(4)}</div>
                <div class="glass mt-3 rounded-2xl p-3">${this.workoutSkeleton(4)}</div>
            </div>
        `;
    },

    async renderProgressDetails(container, app) {
        this.app = app;
        this.stopWorkoutTimer();
        const body = this.renderWorkoutsSubscreen(container, app, {
            title: 'Прогресс',
            backView: 'home',
            body: this.renderProgressDetailsSkeleton(),
        });
        if (!body) return;
        await this.loadProgressDetails(body, app);
    },

    async loadProgressDetails(body, app) {
        const host = body.querySelector('[data-progress-details]');
        if (!host) return;
        const period = PERIOD_LABELS[this.progressPeriod] ? this.progressPeriod : 'week';
        const run = (this._progressDetailsRun = (this._progressDetailsRun || 0) + 1);
        host.innerHTML = `
            <div class="glass rounded-2xl p-3">${this.workoutSkeleton(4)}</div>
            <div class="glass mt-3 rounded-2xl p-3">${this.workoutSkeleton(4)}</div>
            <div class="glass mt-3 rounded-2xl p-3">${this.workoutSkeleton(4)}</div>
        `;
        const token = app?.state?.tokens?.access;
        const [summaryResult, tonnageResult, historyResult, statisticsResult] = await Promise.allSettled([
            API.get(`/workouts/history/stats?period=${encodeURIComponent(period)}`, token),
            API.get(this.buildTonnageQuery(period), token),
            API.get('/workouts/history?limit=50', token),
            API.get('/workouts/statistics', token),
        ]);
        if (run !== this._progressDetailsRun || !host.isConnected) return;

        const serverSessions = historyResult.status === 'fulfilled'
            ? (historyResult.value?.sessions || [])
            : [];
        const localSessions = this.getLocalCompletedSessions ? this.getLocalCompletedSessions() : [];
        const serverIds = new Set(serverSessions.map(session => String(session.id)));
        const uniqueLocal = localSessions.filter(local => {
            const localId = String(local.id || local.key || '');
            return localId && !serverIds.has(localId);
        });
        const completed = [...uniqueLocal, ...serverSessions]
            .sort((a, b) => new Date(b.completed_at || b.started_at) - new Date(a.completed_at || a.started_at))
            .filter(session => session.status === 'completed' || !session.status);

        const statistics = statisticsResult.status === 'fulfilled' ? statisticsResult.value : null;
        const summary = summaryResult.status === 'fulfilled' ? summaryResult.value : null;
        const tonnage = tonnageResult.status === 'fulfilled' ? tonnageResult.value : null;
        const rawRecords = (statistics?.personal_records && statistics.personal_records.length
            ? statistics.personal_records
            : this.getPersonalRecords(completed));
        const records = (rawRecords || [])
            .map(record => this.normalizePersonalRecord(record))
            .filter(record => record.e1rm > 0 && record.weight_kg > 0 && record.reps > 0);
        const exerciseProgress = this.computeExerciseProgress(completed, period);

        this._progressDetailsData = {
            period,
            summary,
            tonnage,
            exerciseProgress,
            records,
        };
        this._progressData = {
            ...(this._progressData || {}),
            summary,
            tonnage,
            period,
            records,
            exerciseProgress,
        };
        this.renderProgressDetailsContent(host, body, app);
    },

    progressDetailsTab: 'overview',

    formatProgressKg(value) {
        const number = Number(value) || 0;
        return (Math.round(number * 10) / 10).toLocaleString('ru-RU', { maximumFractionDigits: 1 });
    },

    renderProgressDetailsContent(host, body, app) {
        const data = this._progressDetailsData;
        if (!host || !data) return;
        const period = data.period;
        const tab = ['overview', 'exercises', 'records'].includes(this.progressDetailsTab)
            ? this.progressDetailsTab
            : 'overview';
        this.progressDetailsTab = tab;
        const comparison = this.buildTonnageComparison(data.tonnage, period, this.summaryCompareMode);
        data.comparison = comparison;

        const tabButton = (key, label) => `
            <button type="button" role="tab" data-progress-tab="${key}"
                    aria-selected="${tab === key ? 'true' : 'false'}"
                    class="progress-tab ${tab === key ? 'is-active' : ''}">${label}</button>
        `;
        const tabsHtml = `
            <div class="progress-tabs" role="tablist" aria-label="Разделы прогресса">
                ${tabButton('overview', 'Обзор')}
                ${tabButton('exercises', 'Упражнения')}
                ${tabButton('records', 'Рекорды')}
            </div>
        `;
        let content = '';
        if (tab === 'overview') {
            content = this.renderProgressOverview(data, comparison, period);
        } else if (tab === 'exercises') {
            content = this.renderProgressExercisesTab(data.exerciseProgress, period);
        } else {
            content = this.renderProgressRecordsTab(data.records);
        }

        host.innerHTML = `
            ${tab === 'records' ? '' : `<div class="progress-details__toolbar">${this.renderPeriodTabs(period)}</div>`}
            ${tabsHtml}
            <div class="progress-tab-panel">${content}</div>
        `;
        this.bindProgressDetailsEvents(host, body, app);
    },

    renderProgressOverview(data, comparison, period) {
        const e = (value) => this.escapeHtml(value == null ? '' : String(value));
        const periodLabel = PERIOD_LABELS[period] || PERIOD_LABELS.week;
        const periodPhrase = period === 'week' ? 'за 7 дней' : period === 'month' ? 'за 30 дней' : 'за всё время';
        const best = data.summary?.best_set && Number(data.summary.best_set.weight_kg) > 0
            ? data.summary.best_set
            : null;
        const exercises = Array.isArray(data.exerciseProgress) ? data.exerciseProgress : [];
        const records = Array.isArray(data.records) ? data.records : [];

        const spotlightHtml = best ? `
            <section class="glass progress-card progress-spotlight">
                <div class="progress-spotlight__main">
                    <span class="progress-spotlight__eyebrow">Лучший подход · ${e(periodLabel)}</span>
                    <strong class="progress-spotlight__value">${e(this.formatProgressKg(best.weight_kg))} кг <span>× ${e(best.reps)}</span></strong>
                    <p class="progress-spotlight__name" title="${e(best.exercise_name)}">${e(best.exercise_name)}</p>
                </div>
                ${Number(best.e1rm) > 0 ? `
                    <div class="progress-spotlight__side">
                        <strong>≈${Math.round(Number(best.e1rm))} кг</strong>
                        <span>на 1 повтор</span>
                    </div>
                ` : ''}
            </section>
        ` : '';

        const exercisesHtml = exercises.length ? `
            <section class="progress-block">
                <div class="progress-block__head">
                    <div class="min-w-0">
                        <h3 class="progress-block__title">Прогресс упражнений</h3>
                        <p class="progress-block__sub">Изменение силы ${e(periodPhrase)}</p>
                    </div>
                    <button type="button" class="progress-block__link" data-progress-tab-jump="exercises">Все →</button>
                </div>
                <div class="glass progress-list-card">
                    ${this.renderProgressExerciseRows(exercises, { limit: 3 })}
                </div>
            </section>
        ` : '';

        const recordsHtml = records.length ? `
            <section class="progress-block">
                <div class="progress-block__head">
                    <div class="min-w-0">
                        <h3 class="progress-block__title">Личные рекорды</h3>
                        <p class="progress-block__sub">Лучшие подходы за всё время</p>
                    </div>
                    <button type="button" class="progress-block__link" data-progress-tab-jump="records">Все →</button>
                </div>
                <div class="glass progress-list-card">
                    ${this.renderProgressRecordRows(records, { limit: 3 })}
                </div>
            </section>
        ` : '';

        const comparisonHtml = this.renderProgressComparison(comparison, {
            mode: this.summaryCompareMode,
            period,
            interactive: false,
        });
        const empty = !spotlightHtml && !comparisonHtml && !exercisesHtml && !recordsHtml;
        if (empty) {
            return '<div class="glass progress-empty">За этот период пока нет данных для прогресса.</div>';
        }
        return `${spotlightHtml}${comparisonHtml}${exercisesHtml}${recordsHtml}`;
    },

    renderProgressExercisesTab(rows, period) {
        const list = Array.isArray(rows) ? rows : [];
        const periodPhrase = period === 'week' ? 'за 7 дней' : period === 'month' ? 'за 30 дней' : 'за всё время';
        return `
            <div class="progress-section-head">
                <div class="min-w-0">
                    <h3 class="progress-section-title">Прогресс упражнений</h3>
                    <p class="progress-section-sub">Изменение ≈1 ПМ ${this.escapeHtml(periodPhrase)} · нажмите для графика</p>
                </div>
                <span class="progress-section-count">${list.length}</span>
            </div>
            ${list.length
                ? `<div class="glass progress-list-card">${this.renderProgressExerciseRows(list)}</div>`
                : '<div class="glass progress-empty">Нужно хотя бы две тренировки с одним упражнением.</div>'}
        `;
    },

    renderProgressRecordsTab(records) {
        const list = Array.isArray(records) ? records : [];
        return `
            <div class="progress-section-head">
                <div class="min-w-0">
                    <h3 class="progress-section-title">Личные рекорды</h3>
                    <p class="progress-section-sub">Лучшие подходы за всё время</p>
                </div>
                <span class="progress-section-count">${list.length}</span>
            </div>
            ${list.length
                ? `<div class="glass progress-list-card">${this.renderProgressRecordRows(list)}</div>`
                : '<div class="glass progress-empty">Рекорды появятся после тренировок с весами.</div>'}
        `;
    },

    renderProgressExerciseRows(rows, { limit = 0 } = {}) {
        const list = Array.isArray(rows) ? rows : [];
        const visible = limit > 0 ? list.slice(0, limit) : list;
        if (!visible.length) return '';
        return visible.map(row => {
            const deltaKg = Number(row.deltaKg) || 0;
            const tone = deltaKg > 0.05 ? 'is-up' : deltaKg < -0.05 ? 'is-down' : 'is-flat';
            const absKg = this.formatProgressKg(Math.abs(deltaKg));
            const deltaLabel = Math.abs(deltaKg) > 0.05
                ? `${deltaKg > 0 ? '↑ +' : '↓ '}${absKg} кг`
                : 'без изменений';
            const current = Number(row.current) || 0;
            const count = Number(row.count) || (Array.isArray(row.points) ? row.points.length : 0);
            const countText = count > 0
                ? `${count} ${Utils.pluralize(count, 'тренировка', 'тренировки', 'тренировок')}`
                : '';
            const meta = [`≈${this.formatProgressKg(current)} кг`, countText].filter(Boolean).join(' · ');
            return `
                <button type="button" class="progress-exercise" data-progress-exercise data-exercise-name="${this.escapeHtml(row.name)}">
                    <span class="progress-exercise__main">
                        <span class="progress-exercise__name" title="${this.escapeHtml(row.name)}">${this.escapeHtml(row.name)}</span>
                        <span class="progress-exercise__meta">${this.escapeHtml(meta)}</span>
                    </span>
                    <span class="progress-exercise__spark ${tone}">${this.renderMiniSpark(row.points)}</span>
                    <span class="progress-exercise__delta ${tone}">${this.escapeHtml(deltaLabel)}</span>
                </button>
            `;
        }).join('');
    },

    renderProgressRecordRows(records, { limit = 0 } = {}) {
        const list = Array.isArray(records) ? records : [];
        const visible = limit > 0 ? list.slice(0, limit) : list;
        if (!visible.length) return '';
        return visible.map(record => {
            const meta = [
                `${this.formatProgressKg(record.weight_kg)} кг × ${record.reps}`,
                record.date ? Utils.formatRelativeDate(record.date) : '',
            ].filter(Boolean).join(' · ');
            return `
                <div class="progress-record">
                    <div class="progress-record__main">
                        <span class="progress-record__name" title="${this.escapeHtml(record.name)}">${this.escapeHtml(record.name)}</span>
                        <span class="progress-record__meta">${this.escapeHtml(meta)}</span>
                    </div>
                    <div class="progress-record__side">
                        <strong class="progress-record__e1rm">≈${Math.round(Number(record.e1rm) || 0)} кг</strong>
                        <span class="progress-record__hint">на 1 повтор</span>
                    </div>
                </div>
            `;
        }).join('');
    },

    bindProgressDetailsEvents(host, body, app) {
        host.querySelectorAll('[data-progress-period]').forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                const next = btn.dataset.progressPeriod;
                if (!PERIOD_LABELS[next] || next === this.progressPeriod) return;
                this.progressPeriod = next;
                this.loadProgressDetails(body, app);
            });
        });
        host.querySelectorAll('[data-progress-tab], [data-progress-tab-jump]').forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                const next = btn.dataset.progressTab || btn.dataset.progressTabJump;
                if (!['overview', 'exercises', 'records'].includes(next) || next === this.progressDetailsTab) return;
                this.progressDetailsTab = next;
                this.renderProgressDetailsContent(host, body, app);
                const scroller = body.closest('#page-content');
                if (scroller) scroller.scrollTo({ top: 0, behavior: 'smooth' });
            });
        });
        host.querySelectorAll('[data-summary-compare]').forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                const next = btn.dataset.summaryCompare === 'workouts' ? 'workouts' : 'groups';
                if (next === this.summaryCompareMode) return;
                this.summaryCompareMode = next;
                this.renderProgressDetailsContent(host, body, app);
            });
        });
        host.querySelectorAll('[data-progress-exercise]').forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                this.openWorkoutView(app, 'exercise', {
                    exercise: btn.dataset.exerciseName,
                    backView: 'progress-details',
                });
            });
        });
        host.querySelectorAll('[data-progress-all-records]').forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                this.openWorkoutView(app, 'records', { backView: 'progress-details' });
            });
        });
    },

    computeExerciseProgress(sessions, period = 'all') {
        const byExercise = new Map();
        const windowDays = period === 'week' ? 7 : period === 'month' ? 30 : null;
        const cutoff = windowDays ? Date.now() - windowDays * 86400000 : null;
        [...(sessions || [])]
            .filter(session => session.status === 'completed' || !session.status)
            .filter(session => {
                if (!cutoff) return true;
                const stamp = new Date(session.completed_at || session.started_at).getTime();
                return Number.isFinite(stamp) && stamp >= cutoff;
            })
            .sort((a, b) => new Date(a.completed_at || a.started_at) - new Date(b.completed_at || b.started_at))
            .forEach(session => {
                (session.exercises || []).forEach(exercise => {
                    const sets = (exercise.sets || []).filter(set => set.is_completed && set.weight_kg > 0 && set.reps > 0);
                    if (!sets.length) return;
                    const best = sets.reduce((max, set) => {
                        const e1rm = set.weight_kg * (1 + set.reps / 30);
                        return e1rm > max ? e1rm : max;
                    }, 0);
                    if (!best) return;
                    const key = (exercise.name || '').trim().toLowerCase();
                    if (!key) return;
                    if (!byExercise.has(key)) byExercise.set(key, { name: exercise.name, points: [] });
                    byExercise.get(key).points.push({
                        value: best,
                        timestamp: session.completed_at || session.started_at || null,
                    });
                });
            });

        return [...byExercise.values()]
            .filter(entry => entry.points.length >= 2)
            .map(entry => {
                const allPoints = entry.points;
                const points = allPoints.slice(-12);
                const first = points[0].value;
                const last = points[points.length - 1].value;
                const deltaKg = Math.round((last - first) * 10) / 10;
                const deltaPercent = first > 0 ? Math.round((deltaKg / first) * 100) : 0;
                return {
                    name: entry.name,
                    points,
                    count: allPoints.length,
                    current: Math.round(last * 10) / 10,
                    deltaKg,
                    deltaPercent,
                    delta: deltaPercent,
                    lastTimestamp: points[points.length - 1].timestamp || null,
                };
            })
            .sort((a, b) => {
                const timeDiff = new Date(b.lastTimestamp || 0) - new Date(a.lastTimestamp || 0);
                if (timeDiff !== 0) return timeDiff;
                return b.count - a.count;
            })
            .slice(0, 24);
    },

    renderMiniSpark(points) {
        if (!points || points.length < 2) return '';
        const values = points.map(point => Number(point.value) || 0);
        const min = Math.min(...values);
        const max = Math.max(...values);
        const range = max - min || 1;
        const coords = values.map((value, index) => {
            const x = 2 + (index / (values.length - 1)) * 76;
            const y = 26 - ((value - min) / range) * 20;
            return `${x.toFixed(1)},${y.toFixed(1)}`;
        }).join(' ');
        return `
            <svg class="h-7 w-20 flex-shrink-0" viewBox="0 0 80 30" fill="none" aria-hidden="true">
                <polyline points="${coords}" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
            </svg>
        `;
    },

    renderExerciseProgressList(rows) {
        const list = Array.isArray(rows) ? rows : [];
        return `
            <section id="workouts-exercises" class="workouts-section workouts-subsection" aria-labelledby="progress-exercises-title">
                <div class="workouts-section__head">
                    <h2 id="progress-exercises-title" class="workouts-section__title">Прогресс по упражнениям</h2>
                </div>
                ${list.length === 0
                    ? '<div class="glass rounded-2xl px-3 py-3 text-xs text-surface-500 dark:text-surface-400">Нужно хотя бы две тренировки с одним упражнением.</div>'
                    : `<div class="glass divide-y divide-surface-200/70 overflow-hidden rounded-2xl dark:divide-white/10">
                        ${list.map(row => `
                            <button type="button" class="flex w-full items-center gap-3 px-3 py-2.5 text-left" data-progress-exercise data-exercise-name="${this.escapeHtml(row.name)}">
                                <span class="min-w-0 flex-1 truncate text-sm font-semibold">${this.escapeHtml(row.name)}</span>
                                <span class="${row.delta > 0 ? 'text-lime-600 dark:text-lime-400' : row.delta < 0 ? 'text-rose-500 dark:text-rose-400' : 'text-surface-400'}">
                                    ${this.renderMiniSpark(row.points)}
                                </span>
                                <span class="w-12 flex-shrink-0 text-right text-xs font-semibold tabular-nums ${row.delta > 0 ? 'text-lime-600 dark:text-lime-400' : row.delta < 0 ? 'text-rose-500 dark:text-rose-400' : 'text-surface-400'}">
                                    ${row.delta > 0 ? '+' : ''}${row.delta}%
                                </span>
                            </button>
                        `).join('')}
                    </div>`}
            </section>
        `;
    },

    async renderPersonalRecords(container, app, records = null) {
        this.app = app;
        this.stopWorkoutTimer();
        const body = this.renderWorkoutsSubscreen(container, app, {
            title: 'Личные рекорды',
            backView: this.route?.backView || 'home',
            body: `<div class="glass rounded-2xl p-4">${this.workoutSkeleton(3)}</div>`,
        });
        if (!body) return;

        let source = records;
        if (!source) {
            if (Array.isArray(this._homeData?.records)) {
                source = this._homeData.records;
            } else {
                try {
                    const statistics = await API.get('/workouts/statistics', app.state.tokens.access);
                    source = statistics?.personal_records;
                } catch (error) {
                    console.error('[Workouts] Personal records load error:', error);
                }
                if (!source) source = this.getPersonalRecords(this.recentSessions || []);
            }
        }
        if (!body.isConnected) return;

        const list = (source || [])
            .map(record => this.normalizePersonalRecord(record))
            .filter(record => record.e1rm > 0);

        body.innerHTML = list.length === 0
            ? '<div class="py-8 text-center text-sm text-surface-400">Рекордов пока нет. Завершите тренировку с весами.</div>'
            : `<div class="space-y-2">
                ${list.map(record => `
                    <div class="glass flex items-center justify-between gap-3 rounded-2xl p-4">
                        <div class="min-w-0 flex-1">
                            <h3 class="truncate text-sm font-semibold" title="${this.escapeHtml(record.name)}">${this.escapeHtml(record.name)}</h3>
                            <p class="mt-0.5 text-xs text-surface-500 dark:text-surface-400">
                                ${record.weight_kg} кг × ${record.reps}${record.date ? ` · ${Utils.formatDate(record.date)}` : ''}
                            </p>
                        </div>
                        <div class="flex-shrink-0 text-right">
                            <p class="text-lg font-bold text-lime-600 dark:text-lime-400">≈${Math.round(record.e1rm)} кг</p>
                            <p class="text-[11px] text-surface-400">на 1 повтор</p>
                        </div>
                    </div>
                `).join('')}
            </div>`;
        return body;
    },

    async renderExerciseProgress(container, app, exerciseName) {
        this.app = app;
        const backView = this.route?.backView || 'home';
        const backId = this.route?.backId ?? null;
        const body = this.renderWorkoutsSubscreen(container, app, {
            title: 'Прогресс упражнения',
            backView,
            backId,
            body: `<div class="glass rounded-2xl p-4">${this.workoutSkeleton(4)}</div>`,
        });
        if (!body) return;
        if (!exerciseName) {
            body.innerHTML = Components.errorState('Упражнение не выбрано');
            return;
        }

        let data = null;
        try {
            data = await API.get(`/workouts/exercise-progress?exercise_name=${encodeURIComponent(exerciseName)}&limit=20`, app.state.tokens.access);
        } catch (error) {
            console.error('[Workouts] Exercise progress load error:', error);
        }
        if (!body.isConnected) return;

        if (!data) {
            body.innerHTML = Components.errorState('Не удалось загрузить прогресс упражнения');
            return;
        }

        const titleEl = container.querySelector('[data-subscreen-title]');
        if (titleEl) titleEl.textContent = data.exercise_name || exerciseName;

        const e1rmSeries = data.e1rm_series || [];
        const weightSeries = data.weight_series || [];
        const volumeSeries = data.volume_series || [];
        const best = (data.best_sets || [])[0] || null;
        const alert = data.progression_alert;
        const currentWeight = Number(data.current_weight) || 0;
        const fmtKg = (value) => {
            const number = Number(value) || 0;
            const rounded = Math.round(number * 10) / 10;
            return Number.isInteger(rounded) ? String(rounded) : String(rounded).replace('.', ',');
        };
        let weightDeltaHtml = '';
        if (weightSeries.length >= 2) {
            const last = Number(weightSeries[weightSeries.length - 1]?.value) || 0;
            const prev = Number(weightSeries[weightSeries.length - 2]?.value) || 0;
            const diff = Math.round((last - prev) * 10) / 10;
            if (prev > 0 && diff !== 0) {
                weightDeltaHtml = `<span class="progress-exercise__delta ${diff > 0 ? 'is-up' : 'is-down'}">${diff > 0 ? '↑ +' : '↓ '}${fmtKg(diff)} кг к прошлой</span>`;
            } else if (prev > 0) {
                weightDeltaHtml = '<span class="progress-exercise__delta is-flat">без изменений</span>';
            }
        }

        body.innerHTML = `
            <div class="glass rounded-2xl p-4">
                <h2 class="text-lg font-bold">${this.escapeHtml(data.exercise_name || exerciseName)}</h2>
                <p class="mt-1 text-xs text-surface-500 dark:text-surface-400">
                    ${data.total_sessions || 0} ${Utils.pluralize(data.total_sessions || 0, 'тренировка', 'тренировки', 'тренировок')} · ${data.sessions_with_weight || 0} с весами
                </p>
                <div class="mt-3 grid grid-cols-2 gap-2">
                    <div class="workout-kpi-card">
                        <div class="workout-kpi-card__value">${currentWeight > 0 ? `${fmtKg(currentWeight)} кг` : '—'}</div>
                        <div class="workout-kpi-card__label">рабочий вес${data.current_weight_reps ? ` · ${data.current_weight_reps} повт.` : ''}</div>
                    </div>
                    <div class="workout-kpi-card">
                        <div class="workout-kpi-card__value">${Math.round(data.current_1rm || 0)} кг</div>
                        <div class="workout-kpi-card__label">≈1 ПМ</div>
                    </div>
                </div>
                ${weightDeltaHtml ? `<div class="mt-2">${weightDeltaHtml}</div>` : ''}
                ${best ? `<p class="mt-2 text-xs text-surface-500 dark:text-surface-400">Лучший подход: <span class="font-semibold text-surface-900 dark:text-surface-100">${this.escapeHtml(String(best.weight_kg))} кг × ${this.escapeHtml(String(best.reps))}</span></p>` : ''}
                ${alert?.message ? `<p class="mt-3 rounded-xl px-3 py-2 text-xs font-semibold ${alert.type === 'progress' ? 'bg-lime-500/10 text-lime-700 dark:text-lime-300' : 'bg-rose-500/10 text-rose-600 dark:text-rose-300'}">${this.escapeHtml(alert.message)}</p>` : ''}
            </div>
            <div class="glass mt-3 rounded-2xl p-4">
                <div class="mb-1">
                    <h3 class="text-sm font-bold">Рабочий вес</h3>
                    <p class="mt-0.5 text-[11px] text-surface-500 dark:text-surface-400">Максимальный вес рабочего подхода на каждой тренировке</p>
                </div>
                ${Components.exerciseTrendChart(weightSeries, { unit: 'кг', height: 104 })}
            </div>
            <div class="glass mt-3 rounded-2xl p-4">
                ${Components.sparkline(e1rmSeries, 64, 'Оценка 1ПМ (кг)')}
            </div>
            <div class="glass mt-3 rounded-2xl p-4">
                ${Components.sparkline(volumeSeries, 64, 'Объём по упражнению (кг)')}
            </div>
        `;
        return body;
    },
};
