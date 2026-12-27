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

    /** Number of calendar days covered by an inclusive [start, end] range. */
    rangeDays(start, end) {
        if (!start || !end) return 0;
        return (
            Math.round(
                (new Date(`${end}T00:00:00Z`) - new Date(`${start}T00:00:00Z`)) / 86400000
            ) + 1
        );
    },

    /** Store a chosen range for the active multi-day period. */
    setRangeForPeriod(period, range) {
        const ui = this._state.ui;
        if (period === 'custom') {
            ui.customRange = { start: range.start, end: range.end };
            return;
        }
        if (!ui.ranges) ui.ranges = { week: null, month: null };
        ui.ranges[period] = { start: range.start, end: range.end };
    },

    /**
     * Current range for a multi-day period, or the sensible default when none
     * was chosen yet: last 7 days for "7 дней", last 30 days for "Месяц" and
     * last 7 days for a custom range. The end is capped at today and the span
     * at the backend's 366-day limit.
     */
    ensureRangeForPeriod(period) {
        const ui = this._state.ui;
        if (!ui.ranges) ui.ranges = { week: null, month: null };
        const today = this.todayISO();
        const anchor = ui.selectedDate && ui.selectedDate <= today ? ui.selectedDate : today;
        const span = period === 'month' ? 30 : 7;
        let range = period === 'custom' ? ui.customRange : ui.ranges[period];
        if (!range || !range.start || !range.end || range.start > range.end) {
            range = { start: this.shiftDate(anchor, -(span - 1)), end: anchor };
            this.setRangeForPeriod(period, range);
        }
        let start = range.start;
        let end = range.end;
        if (end > today) end = today;
        if (start > end) start = end;
        if (this.rangeDays(start, end) > 366) start = this.shiftDate(end, -365);
        if (start !== range.start || end !== range.end) {
            this.setRangeForPeriod(period, { start, end });
        }
        return { start, end };
    },

    formatRangeLabel(start, end) {
        if (!start || !end) return '';
        if (start === end) return this.formatDayMonthISO(start);
        return `${this.formatDayMonthISO(start)} — ${this.formatDayMonthISO(end)}`;
    },

    /**
     * Effective window of the selected period, always ending no later than
     * today. "7 дней" and "Месяц" are flexible ranges chosen in the calendar;
     * for them the default window ends on the anchor day.
     */
    periodRange() {
        const today = this.todayISO();
        const period = this._state.ui.selectedPeriod;
        if (period === 'day') {
            const anchor = this._state.ui.selectedDate && this._state.ui.selectedDate <= today
                ? this._state.ui.selectedDate
                : today;
            return { start: anchor, end: anchor };
        }
        return this.ensureRangeForPeriod(period);
    },

    /** Move a multi-day range by its own length in days, never past today. */
    shiftRange(range, delta) {
        const length = this.rangeDays(range.start, range.end);
        if (!length) return null;
        const today = this.todayISO();
        let start = this.shiftDate(range.start, delta * length);
        let end = this.shiftDate(range.end, delta * length);
        if (end > today) {
            if (range.end >= today) return null;
            end = today;
            start = this.shiftDate(today, -(length - 1));
            if (start <= range.start) return null;
        }
        if (this.rangeDays(start, end) > 366) start = this.shiftDate(end, -365);
        return { start, end };
    },

    canStepForward() {
        const today = this.todayISO();
        if (this._state.ui.selectedPeriod === 'day') {
            const anchor = this._state.ui.selectedDate && this._state.ui.selectedDate <= today
                ? this._state.ui.selectedDate
                : today;
            return this.shiftDate(anchor, 1) <= today;
        }
        return this.shiftRange(this.periodRange(), 1) !== null;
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
        const { start, end } = this.periodRange();
        return this.formatRangeLabel(start, end);
    },

    /**
     * Caption under the ring: the covered range and how full it is. The single
     * day needs neither — the period tab already says "День" and the date nav
     * names the day — so it returns an empty caption and the markup skips the
     * box completely, leaving the space to the ring and the reference nutrients.
     */
    periodCaption(periodData) {
        if (this._state.ui.selectedPeriod === 'day') return { range: '', coverage: '' };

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
     * Period switcher. "7 дней", "Месяц" and the custom tab switch to a flexible
     * range and immediately open the calendar in range mode, so the user can
     * pick the start and end points instead of being locked to a fixed window.
     */
    async setPeriod(period) {
        if (!PERIODS.includes(period)) return;
        const ui = this._state.ui;
        if (period === ui.selectedPeriod) {
            if (period !== 'day') this.openCalendar('range');
            return;
        }
        ui.selectedPeriod = period;
        if (period !== 'day') this.ensureRangeForPeriod(period);
        ui.motion = 'period';
        await this.render(this.app.elements.pageContent, this.app);
        if (period !== 'day') this.openCalendar('range');
    },

    /** Arrow navigation: one day, or one range-length step for week/month/custom. */
    async stepPeriod(delta) {
        const ui = this._state.ui;
        if (ui.selectedPeriod === 'day') {
            const today = this.todayISO();
            const anchor = ui.selectedDate && ui.selectedDate <= today ? ui.selectedDate : today;
            const next = this.shiftDate(anchor, delta);
            if (next > today) return;
            ui.selectedDate = next;
        } else {
            const shifted = this.shiftRange(this.periodRange(), delta);
            if (!shifted) return;
            this.setRangeForPeriod(ui.selectedPeriod, shifted);
            ui.selectedDate = shifted.end;
        }
        ui.motion = delta < 0 ? 'prev' : 'next';
        await this.render(this.app.elements.pageContent, this.app);
    },

    renderDateNav(fromCache = false) {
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

        return `
            <div class="date-nav-wrap">
                <div class="flex items-center justify-between gap-2" id="date-nav">
                    ${arrow('prev')}
                    <button type="button" id="date-picker-trigger" data-action="open-period-sheet"
                            aria-expanded="false" aria-haspopup="dialog"
                            class="btn-press flex flex-col items-center min-w-0 px-1" aria-label="Выбрать дату или диапазон">
                        <span class="date-nav__label">
                            <span class="date-nav__label-text">${this.periodLabel()}</span>
                            <svg class="date-nav__chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>
                        </span>
                        <span class="text-[11px] text-amber-500" id="date-offline-hint" ${fromCache ? '' : 'hidden'}>Оффлайн</span>
                    </button>
                    ${arrow('next')}
                </div>
                <div id="date-calendar-host"></div>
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
            trigger.onclick = () => {
                if (this.isCalendarOpen()) this.closeCalendar();
                else this.openCalendar();
            };
        }
    },

    bindPeriodTabs() {
        const container = this.app.elements.pageContent;
        container.querySelectorAll('[data-action="set-period"]').forEach((btn) => {
            btn.onclick = () => this.setPeriod(btn.dataset.period);
        });
    },

    /**
     * One dashboard slide for the selected period: the Mercedes ring, an
     * optional caption naming the covered window, and the reference nutrients.
     * The single day has no caption, so the caption box is omitted instead of
     * reserving an empty 28px row between the ring and the metrics; periods
     * with a range and coverage still get both lines.
     */
    renderNutritionSlide(summary, targets, qualityScore, caption) {
        const range = caption?.range || '';
        const coverage = caption?.coverage || '';
        const captionHtml = (range || coverage)
            ? `
            <div class="nutrition-ring__caption text-center text-surface-400 dark:text-surface-500">
                ${range ? `<div class="nutrition-ring__caption-range">${range}</div>` : ''}
                ${coverage ? `<div class="nutrition-ring__caption-coverage">${coverage}</div>` : ''}
            </div>`
            : '';
        return `
            ${Components.mercedesComboRing(summary, targets, qualityScore)}${captionHtml}
            ${Components.nutritionExtraMetrics(summary, targets)}
        `;
    },
};
