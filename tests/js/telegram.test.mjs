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
    const handlers = {};
    window.Telegram = {
        WebApp: {
            initData: 'query_id=1',
            colorScheme: 'dark',
            isFullscreen: true,
            safeAreaInset: { top: 10, bottom: 5, left: 1, right: 2 },
            contentSafeAreaInset: { top: 2, bottom: 0, left: 0, right: 3 },
            ready() { ready = true; },
            expand() { expanded = true; },
            disableVerticalSwipes() { swipesDisabled = true; },
            onEvent(name, handler) { handlers[name] = handler; },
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

    // Leaving fullscreen removes the top inset (the native header takes over),
    // even if the client still reports device insets; entering it restores it.
    window.Telegram.WebApp.isFullscreen = false;
    handlers.fullscreenChanged();
    assert.equal(cssVars.get('--tg-safe-area-top'), '0px');
    assert.equal(cssVars.get('--tg-safe-area-bottom'), '5px');

    window.Telegram.WebApp.isFullscreen = true;
    handlers.fullscreenChanged();
    assert.equal(cssVars.get('--tg-safe-area-top'), '12px');

    window.Telegram.WebApp.colorScheme = 'light';
    handlers.themeChanged();
    assert.equal(Theme.isDark(), false);
});

test('standard Telegram mode does not add a top safe-area strip', () => {
    storage.clear();
    classes.clear();
    cssVars.clear();
    Telegram._initialized = false;

    window.Telegram = {
        WebApp: {
            initData: 'query_id=1',
            colorScheme: 'light',
            isFullscreen: false,
            safeAreaInset: { top: 47, bottom: 34, left: 0, right: 0 },
            contentSafeAreaInset: { top: 0, bottom: 0, left: 0, right: 0 },
            ready() {},
            expand() {},
            onEvent() {},
        },
    };

    Telegram.init();

    assert.equal(cssVars.get('--tg-safe-area-top'), '0px');
    assert.equal(cssVars.get('--tg-safe-area-bottom'), '34px');
});

test('ensureSdk loads the SDK only when Telegram launch markers are present', async () => {
    // Regular browser: no script request, resolves immediately.
    setLocation();
    Telegram._sdkPromise = null;
    assert.equal(await Telegram.ensureSdk(), false);

    // Telegram launch (hash marker) without the SDK: inject the self-hosted
    // script once and wait for it to provide window.Telegram.WebApp.
    const appended = [];
    const originalHead = document.head;
    const hadCreateElement = Object.prototype.hasOwnProperty.call(document, 'createElement');
    const originalCreateElement = document.createElement;
    document.head = {
        appendChild(el) {
            appended.push(el);
            return el;
        },
    };
    document.createElement = (tag) => ({
        tagName: String(tag).toUpperCase(),
        src: '',
        async: false,
    });
    window.location = {
        search: '',
        hash: '#tgWebAppData=query_id%3D1',
        href: 'https://mylofi.live/#tgWebAppData=query_id%3D1',
    };
    Telegram._sdkPromise = null;

    const loading = Telegram.ensureSdk(1000);
    assert.equal(appended.length, 1);
    assert.equal(appended[0].tagName, 'SCRIPT');
    assert.equal(appended[0].src, '/static/js/telegram-web-app.js');
    assert.equal(appended[0].async, true);

    // Concurrent calls share one in-flight request.
    const second = Telegram.ensureSdk(1000);
    assert.equal(appended.length, 1);

    window.Telegram = { WebApp: { initData: 'query_id=1' } };
    appended[0].onload();
    assert.equal(await loading, true);
    assert.equal(await second, true);

    // Cleanup mocked DOM hooks.
    delete document.createElement;
    if (hadCreateElement) document.createElement = originalCreateElement;
    document.head = originalHead;
    window.Telegram = undefined;
    Telegram._sdkPromise = null;
});

test('requests fullscreen only on mobile Telegram 8.0+ clients', () => {
    const runInit = ({ platform, supportsFullscreen = true }) => {
        Telegram._initialized = false;
        let requested = 0;
        window.Telegram = {
            WebApp: {
                initData: 'query_id=1',
                colorScheme: 'dark',
                platform,
                safeAreaInset: { top: 0, bottom: 0, left: 0, right: 0 },
                contentSafeAreaInset: { top: 0, bottom: 0, left: 0, right: 0 },
                ready() {},
                expand() {},
                isVersionAtLeast(version) { return supportsFullscreen && version === '8.0'; },
                requestFullscreen() { requested += 1; },
                onEvent() {},
            },
        };
        Telegram.init();
        return requested;
    };

    assert.equal(runInit({ platform: 'ios' }), 1);
    assert.equal(runInit({ platform: 'android' }), 1);
    assert.equal(runInit({ platform: 'android_x' }), 1);
    assert.equal(runInit({ platform: 'ios', supportsFullscreen: false }), 0);
    assert.equal(runInit({ platform: 'tdesktop' }), 0);
    assert.equal(runInit({ platform: 'weba' }), 0);
});
