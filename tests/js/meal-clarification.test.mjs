import test from 'node:test';
import assert from 'node:assert/strict';

import { MealCard } from '../../static/js/mealCard.js';

const BASE_MEAL = {
    id: 42,
    dish_name: 'Котлета по-киевски',
    status: 'completed',
    eaten_at: '2026-12-26T18:30:00Z',
    calories: 410,
    protein_g: 24,
    fat_g: 27,
    carbs_g: 18,
    quality_score: 5.5,
    ai_summary: 'Сытное блюдо с заметным количеством жира.',
    ai_recommendation: 'Добавь овощи.',
};

function clarification(overrides = {}) {
    return {
        state: 'pending',
        question: 'Внутри котлеты масло или сыр?',
        options: [
            { id: 'opt_0', label: 'Масло', attributes: {}, estimate: null, is_unknown: false },
            { id: 'opt_1', label: 'Сыр', attributes: {}, estimate: null, is_unknown: false },
            { id: 'unknown', label: 'Не знаю', attributes: {}, estimate: null, is_unknown: true },
        ],
        assumed_option: 'opt_0',
        assumption_label: 'масло',
        habit_used: false,
        impact: null,
        answer: null,
        ...overrides,
    };
}

function render(mealOverrides = {}) {
    const card = new MealCard({});
    return card.render({ ...BASE_MEAL, clarification: clarification(), ...mealOverrides });
}

test('pending clarification renders the question, assumption and one-tap options', () => {
    const html = render();
    assert.match(html, /meal-card-clarify/);
    assert.match(html, /Уточнить состав/);
    assert.match(html, /Внутри котлеты масло или сыр\?/);
    assert.match(html, /Пока оценено как: масло/);
    assert.match(html, /data-action="clarify-meal" data-meal-id="42" data-option-id="opt_0"/);
    assert.match(html, /data-option-id="opt_1"/);
    assert.match(html, /data-option-id="unknown"/);
    assert.match(html, /meal-card-clarify__option--unknown/);
});

test('clarification text from the model is escaped', () => {
    const html = render({
        clarification: clarification({
            question: '<img src=x onerror=alert(1)> Внутри?',
            options: [
                { id: 'opt_0', label: '<b>Масло</b>', attributes: {}, estimate: null, is_unknown: false },
                { id: 'opt_1', label: 'Сыр', attributes: {}, estimate: null, is_unknown: false },
            ],
            assumption_label: '<script>x</script>',
        }),
    });
    assert.doesNotMatch(html, /<img src=x/);
    assert.doesNotMatch(html, /<b>Масло<\/b>/);
    assert.doesNotMatch(html, /<script>x<\/script>/);
    assert.match(html, /&lt;img src=x onerror=alert\(1\)&gt;/);
});

test('refining, answered and refined states render the right block', () => {
    assert.match(render({ clarification: clarification({ state: 'refining' }) }), /Уточняем оценку/);
    assert.doesNotMatch(render({ clarification: clarification({ state: 'refining' }) }), /data-action="clarify-meal"/);
    assert.doesNotMatch(render({ clarification: clarification({ state: 'answered_assumed' }) }), /meal-card-clarify/);
    assert.doesNotMatch(render({ clarification: clarification({ state: 'refined' }) }), /meal-card-clarify/);
    assert.doesNotMatch(render({ clarification: null }), /meal-card-clarify/);
});

test('failed refinement offers a retry with the previous answer', () => {
    const html = render({
        clarification: clarification({
            state: 'refine_failed',
            answer: { option_id: 'opt_1', label: 'Сыр' },
        }),
    });
    assert.match(html, /Не удалось уточнить оценку/);
    assert.match(html, /data-action="clarify-meal" data-meal-id="42" data-option-id="opt_1"/);
    assert.match(html, /Повторить/);
});

test('clarification is hidden while the meal is not completed', () => {
    const html = render({ status: 'processing' });
    assert.doesNotMatch(html, /meal-card-clarify/);
});
