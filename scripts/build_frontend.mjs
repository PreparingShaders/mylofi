#!/usr/bin/env node
/**
 * Production frontend build for MyLofi.
 *
 * - compiles Tailwind ahead of time and minifies it together with styles.css
 * - bundles/minifies the ES-module app (admin stays a lazy dynamic chunk)
 * - writes content-hashed files into static/dist/
 * - generates static/index.html and static/sw.js with hashed URLs and a
 *   content-derived cache/build id, so no manual version bumps are needed
 * - writes static/dist/manifest.json for verification and tooling
 *
 * Usage: npm run build
 */
import { createHash } from 'node:crypto';
import {
    existsSync,
    mkdirSync,
    readFileSync,
    readdirSync,
    rmSync,
    statSync,
    writeFileSync,
} from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import esbuild from 'esbuild';
import postcss from 'postcss';
import tailwindcss from 'tailwindcss';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const STATIC = join(ROOT, 'static');
const DIST = join(STATIC, 'dist');
const JS_OUT = join(DIST, 'js');
const CSS_OUT = join(DIST, 'css');

// Tailwind content globs and esbuild entry points are relative to the project.
process.chdir(ROOT);

const tailwindConfig = (await import('../tailwind.config.cjs')).default;

function sha(data, length = 10) {
    return createHash('sha256').update(data).digest('hex').slice(0, length);
}

function toPosix(value) {
    return value.split('\\').join('/');
}

function walkFiles(dir, predicate = () => true) {
    if (!existsSync(dir)) return [];
    const out = [];
    for (const entry of readdirSync(dir).sort()) {
        const full = join(dir, entry);
        const stats = statSync(full);
        if (stats.isDirectory()) {
            out.push(...walkFiles(full, predicate));
        } else if (predicate(full)) {
            out.push(full);
        }
    }
    return out;
}

async function buildCss() {
    const result = await postcss([
        tailwindcss(tailwindConfig),
    ]).process('@tailwind base;\n@tailwind components;\n@tailwind utilities;', {
        from: undefined,
    });
    const custom = readFileSync(join(STATIC, 'css', 'styles.css'), 'utf8');
    const combined = `${result.css}\n${custom}`;
    const minified = await esbuild.transform(combined, {
        loader: 'css',
        minify: true,
        legalComments: 'none',
    });
    const css = minified.code;
    const publicUrl = `/static/dist/css/app-${sha(css)}.css`;
    writeFileSync(join(ROOT, publicUrl.slice(1)), css, 'utf8');
    return { publicUrl, bytes: Buffer.byteLength(css) };
}

