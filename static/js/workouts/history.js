/**
 * History screens: period summary, the session list (including sessions that
 * only exist locally until the queue syncs them) and the session detail with
 * the AI breakdown card.
 *
 * Methods are mixed into the `Workouts` singleton, so `this` and every shared
 * helper resolve exactly as before.
 */
import { API } from '../api.js';
import { Components } from '../components.js';
import { Utils } from '../utils.js';
import { LOCAL_SESSION_KEY } from './constants.js';

const isCardioExercise = (exercise) => (exercise?.exercise_type || 'weight_reps') !== 'weight_reps';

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

export const historyMethods = {
    renderHistorySkeleton() {
        return `
            <div class="space-y-3">
                <div class="h-10 rounded-xl bg-surface-100 dark:bg-white/5"></div>
                ${[1, 2, 3].map(() => `<div class="glass rounded-2xl p-4">${this.workoutSkeleton(3)}</div>`).join('')}
            </div>
        `;
    },

    async renderHistorySummary(container, app, period = 'all') {
        let stats = null;
        try {
            const response = await API.get(`/workouts/history/stats?period=${period}`, app.state.tokens.access);
            stats = response;
        } catch (error) {
            console.error('[Workouts] History stats load error:', error);
        }

        const formatTonnage = (kg) => {
            if (kg >= 1000) return `${(kg / 1000).toFixed(1)} т`;
            return `${Math.round(kg)} кг`;
        };

        const periodLabels = { week: 'Неделя', month: 'Месяц', all: 'Всё время' };

        return `
            <div class="history-summary-panel mb-4" data-period="${period}">
                <h3 class="text-sm font-semibold text-surface-700 dark:text-surface-300 mb-3">Сводка за ${periodLabels[period] || periodLabels.all}</h3>
                <div class="grid grid-cols-2 gap-3">
                    <div class="glass rounded-2xl p-3">
                        <div class="text-[10px] font-medium text-surface-500 dark:text-surface-400 uppercase tracking-wider mb-1">Тренировок</div>
                        <div class="text-2xl font-bold text-primary-600 dark:text-primary-400 tabular-nums">${stats?.total_workouts ?? 0}</div>
                    </div>
                    <div class="glass rounded-2xl p-3">
                        <div class="text-[10px] font-medium text-surface-500 dark:text-surface-400 uppercase tracking-wider mb-1">Тоннаж</div>
                        <div class="text-2xl font-bold text-lime-600 dark:text-lime-400 tabular-nums">${formatTonnage(stats?.total_tonnage_kg ?? 0)}</div>
                    </div>
                    <div class="glass rounded-2xl p-3">
                        <div class="text-[10px] font-medium text-surface-500 dark:text-surface-400 uppercase tracking-wider mb-1">Общее время</div>
                        <div class="text-2xl font-bold text-surface-700 dark:text-surface-300 tabular-nums">${Utils.formatDurationHuman(stats?.total_duration_seconds ?? 0)}</div>
                    </div>
                    <div class="glass rounded-2xl p-3">
                        <div class="text-[10px] font-medium text-surface-500 dark:text-surface-400 uppercase tracking-wider mb-1">Ср. длительность</div>
                        <div class="text-2xl font-bold text-surface-700 dark:text-surface-300 tabular-nums">${Utils.formatDurationHuman(stats?.avg_duration_seconds ?? 0)}</div>
                    </div>
                    <div class="glass rounded-2xl p-3 col-span-2">
                        <div class="text-[10px] font-medium text-surface-500 dark:text-surface-400 uppercase tracking-wider mb-1">Подходы</div>
                        <div class="flex items-baseline gap-2">
                            <span class="text-2xl font-bold text-surface-700 dark:text-surface-300 tabular-nums">${stats?.completed_sets ?? 0}</span>
                            <span class="text-surface-400">/</span>
                            <span class="text-2xl font-bold text-surface-500 dark:text-surface-400 tabular-nums">${stats?.total_sets ?? 0}</span>
                            <span class="text-xs text-surface-400 ml-auto">завершено / всего</span>
                        </div>
                    </div>
                    ${(stats?.total_cardio_seconds || stats?.total_distance_m) ? `
                    <div class="glass rounded-2xl p-3 col-span-2">
                        <div class="text-[10px] font-medium text-surface-500 dark:text-surface-400 uppercase tracking-wider mb-1">Кардио</div>
                        <div class="flex items-baseline gap-2">
                            <span class="text-2xl font-bold text-sky-600 dark:text-sky-300 tabular-nums">${formatClock(stats.total_cardio_seconds || 0)}</span>
                            ${stats.total_distance_m ? `<span class="text-sm font-semibold text-sky-600/80 dark:text-sky-300/80">· ${formatKm(stats.total_distance_m)}</span>` : ''}
                        </div>
                    </div>` : ''}
                </div>
            </div>
        `;
    },

    /**
     * Public history entry point. Renders the shared sub-screen frame with a
     * back button and fills its body with the list or a session detail.
     */
    async renderHistory(container, app, opts = {}) {
        this.app = app;
        this.stopWorkoutTimer();
        const { embedded = false, detailId = null } = opts;

        if (embedded) {
            if (detailId != null) return this.renderHistoryDetail(container, app, detailId);
            return this.renderHistoryBody(container, app, opts);
        }

        if (this.route?.view === 'history-detail') {
            return this.renderHistoryDetailScreen(container, app, this.route.id);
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
            showSummary: opts.showSummary !== false,
        });
    },

    async renderHistoryDetailScreen(container, app, sessionId) {
        const body = this.renderWorkoutsSubscreen(container, app, {
            title: 'Тренировка',
            backView: 'history',
            body: Components.loadingSpinner(),
        });
        if (!body) return;
        return this.renderHistoryDetail(body, app, sessionId, { subscreen: true });
    },

    // Chronological history: newest first, grouped by month, with a
    // "load more" page that keeps the sessions already on screen.
    async renderHistoryBody(container, app, { limit = 20, append = false, embedded = false, inSubscreen = false, showSummary = null } = {}) {
        this.app = app;
        this.stopWorkoutTimer();
        if (showSummary == null) showSummary = !embedded;

        const historyState = this.historyState || { 
            limit: limit, 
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
        historyState.showSummary = showSummary;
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

        // Get local completed sessions that haven't synced yet
        const localSessions = this.getLocalCompletedSessions();

        // Merge server sessions with local sessions (local first, newest first)
        const serverSessions = (data?.sessions || []).slice();

        // DEDUPLICATION: Create a Set of server session IDs for O(1) lookup
        const serverSessionIds = new Set(serverSessions.map(s => String(s.id)));

        // Filter out local sessions that already exist on the server (by ID)
        const uniqueLocalSessions = localSessions.filter(local => {
            const localId = String(local.id || local.key || '');
            return localId && !serverSessionIds.has(localId);
        });

        // Combine: unique local sessions first, then all server sessions
        const allSessions = [...uniqueLocalSessions, ...serverSessions]
            .sort((a, b) => new Date(b.completed_at || b.started_at) - new Date(a.completed_at || a.started_at));

        historyState.sessions = allSessions;
        historyState.total = (data?.total || 0) + uniqueLocalSessions.length;
        historyState.hasLocalSessions = uniqueLocalSessions.length > 0;

        // Fetch stats for the current period
        const summaryHtml = showSummary ? await this.renderHistorySummary(container, app, historyState.period) : '';

        // Render full history with summary, search/filter, and list
        this.renderHistoryList(container, app, historyState, false, summaryHtml, historyState.embedded === true);
    },

    // New helper: Get locally completed sessions from localStorage
    getLocalCompletedSessions() {
        const sessions = [];
        try {
            // Check completed_session_* keys
            const keys = Object.keys(localStorage).filter(k => k.startsWith('completed_session_'));
            keys.forEach(key => {
                const session = JSON.parse(localStorage.getItem(key));
                if (session && session.status === 'completed') {
                    session._localOnly = true;
                    sessions.push(session);
                }
            });

            // Check offline_local_session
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

renderHistoryList(container, app, historyState, failed, summaryHtml = '', embedded = false) {
        const allSessions = historyState.sessions || [];
        const period = historyState.period || 'all';
        const searchQuery = (historyState.searchQuery || '').toLowerCase().trim();

        // Filter sessions by period
        const now = new Date();
        let periodStart = null;
        if (period === 'week') {
            // ISO week: Monday to Sunday of the current week
            const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
            const dayOfWeek = today.getDay(); // 0 = Sunday, 1 = Monday, ...
            const mondayOffset = dayOfWeek === 0 ? -6 : 1 - dayOfWeek; // Monday = 0
            const weekStart = new Date(today);
            weekStart.setDate(today.getDate() + mondayOffset);
            weekStart.setHours(0, 0, 0, 0);
            periodStart = weekStart;
        } else if (period === 'month') {
            // Calendar month
            periodStart = new Date(now.getFullYear(), now.getMonth(), 1);
        }

        const filteredSessions = allSessions.filter(session => {
            const stamp = new Date(session.completed_at || session.started_at);
            if (periodStart && stamp < periodStart) return false;
            if (searchQuery) {
                const nameMatch = (session.name || '').toLowerCase().includes(searchQuery);
                const exerciseMatch = (session.exercises || []).some(ex => 
                    (ex.name || '').toLowerCase().includes(searchQuery)
                );
                if (!nameMatch && !exerciseMatch) return false;
            }
            return true;
        });

        // "Показать ещё" depends on whether the server has more pages, not on
        // how many loaded sessions survived the client-side filter/search.
        const hasMore = allSessions.length < (historyState.total || 0);
        this.recentSessions = filteredSessions.filter(s => s.status === 'completed');

        // Group by month, then by week within month
        const monthGroups = new Map();
        filteredSessions.forEach(session => {
            const stamp = new Date(session.completed_at || session.started_at);
            if (isNaN(stamp.getTime())) {
                if (!monthGroups.has('Без даты')) monthGroups.set('Без даты', []);
                monthGroups.get('Без даты').push(session);
                return;
            }
            const monthLabel = stamp.toLocaleDateString('ru-RU', { month: 'long', year: 'numeric' });
            if (!monthGroups.has(monthLabel)) monthGroups.set(monthLabel, []);
            monthGroups.get(monthLabel).push(session);
        });

        const statusLabel = (status, isLocalOnly) => {
            if (isLocalOnly) return 'Ожидает синхронизации';
            return status === 'completed' ? 'Завершена' : status === 'cancelled' ? 'Отменена' : 'Активна';
        };

        // Build exercise preview for a session
        const buildExercisePreview = (session) => {
            const exercises = session.exercises || [];
            if (exercises.length === 0) return '';
            const topExercises = exercises.slice(0, 3);
            const previewLines = topExercises.map(ex => {
                const completedSets = (ex.sets || []).filter(s => s.is_completed);
                if (completedSets.length === 0) return null;
                const cardio = isCardioExercise(ex);
                const setStrs = completedSets.map(s => {
                    if (cardio) return cardioSetLine(s);
                    const w = Number(s.weight_kg) || 0;
                    const r = s.reps ?? '?';
                    return w > 0 ? `${w} кг × ${r}` : `${r} повт.`;
                }).join(', ');
                return `${this.escapeHtml(ex.name)}: ${setStrs} (${completedSets.length} подх.)`;
            }).filter(Boolean);
            if (previewLines.length === 0) return '';
            const more = exercises.length > 3 ? ` +${exercises.length - 3} упр.` : '';
            return `<div class="mt-2 text-[11px] text-surface-500 dark:text-surface-400 line-clamp-2 whitespace-pre-line">${previewLines.join('\n')}${more}</div>`;
        };

        // Group sessions by week within each month
        const getWeekLabel = (date) => {
            const startOfWeek = new Date(date);
            const weekdayOffset = (startOfWeek.getDay() + 6) % 7; // Monday = 0
            startOfWeek.setDate(startOfWeek.getDate() - weekdayOffset);
            const endOfWeek = new Date(startOfWeek);
            endOfWeek.setDate(startOfWeek.getDate() + 6);
            return `${startOfWeek.getDate()}.${String(startOfWeek.getMonth() + 1).padStart(2, '0')}–${endOfWeek.getDate()}.${String(endOfWeek.getMonth() + 1).padStart(2, '0')}`;
        };

        const monthBlocks = [...monthGroups.entries()].map(([monthLabel, items]) => {
            // Sort items by date descending
            items.sort((a, b) => new Date(b.completed_at || b.started_at) - new Date(a.completed_at || a.started_at));
            
            // Group by week
            const weekGroups = new Map();
            items.forEach(session => {
                const stamp = new Date(session.completed_at || session.started_at);
                if (isNaN(stamp.getTime())) {
                    if (!weekGroups.has('Без даты')) weekGroups.set('Без даты', []);
                    weekGroups.get('Без даты').push(session);
                    return;
                }
                const weekLabel = getWeekLabel(stamp);
                if (!weekGroups.has(weekLabel)) weekGroups.set(weekLabel, []);
                weekGroups.get(weekLabel).push(session);
            });

            const weekBlocks = [...weekGroups.entries()].map(([weekLabel, weekItems]) => `
                <div class="mb-3">
                    ${weekLabel !== 'Без даты' && monthGroups.size > 1 ? `
                        <h4 class="text-xs font-medium text-surface-500 dark:text-surface-400 mb-1 px-1">${this.escapeHtml(weekLabel)}</h4>
                    ` : ''}
                    <div class="space-y-2">
                        ${weekItems.map(session => {
                            const metrics = this.getWorkoutMetrics(session);
                            const stamp = new Date(session.completed_at || session.started_at);
                            const isLocalOnly = session._localOnly === true;
                            const analyzable = (session.status === 'completed' || !session.status)
                                && metrics.completed > 0
                                && !isNaN(parseInt(session.id))
                                && !isLocalOnly;
                            const exercisePreview = buildExercisePreview(session);
                            return `
                                <div class="glass rounded-2xl p-4 cursor-pointer btn-press" data-action="open-history-session" data-session-id="${session.id}">
                                    <div class="flex items-start justify-between gap-3">
                                        <div class="min-w-0 flex-1">
                                            <div class="flex items-center gap-2">
                                                <h4 class="font-semibold text-sm truncate" title="${this.escapeHtml(session.name || 'Тренировка')}">${this.escapeHtml(session.name || 'Тренировка')}</h4>
                                                ${isLocalOnly ? `
                                                    <span class="flex-shrink-0 px-2 py-0.5 text-[10px] font-medium bg-amber-100 dark:bg-amber-900/40 text-amber-700 dark:text-amber-300 rounded-full border border-amber-300 dark:border-amber-700">
                                                        Ожидает синхронизации
                                                    </span>
                                                ` : ''}
                                            </div>
                                            <p class="text-xs text-surface-500 dark:text-surface-400 mt-1">
                                                ${isNaN(stamp.getTime()) ? '—' : `${Utils.formatDate(stamp.toISOString())} · ${Utils.formatTime(stamp.toISOString())}`}
                                            </p>
                                            ${exercisePreview}
                                        </div>
                                        <div class="text-right flex-shrink-0">
                                            <p class="text-sm font-bold text-primary-600 dark:text-primary-400">${Math.round(metrics.tonnage)} кг</p>
                                            <p class="text-[11px] text-surface-400">${metrics.completed}/${metrics.total} подх.</p>
                                        </div>
                                    </div>
                                    <div class="flex items-center gap-2 mt-2 text-[11px] text-surface-400">
                                        <span>${Utils.formatDurationHuman(session.duration_seconds || 0)}</span>
                                        <span>·</span>
                                        <span>${(session.exercises || []).length} упр.</span>
                                        ${(() => {
                                            const c = cardioTotals(session.exercises);
                                            if (!c.seconds) return '';
                                            return `<span>·</span><span>${formatClock(c.seconds)} кардио${c.meters ? ` · ${formatKm(c.meters)}` : ''}</span>`;
                                        })()}
                                        <span>·</span>
                                        <span>${statusLabel(session.status, isLocalOnly)}</span>
                                        ${analyzable ? `<button type="button" data-action="history-analyze-ai" data-session-id="${session.id}"
                                                class="ml-auto flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold ${session.has_ai_analysis ? 'bg-purple-500/10 dark:bg-purple-500/20 border border-purple-500/30 text-purple-600 dark:text-purple-300' : 'bg-surface-100 dark:bg-white/5 text-surface-500 dark:text-surface-400'}">
                                            <span class="badge">✦ ИИ</span>
                                            <span>${session.has_ai_analysis ? 'Пересчитать' : 'Разобрать'}</span>
                                        </button>` : ''}
                                    </div>
                                </div>
                            `;
                        }).join('')}
                    </div>
                </div>
            `).join('');

            return `
                <div class="mb-5">
                    <h3 class="text-xs font-semibold text-surface-500 uppercase tracking-wider mb-2">${this.escapeHtml(monthLabel)}</h3>
                    ${weekBlocks}
                </div>
            `;
        }).join('');

        const searchInputId = 'history-search-input';
        const html = `
            <div class="${embedded ? '' : 'p-4'}">
                ${embedded ? '' : `
                    <div class="flex items-center mb-4">
                        <button data-action="back-to-workouts" class="mr-3 text-surface-500 hover:text-surface-900">←</button>
                        <h2 class="text-xl font-bold">История тренировок</h2>
                    </div>
                `}

                ${summaryHtml}

                <!-- Search & Filter Bar -->
                <div class="mb-4 space-y-3">
                    <div class="relative">
                        <input
                            type="search"
                            id="${searchInputId}"
                            placeholder="Поиск по названию или упражнению…"
                            value="${this.escapeHtml(historyState.searchQuery || '')}"
                            class="w-full px-4 py-3 pl-10 glass rounded-xl text-sm bg-surface-50 dark:bg-white/5 placeholder:text-surface-400 focus:outline-none focus:ring-2 focus:ring-primary-500/20"
                            aria-label="Поиск тренировок"
                        >
                        <svg class="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-surface-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"/>
                        </svg>
                    </div>
                    <div class="flex items-center gap-2 overflow-x-auto pb-2" role="tablist" aria-label="Период">
                        ${['all', 'month', 'week'].map(key => `
                            <button
                                type="button"
                                role="tab"
                                aria-selected="${key === period}"
                                data-period="${key}"
                                class="history-period-tab-filter min-h-[44px] px-3.5 py-1.5 text-xs font-semibold rounded-xl transition-colors whitespace-nowrap flex-shrink-0 ${key === period
                                    ? 'bg-primary-600 text-white shadow-sm'
                                    : 'text-surface-500 hover:text-surface-700 dark:text-surface-400 dark:hover:text-surface-200 bg-surface-100 dark:bg-white/5'}"
                            >${key === 'all' ? 'Всё время' : key === 'month' ? 'Месяц' : 'Неделя'}</button>
                        `).join('')}
                    </div>
                </div>

                ${failed
                    ? '<div class="text-xs text-amber-600 dark:text-amber-400 mb-3">Не удалось обновить список, показаны ранее загруженные данные</div>'
                    : ''}

                ${historyState.hasLocalSessions ? `
                    <div class="text-xs text-amber-600 dark:text-amber-400 mb-3 flex items-center gap-1">
                        <span>⏳</span>
                        <span>Некоторые тренировки ожидают синхронизации с сервером</span>
                    </div>
                ` : ''}

                ${filteredSessions.length === 0
                    ? `<div class="text-center py-8 text-surface-400">${searchQuery ? 'Ничего не найдено. Попробуйте другой запрос.' : 'Ещё нет тренировок. Начните первую!'}</div>`
                    : `${monthBlocks}
                        ${hasMore ? '<button type="button" data-action="history-load-more" class="w-full py-2.5 glass rounded-xl text-sm font-semibold mt-4">Показать ещё</button>' : ''}`}
            </div>
        `;

        container.innerHTML = html;

        // Attach search input listener with debounce
        const searchInput = container.querySelector(`#${searchInputId}`);
        if (searchInput) {
            let debounceTimer = null;
            searchInput.addEventListener('input', (e) => {
                clearTimeout(debounceTimer);
                debounceTimer = setTimeout(() => {
                    historyState.searchQuery = e.target.value;
                    this.renderHistoryList(container, app, historyState, false, summaryHtml, historyState.embedded === true);
                }, 300);
            });
        }

        // Attach period filter listeners
        container.querySelectorAll('button[data-period]').forEach(btn => {
            btn.addEventListener('click', async (e) => {
                const newPeriod = e.currentTarget.dataset.period;
                if (newPeriod === historyState.period) return;
                historyState.period = newPeriod;
                // Refetch stats for new period
                const newSummaryHtml = historyState.showSummary ? await this.renderHistorySummary(container, app, newPeriod) : '';
                this.renderHistoryList(container, app, historyState, false, newSummaryHtml, historyState.embedded === true);
            });
        });

        container.querySelectorAll('[data-action="history-analyze-ai"]').forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                const sessionId = parseInt(e.currentTarget.dataset.sessionId);
                if (!isNaN(sessionId)) {
                    this.analyzeWorkout(app, sessionId);
                }
            });
        });

        container.querySelectorAll('[data-action="open-history-session"]').forEach(card => {
            card.addEventListener('click', (e) => {
                e.stopPropagation();
                const sessionId = parseInt(e.currentTarget.dataset.sessionId);
                if (isNaN(sessionId)) return;
                if (historyState.embedded && app.openWorkoutRoute) {
                    // Keep the detail addressable: the URL becomes
                    // #workouts/history/<id>, so back and refresh work.
                    app.openWorkoutRoute({ view: 'history-detail', id: sessionId });
                    return;
                }
                this.renderHistoryDetail(container, app, sessionId);
            });
        });

        container.querySelector('[data-action="history-load-more"]')?.addEventListener('click', (e) => {
            e.stopPropagation();
            historyState.limit += 20;
            this.renderHistory(container, app, {
                limit: historyState.limit,
                append: true,
                embedded: historyState.embedded === true,
                showSummary: historyState.showSummary === true,
            });
        });
    },

    // Detailed history for one session: summary metrics, delta vs the previous
    // session, generated summary and per-exercise tonnage / e1RM trend lines.
    async renderHistoryDetail(container, app, sessionId, { subscreen = false } = {}) {
        if (!container) {
            console.error('[Workouts] renderHistoryDetail: container is null/undefined');
            return;
        }
        this.app = app;
        this.stopWorkoutTimer();
        container.innerHTML = Components.loadingSpinner();

        let detail;
        try {
            detail = await API.get(`/workouts/history/${sessionId}`, app.state.tokens.access);
        } catch (error) {
            console.error('[Workouts] History detail load error:', error);
            container.innerHTML = Components.errorState('Ошибка загрузки тренировки');
            return;
        }

        if (!detail) {
            container.innerHTML = Components.errorState('Тренировка не найдена');
            return;
        }

        const metrics = detail.metrics || {};
        const deltaPercent = detail.delta?.percent;
        const statusLabel = detail.status === 'completed' ? 'Завершена' : detail.status === 'cancelled' ? 'Отменена' : 'Активна';

        // Compact trend badge for the tonnage KPI tile: a single pill that names
        // the delta and the comparison session, so the tile reads as one line
        // instead of a separate block under the grid.
        const tonnageTrend = deltaPercent === null || deltaPercent === undefined
            ? `<span class="text-[10px] text-surface-400 dark:text-surface-500">Нет сравнения</span>`
            : `<span class="inline-flex items-center gap-1 text-[10px] font-semibold px-1.5 py-0.5 rounded-md ${deltaPercent >= 0
                ? 'text-lime-600 dark:text-lime-400 bg-lime-500/10 dark:bg-lime-400/10'
                : 'text-rose-500 dark:text-rose-400 bg-rose-500/10 dark:bg-rose-400/10'}">
                    <span>${deltaPercent >= 0 ? '▲' : '▼'}</span>
                    <span class="tabular-nums">${deltaPercent >= 0 ? '+' : ''}${deltaPercent}%</span>
                    <span class="font-normal opacity-70 truncate max-w-[110px]">к прошлой такой</span>
                </span>`;

        // Helper: parse equipment from exercise notes (format: "muscle_group / equipment | description")
        const getEquipmentFromNotes = (notes) => {
            if (!notes) return null;
            const parts = notes.split('/');
            if (parts.length >= 2) {
                const equipmentPart = parts[1].split('|')[0].trim();
                return equipmentPart;
            }
            return null;
        };

        const isBodyweight = (exercise) => getEquipmentFromNotes(exercise.notes) === 'bodyweight';

        const formatSetLoad = (set, exercise) => {
            if (isCardioExercise(exercise)) return cardioSetLine(set);
            const w = Number(set.weight_kg) || 0;
            const r = set.reps ?? '—';
            return w > 0 ? `${w} кг × ${r}` : `${r} повт.`;
        };

        const formatE1RM = (exercise) => {
            if (isBodyweight(exercise)) return '—';
            const e1rm = Math.round(exercise.best_e1rm || 0);
            return e1rm > 0 ? `${e1rm} кг` : '—';
        };

        const formatTonnage = (exercise) => {
            if (isBodyweight(exercise)) return '—';
            const tonnage = Math.round(exercise.tonnage_kg || 0);
            return tonnage > 0 ? `${tonnage} кг` : '—';
        };

        const exerciseBlocks = (detail.exercises || []).map(exercise => {
            const cardio = isCardioExercise(exercise);
            const tonnagePoints = exercise.tonnage_series || [];
            const e1rmPoints = exercise.e1rm_series || [];
            const bw = isBodyweight(exercise);
            const seconds = Number(exercise.cardio_duration_seconds)
                || (exercise.sets || []).reduce((sum, s) => sum + (Number(s.duration_seconds) || 0), 0);
            const meters = Number(exercise.cardio_distance_m)
                || (exercise.sets || []).reduce((sum, s) => sum + (Number(s.distance_m) || 0), 0);
            const cardioHead = [seconds ? formatClock(seconds) : '', formatKm(meters)].filter(Boolean).join(' · ') || '—';
            const substitutedBy = exercise.substituted_by_id != null
                ? (detail.exercises || []).find((item) => String(item.id) === String(exercise.substituted_by_id))
                : null;
            const substitutedFor = exercise.substituted_for_id != null
                ? (detail.exercises || []).find((item) => String(item.id) === String(exercise.substituted_for_id))
                : null;
            const substitutionNote = substitutedBy
                ? `<div class="text-[10px] font-semibold text-surface-500 dark:text-surface-400 mb-2">Заменено на «${this.escapeHtml(substitutedBy.name)}» после ${exercise.completed_sets} ${exercise.completed_sets === 1 ? 'подхода' : 'подходов'}</div>`
                : (substitutedFor
                    ? `<div class="text-[10px] font-semibold text-surface-500 dark:text-surface-400 mb-2">Замена оставшихся подходов: «${this.escapeHtml(substitutedFor.name)}»</div>`
                    : '');
            return `
                <div class="glass rounded-2xl p-4">
                    <div class="flex items-start justify-between gap-3 mb-3">
                        <h4 class="font-semibold text-sm min-w-0 flex-1 break-words" title="${this.escapeHtml(exercise.name)}">${this.escapeHtml(exercise.name)}</h4>
                        <span class="text-sm font-bold ${cardio ? 'text-sky-600 dark:text-sky-300' : 'text-primary-600 dark:text-primary-400'} flex-shrink-0">${cardio ? cardioHead : formatTonnage(exercise)}</span>
                    </div>
                    ${substitutionNote}

                    <div class="grid grid-cols-3 gap-2 text-center mb-3">
                        <div class="bg-surface-50 dark:bg-white/5 p-2 rounded-xl">
                            <div class="text-[10px] text-surface-400">Подходы</div>
                            <div class="text-sm font-bold">${exercise.completed_sets}/${exercise.total_sets}</div>
                        </div>
                        ${cardio ? `
                        <div class="bg-surface-50 dark:bg-white/5 p-2 rounded-xl">
                            <div class="text-[10px] text-surface-400">Время</div>
                            <div class="text-sm font-bold">${seconds ? formatClock(seconds) : '—'}</div>
                        </div>
                        <div class="bg-surface-50 dark:bg-white/5 p-2 rounded-xl">
                            <div class="text-[10px] text-surface-400">Дистанция</div>
                            <div class="text-sm font-bold">${formatKm(meters) || '—'}</div>
                        </div>` : `
                        <div class="bg-surface-50 dark:bg-white/5 p-2 rounded-xl">
                            <div class="text-[10px] text-surface-400">Повторений</div>
                            <div class="text-sm font-bold">${exercise.reps || 0}</div>
                        </div>
                        <div class="bg-surface-50 dark:bg-white/5 p-2 rounded-xl">
                            <div class="text-[10px] text-surface-400">≈1 ПМ</div>
                            <div class="text-sm font-bold">${formatE1RM(exercise)}</div>
                        </div>`}
                    </div>

                    ${!cardio && !bw ? `
                        <button type="button" data-action="view-exercise-progress" data-exercise-name="${this.escapeHtml(exercise.name)}"
                                class="w-full py-2 glass rounded-xl text-xs font-semibold text-primary-600 dark:text-primary-400 hover:bg-primary-500/10 transition-colors flex items-center justify-center gap-1.5">
                            <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z"/></svg>
                            Прогресс упражнения
                        </button>
                    ` : ''}

                    ${!cardio ? `
                    <div class="space-y-3">
                        ${tonnagePoints.length > 0 ? Components.sparkline(tonnagePoints, 60, 'Тоннаж по упражнению (кг)') : ''}
                        ${e1rmPoints.length > 0 ? Components.sparkline(e1rmPoints, 60, 'Оценка 1 ПМ (кг)') : ''}
                    </div>` : ''}

                    ${(exercise.sets || []).length > 0 ? `
                        <div class="mt-3 space-y-1">
                            ${[...(exercise.sets || [])].sort((a, b) => a.set_number - b.set_number).map((set, setIndex, arr) => `
                                <div class="flex items-center gap-2 text-xs ${set.is_completed ? '' : 'text-surface-400'}">
                                    <span class="w-5 text-center font-semibold">${set.set_number}</span>
                                    <span class="font-mono ${set.is_completed ? '' : 'line-through'}">${formatSetLoad(set, exercise)}</span>
                                    ${set.rpe ? `<span class="text-surface-400">RPE ${set.rpe}</span>` : ''}
                                </div>
                                ${set.rest_time_seconds != null && setIndex < arr.length - 1 ? this.renderRestTimeInline(set) : ''}
                            `).join('')}
                        </div>
                    ` : ''}
                </div>
            `;
        }).join('');

        const deletable = detail.status !== 'active' && !isNaN(parseInt(detail.id));
        const deleteButton = deletable
            ? `<button type="button" data-action="delete-session" data-session-id="${detail.id}"
                    class="text-surface-400 hover:text-red-500 dark:text-surface-500 dark:hover:text-red-400 flex-shrink-0"
                    aria-label="Удалить тренировку">🗑️</button>`
            : '';
        if (subscreen) {
            const shell = container.closest('.workouts-page');
            const titleEl = shell?.querySelector('[data-subscreen-title]');
            if (titleEl) titleEl.textContent = detail.name || 'Тренировка';
            const actionEl = shell?.querySelector('[data-subscreen-action]');
            if (actionEl) actionEl.innerHTML = deleteButton;
        }

        container.innerHTML = `
            <div class="${subscreen ? '' : 'p-4'}">
                ${subscreen ? '' : `
                <div class="flex items-center gap-3 mb-4">
                    <button data-action="history-detail-back" class="text-surface-500 hover:text-surface-900 text-lg">←</button>
                    <h2 class="text-xl font-bold truncate flex-1" title="${this.escapeHtml(detail.name || 'Тренировка')}">${this.escapeHtml(detail.name || 'Тренировка')}</h2>
                    ${deleteButton}
                </div>
                `}

                <p class="text-xs text-surface-500 dark:text-surface-400 mb-4">
                    ${detail.completed_at
                        ? `${Utils.formatDate(detail.completed_at)} · ${Utils.formatTime(detail.completed_at)}`
                        : 'Дата завершения не указана'}
                    · ${statusLabel}
                </p>

                <div class="grid grid-cols-2 gap-2 mb-4">
                    <div class="glass rounded-2xl p-3">
                        <p class="text-xs text-surface-500 dark:text-surface-400">Тоннаж</p>
                        <p class="text-2xl font-bold">${Math.round(metrics.tonnage_kg || 0)} кг</p>
                        ${tonnageTrend}
                    </div>
                    <div class="glass rounded-2xl p-3">
                        <p class="text-xs text-surface-500 dark:text-surface-400">Длительность</p>
                        <p class="text-2xl font-bold">${Utils.formatDurationHuman(metrics.duration_seconds || 0)}</p>
                    </div>
                    <div class="glass rounded-2xl p-3">
                        <p class="text-xs text-surface-500 dark:text-surface-400">Подходы</p>
                        <p class="text-2xl font-bold">${metrics.completed_sets || 0}<span class="text-sm font-normal text-surface-400">/${metrics.total_sets || 0}</span></p>
                    </div>
                    <div class="glass rounded-2xl p-3">
                        <p class="text-xs text-surface-500 dark:text-surface-400">Выполнено</p>
                        <p class="text-2xl font-bold">${metrics.completion_percent || 0}%</p>
                    </div>
                </div>

                ${(metrics.cardio_duration_seconds || metrics.cardio_distance_m) ? `
                    <div class="glass rounded-2xl p-3 mb-4 flex items-center justify-between gap-3">
                        <div>
                            <p class="text-xs text-surface-500 dark:text-surface-400">Кардио</p>
                            <p class="text-lg font-bold text-sky-600 dark:text-sky-300">
                                ${metrics.cardio_duration_seconds ? formatClock(metrics.cardio_duration_seconds) : '—'}
                                ${metrics.cardio_distance_m ? ` · ${formatKm(metrics.cardio_distance_m)}` : ''}
                            </p>
                        </div>
                        <span class="text-[11px] text-surface-400">${metrics.cardio_exercises_count || 0} упр.</span>
                    </div>` : ''}

                <div id="ai-workout-detail"></div>

                <h3 class="text-sm font-semibold text-surface-500 uppercase tracking-wider mb-3">
                    Упражнения (${(detail.exercises || []).length})
                </h3>
                ${(detail.exercises || []).length === 0
                    ? '<div class="text-center py-6 text-surface-400 text-sm">В тренировке нет упражнений</div>'
                    : `<div class="space-y-3">${exerciseBlocks}</div>`}
            </div>
        `;

        container.querySelector('[data-action="history-detail-back"]')?.addEventListener('click', (e) => {
            e.stopPropagation();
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
                if (app.openWorkoutRoute) {
                    app.openWorkoutRoute({ view: 'exercise', exercise: exerciseName });
                    return;
                }
                this.renderExerciseProgress(container, app, exerciseName);
            });
        });

        // Soft-delete a completed/cancelled session: confirm, call the delete
        // endpoint, drop any locally cached AI verdict, and jump back to the
        // list so statistics update on the next load. Offline deletes are not
        // queued (they are destructive reads of sets the server must remove);
        // the user is told to retry when back online.
        const deleteScope = subscreen ? (container.closest('.workouts-page') || container) : container;
        const deleteBtn = deleteScope.querySelector('[data-action="delete-session"]');
        if (deleteBtn) {
            deleteBtn.addEventListener('click', async (e) => {
                e.stopPropagation();
                const sessionId = parseInt(e.currentTarget.dataset.sessionId, 10);
                if (isNaN(sessionId)) return;
                if (!await Components.confirmModal({
                    title: 'Удалить тренировку?',
                    message: `Эта тренировка будет удалена безвозвратно: её упражнения, подходы и ИИ-разбор исчезнут.`,
                    confirmText: 'Удалить',
                    confirmClass: 'bg-red-600 hover:bg-red-700 text-white shadow-md',
                    cancelText: 'Назад'
                })) return;
                try {
                    await API.delete(`/workouts/sessions/${sessionId}`, app.state.tokens.access);
                    this.forgetAiPlan(sessionId);
                    this.forgetAiAnalysis(sessionId);
                    this.recentSessions = (this.recentSessions || []).filter(s => s.id !== sessionId);
                    app.showToast('Тренировка удалена', 'info');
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
                        // DELETE was queued by the API layer and will run when
                        // the connection returns; reflect it locally now.
                        this.forgetAiPlan(sessionId);
                        this.forgetAiAnalysis(sessionId);
                        this.recentSessions = (this.recentSessions || []).filter(s => s.id !== sessionId);
                        app.showToast('Удаление сохранено локально и выполнится при появлении связи', 'info');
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

        // The verdict is a separate read from the session detail (it has its own
        // quota and its own empty state), so the screen renders first and the card
        // lands in its slot without the detail waiting on it.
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
            const trigger = host.querySelector('[data-action="analyze-workout-ai"]');
            trigger?.addEventListener('click', async (e) => {
                e.stopPropagation();
                if (current?.available === true) {
                    app.showToast('Анализ тренировки уже сохранён.', 'info');
                    return;
                }
                draw(current, true);
                const next = await this.analyzeWorkout(app, sessionId, {
                    force: current?.available === true,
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
