import test from 'node:test';
import assert from 'node:assert/strict';

import { NUTRIENT_INFO } from '../../static/js/nutrition/nutrient-info.js';
import { nutrientTooltipMethods } from '../../static/js/nutrition/nutrient-tooltip.js';
import { chartComponents } from '../../static/js/components/charts.js';
import { mealComponents } from '../../static/js/components/meals.js';

const mixed = Object.assign({}, chartComponents, mealComponents, nutrientTooltipMethods);

test('every dashboard nutrient has norm, sources and advice', () => {
    for (const key of ['protein', 'fat', 'carbs', 'fiber', 'sugar', 'sodium']) {
        const info = NUTRIENT_INFO[key];
        assert.ok(info, `missing info for ${key}`);
        assert.ok(info.title);
        assert.ok(info.role);
        assert.ok(Array.isArray(info.rows) && info.rows.length > 0);
        assert.ok(Array.isArray(info.sources) && info.sources.length >= 3);
        assert.ok(info.advice);
    }
    assert.match(JSON.stringify(NUTRIENT_INFO.fat), /ВОЗ/);
    assert.match(JSON.stringify(NUTRIENT_INFO.sodium), /ВОЗ/);
    assert.match(JSON.stringify(NUTRIENT_INFO.sugar), /свободн/i);
});

test('macro ring labels and extra metrics carry info buttons', () => {
    const ring = mixed.mercedesComboRing(
        { calories: 2000, protein: 150, fat: 60, carbs: 240 },
        { target_calories: 2500, target_protein: 150, target_fat: 80, target_carbs: 300 },
        8.5,
    );
    for (const key of ['protein', 'fat', 'carbs']) {
        assert.match(ring, new RegExp(`data-nutrient-info="${key}"`));
    }
    assert.doesNotMatch(ring, /nutrient-info-btn/);
    assert.match(ring, /data-nutrient-info="protein"[^>]*>Белки<\/button>/);
    assert.match(ring, /data-nutrient-info="fat"[^>]*>Жиры<\/button>/);
    assert.match(ring, /data-nutrient-info="carbs"[^>]*>Углеводы<\/button>/);

    const extras = mixed.nutritionExtraMetrics(
        { fiber: 25, sugar: 30, sodium: 1500 },
        { target_calories: 2500, target_protein: 150, target_fat: 80, target_carbs: 300 },
    );
    for (const key of ['fiber', 'sugar', 'sodium']) {
        assert.match(extras, new RegExp(`data-nutrient-info="${key}"`));
    }
    assert.doesNotMatch(extras, /nutrient-info-btn/);
    assert.match(extras, /data-nutrient-info="fiber"[^>]*>Клетчатка<\/button>/);
    assert.match(extras, /data-nutrient-info="sugar"[^>]*>Сахар<\/button>/);
    assert.match(extras, /data-nutrient-info="sodium"[^>]*>Натрий<\/button>/);
});

test('tooltip content includes norm, sources and advice', () => {
    const html = mixed.nutrientInfoHtml('protein');

    assert.match(html, /nutrient-tip__title">Белки</);
    assert.match(html, /nutrient-tip__role/);
    assert.match(html, /Норма/);
    assert.match(html, /4 ккал на 1 г/);
    assert.match(html, /Где содержится/);
    assert.match(html, /nutrient-tip__chip">Курица и индейка</);
    assert.match(html, /<strong>Совет:<\/strong>/);
});

test('unknown nutrient key produces no tooltip markup', () => {
    assert.equal(mixed.nutrientInfoHtml('unknown'), '');
    assert.equal(mixed.nutrientInfoTrigger('unknown', 'Неизвестно'), '');
});

test('extra nutrient footer keeps all three columns stable when a value is zero', () => {
    const extras = mixed.nutritionExtraMetrics(
        { fiber: 8, sugar: 0, sodium: 350 },
        { target_calories: 3300, target_fiber_g: 46, target_sugar_g: 82, target_sodium_mg: 2000 },
    );
    assert.match(extras, /data-nutrient-info="fiber"/);
    assert.match(extras, /data-nutrient-info="sugar"/);
    assert.match(extras, /data-nutrient-info="sodium"/);
    assert.equal((extras.match(/class="nutrition-extras__item"/g) || []).length, 3);
});

test('extra nutrient footer is rendered on an empty day with zero values and targets', () => {
    const extras = mixed.nutritionExtraMetrics(
        { fiber: 0, sugar: 0, sodium: 0 },
        { target_calories: 3299, target_fiber_g: 46, target_sugar_g: 82, target_sodium_mg: 2000 },
    );
    assert.match(extras, /data-nutrient-info="fiber"/);
    assert.match(extras, /data-nutrient-info="sugar"/);
    assert.match(extras, /data-nutrient-info="sodium"/);
    assert.match(extras, />0<span class="nutrition-extras__target">\/46 г<\/span>/);
    assert.match(extras, />0<span class="nutrition-extras__target">\/82 г<\/span>/);
    assert.match(extras, />0<span class="nutrition-extras__target">\/2\xa0000 мг<\/span>/);
});
