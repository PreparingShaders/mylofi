import test from 'node:test';
import assert from 'node:assert/strict';

import {
    NEW_YEAR_GARLAND_HTML,
    NEW_YEAR_SANTA_HAT_HTML,
    parseStoredFlag,
} from '../../static/js/newyear.js';

test('New Year decorations provide hidden garland bulbs and a Santa hat', () => {
    assert.match(NEW_YEAR_GARLAND_HTML, /class="ny-garland" aria-hidden="true"/);
    assert.equal((NEW_YEAR_GARLAND_HTML.match(/class="ny-bulb /g) || []).length, 8);
    assert.match(NEW_YEAR_GARLAND_HTML, /ny-garland__wire/);
    assert.match(NEW_YEAR_SANTA_HAT_HTML, /class="ny-santa-hat" aria-hidden="true"/);
    assert.match(NEW_YEAR_SANTA_HAT_HTML, /ny-hat-red/);
});

test('cached New Year feature flag parses only explicit values', () => {
    assert.equal(parseStoredFlag('1'), true);
    assert.equal(parseStoredFlag('true'), true);
    assert.equal(parseStoredFlag('0'), false);
    assert.equal(parseStoredFlag('false'), false);
    assert.equal(parseStoredFlag(null), null);
    assert.equal(parseStoredFlag(''), null);
});
