import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.window = globalThis;
globalThis.localStorage = { getItem() { return null; }, setItem() {}, removeItem() {} };
globalThis.document = { addEventListener() {}, visibilityState: 'visible', querySelector() { return null; } };
globalThis.location = { origin: 'http://localhost:8000', href: 'http://localhost:8000/' };

const { habitsMethods } = await import('../../static/js/nutrition/habits.js');

function makeNutrition(cache = {}) {
    return { ...habitsMethods, _state: { cache } };
}

test('habits slide is built for the carousel with title, insight, profile and week note', () => {
    const nutrition = makeNutrition({
        habits: {
            enabled: true,
            habits: [
                { dish_key: 'творог', display_name: 'Творог', seen_count: 3, attributes: [{ label: 'Жирность: 5%' }] },
            ],
            active_insight: {
                id: 7,
                kind: 'corrective',
                text: 'Бутерброд <b>с колбасой</b> был 6 раз.',
                swap_text: 'Хочешь, заменим?',
            },
            completeness_week: { partial_days: 5 },
        },
    });
    const html = nutrition.buildHabitsSlot.call(nutrition);
    assert.match(html, /^<div class="nut-habits-slot snap-center shrink-0">/);
    assert.match(html, /class="nut-habits glass rounded-3xl"/);
    assert.match(html, /Привычки/);
    assert.match(html, /Наблюдение/);
    assert.doesNotMatch(html, /<b>с колбасой<\/b>/); // model text is escaped
    assert.match(html, /&lt;b&gt;с колбасой&lt;\/b&gt;/);
    assert.match(html, /Хочешь, заменим\?/);
    assert.match(html, /data-habit-reaction="acted"/);
    assert.match(html, /data-habit-reaction="snoozed"/);
    assert.match(html, /data-habit-reaction="dismissed"/);
    assert.match(html, /Творог — Жирность: 5%/);
    assert.match(html, /Твои частые продукты/);
    assert.doesNotMatch(html, /помню/i);
    assert.match(html, /data-action="clear-habits"/);
    assert.match(html, /5 дней без полной записи/);
});

test('habits slide shows a compact note-only card when only completeness is available', () => {
    const nutrition = makeNutrition({
        habits: { enabled: true, habits: [], active_insight: null, completeness_week: { partial_days: 2 } },
    });
    const html = nutrition.buildHabitsSlot.call(nutrition);
    assert.match(html, /nut-habits-slot/);
    assert.match(html, /2 дня без полной записи/);
    assert.doesNotMatch(html, /data-habit-reaction/);
    assert.doesNotMatch(html, /data-action="clear-habits"/);
});

test('habits slide is absent when there is nothing to show or the feature is off', () => {
    for (const data of [
        null,
        undefined,
        { enabled: false, habits: [], active_insight: null },
        { enabled: true, habits: [], active_insight: null, completeness_week: { partial_days: 0 } },
    ]) {
        const nutrition = makeNutrition({ habits: data });
        assert.equal(nutrition.buildHabitsSlot.call(nutrition), '');
    }
});

test('positive insight uses praise wording and no corrective-only labels', () => {
    const nutrition = makeNutrition({
        habits: {
            enabled: true,
            habits: [],
            active_insight: { id: 9, kind: 'positive', text: 'Отличная привычка: курица с гречкой.', swap_text: null },
            completeness_week: { partial_days: 0 },
        },
    });
    const html = nutrition.buildHabitsSlot.call(nutrition);
    assert.match(html, /Твоя привычка/);
    assert.match(html, /nut-habits__insight--positive/);
    assert.match(html, /Спасибо!/);
    assert.doesNotMatch(html, /Наблюдение/);
});

test('day completeness chip shows the gentle actions only for suspected_partial days', () => {
    const nutrition = makeNutrition();
    const suspected = nutrition.renderDayCompletenessChip({
        status: 'suspected_partial',
        hint: 'Похоже, записано не всё.',
    });
    assert.match(suspected, /Похоже, записано не всё\./);
    assert.match(suspected, /data-action="completeness-add"/);
    assert.match(suspected, /data-status="complete_confirmed"/);
    assert.match(suspected, /data-status="partial_confirmed"/);

    const partial = nutrition.renderDayCompletenessChip({ status: 'partial_confirmed' });
    assert.match(partial, /День отмечен как неполный/);
    assert.doesNotMatch(partial, /data-action="completeness-mark"/);

    assert.equal(nutrition.renderDayCompletenessChip({ status: 'complete' }), '');
    assert.equal(nutrition.renderDayCompletenessChip({ status: 'complete_confirmed' }), '');
    assert.equal(nutrition.renderDayCompletenessChip(null), '');
});
