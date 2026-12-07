
import { API } from './api.js';
import { Components } from './components.js';
import { Utils } from './utils.js';
import { DB } from './db.js';
import { tonnageMethods } from './workouts/tonnage.js';
import { historyMethods } from './workouts/history.js';
import { aiMethods } from './workouts/ai.js';
import { builderMethods } from './workouts/builder.js';
import { storageMethods } from './workouts/storage.js';
import { offlineMethods } from './workouts/offline.js';
import { timerMethods } from './workouts/timer.js';
import { screenMethods } from './workouts/screen.js';

// Rest timer presets in seconds for the countdown mode.
const REST_TIMER_PRESETS = [30, 60, 90, 120, 180];

export const Workouts = {
    app: null,
    workoutTimerInterval: null,
    // The session the tracking screen is showing. A backgrounded app has its
    // timers suspended, so the resume handler uses this to wake the timer
    // up without re-rendering the screen.
    currentSession: null,
    recentSessions: [],
    stats: null,

    // Coach plan for the session in progress, { focus, motivation,
    // recommendations } as the /ai/workout-preview response. Kept on the instance
    // rather than on the session object because it describes the workout the user
    // is doing right now and must not survive into the next one.
    aiPlan: null,
    // Whether the set structure of any exercise was changed (add/remove set)
    // during this session - used to prompt for a template update on completion.
    exercisesModified: false,
    // Analysis request in flight: the trigger on the workout card disables
    // itself while the cascade is running, so a second tap cannot spend the
    // weekly allowance twice.
    _aiAnalysisLoading: false,
    isGeneratingPreview: false,
    // Timestamp of the last verdict ask, per session id: the client-side
    // half of the anti-spam, so the trigger stays quiet for half a minute
    // after a press no matter which surface asked.
    _aiAnalysisCooldowns: new Map(),
    // Wall-clock anchor for the session so workout duration travels with
    // completion. Sourced from the server's started_at when available.
    sessionStartTimestamp: null,

    // Rest timer: a count-up stopwatch that runs between two completed sets of
    // a workout. It starts when a set is completed (except the last of an
    // exercise) and stops — saving the elapsed seconds onto that set's
    // rest_time_seconds — when the next set is completed, or when the workout
    // is finished.
    // `activeRestForSetId` is the set the currently-running timer belongs to
    // (the set that was just completed; the elapsed time is its rest period).
    // `restTimerStartTime` is a Date.now() anchor so the displayed value never
    // drifts when the tab is backgrounded — only the interval needs rearming.
    // `lastSavedRestSetId` / `restSavedBySetId` remember the most recent save so
    // unchecking the set that triggered it can undo the written value.
    restTimerInterval: null,
    restTimerStartTime: null,
    // Absolute target timestamp the rest timer is counting down towards.
    // Using an absolute anchor (instead of elapsed-time arithmetic) means the
    // value is correct immediately after a backgrounded/frozen tab resumes,
    // without drift from the interval having been suspended.
    restTimerTargetTimestamp: null,
    // Planned duration in milliseconds — restored alongside the target so
    // the progress bar and save logic keep working on resume.
    restTimerPlannedDuration: null,
    // Dual-mode rest timer: 'timer' (countdown with presets) or
    // 'stopwatch' (count-up). Mode and last-used preset are persisted to
    // localStorage so the user's preference survives across workouts.
    restTimerMode: null,
    restTimerPresetSeconds: null,
    // True when the countdown has reached zero and is now counting overtime.
    restTimerOvertime: false,
    activeRestForSetId: null,
    activeRestExerciseId: null,
    lastSavedRestSetId: null,
    restSavedBySetId: null,
    // Per-exercise auto-start preference for the rest timer. Stored as a Map
    // keyed by exercise id; missing entries default to true (auto-start on).
    restAutoStart: null,
    // Active tab map per exercise during the session
    exerciseActiveTabs: new Map(),
    // Cached completed history sessions, available to computePrevText for
    // dynamically inserted set rows that are added outside of renderWorkoutScreen.
    completedHistorySessions: [],

    // Timer ID for pollForAiPlan polling, so it can be cancelled on unmount
    _aiPlanPollTimer: null,

    escapeHtml(value) {
        return String(value ?? '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    },

    /**
     * Centralized session state transition. Ensures consistent cleanup and
     * updates across all session changes.
     */
    setCurrentSession(session) {
        this.currentSession = session;
        this.sessionStartTimestamp = session?.started_at ? new Date(session.started_at).getTime() : null;
        if (session?.isLocal) {
            this.restAutoStart = this.restAutoStart || new Map();
        }
    },

    // Fetch the exercise catalog, caching to IndexedDB on success and
    // falling back to the local cache when the network is unavailable.
    async fetchExerciseCatalog(token) {
        try {
            const [meta, exercises] = await Promise.all([
                API.get('/workouts/exercises/meta', token),
                API.get('/workouts/exercises', token),
            ]);
            // Persist to IndexedDB for offline use (best-effort, never blocks the UI)
            try {
                await DB.saveExerciseCatalog(exercises);
                if (meta) await DB.saveExerciseCatalogMeta(meta);
            } catch (cacheError) {
                console.warn('[Workouts] Failed to cache exercise catalog:', cacheError);
            }
            return { meta, exercises, fromCache: false };
        } catch (error) {
            console.warn('[Workouts] Exercise catalog fetch failed, trying cache:', error);
            try {
                const [cachedExercises, cachedMeta] = await Promise.all([
                    DB.getExerciseCatalog(),
                    DB.getExerciseCatalogMeta(),
                ]);
                if (cachedExercises && cachedExercises.length > 0) {
                    return {
                        meta: cachedMeta || { muscle_groups: {}, equipment: {} },
                        exercises: cachedExercises,
                        fromCache: true,
                    };
                }
            } catch (cacheError) {
                console.error('[Workouts] Failed to read cached exercise catalog:', cacheError);
            }
            throw error;
        }
    },

    async render(container, app) {
        this.app = app;
        try {
        this.stopWorkoutTimer();
        // The dashboard replaces the tracking screen, so there is no session
        // on screen any more.
        this.setCurrentSession(null);
        // The filters sheet lives in the shared #modals host, so release its
        // scroll lock if it survived a navigation.
        this.closeTonnageFiltersSheet();
        let activeSession;
        let stats = null;
        let templates = [];
        let historyData = { sessions: [] };
        try {
            [activeSession, stats, templates, historyData] = await Promise.all([
                API.get('/workouts/sessions/active', app.state.tokens.access).catch(() => null),
                API.get('/workouts/statistics', app.state.tokens.access).catch(() => null),
                API.get('/workouts/templates', app.state.tokens.access).catch(() => []),
                API.get('/workouts/history?limit=100', app.state.tokens.access).catch(() => ({ sessions: [] })),
            ]);
        } catch (error) {
            console.error('[Workouts] Load error:', error);
        }

        // FIX: If active session is not ACTIVE (race condition after completion or DB replication lag),
        // retry up to 5 times with exponential backoff (300ms, 450ms, 675ms, 1012ms, 1518ms, max 2000ms).
        let retries = 5;
        let delay = 300;
        while (activeSession && activeSession.status !== 'active' && retries > 0) {
            console.log(`[Workouts] Active session status is "${activeSession.status}", retrying after ${delay}ms... (${retries} retries left)`);
            await new Promise(r => setTimeout(r, delay));
            try {
                const retrySession = await API.get('/workouts/sessions/active', app.state.tokens.access).catch(() => null);
                if (retrySession && retrySession.status !== 'active') {
                    retries--;
                    delay = Math.min(delay * 1.5, 2000);
                    continue;
                }
                activeSession = retrySession;
                break;
            } catch (error) {
                console.error('[Workouts] Retry fetch failed:', error);
                retries--;
                delay = Math.min(delay * 1.5, 2000);
            }
        }
        if (activeSession && activeSession.status !== 'active') {
            console.warn('[Workouts] All retries exhausted, session still not ACTIVE, treating as no active session');
            activeSession = null;
        }

        // A workout started offline lives only in localStorage until it is synced
        if (!activeSession) {
            activeSession = this.getActiveLocalSession();
            // Guard: a locally completed/cancelled session must not resurrect as active
            if (activeSession && (activeSession.key || activeSession.id) && this.isSessionClosedLocally(activeSession.key || activeSession.id)) {
                activeSession = null;
            }
        } else if (activeSession.id && this.isSessionClosedLocally(activeSession.id)) {
            // Completed offline and not yet replayed on the server
            activeSession = null;
        }

        // Check for completed sessions in localStorage that need syncing
        this.recoverCompletedSessions(app);

        const recentSessions = (historyData?.sessions || []).filter(s => s.status === 'completed');
        this.recentSessions = recentSessions;
        // Kept on the instance so the tonnage module can surface the streak
        // without rendering a second, redundant stats block.
        this.stats = stats;

        const hasActiveSession = !!activeSession;
        const activeMetrics = this.getWorkoutMetrics(activeSession || { exercises: [] });
        const activePercent = activeMetrics.total > 0
            ? Math.round((activeMetrics.completed / activeMetrics.total) * 100)
            : 0;
        const records = this.getPersonalRecords(recentSessions);

        const templatesWidget = `
            <div class="mb-6">
                <div class="flex justify-between items-center mb-3">
                    <h3 class="text-sm font-semibold text-surface-500 uppercase tracking-wider">Мои тренировки</h3>
                    <span class="text-xs text-primary-600 dark:text-primary-400 font-medium">${templates.length} шт.</span>
                </div>
                ${templates.length === 0
                    ? `<div class="glass rounded-2xl p-5 text-center">
                        <p class="text-sm text-surface-500 dark:text-surface-400 mb-3">Пока нет своих тренировок</p>
                        <button data-action="show-build-workout" class="px-4 py-2 bg-primary-600 text-white rounded-xl text-sm font-semibold">Собрать первую →</button>
                    </div>`
                    : `<div class="flex overflow-x-auto snap-x snap-mandatory gap-2.5 pb-2 scrollbar-none -mx-4 px-4">
                    ${templates.map(t => `
                        <div class="min-w-[198px] max-w-[216px] snap-center glass border ${hasActiveSession ? 'border-surface-200/70 dark:border-white/10 opacity-60' : ''} rounded-2xl p-3.5 flex flex-col justify-between shadow-sm">
                            <div class="flex-1 cursor-pointer" data-action="view-template" data-template-id="${t.id}">
                                <h4 class="font-bold text-sm truncate mb-1" title="${this.escapeHtml(t.name)}">${this.escapeHtml(t.name)}</h4>
                                <p class="text-[11px] text-surface-500 dark:text-surface-400 mb-1.5">${t.exercises.length} упр.</p>
                                <div class="text-[10px] text-surface-400 truncate mb-2.5">
                                    ${t.exercises.map(ex => this.escapeHtml(ex.name)).join(', ')}
                                </div>
                            </div>
                            <div class="flex gap-1.5">
                                <button data-action="start-template" data-template-id="${t.id}" ${hasActiveSession ? 'disabled' : ''}
                                        class="flex-1 min-w-0 py-1.5 flex items-center justify-center gap-1.5 ${hasActiveSession ? 'bg-surface-200 dark:bg-white/10 text-surface-500 dark:text-surface-400 cursor-not-allowed' : 'bg-primary-600 text-white'} rounded-xl text-[11px] font-semibold text-center shadow-sm">
                                    ${hasActiveSession ? `${LOCK_ICON}<span>Активна</span>` : '<span>Старт</span>'}
                                </button>
<button data-action="start-template-ai" data-template-id="${t.id}" ${hasActiveSession ? 'disabled' : ''}
                                         title="Старт + ИИ" aria-label="Начать ${this.escapeHtml(t.name)} с ИИ-тренером"
                                         class="flex-1 min-w-0 py-1.5 flex items-center justify-center gap-1.5 ${hasActiveSession ? 'bg-surface-200 dark:bg-white/10 text-surface-500 dark:text-surface-400 cursor-not-allowed' : 'bg-purple-500/10 dark:bg-purple-500/20 border border-purple-500/30 text-purple-600 dark:text-purple-300 hover:bg-purple-500/20 dark:hover:bg-purple-500/30'} rounded-xl text-[11px] font-semibold text-center shadow-sm">
                                      ${hasActiveSession ? `${LOCK_ICON}<span>Активна</span>` : '<span>✦ Старт + ИИ</span>'}
                                  </button>
                            </div>
                        </div>
                    `).join('')}
                </div>`}
            </div>
        `;

        let html = `
            <div class="p-4">
                <div class="flex justify-between items-center mb-4">
                    <h2 class="text-xl font-bold">Тренировки</h2>
                </div>

                <div id="tonnage-module" class="mb-6">
                    ${this.renderTonnageModule(this.tonnageData)}
                </div>

                ${activeSession
                    ? `<div class="bg-lime-50 dark:bg-lime-900/20 border border-lime-200 dark:border-lime-800 rounded-xl p-4 mb-6 shadow-sm">
                        <div class="flex items-center justify-between mb-2">
                            <h3 class="font-semibold text-lime-700 dark:text-lime-300">Активная тренировка</h3>
                            <span class="flex items-center gap-1.5 text-sm font-mono tabular-nums text-lime-700 dark:text-lime-300">
                                <span class="w-2.5 h-2.5 rounded-full bg-lime-500 animate-pulse"></span>
                                <span id="dashboard-workout-timer">${this.formatTimer(this.getElapsedSeconds(activeSession))}</span>
                            </span>
                        </div>
                        <p class="text-sm text-surface-600 dark:text-surface-300 mb-3">${this.escapeHtml(activeSession.name || 'Без названия')}</p>
                        <div class="mb-3">
                            <div class="flex items-center justify-between gap-2 mb-1">
                                <span class="text-xs font-semibold text-surface-600 dark:text-surface-300">Сделано ${activeMetrics.completed} из ${activeMetrics.total} подходов (${activePercent}%)</span>
                                <span class="text-xs font-semibold text-surface-600 dark:text-surface-300">${Math.round(activeMetrics.tonnage)} кг</span>
                            </div>
                            <div class="h-2 w-full rounded-full bg-surface-200 dark:bg-white/10 overflow-hidden">
                                <div class="h-full rounded-full bg-surface-800 dark:bg-zinc-100 transition-all duration-300" style="width: ${activePercent}%"></div>
                            </div>
                        </div>
                        <button data-action="resume-workout" data-session-id="${activeSession.isLocal ? activeSession.key : activeSession.id}"
                                class="w-full py-2.5 bg-primary-600 text-white dark:bg-white dark:text-zinc-950 rounded-xl text-sm font-semibold shadow-md">
                            Продолжить тренировку →
                        </button>
                    </div>`
                    : ''}

                ${templatesWidget}

                <!-- Main Action: Start Free-form Workout -->
                <div class="mb-6">
                    <button data-action="start-empty-workout"
                            class="w-full py-4 glass-strong border border-primary-500/30 rounded-2xl flex items-center justify-center gap-3 shadow-lg ${hasActiveSession ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer btn-press hover:border-primary-500'}">
                        <svg class="w-6 h-6 text-primary-600 dark:text-primary-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 4v16m8-8H4"/>
                        </svg>
                        <span class="text-lg font-bold ${hasActiveSession ? 'text-surface-400 dark:text-surface-500' : 'text-primary-600 dark:text-primary-400'}">
                            ${hasActiveSession ? 'Активная тренировка' : 'Начать тренировку'}
                        </span>
                    </button>
                </div>

                <!-- Secondary actions row (History, Build Template, Records) -->
                <div class="grid grid-cols-2 gap-3 mb-6">
                    <button data-action="view-history" class="glass rounded-xl p-4 flex flex-col items-center gap-2 cursor-pointer btn-press">
                        <div class="w-10 h-10 rounded-xl bg-primary-100 dark:bg-primary-900/40 text-primary-600 dark:text-primary-400 flex items-center justify-center">
                            <svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 8v4l3 2m6-2a9 9 0 11-18 0 9 9 0 0118 0z"/></svg>
                        </div>
                        <span class="text-sm font-semibold">История</span>
                        <span class="text-[11px] text-surface-500">${recentSessions.length > 0 ? `${recentSessions.length} тренировок` : 'Пусто'}</span>
                    </button>
                    <button data-action="show-build-workout" class="glass rounded-xl p-4 flex flex-col items-center gap-2 cursor-pointer btn-press">
                        <div class="w-10 h-10 rounded-xl bg-primary-100 dark:bg-primary-900/40 text-primary-600 dark:text-primary-400 flex items-center justify-center">
                            <svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 4v16m8-8H4"/></svg>
                        </div>
                        <span class="text-sm font-semibold">Собрать шаблон</span>
                        <span class="text-[11px] text-surface-500">Каталог 220+ упр.</span>
                    </button>
                </div>
            </div>
        `;

        container.innerHTML = html;

        this.bindTonnageModuleEvents(container, app);
        // Fire-and-forget: the module already rendered from the local history
        // fallback, so the dashboard stays interactive while the API call runs.
        this.refreshTonnageModule(app).catch(error =>
            console.warn('[Workouts] Tonnage refresh failed:', error));

        container.querySelector('[data-action="start-empty-workout"]')?.addEventListener('click', (e) => {
            if (hasActiveSession) return; // Disabled state handled by CSS
            e.stopPropagation();
            this.startEmptyWorkout(app);
        });
        container.querySelectorAll('[data-action="show-build-workout"]').forEach(el => {
            el.addEventListener('click', (e) => {
                e.stopPropagation();
                this.showBuildWorkout(app);
            });
        });
        container.querySelectorAll('[data-action="view-records"]').forEach(el => {
            el.addEventListener('click', () => this.renderPersonalRecords(container, app, records));
        });
        container.querySelectorAll('[data-action="view-templates"]').forEach(el => {
            el.addEventListener('click', () => app.showPage('templates'));
        });
        container.querySelector('[data-action="resume-workout"]')?.addEventListener('click', (e) => {
            e.stopPropagation();
            const sessionId = e.currentTarget.dataset.sessionId;
            this.renderWorkoutScreen(container, app, sessionId.startsWith('local-') ? sessionId : parseInt(sessionId));
        });

        container.querySelectorAll('[data-action="view-template"]').forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                const templateId = parseInt(e.currentTarget.dataset.templateId);
                const template = templates.find(t => t.id === templateId);
                if (template) {
                    this.renderTemplateDetails(container, app, template);
                }
            });
        });

        container.querySelectorAll('[data-action="start-template"]').forEach(btn => {
            btn.addEventListener('click', async (e) => {
                e.stopPropagation();
                const button = e.currentTarget;
                const templateId = parseInt(button.dataset.templateId);
                const originalHtml = button.innerHTML;

                button.disabled = true;
                button.innerHTML = '<span>Запуск...</span>';

                // Запускаем API запрос СРАЗУ, параллельно с отсчетом
                const startEndpoint = `/workouts/templates/${templateId}/start`;
                await app.ensureFreshToken();
                const sessionPromise = API.post(startEndpoint, {}, app.state.tokens.access);

                // Запускаем отсчет
                this.renderCountdown(container, () => {});

                try {
                    const session = await sessionPromise;

                    // Рендерим экран
                    await this.renderWorkoutScreen(container, app, session.id);
                } catch (err) {
                    const template = templates.find(t => t.id === templateId);
                    if (err?.offlineQueued && template) {
                        const localSession = await this.startLocalSessionFromTemplate(app, template, startEndpoint);
                        await this.renderWorkoutScreen(container, app, localSession.key);
                        return;
                    }
                    console.error('Start template error:', err);
                    app.showToast(err.message || 'Ошибка запуска', 'error');
                    if (button) {
                        button.disabled = false;
                        button.innerHTML = originalHtml;
                    }
                }
            });
        });

        container.querySelectorAll('[data-action="start-template-ai"]').forEach(btn => {
            btn.addEventListener('click', async (e) => {
                e.stopPropagation();
                // Guard before any state change: a second tap on another template
                // while a preview is in flight must not disable and strand that button.
                if (this.isGeneratingPreview) return;
                const templateId = parseInt(btn.dataset.templateId);
                btn.disabled = true;
                try {
                    await this.startTemplateWithAi(container, app, templateId, btn);
                } finally {
                    // The method also clears its own lock in its finally; this covers
                    // the early-return paths (premium, offline, guard) that bypass it.
                    if (btn) btn.disabled = false;
                }
            });
        });

        if (activeSession) {
            this.startWorkoutTimer(activeSession, 'dashboard-workout-timer');
        }
        } catch (error) {
            console.error('[Workouts] Render error:', error);
            container.innerHTML = Components.errorState('Ошибка загрузки данных');
        }
    },

    getElapsedSeconds(session) {
        if (!session || !session.started_at) return 0;
        const startTime = new Date(session.started_at).getTime();
        if (isNaN(startTime)) return 0;
        return Math.max(0, Math.floor((Date.now() - startTime) / 1000));
    },

    getPersonalRecords(sessions) {
        const best = new Map();

        (sessions || []).forEach(session => {
            (session.exercises || []).forEach(ex => {
                (ex.sets || []).forEach(set => {
                    const weight = set.weight_kg || 0;
                    if (!set.is_completed || weight <= 0 || !set.reps) return;
                    const key = ex.name.trim().toLowerCase();
                    // Epley: оценочный максимум на 1 повтор
                    const e1rm = weight * (1 + set.reps / 30);
                    const current = best.get(key);
                    if (!current || e1rm > current.e1rm) {
                        best.set(key, {
                            name: ex.name,
                            weight_kg: weight,
                            reps: set.reps,
                            e1rm,
                            date: session.completed_at || session.started_at || null,
                        });
                    }
                });
            });
        });

        return [...best.values()].sort((a, b) => b.e1rm - a.e1rm);
    },

    formatTimer(seconds) {
        const h = Math.floor(seconds / 3600);
        const m = Math.floor((seconds % 3600) / 60);
        const s = Math.floor(seconds % 60);
        if (h > 0) {
            return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
        }
        return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
    },

    startWorkoutTimer(session, elementId = 'workout-timer') {
        // Only clear the workout timer interval — do NOT dismiss the rest timer.
        // The rest timer state survives across re-renders and resumes; dismissing
        // it here would wipe the target timestamp just restored by the caller.
        if (this.workoutTimerInterval) {
            clearInterval(this.workoutTimerInterval);
            this.workoutTimerInterval = null;
        }
        if (!session || !session.started_at) return;

        const startTime = new Date(session.started_at).getTime();
        if (isNaN(startTime)) return;
        const timerEl = document.getElementById(elementId);
        if (!timerEl) return;

        const updateTimer = () => {
            const el = document.getElementById(elementId);
            if (!el) {
                this.stopWorkoutTimer();
                return;
            }
            el.textContent = this.formatTimer(Math.floor((Date.now() - startTime) / 1000));
        };

        updateTimer();
        this.workoutTimerInterval = setInterval(updateTimer, 1000);
    },

    stopWorkoutTimer() {
        if (this.workoutTimerInterval) {
            clearInterval(this.workoutTimerInterval);
            this.workoutTimerInterval = null;
        }
        // Full cleanup of the rest timer on screen unmount: discard any running
        // stopwatch without persisting and clear all timer state so a fresh
        // workout screen starts from a clean slate.
        this.dismissRestTimer();
    },

    /**
     * Full cleanup for the Workouts module. Call on logout, page unload,
     * or when the workout screen is permanently closed.
     */
    destroy() {
        // Stop workout timer
        this.stopWorkoutTimer();
        
        // Cancel any in-flight AI plan polling
        this.cancelAiPlanPoll();
        
        // Release the drum picker's global key listener if it survived.
        this.cleanupDrumPicker();
        
        // Clear current session reference
        this.setCurrentSession(null);
    },

    // Render summary statistics panel for history
    async startEmptyWorkout(app) {
        this.app = app;
        this.stopWorkoutTimer();

        // Create empty local session immediately (no network needed)
        const session = this.buildEmptyLocalSession();
        this.saveLocalSession(session);

        // Open workout screen directly
        await this.renderWorkoutScreen(app.elements.pageContent, app, session.key);
    },

    renderPersonalRecords(container, app, records = null) {
        this.app = app;
        this.stopWorkoutTimer();
        const list = records || this.getPersonalRecords(this.recentSessions || []);

        container.innerHTML = `
            <div class="p-4">
                <div class="flex items-center mb-4">
                    <button data-action="back-to-workouts" class="mr-3 text-surface-500 hover:text-surface-900 dark:text-surface-400">←</button>
                    <h2 class="text-xl font-bold">Личные рекорды</h2>
                </div>

                ${list.length === 0
                    ? '<div class="text-center py-8 text-surface-400">Рекордов пока нет. Завершите тренировку с весами.</div>'
                    : `<div class="space-y-2">
                        ${list.map(record => `
                            <div class="glass rounded-2xl p-4 flex items-center justify-between gap-3">
                                <div class="min-w-0 flex-1">
                                    <h3 class="font-semibold text-sm truncate" title="${this.escapeHtml(record.name)}">${this.escapeHtml(record.name)}</h3>
                                    <p class="text-xs text-surface-500 dark:text-surface-400 mt-0.5">
                                        ${record.reps} повт.${record.date ? ` · ${Utils.formatDate(record.date)}` : ''}
                                    </p>
                                </div>
                                <div class="text-right flex-shrink-0">
                                    <p class="text-lg font-bold text-primary-600 dark:text-primary-400">${record.weight_kg} кг</p>
                                    <p class="text-[11px] text-surface-400">≈${Math.round(record.e1rm)} кг на 1 повтор</p>
                                </div>
                            </div>
                        `).join('')}
                    </div>`}
            </div>
        `;

        container.querySelector('[data-action="back-to-workouts"]')?.addEventListener('click', (e) => {
            e.stopPropagation();
            this.render(container, app);
        });
    },

    async renderTemplatesScreen(container, app) {
        this.app = app;
        try {
            const [templates, activeSession] = await Promise.all([
                API.get('/workouts/templates', app.state.tokens.access),
                API.get('/workouts/sessions/active', app.state.tokens.access).catch(() => null)
            ]);
            const safeTemplates = templates || [];
            const hasActiveSession = !!activeSession || !!this.getActiveLocalSession();
            let html = `
                <div class="p-4">
                    <div class="flex items-center justify-between mb-4">
                        <button data-action="back-to-workouts" class="text-surface-500 hover:text-surface-900">←</button>
                        <h2 class="text-xl font-bold">Шаблоны</h2>
                        <button data-action="create-template" class="px-4 py-2 bg-primary-600 text-white dark:bg-white dark:text-zinc-950 rounded-xl text-sm font-medium">+ Создать</button>
                    </div>
                    <div class="space-y-3">
                        ${safeTemplates.map(t => `
                            <div class="glass rounded-xl p-4 flex justify-between items-center gap-3 ${hasActiveSession ? 'opacity-60' : ''}">
                                <div class="min-w-0">
                                    <h3 class="font-semibold truncate">${this.escapeHtml(t.name)}</h3>
                                    <p class="text-xs text-surface-400">${t.exercises.length} упр.</p>
                                </div>
                                <div class="flex items-center gap-1.5 flex-shrink-0">
                                    <button data-action="start-template" data-template-id="${t.id}" ${hasActiveSession ? 'disabled' : ''}
                                            class="px-2.5 py-1.5 flex items-center gap-1 whitespace-nowrap ${hasActiveSession ? 'bg-surface-200 dark:bg-white/10 text-surface-500 dark:text-surface-400 cursor-not-allowed' : 'bg-primary-600 text-white'} rounded-lg text-[11px] font-semibold">
                                        ${hasActiveSession ? `${LOCK_ICON}<span>Активна</span>` : '<span>Старт</span>'}
                                    </button>
<button data-action="start-template-ai" data-template-id="${t.id}" ${hasActiveSession ? 'disabled' : ''}
                                            title="Старт + AI" aria-label="Начать ${this.escapeHtml(t.name)} с ИИ-тренером"
                                            class="px-2.5 py-1.5 flex items-center gap-1 whitespace-nowrap ${hasActiveSession ? 'bg-surface-200 dark:bg-white/10 text-surface-500 dark:text-surface-400 cursor-not-allowed' : 'px-3 py-2 rounded-xl bg-lime-500/10 hover:bg-lime-500/20 text-lime-700 dark:text-lime-300 border border-lime-500/30 text-xs font-semibold transition-all flex items-center gap-1.5'} rounded-lg text-[11px] font-semibold">
                                        ${hasActiveSession ? `${LOCK_ICON}<span>Активна</span>` : '<span>Старт + AI</span>'}
                                    </button>
                                </div>
                            </div>
                        `).join('')}
                    </div>
                </div>
            `;
            container.innerHTML = html;
            container.querySelector('[data-action="back-to-workouts"]')?.addEventListener('click', (e) => {
                e.stopPropagation();
                app.showPage('workouts');
            });
            container.querySelector('[data-action="create-template"]')?.addEventListener('click', () => {
                this.showCreateTemplateModal(app);
            });
        container.querySelectorAll('[data-action="view-template"]').forEach(btn => {
            btn.addEventListener('click', (e) => {
                const templateId = parseInt(e.currentTarget.dataset.templateId);
                const template = templates.find(t => t.id === templateId);
                if (template) {
                    this.renderTemplateDetails(container, app, template);
                }
            });
        });

        container.querySelectorAll('[data-action="start-template"]').forEach(btn => {
            btn.addEventListener('click', async (e) => {
                const button = e.currentTarget;
                const templateId = parseInt(button.dataset.templateId);
                const originalHtml = button.innerHTML;
                
                button.disabled = true;
                button.innerHTML = '<span>Запуск...</span>';
                
                // Запускаем API запрос СРАЗУ, параллельно с отсчетом
                const startEndpoint = `/workouts/templates/${templateId}/start`;
                const sessionPromise = API.post(startEndpoint, {}, app.state.tokens.access);

                // Запускаем отсчет
                this.renderCountdown(container, () => {});

                try {
                    const session = await sessionPromise;

                    // Рендерим экран (не блокируя отсчет)
                    await this.renderWorkoutScreen(app.elements.pageContent, app, session.id);
                } catch (err) {
                    const template = templates.find(t => t.id === templateId);
                    if (err?.offlineQueued && template) {
                        const localSession = await this.startLocalSessionFromTemplate(app, template, startEndpoint);
                        await this.renderWorkoutScreen(app.elements.pageContent, app, localSession.key);
                        return;
                    }
                    app.showToast(err.message || 'Ошибка запуска', 'error');
                    button.disabled = false;
                    button.innerHTML = originalHtml;
                }
            });
        });

        container.querySelectorAll('[data-action="start-template-ai"]').forEach(btn => {
            btn.addEventListener('click', async (e) => {
                e.stopPropagation();
                if (this.isGeneratingPreview) return;
                const templateId = parseInt(btn.dataset.templateId);
                btn.disabled = true;
                try {
                    await this.startTemplateWithAi(container, app, templateId, btn);
                } finally {
                    if (btn) btn.disabled = false;
                }
            });
        });
        } catch (err) {
            console.error('[Workouts] Templates screen error:', err);
            container.innerHTML = Components.errorState('Ошибка загрузки шаблонов');
        }
    },

    async renderStatisticsScreen(container, app) {
        this.app = app;
        try {
            const stats = await API.get('/workouts/statistics', app.state.tokens.access);
            if (!stats) {
                container.innerHTML = Components.errorState('Данные статистики недоступны');
                return;
            }
            let html = `
                <div class="p-4">
                    <div class="flex items-center mb-4">
                        <button data-action="back-to-workouts" class="mr-3 text-surface-500 hover:text-surface-900">←</button>
                        <h2 class="text-xl font-bold">Статистика</h2>
                    </div>
                    <div class="grid grid-cols-2 gap-3 mb-6">
                        <div class="bg-primary-50 dark:bg-primary-900/20 rounded-xl p-4">
                            <p class="text-sm text-primary-700 dark:text-primary-300">Всего тренировок</p>
                            <p class="text-3xl font-bold text-primary-900 dark:text-primary-100">${stats?.total_workouts || 0}</p>
                        </div>
                        <div class="bg-primary-50 dark:bg-primary-900/20 rounded-xl p-4">
                            <p class="text-sm text-primary-700 dark:text-primary-300">На этой неделе</p>
                            <p class="text-3xl font-bold text-primary-900 dark:text-primary-100">${stats?.workouts_this_week || 0}</p>
                        </div>
                        <div class="bg-primary-50 dark:bg-primary-900/20 rounded-xl p-4">
                            <p class="text-sm text-primary-700 dark:text-primary-300">В этом месяце</p>
                            <p class="text-3xl font-bold text-primary-900 dark:text-primary-100">${stats?.workouts_this_month || 0}</p>
                        </div>
                        <div class="bg-primary-50 dark:bg-primary-900/20 rounded-xl p-4">
                            <p class="text-sm text-primary-700 dark:text-primary-300">Серия (недель)</p>
                            <p class="text-3xl font-bold text-primary-900 dark:text-primary-100">${stats?.current_streak_weeks || 0}</p>
                        </div>
                    </div>
                    <div class="grid grid-cols-2 gap-3 mb-6">
                        <div class="glass rounded-xl p-4">
                            <p class="text-sm text-surface-500 dark:text-surface-400">Общий объём</p>
                            <p class="text-2xl font-bold">${stats?.total_volume_kg?.toLocaleString() || 0} кг</p>
                        </div>
                        <div class="glass rounded-xl p-4">
                            <p class="text-sm text-surface-500 dark:text-surface-400">Всего подходов</p>
                            <p class="text-2xl font-bold">${stats?.total_sets || 0}</p>
                        </div>
                        <div class="glass rounded-xl p-4">
                            <p class="text-sm text-surface-500 dark:text-surface-400">Общее время</p>
                            <p class="text-2xl font-bold">${stats?.total_duration_hours || 0} ч</p>
                        </div>
                        <div class="glass rounded-xl p-4">
                            <p class="text-sm text-surface-500 dark:text-surface-400">Средняя тренировка</p>
                            <p class="text-2xl font-bold">${stats?.avg_workout_duration_min || 0} мин</p>
                        </div>
                    </div>
                    ${stats?.top_exercises?.length > 0 ? `
                        <div class="mb-6">
                            <h3 class="font-semibold mb-3">Топ упражнений по объёму</h3>
                            <div class="space-y-2">
                                ${stats.top_exercises.map((ex, i) => `
                                    <div class="glass rounded-xl p-3 flex justify-between items-center">
                                        <div class="flex items-center gap-3">
                                            <span class="text-sm text-surface-400 w-6">${i + 1}.</span>
                                            <span class="font-medium">${this.escapeHtml(ex.name)}</span>
                                        </div>
                                        <div class="text-right">
                                            <p class="text-sm font-semibold">${ex.volume_kg.toLocaleString()} кг</p>
                                            <p class="text-xs text-surface-400">${ex.sets} подходов</p>
                                        </div>
                                    </div>
                                `).join('')}
                            </div>
                        </div>
                    ` : ''}
                </div>
            `;
            container.innerHTML = html;
            container.querySelector('[data-action="back-to-workouts"]')?.addEventListener('click', (e) => {
                e.stopPropagation();
                app.showPage('workouts');
            });
        } catch (err) {
            app.showToast('Ошибка загрузки статистики', 'error');
        }
    },
};

Object.assign(Workouts, tonnageMethods, historyMethods, aiMethods, builderMethods, storageMethods, offlineMethods, timerMethods, screenMethods);
