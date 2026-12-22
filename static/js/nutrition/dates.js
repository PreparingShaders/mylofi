/**
 * Date and period handling: the calendar helpers (all arithmetic in UTC so a
 * DST switch cannot move the selected day), the effective period window, the
 * arrow/tab navigation, the period picker sheet and the ring caption.
 *
 * Methods are mixed into the `Nutrition` singleton, so `this._state`,
 * `this.render` and the sibling helpers resolve exactly as before.
 */
import { Components } from '../components.js';
import { Utils, clientTimezone } from '../utils.js';
import { PeriodSheet } from '../baseSheet.js';
import { PERIODS, PERIOD_TABS } from '../constants.js';

export const dateMethods = {
    /**
     * Today's date as YYYY-MM-DD, in the user's own calendar. Every date in this
     * module is a plain calendar day, so all arithmetic on them runs in UTC:
     * shifting with local time would move the selected day across a DST
     * boundary. Only the *source* of today's date is local - the API is asked
     * for the same day with `tz_offset`, so a meal eaten at 00:30 stays on the
     * page the user is looking at instead of landing on the neighbouring one.
     */
    todayISO() {
        const now = new Date();
        return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
    },

    /**
     * Endpoint with the device offset attached, so the server resolves the day
     * bounds in local time. A device that reports no offset asks for UTC days,
     * which is what it did before.
     */
    withTimezone(endpoint) {
        const { offsetMinutes } = clientTimezone();
        if (offsetMinutes === null) return endpoint;
        const separator = endpoint.includes('?') ? '&' : '?';
        return `${endpoint}${separator}tz_offset=${encodeURIComponent(offsetMinutes)}`;
    },

    shiftDate(dateISO, days) {
        const date = new Date(`${dateISO}T00:00:00Z`);
        date.setUTCDate(date.getUTCDate() + days);
        return date.toISOString().slice(0, 10);
    },

    /** Monday of the week the date belongs to (matches the backend week bounds). */
    startOfWeek(dateISO) {
        const date = new Date(`${dateISO}T00:00:00Z`);
        return this.shiftDate(dateISO, -((date.getUTCDay() + 6) % 7));
    },

    monthBounds(dateISO) {
        const date = new Date(`${dateISO}T00:00:00Z`);
        const start = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1));
        const end = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0));
        return {
            start: start.toISOString().slice(0, 10),
            end: end.toISOString().slice(0, 10),
        };
    },

    /** Same day of the neighbouring month, clamped to that month's length. */
    shiftMonth(dateISO, delta) {
        const date = new Date(`${dateISO}T00:00:00Z`);
        const target = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + delta, 1));
        const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
        target.setUTCDate(Math.min(date.getUTCDate(), lastDay));
        return target.toISOString().slice(0, 10);
    },

    formatDayMonthISO(dateISO) {
        if (!dateISO) return '';
        return new Date(`${String(dateISO).slice(0, 10)}T00:00:00`).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' });
    },

    formatMonthYear(dateISO) {
        const date = new Date(`${dateISO}T00:00:00`);
        const month = date.toLocaleDateString('ru-RU', { month: 'long' });
        return `${month.charAt(0).toUpperCase()}${month.slice(1)} ${date.getFullYear()}`;
    },

    /**
     * Effective window of the selected period, always ending no later than
     * today. The week and month follow the preset bounds, the custom period
     * follows the sheet, and the day is the anchor itself.
     */
    periodRange() {
        const today = this.todayISO();
        const anchor = this._state.ui.selectedDate && this._state.ui.selectedDate <= today ? this._state.ui.selectedDate : today;

        if (this._state.ui.selectedPeriod === 'week') {
            const start = this.startOfWeek(anchor);
            const weekEnd = this.shiftDate(start, 6);
            return { start, end: weekEnd > today ? today : weekEnd };
        }

        if (this._state.ui.selectedPeriod === 'month') {
            const { start, end } = this.monthBounds(anchor);
            return { start, end: end > today ? today : end };
        }

        if (this._state.ui.selectedPeriod === 'custom') {
            let start = this._state.ui.customRange?.start;
            let end = this._state.ui.customRange?.end;
            if (!start || !end) {
                end = anchor;
                start = this.shiftDate(end, -6);
            }
            if (start > end) [start, end] = [end, start];
            return { start, end: end > today ? today : end };
        }

        return { start: anchor, end: anchor };
    },

    /** Anchor the arrows would move to, or null when the step is not possible. */
    stepAnchor(delta) {
        const today = this.todayISO();
        let next = null;
        if (this._state.ui.selectedPeriod === 'day') {
            next = this.shiftDate(this._state.ui.selectedDate, delta);
        } else if (this._state.ui.selectedPeriod === 'week') {
            next = this.shiftDate(this._state.ui.selectedDate, delta * 7);
        } else if (this._state.ui.selectedPeriod === 'month') {
            next = this.shiftMonth(this._state.ui.selectedDate, delta);
        }
        if (!next || next > today) return null;
        return next;
    },

    canStepForward() {
        return this.stepAnchor(1) !== null;
    },

    /**
     * Newest ordering key for a meal. Timestamps arrive as ISO strings,
     * so they must be parsed before comparing (a raw "-" on strings yields NaN
     * and leaves the list in its original order).
     */
    mealTimestamp(meal) {
        const raw = meal?.eaten_at || meal?.updated_at || meal?.created_at;
        if (!raw) return 0;
        const ts = new Date(raw).getTime();
        return Number.isFinite(ts) ? ts : 0;
    },

    formatDateLabel(dateISO) {
        if (dateISO === this.todayISO()) return 'Сегодня';
        return Utils.formatDate(dateISO);
    },

    /** Human label for the date header: it names the whole selected period. */
    periodLabel() {
        if (this._state.ui.selectedPeriod === 'day') {
            return this.formatDateLabel(this._state.ui.selectedDate);
        }
        if (this._state.ui.selectedPeriod === 'month') {
            return this.formatMonthYear(this._state.ui.selectedDate);
        }
        // Week names the full Monday–Sunday calendar week, exactly like the
        // backend caption (including future days); custom uses its saved range.
        if (this._state.ui.selectedPeriod === 'week') {
            const today = this.todayISO();
            const anchor = this._state.ui.selectedDate && this._state.ui.selectedDate <= today
                ? this._state.ui.selectedDate
                : today;
            const start = this.startOfWeek(anchor);
            const end = this.shiftDate(start, 6);
            return `${this.formatDayMonthISO(start)} — ${this.formatDayMonthISO(end)}`;
        }
        const start = this._state.ui.customRange?.start;
        const end = this._state.ui.customRange?.end;
        if (start && end) {
            return start === end
                ? this.formatDayMonthISO(start)
                : `${this.formatDayMonthISO(start)} — ${this.formatDayMonthISO(end)}`;
        }
        const { start: fallbackStart, end: fallbackEnd } = this.periodRange();
        return fallbackStart === fallbackEnd
            ? this.formatDayMonthISO(fallbackStart)
            : `${this.formatDayMonthISO(fallbackStart)} — ${this.formatDayMonthISO(fallbackEnd)}`;
    },

    /** One caption line under the ring: the covered range and how full it is. */
    periodCaption(periodData) {
        if (this._state.ui.selectedPeriod === 'day') return { range: 'День', coverage: '' };

        const days = Number(periodData?.days) || 0;
        const activeDays = Number(periodData?.active_days) || 0;
        const coverage = days ? `${activeDays}/${days} дн.` : (activeDays ? `${activeDays} дн.` : '');

        if (!periodData) {
            return this._state.ui.selectedPeriod === 'custom'
                ? { range: 'Диапазон: нет данных', coverage: '' }
                : { range: 'Нет данных', coverage: '' };
        }

        const start = this.formatDayMonthISO(periodData.start_date);
        const end = this.formatDayMonthISO(periodData.end_date);
        const range = start === end ? start : `${start} — ${end}`;
        return { range, coverage };
    },

    /**
     * Period figures: the per-day averages the payload already returns, plus
     * the mean AI quality across the days that actually carry meals. Missing
     * payload means the ring falls back to zeros instead of silently rendering
     * another period's numbers.
     */
    periodAverage(periodData) {
        if (!periodData) {
            return {
                summary: { calories: 0, protein: 0, fat: 0, carbs: 0, fiber: 0, sugar: 0, sodium: 0 },
                qualityScore: null,
                hasData: false,
            };
        }

        const series = Array.isArray(periodData.series) ? periodData.series : [];
        const scores = series
            .filter(day => Number(day.meals_count) > 0)
            .map(day => Utils.computeQualityScore({
                calories: day.calories,
                protein: day.protein_g,
                fat: day.fat_g,
                carbs: day.carbs_g,
            }))
            .filter(score => score !== null && Number.isFinite(score));

        return {
            summary: {
                calories: Number(periodData.calories) || 0,
                protein: Number(periodData.protein) || 0,
                fat: Number(periodData.fat) || 0,
                carbs: Number(periodData.carbs) || 0,
                fiber: Number(periodData.fiber) || 0,
                sugar: Number(periodData.sugar) || 0,
                sodium: Number(periodData.sodium) || 0,
            },
            qualityScore: scores.length
                ? Math.round(scores.reduce((sum, value) => sum + value, 0) / scores.length)
                : null,
            hasData: series.length > 0,
        };
    },

    /**
     * Period switcher. The custom tab opens the range sheet instead of
     * switching straight away, since it still needs a range to be useful -
     * tapping it again reopens the sheet so the range stays editable.
     */
    async setPeriod(period) {
        if (!PERIODS.includes(period)) return;
        if (period === 'custom') {
            this.openPeriodSheet();
            return;
        }
        if (period === this._state.ui.selectedPeriod) return;
        this._state.ui.selectedPeriod = period;
        await this.render(this.app.elements.pageContent, this.app);
    },

    /** Arrow navigation: one day, one week or one month depending on period. */
    async stepPeriod(delta) {
        const next = this.stepAnchor(delta);
        if (!next) return;
        this._state.ui.selectedDate = next;
        await this.render(this.app.elements.pageContent, this.app);
    },

