/**
 * Browser-side error reporter feeding the admin "Ошибки" log.
 *
 * Reports uncaught JavaScript errors, unhandled promise rejections and - via
 * the API client - failed network requests and HTTP 5xx answers. Everything is
 * best-effort: requests are fire-and-forget, deduplicated per error key and
 * capped per page session so a flapping network cannot flood the server or
 * the user's console.
 *
 * When the network is down the report itself cannot be sent, so failed reports
 * are kept in a small localStorage queue and flushed on the `online` event or
 * after the next successful API response. That is what makes a real network
 * outage visible in the admin log once connectivity returns.
 */

const MAX_PER_SESSION = 30;
const MAX_PENDING = 20;
const DEDUPE_WINDOW_MS = 60_000;
const MAX_TRACKED_KEYS = 120;
const PENDING_KEY = 'mylofi_pending_error_reports';

const GLOBAL_KEY = '__mylofiErrorReporterState';
const recentKeys = new Map();
let sentCount = 0;
let initialized = false;
let flushing = false;
let memoryPending = [];

function getState() {
    if (!window[GLOBAL_KEY]) {
        window[GLOBAL_KEY] = { installed: false };
    }
    return window[GLOBAL_KEY];
}

function endpointUrl() {
    return `${window.location.origin}/api/v1/errors/client`;
}

function shouldSend(key) {
    if (sentCount >= MAX_PER_SESSION) return false;
    const now = Date.now();
    const last = recentKeys.get(key);
    if (last && now - last < DEDUPE_WINDOW_MS) return false;
    if (recentKeys.size >= MAX_TRACKED_KEYS) {
        // Drop the oldest half so the map cannot grow forever.
        const entries = Array.from(recentKeys.entries()).sort((a, b) => a[1] - b[1]);
        entries.slice(0, Math.floor(entries.length / 2)).forEach(([entryKey]) => recentKeys.delete(entryKey));
    }
    recentKeys.set(key, now);
    return true;
}

function safeText(value, limit) {
    if (value === null || value === undefined) return null;
    const text = String(value).trim();
    if (!text) return null;
    return text.length > limit ? `${text.slice(0, limit)}…` : text;
}

function getPending() {
    try {
        const raw = localStorage.getItem(PENDING_KEY);
        if (!raw) return memoryPending;
        const parsed = JSON.parse(raw);
        if (!Array.isArray(parsed)) return memoryPending;
        memoryPending = parsed.filter((entry) => entry && entry.payload && entry.key);
        return memoryPending;
    } catch (error) {
        return memoryPending;
    }
}

function savePending(list) {
    const trimmed = list.slice(-MAX_PENDING);
    memoryPending = trimmed;
    try {
        if (trimmed.length) localStorage.setItem(PENDING_KEY, JSON.stringify(trimmed));
        else localStorage.removeItem(PENDING_KEY);
    } catch (error) {
        // Storage unavailable (private mode / quota) - the in-memory copy lives
        // until this page is closed.
    }
}

function enqueuePending(entry) {
    const list = getPending();
    if (list.some((item) => item.key === entry.key)) return;
    list.push({ key: entry.key, payload: entry.payload, ts: Date.now() });
    savePending(list);
}

async function sendReport(payload) {
    try {
        const response = await fetch(endpointUrl(), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
            credentials: 'include',
            keepalive: true,
        });
        // Any well-formed HTTP answer means the report reached the server;
        // only 5xx looks like a temporary outage worth retrying.
        return response.status < 500;
    } catch (error) {
        return false;
    }
}

/** Retry queued reports; safe to call at any time, a no-op when the queue is empty. */
export async function flushPendingReports() {
    if (flushing) return;
    const pending = getPending();
    if (!pending.length) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    flushing = true;
    try {
        const remaining = [];
        for (const entry of pending) {
            const delivered = await sendReport(entry.payload);
            if (!delivered) {
                // Give up after a few attempts so one permanently broken report
                // cannot make every API response retry it forever.
                const attempts = Number(entry.attempts || 0) + 1;
                if (attempts < 3) remaining.push({ ...entry, attempts });
            }
        }
        savePending(remaining);
    } finally {
        flushing = false;
    }
}

