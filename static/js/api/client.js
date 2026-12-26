/**
 * The REST client: response normalisation, the offline write queue and its
 * replay, the read cache, the request pipeline with timeout and the
 * 401-refresh-retry flow, plus the thin get/post/patch/delete helpers.
 */
import { SyncEngine } from '../sync.js';
import { Utils } from '../utils.js';
import { flushPendingReports, reportClientError } from '../errorReporter.js';
import {
    API_BASE,
    TOKEN_EXPIRY_SKEW_MS,
    OFFLINE_QUEUE_KEY,
    OFFLINE_MESSAGE,
    QUEUEABLE_METHODS,
    DEFAULT_REQUEST_TIMEOUT_MS,
    UPLOAD_TIMEOUT_MS,
    AI_PREVIEW_TIMEOUT_MS,
    READ_CACHE_PREFIX,
    READ_CACHE_MAX_AGE_MS,
    READ_CACHE_MAX_ENTRY_BYTES,
    READ_CACHE_TOTAL_BYTES,
    READ_CACHE_RELATIONSHIPS,
} from './constants.js';
import { RealtimeSocket } from './realtime.js';

export class APIClient {
    constructor() {
        this.baseURL = API_BASE;
        this.refreshPromise = null;
        this.processingQueue = false;
        this.itemResolver = null;
        this.onItemSynced = null;
        // In-flight GET request deduplication
        this._inflightGet = new Map();
        // Background read-cache revalidation (see revalidateReadCache)
        this._revalidating = new Map();
        this._lastRevalidatedAt = new Map();
    }

    getHeaders(accessToken, isFormData = false) {
        const headers = {};
        if (accessToken) {
            headers['Authorization'] = `Bearer ${accessToken}`;
        }
        if (!isFormData) {
            headers['Content-Type'] = 'application/json';
        }
        return headers;
    }
    
    async handleResponse(response) {
        const contentType = response.headers.get('content-type');
        const isJSON = contentType && contentType.includes('application/json');
        let data;
        try {
            data = isJSON ? await response.json() : await response.text();
        } catch (parseError) {
            console.error('[API] Failed to parse response body:', parseError);
            data = null;
        }
        
        if (!response.ok) {
            let message = `HTTP ${response.status} ${response.statusText || ''}`.trim();
            const detail = data?.detail;
            if (typeof data === 'string' && data.trim()) {
                message = data.trim().slice(0, 200);
            } else if (Array.isArray(detail) && detail.length) {
                // FastAPI 422: [{loc, msg, ...}] — show the first readable
                // message instead of a JSON blob / "[object Object]".
                const first = detail[0];
                message = first?.msg || first?.message || message;
            } else if (detail && typeof detail === 'object') {
                // Tier gates answer with a structured detail: use its human
                // message, not the JSON blob, so toasts and auth banners read
                // normally.
                message = detail.message || detail.code || message;
            } else if (typeof detail === 'string' && detail) {
                message = detail;
            } else if (data?.message) {
                message = data.message;
            }

            const error = new Error(message);
            error.status = response.status;
            // Keep structured tier detail on `error.detail`, while making
            // `error.data.detail` a human-readable string for legacy callers
            // that pass it straight into a toast.
            if (data && typeof data === 'object' && detail !== undefined && typeof detail !== 'string') {
                error.data = { ...data, detail: message };
            } else {
                error.data = data;
            }
            error.detail = detail && typeof detail === 'object' && !Array.isArray(detail) ? detail : null;
            error.isTierLimit = Boolean(
                error.detail && ['quota_exceeded', 'premium_required'].includes(error.detail.code)
            );

            // 429 is a normal, well-formed server answer. Keep the retry hint
            // on the error so the UI can say "through N seconds" instead of
            // falling back to a generic network failure.
            if (response.status === 429) {
                const retryAfter = Number(response.headers.get('retry-after'));
                error.retryAfter = Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : null;
                if (!error.detail) {
                    message = error.retryAfter
                        ? `Слишком много запросов. Повторите через ${error.retryAfter} с.`
                        : 'Слишком много запросов. Попробуйте позже.';
                    error.message = message;
                }
            }

            // Detailed error logging for debugging mobile Safari issues
            console.error('[API] Request failed:', {
                status: response.status,
                statusText: response.statusText,
                url: response.url,
                method: response.method || 'unknown',
                responseData: data,
                errorMessage: message,
                timestamp: new Date().toISOString()
            });
            
            throw error;
        }
        
        return data;
    }
    
