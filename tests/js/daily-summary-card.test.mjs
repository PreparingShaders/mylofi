import test from 'node:test';
import assert from 'node:assert/strict';

import { mealComponents } from '../../static/js/components/meals.js';

const TARGETS = {
    target_calories: 3003,
    target_protein: 155,
    target_fat: 83,
    target_carbs: 409,
    target_fiber_g: 25,
    target_sugar_g: 50,
    target_sodium_mg: 2000,
};

const TOTALS = {
    meals_count: 1,
    calories: 580,
    protein_g: 65,
    fat_g: 8,
    carbs_g: 62,
    fiber_g: 12,
    sugar_g: 18,
    sodium_mg: 1400,
};

const NARRATIVE = [
    'За 23 декабря ты набрал 580 ккал из 3003 — это глубокий дефицит.',
    'Белка 65 г из 155 г, и это хороший вклад в мышцы, но норму закрыть не удалось.',
    'Клетчатки 12 из 25 г, сахара 18 из 50 г и натрия 1400 из 2000 мг — здесь день неплох.',
    'В обед ты съел пиццу, и, вероятно, именно один приём пищи помешал закрыть план.',
    'Жиры и углеводы остались в пределах нормы.',
    'На завтра добавь полноценный завтрак сразу после пробуждения.',
].join(' ');

function payload(overrides = {}) {
    return {
        available: true,
        summary_text: NARRATIVE,
        overall_score: 2.5,
        strengths: ['Достаточно белка в приёме пищи'],
        attention: ['Критический недобор калорий', 'Нет режима: один приём пищи'],
        risks: ['Критический недобор калорий', 'Мало клетчатки'],
        next_step: 'Добавь полноценный завтрак сразу после пробуждения',
        totals: TOTALS,
        ...overrides,
    };
}

test('daily recap renders the reference layout: rings, checklist, plan and folded narrative', () => {
    const html = mealComponents.dailySummaryCard(payload(), {
        dateLabel: '23 дек.',
        targets: TARGETS,
    });

    // Day status computed from totals vs targets.
    assert.match(html, /Глубокий дефицит/);
    assert.match(html, /осталось 2\s?423 ккал/);

    // Four metric rings, no separate fibre/sugar/sodium strip.
    assert.equal((html.match(/class="daily-summary__ring /g) || []).length, 4);
    assert.match(html, /daily-summary__ring--calories/);
    assert.match(html, /daily-summary__ring--protein/);
    assert.match(html, /daily-summary__ring--fat/);
    assert.match(html, /daily-summary__ring--carbs/);
    assert.match(html, />580</);
    assert.match(html, />65<span class="daily-summary__ring-unit"> г<\/span></);
    assert.doesNotMatch(html, /Клетчатка:/);

    // Flat checklist: good first, then attention, then risk; duplicate removed.
    assert.equal((html.match(/class="daily-summary__check /g) || []).length, 4);
    assert.match(html, /daily-summary__check--good[\s\S]*Достаточно белка/);
    assert.match(html, /daily-summary__check--warn[\s\S]*Критический недобор калорий/);
    assert.match(html, /daily-summary__check--risk[\s\S]*Мало клетчатки/);
    assert.equal((html.match(/Критический недобор калорий/g) || []).length, 1);

    // Plan for tomorrow and one folded detailed narrative.
    assert.match(html, /План на завтра/);
    assert.match(html, /Добавь полноценный завтрак сразу после пробуждения/);
    assert.match(html, /<details class="daily-summary__details">/);
    assert.match(html, /Подробный разбор от ИИ/);
    assert.doesNotMatch(html, /<details class="daily-summary__details" open>/);
    assert.match(html, /декабря ты набрал/);
});

test('daily recap marks over-limit days and shows the worst overrun', () => {
    const html = mealComponents.dailySummaryCard(
        payload({
            totals: { ...TOTALS, calories: 2800, fat_g: 100 },
        }),
        { dateLabel: '23 дек.', targets: TARGETS },
    );

    assert.match(html, /Выше нормы/);
    assert.match(html, /жиры 100 из 83 г/);
});

test('old prose-only recap keeps the previous open layout', () => {
    const html = mealComponents.dailySummaryCard(
        {
            available: true,
            summary_text: NARRATIVE,
            overall_score: 7.5,
            totals: TOTALS,
        },
        { dateLabel: '23 дек.', targets: TARGETS },
    );

    assert.doesNotMatch(html, /daily-summary__rings/);
    assert.doesNotMatch(html, /daily-summary__checklist/);
    assert.doesNotMatch(html, /<details class="daily-summary__details">/);
    assert.match(html, /<p class="daily-summary__text">/);
    assert.match(html, /декабря ты набрал/);
});

test('daily recap renders the empty state with the reason', () => {
    const html = mealComponents.dailySummaryCard(
        { available: false, reason: 'Итог дня появится завтра' },
        { dateLabel: '23 дек.', allowGenerate: true, generateLabel: 'Сформировать итог за вчера' },
    );

    assert.match(html, /daily-summary--empty/);
    assert.match(html, /Итог дня появится завтра/);
    assert.match(html, /Сформировать итог за вчера/);
});

test('generating state shows no generate button while the recap is being built', () => {
    const html = mealComponents.dailySummaryCard(
        {
            available: false,
            generating: true,
            reason: 'Формируем итог дня...',
            date: '2026-12-23',
        },
        { dateLabel: '23 дек.', allowGenerate: true, generateLabel: 'Сформировать итог за вчера' },
    );

    assert.match(html, /Формируем итог дня/);
    assert.doesNotMatch(html, /Сформировать итог за вчера/);
    assert.doesNotMatch(html, /data-action="generate-daily-summary"/);
});

test('daily summary ring handles missing targets without NaN', () => {
    const html = mealComponents.dailySummaryRings(TOTALS, {
        target_calories: 2000,
        target_protein: 150,
    });

    assert.doesNotMatch(html, /NaN/);
    assert.equal((html.match(/daily-summary__ring-target/g) || []).length, 2);
});