/**
 * Send one error report to the server (or queue it when offline).
 *
 * @param {object} report
 * @param {'network'|'timeout'|'http'|'js'|'unhandled_rejection'|'websocket'|'other'} report.kind
 * @param {string} report.message
 * @param {string} [report.stack]
 * @param {string} [report.path]   API endpoint or page route
 * @param {string} [report.url]    Full URL when available
 * @param {string} [report.method]
 * @param {number} [report.statusCode]
 * @param {object} [report.context]
 */
export function reportClientError(report = {}) {
    try {
        if (!report || !report.message) return;
        const path = safeText(report.path, 255);
        // Never report failures of the reporter endpoint itself: that would loop.
        if (path && path.includes('/errors/client')) return;

        const kind = safeText(report.kind, 40) || 'other';
        const method = safeText(report.method, 10);
        const statusCode = Number.isFinite(Number(report.statusCode)) ? Number(report.statusCode) : null;
        const message = safeText(report.message, 2000);
        if (!message) return;

        const dedupeKey = [kind, method || '', path || '', statusCode || '', message.slice(0, 120)].join('|');
        if (!shouldSend(dedupeKey)) return;

        const context = {
            ...(report.context && typeof report.context === 'object' ? report.context : {}),
            online: typeof navigator !== 'undefined' ? navigator.onLine : null,
            page: window.location.pathname + window.location.hash,
            viewport: `${window.innerWidth}x${window.innerHeight}`,
        };

        const payload = {
            kind,
            message,
            stack: safeText(report.stack, 6000),
            path,
            url: safeText(report.url, 500),
            method,
            status_code: statusCode,
            context,
        };
        const entry = { key: dedupeKey, payload };

        sentCount += 1;
        if (typeof navigator !== 'undefined' && navigator.onLine === false) {
            enqueuePending(entry);
            return;
        }
        sendReport(payload).then((delivered) => {
            if (!delivered) enqueuePending(entry);
            else flushPendingReports();
        }).catch(() => {
            enqueuePending(entry);
        });
    } catch (error) {
        // Reporting must never break the caller.
    }
}

export function initErrorReporter() {
    const state = getState();
    if (state.installed || initialized) return;
    initialized = true;
    state.installed = true;

    window.addEventListener('error', (event) => {
        // Resource load failures (img/script) arrive here with a non-window
        // target and no message; they are not actionable JS errors.
        if (event.target && event.target !== window) return;
        const error = event.error;
        reportClientError({
            kind: 'js',
            message: event.message || (error && error.message) || 'Неизвестная ошибка скрипта',
            stack: error && error.stack ? error.stack : null,
            path: `${window.location.pathname}${window.location.hash}`,
            url: event.filename || null,
            context: {
                line: event.lineno || null,
                column: event.colno || null,
            },
        });
    });

    window.addEventListener('unhandledrejection', (event) => {
        const reason = event.reason;
        let message = 'Необработанный promise rejection';
        let stack = null;
        if (reason instanceof Error) {
            message = reason.message || reason.name || message;
            stack = reason.stack || null;
        } else if (typeof reason === 'string') {
            message = reason;
        } else if (reason !== undefined && reason !== null) {
            try {
                message = JSON.stringify(reason).slice(0, 500);
            } catch (error) {
                message = String(reason);
            }
        }
        reportClientError({
            kind: 'unhandled_rejection',
            message,
            stack,
            path: `${window.location.pathname}${window.location.hash}`,
        });
    });

    window.addEventListener('online', () => {
        flushPendingReports();
    });
    // Boot-time flush: reports queued in a previous offline session go out as
    // soon as the app starts with connectivity.
    window.setTimeout(() => flushPendingReports(), 1500);
}
