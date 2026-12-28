/**
 * Nutrition module core: the shared singleton state (UI selection, open sheets,
 * caches, AI Synergy model, flags) plus the lifecycle — `init` wires the
 * sync/meal-update listeners, `destroy` tears them and any open sheet down.
 *
 * Every domain lives in ./nutrition/*.js and is mixed in below, so `this` and
 * the cross-domain calls resolve exactly as before.
 */
import { Components } from './components.js';
import { MealCard } from './mealCard.js';
import { API } from './api.js';
import { dateMethods } from './nutrition/dates.js';
import { calendarMethods } from './nutrition/calendar.js';
import { summaryMethods } from './nutrition/summary.js';
import { nutrientTooltipMethods } from './nutrition/nutrient-tooltip.js';
import { synergyMethods } from './nutrition/synergy.js';
import { renderMethods } from './nutrition/render.js';
import { newMealMethods } from './nutrition/newMeal.js';
import { mealCardMethods } from './nutrition/meals.js';
import { editMealMethods } from './nutrition/editMeal.js';
import { habitsMethods } from './nutrition/habits.js';

export const Nutrition = {
    app: null,
    _mealCard: null,

    // Handle for the pending-analysis backstop (see watchPendingAnalysis).
    _pendingWatch: { timer: null, delay: 0 },
    // Handle for the delayed habits/insight refresh after a background job.
    _habitsRefreshTimer: null,

    // Structured state object replacing 20+ loose properties
    _state: {
        // UI state
        ui: {
            selectedDate: null,
            selectedPeriod: 'day',
            customRange: { start: null, end: null },
            ranges: { week: null, month: null },
            calendar: null,
            // One-shot motion hint for the next full render ('prev' | 'next' | 'period').
            motion: null,
        },
        // Modal/sheet state
        modals: {
            newMeal: null,
            newMealClosing: null,
            period: null,
            periodClosing: null,
            editMeal: null,
            editMealClosing: null,
            aiSynergyModal: null,
        },
        // Cache
        cache: {
            meals: new Map(),
            dailySummary: null,
            habits: null,
            calendarMonths: new Map(),
            calendarLoading: new Set(),
        },
        // AI Synergy state
        aiSynergy: {
            period: '7',
            customRange: { start: '', end: '' },
            result: null,
            readiness: null,
            readinessLoading: false,
            running: false,
        },
        weightTile: {
            // Filled from readiness.weight_tile; the client never derives `due`.
            due: false,
            reason: null,
            lastWeight: null,
            lastMeasuredOn: null,
            snoozedUntil: null,
            draftWeight: null,
            direction: null,
            exactEdited: false,
        },
        // Flags
        flags: {
            dailySummaryLoading: false,
            dailySummaryPending: false,
            mealSubmitInFlight: false,
            scrollTargetMealId: null,
            expandedCompositions: new Set(),
            expandedDescriptions: new Set(),
            expandedBreakdowns: new Set(),
        },
    },

/**
     * Whether a sheet or a modal currently covers the page.
     *
     * A render tears those down, so a live update that arrives while one is
     * open has to wait: the user is in the middle of something, and closing
     * their sheet would throw away what they typed.
     */
    hasOpenOverlay() {
        return Boolean(
            this._state.modals.newMeal || this._state.modals.newMealClosing
            || this._state.modals.period || this._state.modals.periodClosing
            || this._state.modals.editMeal || this._state.modals.editMealClosing
            || this._state.modals.aiSynergyModal
            || this._readinessSheetEl || this._weightSheetEl || this._workoutSheetEl
        );
    },

    /**
     * Meals the server is still analysing, as `{ id, status }` pairs.
     *
     * A local (offline-queued) meal is not included: it has not been uploaded
     * yet, so there is nothing to probe - the sync engine owns it.
     */
    analyzingMeals() {
        const meals = this._state?.cache?.meals;
        const pending = [];
        if (!meals || typeof meals.values !== 'function') return pending;
        for (const meal of meals.values()) {
            const refining = meal?.clarification?.state === 'refining';
            const pendingStatus = meal?.status === 'pending' || meal?.status === 'processing';
            if (!pendingStatus && !refining) continue;
            if (meal.id != null) pending.push({ id: meal.id, status: refining ? 'refining' : meal.status });
        }
        return pending;
    },

    hasAnalyzingMeal() {
        return this.analyzingMeals().length > 0;
    },

    /**
     * Ask the server for the status of every meal still being analysed.
     *
     * Returns true as soon as one of them has left pending/processing - the
     * only moment the carousel has anything new to show. The probe is one
     * small GET per meal and touches no DOM, so a long analysis costs a few
     * quiet requests instead of a re-render of the whole carousel.
     */
    async refreshAnalyzingMeals() {
        const token = this.app?.state?.tokens?.access || null;
        let settled = false;
        for (const { id, status } of this.analyzingMeals()) {
            try {
                // The read cache is skipped: a stale "processing" answer would
                // hide the completion this probe exists to find.
                const fresh = await API.getFresh(`/nutrition/meals/${id}`, token);
                if (status === 'refining') {
                    if (fresh?.clarification?.state !== 'refining') settled = true;
                } else {
                    const next = fresh?.status;
                    if (next && next !== status && next !== 'pending' && next !== 'processing') {
                        settled = true;
                    }
                }
            } catch (error) {
                // A failed probe is not a reason to stop watching: the meal may
                // still be running, and the next tick tries again.
                console.warn('[Nutrition] Analysis status probe failed:', error?.message);
            }
        }
        return settled;
    },

    /**
     * Backstop for a meal whose analysis is still running.
     *
     * The live channel normally pushes the terminal status, and the update is
     * applied in place when it arrives. Nothing else watches the card, though:
     * the user is no longer held on the upload screen, so a client without a
     * socket would sit in front of a pending card until the page was reopened.
     *
     * The tick only asks for the meal statuses and rebuilds the carousel when
     * one of them has settled. Rebuilding it on every tick - which is what a
     * naive poll does - re-creates every card and its photo, and the carousel
     * visibly blinks for the whole length of the analysis.
     */
    watchPendingAnalysis() {
        const FIRST_DELAY_MS = 4000;
        const MAX_DELAY_MS = 15000;
        const watch = this._pendingWatch;

        if (!this.hasAnalyzingMeal()) {
            this.stopPendingAnalysisWatch();
            return;
        }
        if (watch.timer) return;

        const delay = watch.delay || FIRST_DELAY_MS;
        watch.timer = setTimeout(async () => {
            watch.timer = null;
            watch.delay = Math.min(Math.round(delay * 1.5), MAX_DELAY_MS);
            try {
                if (this.app?.state?.currentPage !== 'nutrition') {
                    this.stopPendingAnalysisWatch();
                    return;
                }
                if (!this.hasOpenOverlay() && await this.refreshAnalyzingMeals()) {
                    await this.updateCarouselInPlace();
                }
            } catch (error) {
                console.warn('[Nutrition] Pending analysis refresh failed:', error);
            }
            this.watchPendingAnalysis();
        }, delay);
    },

    stopPendingAnalysisWatch() {
        if (this._pendingWatch.timer) clearTimeout(this._pendingWatch.timer);
        this._pendingWatch.timer = null;
        this._pendingWatch.delay = 0;
    },

init(app) {
        this.app = app;
        this.Components = Components;
        this._mealCard = new MealCard(this);

        this._mealUpdateHandler = async (event) => {
            try {
                const status = event?.detail?.status;
                if (status !== 'completed' && status !== 'failed') return;
                if (this.app?.state?.currentPage !== 'nutrition') return;
                if (this._state.flags.mealSubmitInFlight) return;
                if (this.hasOpenOverlay()) return;
                const container = this.app.elements?.pageContent;
                if (!container) return;
                await this.updateCarouselInPlace();
            } catch (error) {
                console.error('[Nutrition] meal-update handler error:', error);
            }
        };

        window.addEventListener('mylofi:meal-update', this._mealUpdateHandler);
    },

    destroy() {
        if (this._mealUpdateHandler) {
            window.removeEventListener('mylofi:meal-update', this._mealUpdateHandler);
            this._mealUpdateHandler = null;
        }
        // Clean up any open modals
        this.stopPendingAnalysisWatch();
        this.closeNutrientInfo();
        this.closeNewMealModal();
        this.closeCalendar();
        this.closeEditMealModal();
        this.closeAiSynergyModal();
        this.closeAiSynergyChecklistSheet();
        this.closeSynergyWeightSheet();
        this.closeSynergyWorkoutSheet();
    },

};

Object.assign(Nutrition, dateMethods, calendarMethods, summaryMethods, nutrientTooltipMethods, synergyMethods, renderMethods, newMealMethods, mealCardMethods, editMealMethods, habitsMethods);