    normalizeError(error, method, url) {
        if (error?.name === 'TypeError' || error?.message === 'Failed to fetch') {
            const networkError = new Error(
                `Сеть недоступна (${method} ${url}). Проверьте подключение к интернету или адрес сервера.`
            );
            networkError.status = 0;
            networkError.isNetworkError = true;
            networkError.cause = error;
            return networkError;
        }
        return error;
    }

    isTimeoutError(error) {
        return error?.name === 'AbortError' || error?.isNetworkError === true && error?.status === 0 && error?.cause?.name === 'AbortError';
    }
    
    readQueue() {
        return SyncEngine.getPendingItems();
    }

    hasPendingRequests() {
        return SyncEngine.getPendingCount();
    }

    async enqueueRequest(method, endpoint, data, accessToken, options = {}) {
        const item = await SyncEngine.enqueue({
            method,
            endpoint,
            data: data ?? null,
            accessToken: accessToken ?? null,
            offlineSessionKey: options.offlineSessionKey ?? null,
            tempId: options.tempId ?? null,
            store: options.store ?? null,
            formData: options.formData ?? null,
            prepend: options.prepend || false,
            isSessionCreation: options.isSessionCreation ?? false,
        });
        this.invalidateReadCache(endpoint);
        console.log(`[API] Queued offline request: ${method} ${endpoint}`);
        return item;
    }

    isQueueable(method, data, isFormData) {
        return QUEUEABLE_METHODS.has(method) && !isFormData && data !== undefined;
    }

    // Attaches metadata to the most recently queued matching request
    markQueuedRequest(method, endpoint, extra) {
        return SyncEngine.markQueued(endpoint, method, extra);
    }

    static readCacheKey(endpoint) {
        // Include the account id so a cache entry can never leak from one user
        // to another even if the async cleanup after an account switch loses.
        let uid = 'anon';
        try {
            uid = localStorage.getItem('mylofi_user_id')
                || (window.App?.state?.user?.id != null ? String(window.App.state.user.id) : 'anon');
        } catch (error) {
            uid = 'anon';
        }
        return `${READ_CACHE_PREFIX}${uid}:${endpoint}`;
    }

    readCacheGet(endpoint) {
        try {
            const raw = localStorage.getItem(APIClient.readCacheKey(endpoint));
            if (!raw) return null;
            const entry = JSON.parse(raw);
            if (!entry || typeof entry !== 'object' || entry.data === undefined) return null;
            if (Date.now() - (entry.savedAt || 0) > READ_CACHE_MAX_AGE_MS) {
                localStorage.removeItem(APIClient.readCacheKey(endpoint));
                return null;
            }
            return entry.data;
        } catch (error) {
            console.warn('[API] Failed to read cache entry:', endpoint, error);
            return null;
        }
    }

    readCacheSet(endpoint, data) {
        if (data === undefined || data === null || typeof data !== 'object') return;
        let serialized;
        try {
            serialized = JSON.stringify({ savedAt: Date.now(), data });
        } catch (error) {
            return;
        }
        if (serialized.length > READ_CACHE_MAX_ENTRY_BYTES) return;
        try {
            const cacheKey = APIClient.readCacheKey(endpoint);
            let used = serialized.length;
            const evictable = this.listReadCacheKeys()
                .filter(key => key !== cacheKey)
                .map(key => ({ key, savedAt: this.readCacheSavedAt(key) }))
                .sort((a, b) => a.savedAt - b.savedAt);

            for (const entry of evictable) {
                if (used <= READ_CACHE_TOTAL_BYTES) break;
                used -= (localStorage.getItem(entry.key)?.length || 0);
                localStorage.removeItem(entry.key);
            }
            if (used > READ_CACHE_TOTAL_BYTES) return;

            localStorage.setItem(cacheKey, serialized);
        } catch (error) {
            console.warn('[API] Failed to persist cache entry:', endpoint, error);
        }
    }

