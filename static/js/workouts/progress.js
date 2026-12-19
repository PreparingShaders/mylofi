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
const PERIOD_TITLES = { week: 'Тоннаж за неделю', month: 'Тоннаж за месяц', all: 'Тоннаж за всё время' };

export const progressMethods = {
    progressPeriod: 'week',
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

    renderProgressKpis(summary, tonnage, period) {
        const workouts = Number(summary?.total_workouts || tonnage?.workouts_count || 0);
        const total = Number(summary?.total_tonnage_kg || tonnage?.total_tonnage_kg || 0);
        const duration = Number(summary?.total_duration_seconds || 0);
        const average = Number(summary?.avg_duration_seconds || 0);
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
                    <div class="workout-kpi-card__value">${Utils.formatDurationHuman(duration)}</div>
                    <div class="workout-kpi-card__label">общее время</div>
                </div>
                <div class="workout-kpi-card">
                    <div class="workout-kpi-card__value">${Utils.formatDurationHuman(average)}</div>
                    <div class="workout-kpi-card__label">в среднем</div>
                </div>
            </div>
        `;
    },

    renderProgressChart(tonnage, period) {
        const total = Number(tonnage?.total_tonnage_kg || 0);
        const delta = tonnage?.delta_percent;
        const previous = Number(tonnage?.previous_total_tonnage_kg || 0);
        const hasSeries = (tonnage?.series || []).some(point => Number(point.tonnage_kg) > 0);
        return `
            <section class="glass workouts-chart-card" aria-labelledby="progress-chart-title">
                <div class="flex items-start justify-between gap-3">
                    <div>
                        <h3 id="progress-chart-title" class="workouts-chart-card__title">${PERIOD_TITLES[period] || PERIOD_TITLES.week}</h3>
                        <p class="workouts-chart-card__total">${Utils.formatTonnage(total)}</p>
                    </div>
                    ${delta === null || delta === undefined
                        ? '<span class="text-[11px] text-surface-400">Нет сравнения</span>'
                        : `<span class="workouts-chart-card__delta ${delta >= 0 ? 'is-up' : 'is-down'}">${delta >= 0 ? '+' : ''}${delta}%</span>`}
                </div>
                <div class="mt-3">
                    ${Components.tonnageLineChart(tonnage?.series || [], { emptyText: 'Нет данных за период' })}
                </div>
                ${hasSeries && previous > 0 ? `
                    <p class="mt-2 text-[11px] text-surface-500 dark:text-surface-400">
                        Предыдущий период: ${Utils.formatTonnage(previous)}
                    </p>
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

    renderSummarySection({ summary = null, tonnage = null, period = 'week', freshRecord = null, comparison = null, loading = false } = {}) {
        return `
            <section id="workouts-summary" class="workouts-section workouts-section--summary" aria-labelledby="workouts-summary-title">
                <div class="workouts-section__head">
                    <h2 id="workouts-summary-title" class="workouts-section__title">Сводка</h2>
                    ${this.renderPeriodTabs(period)}
                </div>
                <span id="workouts-progress" class="workouts-anchor" aria-hidden="true"></span>
                ${freshRecord ? `
                    <button type="button" data-diary-progress class="workouts-record-callout" title="Перейти к прогрессу">
                        <span class="workouts-record-callout__eyebrow">Новый рекорд</span>
                        <span class="workouts-record-callout__text">${this.escapeHtml(freshRecord.name)} · ${freshRecord.weight} кг × ${freshRecord.reps} <span class="opacity-70">≈${freshRecord.e1rm} кг</span></span>
                    </button>
                ` : ''}
                ${loading
                    ? `<div class="glass rounded-2xl p-3">${this.workoutSkeleton(4)}</div>`
                    : `${this.renderProgressKpis(summary, tonnage, period)}
                       ${this.renderProgressComparison(comparison)}
                       <div id="home-progress-chart" class="mt-3">${this.renderProgressChart(tonnage, period)}</div>`}
            </section>
        `;
    },

    /**
     * Compare the best estimated 1RM per exercise for the current period against
     * the previous week/month (or first session for "all time").
     */
    computeExerciseComparisons(sessions, period = 'week', now = new Date()) {
        const list = Array.isArray(sessions) ? [...sessions] : [];
        const byTime = (a, b) => new Date(a.completed_at || a.started_at) - new Date(b.completed_at || b.started_at);
        list.sort(byTime);

        const windows = { title: 'Сравнение', label: 'к прошлому периоду', empty: 'Пока нет данных для сравнения.' };
        let currentStart = null;
        let previousStart = null;
        let previousEnd = null;
        if (period === 'week') {
            const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
            const dayIndex = (today.getDay() + 6) % 7;
            currentStart = new Date(today);
            currentStart.setDate(today.getDate() - dayIndex);
            previousStart = new Date(currentStart);
            previousStart.setDate(currentStart.getDate() - 7);
            previousEnd = currentStart;
            windows.title = 'Сравнение с прошлой неделей';
            windows.label = 'к прошлой неделе';
            windows.empty = 'На этой неделе пока нет упражнений с весами.';
        } else if (period === 'month') {
            currentStart = new Date(now.getFullYear(), now.getMonth(), 1);
            previousStart = new Date(now.getFullYear(), now.getMonth() - 1, 1);
            previousEnd = currentStart;
            windows.title = 'Сравнение с прошлым месяцем';
            windows.label = 'к прошлому месяцу';
            windows.empty = 'В этом месяце пока нет упражнений с весами.';
        } else {
            windows.title = 'Прогресс за всё время';
            windows.label = 'с первой тренировкой';
            windows.empty = 'Нужно хотя бы две тренировки с одним упражнением.';
        }

        const byExercise = new Map();
        list.forEach(session => {
            const stamp = new Date(session.completed_at || session.started_at);
            if (Number.isNaN(stamp.getTime())) return;
            (session.exercises || []).forEach(exercise => {
                const sets = (exercise.sets || []).filter(set => set.is_completed && set.weight_kg > 0 && set.reps > 0);
                if (!sets.length) return;
                const best = sets.reduce((max, set) => {
                    const e1rm = set.weight_kg * (1 + set.reps / 30);
                    return e1rm > max ? e1rm : max;
                }, 0);
                const name = String(exercise.name || '').trim();
                if (!best || !name) return;
                const key = name.toLowerCase();
                if (!byExercise.has(key)) {
                    byExercise.set(key, { name, first: null, last: null, current: null, previous: null, points: 0 });
                }
                const entry = byExercise.get(key);
                if (period === 'all') {
                    if (entry.first == null) entry.first = best;
                    entry.last = best;
                    entry.points += 1;
                    return;
                }
                if (stamp >= currentStart) {
                    entry.current = Math.max(entry.current || 0, best);
                    entry.points += 1;
                } else if (previousStart && stamp >= previousStart && stamp < previousEnd) {
                    entry.previous = Math.max(entry.previous || 0, best);
                }
            });
        });

        const rows = [];
        byExercise.forEach(entry => {
            if (period === 'all') {
                if (entry.first == null || entry.last == null || entry.points < 2) return;
                const delta = entry.first > 0 ? Math.round(((entry.last - entry.first) / entry.first) * 100) : 0;
                rows.push({
                    name: entry.name,
                    previous: entry.first,
                    current: entry.last,
                    delta,
                });
                return;
            }
            if (!entry.current) return;
            const delta = entry.previous > 0
                ? Math.round(((entry.current - entry.previous) / entry.previous) * 100)
                : null;
            rows.push({
                name: entry.name,
                previous: entry.previous,
                current: entry.current,
                delta,
            });
        });

        rows.sort((a, b) => {
            if (a.delta == null && b.delta == null) return b.current - a.current;
            if (a.delta == null) return 1;
            if (b.delta == null) return -1;
            return b.delta - a.delta;
        });

        return { ...windows, period, rows: rows.slice(0, 3) };
    },

    renderProgressComparison(comparison) {
        if (!comparison) return '';
        const rows = Array.isArray(comparison.rows) ? comparison.rows : [];
        return `
            <section class="glass workouts-compare" aria-labelledby="home-compare-title">
                <div class="workouts-compare__head">
                    <h3 id="home-compare-title" class="workouts-chart-card__title">${this.escapeHtml(comparison.title || 'Сравнение')}</h3>
                    <span class="workouts-compare__hint">1ПМ</span>
                </div>
                ${rows.length === 0
                    ? `<p class="workouts-compare__empty">${this.escapeHtml(comparison.empty || 'Пока нет данных для сравнения.')}</p>`
                    : `<div class="workouts-compare__rows">
                        ${rows.map(row => `
                            <button type="button" class="workouts-compare__row" data-progress-exercise data-exercise-name="${this.escapeHtml(row.name)}">
                                <span class="workouts-compare__name">${this.escapeHtml(row.name)}</span>
                                <span class="workouts-compare__values tabular-nums">
                                    ${row.previous > 0
                                        ? `≈${Math.round(row.previous)} → ≈${Math.round(row.current)} кг`
                                        : `≈${Math.round(row.current)} кг`}
                                </span>
                                ${row.delta == null
                                    ? '<span class="workouts-compare__delta is-new">новое</span>'
                                    : `<span class="workouts-compare__delta ${row.delta > 0 ? 'is-up' : row.delta < 0 ? 'is-down' : 'is-flat'}">${row.delta > 0 ? '+' : ''}${row.delta}%</span>`}
                            </button>
                        `).join('')}
                    </div>
                    ${comparison.label ? `<p class="workouts-compare__caption">${this.escapeHtml(comparison.label)}</p>` : ''}`}
            </section>
        `;
    },

    renderProgressSection({ exerciseProgress = [], records = [] } = {}) {
        return `
            ${this.renderExerciseProgressList(exerciseProgress)}
            ${this.renderProgressRecords(records, { limit: 3 })}
        `;
    },

    computeExerciseProgress(sessions) {
        const byExercise = new Map();
        [...(sessions || [])]
            .filter(session => session.status === 'completed' || !session.status)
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
                const points = entry.points.slice(-8);
                const first = points[0].value;
                const last = points[points.length - 1].value;
                const delta = first > 0 ? Math.round(((last - first) / first) * 100) : 0;
                return { name: entry.name, points, delta };
            })
            .sort((a, b) => b.points.length - a.points.length)
            .slice(0, 5);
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
            backView: 'home',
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
        const body = this.renderWorkoutsSubscreen(container, app, {
            title: 'Прогресс упражнения',
            backView: 'home',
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
        const volumeSeries = data.volume_series || [];
        const best = (data.best_sets || [])[0] || null;
        const alert = data.progression_alert;

        body.innerHTML = `
            <div class="glass rounded-2xl p-4">
                <h2 class="text-lg font-bold">${this.escapeHtml(data.exercise_name || exerciseName)}</h2>
                <p class="mt-1 text-xs text-surface-500 dark:text-surface-400">
                    ${data.total_sessions || 0} ${Utils.pluralize(data.total_sessions || 0, 'тренировка', 'тренировки', 'тренировок')} · ${data.sessions_with_weight || 0} с весами
                </p>
                <div class="mt-3 grid grid-cols-2 gap-2">
                    <div class="workout-kpi-card">
                        <div class="workout-kpi-card__value">${Math.round(data.current_1rm || 0)} кг</div>
                        <div class="workout-kpi-card__label">текущий 1ПМ</div>
                    </div>
                    <div class="workout-kpi-card">
                        <div class="workout-kpi-card__value">${best ? `${best.weight_kg} × ${best.reps}` : '—'}</div>
                        <div class="workout-kpi-card__label">лучший подход</div>
                    </div>
                </div>
                ${alert?.message ? `<p class="mt-3 rounded-xl px-3 py-2 text-xs font-semibold ${alert.type === 'progress' ? 'bg-lime-500/10 text-lime-700 dark:text-lime-300' : 'bg-rose-500/10 text-rose-600 dark:text-rose-300'}">${this.escapeHtml(alert.message)}</p>` : ''}
                ${data.suggested_next ? `
                    <p class="mt-3 text-xs text-surface-500 dark:text-surface-400">Следующий вес: <span class="font-semibold text-surface-900 dark:text-surface-100">${data.suggested_next.weight_kg} кг × ${data.suggested_next.reps}</span></p>
                ` : ''}
            </div>
            <div class="glass mt-3 rounded-2xl p-4">
                ${Components.sparkline(e1rmSeries, 64, 'Оценка 1ПМ (кг)')}
            </div>
            <div class="glass mt-3 rounded-2xl p-4">
                ${Components.sparkline(volumeSeries, 64, 'Тоннаж по упражнению (кг)')}
            </div>
        `;
        return body;
    },
};
