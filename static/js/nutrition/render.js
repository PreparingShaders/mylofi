/**
 * Page render: loading the selected period (meals + totals, pending local meals
 * and failed sync items), the page skeleton, the carousel slots and the in-place
 * carousel refresh used by the sync/meal-update handlers.
 *
 * Methods are mixed into the `Nutrition` singleton, so `this._state`,
 * `this.periodRange` and the sibling renderers resolve exactly as before.
 */
import { API } from '../api.js';
import { DB } from '../db.js';
import { SyncEngine } from '../sync.js';
import { Components } from '../components.js';
import { Utils } from '../utils.js';
import { DEFAULT_TARGETS, PERIODS } from '../constants.js';
import { nutritionDashboardTone } from './status.js';

export const renderMethods = {
    /**
     * Meals plus their totals for the selected period. The day keeps the
     * /nutrition/logs endpoint; every wider period uses the range endpoint.
     * Pending local meals and failed sync items come from IndexedDB either way.
     */
    async loadData({ cacheFirst = true } = {}) {
        const token = this.app.state.tokens.access;
        const { start, end } = this.periodRange();
        const endpoint = this._state.ui.selectedPeriod === 'day'
            ? `/nutrition/logs?date=${start}`
            : `/nutrition/meals?start_date=${start}&end_date=${end}`;

        let data = null;
        let fromCache = false;

        try {
            data = cacheFirst
                ? await API.getFirst(this.withTimezone(endpoint), token)
                : await API.get(this.withTimezone(endpoint), token);
        } catch (error) {
            console.warn('[Nutrition] API unavailable, falling back to local data:', error?.message);
            fromCache = true;
        }

        const serverMeals = (data && Array.isArray(data.meals)) ? data.meals : [];
        const summary = data
            ? {
                  calories: data.total_calories || 0,
                  protein: data.total_protein_g || 0,
                  fat: data.total_fat_g || 0,
                  carbs: data.total_carbs_g || 0,
                  fiber: data.total_fiber_g ?? data.fiber_g ?? 0,
                  sugar: data.total_sugar_g ?? data.sugar_g ?? 0,
                  sodium: data.total_sodium_mg ?? data.sodium_mg ?? 0,
              }
            : { calories: 0, protein: 0, fat: 0, carbs: 0, fiber: 0, sugar: 0, sodium: 0 };

        const targets = data
            ? {
                  target_calories: data.target_calories ?? null,
                  target_protein: data.target_protein_g ?? null,
                  target_fat: data.target_fat_g ?? null,
                  target_carbs: data.target_carbs_g ?? null,
                  target_fiber_g: data.target_fiber_g ?? null,
                  target_sugar_g: data.target_sugar_g ?? null,
                  target_sodium_mg: data.target_sodium_mg ?? null,
              }
            : {
                  target_calories: null,
                  target_protein: null,
                  target_fat: null,
                  target_carbs: null,
                  target_fiber_g: null,
                  target_sugar_g: null,
                  target_sodium_mg: null,
              };

        let pendingMeals = [];
        let failedItems = [];
        try {
            const [pm, fi] = await Promise.all([
                DB.getMealsByStatus(DB.SYNC_STATUS.PENDING).catch(() => []),
                SyncEngine.getFailedItems().catch(() => []),
            ]);
            pendingMeals = pm || [];
            failedItems = fi || [];
            // Exclude locally-cached meals whose server status is already FAILED:
            // a failed analysis is permanently done, not "awaiting sync", and would
            // otherwise inflate the "Ожидают синхронизации" counter.
            pendingMeals = pendingMeals.filter(
                (m) => {
                    const s = typeof m.status === 'string' ? m.status.toLowerCase() : '';
                    return s !== 'failed' && s !== 'completed';
                }
            );
            // Deduplicate: filter out pending meals that have already been
            // resolved by the sync engine (i.e. their temp id was replaced
            // with a real server id and a matching server meal exists).
            // This prevents showing both the "Анализируем..." pending card
            // and the final processed card side-by-side after a successful
            // offline queue flush.
            if (Array.isArray(serverMeals) && serverMeals.length > 0) {
                const serverIds = new Set(
                    serverMeals.map(m => String(m.id)).filter(Boolean)
                );
                pendingMeals = pendingMeals.filter(pm => {
                    const mealId = String(pm.id ?? '');
                    const tempId = pm.tempId ? String(pm.tempId) : null;
                    if (tempId && serverIds.has(tempId)) return false;
                    if (pm.resolved && serverIds.has(mealId)) return false;
                    return true;
                });
            }
        } catch (error) {
            console.warn('[Nutrition] Failed to read pending/failed items:', error);
        }

        const dayCompleteness = (data && data.day_completeness) ? data.day_completeness : null;
        return { serverMeals, summary, targets, pendingMeals, failedItems, fromCache, dayCompleteness };
    },

    /**
     * Daily targets with the same precedence the dashboard uses: the API value
     * first, then the profile, then the built-in default. Kept in one place so
     * the meal cards and the day ring can never grade against different norms.
     */
    resolveMealTargets(apiTargets = null) {
        const user = this.app.state.user || {};
        const pick = (apiValue, userValue, fallback) => {
            if (Number.isFinite(Number(apiValue)) && Number(apiValue) > 0) return Number(apiValue);
            if (Number.isFinite(Number(userValue)) && Number(userValue) > 0) return Number(userValue);
            return fallback;
        };
        // Reference limits are optional: when the API omits them (old payload,
        // offline cache) `extraNutrientTargets` derives them from the calorie
        // target with the legacy formula instead of inventing a value here.
        const pickReference = (...values) => {
            for (const value of values) {
                if (Number.isFinite(Number(value)) && Number(value) > 0) return Number(value);
            }
            return null;
        };
        return {
            target_calories: pick(apiTargets?.target_calories, user.target_calories, DEFAULT_TARGETS.CALORIES),
            target_protein: pick(apiTargets?.target_protein, user.target_protein_g, DEFAULT_TARGETS.PROTEIN),
            target_fat: pick(apiTargets?.target_fat, user.target_fat_g, DEFAULT_TARGETS.FAT),
            target_carbs: pick(apiTargets?.target_carbs, user.target_carbs_g, DEFAULT_TARGETS.CARBS),
            target_fiber_g: pickReference(apiTargets?.target_fiber_g, user.target_fiber_g),
            target_sugar_g: pickReference(apiTargets?.target_sugar_g, user.target_sugar_g),
            target_sodium_mg: pickReference(apiTargets?.target_sodium_mg, user.target_sodium_mg),
        };
    },

    /**
     * Running day totals at the moment each meal was eaten, keyed by meal id.
     *
     * A card must answer "does this meal keep me inside my goal", so the check
     * uses the totals accumulated through that meal in chronological order. The
     * final day totals would blame breakfast for dinner. Sugar and sodium are
     * summed from the meals themselves because the day summary endpoint carries
     * only the four macros.
     */
    buildMealGoalContexts(meals, targets) {
        const chrono = meals.slice().sort((a, b) => this.mealTimestamp(a) - this.mealTimestamp(b));
        const num = (value) => (Number.isFinite(Number(value)) ? Number(value) : 0);
        const running = {
            calories: 0,
            protein: 0,
            fat: 0,
            carbs: 0,
            fiber: 0,
            sugar: 0,
            sodium: 0,
        };
        const contexts = new Map();
        for (const meal of chrono) {
            running.calories += num(meal.calories);
            running.protein += num(meal.protein_g ?? meal.protein);
            running.fat += num(meal.fat_g ?? meal.fat);
            running.carbs += num(meal.carbs_g ?? meal.carbs);
            running.fiber += num(meal.fiber_g ?? meal.fiber);
            running.sugar += num(meal.sugar_g);
            running.sodium += num(meal.sodium_mg);
            if (meal.id != null) {
                contexts.set(String(meal.id), {
                    targets,
                    after: { ...running },
                });
            }
        }
        return contexts;
    },

    /**
     * Averaged figures for the selected period, or null in the day period where
     * the day payload already carries the totals. The endpoints return per-day
     * averages plus a dense daily series, so the payload is only normalised
     * into the summary shape the ring expects.
     */
async loadPeriodData({ cacheFirst = true } = {}) {
        if (this._state.ui.selectedPeriod === 'day') return null;

        const token = this.app.state.tokens.access;
        const { start, end } = this.periodRange();

        // "7 дней", "Месяц" and the custom period are all flexible ranges now,
        // so every multi-day view reads the same range endpoint.
        const endpoint = `/nutrition/range?start_date=${start}&end_date=${end}`;

        try {
            const data = await API.dedupeGet(this.withTimezone(endpoint), token, { cacheFirst });
            if (data && typeof data === 'object') {
                return {
                    calories: Number(data.avg_calories) || Number(data.total_calories) || 0,
                    protein: Number(data.avg_protein_g) || Number(data.total_protein_g) || 0,
                    fat: Number(data.avg_fat_g) || Number(data.total_fat_g) || 0,
                    carbs: Number(data.avg_carbs_g) || Number(data.total_carbs_g) || 0,
                    fiber: Number(data.avg_fiber_g) || Number(data.total_fiber_g) || 0,
                    sugar: Number(data.avg_sugar_g) || Number(data.total_sugar_g) || 0,
                    sodium: Number(data.avg_sodium_mg) || Number(data.total_sodium_mg) || 0,
                    target_calories: data.target_calories ?? null,
                    target_protein_g: data.target_protein_g ?? null,
                    target_fat_g: data.target_fat_g ?? null,
                    target_carbs_g: data.target_carbs_g ?? null,
                    target_fiber_g: data.target_fiber_g ?? null,
                    target_sugar_g: data.target_sugar_g ?? null,
                    target_sodium_mg: data.target_sodium_mg ?? null,
                    start_date: data.start_date ?? start,
                    end_date: data.end_date ?? end,
                    days: data.days ?? null,
                    active_days: data.active_days ?? null,
                    series: Array.isArray(data.series) ? data.series : [],
                };
            }
        } catch (error) {
            console.warn('[Nutrition] Period average unavailable:', error?.message);
        }
        return null;
    },

    async render(container, app, dateOverride = null) {
        this.app = app;
        const renderToken = app?._renderToken ?? null;
        const isStale = () => (
            renderToken !== null && app?._renderToken !== renderToken
        ) || !container?.isConnected;
        if (dateOverride) {
            this._state.ui.selectedDate = dateOverride;
        }
        if (!this._state.ui.selectedDate) {
            this._state.ui.selectedDate = this.todayISO();
        }
        if (!PERIODS.includes(this._state.ui.selectedPeriod)) {
            this._state.ui.selectedPeriod = 'day';
        }

        // One-shot page transition hint set by date / period navigation.
        const motion = this._state.ui.motion || 'none';
        this._state.ui.motion = null;

        // Close any open modal before re-rendering
        this.closeNutrientInfo();
        this.closeNewMealModal();
        this.closeCalendar();
        this.closeEditMealModal();

        // The carousel is rebuilt from scratch below, so the place the user
        // scrolled to has to be read before the first innerHTML swap wipes it.
        const previousCarouselLeft = container.querySelector('#meal-carousel')?.scrollLeft ?? null;

        let serverMeals = [];
        let pendingMeals = [];
        const isDayView = this._state.ui.selectedPeriod === 'day';
        const recapDateISO = isDayView ? this.recapDate() : null;

        // Hydrate the recap and saved synergy verdict from their device-local
        // snapshots before the first paint so a returning user sees the last
        // known content immediately instead of waiting for two API calls.
        if (isDayView) {
            const cachedSummary = this._state.cache.dailySummary;
            const cachedSummaryDate = typeof cachedSummary?.date === 'string' ? cachedSummary.date : null;
            if (!cachedSummary || (cachedSummaryDate && cachedSummaryDate !== recapDateISO)) {
                this._state.cache.dailySummary = this.loadDailySummarySnapshot(recapDateISO);
            }
            if (!this._state.aiSynergy.result) {
                const snapshot = this.loadAiSynergySnapshot();
                if (snapshot) this._state.aiSynergy.result = snapshot;
            }
            this._state.flags.dailySummaryPending = true;
            if (!this._state.aiSynergy.running && this.app?.state?.user?.is_premium) {
                this._state.aiSynergy.readinessLoading = true;
            }
        }

        try {
            // Only the main data needed to paint the page is awaited. The
            // recap, saved synergy report and readiness are loaded after the
            // first paint and swap into their slots in place.
            const periodDataPromise = this.loadPeriodData();
            const loadDataPromise = this.loadData();
            // The habits slide is part of the analysis section and must be in
            // the very first paint: fetching it after paint inserted the slide
            // into an already visible carousel and shifted every neighbouring
            // card and dot.
            const habitsPromise = isDayView
                ? this.loadHabits({ render: false })
                : Promise.resolve(null);
            const [loaded, periodData] = await Promise.all([
                loadDataPromise,
                periodDataPromise,
                habitsPromise,
            ]);
            if (isStale()) return;
            const { summary, targets: apiTargets, failedItems, fromCache, dayCompleteness } = loaded;
            serverMeals = loaded.serverMeals;
            pendingMeals = loaded.pendingMeals;

            const user = this.app.state.user || {};
            const targets = this.resolveMealTargets(apiTargets);

            // LIFO: the most recent meal is the first tile after the action card.
            const sortedMeals = serverMeals
                .slice()
                .sort((a, b) => this.mealTimestamp(b) - this.mealTimestamp(a));

            const pendingSorted = pendingMeals
                .slice()
                .sort((a, b) => this.mealTimestamp(b) - this.mealTimestamp(a));

            // Index every meal with an id so the edit modal can look it up
            // without a dedicated single-meal GET endpoint.
            this._state.cache.meals = new Map();
            for (const meal of sortedMeals) {
                if (meal.id != null) this._state.cache.meals.set(String(meal.id), meal);
            }
            for (const meal of pendingSorted) {
                if (meal.id != null) this._state.cache.meals.set(String(meal.id), meal);
            }

            const totalMeals = sortedMeals.length + pendingSorted.length;
            // Wider periods need the eaten date on every card, otherwise tiles
            // from different days are indistinguishable in the carousel.
            const showDate = this._state.ui.selectedPeriod !== 'day';

            // The day ring reads the day totals; wider periods read the per-day
            // average, which keeps them comparable with the same daily targets.
            // A missing period payload therefore falls back to zeros rather than
            // re-labelling the day's totals as a week or a month.
            const isDayPeriod = this._state.ui.selectedPeriod === 'day';

            // Only the day view has a meaningful per-meal goal check: a week or
            // month card is one meal among many days, so grading it against a
            // daily target would be wrong.
            const cardOptions = {
                showDate,
                targets,
                goalContexts: isDayPeriod
                    ? this.buildMealGoalContexts(sortedMeals, targets)
                    : null,
            };

            const dashboardModel = this.buildDashboardModel({
                summary,
                apiTargets,
                targets,
                periodData,
                totalMeals,
            });
            const dashboard = this.buildDashboardCard({
                summary,
                apiTargets,
                targets,
                periodData,
                totalMeals,
                model: dashboardModel,
            });

            // The saved synergy verdict is hydrated from its local snapshot
            // above and refreshed after the first paint. A first-time visit or
            // a non-premium user simply shows the launch button -
            // loadAiSynergyReport never throws.

            // Zone 1 (AI Synergy widget) and Zone 2 (add-meal button + daily
            // recap column) are built by the shared helper so this full render
            // and the in-place poll update stay in sync.
            const { synergySlot, actionStackSlot } = this.buildCarouselSlots();

            // Build the page HTML (header, carousel, failed items)
            const pageHtml = this.buildPageHtml({
                fromCache,
                dashboard,
                pendingSorted,
                synergySlot,
                actionStackSlot,
                sortedMeals,
                cardOptions,
                failedItems,
                totalMeals,
                tone: dashboardModel.tone,
                motion,
                dayCompleteness: isDayView ? dayCompleteness : null,
            });

            if (isStale()) return;
            container.innerHTML = pageHtml;

            this.bindDateNav();
            this.bindPeriodTabs();
            this.bindAddMealModal();
            this.bindMealActions();
            this.bindClarificationActions();
            this.bindCompletenessChip();
            this.bindHabitsCardActions();
            this.bindFailedItems();
            this.bindDailySummary();
            this.bindAiSynergyWidget();
            this.bindNutrientInfo();

            // Every poll tick rebuilds the carousel too, so the position is put
            // back here instead of snapping to the add tile every 3 seconds.
            this.settleCarouselScroll(previousCarouselLeft);
            this.bindMealNav();

            // A meal still being analysed needs a backstop in case the live
            // channel is down; the watcher stops itself once none is pending.
            this.watchPendingAnalysis();

            // ── Non-critical widgets hydrate in the background ──────────────
            // Their answers only swap the recap/synergy card and weight tile;
            // the meals, ring and carousel are already on screen.
            if (isDayView) {
                this.loadDailySummary().then((summary) => {
                    this._state.flags.dailySummaryPending = false;
                    if (isStale()) return;
                    if (this._state.ui.selectedPeriod !== 'day') return;
                    if (this.recapDate() !== recapDateISO) return;
                    if (summary) {
                        this.renderDailySummaryCard(summary);
                    } else {
                        this.renderDailySummaryCard(
                            { available: false, reason: 'Итог дня не загрузился' },
                            { allowGenerate: false, retry: true },
                        );
                    }
                }).catch(() => {
                    this._state.flags.dailySummaryPending = false;
                });

                if (!this._state.aiSynergy.running) {
                    const periodAtStart = this._state.aiSynergy.period;
                    this.loadAiSynergyReport().then(() => {
                        if (isStale()) return;
                        if (this._state.ui.selectedPeriod !== 'day') return;
                        if (this._state.aiSynergy.period !== periodAtStart) return;
                        this.renderAiSynergyWidget();
                    }).catch(() => {});
                    this.loadAiSynergyReadiness().catch(() => {});
                }
            }

            // The motion hook is one-shot: clear it after the entrance finishes
            // so an in-place poll refresh does not replay the entrance.
            if (motion !== 'none') {
                const pageRoot = container.querySelector('.nutrition-page');
                if (pageRoot) {
                    setTimeout(() => {
                        if (pageRoot.isConnected) pageRoot.removeAttribute('data-day-motion');
                    }, 1400);
                }
            }

        } catch (error) {
            if (isStale()) return;
            console.error('[Nutrition] Render error:', error);
            // Extract technical error details for debugging
            let errorMessage = 'Ошибка загрузки данных';
            if (error?.status) {
                errorMessage += ` (HTTP ${error.status})`;
            }
            if (error?.message) {
                errorMessage += `: ${error.message}`;
            }
            if (error?.data?.detail) {
                const detail = typeof error.data.detail === 'string' ? error.data.detail : JSON.stringify(error.data.detail);
                errorMessage += ` — ${detail}`;
            }
            // Log full error details for mobile Safari debugging
            console.error('[Nutrition] Detailed error for debugging:', {
                status: error?.status,
                message: error?.message,
                data: error?.data,
                isNetworkError: error?.isNetworkError,
                offlineQueued: error?.offlineQueued,
                stack: error?.stack,
                timestamp: new Date().toISOString()
            });
            container.innerHTML = Components.errorState(errorMessage);
        }
    },
    /**
     * Build the complete page HTML structure.
     */
    buildPageHtml({ fromCache, dashboard, pendingSorted, synergySlot, actionStackSlot, sortedMeals, cardOptions, failedItems, totalMeals, tone = 'neutral', motion = 'none', dayCompleteness = null }) {
        const carouselHtml = this.renderCarouselHtml({ pendingSorted, synergySlot, actionStackSlot, sortedMeals, cardOptions, totalMeals });
        const pendingBannerHtml = pendingSorted.length > 0
            ? `
            <div class="shrink-0 mb-1">
                <span class="nut-status--pending inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold">
                    <svg class="w-3.5 h-3.5 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 8v4l3 2m6-2a9 9 0 11-18 0 9 9 0 0118 0z"/></svg>
                    Ожидают синхронизации: ${pendingSorted.length}
                </span>
            </div>
            `
            : '';

        const failedItemsHtml = failedItems.length > 0
            ? `
            <div class="viewport-content px-4 pb-2 -mx-4" id="failed-items-section">
                <div class="glass rounded-xl p-3 mb-2 nut-card-outline--danger">
                    <div class="flex items-center justify-between mb-2">
                        <h3 class="nut-status--failed text-xs font-semibold uppercase tracking-wider rounded px-1.5 py-0.5">Ошибка синхронизации</h3>
                        <button id="clear-failed" class="nut-status--failed text-xs rounded px-1.5 py-0.5">Очистить все</button>
                    </div>
                    ${failedItems.map((item) => Components.failedSyncItem(item)).join('')}
                    <button id="retry-failed" class="w-full py-2 mt-1 bg-sky-500 hover:bg-sky-600 text-white text-sm font-medium rounded-xl">Повторить всё</button>
                </div>
            </div>
            `
            : '';

        const completenessChipHtml = this.renderDayCompletenessChip(dayCompleteness);
        const motionAttr = motion && motion !== 'none' ? ` data-day-motion="${motion}"` : '';
        return `
            <div class="single-viewport nutrition-page pt-4 pb-20" data-nutrition-tone="${tone}"${motionAttr}>
                <!-- HEADER -->
                <div class="viewport-header p-1 pt-0 pb-2">
                    ${this.renderDateNav(fromCache)}

                    <!-- Period dashboard: day, 7 days, month or custom range -->
                    <div class="mt-2">${dashboard}</div>
                </div>

                <!-- DAY COMPLETENESS CHIP -->
                ${completenessChipHtml}

                <!-- PENDING SYNC BANNER -->
                ${pendingBannerHtml}

                ${this.renderMealNav(totalMeals)}

                ${carouselHtml}

                ${failedItemsHtml}
            </div>
        `;
    },

    /**
     * Build the two non-meal carousel slots shared by the full render and the
     * in-place poll update, so the two carousel-building paths can never drift:
     * - Zone 1 (synergySlot): AI Synergy widget only, day view only.
     * - Zone 2 (actionStackSlot): add-meal button on top of the daily recap
     *   card, always present (the recap half is empty outside the day view).
     * Reads the recap from the cache, which `loadDailySummary()` populates in
     * both the full-render and poll paths before this is called.
     *
     * The recap slot is never left empty in the day view. A payload that failed
     * to arrive (offline, a limiter, a 5xx) or that belongs to the day the user
     * has already left renders as a small card that says so and offers one
     * retry, because a card that silently disappears looks like a broken page -
     * it cannot be told apart from "this day has no recap".
     */
    buildCarouselSlots() {
        const user = this.app.state.user || {};
        const isDay = this._state.ui.selectedPeriod === 'day';
        const dailySummary = this._state.cache.dailySummary;
        // A poll can fire while a date step is still in flight, and the cache
        // would still hold the previous day's verdict. Showing it under the new
        // date is worse than showing the placeholder, so a payload that names
        // another day is not used at all.
        const summaryDate = typeof dailySummary?.date === 'string' ? dailySummary.date : null;
        const usableSummary = dailySummary && (!summaryDate || summaryDate === this.recapDate())
            ? dailySummary
            : null;

        const dailySummaryHtml = !isDay
            ? ''
            : (usableSummary
                ? Components.dailySummaryCard(usableSummary, this.recapCardOptions())
                : this._state.flags.dailySummaryPending
                    ? Components.dailySummaryCard(
                        { available: false, reason: 'Загружаем итог дня…', generating: true },
                        { ...this.recapCardOptions(), allowGenerate: false },
                    )
                    : Components.dailySummaryCard(
                        { available: false, reason: 'Итог дня не загрузился' },
                        { ...this.recapCardOptions(), allowGenerate: false, retry: true },
                    ));

        const synergySlot = isDay
            ? `<div class="ai-synergy-stack-slot snap-center shrink-0">
                   ${Components.aiSynergyWidget({
                       period: this._state.aiSynergy.period,
                       customStart: this._state.aiSynergy.customRange.start,
                       customEnd: this._state.aiSynergy.customRange.end,
                       todayISO: this.todayISO(),
                       isPremium: !!user?.is_premium,
                       isRunning: this._state.aiSynergy.running,
                       hasResult: !!this._state.aiSynergy.result,
                       result: this._state.aiSynergy.result,
                       readiness: this._state.aiSynergy.readiness,
                       readinessLoading: this._state.aiSynergy.readinessLoading,
                   })}
               </div>`
            : '';

        const actionStackSlot = `<div class="meal-action-stack-slot snap-center shrink-0">
                       ${Components.addMealActionCard()}
                       <div class="weight-tile-slot" data-weight-tile-slot>${isDay ? this.weightTileHtml() : ''}</div>
                       ${dailySummaryHtml}
                   </div>`;

        return { synergySlot, actionStackSlot };
    },

    /**
     * Dashboard tile («Питание»): the ring plus the extra metrics for the
     * selected period.
     *
     * Shared by the full page render and the in-place poll update, so the tile
     * can never keep figures older than the meal carousel next to it: adding,
     * editing or deleting a meal changes the day totals, and the ring has to
     * follow without a page reload.
     */
    buildDashboardModel({ summary, apiTargets, targets, periodData, totalMeals }) {
        const isDayPeriod = this._state.ui.selectedPeriod === 'day';
        const period = this.periodAverage(periodData);
        const ringSummary = isDayPeriod ? summary : period.summary;
        const qualityScore = isDayPeriod
            ? (totalMeals > 0 ? Utils.computeQualityScore(summary) : null)
            : period.qualityScore;
        const ringTargets = periodData
            ? this.resolveMealTargets({
                  target_calories: periodData.target_calories || apiTargets?.target_calories,
                  target_protein: periodData.target_protein_g || apiTargets?.target_protein,
                  target_fat: periodData.target_fat_g || apiTargets?.target_fat,
                  target_carbs: periodData.target_carbs_g || apiTargets?.target_carbs,
                  target_fiber_g: periodData.target_fiber_g ?? apiTargets?.target_fiber_g,
                  target_sugar_g: periodData.target_sugar_g ?? apiTargets?.target_sugar_g,
                  target_sodium_mg: periodData.target_sodium_mg ?? apiTargets?.target_sodium_mg,
              })
            : targets;

        const hasDashboardData = isDayPeriod
            ? totalMeals > 0
            : Boolean(
                periodData?.active_days
                || periodData?.series?.some((day) => Number(day.meals_count) > 0),
            );
        return {
            ringSummary,
            ringTargets,
            qualityScore,
            caption: this.periodCaption(periodData),
            tone: nutritionDashboardTone(ringSummary, ringTargets, hasDashboardData),
        };
    },

    buildDashboardCard({ summary, apiTargets, targets, periodData, totalMeals, model = null }) {
        const dashboard = model || this.buildDashboardModel({
            summary,
            apiTargets,
            targets,
            periodData,
            totalMeals,
        });
        return Components.nutritionDashboardCard({
            title: 'Питание',
            tabs: this.renderPeriodTabs(),
            tone: dashboard.tone,
            body: this.renderNutritionSlide(
                dashboard.ringSummary,
                dashboard.ringTargets,
                dashboard.qualityScore,
                dashboard.caption,
            ),
        });
    },

    /**
     * Render just the carousel HTML for targeted updates.
     *
     * Slot order: Zone 1 (AI Synergy, day view only) -> habits (day view only)
     * -> Zone 2 (add-meal button + daily recap column) -> pending meals ->
     * completed meals -> empty state. Both Zone-1 and Zone-2 slots arrive
     * prebuilt from the caller so the day-view/non-day-view split lives in one
     * place.
     */
    renderCarouselHtml({ pendingSorted, synergySlot, actionStackSlot, sortedMeals, cardOptions, totalMeals }) {
        const habitsSlot = this._state.ui.selectedPeriod === 'day' && typeof this.buildHabitsSlot === 'function'
            ? this.buildHabitsSlot()
            : '';
        return `
            <div class="meal-carousel" id="meal-carousel">
                ${synergySlot}
                ${habitsSlot}
                ${actionStackSlot}
                ${pendingSorted.map((meal) => this._mealCard.render(meal, cardOptions)).join('')}
                ${sortedMeals.map((meal) => this._mealCard.render(meal, cardOptions)).join('')}
                ${totalMeals === 0 ? Components.mealCarouselEmptyState() : ''}
            </div>
        `;
    },

    /**
     * Render the meal-nav bar (two section tabs with the slide dots between
     * them). Always present, including a fresh day without meals: the analysis,
     * habits and empty-state slides still need dots to navigate between them.
     * Dots are filled from the real carousel slides in `bindMealNav`, and both
     * section labels are clickable tabs.
     */
    renderMealNav() {
        return `
            <nav class="meal-nav" id="meal-nav" aria-label="Навигация по разделам питания">
                <button type="button" class="meal-nav__label meal-nav__tab" data-meal-section="analysis" aria-pressed="false">Анализ</button>
                <span class="meal-nav__dots" id="meal-nav-dots"></span>
                <button type="button" class="meal-nav__label meal-nav__tab" data-meal-section="meals" aria-pressed="false">Приёмы пищи</button>
            </nav>`;
    },

    /**
     * Update the carousel in place without a full page re-render.
     * Used by poll updates (meal-analysis completion, sync events).
     */
    async updateCarouselInPlace() {
        const container = this.app.elements.pageContent;
        if (!container) return;
        this.closeNutrientInfo();
        // A meal changed or finished analysing: the calendar's cached month
        // rings are stale now and will be re-fetched next time it opens.
        this.clearCalendarCache();

        // Save current scroll position
        const carousel = container.querySelector('#meal-carousel');
        const previousCarouselLeft = carousel?.scrollLeft ?? 0;
        // The recap card lives inside the action stack, so an in-place rebuild
        // would also close its "Подробный разбор" disclosure while the user is
        // reading. The open state is carried over like the meal descriptions are.
        const recapDetailsOpen = container.querySelector('.daily-summary__details')?.open === true;

        // Fetch the data the visible widgets need. The period average rides
        // along with the meals so the dashboard tile cannot fall behind the
        // carousel it stands next to (the day view skips that request).
        const [loaded, periodData] = await Promise.all([
            this.loadData({ cacheFirst: false }),
            this.loadPeriodData({ cacheFirst: false }),
            this._state.ui.selectedPeriod === 'day'
                ? this.loadAiSynergyReadiness({ skipRender: true })
                : Promise.resolve(null),
        ]);
        const { serverMeals, pendingMeals, failedItems, summary } = loaded;

        const sortedMeals = serverMeals
            .slice()
            .sort((a, b) => this.mealTimestamp(b) - this.mealTimestamp(a));

        const pendingSorted = pendingMeals
            .slice()
            .sort((a, b) => this.mealTimestamp(b) - this.mealTimestamp(a));

        // Update meals cache
        this._state.cache.meals = new Map();
        for (const meal of sortedMeals) {
            if (meal.id != null) this._state.cache.meals.set(String(meal.id), meal);
        }
        for (const meal of pendingSorted) {
            if (meal.id != null) this._state.cache.meals.set(String(meal.id), meal);
        }

        const totalMeals = sortedMeals.length + pendingSorted.length;
        const isDayPeriod = this._state.ui.selectedPeriod === 'day';
        const showDate = !isDayPeriod;
        const targets = this.resolveMealTargets(loaded.targets);
        const cardOptions = {
            showDate,
            targets,
            goalContexts: isDayPeriod
                ? this.buildMealGoalContexts(sortedMeals, targets)
                : null,
        };

        // Build the two non-meal carousel slots (shared with the full render).
        const { synergySlot, actionStackSlot } = this.buildCarouselSlots();

        // Render new carousel HTML
        const carouselHtml = this.renderCarouselHtml({ pendingSorted, synergySlot, actionStackSlot, sortedMeals, cardOptions, totalMeals });

        // Replace carousel in place
        const carouselContainer = container.querySelector('#meal-carousel');
        if (carouselContainer) {
            carouselContainer.outerHTML = carouselHtml;
        }

        if (recapDetailsOpen) {
            const freshDetails = container.querySelector('.daily-summary__details');
            if (freshDetails) freshDetails.open = true;
        }

        // Refresh the «Питание» dashboard tile in place. It reads the same day
        // totals as the meal cards, so a meal that just finished analysing must
        // move the ring too instead of waiting for a page reload.
        const dashboardModel = this.buildDashboardModel({
            summary,
            apiTargets: loaded.targets,
            targets,
            periodData,
            totalMeals,
        });
        const dashboardHtml = this.buildDashboardCard({
            summary,
            apiTargets: loaded.targets,
            targets,
            periodData,
            totalMeals,
            model: dashboardModel,
        });
        const currentDashboard = container.querySelector('.nutrition-dashboard');
        if (currentDashboard) {
            const host = document.createElement('div');
            host.innerHTML = dashboardHtml;
            const fresh = host.firstElementChild;
            if (fresh) currentDashboard.replaceWith(fresh);
        }
        // The page-level status glow follows the refreshed dashboard tone.
        const pageRoot = container.querySelector('.nutrition-page');
        if (pageRoot) pageRoot.dataset.nutritionTone = dashboardModel.tone;

        // Sync the meal-nav bar (it is a sibling of the carousel, so the
        // outerHTML swap above leaves it untouched). bindMealNav below rebuilds
        // its dots from the new slides and re-binds the section tabs. The nav
        // stays even when the day has no meals yet.
        const navEl = container.querySelector('#meal-nav');
        if (!navEl) {
            const currentCarousel = container.querySelector('#meal-carousel');
            if (currentCarousel) {
                currentCarousel.insertAdjacentHTML('beforebegin', this.renderMealNav(totalMeals));
            }
        }

        // Update pending sync banner
        const pendingBannerContainer = container.querySelector('.shrink-0.mb-1');
        const newPendingBannerHtml = pendingSorted.length > 0
            ? `
            <div class="shrink-0 mb-1">
                <span class="nut-status--pending inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold">
                    <svg class="w-3.5 h-3.5 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 8v4l3 2m6-2a9 9 0 11-18 0 9 9 0 0118 0z"/></svg>
                    Ожидают синхронизации: ${pendingSorted.length}
                </span>
            </div>
            `
            : '';

        if (pendingBannerContainer) {
            if (pendingSorted.length > 0) {
                pendingBannerContainer.outerHTML = newPendingBannerHtml;
            } else {
                pendingBannerContainer.remove();
            }
        } else if (pendingSorted.length > 0) {
            // Insert after header
            const header = container.querySelector('.viewport-header');
            if (header) {
                header.insertAdjacentHTML('afterend', newPendingBannerHtml);
            }
        }

        // Update failed items section
        const failedSection = container.querySelector('#failed-items-section');
        const newFailedItemsHtml = failedItems.length > 0
            ? `
            <div class="viewport-content px-4 pb-2 -mx-4" id="failed-items-section">
                <div class="glass rounded-xl p-3 mb-2 nut-card-outline--danger">
                    <div class="flex items-center justify-between mb-2">
                        <h3 class="nut-status--failed text-xs font-semibold uppercase tracking-wider rounded px-1.5 py-0.5">Ошибка синхронизации</h3>
                        <button id="clear-failed" class="nut-status--failed text-xs rounded px-1.5 py-0.5">Очистить все</button>
                    </div>
                    ${failedItems.map((item) => Components.failedSyncItem(item)).join('')}
                    <button id="retry-failed" class="w-full py-2 mt-1 bg-sky-500 hover:bg-sky-600 text-white text-sm font-medium rounded-xl">Повторить всё</button>
                </div>
            </div>
            `
            : '';

        if (failedSection) {
            if (failedItems.length > 0) {
                failedSection.outerHTML = newFailedItemsHtml;
            } else {
                failedSection.remove();
            }
        } else if (failedItems.length > 0) {
            // Insert before end of viewport
            const viewport = container.querySelector('.single-viewport');
            if (viewport) {
                viewport.insertAdjacentHTML('beforeend', newFailedItemsHtml);
            }
        }

        // Re-bind event handlers for new elements
        this.bindMealActions();
        this.bindClarificationActions();
        this.bindHabitsCardActions();
        this.bindFailedItems();
        this.bindAddMealModal();
        this.bindDailySummary();
        this.bindAiSynergyWidget();
        this.bindNutrientInfo();
        this.bindPeriodTabs();

        // Restore scroll position
        this.settleCarouselScroll(previousCarouselLeft);
        this.bindMealNav();

        // Re-arm the analysis backstop against the freshly loaded meals: it
        // clears itself when nothing is pending any more.
        this.watchPendingAnalysis();
        if (isDayPeriod) this.loadHabits();
    },
};
