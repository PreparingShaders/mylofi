import test from 'node:test';
import assert from 'node:assert/strict';

import { chartComponents } from '../../static/js/components/charts.js';

function ringHtml(innerWidth) {
    const previous = globalThis.window;
    globalThis.window = innerWidth === undefined ? undefined : { innerWidth };
    try {
        return chartComponents.mercedesComboRing(
            { calories: 2000, protein: 150, fat: 60, carbs: 240 },
            { target_calories: 2500, target_protein: 150, target_fat: 80, target_carbs: 300 },
            8.5,
        );
    } finally {
        if (previous === undefined) delete globalThis.window;
        else globalThis.window = previous;
    }
}

test('dashboard ring scales between narrow and large phones', () => {
    const narrow = ringHtml(320);
    const regular = ringHtml(390);
    const wide = ringHtml(430);

    assert.match(narrow, /width: 115px; height: 115px;/);
    assert.match(regular, /width: 140px; height: 140px;/);
    assert.match(wide, /width: 155px; height: 155px;/);
    // Glyph arc endpoints are derived from the same geometry and stay valid.
    for (const html of [narrow, regular, wide]) {
        assert.doesNotMatch(html, /NaN/);
        assert.match(html, /macro-label-protein/);
        assert.match(html, /macro-label-fat/);
        assert.match(html, /macro-label-carbs/);
    }
});

test('dashboard ring falls back to 140px without a browser viewport', () => {
    const html = ringHtml(undefined);
    assert.match(html, /width: 140px; height: 140px;/);
});

test('macro labels are anchored inside the ring frame with a scaled gap', () => {
    const narrow = ringHtml(320);
    const regular = ringHtml(390);
    const wide = ringHtml(430);

    assert.match(narrow, /--ring-label-gap: 6px;/);
    assert.match(regular, /--ring-label-gap: 7px;/);
    assert.match(wide, /--ring-label-gap: 8px;/);

    // All three labels live inside the ring frame (after it opens, before the
    // container closes), so their CSS can anchor them outside its bounding box.
    for (const html of [narrow, regular, wide]) {
        const frameIndex = html.indexOf('nutrition-ring-frame');
        assert.ok(frameIndex > 0);
        const labelsInsideFrame = html.slice(frameIndex).match(/class="macro-label /g) || [];
        assert.equal(labelsInsideFrame.length, 3);
        assert.match(html, /class="macro-label macro-label-carbs" style="margin-left:/);
        assert.match(html, /aria-label="Белки 100%, жиры 75%, углеводы 80%"/);
    }
});

test('dashboard ring arcs carry normalized path length and stagger for the sweep animation', () => {
    const html = ringHtml(390);
    const pills = html.match(/class="nutrition-ring__pill [^"]*"[\s\S]*?pathLength="1" style="--nutr-pill-delay: [\d.]+s"/g) || [];
    assert.equal(pills.length, 3);
    assert.match(html, /class="nutrition-ring__glyph [^"]*"[\s\S]*?style="--nutr-delay: [\d.]+s"/);
});
