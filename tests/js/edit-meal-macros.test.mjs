import test from 'node:test';
import assert from 'node:assert/strict';

import { macroCalories, scaleMacrosToCalories } from '../../static/js/nutrition/macros.js';
import { formComponents } from '../../static/js/components/forms.js';

test('macro calories use 4/9/4 Atwater factors', () => {
    assert.equal(macroCalories(4, 2, 200), 834);
    assert.equal(macroCalories(null, undefined, ''), 0);
    assert.equal(macroCalories(10, 10, 10), 170);
});

test('editing calories scales macros proportionally while keeping their ratio', () => {
    const scaled = scaleMacrosToCalories(4, 2, 200, 1320);

    assert.ok(scaled);
    assert.ok(scaled.protein > 4);
    assert.ok(scaled.fat > 2);
    assert.ok(scaled.carbs > 200);
    assert.ok(Math.abs(macroCalories(scaled.protein, scaled.fat, scaled.carbs) - 1320) <= 2);
    // ratio stays the same (within one-decimal rounding)
    assert.ok(Math.abs((scaled.carbs / scaled.protein) - (200 / 4)) < 0.5);
});

test('scaling with no macro energy returns null instead of inventing values', () => {
    assert.equal(scaleMacrosToCalories(0, 0, 0, 1200), null);
    assert.equal(scaleMacrosToCalories(10, 5, 20, -10), null);
});

test('edit meal modal uses the new sheet and links calories with macros', () => {
    const html = formComponents.editMealModal({
        dish_name: 'Пастила и чай',
        calories: 1320,
        protein_g: 4,
        fat_g: 2,
        carbs_g: 200,
        tags: ['пастила', 'чай'],
        notes: '400 грамм пастилы',
    });

    assert.match(html, /edit-meal-panel/);
    assert.match(html, /edit-meal__metrics/);
    assert.match(html, /data-edit-meal-energy/);
    assert.match(html, /id="edit-meal-calories"/);
    assert.match(html, /id="edit-meal-protein"/);
    assert.match(html, /id="edit-meal-fat"/);
    assert.match(html, /id="edit-meal-carbs"/);
    assert.match(html, /id="edit-meal-submit"/);
    assert.match(html, /data-action="submit-edit-meal"/);
    assert.match(html, /834 ккал/);
    assert.match(html, /Калории и БЖУ связаны/);
});