    listReadCacheKeys() {
        const keys = [];
        try {
            for (let i = 0; i < localStorage.length; i += 1) {
                const key = localStorage.key(i);
                if (key?.startsWith(READ_CACHE_PREFIX)) keys.push(key);
            }
        } catch (error) {
            console.warn('[API] Failed to enumerate read cache:', error);
        }
        return keys;
    }

    readCacheSavedAt(cacheKey) {
        try {
            return JSON.parse(localStorage.getItem(cacheKey))?.savedAt || 0;
        } catch (error) {
            return 0;
        }
    }

    invalidateReadCache(endpoint) {
        const toResource = (item) => String(item).split('?')[0].replace(/^\/+/, '').split('/').slice(0, 2).join('/');
        const resource = toResource(endpoint);
        const related = new Set([resource, ...(READ_CACHE_RELATIONSHIPS[resource] || [])]);
        this.listReadCacheKeys().forEach((key) => {
            // Strip the user-id prefix ("<uid>:") before comparing resources.
            const endpointPart = key.slice(READ_CACHE_PREFIX.length).replace(/^[^:]*:/, '');
            if (related.has(toResource(endpointPart))) {
                localStorage.removeItem(key);
            }
        });
    }

    async getWithReadCache(endpoint, accessToken = null, options = {}) {
        const { cacheFirst = false } = options || {};
        if (typeof navigator !== 'undefined' && navigator.onLine === false) {
            const offlineData = this.readCacheGet(endpoint);
            if (offlineData !== null) {
                console.log(`[API] Serving "${endpoint}" from read cache (offline)`);
                return offlineData;
            }
        }

        // Cache-first path for first paint on cold starts: return the stored
        // answer immediately and refresh it in the background. The caller gets
        // an instant skeleton-free render; `mylofi:cache-updated` asks the app
        // to re-render once fresher data lands.
        if (cacheFirst) {
            const cached = this.readCacheGet(endpoint);
            if (cached !== null) {
                this.revalidateReadCache(endpoint, accessToken);
                return cached;
            }
        }

        try {
            const data = await this.request('GET', endpoint, null, accessToken);
            this.readCacheSet(endpoint, data);
            return data;
        } catch (error) {
            // An invalidated session must never be masked by stale cached data.
            if (error?.authInvalidated) throw error;
            const cachedData = this.readCacheGet(endpoint);
            if (cachedData !== null) {
                console.warn(`[API] Serving "${endpoint}" from read cache after failed request`);
                return cachedData;
            }
            throw error;
        }
    }

    /**
     * Refresh a cached GET in the background without blocking the UI.
     *
     * Failures are deliberately silent: the screen is already readable from
     * cache, so a dead or sleeping link must not paint an error state or spam
     * the admin error log. When the fresh payload differs from the cached one
     * the app receives `mylofi:cache-updated` with the endpoint and decides
     * whether the currently visible page should be re-rendered.
     */
    revalidateReadCache(endpoint, accessToken = null) {
        // Without a token there is no authenticated refresh to make; the
        // cookie-only boot path shows cached UI and waits for /auth/refresh
        // to install a token before revalidating.
        if (!accessToken) return;
        if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
        const key = `${endpoint}:${accessToken || 'no-token'}`;
        if (this._revalidating.has(key)) return;
        const now = Date.now();
        const last = this._lastRevalidatedAt.get(key) || 0;
        const MIN_REVALIDATE_INTERVAL_MS = 3000;
        if (now - last < MIN_REVALIDATE_INTERVAL_MS) return;
        this._lastRevalidatedAt.set(key, now);

        const cacheKey = APIClient.readCacheKey(endpoint);
        let rawBefore = null;
        try {
            rawBefore = localStorage.getItem(cacheKey);
        } catch (error) {
            rawBefore = null;
        }
        if (!rawBefore) return;
        let beforeData = null;
        try {
            const entry = JSON.parse(rawBefore);
            beforeData = entry && typeof entry === 'object' && 'data' in entry ? entry.data : null;
        } catch (error) {
            beforeData = null;
        }

        const run = this.request('GET', endpoint, null, accessToken, false, true, null, false, { reportErrors: false })
            .then((data) => {
                let rawNow = null;
                try {
                    rawNow = localStorage.getItem(cacheKey);
                } catch (error) {
                    rawNow = null;
                }
                // The cache disappeared while the request was in flight
                // (mutation, logout, account switch): the answer is stale by
                // definition and must not resurrect removed data.
                if (!rawNow) return;
                let changed = true;
                try {
                    changed = JSON.stringify(beforeData) !== JSON.stringify(data);
                } catch (error) {
                    changed = true;
                }
                this.readCacheSet(endpoint, data);
                if (changed && typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
                    try {
                        window.dispatchEvent(new CustomEvent('mylofi:cache-updated', { detail: { endpoint } }));
                    } catch (error) {
                        // CustomEvent is unavailable in non-browser test hosts.
                    }
                }
            })
            .catch(() => {});
        this._revalidating.set(key, run);
        run.finally(() => {
            if (this._revalidating.get(key) === run) this._revalidating.delete(key);
        });
    }

