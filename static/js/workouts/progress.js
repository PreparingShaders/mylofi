/**
 * «Прогресс» — period KPIs, the tonnage chart, records and per-exercise trends,
 * plus the history sub-mode that reuses the existing list/detail renderers.
 *
 * The tab is deliberately read-only: it never changes sessions, it only shows
 * what the endpoints already aggregate.
 */
import { API } from '../api.js';
import { Components } from '../components.js';
import { Utils } from '../utils.js';

const PERIOD_LABELS = { week: 'Неделя', month: 'Месяц', all: 'Всё время' };
const PERIOD_TITLES = { week: 'Тоннаж за неделю', month: 'Тоннаж за месяц', all: 'Тоннаж за всё время' };

export const progressMethods = {
    progressPeriod: 'week',
    _progressData: null,

    async renderProgressScreen(container, app) {
        this.app = app;
        this.stopWorkoutTimer();
        const sub = ['history', 'muscles'].includes(this.route?.sub) ? this.route.sub : 'overview';
        const initialHtml = sub === 'history'
            ? this.renderHistorySkeleton()
            : sub === 'muscles'
                ? this.renderProgressSkeleton()
                : this.renderProgressSkeleton();
        const body = this.renderWorkoutFrame(container, app, 'progress', `
            <div class="mb-4">${this.renderWorkoutSubTabs(sub)}</div>
            <div id="progress-body">${initialHtml}</div>
        `);
        if (!body) return;
        const host = container.querySelector('#progress-body');
        if (!host) return;

        if (sub === 'history') {
            await this.renderHistory(host, app, { embedded: true, detailId: this.route?.id || null });
            return;
        }
        if (sub === 'muscles') {
            await this.renderMuscleExplorer(host, app);
            return;
        }
        await this.renderProgressOverview(host, app);
    },

    renderHistorySkeleton() {
        return `
            <div class="space-y-3">
                <div class="h-10 rounded-xl bg-surface-100 dark:bg-white/5"></div>
                ${[1, 2, 3].map(() => `<div class="glass rounded-2xl p-4">${this.workoutSkeleton(3)}</div>`).join('')}
            </div>
        `;
    },

    async renderProgressOverview(host, app) {
        if (!host) return;
        const period = this.progressPeriod || 'week';
        host.innerHTML = `
            <div class="mb-4">${this.renderPeriodTabs(period)}</div>
            ${this.renderProgressSkeleton()}
        `;
        this.bindProgressPeriodTabs(host, app);

        const token = app.state.tokens.access;
        const [statsResult, tonnageResult, summaryResult, historyResult] = await Promise.allSettled([
            API.get(`/workouts/history/stats?period=${period}`, token),
            API.get(`/workouts/tonnage?period=${period}`, token),
            API.get('/workouts/statistics', token),
            API.get('/workouts/history?limit=50', token),
        ]);

        if (this.route?.tab !== 'progress' || this.route?.sub === 'history' || this.route?.sub === 'muscles') return;
        if (this.progressPeriod !== period) return;
        if (!host.isConnected) return;

        const summary = statsResult.status === 'fulfilled' ? statsResult.value : null;
        const tonnage = tonnageResult.status === 'fulfilled' ? tonnageResult.value : null;
        const statistics = summaryResult.status === 'fulfilled' ? summaryResult.value : null;
        const history = historyResult.status === 'fulfilled' ? (historyResult.value?.sessions || []) : [];
        const completed = history.filter(session => session.status === 'completed' || !session.status);

        const records = (statistics?.personal_records || this.getPersonalRecords(completed))
            .map(record => this.normalizePersonalRecord(record))
            .filter(record => record.e1rm > 0 && record.weight_kg > 0 && record.reps > 0);
        const exerciseProgress = this.computeExerciseProgress(completed);

        this._progressData = { summary, tonnage, statistics, completed, records, exerciseProgress, period };

        host.innerHTML = `
            <div class="mb-4">${this.renderPeriodTabs(period)}</div>
            ${this.renderProgressKpis(summary, tonnage, period)}
            ${this.renderProgressChart(tonnage, period)}
            ${this.renderProgressRecords(records)}
            ${this.renderExerciseProgressList(exerciseProgress)}
        `;
        this.bindProgressPeriodTabs(host, app);

        host.querySelector('[data-progress-all-records]')?.addEventListener('click', (e) => {
            e.stopPropagation();
            this.renderPersonalRecords(host, app, records);
        });
        host.querySelectorAll('[data-progress-exercise]').forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                this.renderExerciseProgress(host, app, btn.dataset.exerciseName);
            });
        });
    },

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

    bindProgressPeriodTabs(host, app) {
        host.querySelectorAll('[data-progress-period]').forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                const next = btn.dataset.progressPeriod;
                if (!next || next === this.progressPeriod) return;
                this.progressPeriod = next;
                this.renderProgressOverview(host, app);
            });
        });
    },

    renderProgressKpis(summary, tonnage, period) {
        const workouts = Number(summary?.total_workouts || tonnage?.workouts_count || 0);
        const total = Number(summary?.total_tonnage_kg || tonnage?.total_tonnage_kg || 0);
        const duration = Number(summary?.total_duration_seconds || 0);
        const average = Number(summary?.avg_duration_seconds || 0);
        return `
            <div class="grid grid-cols-2 gap-2">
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
            <section class="glass mt-4 rounded-2xl p-4" aria-labelledby="progress-chart-title">
                <div class="flex items-start justify-between gap-3">
                    <div>
                        <h2 id="progress-chart-title" class="text-sm font-semibold text-surface-500 dark:text-surface-400">${PERIOD_TITLES[period] || PERIOD_TITLES.week}</h2>
                        <p class="mt-1 text-2xl font-bold tabular-nums">${Utils.formatTonnage(total)}</p>
                    </div>
                    ${delta === null || delta === undefined
                        ? '<span class="text-[11px] text-surface-400">Нет сравнения</span>'
                        : `<span class="rounded-lg px-2 py-1 text-[11px] font-semibold ${delta >= 0 ? 'bg-lime-500/10 text-lime-700 dark:text-lime-300' : 'bg-rose-500/10 text-rose-600 dark:text-rose-300'}">${delta >= 0 ? '+' : ''}${delta}%</span>`}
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

    renderProgressRecords(records) {
        return `
            <section class="mt-5" aria-labelledby="progress-records-title">
                <div class="mb-2 flex items-center justify-between gap-3">
                    <h2 id="progress-records-title" class="text-sm font-semibold text-surface-500 dark:text-surface-400">Личные рекорды</h2>
                    ${records.length > 3 ? '<button type="button" data-progress-all-records class="text-xs font-semibold text-lime-600 dark:text-lime-400">Все →</button>' : ''}
                </div>
                ${records.length === 0
                    ? '<div class="glass rounded-2xl p-4 text-sm text-surface-500 dark:text-surface-400">Рекорды появятся после тренировок с весами.</div>'
                    : `<div class="glass divide-y divide-surface-200/70 overflow-hidden rounded-2xl dark:divide-white/10">
                        ${records.slice(0, 5).map(record => `
                            <div class="flex items-center justify-between gap-3 p-3">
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
        return `
            <section class="mt-5" aria-labelledby="progress-exercises-title">
                <h2 id="progress-exercises-title" class="mb-2 text-sm font-semibold text-surface-500 dark:text-surface-400">Прогресс по упражнениям</h2>
                ${rows.length === 0
                    ? '<div class="glass rounded-2xl p-4 text-sm text-surface-500 dark:text-surface-400">Нужно хотя бы две тренировки с одним упражнением.</div>'
                    : `<div class="glass divide-y divide-surface-200/70 overflow-hidden rounded-2xl dark:divide-white/10">
                        ${rows.map(row => `
                            <button type="button" class="flex w-full items-center gap-3 p-3 text-left" data-progress-exercise data-exercise-name="${this.escapeHtml(row.name)}">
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

    async renderExerciseProgress(container, app, exerciseName) {
        if (!exerciseName) return;
        container.innerHTML = `
            <button type="button" data-exercise-back class="mb-3 flex h-11 items-center gap-2 text-sm font-semibold text-surface-500 dark:text-surface-400">
                <span aria-hidden="true">←</span> Прогресс
            </button>
            <div class="glass rounded-2xl p-4">${this.workoutSkeleton(4)}</div>
        `;
        const back = () => app.openWorkoutRoute ? app.openWorkoutRoute({ view: 'home' }) : this.renderProgressScreen(container, app);
        container.querySelector('[data-exercise-back]')?.addEventListener('click', (e) => {
            e.stopPropagation();
            back();
        });

        let data = null;
        try {
            data = await API.get(`/workouts/exercise-progress?exercise_name=${encodeURIComponent(exerciseName)}&limit=20`, app.state.tokens.access);
        } catch (error) {
            console.error('[Workouts] Exercise progress load error:', error);
        }
        if (!container.isConnected) return;

        if (!data) {
            container.innerHTML = Components.errorState('Не удалось загрузить прогресс упражнения', back);
            container.querySelector('[data-retry]')?.addEventListener('click', () => back());
            return;
        }

        const e1rmSeries = data.e1rm_series || [];
        const volumeSeries = data.volume_series || [];
        const best = (data.best_sets || [])[0] || null;
        const alert = data.progression_alert;

        container.innerHTML = `
            <button type="button" data-exercise-back class="mb-3 flex h-11 items-center gap-2 text-sm font-semibold text-surface-500 dark:text-surface-400">
                <span aria-hidden="true">←</span> Прогресс
            </button>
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
        container.querySelector('[data-exercise-back]')?.addEventListener('click', (e) => {
            e.stopPropagation();
            back();
        });
    },
};
