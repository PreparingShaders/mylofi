import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (relativePath) => readFileSync(resolve(ROOT, relativePath), 'utf8');
const exists = (relativePath) => existsSync(resolve(ROOT, relativePath));

const manifest = JSON.parse(read('static/dist/manifest.json'));
const html = read('static/index.html');
const sw = read('static/sw.js');
const pwaManifest = JSON.parse(read('static/manifest.json'));

test('hashed frontend bundles exist and are referenced by generated index.html', () => {
    assert.match(manifest.buildId, /^[0-9a-f]{12}$/);
    assert.match(manifest.css, /^\/static\/dist\/css\/app-[0-9a-f]{10}\.css$/);
    assert.match(manifest.app, /^\/static\/dist\/js\/app-[A-Z0-9]+\.js$/);
    assert.match(manifest.admin, /^\/static\/dist\/js\/admin-[A-Z0-9]+\.js$/);
    for (const url of [manifest.css, manifest.app, manifest.admin, ...manifest.lazy]) {
        assert.ok(exists(url.slice(1)), `missing built asset ${url}`);
        assert.ok(statSync(resolve(ROOT, url.slice(1))).size > 0, `empty asset ${url}`);
    }

    assert.match(html, new RegExp(`<link rel="stylesheet" href="${manifest.css}">`));
    assert.match(html, new RegExp(`<script type="module" src="${manifest.app}"></script>`));
    assert.match(html, new RegExp(`<meta name="app-build" content="${manifest.buildId}">`));
    assert.doesNotMatch(html, /__[A-Z0-9_]+__/);
    assert.doesNotMatch(html, /tailwind\.browser\.js|cdn\.tailwindcss\.com/);
    assert.doesNotMatch(html, /<script[^>]+telegram-web-app\.js/);
    assert.doesNotMatch(html, /\?v=/);
});

test('shell precache is split from lazy admin and Telegram assets', () => {
    assert.equal(manifest.lazy.includes(manifest.admin), true);
    assert.equal(manifest.shell.includes(manifest.admin), false);
    assert.equal(manifest.shell.some((url) => url.includes('/admin')), false);
    assert.equal(manifest.shell.some((url) => url.includes('telegram-web-app')), false);
    assert.equal(manifest.shell.some((url) => url.includes('tailwind')), false);
    assert.ok(manifest.shell.includes('/'));
    assert.ok(manifest.shell.includes('/static/index.html'));
    assert.ok(manifest.shell.includes(manifest.css));
    assert.ok(manifest.shell.includes(manifest.app));
    for (const url of manifest.shell) {
        if (url === '/') {
            assert.ok(exists('static/index.html'));
        } else {
            assert.ok(exists(url.slice(1)), `missing shell asset ${url}`);
        }
    }

    assert.match(sw, new RegExp(`const BUILD_ID = '${manifest.buildId}';`));
    assert.match(sw, /const SHELL_CACHE = `mylofi-shell-\$\{BUILD_ID\}`;/);
    assert.match(sw, /const RUNTIME_CACHE = `mylofi-runtime-\$\{BUILD_ID\}`;/);
    assert.doesNotMatch(sw, /__[A-Z0-9_]+__/);
    assert.doesNotMatch(sw, /\/static\/js\/admin|telegram-web-app\.js|tailwind\.browser\.js/);
    assert.match(sw, /mylofi-shell-\$\{BUILD_ID\}/);
    // Cache rotation is driven by the content-derived build id, not a manual vN.
    assert.doesNotMatch(sw, /mylofi-(shell|runtime|catalog)-v\d+/);
});

test('PWA manifest lists real screenshots for the install prompt', () => {
    assert.ok(Array.isArray(pwaManifest.screenshots) && pwaManifest.screenshots.length >= 3);
    for (const shot of pwaManifest.screenshots) {
        assert.match(shot.src, /^\/static\/images\/(Black|White)\/[a-z]+\/\d+\.webp$/);
        assert.match(shot.sizes, /^\d+x\d+$/);
        assert.equal(shot.type, 'image/webp');
        assert.equal(shot.form_factor, 'narrow');
        assert.ok(shot.label && shot.label.length > 0);
        assert.ok(exists(shot.src.slice(1)), `missing screenshot ${shot.src}`);
        assert.ok(statSync(resolve(ROOT, shot.src.slice(1))).size > 0);
    }
});

test('compiled CSS contains Tailwind utilities used by the shell', () => {
    const css = read(manifest.css.slice(1));
    for (const token of ['.fixed{', '.flex{', '.min-h-screen{', '.grid-cols-2{', '.bg-lime-500{', '.dark\\:bg-zinc-900']) {
        assert.ok(css.includes(token), `compiled CSS is missing ${token}`);
    }
    assert.ok(css.includes('.glass{'));
    assert.ok(css.includes('@font-face'));
});
