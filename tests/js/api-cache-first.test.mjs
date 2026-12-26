import test from 'node:test';
import assert from 'node:assert/strict';

const store = new Map();
globalThis.localStorage = {
    getItem(key) { return store.has(key) ? store.get(key) : null; },
    setItem(key, value) { store.set(key, String(value)); },
    removeItem(key) { store.delete(key); },
    key(index) { return Array.from(store.keys())[index] ?? null; },
    get length() { return store.size; },
};
const dispatched = [];
globalThis.window = {
    location: { origin: 'https://example.test', pathname: '/', hash: '' },
    addEventListener() {},
    removeEventListener() {},
    dispatchEvent(event) { dispatched.push(event); },
    App: null,
};
globalThis.document = {
    addEventListener() {},
    visibilityState: 'visible',
};
Object.defineProperty(globalThis, 'navigator', {
    value: { onLine: true },
    configurable: true,
});
globalThis.CustomEvent = class CustomEvent {
    constructor(type, init) {
        this.type = type;
        this.detail = init?.detail;
    }
};

const { APIClient } = await import('../../static/js/api/client.js');

function jsonResponse(payload) {
    return new Response(JSON.stringify(payload), {
        status: 200,
        headers: { 'content-type': 'application/json' },
    });
}

test('cache-first GET returns the cached payload immediately and refreshes in background', async () => {
    const api = new APIClient();
    store.clear();
    dispatched.length = 0;
    store.set('mylofi_user_id', '42');
    const endpoint = '/nutrition/logs?date=2026-12-26&tz_offset=180';
    const cacheKey = `${APIClient.readCacheKey(endpoint)}`;
    store.set(cacheKey, JSON.stringify({
        savedAt: Date.now(),
        data: { meals: [{ id: 1 }], total_calories: 100 },
    }));

    let resolveFetch;
    let fetchCalls = 0;
    globalThis.fetch = () => {
        fetchCalls += 1;
        return new Promise((resolve) => { resolveFetch = resolve; });
    };

    const first = await api.getFirst(endpoint, 'token');
    assert.equal(first.total_calories, 100);
    assert.equal(fetchCalls, 1);

    resolveFetch(jsonResponse({ meals: [{ id: 2 }], total_calories: 200 }));
    await new Promise((resolve) => setTimeout(resolve, 20));

    assert.equal(api.readCacheGet(endpoint).total_calories, 200);
    assert.equal(dispatched.length, 1);
    assert.equal(dispatched[0].type, 'mylofi:cache-updated');
    assert.equal(dispatched[0].detail.endpoint, endpoint);
});

test('cache-first GET without a cached entry waits for the network and stores the answer', async () => {
    const api = new APIClient();
    store.clear();
    store.set('mylofi_user_id', '42');
    const endpoint = '/nutrition/logs?date=2026-12-27&tz_offset=180';
    let fetchCalls = 0;
    globalThis.fetch = async () => {
        fetchCalls += 1;
        return jsonResponse({ meals: [], total_calories: 0 });
    };

    const data = await api.getFirst(endpoint, 'token');
    assert.equal(fetchCalls, 1);
    assert.equal(data.total_calories, 0);
    assert.deepEqual(api.readCacheGet(endpoint), { meals: [], total_calories: 0 });
});