    /**
     * Deduplicated GET request: if the same endpoint is already being fetched,
     * return the existing promise instead of making a duplicate request.
     */
    async dedupeGet(endpoint, accessToken = null, options = {}) {
        const { cacheFirst = false } = options || {};
        if (cacheFirst) {
            const cached = this.readCacheGet(endpoint);
            if (cached !== null) {
                this.revalidateReadCache(endpoint, accessToken);
                return cached;
            }
        }
        // Only deduplicate GET requests with the same endpoint and token
        const cacheKey = `${endpoint}:${accessToken || 'no-token'}`;
        
        if (this._inflightGet.has(cacheKey)) {
            console.log(`[API] Deduplicating GET request for "${endpoint}"`);
            return this._inflightGet.get(cacheKey);
        }

        const promise = this.getWithReadCache(endpoint, accessToken, options).finally(() => {
            this._inflightGet.delete(cacheKey);
        });

        this._inflightGet.set(cacheKey, promise);
        return promise;
    }

    async replayQueuedItem(item) {
        // Always use the live session token. Tokens used to be persisted with
        // each queue item, so a queue left by account A was replayed with A's
        // token after account B signed in on the same device.
        const accessToken = window.App?.state?.tokens?.access || null;
        if (!accessToken) {
            const authError = new Error('No active session for queued request');
            authError.status = 401;
            authError.authInvalidated = true;
            throw authError;
        }
        let data = item.payload ?? item.data ?? null;
        const isFormData = Boolean(item.isFormData || item.formData);

        if (isFormData && item.formData) {
            const fd = new FormData();
            const storedBlob = item.formData.blob;
            const filename = item.formData.filename || 'photo.webp';
            const mimeType = item.formData.mimeType || 'image/webp';

            console.log('[API] Replaying FormData item:', {
                endpoint: item.endpoint,
                hasBlob: !!storedBlob,
                blobType: typeof storedBlob,
                isString: typeof storedBlob === 'string',
                blobSize: storedBlob?.size,
                isBlobInstance: storedBlob instanceof Blob,
                filename,
                mimeType,
                fieldsKeys: Object.keys(item.formData.fields || {}),
            });

            let blobToUse = null;
            
            // New format: Base64 string (data URL or raw base64)
            if (typeof storedBlob === 'string' && storedBlob.length > 0) {
                try {
                    blobToUse = Utils.base64ToBlob(storedBlob, mimeType);
                    console.log('[API] Reconstructed Blob from Base64:', { size: blobToUse.size, type: blobToUse.type });
                } catch (reconstructError) {
                    console.error('[API] Failed to reconstruct Blob from Base64:', reconstructError);
                }
            }
            // Old format: Blob instance (should work directly)
            else if (storedBlob instanceof Blob && storedBlob.size > 0) {
                blobToUse = storedBlob;
            }
            // Legacy corrupted format: plain object from structured clone
            else if (storedBlob && typeof storedBlob === 'object' && storedBlob.size > 0) {
                try {
                    blobToUse = new Blob([storedBlob], { type: storedBlob.type || mimeType });
                    console.warn('[API] Reconstructed Blob from plain object (legacy):', { size: blobToUse.size, type: blobToUse.type });
                } catch (reconstructError) {
                    console.error('[API] Failed to reconstruct Blob from plain object:', reconstructError);
                }
            } else {
                console.error('[API] Invalid or empty blob in queued item:', storedBlob);
            }

            if (blobToUse) {
                fd.append('file', blobToUse, filename);
            } else {
                console.error('[API] No valid blob to upload, request will likely fail');
            }

            const fields = item.formData.fields || {};
            for (const [key, value] of Object.entries(fields)) {
                if (value !== undefined && value !== null) fd.append(key, value);
            }

            console.log('[API] FormData entries for replay:', Array.from(fd.entries()));
            data = fd;
        }

        return this.request(item.method, item.endpoint, data, accessToken, isFormData, true);
    }

