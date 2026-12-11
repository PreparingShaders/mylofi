/**
 * «Дневник» — the default workout tab: what to do now, how the week is going
 * and what happened last time.
 *
 * The screen paints its skeleton immediately and loads data in the background.
 * The active-session read is never retried in a blocking loop; if the server
 * still says the last session is closing, the card simply does not appear and
 * the start card takes its place.
 */
import { API } from '../api.js';
import { Utils } from '../utils.js';

const DAY_LABELS = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];

// A cardio-only session has zero tonnage, so the diary cards would otherwise
// read "0 кг". Show the time and distance the workout carries instead.
const formatCardioLoad = (metrics) => {
    if (!metrics?.cardioSeconds && !metrics?.cardioMeters) return '';
    const parts = [];
    if (metrics.cardioSeconds > 0) {
        parts.push(Utils.formatDurationHuman(metrics.cardioSeconds));
    }
    if (metrics.cardioMeters > 0) {
        parts.push(`${Number((metrics.cardioMeters / 1000).toFixed(2))} км`);
    }
    return parts.join(' · ');
};

export const diaryMethods = {
    async renderDiary(container, app) {
        this.app = app;
        this.stopWorkoutTimer();
        this.setCurrentSession(null);
        this.closeTonnageFiltersSheet();

        this.renderWorkoutFrame(container, app, 'diary', this.renderDiarySkeleton());
        const body = container.querySelector('#workouts-body');
        if (!body) return;

        const data = await this.loadDiaryData(app);
        if (this.route?.tab !== 'diary') return;
        if (!container.querySelector('#workouts-body')) return;

        this._diaryData = data;
        this.recentSessions = data.recent;
        this.stats = data.stats;

        body.innerHTML = this.renderDiaryBody(data);
        this.bindDiaryEvents(container, app, data);

        if (data.active) {
            this.startWorkoutTimer(data.active, 'dashboard-workout-timer');
        }
    },

    async loadDiaryData(app) {
        const token = app.state.tokens.access;
        const [activeResult, historyResult, tonnageResult, templatesResult, statsResult] = await Promise.allSettled([
            API.get('/workouts/sessions/active', token),
            API.get('/workouts/history?limit=3', token),
            API.get('/workouts/tonnage?period=week', token),
            API.get('/workouts/templates', token),
            API.get('/workouts/statistics', token),
        ]);

        let active = activeResult.status === 'fulfilled' ? activeResult.value : null;
        if (active && (active.status !== 'active' || this.isSessionClosedLocally(active.id))) active = null;
        if (!active) {
            active = this.getActiveLocalSession();
            if (active && (active.key || active.id) && this.isSessionClosedLocally(active.key || active.id)) {
                active = null;
            }
        }

        this.recoverCompletedSessions(app);

        const history = historyResult.status === 'fulfilled' ? historyResult.value : null;
        const allRecent = (history?.sessions || []).filter(session => session.status === 'completed');
        const recent = allRecent.slice(0, 3);
        const tonnage = tonnageResult.status === 'fulfilled' ? tonnageResult.value : null;
        const templates = templatesResult.status === 'fulfilled' && Array.isArray(templatesResult.value)
            ? templatesResult.value
            : [];
        const stats = statsResult.status === 'fulfilled' ? statsResult.value : null;

        // The tonnage endpoint compares against an equal-length rolling window,
        // which at the start of a week is the tail of the previous week rather
        // than "the same moment last week". Pull that window explicitly so the
        // diary can show a fair week-over-week delta.
        let previousWeekTonnage = null;
        if (tonnage?.range?.start && tonnage?.range?.end) {
            try {
                const start = new Date(tonnage.range.start);
                const end = new Date(tonnage.range.end);
                start.setUTCDate(start.getUTCDate() - 7);
                end.setUTCDate(end.getUTCDate() - 7);
                previousWeekTonnage = await API.get(
                    `/workouts/tonnage?start_date=${encodeURIComponent(start.toISOString())}&end_date=${encodeURIComponent(end.toISOString())}`,
                    token,
                );
            } catch (error) {
                console.warn('[Workouts] Previous week tonnage load error:', error);
            }
        }

        const records = (stats?.personal_records || []).map(record => this.normalizePersonalRecord(record));
        const freshRecord = this.findFreshRecord(recent, records);

        return {
            active,
            recent,
            templates,
            tonnage,
            previousWeekTonnage,
            stats,
            records,
            freshRecord,
            lastSession: allRecent[0] || null,
        };
    },

    /**
     * A record is "fresh" only when one of the last three sessions produced the
     * same estimated 1RM as the all-time best for that exercise. The server's
     * `achieved_at` is the latest completion date in the exercise group, so it
     * alone would announce a record on every recent workout.
     */
    findFreshRecord(recent, records) {
        if (!records.length) return null;
        const byName = new Map(records.map(record => [record.name.trim().toLowerCase(), record]));
        const weekStart = new Date();
        weekStart.setHours(0, 0, 0, 0);
        weekStart.setDate(weekStart.getDate() - 6);

        for (const session of recent) {
            const stamp = new Date(session.completed_at || session.started_at);
            if (isNaN(stamp.getTime()) || stamp < weekStart) continue;
            for (const exercise of session.exercises || []) {
                const best = byName.get((exercise.name || '').trim().toLowerCase());
                if (!best) continue;
                for (const set of exercise.sets || []) {
                    if (!set.is_completed || !(set.weight_kg > 0) || !(set.reps > 0)) continue;
                    const e1rm = set.weight_kg * (1 + set.reps / 30);
                    if (Math.abs(e1rm - best.e1rm) <= Math.max(0.5, best.e1rm * 0.01)) {
                        return {
                            name: exercise.name,
                            weight: set.weight_kg,
                            reps: set.reps,
                            e1rm: Math.round(e1rm),
                        };
                    }
                }
            }
        }
        return null;
    },

    renderDiaryBody(data) {
        const blocks = [];
        blocks.push(this.renderWeekPulse(data.tonnage, data.previousWeekTonnage));
        blocks.push(data.active
            ? this.renderActiveSessionCard(data.active)
            : this.renderStartCard(data.lastSession));

        blocks.push(this.renderQuickTemplates(data.templates, data.recent));
        blocks.push(this.renderRecentSessions(data.recent));
        if (data.freshRecord) blocks.push(this.renderRecordBanner(data.freshRecord));

        return `<div class="space-y-5">${blocks.join('')}</div>`;
    },

    renderActiveSessionCard(session) {
        const metrics = this.getWorkoutMetrics(session);
        const percent = metrics.total > 0 ? Math.round((metrics.completed / metrics.total) * 100) : 0;
        const sessionId = session.isLocal ? session.key : session.id;
        const cardioLoad = formatCardioLoad(metrics);
        const loadLabel = metrics.tonnage > 0 || !cardioLoad
            ? Utils.formatTonnage(metrics.tonnage)
            : cardioLoad;
        const pending = session.isLocal
            ? '<span class="diary-badge">Ожидает синхронизации</span>'
            : '';

        return `
            <button type="button" class="diary-active-card w-full text-left" data-diary-resume data-session-id="${this.escapeHtml(sessionId)}">
                <div class="flex items-start justify-between gap-3">
                    <div class="min-w-0">
                        <p class="text-[11px] font-semibold uppercase tracking-wider text-lime-700 dark:text-lime-300">Активная тренировка</p>
                        <h3 class="mt-1 text-base font-bold truncate">${this.escapeHtml(session.name || 'Без названия')}</h3>
                    </div>
                    <span class="diary-timer tabular-nums" id="dashboard-workout-timer">${this.formatTimer(this.getElapsedSeconds(session))}</span>
                </div>
                <div class="mt-3">
                    <div class="flex items-center justify-between gap-2 text-xs font-semibold text-surface-600 dark:text-surface-300">
                        <span>${metrics.completed} из ${metrics.total} подходов</span>
                        <span>${loadLabel}</span>
                    </div>
                    <div class="mt-1 h-2 w-full overflow-hidden rounded-full bg-surface-200 dark:bg-white/10">
                        <div class="h-full rounded-full bg-lime-500 transition-all duration-300" style="width: ${percent}%"></div>
                    </div>
                </div>
                <div class="mt-3 flex items-center justify-between gap-2">
                    ${pending}
                    <span class="ml-auto text-sm font-bold text-lime-700 dark:text-lime-300">Продолжить →</span>
                </div>
            </button>
        `;
    },

    renderStartCard(lastSession) {
        const repeatLabel = lastSession
            ? `Повторить «${this.escapeHtml(lastSession.name || 'тренировку')}»`
            : '';
        return `
            <section class="diary-start-card" aria-labelledby="diary-start-title">
                <p class="text-[11px] font-semibold uppercase tracking-wider text-surface-500 dark:text-surface-400">Сегодня</p>
                <h2 id="diary-start-title" class="mt-1 text-lg font-bold">Готовы тренироваться?</h2>
                <button type="button" data-diary-start class="diary-primary-cta mt-3 w-full">
                    <svg class="h-5 w-5" fill="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14l11-7z"/></svg>
                    <span>Начать тренировку</span>
                </button>
                <div class="mt-2 grid grid-cols-2 gap-2">
                    <button type="button" data-diary-start-templates class="diary-secondary-btn">Из шаблона</button>
                    <button type="button" data-diary-start-empty class="diary-secondary-btn">Пустая</button>
                </div>
                ${repeatLabel ? `
                    <button type="button" data-diary-repeat-last class="mt-3 flex w-full items-center justify-center gap-2 rounded-xl px-3 py-2.5 text-xs font-semibold text-surface-500 transition-colors hover:text-surface-800 dark:text-surface-400 dark:hover:text-surface-100">
                        <span aria-hidden="true">↻</span>
                        <span>${repeatLabel}</span>
                    </button>
                ` : ''}
            </section>
        `;
    },

    renderWeekPulse(tonnage, previousWeekTonnage) {
        const series = tonnage?.series || [];
        const byKey = new Map(series.map(bucket => [bucket.key, bucket]));
        const today = new Date();
        const todayIndex = (today.getDay() + 6) % 7;
        const monday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - todayIndex);

        const days = DAY_LABELS.map((label, index) => {
            const day = new Date(monday);
            day.setDate(monday.getDate() + index);
            const key = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`;
            const bucket = byKey.get(key);
            const hasWorkout = Number(bucket?.workouts || 0) > 0;
            return {
                label,
                date: day.getDate(),
                hasWorkout,
                isToday: index === todayIndex,
                isFuture: index > todayIndex,
            };
        });

        const workouts = Number(tonnage?.workouts_count || 0);
        const total = Number(tonnage?.total_tonnage_kg || 0);
        const previousTotal = Number(previousWeekTonnage?.total_tonnage_kg || 0);
        const hasComparison = workouts > 0 && previousTotal > 0;
        const empty = workouts === 0;

        let deltaHtml = '';
        if (hasComparison) {
            const percent = Math.round(((total - previousTotal) / previousTotal) * 100);
            const direction = percent > 0 ? 'is-up' : percent < 0 ? 'is-down' : 'is-flat';
            const glyph = percent > 0 ? '▲' : percent < 0 ? '▼' : '=';
            deltaHtml = `<span class="week-delta ${direction}"><span aria-hidden="true">${glyph}</span>${Math.abs(percent)}%</span>`;
        }

        return `
            <section class="glass rounded-2xl p-4 workout-week-card" aria-label="Неделя">
                <div class="workouts-week-strip" role="img" aria-label="${empty ? 'На этой неделе тренировок пока нет' : `Тренировок на этой неделе: ${workouts}`}">
                    ${days.map(day => `
                        <span class="week-day ${day.hasWorkout ? 'has-workout' : ''} ${day.isToday ? 'is-today' : ''} ${day.isFuture ? 'is-future' : ''}">
                            <span class="week-day__label">${day.label}</span>
                            <span class="week-day__date">${day.date}</span>
                            <span class="week-day__dot${day.hasWorkout ? ' is-on' : ''}" aria-hidden="true"></span>
                        </span>
                    `).join('')}
                </div>
                <div class="week-footer">
                    <div class="week-metric">
                        ${empty
                            ? '<span class="week-metric__empty">Начните первую тренировку на этой неделе</span>'
                            : `<span class="week-metric__value">${Utils.formatTonnage(total)}</span>${deltaHtml}`}
                    </div>
                    <button type="button" data-diary-progress class="week-footer__link text-xs font-semibold text-lime-600 dark:text-lime-400">Прогресс →</button>
                </div>
                ${empty ? '' : `<p class="week-caption">${hasComparison ? 'к прошлой неделе' : 'тоннаж за неделю'}</p>`}
            </section>
        `;
    },

    renderQuickTemplates(templates, recent) {
        if (!templates.length) {
            return `
                <section class="glass rounded-2xl p-4" aria-labelledby="quick-templates-title">
                    <h3 id="quick-templates-title" class="text-sm font-semibold text-surface-500 dark:text-surface-400">Шаблоны</h3>
                    <p class="mt-2 text-sm text-surface-600 dark:text-surface-300">Соберите первый шаблон, чтобы начинать в один тап.</p>
                    <button type="button" data-diary-create-template class="diary-secondary-btn mt-3 w-full">Собрать шаблон</button>
                </section>
            `;
        }

        const lastUsedByTemplate = new Map();
        (recent || []).forEach(session => {
            if (session.template_id != null && !lastUsedByTemplate.has(session.template_id)) {
                lastUsedByTemplate.set(session.template_id, session);
            }
        });
        const ordered = [...templates].sort((a, b) => {
            const aUsed = lastUsedByTemplate.has(a.id) ? 1 : 0;
            const bUsed = lastUsedByTemplate.has(b.id) ? 1 : 0;
            return bUsed - aUsed;
        }).slice(0, 3);

        return `
            <section aria-labelledby="quick-templates-title">
                <div class="mb-2 flex items-center justify-between gap-3">
                    <h3 id="quick-templates-title" class="text-sm font-semibold text-surface-500 dark:text-surface-400">Шаблоны</h3>
                    <button type="button" data-diary-all-templates class="text-xs font-semibold text-lime-600 dark:text-lime-400">Все →</button>
                </div>
                <div class="space-y-2">
                    ${ordered.map(template => {
                        const lastUsed = lastUsedByTemplate.get(template.id);
                        return `
                            <div class="glass flex items-center gap-3 rounded-2xl p-3">
                                <button type="button" class="min-w-0 flex-1 text-left" data-diary-template-open data-template-id="${template.id}">
                                    <p class="truncate text-sm font-bold">${this.escapeHtml(template.name)}</p>
                                    <p class="mt-0.5 text-[11px] text-surface-500 dark:text-surface-400">
                                        ${(template.exercises || []).length} ${Utils.pluralize((template.exercises || []).length, 'упражнение', 'упражнения', 'упражнений')} · ~${this.estimateTemplateMinutes(template)} мин
                                        ${lastUsed ? ` · ${Utils.formatRelativeDate(lastUsed.completed_at || lastUsed.started_at)}` : ''}
                                    </p>
                                </button>
                                <button type="button" data-diary-template-start data-template-id="${template.id}" class="diary-start-btn">Начать</button>
                            </div>
                        `;
                    }).join('')}
                </div>
            </section>
        `;
    },

    renderRecentSessions(recent) {
        if (!recent.length) {
            return `
                <section class="glass rounded-2xl p-4" aria-labelledby="recent-sessions-title">
                    <h3 id="recent-sessions-title" class="text-sm font-semibold text-surface-500 dark:text-surface-400">Последние записи</h3>
                    <p class="mt-2 text-sm text-surface-600 dark:text-surface-300">Здесь появятся ваши тренировки.</p>
                </section>
            `;
        }

        return `
            <section aria-labelledby="recent-sessions-title">
                <div class="mb-2 flex items-center justify-between gap-3">
                    <h3 id="recent-sessions-title" class="text-sm font-semibold text-surface-500 dark:text-surface-400">Последние записи</h3>
                    <button type="button" data-diary-history class="text-xs font-semibold text-lime-600 dark:text-lime-400">История →</button>
                </div>
                <div class="glass overflow-hidden rounded-2xl">
                    ${recent.map((session, index) => {
                        const metrics = this.getWorkoutMetrics(session);
                        const stamp = session.completed_at || session.started_at;
                        const cardioLoad = formatCardioLoad(metrics);
                        const loadLabel = metrics.tonnage > 0 || !cardioLoad
                            ? Utils.formatTonnage(metrics.tonnage)
                            : cardioLoad;
                        return `
                            <div class="diary-recent-row ${index > 0 ? 'border-t border-surface-200/70 dark:border-white/10' : ''}">
                                <button type="button" class="min-w-0 flex-1 px-3 py-3 text-left" data-diary-session-open data-session-id="${session.id}">
                                    <div class="flex items-baseline justify-between gap-3">
                                        <p class="truncate text-sm font-semibold">${this.escapeHtml(session.name || 'Тренировка')}</p>
                                        <span class="flex-shrink-0 text-xs font-semibold tabular-nums text-surface-600 dark:text-surface-300">${loadLabel}</span>
                                    </div>
                                    <p class="mt-0.5 text-[11px] text-surface-500 dark:text-surface-400">
                                        ${Utils.formatRelativeDate(stamp)} · ${Utils.formatDurationHuman(session.duration_seconds || 0)} · ${metrics.completed} ${Utils.pluralize(metrics.completed, 'подход', 'подхода', 'подходов')}
                                    </p>
                                </button>
                                <button type="button" data-diary-session-repeat data-session-id="${session.id}" class="mr-2 flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-xl text-surface-500 transition-colors hover:bg-surface-100 hover:text-surface-900 dark:text-surface-400 dark:hover:bg-white/10 dark:hover:text-white" aria-label="Повторить ${this.escapeHtml(session.name || 'тренировку')}" title="Повторить">
                                    ↻
                                </button>
                            </div>
                        `;
                    }).join('')}
                </div>
            </section>
        `;
    },

    renderRecordBanner(record) {
        return `
            <button type="button" data-diary-progress class="diary-record-banner w-full text-left">
                <div class="min-w-0 flex-1">
                    <p class="text-[11px] font-semibold uppercase tracking-wider text-lime-700 dark:text-lime-300">Новый рекорд</p>
                    <p class="mt-0.5 truncate text-sm font-semibold">${this.escapeHtml(record.name)} · ${record.weight} кг × ${record.reps}</p>
                    <p class="text-[11px] text-surface-500 dark:text-surface-400">≈${record.e1rm} кг на 1 повтор</p>
                </div>
                <span class="text-xs font-semibold text-lime-600 dark:text-lime-400">Все →</span>
            </button>
        `;
    },

    bindDiaryEvents(container, app, data) {
        const on = (selector, handler) => {
            container.querySelectorAll(selector).forEach(el => el.addEventListener('click', handler));
        };

        on('[data-diary-resume]', (e) => {
            e.stopPropagation();
            const button = e.currentTarget;
            const raw = button.dataset.sessionId;
            const sessionId = raw && raw.startsWith('local-') ? raw : parseInt(raw, 10);
            this.renderWorkoutScreen(container, app, sessionId);
        });

        on('[data-diary-start]', (e) => {
            e.stopPropagation();
            this.openStartSheet(app, data);
        });
        on('[data-diary-start-templates]', (e) => {
            e.stopPropagation();
            this.openStartSheet(app, data);
        });
        on('[data-diary-start-empty]', (e) => {
            e.stopPropagation();
            if (data.active) return;
            this.startEmptyWorkout(app);
        });
        on('[data-diary-repeat-last]', (e) => {
            e.stopPropagation();
            if (data.lastSession) this.repeatSession(app, data.lastSession);
        });

        on('[data-diary-progress]', (e) => {
            e.stopPropagation();
            this.openWorkoutTab(app, 'progress', { sub: 'overview' });
        });
        on('[data-diary-history]', (e) => {
            e.stopPropagation();
            this.openWorkoutTab(app, 'progress', { sub: 'history' });
        });
        on('[data-diary-all-templates]', (e) => {
            e.stopPropagation();
            this.openWorkoutTab(app, 'templates');
        });
        on('[data-diary-create-template]', (e) => {
            e.stopPropagation();
            this.showBuildWorkout(app);
        });

        on('[data-diary-template-open]', (e) => {
            e.stopPropagation();
            const id = parseInt(e.currentTarget.dataset.templateId, 10);
            if (!isNaN(id)) this.openWorkoutTab(app, 'templates', { id });
        });
        on('[data-diary-template-start]', (e) => {
            e.stopPropagation();
            const id = parseInt(e.currentTarget.dataset.templateId, 10);
            const template = (data.templates || []).find(item => item.id === id);
            if (template) this.startTemplateSession(app, template, e.currentTarget, { withAi: false });
        });

        on('[data-diary-session-open]', (e) => {
            e.stopPropagation();
            const id = parseInt(e.currentTarget.dataset.sessionId, 10);
            if (!isNaN(id)) this.openWorkoutTab(app, 'progress', { sub: 'history', id });
        });
        on('[data-diary-session-repeat]', (e) => {
            e.stopPropagation();
            const id = parseInt(e.currentTarget.dataset.sessionId, 10);
            const session = (data.recent || []).find(item => Number(item.id) === id);
            if (session) this.repeatSession(app, session);
        });
    },

    openStartSheet(app, data) {
        this.closeStartSheet();
        const templates = data?.templates || [];
        const lastSession = data?.lastSession || null;
        const hasActive = !!data?.active;
        let withAi = false;

        const sheet = document.createElement('div');
        sheet.id = 'workout-start-sheet';
        sheet.className = 'drum-sheet fixed inset-0 z-[60] pointer-events-auto';
        sheet.innerHTML = `
            <div class="drum-sheet-backdrop absolute inset-0 bg-black/40 dark:bg-black/60" data-start-sheet-close></div>
            <div class="drum-sheet-panel absolute bottom-0 left-0 right-0 flex max-h-[88dvh] flex-col rounded-t-2xl border-t border-zinc-200 bg-white text-zinc-900 dark:border-white/10 dark:bg-zinc-900 dark:text-zinc-100" role="dialog" aria-modal="true" aria-labelledby="start-sheet-title">
                <div class="drum-sheet-handle mx-auto h-1 w-10 flex-shrink-0 rounded-full bg-zinc-300 dark:bg-white/20"></div>
                <div class="flex items-start justify-between gap-3 px-4 pb-2 pt-1">
                    <div>
                        <div class="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">Тренировка</div>
                        <h2 id="start-sheet-title" class="text-base font-bold">Как начнём?</h2>
                    </div>
                    <button type="button" data-start-sheet-close class="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-xl bg-zinc-100 text-sm text-zinc-500 dark:bg-white/5 dark:text-zinc-400">✕</button>
                </div>

                <div class="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 pb-4">
                    ${lastSession ? `
                        <button type="button" data-start-repeat class="drum-option w-full">
                            <span class="drum-option__icon">↻</span>
                            <span class="min-w-0 flex-1 text-left">
                                <span class="block text-sm font-semibold">Повторить последнюю</span>
                                <span class="block truncate text-[11px] text-zinc-500">${this.escapeHtml(lastSession.name || 'Тренировка')} · ${Utils.formatRelativeDate(lastSession.completed_at || lastSession.started_at)} · ${(lastSession.exercises || []).length} упр.</span>
                            </span>
                        </button>
                    ` : ''}

                    <div>
                        <div class="mb-1.5 flex items-center justify-between gap-2">
                            <span class="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">Из шаблона</span>
                            <span class="text-[11px] text-zinc-400">${templates.length} ${Utils.pluralize(templates.length, 'шаблон', 'шаблона', 'шаблонов')}</span>
                        </div>
                        ${templates.length ? `
                            <div class="space-y-2">
                                ${templates.map(template => `
                                    <button type="button" data-start-template data-template-id="${template.id}" class="drum-option w-full">
                                        <span class="drum-option__icon">▦</span>
                                        <span class="min-w-0 flex-1 text-left">
                                            <span class="block truncate text-sm font-semibold">${this.escapeHtml(template.name)}</span>
                                            <span class="block text-[11px] text-zinc-500">${(template.exercises || []).length} упр. · ~${this.estimateTemplateMinutes(template)} мин</span>
                                        </span>
                                    </button>
                                `).join('')}
                            </div>
                        ` : `
                            <div class="rounded-xl border border-dashed border-zinc-200 p-3 text-xs text-zinc-500 dark:border-white/10">
                                Шаблонов пока нет. Начните пустую тренировку и соберите её на ходу.
                            </div>
                        `}
                    </div>

                    <button type="button" data-start-empty class="drum-option w-full">
                        <span class="drum-option__icon">+</span>
                        <span class="min-w-0 flex-1 text-left">
                            <span class="block text-sm font-semibold">Пустая тренировка</span>
                            <span class="block text-[11px] text-zinc-500">Добавить упражнения на ходу</span>
                        </span>
                    </button>
                </div>

                ${templates.length ? `
                    <div class="flex items-center justify-between gap-3 border-t border-zinc-200 px-4 py-3 dark:border-white/10">
                        <div class="min-w-0">
                            <p class="text-sm font-semibold">✦ С ИИ-тренером</p>
                            <p class="text-[11px] text-zinc-500">Подберёт план и нагрузку для шаблона</p>
                        </div>
                        <button type="button" role="switch" aria-checked="false" data-start-ai-toggle
                                class="relative h-7 w-12 flex-shrink-0 rounded-full bg-zinc-200 transition-colors dark:bg-white/15">
                            <span class="start-sheet-toggle-knob absolute left-1 top-1 h-5 w-5 rounded-full bg-white shadow transition-transform dark:bg-zinc-900"></span>
                        </button>
                    </div>
                ` : ''}
            </div>
        `;

        const close = () => this.closeStartSheet();
        const bodyWasLocked = document.body.classList.contains('overflow-hidden');
        let closed = false;
        const closeOnce = () => {
            if (closed) return;
            closed = true;
            document.removeEventListener('keydown', onKeydown);
            if (!bodyWasLocked) document.body.classList.remove('overflow-hidden');
            sheet.remove();
            if (this._startSheetClose === closeOnce) this._startSheetClose = null;
        };
        this._startSheetClose = closeOnce;
        const onKeydown = (event) => {
            if (event.key === 'Escape') closeOnce();
        };

        sheet.addEventListener('click', async (event) => {
            const actionEl = event.target.closest('[data-start-sheet-close], [data-start-repeat], [data-start-template], [data-start-empty], [data-start-ai-toggle]');
            if (event.target.closest('[data-start-sheet-close]')) {
                closeOnce();
                return;
            }
            if (event.target.closest('[data-start-ai-toggle]')) {
                withAi = !withAi;
                const toggle = sheet.querySelector('[data-start-ai-toggle]');
                const knob = sheet.querySelector('.start-sheet-toggle-knob');
                toggle?.setAttribute('aria-checked', String(withAi));
                toggle?.classList.toggle('bg-lime-500', withAi);
                toggle?.classList.toggle('bg-zinc-200', !withAi);
                toggle?.classList.toggle('dark:bg-white/15', !withAi);
                knob?.classList.toggle('translate-x-5', withAi);
                return;
            }
            if (!actionEl || hasActive) {
                if (hasActive && actionEl) app.showToast('Сначала завершите активную тренировку', 'info');
                return;
            }
            if (event.target.closest('[data-start-repeat]') && lastSession) {
                closeOnce();
                this.repeatSession(app, lastSession);
                return;
            }
            if (event.target.closest('[data-start-empty]')) {
                closeOnce();
                this.startEmptyWorkout(app);
                return;
            }
            const templateButton = event.target.closest('[data-start-template]');
            if (templateButton) {
                const id = parseInt(templateButton.dataset.templateId, 10);
                const template = templates.find(item => item.id === id);
                if (!template) return;
                closeOnce();
                this.startTemplateSession(app, template, templateButton, { withAi });
            }
        });

        document.addEventListener('keydown', onKeydown);
        (document.getElementById('modals') || document.body).appendChild(sheet);
        document.body.classList.add('overflow-hidden');
    },

    closeStartSheet() {
        this._startSheetClose?.();
    },

    async repeatSession(app, session) {
        if (this.getActiveLocalSession()) {
            app.showToast('Сначала завершите активную тренировку', 'info');
            return;
        }
        const local = this.buildLocalSessionFromSession(session);
        this.saveLocalSession(local);
        await this.renderWorkoutScreen(app.elements.pageContent, app, local.key);
    },
};
