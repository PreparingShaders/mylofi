import test from 'node:test';
import assert from 'node:assert/strict';

import { dateMethods } from '../../static/js/nutrition/dates.js';
import { calendarMethods } from '../../static/js/nutrition/calendar.js';

const TARGETS = {
    target_calories: 3000,
    target_protein: 150,
    target_fat: 80,
    target_carbs: 350,
};

function makeCtx(overrides = {}) {
    const ctx = Object.assign(
        {},
        dateMethods,
        calendarMethods,
        {
            todayISO: () => '2026-12-24',
            resolveMealTargets: () => TARGETS,
            app: { elements: { pageContent: null }, state: { tokens: {} }, showToast: () => {} },
            _state: {
                ui: {
                    selectedDate: '2026-12-24',
                    selectedPeriod: 'day',
                    customRange: { start: null, end: null },
                    ranges: { week: null, month: null },
                    calendar: null,
                },
                cache: {},
            },
        },
        overrides,
    );
    return ctx;
}

test('week and month default to flexible rolling windows ending on the anchor day', () => {
    const ctx = makeCtx();
    ctx._state.ui.selectedPeriod = 'week';
    assert.deepEqual(ctx.periodRange(), { start: '2026-12-18', end: '2026-12-24' });

    ctx._state.ui.selectedPeriod = 'month';
    assert.deepEqual(ctx.periodRange(), { start: '2026-11-25', end: '2026-12-24' });

    ctx._state.ui.selectedPeriod = 'custom';
    assert.deepEqual(ctx.periodRange(), { start: '2026-12-18', end: '2026-12-24' });
});

test('ranges are clamped to today and to the 366-day backend limit', () => {
    const ctx = makeCtx();
    ctx._state.ui.ranges.week = { start: '2026-12-10', end: '2026-12-30' };
    ctx._state.ui.selectedPeriod = 'week';
    assert.deepEqual(ctx.periodRange(), { start: '2026-12-10', end: '2026-12-24' });

    ctx._state.ui.ranges.month = { start: '2024-01-01', end: '2026-12-24' };
    ctx._state.ui.selectedPeriod = 'month';
    const range = ctx.periodRange();
    assert.equal(ctx.rangeDays(range.start, range.end), 366);
    assert.equal(range.end, '2026-12-24');
});

test('shiftRange moves a range by its own length and stops at today', () => {
    const ctx = makeCtx();
    const latest = { start: '2026-12-18', end: '2026-12-24' };
    assert.equal(ctx.shiftRange(latest, 1), null);
    assert.deepEqual(ctx.shiftRange(latest, -1), { start: '2026-12-11', end: '2026-12-17' });

    const earlier = { start: '2026-12-10', end: '2026-12-16' };
    assert.deepEqual(ctx.shiftRange(earlier, 1), { start: '2026-12-17', end: '2026-12-23' });
});

test('calendar ring renders three macro arcs and uses state-aware tones', () => {
    const ctx = makeCtx();
    const bucket = {
        protein_g: 75, // 50% of 150 -> neutral protein
        fat_g: 100,    // over 80 -> danger tone
        carbs_g: 175,  // 50% of 350
        meals_count: 2,
    };
    const html = ctx.calendarRingHtml(bucket, TARGETS);

    assert.equal((html.match(/date-calendar__ring-track/g) || []).length, 3);
    assert.match(html, /date-calendar__ring-pill--protein"/);
    assert.match(html, /date-calendar__ring-pill--danger"/);
    assert.match(html, /date-calendar__ring-pill--carbs"/);
    assert.doesNotMatch(html, /NaN/);

    const empty = ctx.calendarRingHtml(null, TARGETS);
    assert.equal((empty.match(/date-calendar__ring-track/g) || []).length, 3);
    assert.doesNotMatch(empty, /date-calendar__ring-pill/);
});

test('day-mode calendar marks selected and today, disables future days, and has no digits in rings', () => {
    const ctx = makeCtx();
    const cal = {
        open: true,
        mode: 'day',
        month: '2026-12-01',
        draftStart: null,
        draftEnd: null,
        error: false,
    };
    const monthData = {
        byDay: {
            '2026-12-24': { protein_g: 60, fat_g: 40, carbs_g: 100, calories: 1000, meals_count: 2 },
        },
        targets: TARGETS,
    };
    const html = ctx.calendarPanelHtml(cal, monthData, false);

    assert.match(html, /Декабрь 2026/);
    assert.equal((html.match(/data-calendar-day="/g) || []).length, 31);
    const selected = html.match(/<button[^>]*is-selected[^>]*data-calendar-day="2026-12-24"/);
    assert.ok(selected, 'today/selected day should be highlighted');
    assert.match(html, /data-calendar-day="2026-12-25"[\s\S]*?disabled/);
    assert.doesNotMatch(html, /date-calendar__ring-pill[^>]*>[^<]*\d/);
});

test('range-mode calendar highlights the chosen interval and offers quick presets', () => {
    const ctx = makeCtx();
    ctx._state.ui.selectedPeriod = 'month';
    const cal = {
        open: true,
        mode: 'range',
        month: '2026-12-01',
        draftStart: '2026-12-18',
        draftEnd: '2026-12-24',
        error: false,
    };
    const html = ctx.calendarPanelHtml(cal, { byDay: {}, targets: TARGETS }, false);

    const dayButton = (key) => html.match(
        new RegExp(`<button[^>]*data-calendar-day="${key}"[^>]*>`),
    )?.[0] || '';

    assert.match(html, /18 дек\. — 24 дек\. · 7 дн\./);
    assert.match(dayButton('2026-12-18'), /is-range-start/);
    assert.match(dayButton('2026-12-24'), /is-range-end/);
    assert.match(dayButton('2026-12-20'), /is-in-range/);
    assert.match(html, /data-days="7"/);
    assert.match(html, /data-days="30"/);
});

test('handleCalendarDay selects a day in day mode and a range in range mode', async () => {
    const renders = [];
    const ctx = makeCtx({
        render: async () => { renders.push('render'); },
        app: {
            elements: { pageContent: {} },
            state: { tokens: {} },
            showToast: () => {},
        },
    });
    ctx.closeCalendar = () => { ctx._state.ui.calendar.open = false; };

    ctx._state.ui.calendar = {
        open: true,
        mode: 'day',
        month: '2026-12-01',
        draftStart: null,
        draftEnd: null,
        error: false,
    };
    await ctx._handleCalendarDay('2026-12-20');
    assert.equal(ctx._state.ui.selectedDate, '2026-12-20');
    assert.equal(ctx._state.ui.selectedPeriod, 'day');
    assert.equal(renders.length, 1);

    ctx._state.ui.selectedPeriod = 'month';
    ctx._state.ui.calendar = {
        open: true,
        mode: 'range',
        month: '2026-12-01',
        draftStart: '2026-12-18',
        draftEnd: '2026-12-24',
        error: false,
    };
    ctx._renderCalendarPanel = () => {};
    await ctx._handleCalendarDay('2026-12-10');
    assert.equal(ctx._state.ui.calendar.draftStart, '2026-12-10');
    assert.equal(ctx._state.ui.calendar.draftEnd, null);
    await ctx._handleCalendarDay('2026-12-20');
    assert.deepEqual(ctx._state.ui.ranges.month, { start: '2026-12-10', end: '2026-12-20' });
    assert.equal(ctx._state.ui.selectedPeriod, 'month');
    assert.equal(renders.length, 2);
});
