import test from 'node:test';
import assert from 'node:assert/strict';

const storage = new Map();
const cssVars = new Map();
const classes = new Set();
let meta = { content: '', setAttribute(name, value) { this[name] = value; } };

globalThis.localStorage = {
    getItem(key) { return storage.has(key) ? storage.get(key) : null; },
    setItem(key, value) { storage.set(key, String(value)); },
    removeItem(key) { storage.delete(key); },
};
globalThis.document = {
    documentElement: {
        classList: {
            add(name) { classes.add(name); },
            remove(name) { classes.delete(name); },
            toggle(name, force) {
                if (force) classes.add(name);
                else classes.delete(name);
            },
            contains(name) { return classes.has(name); },
        },
        style: {
            setProperty(name, value) { cssVars.set(name, value); },
            removeProperty(name) { cssVars.delete(name); },
        },
    },
    querySelector(selector) {
        return selector.includes('theme-color') ? meta : null;
    },
    addEventListener() {},
    dispatchEvent() {},
};
globalThis.window = {
    location: { search: '', hash: '', href: 'https://mylofi.live/' },
    matchMedia: () => ({ matches: false, addEventListener() {} }),
    addEventListener() {},
    dispatchEvent() {},
};

const { Telegram } = await import('../../static/js/telegram.js');
const { Theme } = await import('../../static/js/theme.js');

function setLocation({ search = '', hash = '', href = 'https://mylofi.live/' } = {}) {
    window.location = { search, hash, href };
    window.Telegram = undefined;
}

test('getLinkCode parses query, link_ prefix, hash and start_param', () => {
    setLocation({ search: '?link_code=AB12CD34' });
    assert.equal(Telegram.getLinkCode(), 'AB12CD34');

    setLocation({ search: '?link_code=link_AB12CD34' });
    assert.equal(Telegram.getLinkCode(), 'AB12CD34');

    setLocation({ hash: '#tgWebAppStartParam=link_XY99' });
    assert.equal(Telegram.getLinkCode(), 'XY99');

    setLocation();
    window.Telegram = {
        WebApp: {
            initData: 'query_id=1&user=%7B%7D',
            initDataUnsafe: { start_param: 'link_ZZ77' },
        },
    };
    assert.equal(Telegram.isTelegramMiniApp(), true);
    assert.equal(Telegram.getInitData(), 'query_id=1&user=%7B%7D');
    assert.equal(Telegram.getLinkCode(), 'ZZ77');

    setLocation({ search: '?link_code=a!' });
    assert.equal(Telegram.getLinkCode(), '');
});

test('Telegram colorScheme applies only without an explicit theme preference', () => {
    storage.clear();
    Theme._telegramScheme = null;
    Theme.setTelegramScheme('dark');
    assert.equal(Theme.isDark(), true);
    assert.equal(meta.content, '#09090b');

    Theme.set('light');
    assert.equal(Theme.getMode(), 'light');
    assert.equal(Theme.isDark(), false);

    Theme.setTelegramScheme('dark');
    assert.equal(Theme.isDark(), false);

    Theme.set('system');
    assert.equal(Theme.isDark(), true);
    assert.equal(classes.has('dark'), true);

    Theme.setTelegramScheme('light');
    assert.equal(Theme.isDark(), false);
    assert.equal(classes.has('dark'), false);
});

test('init marks the document, applies safe-area CSS vars and theme', () => {
    storage.clear();
    classes.clear();
    cssVars.clear();
    Theme._telegramScheme = null;

    let ready = false;
    let expanded = false;
    let swipesDisabled = false;
    let themeHandler = null;
    window.Telegram = {
        WebApp: {
            initData: 'query_id=1',
            colorScheme: 'dark',
            safeAreaInset: { top: 10, bottom: 5, left: 1, right: 2 },
            contentSafeAreaInset: { top: 2, bottom: 0, left: 0, right: 3 },
            ready() { ready = true; },
            expand() { expanded = true; },
            disableVerticalSwipes() { swipesDisabled = true; },
            onEvent(name, handler) { if (name === 'themeChanged') themeHandler = handler; },
        },
    };

    Telegram.init();

    assert.equal(ready, true);
    assert.equal(expanded, true);
    assert.equal(swipesDisabled, true);
    assert.equal(classes.has('is-telegram-miniapp'), true);
    assert.equal(cssVars.get('--tg-safe-area-top'), '12px');
    assert.equal(cssVars.get('--tg-safe-area-bottom'), '5px');
    assert.equal(cssVars.get('--tg-safe-area-left'), '1px');
    assert.equal(cssVars.get('--tg-safe-area-right'), '5px');
    assert.equal(Theme.isDark(), true);

    window.Telegram.WebApp.colorScheme = 'light';
    themeHandler();
    assert.equal(Theme.isDark(), false);
});