    async request(method, endpoint, data = null, accessToken = null, isFormData = false, skipEnqueue = false, timeoutMs = null, retriedAuth = false, requestOptions = {}) {
        const reportErrors = requestOptions?.reportErrors !== false;
        // Photo uploads are the most fragile path on mobile: a large blob
        // crossing a saturated or L3-blocked link can hang forever. Form
        // uploads therefore default to the strict 8s budget; everything else
        // keeps the roomier 10s default. Callers can still override.
        if (timeoutMs === null) {
            timeoutMs = isFormData ? UPLOAD_TIMEOUT_MS : DEFAULT_REQUEST_TIMEOUT_MS;
        }
        const url = `${this.baseURL}${endpoint}`;
        const headers = this.getHeaders(accessToken, isFormData);

        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

        const options = { method, headers, credentials: 'include', signal: controller.signal };
        if (data) {
            options.body = isFormData ? data : JSON.stringify(data);
        }

        let response;
        try {
            response = await fetch(url, options);
        } catch (error) {
            clearTimeout(timeoutId);
            let normalized;
            if (error?.name === 'AbortError') {
                normalized = new Error(
                    `Сервер не ответил вовремя (таймаут ${method} ${endpoint}). Попробуйте ещё раз.`
                );
                normalized.status = 0;
                normalized.isNetworkError = true;
                normalized.isTimeout = true;
                normalized.cause = error;
            } else {
                normalized = this.normalizeError(error, method, url);
            }
            if (reportErrors) {
                reportClientError({
                    kind: normalized?.isTimeout ? 'timeout' : 'network',
                    message: normalized?.message || `${method} ${endpoint}`,
                    path: endpoint,
                    url,
                    method,
                    context: { errorName: error?.name || null },
                });
            }
            if (normalized?.isNetworkError && !skipEnqueue && this.isQueueable(method, data, isFormData)) {
                try {
                    await this.enqueueRequest(method, endpoint, data, accessToken);
                } catch (queueError) {
                    console.error('[API] Failed to queue request:', queueError);
                }
                const offlineError = new Error(OFFLINE_MESSAGE);
                offlineError.status = 0;
                offlineError.isNetworkError = true;
                offlineError.offlineQueued = true;
                offlineError.isTimeout = normalized.isTimeout;
                offlineError.cause = normalized;
                console.error(`[API] Request failed and queued: ${method} ${url}`);
                throw offlineError;
            }
            console.error(`[API] Request failed: ${method} ${url}`, normalized);
            throw normalized;
        }

        clearTimeout(timeoutId);

        // The network is clearly back: deliver error reports that were queued
        // while it was down (no-op when the queue is empty).
        flushPendingReports();

        // Server-side failures are recorded for the admin error log. 4xx
        // answers are normal client outcomes (validation, quotas, auth) and
        // are deliberately not reported.
        if (response.status >= 500 && reportErrors) {
            reportClientError({
                kind: 'http',
                message: `HTTP ${response.status} ${response.statusText || ''} — ${method} ${endpoint}`.trim(),
                path: endpoint,
                url,
                method,
                statusCode: response.status,
            });
        }

        // Try token refresh for 401 responses. Only once per request: if a
        // freshly refreshed token is rejected again the session is broken and
        // retrying forever would spin the UI and hammer the server.
        if (response.status === 401 && accessToken && window.App) {
            if (retriedAuth) {
                const authError = new Error('Сессия истекла. Войдите снова.');
                authError.status = 401;
                authError.authInvalidated = true;
                if (window.App) {
                    window.App.clearTokens();
                    window.App.showScreen('landing');
                    window.App.renderLanding();
                }
                throw authError;
            }
            return this.handleUnauthorized(
                method, endpoint, data, accessToken, isFormData, skipEnqueue, timeoutMs, requestOptions
            );
        }

        // 403 means "signed in, but not allowed" - a spent Free quota, a
        // PRO-only feature, or an admin route. It must never clear the session:
        // doing so turned the 6th photo of the day into an apparent logout.
        // Tier gates get a structured payload and a single global upgrade
        // prompt; every other 403 falls through to the caller as a normal error.
        if (response.status === 403 && window.App) {
            let detail = null;
            try {
                const payload = await response.clone().json();
                detail = payload?.detail;
            } catch (parseError) {
                // Non-JSON 403 (proxy, upstream) - the caller still gets the
                // HTTP error below, there is just no upgrade prompt to show.
            }
            if (detail && typeof detail === 'object' &&
                ['quota_exceeded', 'premium_required'].includes(detail.code)) {
                window.dispatchEvent(new CustomEvent('tier:limit', { detail }));
            }
        }

        if (method !== 'GET') {
            this.invalidateReadCache(endpoint);
        }

        return this.handleResponse(response);
    }
    
