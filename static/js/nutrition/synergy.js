/**
 * AI Synergy widget and report modal: loading the saved report, the period
 * model (14/30/custom), the in-place widget rebuild, the filter block and the
 * full-screen report modal.
 *
 * Methods are mixed into the `Nutrition` singleton, so `this._state`,
 * `this.todayISO` and the sibling renderers resolve exactly as before.
 */
import { API } from '../api.js';
import { Components } from '../components.js';

export const synergyMethods = {
    /**
     * Fetch the latest saved synergy report so state survives page reloads.
     * Called on init and on every day-view render. Never throws:
     * the nutrition page must render even when the report cannot be fetched.
     */
async loadAiSynergyReport() {
        if (this._state.ui.selectedPeriod !== 'day') return null;
        const token = this.app.state.tokens.access;
        const user = this.app.state.user || {};
        if (!user?.is_premium) {
            this._state.aiSynergy.result = null;
            return null;
        }

        try {
            const periodType = this.getAiSynergyPeriodType();
            let endpoint = `/ai/synergy?period_type=${encodeURIComponent(periodType)}`;
            // A custom window is keyed by its exact dates on the server, so the
            // saved-report lookup must carry them too - otherwise every custom
            // range would resolve to the newest custom report.
            if (this._state.aiSynergy.period === 'custom') {
                const { start, end } = this._state.aiSynergy.customRange;
                if (start && end) {
                    endpoint += `&start_date=${encodeURIComponent(start)}&end_date=${encodeURIComponent(end)}`;
                }
            }
            const data = await API.dedupeGet(endpoint, token);
            if (data && data.available && data.verdict) {
                this._state.aiSynergy.result = {
                    success: true,
                    analyzed_at: data.analyzed_at,
                    period_days: data.period_days,
                    period_type: data.period_type,
                    metrics_snapshot: data.metrics_snapshot || {},
                    verdict: data.verdict,
                };
            } else {
                this._state.aiSynergy.result = null;
            }
            return this._state.aiSynergy.result;
        } catch (error) {
            console.warn('[Nutrition] Saved synergy report unavailable:', error?.message);
            this._state.aiSynergy.result = null;
            return null;
        }
    },

    /** Populate the widget from a saved report without a model call. */
    setAiSynergyResultFromSaved(payload) {
        this._state.aiSynergy.result = payload;
        this._state.aiSynergy.running = false;
        this.renderAiSynergyWidget();
    },

    /**
     * Rebuilds the AI Synergy widget in place from the module's current
     * state, then re-binds its controls. The widget is small and rebuilt
     * only on real state changes (period pick, analysis start/finish),
     * never on the meal poll loop, so the in-place swap keeps the rest of
     * the page (carousel + daily summary) untouched.
     */
    renderAiSynergyWidget() {
        const container = this.app.elements.pageContent;
        const existing = container.querySelector('.ai-synergy-widget');
        if (!existing) return;

        const html = Components.aiSynergyWidget({
            isPremium: !!this.app.state.user?.is_premium,
            isRunning: this._state.aiSynergy.running,
            hasResult: !!this._state.aiSynergy.result,
            result: this._state.aiSynergy.result,
        });

        const host = document.createElement('div');
        host.innerHTML = html.trim();
        const fresh = host.firstElementChild;
        if (fresh) {
            existing.replaceWith(fresh);
            this.bindAiSynergyWidget();
        }
    },

    /**
     * Request payload describing the selected period: either a day count
     * (14 / 30) or an explicit date range for a custom window. Matches the
     * AISynergyRequest schema, so the backend can aggregate exactly what the
     * user picked.
     */
    getAiSynergyRequestData() {
        if (this._state.aiSynergy.period === 'custom') {
            const start = this._state.aiSynergy.customRange.start;
            const end = this._state.aiSynergy.customRange.end;
            // The date inputs enforce bounds; guard against an empty field
            // slipping through so the server never sees a half-range.
            if (start && end) return { start_date: start, end_date: end };
            if (start) return { start_date: start, end_date: start };
            if (end) return { start_date: end, end_date: end };
            return null;
        }
        return { period_days: Number(this._state.aiSynergy.period) };
    },

    /**
     * Resolve the period_type label the backend stores reports under, mirroring
     * `_resolve_period_type` in ai_synergy_service.py so the saved-report GET
     * returns the row for the period the widget is actually showing.
     */
    getAiSynergyPeriodType() {
        if (this._state.aiSynergy.period === 'custom') {
            const start = this._state.aiSynergy.customRange.start;
            const end = this._state.aiSynergy.customRange.end;
            if (start && end) {
                const spanDays = Math.max(1, (
                    new Date(end + 'T00:00:00Z').getTime() -
                    new Date(start + 'T00:00:00Z').getTime()
                ) / 86400000);
                return spanDays <= 31 ? 'month' : 'custom';
            }
        }
        const periodDays = Number(this._state.aiSynergy.period);
        return periodDays >= 30 ? 'month' : 'week';
    },

/** Period chip handler: update the model and refresh the open filter block.
 *  The displayed report is unchanged until the user runs or reanalyzes. */
    selectAiSynergyPeriod(period) {
        if (this._state.aiSynergy.running) return;
        if (period === 'custom' && this._state.aiSynergy.period !== 'custom') {
            this._state.aiSynergy.customRange = { start: this.todayISO(), end: this.todayISO() };
        }
        this._state.aiSynergy.period = period;
        this.rerenderAiSynergyFilters();
    },

    /** Re-renders the single open filter block (report modal or launch sheet)
     *  from the current model, so switching to/from custom shows or hides the
     *  date inputs without touching the report body underneath. */
    rerenderAiSynergyFilters() {
        const existing = document.querySelector('[data-ai-synergy-filters]');
        if (!existing) return;
        const host = document.createElement('div');
        host.innerHTML = Components.aiSynergyFilters({
            period: this._state.aiSynergy.period,
            customStart: this._state.aiSynergy.customRange.start,
            customEnd: this._state.aiSynergy.customRange.end,
            todayISO: this.todayISO(),
            note: 'Отчет за выбранный период обновляется раз в 7 дней',
        }).trim();
        const fresh = host.firstElementChild;
        if (!fresh) return;
        existing.replaceWith(fresh);
        this.bindAiSynergyFilters(fresh);
    },

    /** Binds the period chips and custom date inputs within *root* (the open
     *  filter block). Chips and inputs are re-created on every filter render,
     *  so they are (re)bound each time. */
    bindAiSynergyFilters(root) {
        const scope = root || document;
        scope.querySelectorAll('[data-action="ai-synergy-period"]').forEach((btn) => {
            btn.onclick = () => this.selectAiSynergyPeriod(btn.dataset.period);
        });
        scope.querySelectorAll('[data-ai-synergy-date]').forEach((input) => {
            input.addEventListener('change', () => this.syncAiSynergyCustomRange());
            input.addEventListener('input', () => this.syncAiSynergyCustomRange());
        });
    },

    /** Reads the custom date inputs back into the model. */
    syncAiSynergyCustomRange() {
        const scope = document.querySelector('[data-ai-synergy-filters]')
            || this.app.elements.pageContent;
        const startInput = scope.querySelector('[data-ai-synergy-date="start"]');
        const endInput = scope.querySelector('[data-ai-synergy-date="end"]');
        const start = startInput?.value ?? '';
        const end = endInput?.value ?? '';
        this._state.aiSynergy.customRange = { start, end };

        // Client-side validation: show error if custom range exceeds 90 days
        const errorEl = scope.querySelector('[data-ai-synergy-range-error]');
        if (start && end) {
            const startDate = new Date(start + 'T00:00:00Z');
            const endDate = new Date(end + 'T00:00:00Z');
            const diffDays = Math.ceil((endDate - startDate) / (1000 * 60 * 60 * 24));
            const isInvalid = diffDays > 90;
            startInput?.classList.toggle('border-red-500', isInvalid);
            endInput?.classList.toggle('border-red-500', isInvalid);
            if (errorEl) errorEl.hidden = !isInvalid;
        } else {
            startInput?.classList.remove('border-red-500');
            endInput?.classList.remove('border-red-500');
            if (errorEl) errorEl.hidden = true;
        }
    },

    /** Swaps the widget into the running (spinner) state. */
    setAiSynergyRunning(running) {
        this._state.aiSynergy.running = running;
        this.renderAiSynergyWidget();
    },

    /** Renders the analysis verdict inside the widget after the API answers. */
    setAiSynergyResult(payload) {
        this._state.aiSynergy.result = payload;
        this._state.aiSynergy.running = false;
        this.renderAiSynergyWidget();
    },

    /** Open the full-screen AI Synergy modal. */
    openAiSynergyModal() {
        if (!this._state.aiSynergy.result) return;
        const container = this.app.elements.pageContent;

        // Close any existing modal first
        this.closeAiSynergyModal();

        const user = this.app.state.user || {};
        const html = Components.aiSynergyModal(this._state.aiSynergy.result, {
            targets: {
                calories: user.target_calories,
                protein: user.target_protein_g,
            },
            period: this._state.aiSynergy.period,
            customStart: this._state.aiSynergy.customRange.start,
            customEnd: this._state.aiSynergy.customRange.end,
            todayISO: this.todayISO(),
        });
        const host = document.createElement('div');
        host.innerHTML = html.trim();
        const modalEl = host.firstElementChild;
        document.body.appendChild(modalEl);

        this._state.modals.aiSynergyModal = modalEl;

        // Bind the time-range filter block inside the modal.
        const filters = modalEl.querySelector('[data-ai-synergy-filters]');
        if (filters) this.bindAiSynergyFilters(filters);

        // Prevent background scroll while modal is open
        document.body.classList.add('overflow-hidden');

        // Focus trap: close on backdrop click or Escape
        const onKeydown = (e) => {
            if (e.key === 'Escape') this.closeAiSynergyModal();
        };
        document.addEventListener('keydown', onKeydown);
        modalEl._onKeydown = onKeydown;

        // Backdrop click handler
        modalEl.addEventListener('click', (e) => {
            if (e.target === modalEl || e.target.classList.contains('ai-synergy-modal__backdrop')) {
                this.closeAiSynergyModal();
            }
        });
    },

    /** Close the full-screen AI Synergy modal. */
    closeAiSynergyModal() {
        if (!this._state.modals.aiSynergyModal) return;

        const onKeydown = this._state.modals.aiSynergyModal._onKeydown;
        if (onKeydown) {
            document.removeEventListener('keydown', onKeydown);
        }

        document.body.classList.remove('overflow-hidden');
        this._state.modals.aiSynergyModal.remove();
        this._state.modals.aiSynergyModal = null;
    },

    /** Re-binds the widget's controls after an in-place re-render.
     *  The tile is now just header + body + one action button; the period chips
     *  and date inputs live in the report modal / launch sheet and are bound by
     *  bindAiSynergyFilters. The action buttons (launch / open modal) are routed
     *  through the document-level data-action listener, so nothing is bound here. */
    bindAiSynergyWidget() {
        // Intentionally empty: see the note above.
    },
};
