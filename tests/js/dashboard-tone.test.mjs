import test from 'node:test';
import assert from 'node:assert/strict';

import { nutritionDashboardTone } from '../../static/js/nutrition/status.js';

const TARGETS = {
    target_calories: 2000,
    target_protein: 150,
    target_fat: 70,
    target_carbs: 230,
    target_fiber_g: 28,
    target_sugar_g: 50,
    target_sodium_mg: 2000,
};

const GOOD = {
    calories: 2000,
    protein: 150,
    fat: 55,
    carbs: 180,
    fiber: 30,
    sugar: 30,
    sodium: 1500,
};

test('nutrition dashboard aura is neutral without data', () => {
    assert.equal(nutritionDashboardTone(GOOD, TARGETS, false), 'neutral');
});

test('nutrition dashboard aura is good when all tracked values are in range', () => {
    assert.equal(nutritionDashboardTone(GOOD, TARGETS, true), 'good');
    // Protein over target is a plus, never an overrun.
    assert.equal(nutritionDashboardTone({ ...GOOD, protein: 220 }, TARGETS, true), 'good');
});

test('nutrition dashboard aura turns red on any overrun', () => {
    assert.equal(nutritionDashboardTone({ ...GOOD, fat: 90 }, TARGETS, true), 'over');
    assert.equal(nutritionDashboardTone({ ...GOOD, sugar: 55 }, TARGETS, true), 'over');
    assert.equal(nutritionDashboardTone({ ...GOOD, sodium: 2300 }, TARGETS, true), 'over');
    assert.equal(nutritionDashboardTone({ ...GOOD, calories: 2200 }, TARGETS, true), 'over');
});

test('nutrition dashboard aura stays green when limits are nearly met but not exceeded', () => {
    const almostFull = {
        ...GOOD,
        calories: 2820,
        protein: 161,
        fat: 70,
        carbs: 388,
        fiber: 28,
        sugar: 44,
        sodium: 1750,
    };
    const targets = {
        ...TARGETS,
        target_calories: 3003,
        target_protein: 155,
        target_fat: 83,
        target_carbs: 409,
        target_fiber_g: 42,
        target_sugar_g: 75,
        target_sodium_mg: 2000,
    };
    assert.equal(nutritionDashboardTone(almostFull, targets, true), 'good');
});

test('nutrition dashboard aura is a warning on clear deficits only', () => {
    assert.equal(nutritionDashboardTone({ ...GOOD, protein: 80 }, TARGETS, true), 'warn');
    assert.equal(nutritionDashboardTone({ ...GOOD, fiber: 10 }, TARGETS, true), 'warn');
    assert.equal(nutritionDashboardTone({ ...GOOD, calories: 1000 }, TARGETS, true), 'warn');
});

test('nutrition dashboard aura derives sugar, fibre and sodium targets from calories', () => {
    const targets = { target_calories: 3000, target_protein: 150, target_fat: 90, target_carbs: 350 };
    const summary = { calories: 3000, protein: 150, fat: 70, carbs: 260, fiber: 42, sugar: 50, sodium: 1500 };
    assert.equal(nutritionDashboardTone(summary, targets, true), 'good');
    assert.equal(nutritionDashboardTone({ ...summary, sodium: 2100 }, targets, true), 'over');
});
