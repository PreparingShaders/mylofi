import test from 'node:test';
import assert from 'node:assert/strict';

import { dateMethods } from '../../static/js/nutrition/dates.js';

function makeContext() {
    const calls = [];
    return Object.assign({}, dateMethods, {
        calls,
        app: { elements: { pageContent: {} } },
        _state: {
            ui: {
                selectedDate: '2026-12-25',
                selectedPeriod: 'day',
                ranges: { week: null, month: null },
                customRange: { start: null, end: null },
                motion: null,
            },
        },
        todayISO() {
            return '2026-12-26';
        },
        openCalendar() {
            this.calendarOpened = true;
        },
        async render() {
            calls.push({
                date: this._state.ui.selectedDate,
                period: this._state.ui.selectedPeriod,
                motion: this._state.ui.motion,
            });
        },
    });
}

test('stepping the day sets the travel direction for the page entrance', async () => {
    const ctx = makeContext();
    await ctx.stepPeriod(-1);
    await ctx.stepPeriod(1);

    assert.deepEqual(ctx.calls.map((call) => [call.date, call.motion]), [
        ['2026-12-24', 'prev'],
        ['2026-12-25', 'next'],
    ]);
});

test('switching the period sets the period motion cue', async () => {
    const ctx = makeContext();
    await ctx.setPeriod('week');

    assert.equal(ctx.calls[0].period, 'week');
    assert.equal(ctx.calls[0].motion, 'period');
    assert.equal(ctx.calendarOpened, true);
});