async function buildJs() {
    const result = await esbuild.build({
        absWorkingDir: ROOT,
        entryPoints: {
            app: 'static/js/app.js',
            admin: 'static/js/admin.js',
        },
        outdir: 'static/dist',
        entryNames: 'js/[name]-[hash]',
        chunkNames: 'js/chunk-[hash]',
        bundle: true,
        splitting: true,
        format: 'esm',
        platform: 'browser',
        target: ['es2020'],
        minify: true,
        metafile: true,
        legalComments: 'none',
        logLevel: 'warning',
    });
    const outputs = result.metafile.outputs;
    const findEntry = (sourcePath) => Object.keys(outputs).find((key) => {
        const entry = outputs[key].entryPoint;
        return entry && toPosix(entry).replace(/^\.?\//, '') === sourcePath;
    });
    const appEntry = findEntry('static/js/app.js');
    const adminEntry = findEntry('static/js/admin.js');
    if (!appEntry || !adminEntry) {
        throw new Error('Could not locate app/admin bundle entries in esbuild metafile');
    }

    // Precache the app entry and all shared chunks, including the tiny dynamic
    // import facades used at startup (API/Camera), so the shell can boot fully
    // offline. The admin entry is a separate lazy bundle: regular users never
    // download it, and the service worker caches it on first admin visit.
    const publicUrl = (key) => `/${toPosix(key)}`;
    const allJsKeys = Object.keys(outputs).filter((key) => key.endsWith('.js')).sort();
    const shellJsKeys = allJsKeys.filter((key) => (
        key === appEntry || /\/chunk-[^/]+\.js$/.test(toPosix(key))
    ));
    const shellJsUrls = shellJsKeys.map(publicUrl).sort();
    const lazyJsUrls = allJsKeys
        .filter((key) => !shellJsKeys.includes(key))
        .map(publicUrl)
        .sort();
    const bytes = Object.values(outputs).reduce((sum, item) => sum + (item.bytes || 0), 0);

    return {
        appUrl: publicUrl(appEntry),
        adminUrl: publicUrl(adminEntry),
        shellJsUrls,
        lazyJsUrls,
        bytes,
    };
}

function shellExternalAssets() {
    const files = [
        ...walkFiles(join(STATIC, 'fonts'), (file) => file.endsWith('.woff2')),
        ...walkFiles(join(STATIC, 'icons'), (file) => /\.(png|svg)$/i.test(file)),
        ...walkFiles(join(STATIC, 'images', 'body-map'), (file) => file.endsWith('.svg')),
    ];
    return files
        .map((file) => `/static/${toPosix(relative(STATIC, file))}`)
        .sort();
}

function collectBuildIdInputs() {
    // Hash every source/static asset except generated outputs. This way any
    // change to a cached static file (font, icon, body-map, manifest, lazy
    // Telegram SDK, etc.) automatically changes the SW cache name.
    const paths = [];
    const visit = (dir) => {
        for (const entry of readdirSync(dir).sort()) {
            const full = join(dir, entry);
            const rel = toPosix(relative(STATIC, full));
            if (rel === 'dist' || rel === 'index.html' || rel === 'sw.js') continue;
            const stats = statSync(full);
            if (stats.isDirectory()) visit(full);
            else paths.push(full);
        }
    };
    visit(STATIC);
    const hash = createHash('sha256');
    for (const file of paths) {
        hash.update(toPosix(relative(STATIC, file)));
        hash.update('\0');
        hash.update(readFileSync(file));
        hash.update('\0');
    }
    return hash;
}

async function run() {
    rmSync(DIST, { recursive: true, force: true });
    mkdirSync(JS_OUT, { recursive: true });
    mkdirSync(CSS_OUT, { recursive: true });

    const [{ publicUrl: cssUrl, bytes: cssBytes }, js] = await Promise.all([
        buildCss(),
        buildJs(),
    ]);

    const staticAssets = shellExternalAssets();
    const shellAssets = Array.from(new Set([
        '/',
        '/static/index.html',
        '/static/manifest.json',
        cssUrl,
        ...js.shellJsUrls,
        ...staticAssets,
    ]));

    const indexTemplate = readFileSync(join(STATIC, 'index.template.html'), 'utf8');
    const swTemplate = readFileSync(join(STATIC, 'sw.template.js'), 'utf8');

    // The build id depends on generated bundles and every non-generated static
    // asset, so the service worker's precache and runtime caches rotate on any
    // deploy without touching a handwritten version constant.
    const idHash = collectBuildIdInputs();
    idHash.update(readFileSync(join(ROOT, 'tailwind.config.cjs')));
    idHash.update(readFileSync(join(ROOT, 'scripts', 'build_frontend.mjs')));
    idHash.update(readFileSync(join(STATIC, 'index.template.html')));
    idHash.update(readFileSync(join(STATIC, 'sw.template.js')));
    idHash.update(cssUrl);
    idHash.update(js.appUrl);
    idHash.update(JSON.stringify(js.lazyJsUrls));
    const buildId = idHash.digest('hex').slice(0, 12);

    const manifest = {
        buildId,
        css: cssUrl,
        app: js.appUrl,
        admin: js.adminUrl,
        lazy: js.lazyJsUrls,
        shell: shellAssets,
    };
    // Write manifest before the final hash input so it stays reproducible: it
    // does not include its own hash, only content-derived values.
    writeFileSync(
        join(DIST, 'manifest.json'),
        `${JSON.stringify(manifest, null, 2)}\n`,
        'utf8',
    );

    const replaceTokens = (template, tokens, name) => {
        let out = template;
        for (const [token, value] of Object.entries(tokens)) {
            if (!out.includes(token)) {
                throw new Error(`${name} is missing token ${token}`);
            }
            out = out.split(token).join(value);
        }
        const leftover = out.match(/__[A-Z0-9_]+__/);
        if (leftover) throw new Error(`${name} has unresolved token ${leftover[0]}`);
        return out;
    };

    const html = replaceTokens(indexTemplate, {
        __APP_CSS_URL__: cssUrl,
        __APP_JS_URL__: js.appUrl,
        __BUILD_ID__: buildId,
    }, 'index.template.html');
    writeFileSync(join(STATIC, 'index.html'), html, 'utf8');

    const sw = replaceTokens(swTemplate, {
        __BUILD_ID__: buildId,
        __APP_CSS_URL__: cssUrl,
        __SHELL_ASSETS_JSON__: JSON.stringify(shellAssets, null, 2),
    }, 'sw.template.js');
    writeFileSync(join(STATIC, 'sw.js'), sw, 'utf8');

    console.log(`[build] build id: ${buildId}`);
    console.log(`[build] css: ${cssUrl} (${(cssBytes / 1024).toFixed(1)} KB)`);
    console.log(`[build] app: ${js.appUrl} (js total ${(js.bytes / 1024).toFixed(1)} KB)`);
    console.log(`[build] admin (lazy): ${js.adminUrl}`);
    console.log(`[build] shell precache: ${shellAssets.length} assets`);
}

await run();
