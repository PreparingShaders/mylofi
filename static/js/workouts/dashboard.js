/**
 * Workout dashboard and summary screens: the home cards, personal records,
 * templates list, statistics view and the "start empty workout" action.
 *
 * Methods are mixed into the `Workouts` singleton, so `this` and shared state
 * (recentSessions, stats, currentSession) resolve exactly as before.
 */
import { API } from '../api.js';
import { Components } from '../components.js';
import { Utils } from '../utils.js';
import { LOCK_ICON } from './constants.js';

export const dashboardMethods = {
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
        // Use server-computed personal records (fallback to client-side for offline).
        // The server returns `best_*` fields, the local fallback returns the plain
        // ones; normalise both here so every consumer (top-3 and the full screen)
        // reads the same shape instead of rendering `undefined`/`NaN`.
        const rawRecords = stats?.personal_records || this.getPersonalRecords(recentSessions);
        const records = (rawRecords || []).map(record => this.normalizePersonalRecord(record));

        const templatesWidget = `
            <div class="mb-6">
                <div class="flex justify-between items-center mb-3">
                    <h3 class="text-sm font-semibold text-surface-500 uppercase tracking-wider">Мои шаблоны</h3>
                    <span class="text-xs text-primary-600 dark:text-primary-400 font-medium">${templates.length} шаблонов</span>
                </div>
                ${templates.length === 0
                    ? `<div class="glass rounded-2xl p-5 text-center">
                        <p class="text-sm text-surface-500 dark:text-surface-400 mb-3">Нет шаблонов — соберите первый</p>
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

                <!-- Personal Records (top 3) -->
                ${records?.length > 0 ? `
                    <div class="mb-6">
                        <div class="flex items-center justify-between mb-3">
                            <h3 class="text-sm font-semibold text-surface-500 uppercase tracking-wider">Личные рекорды</h3>
                            <button data-action="view-records" class="text-xs text-primary-600 dark:text-primary-400 font-semibold">Все →</button>
                        </div>
                        <div class="space-y-2">
                            ${records.slice(0, 3).map(record => `
                                <div class="glass rounded-xl p-3 flex items-center justify-between gap-3">
                                    <div class="min-w-0 flex-1">
                                        <h4 class="font-semibold text-sm truncate" title="${this.escapeHtml(record.name)}">${this.escapeHtml(record.name)}</h4>
                                        <p class="text-xs text-surface-500 dark:text-surface-400 mt-0.5">
                                            ${record.reps} повторений · ${record.weight_kg} кг${record.date ? ` · ${Utils.formatDate(record.date)}` : ''}
                                        </p>
                                    </div>
                                    <div class="text-right flex-shrink-0">
                                        <p class="text-lg font-bold text-primary-600 dark:text-primary-400">≈${Math.round(record.e1rm)} кг</p>
                                        <p class="text-[10px] text-surface-400">на 1 повтор</p>
                                    </div>
                                </div>
                            `).join('')}
                        </div>
                    </div>
                ` : ''}

                <!-- Main Action: Start Free-form Workout -->
                <div class="mb-6">
                    <button data-action="start-empty-workout"
                            ${hasActiveSession ? 'disabled aria-disabled="true"' : ''}
                            class="workout-complete-pill workout-start-pill btn-press w-full${hasActiveSession ? '' : ' cursor-pointer'}">
                        <svg class="w-6 h-6 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 4v16m8-8H4"/>
                        </svg>
                        <span class="text-lg font-bold">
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
                        <span class="text-[11px] text-surface-500">${historyData?.total > 0 ? `${historyData.total} тренировок` : 'Пусто'}</span>
                    </button>
                    <button data-action="show-build-workout" class="glass rounded-xl p-4 flex flex-col items-center gap-2 cursor-pointer btn-press">
                        <div class="w-10 h-10 rounded-xl bg-primary-100 dark:bg-primary-900/40 text-primary-600 dark:text-primary-400 flex items-center justify-center">
                            <svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 4v16m8-8H4"/></svg>
                        </div>
                        <span class="text-sm font-semibold">Собрать шаблон</span>
                        <span class="text-[11px] text-surface-500">Каталог упражнений</span>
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

    /**
     * Normalise one personal-record row to the shape the UI renders.
     *
     * `GET /workouts/statistics` answers with `best_reps` / `best_weight_kg` /
     * `best_e1rm` / `achieved_at`, while the offline fallback in
     * `getPersonalRecords` builds `reps` / `weight_kg` / `e1rm` / `date`. Reading
     * only one of the two shapes is what produced the "undefined повт. undefined
     * кг ≈NaN кг" card, so both are accepted and coerced to numbers here.
     */
    normalizePersonalRecord(record = {}) {
        const reps = Number(record.reps ?? record.best_reps);
        const weight = Number(record.weight_kg ?? record.best_weight_kg);
        const safeReps = Number.isFinite(reps) && reps > 0 ? reps : 0;
        const safeWeight = Number.isFinite(weight) && weight > 0 ? weight : 0;
        const rawE1rm = Number(record.e1rm ?? record.best_e1rm);
        // Epley is a safe fallback when the server did not ship an estimate.
        const e1rm = Number.isFinite(rawE1rm) && rawE1rm > 0
            ? rawE1rm
            : safeWeight * (1 + safeReps / 30);
        return {
            name: record.name || 'Упражнение',
            reps: Math.round(safeReps),
            weight_kg: Math.round(safeWeight * 10) / 10,
            e1rm: Number.isFinite(e1rm) ? e1rm : 0,
            date: record.date ?? record.achieved_at ?? null,
        };
    },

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
        const list = (records || this.getPersonalRecords(this.recentSessions || []))
            .map(record => this.normalizePersonalRecord(record));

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
                            <p class="text-2xl font-bold">${Utils.formatDurationHuman(stats?.total_duration_seconds || 0)}</p>
                        </div>
                        <div class="glass rounded-xl p-4">
                            <p class="text-sm text-surface-500 dark:text-surface-400">Средняя тренировка</p>
                            <p class="text-2xl font-bold">${Utils.formatDurationHuman(stats?.avg_workout_duration_seconds || 0)}</p>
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
