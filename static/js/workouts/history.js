/**
 * History screens: the session list (including sessions that only exist
 * locally until the queue syncs them), the separate statistics tab and the
 * session detail with the muscle load map, AI breakdown card and per-exercise
 * progression charts.
 *
 * Methods are mixed into the `Workouts` singleton, so `this` and every shared
 * helper resolve exactly as before.
 */
import { API } from '../api.js';
import { Components } from '../components.js';
import { Utils } from '../utils.js';
import { LOCAL_SESSION_KEY } from './constants.js';
import { createBodyMap } from './bodyMap.js';
import { resolveBodyMapGender } from './bodyMapGender.js';
import { exerciseZonePreviewHtml, fitZonePreviewSvgs, preloadMuscleZoneSvgs } from './muscleIcon.js';

const isCardioExercise = (exercise) => (exercise?.exercise_type || 'weight_reps') !== 'weight_reps';

const PERIOD_LABELS = { week: 'Неделя', month: 'Месяц', all: 'Всё время' };
const PERIOD_ORDER = ['all', 'month', 'week'];

const formatClock = (seconds) => {
    const total = Math.max(0, Math.round(Number(seconds) || 0));
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    return h > 0
        ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
        : `${m}:${String(s).padStart(2, '0')}`;
};

const formatKm = (meters) => {
    const km = (Number(meters) || 0) / 1000;
    return km > 0 ? `${Number(km.toFixed(2))} км` : '';
};

const formatPace = (seconds, meters) => {
    if (!seconds || !meters) return '';
    return `${formatClock(Math.round(seconds / (meters / 1000)))} /км`;
};

const cardioSetLine = (set) => {
    const parts = [];
    if (Number(set.duration_seconds) > 0) parts.push(formatClock(set.duration_seconds));
    const km = formatKm(set.distance_m);
    if (km) parts.push(km);
    const pace = formatPace(set.duration_seconds, set.distance_m);
    if (pace) parts.push(pace);
    return parts.join(' · ') || '—';
};

const cardioTotals = (exercises) => {
    let seconds = 0;
    let meters = 0;
    (exercises || []).forEach(ex => {
        if (!isCardioExercise(ex)) return;
        (ex.sets || []).forEach(set => {
            if (!set.is_completed) return;
            seconds += Number(set.duration_seconds) || 0;
            meters += Number(set.distance_m) || 0;
        });
    });
    return { seconds, meters };
};

const fmtNumber = (value) => {
    const number = Number(value || 0);
    if (!Number.isFinite(number)) return '0';
    const rounded = Math.round(number * 10) / 10;
    return rounded.toLocaleString('ru-RU', { maximumFractionDigits: 1 });
};

const fmtSignedPercent = (value) => {
    const number = Number(value);
    if (!Number.isFinite(number)) return '';
    return `${number >= 0 ? '+' : ''}${String(number).replace('.', ',')}%`;
};

const fmtShortDate = (value) => {
    if (!value) return '';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '';
    return date.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' }).replace('.', '');
};

const fmtLongDate = (value) => {
    if (!value) return '';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '';
    return date.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' }).replace(' г.', '');
};

