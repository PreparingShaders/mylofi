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
import { AI_PROGRAM_BADGE_SHORT } from './constants.js';
import { hasWizardDraft } from './programWizard.js';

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
        this.destroyHistoryDetailMap?.();
        this.stopProgramWatch?.();
        this.stopHomeProgramWatch?.();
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
                <div class="workouts-home__bottom">
                    <div id="slot-templates">${sectionSkeleton(3)}</div>
                    <div id="slot-recent">${sectionSkeleton(3)}</div>
                </div>
                <div id="slot-summary">
                    ${this.renderSummarySection({ period, loading: true })}
                </div>
                <div id="slot-progress">
                    ${sectionSkeleton(4)}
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
        const tonnageWeekPromise = API.get(this.buildTonnageQuery('week'), token);
        const programsPromise = API.get('/workouts/programs', token);

        const historyPromise = API.get('/workouts/history?limit=50', token);
        const templatesPromise = API.get('/workouts/templates', token);
        const statisticsPromise = API.get('/workouts/statistics', token);
        const summaryPromise = API.get(`/workouts/history/stats?period=${encodeURIComponent(period)}`, token);
        const periodTonnagePromise = period === 'week' ? null : API.get(this.buildTonnageQuery(period), token);

        // ── Phase A: hero, launch, week strip ──────────────────────────────
        const [activeResult, muscleResult, catalogResult, tonnageResult, programsResult] = await Promise.allSettled([
            activePromise,
            musclePromise,
            catalogPromise,
            tonnageWeekPromise,
            programsPromise,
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
        const exercises = catalogResult.status === 'fulfilled' && Array.isArray(catalogResult.value?.exercises)
            ? catalogResult.value.exercises
            : [];
        let mapData = muscleResult.status === 'fulfilled' ? (muscleResult.value || null) : null;
        let analyticsError = muscleResult.status !== 'fulfilled' || !mapData;
        if (!mapData) {
            console.error('[WorkoutsHome] Muscle map load failed:', muscleResult.reason);
        }
        const tonnage = tonnageResult.status === 'fulfilled' ? tonnageResult.value : null;
        const programs = programsResult.status === 'fulfilled' && Array.isArray(programsResult.value)
            ? programsResult.value
            : [];

        if (catalogResult.status !== 'fulfilled') {
            console.error('[WorkoutsHome] Catalog meta load failed:', catalogResult.reason);
        }

        const data = {
            active,
            lastSession: null,
            recent: [],
            completed: [],
            templates: null,
            programs,
            statistics: null,
            summary: null,
            records: [],
            freshRecord: null,
            exerciseProgress: [],
            tonnage,
            weekTonnage: tonnage,
            periodTonnage: period === 'week' ? tonnage : null,
            period,
            meta,
            mapData,
            analyticsError,
        };
        this._homeData = data;

        // Hero map (no week journal / footer strip on the home anymore).
        const heroSlot = container.querySelector('#slot-hero');
        if (heroSlot) {
            heroSlot.innerHTML = '<div id="muscle-hero-host"></div>';
            const heroHost = heroSlot.querySelector('#muscle-hero-host');
            await this.renderMuscleHero(heroHost, app, {
                meta,
                exercises,
                mapData,
                analyticsError,
            });
            if (!isCurrent()) return;
        }

        // Compact launch row + active/draft plan card.
        const launchSlot = container.querySelector('#slot-launch');
        if (launchSlot) {
            launchSlot.innerHTML = `${this.renderLaunch(data)}${this.renderMyPlanCard(programs)}`;
            this.bindLaunchEvents(container, app, data);
            this.bindMyPlanEvents(launchSlot, app, programs);
            if (data.active) this.startWorkoutTimer(data.active, 'dashboard-workout-timer');
        }
        this.watchHomePendingProgram?.(app, programs);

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
        const comparison = this.buildTonnageComparison(periodTonnage, period, this.summaryCompareMode);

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
        data.comparison = comparison;

        this.recentSessions = completed;
        this.stats = statistics;
        this._progressData = { summary, tonnage: periodTonnage, statistics, completed, records, exerciseProgress, comparison, period };

        // Section order: templates → history → summary → exercise progress → records.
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

        const summarySlot = container.querySelector('#slot-summary');
        if (summarySlot) {
            summarySlot.innerHTML = this.renderSummarySection({
                summary,
                tonnage: periodTonnage,
                period,
                freshRecord,
                comparison,
                filters: this.tonnageFilterChips({ meta, templates }),
                compareMode: this.summaryCompareMode,
            });
            this.bindSummaryEvents(container, app);
            this.bindTonnageChart?.(summarySlot.querySelector('[data-role="tonnage-chart"]'));
        }

        const progressSlot = container.querySelector('#slot-progress');
        if (progressSlot) {
            progressSlot.innerHTML = this.renderProgressSection({
                records,
                exerciseProgress,
            });
            this.bindProgressEvents(container, app);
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
                <div class="workouts-launch workouts-launch--active workouts-launch--with-cancel">
                    <button type="button" class="workouts-launch__resume" data-diary-resume data-session-id="${this.escapeHtml(sessionId)}">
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
                    </button>
                    <button type="button" class="workouts-launch__cancel" data-action="cancel-workout"
                            data-session-id="${this.escapeHtml(sessionId)}"
                            aria-label="Отменить тренировку" title="Отменить тренировку">✕</button>
                    <span class="workouts-launch__bar" aria-hidden="true">
                        <span style="width: ${percent}%"></span>
                    </span>
                </div>
            `;
        }

        return `
            <div class="workouts-launch" role="group" aria-label="Запуск тренировки">
                <button type="button" data-diary-start class="workouts-launch__cta">
                    <svg class="h-5 w-5" fill="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14l11-7z"/></svg>
                    <span>Начать тренировку</span>
                </button>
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
        if (data && !Array.isArray(data.programs)) {
            try {
                const programs = await API.get('/workouts/programs', app.state.tokens.access);
                data.programs = Array.isArray(programs) ? programs : [];
            } catch (error) {
                data.programs = [];
            }
        }
        this.openStartSheet(app, data);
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
        container.querySelectorAll('#slot-summary [data-progress-exercise]').forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                this.openWorkoutView(app, 'exercise', { exercise: btn.dataset.exerciseName });
            });
        });
        container.querySelectorAll('#slot-summary [data-summary-filters-open]').forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                this.showTonnageFiltersSheet(app, {
                    onApply: () => this.refreshHomeSummary(app),
                });
            });
        });
        container.querySelectorAll('#slot-summary [data-summary-filter-remove]').forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                this.clearTonnageFilter(btn.dataset.summaryFilterRemove);
                this.refreshHomeSummary(app);
            });
        });
        container.querySelectorAll('#slot-summary [data-summary-filter-clear]').forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                this.resetTonnageFilters();
                this.refreshHomeSummary(app);
            });
        });
        container.querySelectorAll('#slot-summary [data-summary-compare]').forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                const next = btn.dataset.summaryCompare === 'workouts' ? 'workouts' : 'groups';
                if (next === this.summaryCompareMode) return;
                this.summaryCompareMode = next;
                this.renderHomeSummary(app);
            });
        });
        container.querySelectorAll('#slot-summary [data-summary-group]').forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                const key = btn.dataset.summaryGroup;
                if (!key) return;
                const filters = this.getTonnageState().filters;
                filters.muscle_group = filters.muscle_group === key ? '' : key;
                this.refreshHomeSummary(app);
            });
        });
    },

    renderHomeSummary(app) {
        const data = this._homeData;
        const container = app?.elements?.pageContent;
        const slot = container?.querySelector('#slot-summary');
        if (!data || !slot) return;
        const period = data.period || this.progressPeriod;
        const comparison = this.buildTonnageComparison(data.periodTonnage, period, this.summaryCompareMode);
        data.comparison = comparison;
        slot.innerHTML = this.renderSummarySection({
            summary: data.summary,
            tonnage: data.periodTonnage,
            period,
            freshRecord: data.freshRecord,
            comparison,
            filters: this.tonnageFilterChips({ meta: data.meta, templates: data.templates }),
            compareMode: this.summaryCompareMode,
        });
        this.bindSummaryEvents(container, app);
        this.bindTonnageChart?.(slot.querySelector('[data-role="tonnage-chart"]'));
    },

    async refreshHomeSummary(app) {
        const data = this._homeData;
        const container = app?.elements?.pageContent;
        if (!data || this.route?.view !== 'home' || !container?.querySelector('[data-workouts-home]')) return;
        const period = data.period || this.progressPeriod;
        const periodRun = (this._homePeriodRun = (this._homePeriodRun || 0) + 1);
        const homeRun = this._homeRun;
        const token = app.state.tokens.access;
        const filters = this.tonnageFilterChips({ meta: data.meta, templates: data.templates });

        const slot = container.querySelector('#slot-summary');
        if (slot) {
            slot.innerHTML = this.renderSummarySection({
                period,
                loading: true,
                filters,
                compareMode: this.summaryCompareMode,
            });
            this.bindSummaryEvents(container, app);
        }

        let tonnage = null;
        try {
            tonnage = await API.get(this.buildTonnageQuery(period), token);
        } catch (error) {
            console.warn('[WorkoutsHome] Tonnage refresh failed:', error);
        }
        if (periodRun !== this._homePeriodRun || homeRun !== this._homeRun) return;
        if (this.route?.view !== 'home' || !container.querySelector('[data-workouts-home]')) return;
        data.periodTonnage = tonnage;
        this._progressData = { ...(this._progressData || {}), tonnage };
        this.renderHomeSummary(app);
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
        const filters = this.tonnageFilterChips({ meta: data.meta, templates: data.templates });

        const summarySlot = container.querySelector('#slot-summary');
        if (summarySlot) {
            summarySlot.innerHTML = this.renderSummarySection({
                period: next,
                loading: true,
                filters,
                compareMode: this.summaryCompareMode,
            });
            this.bindSummaryEvents(container, app);
        }

        const [summaryResult, tonnageResult] = await Promise.allSettled([
            API.get(`/workouts/history/stats?period=${encodeURIComponent(next)}`, token),
            API.get(this.buildTonnageQuery(next), token),
        ]);
        if (periodRun !== this._homePeriodRun || homeRun !== this._homeRun) return;
        if (this.route?.view !== 'home' || !container.querySelector('[data-workouts-home]')) return;

        const summary = summaryResult.status === 'fulfilled' ? summaryResult.value : null;
        const tonnage = tonnageResult.status === 'fulfilled' ? tonnageResult.value : null;
        const comparison = this.buildTonnageComparison(tonnage, next, this.summaryCompareMode);
        data.period = next;
        data.summary = summary;
        data.periodTonnage = tonnage;
        data.comparison = comparison;
        this._progressData = {
            ...(this._progressData || {}),
            summary,
            tonnage,
            comparison,
            period: next,
        };
        this.renderHomeSummary(app);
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
                        <p class="text-xs text-surface-600 dark:text-surface-300">Пока нет тренировок — начните с плана или соберите шаблон.</p>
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
                                    ${template.source === 'ai' ? `<p class="mt-0.5 truncate text-[10px] font-semibold text-lime-600 dark:text-lime-400">${AI_PROGRAM_BADGE_SHORT}</p>` : ''}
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
                <h2 id="home-recent-title" class="workouts-section__title">История</h2>
                <button type="button" data-diary-history class="workouts-link-btn">Вся история →</button>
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
        const programs = Array.isArray(data?.programs) ? data.programs : [];
        const lastSession = data?.lastSession || null;
        const hasActive = !!data?.active;
        const online = app.state.isOnline !== false && navigator.onLine !== false;
        const draftExists = hasWizardDraft();
        const pickedPlan = this.pickHomeProgram(programs);
        const planProgram = pickedPlan?.program || null;
        const planDays = planProgram?.days || [];
        const planProgress = planProgram?.progress || {};
        const planKind = pickedPlan?.kind || null;

        let planActionHtml = '';
        if (planKind === 'active' && planProgram) {
            const nextNumber = planProgress.next_day_number || 1;
            const dayCount = planDays.length || planProgram.days_per_week || 3;
            planActionHtml = `
                <button type="button" data-start-plan-day
                        data-program-id="${planProgram.id}"
                        data-template-id="${planProgress.next_day_template_id || ''}"
                        class="drum-option start-sheet-primary w-full">
                    <span class="drum-option__icon">▶</span>
                    <span class="min-w-0 flex-1 text-left">
                        <span class="block text-sm font-semibold">Продолжить план: День ${nextNumber} из ${dayCount}</span>
                        <span class="block truncate text-[11px] text-zinc-500">${this.escapeHtml(planProgram.name || 'Мой план')}${planProgress.next_day_name ? ` · ${this.escapeHtml(planProgress.next_day_name)}` : ''}</span>
                    </span>
                </button>
            `;
        } else if (planKind === 'pending' && planProgram) {
            planActionHtml = `
                <button type="button" data-start-plan-open data-program-id="${planProgram.id}" class="drum-option w-full">
                    <span class="drum-option__icon">◷</span>
                    <span class="min-w-0 flex-1 text-left">
                        <span class="block text-sm font-semibold">Готовим план…</span>
                        <span class="block text-[11px] text-zinc-500">Открыть — план появится здесь, когда будет готов</span>
                    </span>
                </button>
            `;
        } else if (planKind === 'draft' && planProgram) {
            planActionHtml = `
                <button type="button" data-start-plan-open data-program-id="${planProgram.id}" class="drum-option w-full">
                    <span class="drum-option__icon">✦</span>
                    <span class="min-w-0 flex-1 text-left">
                        <span class="block text-sm font-semibold">План готов — проверить</span>
                        <span class="block truncate text-[11px] text-zinc-500">${this.escapeHtml(planProgram.name || 'Мой план')} · ${planDays.length} дн.</span>
                    </span>
                </button>
            `;
        }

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
                    ${planActionHtml}
                    <button type="button" data-start-ai ${online ? '' : 'disabled'}
                            class="drum-option start-sheet-primary w-full ${online ? '' : 'opacity-50'}">
                        <span class="drum-option__icon">✦</span>
                        <span class="min-w-0 flex-1 text-left">
                            <span class="block text-sm font-semibold">${draftExists ? 'Продолжить подбор плана' : 'Составить план тренировок с ИИ'}</span>
                            <span class="block text-[11px] text-zinc-500">${online
                                ? (draftExists
                                    ? 'Ответы сохранены — продолжим с последнего шага'
                                    : 'Не знаете, с чего начать? Ответьте на несколько вопросов — получите план')
                                : 'Нужен интернет'}</span>
                        </span>
                    </button>
                    <button type="button" data-start-manual class="drum-option w-full">
                        <span class="drum-option__icon">⚙</span>
                        <span class="min-w-0 flex-1 text-left">
                            <span class="block text-sm font-semibold">Собрать самому</span>
                            <span class="block text-[11px] text-zinc-500">Одна тренировка или план из дней</span>
                        </span>
                    </button>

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
                                            <span class="block text-[11px] text-zinc-500">${(template.exercises || []).length} упр. · ~${this.estimateTemplateMinutes(template)} мин${template.source === 'ai' ? ` · ${AI_PROGRAM_BADGE_SHORT}` : ''}</span>
                                        </span>
                                    </button>
                                `).join('')}
                            </div>
                        ` : `
                            <div class="rounded-xl border border-dashed border-zinc-200 p-3 text-xs text-zinc-500 dark:border-white/10">
                                Шаблонов пока нет — соберите тренировку или план.
                            </div>
                        `}
                    </div>

                    <button type="button" data-start-empty class="drum-option w-full">
                        <span class="drum-option__icon">+</span>
                        <span class="min-w-0 flex-1 text-left">
                            <span class="block text-sm font-semibold">Просто начать тренировку</span>
                            <span class="block text-[11px] text-zinc-500">и добавлять упражнения по ходу</span>
                        </span>
                    </button>

                    ${lastSession ? `
                        <button type="button" data-start-repeat class="drum-option w-full">
                            <span class="drum-option__icon">↻</span>
                            <span class="min-w-0 flex-1 text-left">
                                <span class="block text-sm font-semibold">Повторить последнюю</span>
                                <span class="block truncate text-[11px] text-zinc-500">${this.escapeHtml(lastSession.name || 'Тренировка')} · ${Utils.formatRelativeDate(lastSession.completed_at || lastSession.started_at)} · ${(lastSession.exercises || []).length} упр.</span>
                            </span>
                        </button>
                    ` : ''}
                </div>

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
            if (event.target.closest('[data-start-sheet-close]')) {
                closeOnce();
                return;
            }
            if (event.target.closest('[data-start-ai]')) {
                const aiBtn = event.target.closest('[data-start-ai]');
                if (aiBtn.disabled) return;
                closeOnce();
                this.openProgramWizard(app);
                return;
            }
            if (event.target.closest('[data-start-manual]')) {
                closeOnce();
                this.openManualPlanSheet(app);
                return;
            }
            const planOpen = event.target.closest('[data-start-plan-open]');
            if (planOpen) {
                closeOnce();
                this.openWorkoutView(app, 'program', { id: parseInt(planOpen.dataset.programId, 10) });
                return;
            }
            const planDayBtn = event.target.closest('[data-start-plan-day]');
            if (planDayBtn) {
                if (hasActive) {
                    app.showToast('Сначала завершите активную тренировку', 'info');
                    return;
                }
                const plan = planProgram;
                const day = (plan?.days || []).find((item) => String(item.template_id) === String(planDayBtn.dataset.templateId))
                    || (plan?.days || []).find((item) => item.template_id === plan?.progress?.next_day_template_id);
                if (!plan || !day) return;
                closeOnce();
                await this.startProgramDay(app, plan, day, planDayBtn);
                return;
            }
            if (hasActive) {
                app.showToast('Сначала завершите активную тренировку', 'info');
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
                this.startTemplateSession(app, template, templateButton, { withAi: false });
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
        return this.openWorkoutBuilder(app, {
            context: 'repeat',
            sourceSession: session,
        });
    },
};
