/**
 * Nutrition dropdown calendar.
 *
 * Opens under the date header as a month grid whose day cells carry a miniature
 * three-sector KBJU ring (protein / fat / carbs) instead of numbers. In the day
 * period a tap picks one date; in "7 дней", "Месяц" and the custom period the
 * same calendar selects a start and end date, highlighting the chosen range.
 *
 * Month rings come from /nutrition/month, which already returns the daily
 * series and the user's daily targets. Months are cached in memory and cleared
 * whenever a meal changes.
 */
import { escapeHtml } from '../html.js';

const WEEKDAYS = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
const MAX_RANGE_DAYS = 366;

function parseISODate(dateISO) {
    return new Date(`${dateISO}T00:00:00Z`);
}

function monthStartOf(dateISO) {
    return `${String(dateISO).slice(0, 7)}-01`;
}

function monthTitle(monthStart) {
    const label = parseISODate(monthStart).toLocaleDateString('ru-RU', {
        month: 'long',
        year: 'numeric',
    });
    return label.charAt(0).toUpperCase() + label.slice(1);
}

function daysBetween(startISO, endISO) {
    return Math.round((parseISODate(endISO) - parseISODate(startISO)) / 86400000) + 1;
}

export const calendarMethods = {
    _calendarState() {
        const ui = this._state.ui;
        if (!ui.calendar) {
            ui.calendar = {
                open: false,
                mode: 'day',
                month: null,
                draftStart: null,
                draftEnd: null,
                error: false,
            };
        }
        return ui.calendar;
    },

    isCalendarOpen() {
        return Boolean(this._calendarState().open);
    },

    /** Open the dropdown; mode defaults to single-day in "День" and range otherwise. */
    openCalendar(modeOverride = null) {
        const ui = this._state.ui;
        const mode = modeOverride || (ui.selectedPeriod === 'day' ? 'day' : 'range');
        const cal = this._calendarState();
        cal.open = true;
        cal.mode = mode;
        cal.error = false;
        cal.draftStart = null;
        cal.draftEnd = null;

        if (mode === 'day') {
            const selected = ui.selectedDate && ui.selectedDate <= this.todayISO()
                ? ui.selectedDate
                : this.todayISO();
            cal.month = monthStartOf(selected);
        } else {
            const { start, end } = this.periodRange();
            cal.draftStart = start;
            cal.draftEnd = end;
            cal.month = monthStartOf(end);
        }

        this._bindCalendarEscape();
        this._renderCalendarPanel();
        this._loadCalendarMonth(cal.month);
    },

    closeCalendar() {
        const cal = this._calendarState();
        cal.open = false;
        cal.draftStart = null;
        cal.draftEnd = null;
        if (this._calendarEscHandler) {
            document.removeEventListener('keydown', this._calendarEscHandler);
            this._calendarEscHandler = null;
        }
        const host = this.app?.elements?.pageContent?.querySelector('#date-calendar-host');
        if (host) host.innerHTML = '';
        const trigger = this.app?.elements?.pageContent?.querySelector('#date-picker-trigger');
        trigger?.setAttribute('aria-expanded', 'false');
    },

    _bindCalendarEscape() {
        if (this._calendarEscHandler) return;
        this._calendarEscHandler = (event) => {
            if (event.key === 'Escape') this.closeCalendar();
        };
        document.addEventListener('keydown', this._calendarEscHandler);
    },

    clearCalendarCache() {
        this._state?.cache?.calendarMonths?.clear?.();
        this._state?.cache?.calendarLoading?.clear?.();
    },

    async _loadCalendarMonth(monthStart) {
        const cache = this._state.cache;
        if (!cache.calendarMonths) cache.calendarMonths = new Map();
        if (!cache.calendarLoading) cache.calendarLoading = new Set();
        if (cache.calendarMonths.has(monthStart) || cache.calendarLoading.has(monthStart)) {
            return cache.calendarMonths.get(monthStart) || null;
        }
        cache.calendarLoading.add(monthStart);
        try {
            const { API } = await import('../api.js');
            const token = this.app.state.tokens.access;
            const data = await API.dedupeGet(
                this.withTimezone(`/nutrition/month?date=${monthStart}`),
                token,
            );
            const byDay = {};
            if (Array.isArray(data?.series)) {
                for (const bucket of data.series) {
                    if (bucket?.key) byDay[bucket.key] = bucket;
                }
            }
            const entry = {
                byDay,
                targets: this.resolveMealTargets(data || {}),
            };
            cache.calendarMonths.set(monthStart, entry);
            cache.calendarLoading.delete(monthStart);
            const cal = this._calendarState();
            if (cal.open && cal.month === monthStart) this._renderCalendarPanel();
            return entry;
        } catch (error) {
            console.warn('[Nutrition] Calendar month load failed:', error?.message);
            cache.calendarLoading.delete(monthStart);
            const cal = this._calendarState();
            if (cal.open && cal.month === monthStart) {
                cal.error = true;
                this._renderCalendarPanel();
            }
            return null;
        }
    },

    _renderCalendarPanel() {
        const host = this.app?.elements?.pageContent?.querySelector('#date-calendar-host');
        if (!host) return;
        const cal = this._calendarState();
        if (!cal.open) {
            host.innerHTML = '';
            return;
        }
        const cache = this._state.cache;
        const monthData = cache.calendarMonths?.get(cal.month) || null;
        const loading = Boolean(cache.calendarLoading?.has(cal.month));
        host.innerHTML = this.calendarPanelHtml(cal, monthData, loading);
        this._bindCalendarEvents(host);
        const trigger = this.app?.elements?.pageContent?.querySelector('#date-picker-trigger');
        trigger?.setAttribute('aria-expanded', 'true');
    },

    calendarPanelHtml(cal, monthData, loading) {
        const today = this.todayISO();
        const currentMonthStart = monthStartOf(today);
        const monthStart = parseISODate(cal.month);
        const year = monthStart.getUTCFullYear();
        const monthIndex = monthStart.getUTCMonth();
        const firstWeekday = (monthStart.getUTCDay() + 6) % 7; // Monday first
        const daysInMonth = new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
        const nextMonthStart = this.shiftMonth(cal.month, 1);
        const canGoNext = nextMonthStart <= currentMonthStart;
        const byDay = monthData?.byDay || {};
        const targets = monthData?.targets || this.resolveMealTargets();

        const cells = [];
        for (let i = 0; i < firstWeekday; i += 1) {
            cells.push('<span class="date-calendar__blank" aria-hidden="true"></span>');
        }
        for (let day = 1; day <= daysInMonth; day += 1) {
            const key = `${cal.month.slice(0, 7)}-${String(day).padStart(2, '0')}`;
            const bucket = byDay[key] || null;
            const isFuture = key > today;
            const isToday = key === today;
            const classes = ['date-calendar__day'];
            if (isToday) classes.push('is-today');
            if (isFuture) classes.push('is-future');

            if (cal.mode === 'day') {
                const selected = this._state.ui.selectedDate && this._state.ui.selectedDate <= today
                    ? this._state.ui.selectedDate
                    : today;
                if (key === selected) classes.push('is-selected');
            } else {
                const start = cal.draftStart;
                const end = cal.draftEnd;
                if (start && end && key >= start && key <= end) {
                    classes.push('is-in-range');
                    if (key === start) classes.push('is-range-start', 'is-range-edge');
                    if (key === end) classes.push('is-range-end', 'is-range-edge');
                } else if (start && !end && key === start) {
                    classes.push('is-range-start', 'is-range-edge', 'is-selected');
                }
            }

            const dayLabel = parseISODate(key).toLocaleDateString('ru-RU', {
                day: 'numeric',
                month: 'long',
            });
            const kcal = bucket && Number(bucket.meals_count) > 0
                ? `, ${Math.round(Number(bucket.calories) || 0)} ккал`
                : ', нет приёмов пищи';
            cells.push(`
                <button type="button" class="${classes.join(' ')}" data-calendar-day="${escapeHtml(key)}"
                        ${isFuture ? 'disabled' : ''} aria-label="${escapeHtml(dayLabel + kcal)}"
                        aria-pressed="${classes.includes('is-selected') ? 'true' : 'false'}">
                    <span class="date-calendar__day-num">${day}</span>
                    ${this.calendarRingHtml(bucket, targets)}
                </button>
            `);
        }

        let hint = '';
        if (cal.mode === 'range') {
            if (cal.draftStart && cal.draftEnd) {
                hint = `${this.formatRangeLabel(cal.draftStart, cal.draftEnd)} · ${daysBetween(cal.draftStart, cal.draftEnd)} дн.`;
            } else if (cal.draftStart) {
                hint = `Начало: ${this.formatDayMonthISO(cal.draftStart)} · выберите конец`;
            } else {
                hint = 'Выберите начало и конец периода';
            }
        }

        return `
            <div class="date-calendar__backdrop" data-calendar-action="close" aria-hidden="true"></div>
            <div class="date-calendar ${cal.mode === 'range' ? 'date-calendar--range' : ''}" role="dialog" aria-label="Выбор даты">
                <div class="date-calendar__head">
                    <button type="button" class="date-calendar__nav" data-calendar-action="prev-month" aria-label="Предыдущий месяц">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m15 18-6-6 6-6"/></svg>
                    </button>
                    <span class="date-calendar__month">${escapeHtml(monthTitle(cal.month))}</span>
                    <button type="button" class="date-calendar__nav" data-calendar-action="next-month" aria-label="Следующий месяц" ${canGoNext ? '' : 'disabled'}>
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>
                    </button>
                </div>
                ${hint ? `<p class="date-calendar__hint">${escapeHtml(hint)}</p>` : ''}
                <div class="date-calendar__weekdays" aria-hidden="true">
                    ${WEEKDAYS.map((day) => `<span>${day}</span>`).join('')}
                </div>
                <div class="date-calendar__grid ${loading ? 'is-loading' : ''}">
                    ${cells.join('')}
                </div>
                ${cal.error ? '<p class="date-calendar__error">Не удалось загрузить кольца за этот месяц</p>' : ''}
                ${cal.mode === 'range' ? `
                    <div class="date-calendar__footer">
                        <span class="date-calendar__legend">Кольца: белки · жиры · углеводы</span>
                        <div class="date-calendar__presets">
                            <button type="button" data-calendar-action="preset" data-days="7">7 дней</button>
                            <button type="button" data-calendar-action="preset" data-days="30">30 дней</button>
                        </div>
                    </div>
                ` : ''}
            </div>
        `;
    },

    calendarRingHtml(bucket, targets = {}) {
        const size = 28;
        const stroke = 4;
        const center = size / 2;
        const radius = (size - stroke) / 2 - 0.5;
        const sectorDeg = 120;
        const gapDeg = 20;
        const capDeg = ((stroke / 2) / radius) * (180 / Math.PI);
        const pathDeg = Math.max(2, sectorDeg - gapDeg - capDeg * 2);
        const rotation = 165;
        const macros = [
            {
                key: 'protein',
                value: Number(bucket?.protein_g) || 0,
                target: Number(targets?.target_protein ?? targets?.target_protein_g) || 0,
            },
            {
                key: 'fat',
                value: Number(bucket?.fat_g) || 0,
                target: Number(targets?.target_fat ?? targets?.target_fat_g) || 0,
            },
            {
                key: 'carbs',
                value: Number(bucket?.carbs_g) || 0,
                target: Number(targets?.target_carbs ?? targets?.target_carbs_g) || 0,
            },
        ];
        const point = (deg) => {
            const rad = (deg * Math.PI) / 180;
            return [center + radius * Math.cos(rad), center + radius * Math.sin(rad)];
        };
        const arc = (startDeg, sweepDeg) => {
            if (sweepDeg <= 0.05) return '';
            const [x1, y1] = point(startDeg);
            const [x2, y2] = point(startDeg + sweepDeg);
            return `M ${x1.toFixed(2)} ${y1.toFixed(2)} A ${radius.toFixed(2)} ${radius.toFixed(2)} 0 ${sweepDeg > 180 ? 1 : 0} 1 ${x2.toFixed(2)} ${y2.toFixed(2)}`;
        };
        const paths = macros.map((macro, index) => {
            const drawStart = rotation + index * sectorDeg + gapDeg / 2 + capDeg;
            const rawRatio = macro.target > 0 ? macro.value / macro.target : 0;
            const ratio = Math.max(0, Math.min(1, rawRatio));
            const progressDeg = ratio * pathDeg;
            const tone = macro.key === 'protein'
                ? (rawRatio >= 1 ? 'protein-goal' : 'protein')
                : (macro.key === 'fat'
                    ? (rawRatio > 1 ? 'danger' : 'fat')
                    : 'carbs');
            return `
                <path d="${arc(drawStart, pathDeg)}" class="date-calendar__ring-track" fill="none" stroke-width="${stroke}" stroke-linecap="round"/>
                ${progressDeg > 0.4 ? `<path d="${arc(drawStart, progressDeg)}" class="date-calendar__ring-pill date-calendar__ring-pill--${tone}" fill="none" stroke-width="${stroke}" stroke-linecap="round"/>` : ''}
            `;
        }).join('');
        return `<svg class="date-calendar__ring" viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" aria-hidden="true">${paths}</svg>`;
    },

    _bindCalendarEvents(host) {
        host.querySelectorAll('[data-calendar-action="close"]').forEach((el) => {
            el.onclick = () => this.closeCalendar();
        });
        host.querySelector('[data-calendar-action="prev-month"]')?.addEventListener('click', () => {
            this._shiftCalendarMonth(-1);
        });
        host.querySelector('[data-calendar-action="next-month"]')?.addEventListener('click', () => {
            this._shiftCalendarMonth(1);
        });
        host.querySelectorAll('[data-calendar-day]').forEach((btn) => {
            btn.addEventListener('click', () => {
                this._handleCalendarDay(btn.dataset.calendarDay);
            });
        });
        host.querySelectorAll('[data-calendar-action="preset"]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const days = Number(btn.dataset.days) || 7;
                const today = this.todayISO();
                this._applyCalendarRange({
                    start: this.shiftDate(today, -(days - 1)),
                    end: today,
                });
            });
        });
    },

    _shiftCalendarMonth(delta) {
        const cal = this._calendarState();
        const next = this.shiftMonth(cal.month, delta);
        const currentMonthStart = monthStartOf(this.todayISO());
        if (delta > 0 && next > currentMonthStart) return;
        cal.month = next;
        cal.error = false;
        this._renderCalendarPanel();
        this._loadCalendarMonth(next);
    },

    async _handleCalendarDay(dateISO) {
        if (!dateISO || dateISO > this.todayISO()) return;
        const cal = this._calendarState();
        const ui = this._state.ui;

        if (cal.mode === 'day') {
            const previousDate = ui.selectedDate;
            ui.selectedPeriod = 'day';
            ui.selectedDate = dateISO;
            ui.motion = previousDate === dateISO
                ? 'period'
                : (previousDate && dateISO < previousDate ? 'prev' : 'next');
            this.closeCalendar();
            await this.render(this.app.elements.pageContent, this.app);
            return;
        }

        if (!cal.draftStart || cal.draftEnd) {
            cal.draftStart = dateISO;
            cal.draftEnd = null;
            this._renderCalendarPanel();
            return;
        }

        let start = cal.draftStart;
        let end = dateISO;
        if (end < start) [start, end] = [end, start];
        const today = this.todayISO();
        if (end > today) end = today;
        if (start > end) start = end;
        if (daysBetween(start, end) > MAX_RANGE_DAYS) {
            start = this.shiftDate(end, -(MAX_RANGE_DAYS - 1));
            this.app?.showToast?.('Максимальный период — 366 дней', 'info');
        }
        await this._applyCalendarRange({ start, end });
    },

    async _applyCalendarRange(range) {
        const ui = this._state.ui;
        const period = ui.selectedPeriod === 'day' ? 'custom' : ui.selectedPeriod;
        this.setRangeForPeriod(period, range);
        ui.selectedDate = range.end;
        ui.motion = 'period';
        this.closeCalendar();
        await this.render(this.app.elements.pageContent, this.app);
    },
};
