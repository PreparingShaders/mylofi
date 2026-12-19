/**
 * Workouts home: one scrollable page with the interactive body map, a compact
 * launch row, the slim week strip and the summary/progress/templates/recent
 * sections.
 *
 * Loading is two-phase: the shell paints immediately with skeletons; phase A
 * (active session, body-map analytics, catalog meta, week tonnage) fills the
 * hero, launch and week strip; phase B fills the sections below in parallel
 * without ever blocking or re-creating the map.
 */
import { API } from '../api.js';
import { Utils } from '../utils.js';

const DAY_LABELS = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
const PERIOD_PARAM = { week: 'week', month: 'month', all: 'all' };

// A cardio-only session has zero tonnage, so cards would otherwise read
// "0 кг". Show the time and distance the workout carries instead.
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

export const homeMethods = {
    _homeRun: 0,
    _homePeriodRun: 0,
    _homeData: null,

    destroyHome() {
        this._homeRun = (this._homeRun || 0) + 1;
        this._homePeriodRun = (this._homePeriodRun || 0) + 1;
        this.destroyMuscleHero?.();
    },

    renderMuscleHeroSkeleton() {
        return `
            <div class="muscle-explorer muscle-hero workouts-hero-skeleton" aria-hidden="true">
                <div class="muscle-hero__controls">
                    <div class="workout-skeleton__line" style="height: 36px; width: 100%"></div>
                    <div class="workout-skeleton__line" style="height: 34px; width: 134px; margin-left: auto"></div>
                </div>
                <div class="muscle-hero__mapcol">
                    <div class="workouts-hero-skeleton__map"></div>
                    <div class="workout-skeleton__line" style="height: 10px; width: 72%"></div>
                </div>
                <div class="muscle-hero__side">
                    <div class="workout-skeleton__line" style="height: 36px; width: 100%"></div>
                    <div class="workouts-hero-skeleton__panel"></div>
                </div>
            </div>
        `;
    },

    renderHomeSkeleton(period = 'week') {
        const sectionSkeleton = (lines) => `
            <section class="workouts-section">
                <div class="workouts-section__head">
                    <span class="workout-skeleton__line" style="width: 78px; height: 10px"></span>
                </div>
                <div class="glass rounded-2xl p-3">${this.workoutSkeleton(lines)}</div>
            </section>
        `;
        return `
            <div class="workouts-page workouts-home" data-workouts-home>
                <div id="slot-hero">${this.renderMuscleHeroSkeleton()}</div>
                <div id="slot-launch">
                    <div class="workouts-launch workouts-launch--skeleton" aria-hidden="true">
                        ${this.workoutSkeleton(1)}
                    </div>
                </div>
                <div id="slot-summary">
                    ${this.renderSummarySection({ period, loading: true })}
                </div>
                <div id="slot-progress">
                    ${sectionSkeleton(4)}
                </div>
                <div class="workouts-home__bottom">
                    <div id="slot-templates">${sectionSkeleton(3)}</div>
                    <div id="slot-recent">${sectionSkeleton(3)}</div>
                </div>
            </div>
        `;
    },

    async renderHome(container, app) {
        this.app = app;
        this.stopWorkoutTimer();
        this.setCurrentSession(null);
        this.closeTonnageFiltersSheet?.();
        this.closeStartSheet?.();
        this.destroyMuscleHero?.();

        const runId = (this._homeRun = (this._homeRun || 0) + 1);
        const periodRun = (this._homePeriodRun = (this._homePeriodRun || 0) + 1);
        const token = app.state.tokens.access;
        const period = PERIOD_PARAM[this.progressPeriod] ? this.progressPeriod : 'week';

        container.innerHTML = this.renderHomeSkeleton(period);
        const isCurrent = () => runId === this._homeRun
            && this.route?.view === 'home'
            && container.isConnected
            && !!container.querySelector('[data-workouts-home]');

        // Kick off everything together so nothing waits for a slow sibling.
        const activePromise = API.get('/workouts/sessions/active', token);
        const musclePromise = API.get('/workouts/muscle-map', token);
        const catalogPromise = this.fetchExerciseCatalog(token);
        const tonnageWeekPromise = API.get('/workouts/tonnage?period=week', token);

        const historyPromise = API.get('/workouts/history?limit=50', token);
        const templatesPromise = API.get('/workouts/templates', token);
        const statisticsPromise = API.get('/workouts/statistics', token);
        const summaryPromise = API.get(`/workouts/history/stats?period=${encodeURIComponent(period)}`, token);
        const periodTonnagePromise = period === 'week' ? null : API.get(`/workouts/tonnage?period=${encodeURIComponent(period)}`, token);

        // ── Phase A: hero, launch, week strip ──────────────────────────────
        const [activeResult, muscleResult, catalogResult, tonnageResult] = await Promise.allSettled([
            activePromise,
            musclePromise,
            catalogPromise,
            tonnageWeekPromise,
        ]);
        if (!isCurrent()) return;

        let active = activeResult.status === 'fulfilled' ? activeResult.value : null;
        if (active && (active.status !== 'active' || this.isSessionClosedLocally(active.id))) active = null;
        if (!active) {
            active = this.getActiveLocalSession();
            if (active && (active.key || active.id) && this.isSessionClosedLocally(active.key || active.id)) {
                active = null;
            }
        }
        this.recoverCompletedSessions(app);

        const meta = catalogResult.status === 'fulfilled' ? (catalogResult.value?.meta || {}) : {};
        let mapData = muscleResult.status === 'fulfilled' ? (muscleResult.value || null) : null;
        let analyticsError = muscleResult.status !== 'fulfilled' || !mapData;
        if (!mapData) {
            console.error('[WorkoutsHome] Muscle map load failed:', muscleResult.reason);
        }
        const tonnage = tonnageResult.status === 'fulfilled' ? tonnageResult.value : null;

        if (catalogResult.status !== 'fulfilled') {
            console.error('[WorkoutsHome] Catalog meta load failed:', catalogResult.reason);
        }

        const data = {
            active,
            lastSession: null,
            recent: [],
            completed: [],
            templates: null,
            statistics: null,
            summary: null,
            records: [],
            freshRecord: null,
            exerciseProgress: [],
            tonnage,
            weekTonnage: tonnage,
            periodTonnage: period === 'week' ? tonnage : null,
            previousWeekTonnage: null,
            period,
            meta,
            mapData,
            analyticsError,
        };
        this._homeData = data;

        // Previous week tonnage runs in parallel with phase B.
        const prevWeekState = { done: false, value: null };
        const prevWeekPromise = (async () => {
            if (!tonnage?.range?.start || !tonnage?.range?.end) return null;
            try {
                const start = new Date(tonnage.range.start);
                const end = new Date(tonnage.range.end);
                start.setUTCDate(start.getUTCDate() - 7);
                end.setUTCDate(end.getUTCDate() - 7);
                return await API.get(
                    `/workouts/tonnage?start_date=${encodeURIComponent(start.toISOString())}&end_date=${encodeURIComponent(end.toISOString())}`,
                    token,
                );
            } catch (error) {
                console.warn('[WorkoutsHome] Previous week tonnage load error:', error);
                return null;
            }
        })();
        prevWeekPromise.then((prev) => {
            prevWeekState.done = true;
            prevWeekState.value = prev;
            if (!isCurrent()) return;
            data.previousWeekTonnage = prev;
            this.updateWeekline(container, data.weekTonnage, prev);
        });

        // Hero map + slim week strip in the card footer.
        const heroSlot = container.querySelector('#slot-hero');
        if (heroSlot) {
            heroSlot.innerHTML = '<div id="muscle-hero-host"></div>';
            const heroHost = heroSlot.querySelector('#muscle-hero-host');
            await this.renderMuscleHero(heroHost, app, {
                meta,
                mapData,
                analyticsError,
                footerHtml: `<div id="slot-weekline">${this.renderWeekline(tonnage, data.previousWeekTonnage)}</div>`,
            });
            if (!isCurrent()) return;
            this.bindWeekline(container, app);
            if (prevWeekState.done) this.updateWeekline(container, data.weekTonnage, prevWeekState.value);
        }

        // Compact launch row.
        const launchSlot = container.querySelector('#slot-launch');
        if (launchSlot) {
            launchSlot.innerHTML = this.renderLaunch(data);
            this.bindLaunchEvents(container, app, data);
            if (data.active) this.startWorkoutTimer(data.active, 'dashboard-workout-timer');
        }

        // ── Phase B: history, templates, statistics, summary ──────────────
        if (periodRun !== this._homePeriodRun) return;
        const [historyResult, templatesResult, statisticsResult, summaryResult, periodTonnageResult] = await Promise.allSettled([
            historyPromise,
            templatesPromise,
            statisticsPromise,
            summaryPromise,
            periodTonnagePromise || Promise.resolve(null),
        ]);
        if (!isCurrent()) return;

        const serverSessions = historyResult.status === 'fulfilled'
            ? (historyResult.value?.sessions || [])
            : [];
        const localSessions = this.getLocalCompletedSessions ? this.getLocalCompletedSessions() : [];
        const serverIds = new Set(serverSessions.map(session => String(session.id)));
        const uniqueLocal = localSessions.filter(local => {
            const localId = String(local.id || local.key || '');
            return localId && !serverIds.has(localId);
        });
        const allSessions = [...uniqueLocal, ...serverSessions]
            .sort((a, b) => new Date(b.completed_at || b.started_at) - new Date(a.completed_at || a.started_at));
        const completed = allSessions.filter(session => session.status === 'completed' || !session.status);
        const recent = completed.slice(0, 3);
        const lastSession = completed[0] || null;

        const templates = templatesResult.status === 'fulfilled' && Array.isArray(templatesResult.value)
            ? templatesResult.value
            : [];
        const statistics = statisticsResult.status === 'fulfilled' ? statisticsResult.value : null;
        const summary = summaryResult.status === 'fulfilled' ? summaryResult.value : null;
        const periodTonnage = period === 'week'
            ? tonnage
            : (periodTonnageResult.status === 'fulfilled' ? periodTonnageResult.value : null);

        const rawRecords = (statistics?.personal_records && statistics.personal_records.length
            ? statistics.personal_records
            : this.getPersonalRecords(completed));
        const records = (rawRecords || [])
            .map(record => this.normalizePersonalRecord(record))
            .filter(record => record.e1rm > 0 && record.weight_kg > 0 && record.reps > 0);
        const freshRecord = this.findFreshRecord(recent, records);
        const exerciseProgress = this.computeExerciseProgress(completed);

        data.lastSession = lastSession;
        data.recent = recent;
        data.completed = completed;
        data.templates = templates;
        data.statistics = statistics;
        data.summary = summary;
        data.periodTonnage = periodTonnage;
        data.period = period;
        data.records = records;
        data.freshRecord = freshRecord;
        data.exerciseProgress = exerciseProgress;

        this.recentSessions = completed;
        this.stats = statistics;
        this._progressData = { summary, tonnage: periodTonnage, statistics, completed, records, exerciseProgress, period };

        // Launch repeat button only appears when there is a last session.
        if (launchSlot && !data.active) {
            launchSlot.innerHTML = this.renderLaunch(data);
            this.bindLaunchEvents(container, app, data);
        }

        const summarySlot = container.querySelector('#slot-summary');
        if (summarySlot) {
            summarySlot.innerHTML = this.renderSummarySection({
                summary,
                tonnage: periodTonnage,
                period,
                freshRecord,
            });
            this.bindSummaryEvents(container, app);
        }

        const progressSlot = container.querySelector('#slot-progress');
        if (progressSlot) {
            progressSlot.innerHTML = this.renderProgressSection({
                tonnage: periodTonnage,
                period,
                records,
                exerciseProgress,
            });
            this.bindProgressEvents(container, app);
        }

        const templatesSlot = container.querySelector('#slot-templates');
        if (templatesSlot) {
            templatesSlot.innerHTML = this.renderTemplatesSection(templates, completed);
            this.bindTemplatesEvents(container, app, data);
        }

        const recentSlot = container.querySelector('#slot-recent');
        if (recentSlot) {
            recentSlot.innerHTML = this.renderRecentSection(recent);
            this.bindRecentEvents(container, app, data);
        }
    },

    // ── Launch ─────────────────────────────────────────────────────────────
    renderLaunch(data) {
        const session = data?.active;
        if (session) {
            const metrics = this.getWorkoutMetrics(session);
            const percent = metrics.total > 0 ? Math.round((metrics.completed / metrics.total) * 100) : 0;
            const sessionId = session.isLocal ? session.key : session.id;
            const cardioLoad = formatCardioLoad(metrics);
            const loadLabel = metrics.tonnage > 0 || !cardioLoad
                ? Utils.formatTonnage(metrics.tonnage)
                : cardioLoad;
            const pending = session.isLocal
                ? '<span class="workouts-launch__sync">● Ожидает синхронизации</span>'
                : '';
            return `
                <button type="button" class="workouts-launch workouts-launch--active" data-diary-resume data-session-id="${this.escapeHtml(sessionId)}">
                    <span class="workouts-launch__top">
                        <span class="workouts-launch__eyebrow">Активная тренировка</span>
                        <span class="workouts-launch__name">${this.escapeHtml(session.name || 'Без названия')}</span>
                        <span class="diary-timer" id="dashboard-workout-timer">${this.formatTimer(this.getElapsedSeconds(session))}</span>
                        <span class="workouts-launch__arrow" aria-hidden="true">→</span>
                    </span>
                    <span class="workouts-launch__sub">
                        <span>${metrics.completed} из ${metrics.total} подходов · ${loadLabel}</span>
                        ${pending}
                    </span>
                    <span class="workouts-launch__bar" aria-hidden="true">
                        <span style="width: ${percent}%"></span>
                    </span>
                </button>
            `;
        }

        const hasLast = !!data?.lastSession;
        return `
            <div class="workouts-launch" role="group" aria-label="Запуск тренировки">
                <button type="button" data-diary-start class="workouts-launch__cta">
                    <svg class="h-5 w-5" fill="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14l11-7z"/></svg>
                    <span>Начать тренировку</span>
                </button>
                ${hasLast ? `
                    <button type="button" data-diary-repeat-last class="workouts-launch__repeat" aria-label="Повторить последнюю тренировку" title="Повторить последнюю тренировку">
                        <span aria-hidden="true">↻</span>
                        <span class="workouts-launch__repeat-label">Повторить</span>
                    </button>
                ` : ''}
            </div>
        `;
    },

    bindLaunchEvents(container, app, data) {
        container.querySelectorAll('[data-diary-resume]').forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                const raw = e.currentTarget.dataset.sessionId;
                const sessionId = raw && raw.startsWith('local-') ? raw : parseInt(raw, 10);
                this.destroyHome();
                this.renderWorkoutScreen(container, app, sessionId);
            });
        });
        container.querySelectorAll('[data-diary-start]').forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                this.openHomeStartSheet(app, data);
            });
        });
        container.querySelectorAll('[data-diary-repeat-last]').forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                if (data?.lastSession) this.repeatSession(app, data.lastSession);
            });
        });
    },

    async openHomeStartSheet(app, data) {
        if (data && !Array.isArray(data.templates)) {
            try {
                const templates = await API.get('/workouts/templates', app.state.tokens.access);
                data.templates = Array.isArray(templates) ? templates : [];
            } catch (error) {
                console.warn('[WorkoutsHome] Templates load error:', error);
                data.templates = [];
            }
        }
        this.openStartSheet(app, data);
    },

    // ── Slim week strip ────────────────────────────────────────────────────
    renderWeekline(tonnage, previousWeekTonnage) {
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
            return {
                label,
                hasWorkout: Number(bucket?.workouts || 0) > 0,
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
            deltaHtml = `<span class="workouts-weekline__delta ${direction}"><span aria-hidden="true">${glyph}</span>${Math.abs(percent)}%</span>`;
        }

        const aria = empty
            ? 'На этой неделе тренировок пока нет'
            : `Тренировок на этой неделе: ${workouts}, тоннаж ${Utils.formatTonnage(total)}`;
        return `
            <button type="button" class="workouts-weekline" data-week-strip aria-label="${this.escapeHtml(aria)}">
                <span class="workouts-weekline__days">
                    ${days.map(day => `
                        <span class="workouts-weekline__day ${day.hasWorkout ? 'has-workout' : ''} ${day.isToday ? 'is-today' : ''} ${day.isFuture ? 'is-future' : ''}">
                            <span class="workouts-weekline__label">${day.label}</span>
                            <span class="workouts-weekline__dot" aria-hidden="true"></span>
                        </span>
                    `).join('')}
                </span>
                <span class="workouts-weekline__summary">
                    ${empty
                        ? '<span class="workouts-weekline__empty">Пока нет тренировок</span>'
                        : `<span class="workouts-weekline__total">${Utils.formatTonnage(total)}</span>${deltaHtml}`}
                    <span class="workouts-weekline__arrow" aria-hidden="true">›</span>
                </span>
            </button>
        `;
    },

    updateWeekline(container, tonnage, previousWeekTonnage) {
        const slot = container.querySelector('#slot-weekline');
        if (!slot) return;
        slot.innerHTML = this.renderWeekline(tonnage, previousWeekTonnage);
        this.bindWeekline(container, this.app);
    },

    bindWeekline(container, app) {
        container.querySelectorAll('[data-week-strip]').forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                container.querySelector('#workouts-progress')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
            });
        });
    },

    // ── Summary section (period switch) ────────────────────────────────────
    bindSummaryEvents(container, app) {
        container.querySelectorAll('#slot-summary [data-progress-period]').forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                const next = btn.dataset.progressPeriod;
                if (!next || next === this.progressPeriod) return;
                this.changeHomePeriod(app, next);
            });
        });
        container.querySelectorAll('#slot-summary [data-diary-progress]').forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                container.querySelector('#workouts-progress')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
            });
        });
    },

    async changeHomePeriod(app, next) {
        if (!PERIOD_PARAM[next]) return;
        const container = app.elements.pageContent;
        const data = this._homeData;
        if (!data || this.route?.view !== 'home' || !container?.querySelector('[data-workouts-home]')) return;

        this.progressPeriod = next;
        const periodRun = (this._homePeriodRun = (this._homePeriodRun || 0) + 1);
        const homeRun = this._homeRun;
        const token = app.state.tokens.access;

        const summarySlot = container.querySelector('#slot-summary');
        const chartHost = container.querySelector('#home-progress-chart');
        if (summarySlot) {
            summarySlot.innerHTML = this.renderSummarySection({ period: next, loading: true });
            this.bindSummaryEvents(container, app);
        }
        if (chartHost) {
            chartHost.innerHTML = `<div class="glass rounded-2xl p-4">${this.workoutSkeleton(4)}</div>`;
        }

        const tonnagePromise = next === 'week'
            ? Promise.resolve(data.weekTonnage)
            : API.get(`/workouts/tonnage?period=${encodeURIComponent(next)}`, token);
        const [summaryResult, tonnageResult] = await Promise.allSettled([
            API.get(`/workouts/history/stats?period=${encodeURIComponent(next)}`, token),
            tonnagePromise,
        ]);
        if (periodRun !== this._homePeriodRun || homeRun !== this._homeRun) return;
        if (this.route?.view !== 'home' || !container.querySelector('[data-workouts-home]')) return;

        const summary = summaryResult.status === 'fulfilled' ? summaryResult.value : null;
        const tonnage = tonnageResult.status === 'fulfilled' ? tonnageResult.value : null;
        data.period = next;
        data.summary = summary;
        data.periodTonnage = tonnage;
        this._progressData = {
            ...(this._progressData || {}),
            summary,
            tonnage,
            period: next,
        };

        const summarySlotNow = container.querySelector('#slot-summary');
        if (summarySlotNow) {
            summarySlotNow.innerHTML = this.renderSummarySection({
                summary,
                tonnage,
                period: next,
                freshRecord: data.freshRecord,
            });
            this.bindSummaryEvents(container, app);
        }
        const chartHostNow = container.querySelector('#home-progress-chart');
        if (chartHostNow) {
            chartHostNow.innerHTML = this.renderProgressChart(tonnage, next);
        }
    },

    // ── Progress section ───────────────────────────────────────────────────
    bindProgressEvents(container, app) {
        container.querySelectorAll('[data-progress-all-records]').forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                this.openWorkoutView(app, 'records');
            });
        });
        container.querySelectorAll('[data-progress-exercise]').forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                this.openWorkoutView(app, 'exercise', { exercise: btn.dataset.exerciseName });
            });
        });
    },

    // ── Templates section ──────────────────────────────────────────────────
    renderTemplatesSection(templates, recent) {
        const list = Array.isArray(templates) ? templates : [];
        const head = `
            <div class="workouts-section__head">
                <h2 id="home-templates-title" class="workouts-section__title">Шаблоны</h2>
                <button type="button" data-diary-all-templates class="workouts-link-btn">Все →</button>
            </div>
        `;
        if (!list.length) {
            return `
                <section id="workouts-templates" class="workouts-section" aria-labelledby="home-templates-title">
                    ${head}
                    <div class="glass flex items-center justify-between gap-3 rounded-2xl px-3 py-3">
                        <p class="text-xs text-surface-600 dark:text-surface-300">Соберите первый шаблон, чтобы начинать в один тап.</p>
                        <button type="button" data-diary-create-template class="diary-start-btn">Собрать шаблон</button>
                    </div>
                </section>
            `;
        }

        const lastUsedByTemplate = new Map();
        (recent || []).forEach(session => {
            if (session.template_id != null && !lastUsedByTemplate.has(session.template_id)) {
                lastUsedByTemplate.set(session.template_id, session);
            }
        });
        const ordered = [...list].sort((a, b) => {
            const aUsed = lastUsedByTemplate.has(a.id) ? 1 : 0;
            const bUsed = lastUsedByTemplate.has(b.id) ? 1 : 0;
            return bUsed - aUsed;
        }).slice(0, 3);

        return `
            <section id="workouts-templates" class="workouts-section" aria-labelledby="home-templates-title">
                ${head}
                <div class="glass divide-y divide-surface-200/70 overflow-hidden rounded-2xl dark:divide-white/10">
                    ${ordered.map(template => {
                        const lastUsed = lastUsedByTemplate.get(template.id);
                        const count = (template.exercises || []).length;
                        return `
                            <div class="flex items-center gap-2 px-3 py-2.5">
                                <button type="button" class="min-w-0 flex-1 text-left" data-diary-template-open data-template-id="${template.id}">
                                    <p class="truncate text-sm font-bold">${this.escapeHtml(template.name)}</p>
                                    <p class="mt-0.5 truncate text-[11px] text-surface-500 dark:text-surface-400">
                                        ${count} ${Utils.pluralize(count, 'упражнение', 'упражнения', 'упражнений')} · ~${this.estimateTemplateMinutes(template)} мин${lastUsed ? ` · ${Utils.formatRelativeDate(lastUsed.completed_at || lastUsed.started_at)}` : ''}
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

    bindTemplatesEvents(container, app, data) {
        container.querySelectorAll('[data-diary-all-templates]').forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                this.openWorkoutView(app, 'templates');
            });
        });
        container.querySelectorAll('[data-diary-create-template]').forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                this.showBuildWorkout(app);
            });
        });
        container.querySelectorAll('[data-diary-template-open]').forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                const id = parseInt(btn.dataset.templateId, 10);
                if (!isNaN(id)) this.openWorkoutView(app, 'template', { id });
            });
        });
        container.querySelectorAll('[data-diary-template-start]').forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                const id = parseInt(btn.dataset.templateId, 10);
                const template = (data?.templates || []).find(item => item.id === id);
                if (template) this.startTemplateSession(app, template, btn, { withAi: false });
            });
        });
    },

    // ── Recent sessions section ────────────────────────────────────────────
    renderRecentSection(recent) {
        const list = Array.isArray(recent) ? recent : [];
        const head = `
            <div class="workouts-section__head">
                <h2 id="home-recent-title" class="workouts-section__title">Последние записи</h2>
                <button type="button" data-diary-history class="workouts-link-btn">История →</button>
            </div>
        `;
        if (!list.length) {
            return `
                <section id="workouts-recent" class="workouts-section" aria-labelledby="home-recent-title">
                    ${head}
                    <div class="glass rounded-2xl px-3 py-3 text-xs text-surface-500 dark:text-surface-400">
                        Здесь появятся ваши тренировки.
                    </div>
                </section>
            `;
        }
        return `
            <section id="workouts-recent" class="workouts-section" aria-labelledby="home-recent-title">
                ${head}
                <div class="glass divide-y divide-surface-200/70 overflow-hidden rounded-2xl dark:divide-white/10">
                    ${list.map(session => {
                        const metrics = this.getWorkoutMetrics(session);
                        const stamp = session.completed_at || session.started_at;
                        const cardioLoad = formatCardioLoad(metrics);
                        const loadLabel = metrics.tonnage > 0 || !cardioLoad
                            ? Utils.formatTonnage(metrics.tonnage)
                            : cardioLoad;
                        return `
                            <div class="diary-recent-row">
                                <button type="button" class="min-w-0 flex-1 px-3 py-2.5 text-left" data-diary-session-open data-session-id="${session.id}">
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

    bindRecentEvents(container, app, data) {
        container.querySelectorAll('[data-diary-history]').forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                this.openWorkoutView(app, 'history');
            });
        });
        container.querySelectorAll('[data-diary-session-open]').forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                const id = parseInt(btn.dataset.sessionId, 10);
                if (!isNaN(id)) this.openWorkoutView(app, 'history-detail', { id });
            });
        });
        container.querySelectorAll('[data-diary-session-repeat]').forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                const id = parseInt(btn.dataset.sessionId, 10);
                const session = (data?.recent || []).find(item => Number(item.id) === id);
                if (session) this.repeatSession(app, session);
            });
        });
    },

    /**
     * A record is "fresh" only when one of the last three sessions produced the
     * same estimated 1RM as the all-time best for that exercise.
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

    // ── Start sheet / repeat (moved from diary.js) ─────────────────────────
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
        this.destroyHome();
        await this.renderWorkoutScreen(app.elements.pageContent, app, local.key);
    },
};