/**
     * Period picker sheet. Only the single day needs one date input; every wider
     * period edits a range, so the sheet always exposes the start and the end.
     */
    openPeriodSheet() {
        if (this._state.modals.period || this._state.modals.periodClosing) return;

        const today = this.todayISO();
        const { start, end } = this.periodRange();
        const isRange = this._state.ui.selectedPeriod !== 'day';

        this._state.modals.period = new PeriodSheet(this, { today, start, end, isRange });
        this._state.modals.period.open();
        this._state.modals.periodClosing = this._state.modals.period.modalEl;
    },

closePeriodSheet() {
        if (this._state.modals.period) {
            this._state.modals.period.close();
            this._state.modals.period = null;
        }
        if (this._state.modals.periodClosing) {
            this._state.modals.periodClosing = null;
        }
    },

    bindPeriodSheetEvents(state) {
        // Now handled by PeriodSheet class
    },

/** Quick ranges offered by the custom period sheet. */
    presetRange(preset, today) {
        if (preset === 'today') return { start: today, end: today };
        if (preset === 'week') return { start: this.startOfWeek(today), end: today };
        if (preset === '30') return { start: this.shiftDate(today, -29), end: today };
        return null;
    },

    renderDateNav(fromCache = false) {
        // The custom period is defined by its own range, so there is no
        // neighbouring window to step into.
        const showArrows = this._state.ui.selectedPeriod !== 'custom';
        const canGoNext = this.canStepForward();

        const arrow = (direction) => {
            const isNext = direction === 'next';
            const disabled = isNext && !canGoNext;
            const icon = isNext
                ? '<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 5l7 7-7 7"/>'
                : '<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15 19l-7-7 7-7"/>';
            const label = isNext ? 'Следующий период' : 'Предыдущий период';
            return `
                <button id="date-${direction}" data-action="date-${direction}" aria-label="${label}" ${disabled ? 'disabled' : ''}
                        class="btn-press w-9 h-9 rounded-xl glass flex items-center justify-center text-surface-700 dark:text-surface-300 shrink-0 ${disabled ? 'opacity-40 cursor-not-allowed' : ''}">
                    <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">${icon}</svg>
                </button>
            `;
        };

        const spacer = '<span class="w-9 shrink-0"></span>';

        return `
            <div class="flex items-center justify-between gap-2" id="date-nav">
                ${showArrows ? arrow('prev') : spacer}
                <button type="button" id="date-picker-trigger" data-action="open-period-sheet"
                        class="btn-press flex flex-col items-center min-w-0 px-1" aria-label="Выбрать дату или диапазон">
                    <span class="text-lg font-bold text-surface-900 dark:text-zinc-100 truncate max-w-[62vw]">${this.periodLabel()}</span>
                    <span class="text-[11px] text-amber-500" id="date-offline-hint" ${fromCache ? '' : 'hidden'}>Оффлайн</span>
                </button>
                ${showArrows ? arrow('next') : spacer}
            </div>
        `;
    },

    renderPeriodTabs() {
        return Components.periodTabs(PERIOD_TABS.map((tab) => ({
            ...tab,
            active: this._state.ui.selectedPeriod === tab.value,
        })));
    },