export const historyMethods = {
    _historyDetailMap: null,
    _historyStatsRun: 0,
    historyStatsPeriod: 'all',

    destroyHistoryDetailMap() {
        if (this._historyDetailMap) {
            try {
                this._historyDetailMap.destroy();
            } catch (error) {
                console.warn('[Workouts] Failed to destroy history body map:', error);
            }
            this._historyDetailMap = null;
        }
    },

    renderHistorySkeleton() {
        return `
            <div class="space-y-3">
                <div class="h-10 rounded-xl bg-surface-100 dark:bg-white/5"></div>
                ${[1, 2, 3].map(() => `<div class="glass rounded-2xl p-4">${this.workoutSkeleton(3)}</div>`).join('')}
            </div>
        `;
    },

    renderHistoryStatsSkeleton() {
        return `
            <div class="space-y-3" aria-hidden="true">
                <div class="h-9 rounded-xl bg-surface-100 dark:bg-white/5"></div>
                <div class="glass rounded-2xl p-4">${this.workoutSkeleton(4)}</div>
                <div class="glass rounded-2xl p-4">${this.workoutSkeleton(4)}</div>
            </div>
        `;
    },

    renderHistoryTabs(activeTab = 'list') {
        const tabs = [
            ['list', 'Тренировки'],
            ['stats', 'Статистика'],
        ];
        return `
            <div class="history-tabs" role="tablist" aria-label="Разделы истории">
                ${tabs.map(([key, label]) => `
                    <button type="button" role="tab" data-history-tab="${key}"
                            aria-selected="${key === activeTab ? 'true' : 'false'}"
                            class="history-tabs__btn ${key === activeTab ? 'is-active' : ''}">${label}</button>
                `).join('')}
            </div>
        `;
    },

    bindHistoryTabs(container, app, activeTab = 'list') {
        container.querySelectorAll('[data-history-tab]').forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                const tab = btn.dataset.historyTab === 'stats' ? 'stats' : 'list';
                if (tab === activeTab) return;
                if (app?.openWorkoutRoute) {
                    app.openWorkoutRoute({ view: tab === 'stats' ? 'history-stats' : 'history' });
                    return;
                }
                if (tab === 'stats') this.renderHistoryStatsScreen(container, app);
                else this.renderHistory(container, app);
            });
        });
    },

    /**
     * Public history entry point. Renders the shared sub-screen frame with a
     * back button and fills its body with the list, the statistics tab or a
     * session detail.
     */
    async renderHistory(container, app, opts = {}) {
        this.app = app;
        this.stopWorkoutTimer();
        this.destroyHistoryDetailMap?.();
        const { embedded = false, detailId = null } = opts;

        if (embedded) {
            if (detailId != null) return this.renderHistoryDetail(container, app, detailId);
            return this.renderHistoryBody(container, app, opts);
        }

        if (this.route?.view === 'history-detail') {
            return this.renderHistoryDetailScreen(container, app, this.route.id);
        }
        if (this.route?.view === 'history-stats') {
            return this.renderHistoryStatsScreen(container, app);
        }

        const body = this.renderWorkoutsSubscreen(container, app, {
            title: 'История',
            backView: 'home',
            body: this.renderHistorySkeleton(),
        });
        if (!body) return;
        return this.renderHistoryBody(body, app, {
            ...opts,
            embedded: true,
            inSubscreen: true,
        });
    },

    async renderHistoryDetailScreen(container, app, sessionId) {
        const body = this.renderWorkoutsSubscreen(container, app, {
            title: 'Тренировка',
            backView: this.route?.backView || 'history',
            body: Components.loadingSpinner(),
        });
        if (!body) return;
        return this.renderHistoryDetail(body, app, sessionId, { subscreen: true });
    },

    // ── Statistics tab ─────────────────────────────────────────────────────

    async renderHistoryStatsScreen(container, app) {
        this.app = app;
        this.stopWorkoutTimer();
        this.destroyHistoryDetailMap?.();
        const body = this.renderWorkoutsSubscreen(container, app, {
            title: 'История',
            backView: 'home',
            body: '',
        });
        if (!body) return;
        body.innerHTML = `
            ${this.renderHistoryTabs('stats')}
            <div id="history-stats-content" class="history-stats-host">
                ${this.renderHistoryStatsSkeleton()}
            </div>
        `;
        this.bindHistoryTabs(body, app, 'stats');
        return this.loadHistoryStats(body, app, this.historyStatsPeriod || 'all');
    },

    async loadHistoryStats(host, app, period = 'all') {
        const nextPeriod = PERIOD_LABELS[period] ? period : 'all';
        this.historyStatsPeriod = nextPeriod;
        const content = host?.querySelector?.('#history-stats-content');
        if (!content) return;
        const run = (this._historyStatsRun = (this._historyStatsRun || 0) + 1);
        content.innerHTML = this.renderHistoryStatsSkeleton();

        const token = app?.state?.tokens?.access;
        const [statsResult, tonnageResult] = await Promise.allSettled([
            API.get(`/workouts/history/stats?period=${encodeURIComponent(nextPeriod)}`, token),
            API.get(`/workouts/tonnage?period=${encodeURIComponent(nextPeriod)}`, token),
        ]);
        if (run !== this._historyStatsRun || !content.isConnected) return;

        const stats = statsResult.status === 'fulfilled' ? statsResult.value : null;
        const tonnage = tonnageResult.status === 'fulfilled' ? tonnageResult.value : null;
        content.innerHTML = this.renderHistoryStatsContent({ stats, tonnage, period: nextPeriod });
        this.bindHistoryStatsEvents(content, app, host);
    },

    bindHistoryStatsEvents(content, app, host) {
        content.querySelectorAll('[data-history-stats-period]').forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                const next = btn.dataset.historyStatsPeriod;
                if (!PERIOD_LABELS[next] || next === this.historyStatsPeriod) return;
                this.loadHistoryStats(host, app, next);
            });
        });
        content.querySelectorAll('[data-history-stats-retry]').forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                this.loadHistoryStats(host, app, this.historyStatsPeriod || 'all');
            });
        });
        content.querySelectorAll('[data-role="tonnage-chart"]').forEach(chart => {
            this.bindTonnageChart?.(chart);
        });
    },

    renderHistoryStatsContent({ stats = null, tonnage = null, period = 'all' } = {}) {
        const periodLabel = PERIOD_LABELS[period] || PERIOD_LABELS.all;
        const failed = !stats && !tonnage;
        if (failed) {
            return `
                <div class="history-stats">
                    ${this.renderHistoryStatsPeriodTabs(period)}
                    ${Components.errorState('Не удалось загрузить статистику')}
                    <button type="button" data-history-stats-retry class="history-stats__retry">Повторить</button>
                </div>
            `;
        }

        const totalWorkouts = Number(stats?.total_workouts ?? tonnage?.workouts_count ?? 0);
        const totalTonnage = Number(stats?.total_tonnage_kg ?? tonnage?.total_tonnage_kg ?? 0);
        const totalTime = Number(stats?.total_duration_seconds ?? tonnage?.duration_seconds ?? 0);
        const avgTime = Number(stats?.avg_duration_seconds ?? tonnage?.avg_duration_seconds ?? 0);
        const completedSets = Number(stats?.completed_sets ?? tonnage?.sets_count ?? 0);
        const totalSets = Number(stats?.total_sets ?? completedSets);
        const setsPercent = totalSets > 0 ? Math.min(100, Math.round((completedSets / totalSets) * 100)) : 0;
        const cardioSeconds = Number(stats?.total_cardio_seconds ?? 0);
        const cardioMeters = Number(stats?.total_distance_m ?? 0);
        const rawDelta = tonnage?.delta_percent;
        const hasDelta = rawDelta !== null && rawDelta !== undefined && Number.isFinite(Number(rawDelta));
        const delta = hasDelta ? Number(rawDelta) : null;
        const deltaHtml = !hasDelta
            ? '<span class="history-stats-hero__delta is-neutral">Нет сравнения</span>'
            : (delta === 0
                ? '<span class="history-stats-hero__delta is-neutral">0% к прошлому</span>'
                : `<span class="history-stats-hero__delta ${delta > 0 ? 'is-up' : 'is-down'}">${delta > 0 ? '▲' : '▼'} ${fmtSignedPercent(delta)}</span>`);

        const breakdown = (tonnage?.breakdown || [])
            .filter(item => Number(item?.tonnage_kg) > 0)
            .slice(0, 6);
        const breakdownMax = Math.max(1, ...breakdown.map(item => Number(item.tonnage_kg) || 0));
        const breakdownHtml = breakdown.length ? `
            <section class="glass history-stats-breakdown" aria-labelledby="history-stats-breakdown-title">
                <div class="history-stats-section__head">
                    <h3 id="history-stats-breakdown-title" class="history-stats-section__title">По группам мышц</h3>
                    <span class="history-stats-section__caption">${periodLabel}</span>
                </div>
                <div class="history-stats-breakdown__rows">
                    ${breakdown.map(item => {
                        const value = Number(item.tonnage_kg) || 0;
                        const width = Math.max(4, Math.round((value / breakdownMax) * 100));
                        return `
                            <div class="history-stats-breakdown__row">
                                <div class="history-stats-breakdown__line">
                                    <span class="history-stats-breakdown__label">${this.escapeHtml(item.label || item.key || '')}</span>
                                    <span class="history-stats-breakdown__value">${Utils.formatTonnage(value)}</span>
                                </div>
                                <div class="history-stats-breakdown__bar"><span style="width: ${width}%"></span></div>
                            </div>
                        `;
                    }).join('')}
                </div>
            </section>
        ` : '';

        return `
            <div class="history-stats">
                ${this.renderHistoryStatsPeriodTabs(period)}
                <section class="glass history-stats-hero" aria-labelledby="history-stats-hero-title">
                    <div class="history-stats-hero__top">
                        <div class="min-w-0">
                            <p id="history-stats-hero-title" class="history-stats-hero__eyebrow">Тоннаж · ${periodLabel}</p>
                            <p class="history-stats-hero__value">${Utils.formatTonnage(totalTonnage, { forceTons: totalTonnage >= 1000 })}</p>
                        </div>
                        ${deltaHtml}
                    </div>
                    <div class="history-stats-grid">
                        <div class="history-stat">
                            <span class="history-stat__label">Тренировок</span>
                            <strong class="history-stat__value">${totalWorkouts}</strong>
                        </div>
                        <div class="history-stat">
                            <span class="history-stat__label">Общее время</span>
                            <strong class="history-stat__value">${Utils.formatDurationHuman(totalTime)}</strong>
                        </div>
                        <div class="history-stat">
                            <span class="history-stat__label">В среднем</span>
                            <strong class="history-stat__value">${Utils.formatDurationHuman(avgTime)}</strong>
                        </div>
                        <div class="history-stat">
                            <span class="history-stat__label">Подходы</span>
                            <strong class="history-stat__value">${completedSets}<small>/${totalSets}</small></strong>
                            <div class="history-stat__bar"><span style="width: ${setsPercent}%"></span></div>
                        </div>
                    </div>
                    ${(cardioSeconds || cardioMeters) ? `
                        <div class="history-stats-cardio">
                            <span class="history-stats-cardio__icon" aria-hidden="true">♥</span>
                            <div class="min-w-0">
                                <span class="history-stats-cardio__label">Кардио за период</span>
                                <strong class="history-stats-cardio__value">${cardioSeconds ? formatClock(cardioSeconds) : '—'}${cardioMeters ? ` · ${formatKm(cardioMeters)}` : ''}</strong>
                            </div>
                        </div>
                    ` : ''}
                </section>

                <section class="glass workouts-chart-card history-stats-chart" aria-labelledby="history-stats-chart-title">
                    <div class="history-stats-section__head">
                        <h3 id="history-stats-chart-title" class="history-stats-section__title">${period === 'all' ? 'Тоннаж по месяцам' : 'Тоннаж по дням'}</h3>
                        <span class="history-stats-section__caption">${periodLabel}</span>
                    </div>
                    <div class="mt-3">
                        ${Components.tonnageLineChart(tonnage?.series || [], { emptyText: 'Нет данных за период' })}
                    </div>
                </section>

                ${breakdownHtml}
            </div>
        `;
    },

    renderHistoryStatsPeriodTabs(period = 'all') {
        return `
            <div class="history-stats__periods workout-period-tabs" role="tablist" aria-label="Период статистики">
                ${PERIOD_ORDER.map(key => `
                    <button type="button" role="tab" data-history-stats-period="${key}"
                            aria-selected="${key === period ? 'true' : 'false'}"
                            class="workout-period-tab ${key === period ? 'is-active' : ''}">${PERIOD_LABELS[key]}</button>
                `).join('')}
            </div>
        `;
    },

    // ── Session list ───────────────────────────────────────────────────────

    async renderHistoryBody(container, app, { limit = 20, append = false, embedded = false, inSubscreen = false } = {}) {
        this.app = app;
        this.stopWorkoutTimer();
        this.destroyHistoryDetailMap?.();

        const historyState = this.historyState || {
            limit,
            total: 0,
            sessions: [],
            period: 'all',
            searchQuery: '',
        };
        if (!append) {
            historyState.limit = limit;
            historyState.period = historyState.period || 'all';
            historyState.searchQuery = historyState.searchQuery || '';
        }
        historyState.embedded = embedded || inSubscreen;
        this.historyState = historyState;

        let data;
        try {
            data = await API.get(`/workouts/history?limit=${historyState.limit}`, app.state.tokens.access);
        } catch (error) {
            console.error('[Workouts] History load error:', error);
            if (!append) container.innerHTML = Components.errorState('Ошибка загрузки истории');
            else this.renderHistoryList(container, app, historyState, true);
            return;
        }

        if (!data) {
            container.innerHTML = Components.errorState('Данные истории недоступны');
            return;
        }

        // Merge server sessions with local completed sessions waiting for sync.
        const localSessions = this.getLocalCompletedSessions();
        const serverSessions = (data?.sessions || []).slice();
        const serverSessionIds = new Set(serverSessions.map(s => String(s.id)));
        const uniqueLocalSessions = localSessions.filter(local => {
            const localId = String(local.id || local.key || '');
            return localId && !serverSessionIds.has(localId);
        });

        const allSessions = [...uniqueLocalSessions, ...serverSessions]
            .sort((a, b) => new Date(b.completed_at || b.started_at) - new Date(a.completed_at || a.started_at));

        historyState.sessions = allSessions;
        historyState.total = (data?.total || 0) + uniqueLocalSessions.length;
        historyState.hasLocalSessions = uniqueLocalSessions.length > 0;

        this.renderHistoryList(container, app, historyState, false);
    },

    // Get locally completed sessions from localStorage
    getLocalCompletedSessions() {
        const sessions = [];
        try {
            const keys = Object.keys(localStorage).filter(k => k.startsWith('completed_session_'));
            keys.forEach(key => {
                const session = JSON.parse(localStorage.getItem(key));
                if (session && session.status === 'completed') {
                    session._localOnly = true;
                    sessions.push(session);
                }
            });

            const localSessionRaw = localStorage.getItem(LOCAL_SESSION_KEY);
            if (localSessionRaw) {
                const localSession = JSON.parse(localSessionRaw);
                if (localSession && localSession.status === 'completed') {
                    localSession._localOnly = true;
                    sessions.push(localSession);
                }
            }
        } catch (err) {
            console.warn('[Workouts] Failed to read local completed sessions:', err);
        }
        return sessions;
    },

    renderHistoryList(container, app, historyState, failed = false) {
        const activeEl = document.activeElement;
        const searchInputId = 'history-search-input';
        const searchWasFocused = Boolean(activeEl && activeEl.id === searchInputId && container.contains(activeEl));
        const searchCaret = searchWasFocused ? activeEl.selectionStart : null;

        const allSessions = historyState.sessions || [];
        const period = historyState.period || 'all';
        const searchQuery = (historyState.searchQuery || '').trim();
        const searchNeedle = searchQuery.toLowerCase();

        // Filter sessions by period
        const now = new Date();
        let periodStart = null;
        if (period === 'week') {
            const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
            const dayOfWeek = today.getDay();
            const mondayOffset = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
            const weekStart = new Date(today);
            weekStart.setDate(today.getDate() + mondayOffset);
            weekStart.setHours(0, 0, 0, 0);
            periodStart = weekStart;
        } else if (period === 'month') {
            periodStart = new Date(now.getFullYear(), now.getMonth(), 1);
        }

        const filteredSessions = allSessions.filter(session => {
            const stamp = new Date(session.completed_at || session.started_at);
            if (periodStart && stamp < periodStart) return false;
            if (searchNeedle) {
                const nameMatch = (session.name || '').toLowerCase().includes(searchNeedle);
                const exerciseMatch = (session.exercises || []).some(ex =>
                    (ex.name || '').toLowerCase().includes(searchNeedle)
                );
                if (!nameMatch && !exerciseMatch) return false;
            }
            return true;
        });

        const hasMore = allSessions.length < (historyState.total || 0);
        this.recentSessions = filteredSessions.filter(s => s.status === 'completed');

        // Group by month, newest first (the merged list is already sorted).
        const monthGroups = new Map();
        filteredSessions.forEach(session => {
            const stamp = new Date(session.completed_at || session.started_at);
            let monthLabel = 'Без даты';
            if (!isNaN(stamp.getTime())) {
                monthLabel = stamp
                    .toLocaleDateString('ru-RU', { month: 'long', year: 'numeric' })
                    .replace(/\s*г\.$/, '');
            }
            if (!monthGroups.has(monthLabel)) monthGroups.set(monthLabel, []);
            monthGroups.get(monthLabel).push(session);
        });

        const statusLabel = (status, isLocalOnly) => {
            if (isLocalOnly) return 'Ожидает синхронизации';
            return status === 'completed' ? 'Завершена' : status === 'cancelled' ? 'Отменена' : 'Активна';
        };

        const buildExercisePreview = (session) => {
            const names = [...new Set((session.exercises || []).map(ex => (ex.name || '').trim()).filter(Boolean))];
            if (!names.length) return 'Без упражнений';
            const shown = names.slice(0, 3);
            const more = names.length > 3 ? ` + ещё ${names.length - 3}` : '';
            return `${shown.join(' · ')}${more}`;
        };

        const monthBlocks = [...monthGroups.entries()].map(([monthLabel, items]) => {
            items.sort((a, b) => new Date(b.completed_at || b.started_at) - new Date(a.completed_at || a.started_at));
            const count = items.length;
            const cards = items.map(session => {
                const metrics = this.getWorkoutMetrics(session);
                const stamp = new Date(session.completed_at || session.started_at);
                const hasValidDate = !isNaN(stamp.getTime());
                const isLocalOnly = session._localOnly === true;
                const completed = Number(metrics.completed) || 0;
                const total = Number(metrics.total) || 0;
                const setsLabel = total > 0 && completed !== total
                    ? `${completed}/${total} подх.`
                    : `${completed} ${Utils.pluralize(completed, 'подход', 'подхода', 'подходов')}`;
                const cardio = cardioTotals(session.exercises);
                // Real progress is the heaviest working set, not summed tonnage:
                // 70 kg -> 75 kg on the bench is the number that matters.
                let bestWorkingSet = null;
                (session.exercises || []).forEach(ex => {
                    (ex.sets || []).forEach(set => {
                        if (!set.is_completed || set.set_type === 'warmup') return;
                        const weight = Number(set.weight_kg) || 0;
                        const reps = Number(set.reps) || 0;
                        if (weight <= 0 || reps <= 0) return;
                        if (!bestWorkingSet
                            || weight > bestWorkingSet.weight
                            || (weight === bestWorkingSet.weight && reps > bestWorkingSet.reps)) {
                            bestWorkingSet = { weight, reps };
                        }
                    });
                });
                const loadLabel = bestWorkingSet
                    ? `${fmtNumber(bestWorkingSet.weight)} кг × ${bestWorkingSet.reps}`
                    : (cardio.seconds || cardio.meters
                        ? [cardio.seconds ? formatClock(cardio.seconds) : '', cardio.meters ? formatKm(cardio.meters) : ''].filter(Boolean).join(' · ')
                        : (metrics.tonnage > 0 ? `${Math.round(metrics.tonnage).toLocaleString('ru-RU')} кг` : '—'));
                const analyzable = (session.status === 'completed' || !session.status)
                    && completed > 0
                    && !isNaN(parseInt(session.id))
                    && !isLocalOnly;
                const statusChip = isLocalOnly
                    ? `<span class="history-card__status is-pending">${statusLabel(session.status, true)}</span>`
                    : (session.status && session.status !== 'completed'
                        ? `<span class="history-card__status">${statusLabel(session.status)}</span>`
                        : '');
                const day = hasValidDate ? String(stamp.getDate()).padStart(2, '0') : '—';
                const monthShort = hasValidDate
                    ? stamp.toLocaleDateString('ru-RU', { month: 'short' }).replace('.', '')
                    : '';
                const time = hasValidDate ? Utils.formatTime(stamp.toISOString()) : '';
                const metaParts = [
                    time,
                    Utils.formatDurationHuman(session.duration_seconds || 0),
                    setsLabel,
                ].filter(Boolean);
                const fullNames = (session.exercises || []).map(ex => ex.name).filter(Boolean).join(' · ');

                return `
                    <article class="glass history-card btn-press" data-action="open-history-session"
                             data-session-id="${session.id}" role="button" tabindex="0"
                             aria-label="${this.escapeHtml(session.name || 'Тренировка')}">
                        <div class="history-card__date" aria-hidden="true">
                            <span class="history-card__day">${day}</span>
                            <span class="history-card__month">${monthShort}</span>
                        </div>
                        <div class="history-card__body">
                            <div class="history-card__row">
                                <h4 class="history-card__title" title="${this.escapeHtml(session.name || 'Тренировка')}">${this.escapeHtml(session.name || 'Тренировка')}</h4>
                                <span class="history-card__load">${this.escapeHtml(loadLabel)}</span>
                            </div>
                            <p class="history-card__meta">
                                ${metaParts.map(part => `<span>${this.escapeHtml(part)}</span>`).join('')}
                                ${statusChip}
                            </p>
                            <div class="history-card__footer">
                                <p class="history-card__exercises" title="${this.escapeHtml(fullNames || 'Без упражнений')}">${this.escapeHtml(buildExercisePreview(session))}</p>
                                ${analyzable ? `
                                    <button type="button" data-action="history-analyze-ai" data-session-id="${session.id}"
                                            class="history-ai-btn ${session.has_ai_analysis ? 'is-ready' : ''}"
                                            aria-label="${session.has_ai_analysis ? 'Пересчитать ИИ-разбор' : 'Сделать ИИ-разбор'}">
                                        <span aria-hidden="true">✦</span>
                                        <span>${session.has_ai_analysis ? 'Пересчитать' : 'Разобрать'}</span>
                                    </button>
                                ` : ''}
                            </div>
                        </div>
                    </article>
                `;
            }).join('');

            return `
                <section class="history-month">
                    <h3 class="history-month__title">
                        <span>${this.escapeHtml(monthLabel)}</span>
                        <span class="history-month__count">${count} ${Utils.pluralize(count, 'тренировка', 'тренировки', 'тренировок')}</span>
                    </h3>
                    <div class="history-month__list">${cards}</div>
                </section>
            `;
        }).join('');

        const html = `
            <div class="history-page">
                ${this.renderHistoryTabs('list')}
                <div class="history-toolbar">
                    <div class="history-search">
                        <svg class="history-search__icon" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"/>
                        </svg>
                        <input type="search" id="${searchInputId}" placeholder="Поиск по названию или упражнению…"
                               value="${this.escapeHtml(historyState.searchQuery || '')}"
                               aria-label="Поиск тренировок">
                    </div>
                    <div class="history-periods" role="tablist" aria-label="Период">
                        ${PERIOD_ORDER.map(key => `
                            <button type="button" role="tab" aria-selected="${key === period ? 'true' : 'false'}"
                                    data-period="${key}" class="history-period-chip ${key === period ? 'is-active' : ''}">${PERIOD_LABELS[key]}</button>
                        `).join('')}
                    </div>
                </div>

                ${failed
                    ? '<div class="history-notice is-warning">Не удалось обновить список, показаны ранее загруженные данные</div>'
                    : ''}

                ${historyState.hasLocalSessions ? `
                    <div class="history-notice is-warning">
                        <span aria-hidden="true">⏳</span>
                        <span>Некоторые тренировки ожидают синхронизации с сервером</span>
                    </div>
                ` : ''}

                ${filteredSessions.length === 0
                    ? `<div class="history-empty">
                            <div class="history-empty__icon" aria-hidden="true">${searchQuery ? '🔍' : '🏋️'}</div>
                            <p class="history-empty__title">${searchQuery ? 'Ничего не найдено' : 'Пока нет тренировок'}</p>
                            <p class="history-empty__hint">${searchQuery ? 'Попробуйте изменить запрос или период.' : 'Завершите первую тренировку — она появится здесь.'}</p>
                       </div>`
                    : `<div class="history-months">${monthBlocks}</div>
                       ${hasMore ? '<button type="button" data-action="history-load-more" class="history-load-more">Показать ещё</button>' : ''}`}
            </div>
        `;

        container.innerHTML = html;
        this.bindHistoryTabs(container, app, 'list');

        const searchInput = container.querySelector(`#${searchInputId}`);
        if (searchInput) {
            if (searchWasFocused) {
                searchInput.focus();
                if (searchCaret != null) {
                    try { searchInput.setSelectionRange(searchCaret, searchCaret); } catch (error) { /* search inputs may restrict caret */ }
                }
            }
            let debounceTimer = null;
            searchInput.addEventListener('input', (e) => {
                clearTimeout(debounceTimer);
                debounceTimer = setTimeout(() => {
                    historyState.searchQuery = e.target.value;
                    this.renderHistoryList(container, app, historyState, false);
                }, 250);
            });
        }

        container.querySelectorAll('button[data-period]').forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                const newPeriod = btn.dataset.period;
                if (!PERIOD_LABELS[newPeriod] || newPeriod === historyState.period) return;
                historyState.period = newPeriod;
                this.renderHistoryList(container, app, historyState, false);
            });
        });

        container.querySelectorAll('[data-action="history-analyze-ai"]').forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                const target = e.currentTarget;
                const sessionId = parseInt(target.dataset.sessionId, 10);
                if (!isNaN(sessionId)) {
                    this.analyzeWorkout(app, sessionId, {
                        force: target.classList.contains('is-ready'),
                    });
                }
            });
        });

        container.querySelectorAll('[data-action="open-history-session"]').forEach(card => {
            const openCard = (e) => {
                e.stopPropagation();
                const sessionId = parseInt(card.dataset.sessionId, 10);
                if (isNaN(sessionId)) return;
                if (historyState.embedded && app.openWorkoutRoute) {
                    // Keep the detail addressable: the URL becomes
                    // #workouts/history/<id>, so back and refresh work.
                    app.openWorkoutRoute({ view: 'history-detail', id: sessionId });
                    return;
                }
                this.renderHistoryDetail(container, app, sessionId);
            };
            card.addEventListener('click', openCard);
            card.addEventListener('keydown', (e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    openCard(e);
                }
            });
        });

        container.querySelector('[data-action="history-load-more"]')?.addEventListener('click', (e) => {
            e.stopPropagation();
            historyState.limit += 20;
            this.renderHistory(container, app, {
                limit: historyState.limit,
                append: true,
                embedded: historyState.embedded === true,
            });
        });
    },

    // ── Session detail ─────────────────────────────────────────────────────

    async renderHistoryDetail(container, app, sessionId, { subscreen = false } = {}) {
        if (!container) {
            console.error('[Workouts] renderHistoryDetail: container is null/undefined');
            return;
        }
        this.app = app;
        this.stopWorkoutTimer();
        this.destroyHistoryDetailMap?.();
        container.innerHTML = Components.loadingSpinner();

        const token = app.state.tokens.access;
        const [detailResult, metaResult] = await Promise.allSettled([
            API.get(`/workouts/history/${sessionId}`, token),
            API.get('/workouts/exercises/meta', token),
        ]);

        if (detailResult.status !== 'fulfilled' || !detailResult.value) {
            console.error('[Workouts] History detail load error:', detailResult.reason);
            container.innerHTML = Components.errorState('Ошибка загрузки тренировки');
            return;
        }
        const detail = detailResult.value;
        const meta = metaResult.status === 'fulfilled' ? (metaResult.value || {}) : {};
        if (metaResult.status !== 'fulfilled') {
            console.warn('[Workouts] Exercise meta load failed for history detail:', metaResult.reason);
        }
        const gender = resolveBodyMapGender(app);

        const metrics = detail.metrics || {};
        const statusLabel = detail.status === 'completed' ? 'Завершена' : detail.status === 'cancelled' ? 'Отменена' : 'Активна';
        const statusClass = detail.status === 'cancelled' ? 'is-cancelled' : detail.status === 'active' ? 'is-active' : 'is-done';

        const getEquipmentFromNotes = (notes) => {
            if (!notes) return null;
            const parts = notes.split('/');
            if (parts.length >= 2) {
                return parts[1].split('|')[0].trim();
            }
            return null;
        };
        const isBodyweight = (exercise) => getEquipmentFromNotes(exercise.notes) === 'bodyweight';

        const formatSetLoad = (set, exercise) => {
            if (isCardioExercise(exercise)) return cardioSetLine(set);
            const w = Number(set.weight_kg) || 0;
            const r = set.reps ?? '—';
            return w > 0 ? `${fmtNumber(w)} кг × ${r}` : `${r} повт.`;
        };
        const formatE1RM = (exercise) => {
            if (isBodyweight(exercise)) return '—';
            const e1rm = Math.round(exercise.best_e1rm || 0);
            return e1rm > 0 ? `${e1rm} кг` : '—';
        };
        // ── Muscle load hero ────────────────────────────────────────────────
        const muscleLoad = detail.muscle_load || { groups: {}, regions: {} };
        const loadedGroups = Object.entries(muscleLoad.groups || {})
            .filter(([, data]) => Number(data?.stimulus_sets) > 0)
            .sort((a, b) => Number(b[1].stimulus_sets) - Number(a[1].stimulus_sets));
        const groupLabel = (group) => meta.muscle_groups?.[group] || group || '';
        const regionLabel = (region) => meta.muscle_regions?.[region]?.label || region || '';
        const stimulusLabel = (value) => {
            const number = Number(value) || 0;
            const unit = Math.abs(number - Math.round(number)) > 0.01
                ? 'стимул-подхода'
                : Utils.pluralize(Math.round(number), 'стимул-подход', 'стимул-подхода', 'стимул-подходов');
            return `${fmtNumber(number)} ${unit}`;
        };
        const groupChips = loadedGroups.map(([group, data]) => `
            <button type="button" class="history-hero__chip" data-history-muscle-group="${this.escapeHtml(group)}" aria-pressed="true" aria-expanded="false">
                <span>${this.escapeHtml(groupLabel(group))}</span>
                <em>${stimulusLabel(data.stimulus_sets)}</em>
            </button>
        `).join('');

        const tonnageKg = Number(metrics.tonnage_kg) || 0;
        const tonnageLabel = tonnageKg >= 1000
            ? Utils.formatTonnage(tonnageKg, { forceTons: true })
            : `${Math.round(tonnageKg).toLocaleString('ru-RU')} кг`;
        const bestSet = detail.best_set || null;
        const bestSetLabel = bestSet && Number(bestSet.weight_kg) > 0
            ? `${fmtNumber(bestSet.weight_kg)} кг${bestSet.reps ? ` × ${bestSet.reps}` : ''}`
            : '—';
        const focusGroup = loadedGroups[0]?.[0] || null;
        const focusGroupData = focusGroup ? (muscleLoad.groups?.[focusGroup] || {}) : null;

        const durationLabel = Utils.formatDurationHuman(metrics.duration_seconds || 0);
        const setsDone = Number(metrics.completed_sets) || 0;
        const setsTotal = Number(metrics.total_sets) || 0;
        const completion = Math.max(0, Math.min(100, Number(metrics.completion_percent) || 0));
        const cardioSeconds = Number(metrics.cardio_duration_seconds) || 0;
        const cardioMeters = Number(metrics.cardio_distance_m) || 0;
        const hasCardio = cardioSeconds > 0 || cardioMeters > 0;
        const hasStrengthLoad = loadedGroups.length > 0;

        const muscleLegend = `
            <div class="history-hero__legend" aria-label="Шкала стимула за тренировку">
                <div class="history-hero__legend-row">
                    <span class="history-hero__legend-title">Стимул-подходы</span>
                    <span class="history-hero__legend-item"><i style="background: var(--bm-level-0-color)"></i>0</span>
                    <span class="history-hero__legend-item" title="1–4 стимул-подхода"><i style="background: var(--bm-level-1-color)"></i>1–4</span>
                    <span class="history-hero__legend-item" title="5–8 стимул-подходов"><i style="background: var(--bm-level-2-color)"></i>5–8</span>
                    <span class="history-hero__legend-item" title="9–12 стимул-подходов"><i style="background: var(--bm-level-3-color)"></i>9–12</span>
                    <span class="history-hero__legend-item" title="13 и больше стимул-подходов"><i style="background: var(--bm-level-4-color)"></i>13+</span>
                </div>
                <p class="history-hero__legend-hint">1 рабочий подход в целевой мышце = 1 стимул-подход, синергист = 0,5</p>
            </div>
        `;

        // ── Exercise cards ──────────────────────────────────────────────────
        const exercises = detail.exercises || [];
        await preloadMuscleZoneSvgs(
            exercises.map(ex => ({ ...ex, muscle_targets: Array.isArray(ex.muscle_targets) ? ex.muscle_targets : [] })),
            meta,
            gender,
        );

        const trendSummary = (series, unit = 'кг') => {
            const cleaned = (Array.isArray(series) ? series : [])
                .map(point => ({ ...point, value: Number(point?.value) }))
                .filter(point => Number.isFinite(point.value) && point.value > 0);
            const currentIndex = cleaned.findIndex(point => String(point.session_id) === String(detail.id));
            const index = currentIndex >= 0 ? currentIndex : cleaned.length - 1;
            const current = index >= 0 ? cleaned[index] : null;
            const previous = index > 0 ? cleaned[index - 1] : null;
            let deltaText = '';
            let deltaDir = 'flat';
            if (current && previous && previous.value > 0) {
                const diff = current.value - previous.value;
                const pct = Math.round((diff / previous.value) * 1000) / 10;
                deltaDir = diff > 0 ? 'up' : diff < 0 ? 'down' : 'flat';
                deltaText = diff === 0
                    ? 'без изменений'
                    : `${diff > 0 ? '↑' : '↓'} ${diff > 0 ? '+' : ''}${fmtNumber(diff)} ${unit}${pct !== 0 ? ` · ${fmtSignedPercent(pct)}` : ''}`;
            } else if (current) {
                deltaText = 'первая тренировка';
            }
            const first = cleaned[0];
            const last = cleaned[cleaned.length - 1];
            const range = first && last
                ? (cleaned.length > 1
                    ? `${fmtShortDate(first.timestamp)} — ${fmtShortDate(last.timestamp)}`
                    : fmtShortDate(first.timestamp))
                : '';
            return {
                points: cleaned,
                current,
                deltaText,
                deltaDir,
                count: cleaned.length,
                range,
                chart: cleaned.length >= 2
                    ? Components.exerciseTrendChart(cleaned, { unit, currentSessionId: detail.id, height: 80 })
                    : `<div class="history-trend-empty">${cleaned.length === 1 ? 'Это первая тренировка с таким результатом — график появится после следующей.' : 'Пока нет данных для графика.'}</div>`,
            };
        };

        const buildExerciseCard = (exercise) => {
            const cardio = isCardioExercise(exercise);
            const bw = isBodyweight(exercise);
            const targets = Array.isArray(exercise.muscle_targets) ? exercise.muscle_targets : [];
            const zoneHtml = exerciseZonePreviewHtml(
                { ...exercise, muscle_targets: targets },
                meta,
                { gender, className: 'history-exercise-card__zone-preview' },
            );

            const primaryGroups = [...new Set(targets.filter(t => (t.role || 'primary') === 'primary').map(t => t.muscle_group).filter(Boolean))];
            const secondaryGroups = [...new Set(
                targets.filter(t => t.role === 'secondary').map(t => t.muscle_group).filter(Boolean),
            )].filter(group => !primaryGroups.includes(group));
            const muscleParts = [];
            if (primaryGroups.length) muscleParts.push(primaryGroups.map(groupLabel).join(' · '));
            if (secondaryGroups.length) muscleParts.push(`синергисты: ${secondaryGroups.map(groupLabel).join(', ')}`);
            const muscleSub = muscleParts.join(' · ');

            const seconds = Number(exercise.cardio_duration_seconds)
                || (exercise.sets || []).reduce((sum, s) => sum + (Number(s.duration_seconds) || 0), 0);
            const meters = Number(exercise.cardio_distance_m)
                || (exercise.sets || []).reduce((sum, s) => sum + (Number(s.distance_m) || 0), 0);
            const cardioHead = [seconds ? formatClock(seconds) : '', formatKm(meters)].filter(Boolean).join(' · ') || '—';

            const substitutedBy = exercise.substituted_by_id != null
                ? exercises.find((item) => String(item.id) === String(exercise.substituted_by_id))
                : null;
            const substitutedFor = exercise.substituted_for_id != null
                ? exercises.find((item) => String(item.id) === String(exercise.substituted_for_id))
                : null;
            const substitutionNote = substitutedBy
                ? `<div class="history-exercise-card__note">Заменено на «${this.escapeHtml(substitutedBy.name)}» после ${exercise.completed_sets} ${exercise.completed_sets === 1 ? 'подхода' : 'подходов'}</div>`
                : (substitutedFor
                    ? `<div class="history-exercise-card__note">Замена оставшихся подходов: «${this.escapeHtml(substitutedFor.name)}»</div>`
                    : '');

            const workingWeight = Number(exercise.working_weight_kg) || Number(exercise.best_set?.weight_kg) || 0;
            const workingReps = Number(exercise.working_weight_reps) || Number(exercise.best_set?.reps) || 0;

            const metricCells = cardio
                ? [
                    ['Подходы', `${exercise.completed_sets || 0}/${exercise.total_sets || 0}`],
                    ['Время', seconds ? formatClock(seconds) : '—'],
                    ['Дистанция', formatKm(meters) || '—'],
                ]
                : [
                    ['Подходы', `${exercise.completed_sets || 0}/${exercise.total_sets || 0}`],
                    ['Повторы', exercise.reps || 0],
                    ['≈1 ПМ', formatE1RM(exercise)],
                ];

            let trendHtml = '';
            let weightDeltaHtml = '';
            if (!cardio && !bw) {
                const weightTrend = trendSummary(exercise.weight_series, 'кг');
                const e1rmTrend = trendSummary(exercise.e1rm_series, 'кг');
                const tonnageTrend = trendSummary(exercise.tonnage_series, 'кг');
                const trends = { weight: weightTrend, e1rm: e1rmTrend, tonnage: tonnageTrend };
                const trendLabels = { weight: 'Рабочий вес', e1rm: '≈1 ПМ', tonnage: 'Тоннаж' };
                const seriesKinds = ['weight', 'e1rm', 'tonnage'].filter(kind => trends[kind].points.length > 0);
                const chartKinds = seriesKinds.filter(kind => trends[kind].points.length >= 2);
                const defaultKind = chartKinds.includes('weight')
                    ? 'weight'
                    : (chartKinds[0] || seriesKinds[0] || 'weight');

                if (!seriesKinds.length) {
                    trendHtml = `
                        <div class="history-exercise-trend history-exercise-trend--empty">
                            <div class="history-exercise-trend__foot">
                                <span class="history-exercise-trend__foot-text">Пока нет истории повторений</span>
                                <button type="button" data-action="view-exercise-progress" data-exercise-name="${this.escapeHtml(exercise.name)}"
                                        class="history-exercise-trend__link">Вся динамика →</button>
                            </div>
                        </div>
                    `;
                } else {
                    const activeTrend = trends[defaultKind];
                    const deltaClass = activeTrend.deltaDir === 'up' ? 'is-up' : activeTrend.deltaDir === 'down' ? 'is-down' : 'is-flat';
                    if (weightTrend.current) {
                        weightDeltaHtml = `<span class="history-exercise-card__focus-delta ${deltaClass}">${this.escapeHtml(weightTrend.deltaText)}</span>`;
                    }
                    const tabData = (trend) => {
                        const foot = [
                            trend.count ? `${trend.count} ${Utils.pluralize(trend.count, 'тренировка', 'тренировки', 'тренировок')}` : '',
                            trend.range,
                        ].filter(Boolean).join(' · ');
                        return `data-current-value="${this.escapeHtml(trend.current ? `${fmtNumber(trend.current.value)} кг` : '—')}"
                                data-delta-text="${this.escapeHtml(trend.deltaText)}"
                                data-delta-dir="${this.escapeHtml(trend.deltaDir)}"
                                data-trend-foot="${this.escapeHtml(foot)}"`;
                    };
                    const tabsHtml = seriesKinds.length >= 2
                        ? `<div class="history-exercise-trend__tabs" role="tablist" aria-label="Показатель динамики">
                                ${seriesKinds.map(kind => `
                                    <button type="button" role="tab" data-exercise-trend-tab="${kind}"
                                            class="${defaultKind === kind ? 'is-active' : ''}"
                                            aria-selected="${defaultKind === kind ? 'true' : 'false'}" ${tabData(trends[kind])}>${trendLabels[kind]}</button>
                                `).join('')}
                           </div>`
                        : `<span class="history-exercise-trend__title">${trendLabels[defaultKind]}</span>`;
                    const footText = [
                        activeTrend.count ? `${activeTrend.count} ${Utils.pluralize(activeTrend.count, 'тренировка', 'тренировки', 'тренировок')}` : '',
                        activeTrend.range,
                    ].filter(Boolean).join(' · ');
                    trendHtml = `
                        <div class="history-exercise-trend">
                            <div class="history-exercise-trend__head">
                                ${tabsHtml}
                                <div class="history-exercise-trend__current">
                                    <strong class="history-exercise-trend__value" data-exercise-trend-value>${activeTrend.current ? `${fmtNumber(activeTrend.current.value)} кг` : '—'}</strong>
                                    <span class="history-exercise-trend__delta ${deltaClass}" data-exercise-trend-delta>${this.escapeHtml(activeTrend.deltaText)}</span>
                                </div>
                            </div>
                            <div class="history-exercise-trend__panels">
                                ${seriesKinds.map(kind => `
                                    <div data-exercise-trend-panel="${kind}" ${defaultKind === kind ? '' : 'hidden'}>${trends[kind].chart}</div>
                                `).join('')}
                            </div>
                            <div class="history-exercise-trend__foot">
                                <span class="history-exercise-trend__foot-text" data-exercise-trend-foot>${this.escapeHtml(footText)}</span>
                                <button type="button" data-action="view-exercise-progress" data-exercise-name="${this.escapeHtml(exercise.name)}"
                                        class="history-exercise-trend__link">Вся динамика →</button>
                            </div>
                        </div>
                    `;
                }
            }

            let focusHtml = '';
            if (cardio) {
                focusHtml = `
                    <span class="history-exercise-card__focus-label">Кардио</span>
                    <div class="history-exercise-card__focus-main">
                        <span class="history-exercise-card__focus-line">
                            <strong class="history-exercise-card__focus-value">${this.escapeHtml(cardioHead)}</strong>
                        </span>
                    </div>
                `;
            } else if (bw) {
                focusHtml = `
                    <span class="history-exercise-card__focus-label">Своим весом</span>
                    <div class="history-exercise-card__focus-main">
                        <span class="history-exercise-card__focus-line">
                            <strong class="history-exercise-card__focus-value">${this.escapeHtml(String(exercise.reps || 0))} повт.</strong>
                        </span>
                    </div>
                `;
            } else {
                focusHtml = `
                    <span class="history-exercise-card__focus-label">Рабочий вес</span>
                    <div class="history-exercise-card__focus-main">
                        <span class="history-exercise-card__focus-line">
                            <strong class="history-exercise-card__focus-value">${workingWeight > 0 ? `${fmtNumber(workingWeight)} кг` : '—'}</strong>
                            ${workingWeight > 0 && workingReps ? `<span class="history-exercise-card__focus-reps">× ${workingReps}</span>` : ''}
                        </span>
                        ${weightDeltaHtml}
                    </div>
                `;
            }

            const setRows = [...(exercise.sets || [])]
                .sort((a, b) => a.set_number - b.set_number)
                .map((set, setIndex, arr) => {
                    const restSeconds = Number(set.rest_time_seconds);
                    const hasRest = set.rest_time_seconds != null && restSeconds > 0 && setIndex < arr.length - 1;
                    const restChip = hasRest ? `
                        <span class="history-set-row__rest" title="Отдых перед следующим подходом">
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 2"/><path d="M9 2h6"/></svg>
                            ${this.escapeHtml(this.formatTimer(restSeconds))}
                        </span>` : '';
                    return `
                        <div class="history-set-row ${set.is_completed ? '' : 'is-skipped'}">
                            <span class="history-set-row__num">${set.set_number}</span>
                            <span class="history-set-row__load">${this.escapeHtml(formatSetLoad(set, exercise))}</span>
                            <span class="history-set-row__meta">
                                ${set.rpe ? `<span class="history-set-row__rpe">RPE ${this.escapeHtml(set.rpe)}</span>` : ''}
                                ${restChip}
                            </span>
                        </div>
                    `;
                }).join('');

            return `
                <article class="glass history-exercise-card">
                    <div class="history-exercise-card__hero">
                        ${zoneHtml ? `<div class="history-exercise-card__zone">${zoneHtml}</div>` : ''}
                        <div class="history-exercise-card__summary">
                            <div class="history-exercise-card__title-wrap">
                                <h4 class="history-exercise-card__title" title="${this.escapeHtml(exercise.name)}">${this.escapeHtml(exercise.name)}</h4>
                                ${muscleSub ? `<p class="history-exercise-card__muscles" title="${this.escapeHtml(muscleSub)}">${this.escapeHtml(muscleSub)}</p>` : ''}
                            </div>
                            <div class="history-exercise-card__focus">${focusHtml}</div>
                            <div class="history-exercise-card__metrics">
                                ${metricCells.map(([label, value]) => `
                                    <div class="history-exercise-metric">
                                        <span class="history-exercise-metric__label">${label}</span>
                                        <strong class="history-exercise-metric__value">${this.escapeHtml(String(value))}</strong>
                                    </div>
                                `).join('')}
                            </div>
                        </div>
                    </div>
                    ${substitutionNote}

                    ${trendHtml}

                    ${setRows ? `<div class="history-exercise-sets" aria-label="Подходы">${setRows}</div>` : ''}
                </article>
            `;
        };

        const exerciseBlocks = exercises.map(buildExerciseCard).join('');

        const deletable = detail.status !== 'active' && !isNaN(parseInt(detail.id));
        const deleteButton = deletable
            ? `<button type="button" data-action="delete-session" data-session-id="${detail.id}"
                    class="history-delete-btn"
                    aria-label="Удалить тренировку" title="Удалить тренировку">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true">
                        <path d="M6 6l12 12M18 6L6 18"/>
                    </svg>
               </button>`
            : '';
        if (subscreen) {
            const shell = container.closest('.workouts-page');
            const titleEl = shell?.querySelector('[data-subscreen-title]');
            if (titleEl) titleEl.textContent = detail.name || 'Тренировка';
            const actionEl = shell?.querySelector('[data-subscreen-action]');
            if (actionEl) actionEl.innerHTML = deleteButton;
        }

        container.innerHTML = `
            <div class="history-detail ${subscreen ? '' : 'p-4'}">
                ${subscreen ? '' : `
                <div class="flex items-center gap-3 mb-4">
                    <button data-action="history-detail-back" class="text-surface-500 hover:text-surface-900 text-lg" aria-label="Назад">←</button>
                    <h2 class="text-xl font-bold truncate flex-1" title="${this.escapeHtml(detail.name || 'Тренировка')}">${this.escapeHtml(detail.name || 'Тренировка')}</h2>
                    ${deleteButton}
                </div>
                `}

                <div class="history-detail__meta">
                    <span class="history-detail__date">${detail.completed_at
                        ? `${fmtLongDate(detail.completed_at)} · ${Utils.formatTime(detail.completed_at)}`
                        : 'Дата завершения не указана'}</span>
                    <span class="history-status ${statusClass}">${statusLabel}</span>
                </div>

                <section class="glass history-hero body-map" aria-labelledby="history-hero-title">
                    <div class="history-hero__top">
                        <div class="min-w-0">
                            <p class="history-hero__eyebrow">Нагрузка мышц</p>
                            <h2 id="history-hero-title" class="history-hero__title">Что проработали</h2>
                        </div>
                        <div class="history-toggle" role="group" aria-label="Вид тела">
                            <button type="button" data-history-muscle-view="front" class="is-active" aria-pressed="true">Спереди</button>
                            <button type="button" data-history-muscle-view="back" aria-pressed="false">Сзади</button>
                        </div>
                    </div>

                    <div class="history-hero__stage">
                        <div id="session-muscle-map" class="history-hero__map"></div>
                        ${hasStrengthLoad ? '' : `<p class="history-hero__map-note">${hasCardio ? 'Силовой нагрузки на мышцы нет — это кардио.' : 'Мышцы для этой тренировки не определены.'}</p>`}
                    </div>

                    ${hasStrengthLoad && focusGroup ? `
                    <button type="button" class="history-hero__focus" data-history-focus-toggle aria-expanded="false" aria-controls="session-muscle-selection">
                        <span class="history-hero__focus-dot" aria-hidden="true"></span>
                        <span class="history-hero__focus-body">
                            <span class="history-hero__focus-eyebrow">Фокус тренировки</span>
                            <span class="history-hero__focus-line">
                                <strong class="history-hero__focus-title" data-history-focus-title>${this.escapeHtml(groupLabel(focusGroup))}</strong>
                                <span class="history-hero__focus-value" data-history-focus-value>${this.escapeHtml(stimulusLabel(focusGroupData?.stimulus_sets))}</span>
                            </span>
                        </span>
                        <span class="history-hero__focus-more" data-history-focus-more>Разбор</span>
                    </button>` : ''}

                    <div class="history-hero__stats">
                        ${bestSet ? `
                        <div class="history-hero__stat history-hero__stat--best">
                            <span class="history-hero__stat-label">Лучший подход</span>
                            <strong class="history-hero__stat-value">${this.escapeHtml(bestSetLabel)}</strong>
                        </div>` : ''}
                        <div class="history-hero__stat">
                            <span class="history-hero__stat-label">Подходы</span>
                            <strong class="history-hero__stat-value">${setsDone}<small>/${setsTotal}</small></strong>
                            <div class="history-hero__progress"><span style="width: ${completion}%"></span></div>
                        </div>
                        <div class="history-hero__stat">
                            <span class="history-hero__stat-label">Время</span>
                            <strong class="history-hero__stat-value">${this.escapeHtml(durationLabel)}</strong>
                        </div>
                        ${tonnageKg > 0 ? `
                        <div class="history-hero__stat history-hero__stat--muted">
                            <span class="history-hero__stat-label">Тоннаж</span>
                            <strong class="history-hero__stat-value">${this.escapeHtml(tonnageLabel)}</strong>
                        </div>` : ''}
                        ${hasCardio ? `
                        <div class="history-hero__stat history-hero__stat--cardio">
                            <span class="history-hero__stat-label">Кардио</span>
                            <strong class="history-hero__stat-value">${cardioSeconds ? formatClock(cardioSeconds) : '—'}${cardioMeters ? ` · ${formatKm(cardioMeters)}` : ''}</strong>
                        </div>` : ''}
                    </div>

                    ${muscleLegend}
                    ${groupChips ? `<div class="history-hero__chips" aria-label="Нагруженные мышцы">${groupChips}</div>` : ''}
                    <div id="session-muscle-selection" class="history-hero__selection" aria-live="polite" hidden></div>
                </section>

                <div id="ai-workout-detail"></div>

                <div class="history-detail__section-head">
                    <h3 class="history-detail__section-title">Упражнения</h3>
                    <span class="history-detail__section-count">${exercises.length}</span>
                </div>
                ${exercises.length === 0
                    ? '<div class="history-empty history-empty--compact"><p class="history-empty__title">В тренировке нет упражнений</p></div>'
                    : `<div class="history-exercise-list">${exerciseBlocks}</div>`}
            </div>
        `;
        fitZonePreviewSvgs(container);

        // ── Wire up the body map, chips and selection panel ─────────────────
        const mapHost = container.querySelector('#session-muscle-map');
        const selectionEl = container.querySelector('#session-muscle-selection');
        const focusToggle = container.querySelector('[data-history-focus-toggle]');
        const focusTitleEl = container.querySelector('[data-history-focus-title]');
        const focusValueEl = container.querySelector('[data-history-focus-value]');
        const focusMoreEl = container.querySelector('[data-history-focus-more]');
        const chipButtons = [...container.querySelectorAll('[data-history-muscle-group]')];
        const viewButtons = [...container.querySelectorAll('[data-history-muscle-view]')];
        let selected = { group: focusGroup || null, region: null };
        let detailsOpen = false;

        const syncChips = () => {
            chipButtons.forEach(chip => {
                const active = chip.dataset.historyMuscleGroup === selected.group;
                chip.classList.toggle('is-active', active);
                chip.setAttribute('aria-pressed', active ? 'true' : 'false');
                chip.setAttribute('aria-expanded', active && detailsOpen ? 'true' : 'false');
            });
        };

        const syncViewButtons = () => {
            const view = this._historyDetailMap?.getView?.() || 'front';
            viewButtons.forEach(btn => {
                const active = btn.dataset.historyMuscleView === view;
                btn.classList.toggle('is-active', active);
                btn.setAttribute('aria-pressed', active ? 'true' : 'false');
            });
        };

        const syncFocusBar = () => {
            let title = '';
            let data = null;
            if (selected.group) {
                if (selected.region) {
                    const regionData = muscleLoad.regions?.[selected.region] || {};
                    const groupData = muscleLoad.groups?.[selected.group] || {};
                    title = regionLabel(selected.region);
                    data = Number(regionData.stimulus_sets) > 0 ? regionData : groupData;
                } else {
                    title = groupLabel(selected.group);
                    data = muscleLoad.groups?.[selected.group] || {};
                }
            }
            if (focusTitleEl) focusTitleEl.textContent = title || 'Выберите мышцу';
            if (focusValueEl) focusValueEl.textContent = data ? stimulusLabel(data.stimulus_sets) : '';
            if (focusMoreEl) focusMoreEl.textContent = detailsOpen ? 'Скрыть' : 'Разбор';
            focusToggle?.classList.toggle('is-open', detailsOpen);
            focusToggle?.setAttribute('aria-expanded', detailsOpen ? 'true' : 'false');
        };

        const hideSelectionPanel = () => {
            detailsOpen = false;
            if (selectionEl) {
                selectionEl.hidden = true;
                selectionEl.innerHTML = '';
            }
            syncChips();
            syncFocusBar();
        };

        const roleBreakdown = (acc) => {
            const primary = Number(acc?.primary_sets) || 0;
            const secondary = Number(acc?.secondary_sets) || 0;
            if (primary > 0 && secondary > 0) return `Основа: ${fmtNumber(primary)} · Синергисты: ${fmtNumber(secondary)}`;
            if (primary > 0) return `Основа: ${fmtNumber(primary)}`;
            if (secondary > 0) return `Синергисты: ${fmtNumber(secondary)}`;
            return '';
        };

        const showSelection = (group, region = null) => {
            if (!selectionEl || !group) return;
            const groupData = muscleLoad.groups?.[group] || {};
            const regionData = region ? (muscleLoad.regions?.[region] || {}) : null;
            let title = groupLabel(group);
            let badge = '';
            let metaLine = '';
            let contributing = [];

            if (region) {
                title = regionLabel(region);
                if (Number(regionData?.stimulus_sets) > 0) {
                    badge = stimulusLabel(regionData.stimulus_sets);
                    metaLine = roleBreakdown(regionData);
                    contributing = groupData.exercises || [];
                } else if (Number(groupData.stimulus_sets) > 0) {
                    badge = 'Нет прямой нагрузки';
                    metaLine = `Область отдельно не указана; группа «${groupLabel(group)}»: ${stimulusLabel(groupData.stimulus_sets)}`;
                    contributing = groupData.exercises || [];
                } else {
                    badge = 'Не нагружалась';
                    metaLine = 'В этой тренировке мышца не участвовала.';
                }
            } else {
                if (Number(groupData.stimulus_sets) > 0) {
                    badge = stimulusLabel(groupData.stimulus_sets);
                    metaLine = roleBreakdown(groupData);
                    contributing = groupData.exercises || [];
                } else {
                    badge = 'Не нагружалась';
                    metaLine = 'В этой тренировке группа не участвовала.';
                }
            }

            detailsOpen = true;
            selectionEl.hidden = false;
            selectionEl.innerHTML = `
                <div class="history-hero__selection-head">
                    <div class="min-w-0">
                        <span class="history-hero__selection-kicker">${region ? 'Область мышцы' : 'Группа мышц'}</span>
                        <strong class="history-hero__selection-title">${this.escapeHtml(title)}</strong>
                    </div>
                    <span class="history-hero__selection-badge">${this.escapeHtml(badge)}</span>
                </div>
                ${metaLine ? `<p class="history-hero__selection-meta">${this.escapeHtml(metaLine)}</p>` : ''}
                ${contributing.length ? `
                    <div class="history-hero__selection-exercises">
                        ${contributing.map(ex => `
                            <span class="history-hero__selection-ex">
                                ${this.escapeHtml(ex.name)}
                                <em>${fmtNumber(ex.sets)} подх.${ex.role === 'secondary' ? ' · синергист' : ''}</em>
                            </span>
                        `).join('')}
                    </div>` : ''}
            `;
            syncChips();
            syncFocusBar();
        };

        syncChips();
        syncFocusBar();

        focusToggle?.addEventListener('click', async (e) => {
            e.stopPropagation();
            if (!selected.group) return;
            if (detailsOpen) {
                hideSelectionPanel();
                return;
            }
            showSelection(selected.group, selected.region);
            if (this._historyDetailMap && !selected.region) {
                await this._historyDetailMap.select({ group: selected.group });
                syncViewButtons();
            }
        });

        const bindChipEvents = () => {
            chipButtons.forEach(chip => {
                chip.addEventListener('click', async (e) => {
                    e.stopPropagation();
                    const group = chip.dataset.historyMuscleGroup;
                    if (!group) return;
                    if (selected.group === group && !selected.region) {
                        if (detailsOpen) {
                            hideSelectionPanel();
                            return;
                        }
                        showSelection(group, null);
                        if (this._historyDetailMap) {
                            await this._historyDetailMap.select({ group });
                            syncViewButtons();
                        }
                        return;
                    }
                    selected = { group, region: null };
                    showSelection(group, null);
                    if (this._historyDetailMap) {
                        await this._historyDetailMap.select({ group });
                        syncViewButtons();
                    }
                });
            });
        };

        const mapBindings = Object.keys(meta.svg_region_bindings || {}).length > 0;
        if (mapHost && mapBindings) {
            const map = createBodyMap(mapHost, {
                meta,
                view: 'front',
                mode: 'load',
                intent: 'explore',
                gender,
                onSelect: (payload) => {
                    if (!payload?.group) return;
                    selected = { group: payload.group || null, region: payload.region || null };
                    showSelection(selected.group, selected.region);
                },
            });
            // Only regions with their own stimulus are passed explicitly; the
            // rest fall back to the parent group's level in bodyMap.js so a
            // group-level exercise still colours the whole muscle group.
            const mapRegions = Object.fromEntries(
                Object.entries(muscleLoad.regions || {}).filter(([, data]) => Number(data?.load_level) > 0),
            );
            map.setMetrics(muscleLoad.groups || {}, mapRegions, muscleLoad.cardio || {});
            this._historyDetailMap = map;
            if (focusGroup) {
                map.select({ group: focusGroup }).catch(() => {});
            }

            viewButtons.forEach(btn => {
                btn.addEventListener('click', async (e) => {
                    e.stopPropagation();
                    const next = btn.dataset.historyMuscleView === 'back' ? 'back' : 'front';
                    if (map.getView() === next) return;
                    hideSelectionPanel();
                    await map.setView(next);
                    await map.select({ group: null, region: null });
                    syncViewButtons();
                });
            });
        } else if (mapHost) {
            mapHost.innerHTML = '<div class="history-hero__map-unavailable">Карта мышц временно недоступна</div>';
            viewButtons.forEach(btn => { btn.disabled = true; });
        }
        bindChipEvents();

        // ── Trend tabs per exercise ─────────────────────────────────────────
        container.querySelectorAll('.history-exercise-trend').forEach(trend => {
            const tabs = [...trend.querySelectorAll('[data-exercise-trend-tab]')];
            if (tabs.length < 2) return;
            tabs.forEach(tab => {
                tab.addEventListener('click', (e) => {
                    e.stopPropagation();
                    const kind = tab.dataset.exerciseTrendTab;
                    tabs.forEach(item => {
                        const active = item === tab;
                        item.classList.toggle('is-active', active);
                        item.setAttribute('aria-selected', active ? 'true' : 'false');
                    });
                    trend.querySelectorAll('[data-exercise-trend-panel]').forEach(panel => {
                        panel.hidden = panel.dataset.exerciseTrendPanel !== kind;
                    });
                    const valueEl = trend.querySelector('[data-exercise-trend-value]');
                    const deltaEl = trend.querySelector('[data-exercise-trend-delta]');
                    const footEl = trend.querySelector('[data-exercise-trend-foot]');
                    if (valueEl) valueEl.textContent = tab.dataset.currentValue || '—';
                    if (deltaEl) {
                        deltaEl.textContent = tab.dataset.deltaText || '';
                        const dir = tab.dataset.deltaDir || 'flat';
                        deltaEl.className = `history-exercise-trend__delta ${dir === 'up' ? 'is-up' : dir === 'down' ? 'is-down' : 'is-flat'}`;
                    }
                    if (footEl) footEl.textContent = tab.dataset.trendFoot || '';
                });
            });
        });

        container.querySelector('[data-action="history-detail-back"]')?.addEventListener('click', (e) => {
            e.stopPropagation();
            this.destroyHistoryDetailMap?.();
            if (app.openWorkoutRoute) {
                app.openWorkoutRoute({ view: 'history' });
                return;
            }
            this.renderHistory(container, app, {
                limit: this.historyState?.limit || 20,
            });
        });

        container.querySelectorAll('[data-action="view-exercise-progress"]').forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                const exerciseName = e.currentTarget.dataset.exerciseName;
                this.destroyHistoryDetailMap?.();
                if (app.openWorkoutRoute) {
                    // Remember the session we came from so "back" returns to
                    // this workout instead of the workouts home page.
                    app.openWorkoutRoute({
                        view: 'exercise',
                        exercise: exerciseName,
                        backView: 'history-detail',
                        backId: detail.id,
                    });
                    return;
                }
                this.renderExerciseProgress(container, app, exerciseName);
            });
        });

        // Soft-delete a completed/cancelled session.
        const deleteScope = subscreen ? (container.closest('.workouts-page') || container) : container;
        const deleteBtn = deleteScope.querySelector('[data-action="delete-session"]');
        if (deleteBtn) {
            deleteBtn.addEventListener('click', async (e) => {
                e.stopPropagation();
                const parsedId = parseInt(e.currentTarget.dataset.sessionId, 10);
                if (isNaN(parsedId)) return;
                if (!await Components.confirmModal({
                    title: 'Удалить тренировку?',
                    message: 'Эта тренировка будет удалена безвозвратно: её упражнения, подходы и ИИ-разбор исчезнут.',
                    confirmText: 'Удалить',
                    confirmClass: 'bg-red-600 hover:bg-red-700 text-white shadow-md',
                    cancelText: 'Назад',
                })) return;
                try {
                    await API.delete(`/workouts/sessions/${parsedId}`, app.state.tokens.access);
                    this.forgetAiPlan(parsedId);
                    this.forgetAiAnalysis(parsedId);
                    this.recentSessions = (this.recentSessions || []).filter(s => s.id !== parsedId);
                    app.showToast('Тренировка удалена', 'info');
                    this.destroyHistoryDetailMap?.();
                    if (app.openWorkoutRoute) {
                        app.openWorkoutRoute({ view: 'history' });
                        return;
                    }
                    await this.renderHistory(container, app, {
                        limit: this.historyState?.limit || 20,
                    });
                } catch (err) {
                    console.error('[Workouts] Delete session failed:', err);
                    if (err?.offlineQueued) {
                        this.forgetAiPlan(parsedId);
                        this.forgetAiAnalysis(parsedId);
                        this.recentSessions = (this.recentSessions || []).filter(s => s.id !== parsedId);
                        app.showToast('Удаление сохранено локально и выполнится при появлении связи', 'info');
                        this.destroyHistoryDetailMap?.();
                        if (app.openWorkoutRoute) {
                            app.openWorkoutRoute({ view: 'history' });
                            return;
                        }
                        await this.renderHistory(container, app, {
                            limit: this.historyState?.limit || 20,
                        });
                        return;
                    }
                    app.showToast(err?.message || 'Не удалось удалить тренировку', 'error');
                }
            });
        }

        // The verdict is a separate read from the session detail.
        await this.mountAiDetailCard(container, app, detail.id);
    },

