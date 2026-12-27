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

const BAD_TARGETS = {
    target_calories: 3299,
    target_protein: 152,
    target_fat: 92,
    target_carbs: 466,
    target_fiber_g: 46,
    target_sugar_g: 82,
    target_sodium_mg: 2000,
};

const BAD_TOTALS = {
    meals_count: 8,
    calories: 7250,
    protein_g: 369,
    fat_g: 389,
    carbs_g: 558,
    fiber_g: 45,
    sugar_g: 86,
    sodium_mg: 8890,
};

const GOOD_TARGETS = {
    target_calories: 2300,
    target_protein: 150,
    target_fat: 80,
    target_carbs: 260,
    target_fiber_g: 30,
    target_sugar_g: 50,
    target_sodium_mg: 2000,
};

const GOOD_TOTALS = {
    meals_count: 4,
    calories: 2050,
    protein_g: 138,
    fat_g: 72,
    carbs_g: 215,
    fiber_g: 29,
    sugar_g: 38,
    sodium_mg: 1850,
};

const SHORT_SUMMARY = 'День разогнали ночные перекусы на 2 150 ккал: котлета по-киевски и бутерброды легли поверх плотного ужина. '
    + 'Белок и клетчатка в порядке, а жиры с солью подвели.';

function payload(overrides = {}) {
    return {
        available: true,
        summary_text: SHORT_SUMMARY,
        overall_score: 3.0,
        next_step: 'Вернись к 3 приёмам пищи и убери ночные перекусы',
        totals: TOTALS,
        ...overrides,
    };
}

