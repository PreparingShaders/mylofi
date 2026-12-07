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
import { dateMethods } from './nutrition/dates.js';
import { summaryMethods } from './nutrition/summary.js';
import { synergyMethods } from './nutrition/synergy.js';
import { renderMethods } from './nutrition/render.js';
import { newMealMethods } from './nutrition/newMeal.js';
import { mealCardMethods } from './nutrition/meals.js';
import { editMealMethods } from './nutrition/editMeal.js';

export const Nutrition = {
    app: null,
    _mealCard: null,

    // Structured state object replacing 20+ loose properties
    _state: {
        // UI state
        ui: {
            selectedDate: null,
            selectedPeriod: 'day',
            customRange: { start: null, end: null },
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
        },
        // AI Synergy state
        aiSynergy: {
            period: '14',
            customRange: { start: '', end: '' },
            result: null,
            running: false,
        },
        // Flags
        flags: {
            dailySummaryLoading: false,
            mealSubmitInFlight: false,
            scrollTargetMealId: null,
            expandedCompositions: new Set(),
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
        );
    },

init(app) {
        this.app = app;
        this.Components = Components;
        this._mealCard = new MealCard(this);

        this._syncCompletedHandler = async (event) => {
            try {
                if (this.app?.state?.currentPage !== 'nutrition') return;
                if (this._state.flags.mealSubmitInFlight) return;
                if (this.hasOpenOverlay()) return;
                const container = this.app.elements?.pageContent;
                if (!container) return;
                await this.updateCarouselInPlace();
            } catch (error) {
                console.error('[Nutrition] sync-completed handler error:', error);
            }
        };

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

        window.addEventListener('mylofi:sync-completed', this._syncCompletedHandler);
        window.addEventListener('mylofi:meal-update', this._mealUpdateHandler);
    },

    destroy() {
        if (this._syncCompletedHandler) {
            window.removeEventListener('mylofi:sync-completed', this._syncCompletedHandler);
            this._syncCompletedHandler = null;
        }
        if (this._mealUpdateHandler) {
            window.removeEventListener('mylofi:meal-update', this._mealUpdateHandler);
            this._mealUpdateHandler = null;
        }
        // Clean up any open modals
        this.closeNewMealModal();
        this.closePeriodSheet();
        this.closeEditMealModal();
        this.closeAiSynergyModal();
    },

};

Object.assign(Nutrition, dateMethods, summaryMethods, synergyMethods, renderMethods, newMealMethods, mealCardMethods, editMealMethods);