    async handleUnauthorized(method, endpoint, data, accessToken, isFormData, skipEnqueue = false, timeoutMs = null, requestOptions = {}) {
        // While a refresh is already in flight, every concurrent 401 awaits the
        // same shared promise so a single /auth/refresh call serves them all
        // instead of racing separate retries against a revoked refresh token.
        if (this.refreshPromise) {
            return this.refreshPromise.then((newToken) =>
                this.request(method, endpoint, data, newToken, isFormData, skipEnqueue, timeoutMs, true, requestOptions)
            );
        }

        const startRefresh = async () => {
            const refreshed = await window.App.refreshAccessToken();
            if (!refreshed) {
                // refreshAccessToken() already cleared the dead session and
                // returned false; mark it as a terminal auth error so the
                // catch below logs the user out instead of preserving a ghost
                // session (an Error without status used to look "transient").
                const authError = new Error('Сессия истекла. Войдите снова.');
                authError.status = 401;
                authError.authInvalidated = true;
                throw authError;
            }
            return window.App.state.tokens.access;
        };

        this.refreshPromise = startRefresh().finally(() => {
            this.refreshPromise = null;
        });

        try {
            const newToken = await this.refreshPromise;
            return this.request(method, endpoint, data, newToken, isFormData, skipEnqueue, timeoutMs, true, requestOptions);
        } catch (error) {
            // Network errors and upstream 5xx/429 responses during refresh must
            // not wipe tokens — the user is still authenticated; the server is
            // just temporarily unreachable or overloaded.
            const transient = !error?.authInvalidated && (
                error?.isNetworkError
                || !error?.status
                || error.status === 408
                || error.status === 429
                || error.status >= 500
            );
            if (transient) {
                console.error('[API] Token refresh failed (transient), preserving session:', {
                    error: error?.message,
                    status: error?.status,
                });
                throw error;
            }
            // Auth failure (401/403 on the refresh call): the session is gone
            // for good. Clear tokens, halt the sync queue and redirect to login.
            console.error('[API] Token refresh failed, invalidating auth session:', {
                error: error?.message,
                status: error?.status,
            });
            if (window.App) {
                window.App.clearTokens();
                window.App.showScreen('landing');
                window.App.renderLanding();
            }
            if (typeof SyncEngine?.signalAuthFailure === 'function') {
                SyncEngine.signalAuthFailure(error);
            }
            throw error;
        }
    }
    
