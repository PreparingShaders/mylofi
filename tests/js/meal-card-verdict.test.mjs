import test from 'node:test';
import assert from 'node:assert/strict';

import { MealCard } from '../../static/js/mealCard.js';

const TARGETS = {
    target_calories: 3000,
    target_protein: 150,
    target_fat: 80,
    target_carbs: 350,
    target_fiber_g: 25,
    target_sugar_g: 50,
    target_sodium_mg: 2000,
};

const MEAL = {
    id: 1,
    dish_name: 'Кусок пиццы с мясными ингредиентами',
    status: 'completed',
    eaten_at: '2026-12-24T16:48:00Z',
    calories: 420,
    protein_g: 16,
    fat_g: 18,
    carbs_g: 48,
    fiber_g: 2,
    sugar_g: 3,
    sodium_mg: 850,
    quality_score: 5,
    quality_reason: JSON.stringify([
        { label: 'Белок', score: 6 },
        { label: 'Клетчатка', score: 3 },
        { label: 'Обработка', score: 3 },
        { label: 'Лишний критерий', score: 5 },
    ]),
    ai_persona: 'sarcastic',
    ai_summary: 'Спорный выбор: пицца сытная, но жирная и без нормального белка.',
    ai_description: 'Кусок теста с сыром и мясной начинкой.',
    ai_recommendation: 'Добавь порцию нежирного мяса или творога, чтобы добрать белок.',
    ai_components: [
        { name: 'Тесто и сыр', kcal: 260, dominant: 'carbs' },
        { name: 'Мясная начинка', kcal: 160, dominant: 'fat' },
    ],
};

function renderMeal(mealOverrides = {}, options = {}) {
    const card = new MealCard({});
    const goalContexts = new Map([['1', {
        targets: TARGETS,
        after: { calories: 420, protein: 16, fat: 18, carbs: 48, sugar: 3, sodium: 850 },
    }]]);
    return card.render(
        { ...MEAL, ...mealOverrides },
        { targets: TARGETS, goalContexts, ...options },
    );
}

test('meal card keeps the choice verdict and folds summary + advice into one narrative', () => {
    const html = renderMeal();

    assert.match(html, /meal-card-verdict__verdict--warn/);
    assert.match(html, /Спорный выбор/);
    // The repeated verdict prefix is stripped from the narrative.
    assert.match(html, /<span class="meal-card-verdict__lead-muted">Пицца сытная, но жирная и без нормального белка\.<\/span>/);
    assert.match(html, /<span class="meal-card-verdict__lead-advice">Добавь порцию нежирного мяса или творога, чтобы добрать белок\.<\/span>/);
    assert.doesNotMatch(html, /Мой совет/);
    assert.match(html, /meal-card-quality--warn/);
    assert.match(html, /ИИ 5/);
    // The old red advice strip is gone: there is one text, not two blocks.
    assert.doesNotMatch(html, /meal-card-verdict__advice /);
    assert.doesNotMatch(html, /Спорный выбор:\s*Пицца/);
});

