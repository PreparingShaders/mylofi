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
};

function renderMeal() {
    const card = new MealCard({});
    const goalContexts = new Map([['1', { targets: TARGETS, after: { calories: 420, protein: 16, fat: 18, carbs: 48, sugar: 3, sodium: 850 } }]]);
    return card.render(MEAL, { targets: TARGETS, goalContexts });
}

test('meal card shows a plain verdict instead of only a score', () => {
    const html = renderMeal();

    assert.match(html, /meal-card-verdict__verdict--warn/);
    assert.match(html, /Спорный выбор/);
    assert.match(html, /пицца сытная, но жирная и без нормального белка/);
    assert.match(html, /meal-card-quality--warn/);
    assert.match(html, /ИИ 5/);
});

test('meal card separates the day impact, advice and nutrient value into distinct blocks', () => {
    const html = renderMeal();

    assert.match(html, /Твой день/);
    assert.match(html, /В рамках цели/);

    assert.match(html, /meal-card-verdict__advice/);
    assert.match(html, /Добавь порцию нежирного мяса или творога/);

    assert.match(html, /Пищевая ценность/);
    assert.equal((html.match(/class="meal-card-nutrient /g) || []).length, 3);
    assert.match(html, /Клетчатка<\/span>[\s\S]*>мало<\/span>[\s\S]*2 г<span class="meal-card-nutrient__target"> \/ 25 г<\/span>/);
    assert.match(html, /Сахар<\/span>[\s\S]*>немного<\/span>[\s\S]*3 г<span class="meal-card-nutrient__target"> \/ 50 г<\/span>/);
    assert.match(html, /Натрий<\/span>[\s\S]*>много<\/span>[\s\S]*850 мг<span class="meal-card-nutrient__target"> \/ 2000 мг<\/span>/);
});

test('sugar close to half the daily limit is flagged as a lot, and near-limit shows remainder', () => {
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

    assert.match(html, /Сахар<\/span>[\s\S]*>много<\/span>[\s\S]*35 г<span class="meal-card-nutrient__target"> \/ 75 г<\/span>/);
    assert.match(html, /Натрий<\/span>[\s\S]*>немного<\/span>[\s\S]*300 мг<span class="meal-card-nutrient__target"> \/ 2000 мг<\/span>/);
    assert.match(html, /Почти лимит/);
    assert.match(html, /натрий 1\s?880 из 2\s?000 мг · осталось 120 мг/);
});

test('meal card stays compact: day block names overages without numbers, nutrient tiles keep one value row', () => {
    const card = new MealCard({});
    const targets = {
        ...TARGETS,
        target_calories: 3299,
        target_fat: 92,
        target_fiber_g: 46,
        target_sugar_g: 82,
        target_sodium_mg: 2000,
    };
    const meal = { ...MEAL, dish_name: 'Котлета по-киевски с сыром и зеленым горошком', fiber_g: 3.5, sugar_g: 2, sodium_mg: 580, fat_g: 32 };
    const goalContexts = new Map([['1', {
        targets,
        after: { calories: 3930, protein: 80, fat: 195, carbs: 200, fiber: 20, sugar: 66, sodium: 3980 },
    }]]);
    const html = card.render(meal, { targets, goalContexts });

    // "Твой день" names every exceeded nutrient but does not repeat the day's numbers.
    assert.match(html, /Выше нормы/);
    assert.match(html, /жиры · натрий · калории/);
    assert.doesNotMatch(html, /жиры 195 из 92/);
    assert.doesNotMatch(html, /натрий 3980 из 2000/);

    // Nutrient tiles keep a single "dish / norm" row - no second "за день" line.
    assert.doesNotMatch(html, /за день \d/);
    assert.equal((html.match(/meal-card-nutrient__day/g) || []).length, 0);
    // Sodium: 580 / 2000 mg = 29% of the daily ceiling -> amber "много".
    assert.match(html, /class="meal-card-nutrient meal-card-nutrient--warn"[\s\S]*Натрий<\/span>[\s\S]*>много<\/span>[\s\S]*580 мг<span class="meal-card-nutrient__target"> \/ 2000 мг<\/span>/);
    // Sugar: 2 / 82 g = 2% -> neutral "немного" (no green box).
    assert.match(html, /class="meal-card-nutrient "[\s\S]*Сахар<\/span>[\s\S]*>немного<\/span>[\s\S]*2 г<span class="meal-card-nutrient__target"> \/ 82 г<\/span>/);
    // Fibre: 3.5 / 46 g = 8% -> "мало".
    assert.match(html, /class="meal-card-nutrient meal-card-nutrient--low"[\s\S]*Клетчатка<\/span>[\s\S]*>мало<\/span>[\s\S]*3,5 г<span class="meal-card-nutrient__target"> \/ 46 г<\/span>/);
});

test('meal card blocks read answer -> action -> day context -> nutrients -> details', () => {
    const html = renderMeal();
    const order = [
        'meal-card-verdict__summary',
        'meal-card-verdict__advice',
        'Твой день',
        'Пищевая ценность',
        'Подробнее о блюде',
    ].map((marker) => html.indexOf(marker));

    assert.ok(order.every((index) => index >= 0), 'every block must be present');
    assert.deepEqual(order, order.slice().sort((a, b) => a - b));
});

test('composition and criterion scores live in one collapsed details block without +1 chip', () => {
    const html = renderMeal();

    assert.match(html, /Подробнее о блюде/);
    assert.match(html, /<div class="meal-card-description" data-meal-description data-expanded="false">/);
    assert.match(html, /Кусок теста с сыром и мясной начинкой/);
    assert.match(html, /Оценки по критериям · 0–10/);
    assert.equal((html.match(/class="meal-card-metric /g) || []).length, 3);
    assert.doesNotMatch(html, /Лишний критерий/);
    assert.doesNotMatch(html, /meal-card-metric--more/);
    assert.doesNotMatch(html, />\+1</);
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

test('nutrient strip omits missing values instead of printing zeros', () => {
    const html = new MealCard({}).render(
        { ...MEAL, fiber_g: null, sugar_g: null, sodium_mg: 850 },
        { targets: TARGETS },
    );

    const grid = html.match(/<div class="meal-card-nutrients__grid">[\s\S]*?<\/div>\s*<\/div>/)?.[0] || '';
    assert.equal((grid.match(/class="meal-card-nutrient /g) || []).length, 1);
    assert.match(grid, /Натрий/);
    assert.doesNotMatch(grid, /Клетчатка/);
});