    get(endpoint, accessToken = null) { return this.getWithReadCache(endpoint, accessToken); }
    /** GET that paints from the read cache immediately and refreshes in the background. */
    getFirst(endpoint, accessToken = null) { return this.getWithReadCache(endpoint, accessToken, { cacheFirst: true }); }
    /**
     * Whether an access token is expired or about to expire.
     *
     * The JWT payload is read, not verified - only the server can verify the
     * signature - but the expiry claim is enough to know whether a handshake
     * would be accepted. It matters because a refused handshake is not
     * something the socket retries on its own: the server answers it with a
     * close before the connection is established.
     */
    isTokenExpiring(token, skewMs = TOKEN_EXPIRY_SKEW_MS) {
        if (!token) return true;
        try {
            const segment = String(token).split('.')[1];
            if (!segment) return false;
            const base64 = segment.replace(/-/g, '+').replace(/_/g, '/');
            const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
            const bytes = Uint8Array.from(atob(padded), (char) => char.charCodeAt(0));
            const payload = JSON.parse(new TextDecoder().decode(bytes));
            const exp = Number(payload?.exp);
            if (!Number.isFinite(exp)) return false;
            return exp * 1000 - Date.now() <= skewMs;
        } catch (error) {
            // A token the client cannot read is left for the server to judge.
            return false;
        }
    }
    /**
     * A GET that bypasses the offline read cache.
     *
     * The cache exists to paint a screen while the network is gone, but a
     * status poll needs the truth: a stale "still processing" answer would
     * keep the loop spinning until its deadline instead of surfacing the
     * outage, and it would hide a meal that is actually finished.
     */
    getFresh(endpoint, accessToken = null) { return this.request('GET', endpoint, null, accessToken); }
    /**
     * Silent refresh driven solely by the HttpOnly refresh_token cookie.
     *
     * On iOS standalone PWAs, localStorage is evicted on process kill, so the
     * in-memory and localStorage copies of the access token are gone on cold
     * start. The refresh_token cookie, however, survives — it is HttpOnly and
     * managed by the browser, not by the page's storage.
     *
     * This method calls /auth/refresh with credentials: 'include' and no
     * Authorization header, letting the browser attach the cookie. The server
     * reads the cookie, issues a fresh access token, and returns it in the
     * response body so the frontend can rehydrate localStorage and memory.
     *
     * Uses a raw fetch (not this.request) to avoid the 401 retry loop and
     * the offline queue — the refresh call IS the retry, and it must not be
     * enqueued or retried recursively.
     */
    async refreshFromCookie() {
        // A timeout is mandatory here: a half-open TCP connection (captive
        // portal, dropped mobile link) otherwise leaves the shared refresh
        // promise pending forever, and every queued/401 request waits on it.
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), DEFAULT_REQUEST_TIMEOUT_MS);
        let response;
        try {
            response = await fetch(`${this.baseURL}/auth/refresh`, {
                method: 'POST',
                credentials: 'include',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({}),
                signal: controller.signal,
            });
        } catch (error) {
            const normalized = new Error(
                error?.name === 'AbortError'
                    ? 'Token refresh timed out'
                    : 'Network unavailable during token refresh'
            );
            normalized.status = 0;
            normalized.isNetworkError = true;
            normalized.cause = error;
            throw normalized;
        } finally {
            clearTimeout(timeoutId);
        }
        if (!response.ok) {
            const error = new Error(`Cookie refresh failed: ${response.status}`);
            error.status = response.status;
            throw error;
        }
        return response.json();
    }
    post(endpoint, data, accessToken = null, isFormData = false, timeoutMs = null) { return this.request('POST', endpoint, data, accessToken, isFormData, false, timeoutMs); }
    /**
     * A POST that must never enter the offline queue.
     *
     * The coach's two calls are the exception: a plan replayed hours later lands
     * on a workout that is over, and a verdict replayed later spends the Free
     * tier's one weekly analysis on a session from yesterday. Both fail loudly
     * instead, and the UI already treats them as optional.
     */
    postImmediate(endpoint, data, accessToken = null, timeoutMs = null) { return this.request('POST', endpoint, data, accessToken, false, true, timeoutMs); }
    deleteImmediate(endpoint, accessToken = null) { return this.request('DELETE', endpoint, null, accessToken, false, true); }
    patch(endpoint, data, accessToken = null) { return this.request('PATCH', endpoint, data, accessToken); }
    delete(endpoint, accessToken = null) { return this.request('DELETE', endpoint, null, accessToken); }
    deleteMeal(mealId, accessToken = null) { return this.request('DELETE', `/nutrition/meals/${mealId}`, null, accessToken); }
    
    /**
     * Open a managed live channel to the backend.
     *
     * The returned socket owns its own lifecycle - it reconnects, it
     * heartbeats and it turns incoming messages into window events - so the
     * caller only has to keep it alive for as long as the session lasts.
     */
    createWebSocket(token) {
        return new RealtimeSocket(token);
    }
}
