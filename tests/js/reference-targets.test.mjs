import test from 'node:test';
import assert from 'node:assert/strict';

import { Utils } from '../../static/js/utils.js';

test('referenceNutrientTargets mirrors the API derivation', () => {
    assert.deepEqual(Utils.referenceNutrientTargets(1200), { fiber_g: 25, sugar_g: 30, sodium_mg: 2000 });
    assert.deepEqual(Utils.referenceNutrientTargets(2000), { fiber_g: 28, sugar_g: 50, sodium_mg: 2000 });
    assert.deepEqual(Utils.referenceNutrientTargets(2600), { fiber_g: 36, sugar_g: 65, sodium_mg: 2000 });
    assert.deepEqual(Utils.referenceNutrientTargets(null), { fiber_g: null, sugar_g: null, sodium_mg: 2000 });
});

test('referenceNutrientTargets applies positive overrides only', () => {
    assert.deepEqual(
        Utils.referenceNutrientTargets(2000, { fiber_g: 40, sugar_g: 30, sodium_mg: 1500 }),
        { fiber_g: 40, sugar_g: 30, sodium_mg: 1500 },
    );
    // Cleared/zero/NaN fields restore the automatic limit.
    assert.deepEqual(
        Utils.referenceNutrientTargets(2000, { fiber_g: null, sugar_g: 0, sodium_mg: Number.NaN }),
        { fiber_g: 28, sugar_g: 50, sodium_mg: 2000 },
    );
    assert.deepEqual(
        Utils.referenceNutrientTargets(2000, { target_fiber_g: '35', target_sodium_mg: '1700' }),
        { fiber_g: 35, sugar_g: 50, sodium_mg: 1700 },
    );
});