test('photo overlay has a value-only trigger, component breakdown and value-only nutrients', () => {
    const html = renderMeal();

    // Closed-state pill: no duplicated kcal figure next to the label.
    const trigger = html.match(/<button[^>]*class="meal-card-breakdown__trigger"[\s\S]*?<\/button>/)?.[0] || '';
    assert.ok(trigger, 'trigger pill must render');
    assert.match(trigger, /data-breakdown-toggle/);
    assert.match(trigger, /Состав и нутриенты/);
    assert.doesNotMatch(trigger, /420|ккал/);

    // Layer state attributes for the toggle handler.
    assert.match(html, /class="meal-card-breakdown-layer" data-breakdown-section data-expanded="false"/);
    assert.match(html, /id="meal-breakdown-1"/);
    assert.match(html, /aria-controls="meal-breakdown-1"/);

    // Component breakdown.
    assert.match(html, /≈ Калории по компонентам/);
    assert.match(html, /meal-card-breakdown__dot--carbs[\s\S]*?Тесто и сыр[\s\S]*?>260<span class="meal-card-breakdown__unit"> ккал<\/span>/);
    assert.match(html, /meal-card-breakdown__dot--fat[\s\S]*?Мясная начинка[\s\S]*?>160<span class="meal-card-breakdown__unit"> ккал<\/span>/);
    assert.match(html, /Итого<\/span>[\s\S]*?meal-card-breakdown__total-value">420<span class="meal-card-breakdown__unit"> ккал<\/span>/);

    // Nutrients: value only, no status words and no "/ norm" duplicates.
    assert.match(html, /meal-card-breakdown__nutrient--low[\s\S]*?Клетчатка<\/span>[\s\S]*?meal-card-breakdown__nutrient-value">2 г</);
    assert.match(html, /class="meal-card-breakdown__nutrient"[\s\S]*?Сахар<\/span>[\s\S]*?meal-card-breakdown__nutrient-value">3 г</);
    assert.match(html, /meal-card-breakdown__nutrient--warn[\s\S]*?Натрий<\/span>[\s\S]*?meal-card-breakdown__nutrient-value">850 мг</);
    assert.doesNotMatch(html, /мало|немного|много/);
    assert.doesNotMatch(html, /2 г \/ 25 г|3 г \/ 50 г|850 мг \/ 2000 мг/);
    assert.doesNotMatch(html, /Пищевая ценность/);
});

test('nutrient tone follows the daily-limit bands without printing words', () => {
    const card = new MealCard({});
    const targets = { ...TARGETS, target_sugar_g: 75 };
    const goalContexts = new Map([['1', {
        targets,
        after: { calories: 900, protein: 20, fat: 40, carbs: 100, sugar: 40, sodium: 1880 },
    }]]);
    const html = card.render(
        { ...MEAL, sugar_g: 35, sodium_mg: 300 },
        { targets, goalContexts },
    );

    // Sugar 35/75 = 47% -> amber tone; sodium 300/2000 = 15% -> neutral.
    assert.match(html, /meal-card-breakdown__nutrient--warn[\s\S]*?Сахар<\/span>[\s\S]*?>35 г</);
    assert.match(html, /class="meal-card-breakdown__nutrient"[\s\S]*?Натрий<\/span>[\s\S]*?>300 мг</);
    assert.match(html, /Почти лимит/);
    assert.match(html, /натрий 1\s?880 из 2\s?000 мг · осталось 120 мг/);
});

test('details disclosure holds day impact, dish description and criterion scores', () => {
    const html = renderMeal();

    assert.match(html, /Подробнее о блюде/);
    assert.match(html, /<div class="meal-card-description" data-meal-description data-expanded="false">/);
    assert.match(html, /Твой день/);
    assert.match(html, /В рамках цели/);
    assert.match(html, /О блюде/);
    assert.match(html, /Кусок теста с сыром и мясной начинкой/);
    assert.match(html, /Оценки по критериям · 0–10/);
    assert.equal((html.match(/class="meal-card-metric /g) || []).length, 3);
    assert.doesNotMatch(html, /Лишний критерий/);
    assert.doesNotMatch(html, /meal-card-metric--more/);
    assert.doesNotMatch(html, />\+1</);
});

test('meal card reads verdict heading -> narrative -> details disclosure in order', () => {
    const html = renderMeal();
    const order = [
        'meal-card-verdict__verdict--warn',
        'meal-card-verdict__lead-muted',
        'meal-card-verdict__lead-advice',
        'meal-card-details__toggle',
    ].map((marker) => html.indexOf(marker));

    assert.ok(order.every((index) => index >= 0), 'every marker must be present');
    assert.deepEqual(order, order.slice().sort((a, b) => a - b));
});

test('day block names overages without repeating the day numbers', () => {
    const card = new MealCard({});
    const targets = {
        ...TARGETS,
        target_calories: 3299,
        target_fat: 92,
        target_fiber_g: 46,
        target_sugar_g: 82,
        target_sodium_mg: 2000,
    };
    const meal = {
        ...MEAL,
        dish_name: 'Котлета по-киевски с сыром и зеленым горошком',
        fiber_g: 3.5,
        sugar_g: 2,
        sodium_mg: 580,
        fat_g: 32,
    };
    const goalContexts = new Map([['1', {
        targets,
        after: { calories: 3930, protein: 80, fat: 195, carbs: 200, fiber: 20, sugar: 66, sodium: 3980 },
    }]]);
    const html = card.render(meal, { targets, goalContexts });

    assert.match(html, /Выше нормы/);
    assert.match(html, /жиры · натрий · калории/);
    assert.doesNotMatch(html, /жиры 195 из 92/);
    assert.doesNotMatch(html, /натрий 3980 из 2000/);

    // Fibre 3.5 g keeps the decimal comma and is rose (low); sodium is amber (warn).
    assert.match(html, /meal-card-breakdown__nutrient--low[\s\S]*?Клетчатка<\/span>[\s\S]*?>3,5 г</);
    assert.match(html, /meal-card-breakdown__nutrient--warn[\s\S]*?Натрий<\/span>[\s\S]*?>580 мг</);
    assert.match(html, /class="meal-card-breakdown__nutrient"[\s\S]*?Сахар<\/span>[\s\S]*?>2 г</);
});

test('score bands map to the four plain-language verdicts', () => {
    const renderWithScore = (score) => new MealCard({}).render(
        { ...MEAL, quality_score: score, ai_summary: 'Короткий вердикт.' },
        { targets: TARGETS },
    );
    assert.match(renderWithScore(9), /Хороший выбор/);
    assert.match(renderWithScore(7), /Нормальный выбор/);
    assert.match(renderWithScore(5), /Спорный выбор/);
    assert.match(renderWithScore(3), /Не лучший выбор/);
});

test('legacy meal with ai_insight only still gets one narrative and no advice tag', () => {
    const html = renderMeal({
        ai_summary: null,
        ai_description: null,
        ai_recommendation: null,
        ai_insight: 'Спорный выбор: старый комбинированный вердикт.',
        ai_components: [],
    });

    assert.match(html, /meal-card-verdict__verdict--warn/);
    assert.match(html, /<p class="meal-card-verdict__lead">Старый комбинированный вердикт\.<\/p>/);
    assert.doesNotMatch(html, /Мой совет/);
});

test('overlay shows nutrients only for legacy meals without components', () => {
    const html = renderMeal({
        ai_components: [],
        fiber_g: null,
        sugar_g: null,
        sodium_mg: 850,
    });

    assert.match(html, /data-breakdown-section/);
    assert.match(html, /≈ Нутриенты/);
    assert.doesNotMatch(html, /≈ Калории по компонентам/);
    assert.doesNotMatch(html, /meal-card-breakdown__rows/);
    assert.doesNotMatch(html, /meal-card-breakdown__total/);
    const grid = html.match(/<div class="meal-card-breakdown__nutrients">[\s\S]*?<\/div>\s*<\/div>/)?.[0] || '';
    assert.match(grid, /meal-card-breakdown__nutrient-value">850 мг</);
    assert.doesNotMatch(grid, /Клетчатка/);
    assert.doesNotMatch(grid, /Сахар/);
    // The collapse control must exist even without component rows.
    assert.match(html, /meal-card-breakdown__collapse/);
});

test('meal without components or extra nutrient values renders no overlay at all', () => {
    const html = renderMeal({
        ai_components: [],
        fiber_g: null,
        sugar_g: null,
        sodium_mg: null,
    });

    assert.doesNotMatch(html, /data-breakdown-section/);
    assert.doesNotMatch(html, /Состав и нутриенты/);
});

test('single-component dishes still get a breakdown, without a duplicate total line', () => {
    const html = renderMeal({
        ai_components: [{ name: 'Творог', kcal: 420, dominant: 'protein' }],
        fiber_g: null,
        sugar_g: null,
        sodium_mg: null,
    });

    assert.match(html, /data-breakdown-section/);
    assert.match(html, /≈ Калории по компонентам/);
    assert.match(html, /meal-card-breakdown__dot--protein[\s\S]*?Творог[\s\S]*?>420<span class="meal-card-breakdown__unit"> ккал<\/span>/);
    assert.doesNotMatch(html, /meal-card-breakdown__total/);
    assert.doesNotMatch(html, /meal-card-breakdown__nutrients/);
});

test('photo focus frame becomes background-position and background-size custom properties', () => {
    const html = renderMeal({
        photo_url: '/uploads/meal.webp',
        photo_focus: { x: 50, y: 80.8, width: 100, height: 216.5 },
    });

    assert.match(html, /--meal-photo: url\('\/uploads\/meal\.webp'\);/);
    assert.match(html, /--meal-focus-x: 50%; --meal-focus-y: 80\.8%;/);
    assert.match(html, /--meal-photo-size: 100% 216\.5%;/);

    const fallback = renderMeal({ photo_url: '/uploads/meal.webp', photo_focus: { x: 'nope', y: 10 } });
    assert.doesNotMatch(fallback, /--meal-focus-x/);
    assert.doesNotMatch(fallback, /--meal-photo-size/);
});

test('component names and unsafe text are escaped', () => {
    const html = renderMeal({
        ai_components: [
            { name: '<img src=x onerror=alert(1)>', kcal: 200, dominant: 'fat' },
            { name: '<b>Сыр</b>', kcal: 220, dominant: 'protein' },
        ],
    });

    assert.doesNotMatch(html, /<img src=x/);
    assert.doesNotMatch(html, /<b>Сыр<\/b>/);
    assert.match(html, /&lt;img src=x onerror=alert\(1\)&gt;/);
    assert.match(html, /&lt;b&gt;Сыр&lt;\/b&gt;/);
});

test('pending and failed meals keep the status state and never show the overlay', () => {
    const pending = renderMeal({
        status: 'pending',
        ai_summary: '',
        ai_description: '',
        ai_recommendation: '',
    });
    assert.match(pending, /Анализируем\.\.\./);
    assert.doesNotMatch(pending, /data-meal-breakdown/);
    assert.doesNotMatch(pending, /Состав и нутриенты/);

    const failed = renderMeal({
        status: 'failed',
        quality_reason: null,
        error_message: 'Модель не ответила',
    });
    assert.match(failed, /Ошибка анализа/);
    assert.match(failed, /Модель не ответила/);
    assert.doesNotMatch(failed, /data-meal-breakdown/);
    assert.doesNotMatch(failed, /Состав и нутриенты/);
});