bindDateNav() {
        const container = this.app.elements.pageContent;
        const prev = container.querySelector('#date-prev');
        const next = container.querySelector('#date-next');
        const trigger = container.querySelector('#date-picker-trigger');

        if (prev) {
            prev.onclick = () => this.stepPeriod(-1);
        }
        if (next) {
            next.onclick = () => this.stepPeriod(1);
        }
        if (trigger) {
            trigger.onclick = () => this.openPeriodSheet();
        }
    },

    bindPeriodTabs() {
        const container = this.app.elements.pageContent;
        container.querySelectorAll('[data-action="set-period"]').forEach((btn) => {
            btn.onclick = () => this.setPeriod(btn.dataset.period);
        });
    },

    /**
     * One dashboard slide for the selected period: the Mercedes ring plus a
     * caption under it naming the window the ring covers and how many of its days
     * carry meals. The caption box sizes itself from the two lines (see
     * .nutrition-ring__caption), so each line keeps its own line-height instead of
     * sharing one fixed line box that let them overlap.
     */
    renderNutritionSlide(summary, targets, qualityScore, caption) {
        const range = caption?.range || '';
        const coverage = caption?.coverage || '';
        return `
            ${Components.mercedesComboRing(summary, targets, qualityScore)}
            <div class="nutrition-ring__caption text-center text-surface-400 dark:text-surface-500">
                ${range ? `<div class="nutrition-ring__caption-range">${range}</div>` : ''}
                ${coverage ? `<div class="nutrition-ring__caption-coverage">${coverage}</div>` : ''}
            </div>
            ${Components.nutritionExtraMetrics(summary, targets)}
        `;
    },
};
