import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.window = globalThis;
globalThis.localStorage = { getItem() { return null; }, setItem() {}, removeItem() {} };
globalThis.document = { addEventListener() {}, visibilityState: 'visible', querySelector() { return null; } };
globalThis.location = { origin: 'http://localhost:8000', href: 'http://localhost:8000/' };

const { habitsMethods } = await import('../../static/js/nutrition/habits.js');
const { renderMethods } = await import('../../static/js/nutrition/render.js');

function makeNutrition(cache = {}) {
    return { ...habitsMethods, _state: { cache } };
}

test('carousel order in the analysis section: synergy -> habits -> add-meal + daily recap -> meals', () => {
    const nutrition = {
        ...renderMethods,
        ...habitsMethods,
        _state: {
            ui: { selectedPeriod: 'day' },
            cache: { habits: { enabled: true, habits: [], active_insight: null, completeness_week: { partial_days: 0 } } },
        },
    };
    const html = nutrition.renderCarouselHtml.call(nutrition, {
        pendingSorted: [],
        synergySlot: '<div class="ai-synergy-stack-slot"></div>',
        actionStackSlot: '<div class="meal-action-stack-slot"></div>',
        sortedMeals: [],
        cardOptions: {},
        totalMeals: 0,
    });
    const synergy = html.indexOf('ai-synergy-stack-slot');
    const habits = html.indexOf('nut-habits-slot');
    const actionStack = html.indexOf('meal-action-stack-slot');
    const empty = html.indexOf('meal-empty-slot');
    assert.ok(synergy >= 0 && habits >= 0 && actionStack >= 0);
    assert.ok(synergy < habits, 'habits must follow the AI synergy slide');
    assert.ok(habits < actionStack, 'habits must sit to the left of add-meal + daily recap');
    assert.ok(actionStack < empty, 'the empty state belongs to the meals section');
});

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
                swap_text: 'Можно попробовать похожий вариант.',
            },
            completeness_week: { partial_days: 5 },
        },
    });
    const html = nutrition.buildHabitsSlot.call(nutrition);
    assert.match(html, /^<div class="nut-habits-slot snap-center shrink-0">/);
    assert.match(html, /class="nut-habits glass rounded-3xl"/);
    assert.match(html, /Привычки/);
    assert.doesNotMatch(html, /Наблюдение/);
    assert.doesNotMatch(html, /nut-habits__eyebrow/);
    assert.doesNotMatch(html, /<b>с колбасой<\/b>/); // model text is escaped
    assert.match(html, /&lt;b&gt;с колбасой&lt;\/b&gt;/);
    assert.match(html, /Можно попробовать похожий вариант\./);
    assert.match(html, /data-habit-reaction="acted"[^>]*>Полезно</);
    assert.match(html, /data-habit-reaction="dismissed"[^>]*>Не полезно</);
    assert.doesNotMatch(html, /data-habit-reaction="snoozed"/);
    assert.doesNotMatch(html, />Попробовать</);
    assert.match(html, /Творог — Жирность: 5%/);
    assert.match(html, /Твои частые продукты/);
    assert.doesNotMatch(html, /помню/i);
    assert.doesNotMatch(html, /data-action="clear-habits"|Очистить/);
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
    assert.doesNotMatch(html, /data-action="clear-habits"|Очистить/);
});

test('habits slide stays visible as a stub when the feature is on but has no advice yet', () => {
    const nutrition = makeNutrition({
        habits: { enabled: true, habits: [], active_insight: null, completeness_week: { partial_days: 0 } },
    });
    const html = nutrition.buildHabitsSlot.call(nutrition);
    assert.match(html, /nut-habits-slot/);
    assert.match(html, /data-habit-state="empty"/);
    assert.match(html, /nut-habits__stub-icon/);
    assert.match(html, /nut-habits__stub-title">Пока без совета</);
    assert.match(html, /Записывай завтрак, обед и ужин/);
    assert.match(html, /data-action="add-meal-from-habits"/);
    assert.match(html, />Записать приём пищи</);
    assert.match(html, /nut-habits__title">Привычки</);
    assert.doesNotMatch(html, /data-habit-reaction/);
    assert.doesNotMatch(html, /nut-habits__clear/);
});

test('habits stub shows a loading hint while the advice is being prepared', () => {
    const nutrition = makeNutrition({
        habits: {
            enabled: true,
            habits: [],
            active_insight: null,
            refresh_scheduled: true,
            completeness_week: { partial_days: 0 },
        },
    });
    const html = nutrition.buildHabitsSlot.call(nutrition);
    assert.match(html, /nut-habits__stub nut-habits__stub--loading/);
    assert.match(html, /nut-habits__stub-title">Подбираем совет</);
    assert.match(html, /Изучаем дневник/);
    assert.doesNotMatch(html, /Подбираем следующий совет/);
    assert.doesNotMatch(html, /data-action="add-meal-from-habits"/);
    assert.doesNotMatch(html, /data-habits-next/);
});

test('habits slide is absent when the payload is missing or the feature is off', () => {
    for (const data of [
        null,
        undefined,
        { enabled: false, habits: [], active_insight: null },
    ]) {
        const nutrition = makeNutrition({ habits: data });
        assert.equal(nutrition.buildHabitsSlot.call(nutrition), '');
    }
});

test('after a reaction the card keeps the last advice, the chosen answer and the next date', () => {
    const nextDate = new Date();
    nextDate.setDate(nextDate.getDate() + 3);
    const iso = `${nextDate.getFullYear()}-${String(nextDate.getMonth() + 1).padStart(2, '0')}-${String(nextDate.getDate()).padStart(2, '0')}`;
    const nutrition = makeNutrition({
        habits: {
            enabled: true,
            habits: [],
            active_insight: null,
            last_insight: {
                id: 12,
                kind: 'corrective',
                status: 'dismissed',
                text: 'Поздние перекусы были 5 раз за две недели.',
                swap_text: 'Как вариант — перенести ужин на более раннее время.',
            },
            next_insight_at: iso,
            refresh_scheduled: false,
            completeness_week: { partial_days: 0 },
        },
    });
    const html = nutrition.buildHabitsSlot.call(nutrition);
    assert.match(html, /data-habit-state="past"/);
    assert.doesNotMatch(html, /Последний совет/);
    assert.doesNotMatch(html, /nut-habits__eyebrow/);
    assert.match(html, /Поздние перекусы были 5 раз/);
    assert.match(html, /Ты отметил: «Не полезно»/);
    assert.match(html, /data-habits-next/);
    assert.match(html, /Следующий совет — не раньше/);
    assert.doesNotMatch(html, /data-habit-reaction/);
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
    assert.doesNotMatch(html, /Твоя привычка|Наблюдение|Последний совет/);
    assert.match(html, /nut-habits__insight--positive/);
    assert.match(html, />Полезно</);
    assert.match(html, />Не полезно</);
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