/**
     * Mount the AI analysis card in the history detail view.
     *
     * Opening the screen only reads: the card renders immediately, and a
     * session without a verdict shows a manual trigger ("Сформировать
     * ИИ-разбор") instead of a spinner that pretends one is forming -
     * nothing is asked or polled until the user presses it. A second
     * analysis is a rewrite of the stored verdict (`force=true`), which
     * is why the trigger reads "Пересчитать ИИ" once there is one. The
     * card is swapped in place when the answer arrives, so the session's
     * metrics, trends and set list underneath are not re-rendered under
     * the user's thumb.
     *
     * If the background AI analysis (started on completion) is still running,
     * the endpoint returns `available: false` with a reason. In that case we
     * show a loading state and poll until the analysis is ready.
     */
    async mountAiDetailCard(container, app, sessionId) {
        const host = container.querySelector('#ai-workout-detail');
        if (!host) return null;

        let payload = await this.loadAiAnalysis(app, sessionId);
        if (!payload) {
            host.remove();
            return null;
        }

        const draw = (current, busy = false, isLoading = false) => {
            if (isLoading) {
                host.innerHTML = `
                    <section class="ai-workout glass rounded-3xl" aria-label="Разбор от ИИ-тренера">
                        <div class="ai-workout__head">
                            <span class="ai-workout__title">
                                <svg class="ai-workout__icon ai-shimmer" fill="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.5l1.9 5.6 5.6 1.9-5.6 1.9L12 17.5l-1.9-5.6L4.5 10l5.6-1.9L12 2.5z"/></svg>
                                Разбор от ИИ-тренера
                            </span>
                        </div>
                        <div class="ai-workout__loading flex items-center justify-center py-8">
                            <svg class="animate-spin w-8 h-8 text-primary-600" fill="none" viewBox="0 0 24 24" aria-hidden="true">
                                <circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4"></circle>
                                <path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                            </svg>
                            <span class="ml-3 text-surface-500 dark:text-surface-400">ИИ анализирует тренировку...</span>
                        </div>
                    </section>
                `;
                return;
            }
            host.innerHTML = Components.aiWorkoutCard(current, {
                allowAnalyze: true,
                analyzeLabel: 'Сформировать ИИ-разбор',
                reanalyzeLabel: 'Пересчитать ИИ',
                busy,
            });
            Components.bindAiWorkoutCard?.(host);
            const trigger = host.querySelector('[data-action="analyze-workout-ai"]');
            trigger?.addEventListener('click', async (e) => {
                e.stopPropagation();
                const isReanalyze = current?.available === true;
                draw(current, true);
                const next = await this.analyzeWorkout(app, sessionId, {
                    force: isReanalyze,
                    rerender: (result) => draw(result),
                });
                if (!next) draw(current);
            });
        };

        // If analysis is not available yet but a background task is in progress,
        // show loading state and poll for completion.
        const isAnalysisInProgress = payload.available === false &&
            payload.reason &&
            (payload.reason.includes('in progress') ||
             payload.reason.includes('pending') ||
             payload.reason.includes('ожид') ||
             payload.reason.includes('формир') ||
             payload.reason.includes('выполня'));

        if (isAnalysisInProgress) {
            draw(payload, false, true);
            payload = await this.pollForAiAnalysis(app, sessionId, { timeout: 60000, intervalMs: 3000 });
            if (!payload) {
                // Polling timed out, show the empty state with the trigger button
                payload = await this.loadAiAnalysis(app, sessionId) || { available: false, reason: 'ИИ-разбор не готов. Попробуйте позже.' };
            }
        }

        draw(payload);
        return payload;
    },

    /**
     * Poll for AI analysis completion when a background task is running.
     * Returns the analysis payload when available, or null on timeout.
     */
    async pollForAiAnalysis(app, sessionId, { timeout = 60000, intervalMs = 3000 } = {}) {
        const startTime = Date.now();
        while (Date.now() - startTime < timeout) {
            await new Promise(resolve => setTimeout(resolve, intervalMs));
            if (window.App?.state?.isOnline === false || navigator.onLine === false) {
                return null;
            }
            try {
                const payload = await this.loadAiAnalysis(app, sessionId, { quiet: true });
                if (payload?.available === true) {
                    return payload;
                }
            } catch (err) {
                console.warn('[Workouts] AI analysis poll failed:', err);
            }
        }
        return null;
    },
};
