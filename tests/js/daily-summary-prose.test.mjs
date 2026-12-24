import test from 'node:test';
import assert from 'node:assert/strict';

import { buildSummaryProseSegments, metricTone } from '../../static/js/nutrition/summary-prose.js';
import { mealComponents } from '../../static/js/components/meals.js';

const TARGETS = {
    target_calories: 3003,
    target_protein: 155,
    target_fat: 83,
    target_carbs: 409,
    target_fiber_g: 42,
    target_sugar_g: 75,
    target_sodium_mg: 2000,
};

const TEXT = (
    'За 23 декабря ты набрал всего 580 ккал из 3003 ккал, что превращает попытку набора массы '
    + 'в аскетичный эксперимент. Ты съел 65 г белка из 155 г, провалив план на 90 г, и получил '
    + '14 г клетчатки из 42 г. Твой единственный приём пищи в 19:52 состоял из куриного филе '
    + 'с фасолью. Остальные показатели: углеводы 62 г/409 г, жиры 8 г/83 г и натрий '
    + '850 мг/2000 мг. Судя по статистике за последние 30 дней.'
);

function token(segments, value, unit) {
    return segments.find((s) => s.type === 'number' && s.text.replace(/\s+/g, ' ').trim() === `${value} ${unit}`);
}

test('metric tones keep only achievements green and real problems red', () => {
    assert.equal(metricTone('protein', 65, 155), 'bad');
    assert.equal(metricTone('protein', 120, 155), 'neutral');
    assert.equal(metricTone('protein', 162, 155), 'good');
    assert.equal(metricTone('fat', 100, 83), 'bad');
    assert.equal(metricTone('fat', 60, 83), 'neutral');
    assert.equal(metricTone('fiber', 14, 42), 'bad');
    assert.equal(metricTone('fiber', 30, 42), 'neutral');
    assert.equal(metricTone('fiber', 40, 42), 'good');
    assert.equal(metricTone('calories', 580, 3003), 'bad');
    assert.equal(metricTone('calories', 2820, 3003), 'neutral');
    assert.equal(metricTone('calories', 3220, 3003), 'bad');
    assert.equal(metricTone('sugar', 44, 75), 'neutral');
    assert.equal(metricTone('sugar', 309, 75), 'bad');
    assert.equal(metricTone('sodium', 850, 2000), 'neutral');
    assert.equal(metricTone('carbs', 62, 409), 'neutral');
});

test('narrative metrics are classified, targets muted, dates and times left plain', () => {
    const segments = buildSummaryProseSegments(TEXT, { targets: TARGETS });

    assert.equal(token(segments, 580, 'ккал')?.tone, 'bad');
    assert.equal(token(segments, 3003, 'ккал')?.tone, 'target');

    assert.equal(token(segments, 65, 'г')?.metric, 'protein');
    assert.equal(token(segments, 65, 'г')?.tone, 'bad');
    assert.equal(token(segments, 155, 'г')?.tone, 'target');

    const fiber = segments.filter((s) => s.type === 'number' && s.metric === 'fiber');
    assert.equal(fiber[0]?.value, 14);
    assert.equal(fiber[0]?.tone, 'bad');
    assert.equal(fiber[1]?.value, 42);
    assert.equal(fiber[1]?.tone, 'target');

    const carbs = segments.filter((s) => s.type === 'number' && s.metric === 'carbs');
    assert.equal(carbs[0]?.value, 62);
    assert.equal(carbs[0]?.tone, 'neutral');
    assert.equal(carbs[1]?.value, 409);
    assert.equal(carbs[1]?.tone, 'target');

    const fats = segments.filter((s) => s.type === 'number' && s.metric === 'fat');
    assert.equal(fats[0]?.value, 8);
    assert.equal(fats[0]?.tone, 'neutral');
    assert.equal(fats[1]?.value, 83);
    assert.equal(fats[1]?.tone, 'target');

    const sodium = segments.filter((s) => s.type === 'number' && s.metric === 'sodium');
    assert.equal(sodium[0]?.value, 850);
    assert.equal(sodium[0]?.tone, 'neutral');
    assert.equal(sodium[1]?.value, 2000);
    assert.equal(sodium[1]?.tone, 'target');

    // Shortfall delta ("провалив план на 90 г") stays neutral lavender.
    const delta = token(segments, 90, 'г');
    assert.equal(delta?.tone, 'neutral');

    // Date (23), time (19:52) and day count (30) are not wrapped as metrics.
    const numbers = segments.filter((s) => s.type === 'number');
    assert.equal(numbers.some((s) => s.text.trim() === '23'), false);
    assert.equal(numbers.some((s) => s.text.includes('19')), false);
    assert.equal(numbers.some((s) => s.text.trim() === '30'), false);
});

test('daily summary prose renders semantic colour classes in HTML', () => {
    const html = mealComponents.dailySummaryProse(TEXT, { targets: TARGETS });

    assert.match(html, /daily-summary__num--bad">580 ккал</);
    assert.match(html, /daily-summary__num--target">3003 ккал</);
    assert.match(html, /daily-summary__num--bad">65 г</);
    assert.match(html, /daily-summary__num--neutral">850 мг</);
    assert.match(html, /За 23 декабря/);
    assert.match(html, /19:52/);
    assert.doesNotMatch(html, /daily-summary__num[^>]*>23</);
});

test('missing targets fall back to calories-derived limits and still colour figures', () => {
    const segments = buildSummaryProseSegments(
        'Ты набрал 500 ккал из 2000 ккал, белка 80 г из 150 г, жиры 30 г из 70 г.',
        { targets: { target_calories: 2000, target_protein: 150, target_fat: 70 } },
    );

    assert.equal(token(segments, 500, 'ккал')?.tone, 'bad');
    assert.equal(token(segments, 80, 'г')?.tone, 'bad');
    assert.equal(token(segments, 30, 'г')?.tone, 'neutral');
});