test('daily recap opens as a short verdict, one advice and a highlighted "Подробнее" button', () => {
    const html = mealComponents.dailySummaryCard(payload(), {
        dateLabel: '23 дек.',
        targets: TARGETS,
    });

    // Short status line instead of the old worst-metric row.
    assert.match(html, /daily-summary__status daily-summary__status--warn/);
    assert.match(html, /Недобор/);
    assert.match(html, /3 из 7 показателей/);

    // The summary is visible without expanding anything.
    assert.match(html, /<p class="daily-summary__summary">/);
    assert.match(html, /День разогнали ночные перекусы/);
    assert.match(html, /daily-summary__num[^>]*>2 150 ккал</);

    // One advice block.
    assert.match(html, /Совет на завтра/);
    assert.match(html, /Вернись к 3 приёмам пищи и убери ночные перекусы/);
    assert.match(html, /daily-summary__next daily-summary__next--warn/);

    // The old infographic is gone; metrics sit behind the highlighted button.
    assert.doesNotMatch(html, /daily-summary__ring|daily-summary__checklist|daily-summary__check /);
    assert.match(html, /<details class="daily-summary__more">/);
    assert.doesNotMatch(html, /<details class="daily-summary__more" open>/);
    assert.match(html, /daily-summary__more-btn/);
    assert.match(html, /daily-summary__more-more">Подробнее</);
    assert.match(html, /daily-summary__more-less">Свернуть</);
    assert.match(html, /daily-summary__more-chevron/);
});

test('expanded metrics cover all seven indicators with values, targets and deltas', () => {
    const html = mealComponents.dailySummaryCard(payload(), {
        dateLabel: '23 дек.',
        targets: TARGETS,
    });

    assert.equal((html.match(/class="daily-summary__metric /g) || []).length, 7);
    for (const key of ['calories', 'protein', 'fat', 'carbs', 'fiber', 'sugar', 'sodium']) {
        assert.match(html, new RegExp(`daily-summary__metric--${key}`));
    }

    assert.match(html, /<b>580<\/b> <span>из 3[\s\u00A0\u202F]003<\/span>/);
    assert.match(html, /<b>65 г<\/b> <span>из 155 г<\/span>/);
    assert.match(html, /<b>8 г<\/b> <span>из 83 г<\/span>/);
    assert.match(html, /<b>62 г<\/b> <span>из 409 г<\/span>/);
    assert.match(html, /<b>12 г<\/b> <span>из 25 г<\/span>/);
    assert.match(html, /<b>18 г<\/b> <span>из 50 г<\/span>/);
    assert.match(html, /<b>1[\s\u00A0\u202F]400<\/b> <span>из 2[\s\u00A0\u202F]000 мг<\/span>/);

    assert.match(html, /metric-delta--warn">−81%</);
    assert.match(html, /metric-delta--warn">−58%</);
    assert.match(html, /metric-delta--warn">−52%</);
    assert.match(html, /metric-delta--neutral">−90%</);
});

test('over-limit day counts every overage and marks the exact percentages', () => {
    const html = mealComponents.dailySummaryCard(
        payload({ totals: BAD_TOTALS, overall_score: 3.0 }),
        { dateLabel: '26 дек.', targets: BAD_TARGETS },
    );

    assert.match(html, /daily-summary__status daily-summary__status--low/);
    assert.match(html, /Выше нормы/);
    assert.match(html, /5 из 7 показателей/);
    assert.match(html, /daily-summary__next daily-summary__next--low/);

    assert.match(html, /metric-delta--bad">\+120%</);
    assert.match(html, /metric-delta--good">\+143%</);
    assert.match(html, /metric-delta--bad">\+323%</);
    assert.match(html, /metric-delta--warn">\+20%</);
    assert.match(html, /metric-delta--neutral">−2%</);
    assert.match(html, /metric-delta--warn">\+5%</);
    assert.match(html, /metric-delta--bad">\+345%</);

    // Each row is scaled honestly: the sodium bar is full with its norm tick
    // pushed near the left (2000 / 8890 = 22.5%), not compressed into "just over";
    // the under-target fibre bar stops just short of the 90.9% norm tick.
    assert.match(html, /daily-summary__metric--calories[\s\S]*?daily-summary__metric-fill" style="width: 100\.0%"/);
    assert.match(html, /daily-summary__metric--sodium[\s\S]*?daily-summary__metric-norm" style="left: 22\.5%"/);
    assert.match(html, /daily-summary__metric--fiber[\s\S]*?daily-summary__metric-fill" style="width: 88\.9%"/);
    assert.match(html, /daily-summary__metric--fiber[\s\S]*?daily-summary__metric-norm" style="left: 90\.9%"/);
    assert.match(html, /daily-summary__metric--sugar[\s\S]*?daily-summary__metric-fill" style="width: 95\.3%"/);
    assert.match(html, /daily-summary__metric--sugar[\s\S]*?daily-summary__metric-norm" style="left: 90\.9%"/);

    // The overflow zone past the norm tick is hatched rose on all five limit
    // overages; protein above target stays a green "plus" with no danger hatch.
    assert.equal((html.match(/class="daily-summary__metric-over"/g) || []).length, 5);
    assert.match(html, /daily-summary__metric--sodium daily-summary__metric--over|daily-summary__metric--over daily-summary__metric--sodium/);
    assert.match(html, /daily-summary__metric--sodium[\s\S]*?daily-summary__metric-over" style="left: 22\.5%; width: 77\.5%"/);
    assert.match(html, /daily-summary__metric--fat[\s\S]*?daily-summary__metric-over" style="left: 23\.7%; width: 76\.3%"/);
    const proteinRow = html.match(/<div class="daily-summary__metric daily-summary__metric--protein[\s\S]*?<\/div>/)?.[0] || '';
    const fiberRow = html.match(/<div class="daily-summary__metric daily-summary__metric--fiber[\s\S]*?<\/div>/)?.[0] || '';
    assert.ok(proteinRow.includes('daily-summary__metric-fill'));
    assert.ok(fiberRow.includes('daily-summary__metric-fill'));
    assert.doesNotMatch(proteinRow, /daily-summary__metric-over/);
    assert.doesNotMatch(fiberRow, /daily-summary__metric-over/);

    assert.match(html, /<b>7[\s\u00A0\u202F]250<\/b> <span>из 3[\s\u00A0\u202F]299<\/span>/);
    assert.match(html, /<b>8[\s\u00A0\u202F]890<\/b> <span>из 2[\s\u00A0\u202F]000 мг<\/span>/);
});

test('good day reports every metric in norm and keeps all deltas neutral', () => {
    const html = mealComponents.dailySummaryCard(
        payload({
            summary_text: 'Спокойный день: калории и жиры в рамках нормы, белок почти закрыт, а клетчатка — на уровне цели. Сахар у верхней границы, но перебора нет.',
            overall_score: 8.6,
            next_step: 'Держи тот же ритм и добавь овощи к ужину',
            totals: GOOD_TOTALS,
        }),
        { dateLabel: '25 дек.', targets: GOOD_TARGETS },
    );

    assert.match(html, /daily-summary__status daily-summary__status--good/);
    assert.match(html, /В рамках цели/);
    assert.match(html, /все 7 в норме/);
    assert.match(html, /daily-summary__next daily-summary__next--good/);
    assert.match(html, /metric-delta--neutral">−11%</);
    assert.match(html, /metric-delta--neutral">−24%</);
    assert.doesNotMatch(html, /metric-delta--bad|metric-delta--warn|metric-delta--good/);
    assert.doesNotMatch(html, /daily-summary__metric-over/);
});

test('old prose-only recap still renders summary and metrics behind the disclosure', () => {
    const html = mealComponents.dailySummaryCard(
        {
            available: true,
            summary_text: SHORT_SUMMARY,
            overall_score: 7.5,
            totals: TOTALS,
        },
        { dateLabel: '23 дек.', targets: TARGETS },
    );

    assert.match(html, /<p class="daily-summary__summary">/);
    assert.match(html, /День разогнали ночные перекусы/);
    assert.doesNotMatch(html, /daily-summary__next/);
    assert.match(html, /<details class="daily-summary__more">/);
    assert.equal((html.match(/class="daily-summary__metric /g) || []).length, 7);
});

test('daily recap renders the empty state with the reason', () => {
    const html = mealComponents.dailySummaryCard(
        { available: false, reason: 'Итог дня появится завтра' },
        { dateLabel: '23 дек.', allowGenerate: true, generateLabel: 'Сформировать итог за вчера' },
    );

    assert.match(html, /daily-summary--empty/);
    assert.match(html, /Итог дня появится завтра/);
    assert.match(html, /Сформировать итог за вчера/);
    assert.doesNotMatch(html, /daily-summary__more/);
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

test('metrics handle partial targets without NaN and stay empty without any targets', () => {
    const metrics = mealComponents.dailySummaryMetrics(TOTALS, {
        target_calories: 2000,
        target_protein: 150,
    });

    assert.equal(metrics.length, 5);
    assert.deepEqual(metrics.map((metric) => metric.key), ['calories', 'protein', 'fiber', 'sugar', 'sodium']);
    assert.doesNotMatch(JSON.stringify(metrics), /NaN/);
    assert.ok(metrics.every((metric) => metric.fillPct >= 0 && metric.fillPct <= 100));
    assert.ok(metrics.every((metric) => metric.normPct >= 0 && metric.normPct <= 100));
    assert.equal(metrics.find((metric) => metric.key === 'fiber').target, 28);
    assert.equal(metrics.find((metric) => metric.key === 'sugar').target, 50);
    assert.equal(metrics.find((metric) => metric.key === 'sodium').target, 2000);

    assert.deepEqual(mealComponents.dailySummaryMetrics(TOTALS, {}), []);
    assert.equal(mealComponents.dailySummaryStatus([]), null);
});
