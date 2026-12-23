import test from 'node:test';
import assert from 'node:assert/strict';

import { mealComponents } from '../../static/js/components/meals.js';

function parseArcs(html) {
    return [...html.matchAll(/class="meal-macro-ring__arc meal-macro-ring__arc--(\w+)"[\s\S]*?stroke-dasharray="([\d.]+) ([\d.]+)"[\s\S]*?rotate\(([\d.-]+)/g)]
        .map(([, tone, length, circumference, rotation]) => ({
            tone,
            length: Number(length),
            circumference: Number(circumference),
            rotation: Number(rotation),
        }));
}

test('meal macro ring divides the circle by macro calories, not grams', () => {
    const html = mealComponents.mealMacroRing({ protein_g: 65, fat_g: 8, carbs_g: 62, calories: 580 });
    const arcs = parseArcs(html);
    assert.equal(arcs.length, 3);

    const circumference = arcs[0].circumference;
    const energy = 65 * 4 + 8 * 9 + 62 * 4; // 580
    const expected = [65 * 4 / energy, 8 * 9 / energy, 62 * 4 / energy];

    arcs.forEach((arc, index) => {
        assert.ok(arc.length <= circumference, `${arc.tone} arc must not exceed the circle`);
        assert.ok(Math.abs(arc.length / circumference - expected[index]) < 0.002);
    });
    assert.ok(Math.abs(arcs.reduce((sum, arc) => sum + arc.length, 0) - circumference) < 0.05);
    assert.deepEqual(arcs.map((arc) => arc.tone), ['protein', 'fat', 'carbs']);
    assert.equal(arcs[0].rotation, 172);
    assert.ok(Math.abs(arcs[1].rotation - (172 + expected[0] * 360)) < 0.05);
    assert.ok(Math.abs(arcs[2].rotation - (172 + (expected[0] + expected[1]) * 360)) < 0.05);
});

test('meal macro ring handles a single macro and empty macros', () => {
    const proteinOnly = parseArcs(mealComponents.mealMacroRing({ protein_g: 30, fat_g: 0, carbs_g: 0, calories: 120 }));
    assert.equal(proteinOnly.length, 1);
    assert.ok(Math.abs(proteinOnly[0].length - proteinOnly[0].circumference) < 0.01);

    const empty = mealComponents.mealMacroRing({ protein_g: 0, fat_g: 0, carbs_g: 0, calories: 0 });
    assert.equal(parseArcs(empty).length, 0);
    assert.match(empty, /meal-macro-ring--empty/);
    assert.match(empty, />—</);
});
