// Bumped whenever a shell asset changes: /static is served cache-first with
// ignoreSearch, so a `?v=` query on the URL does not bust it - only a new cache
// name does.
const SHELL_CACHE = 'mylofi-shell-v173';
const RUNTIME_CACHE = 'mylofi-runtime-v173';
const CATALOG_CACHE = 'mylofi-catalog-v173';
const CURRENT_CACHES = [SHELL_CACHE, RUNTIME_CACHE, CATALOG_CACHE];

const OFFLINE_FALLBACK_HTML = '<!DOCTYPE html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>mylofi — офлайн</title><link rel="stylesheet" href="/static/css/styles.css"></head><body><div class="min-h-screen flex items-center justify-center p-4"><div class="text-center"><h1 class="text-2xl font-bold mb-2">Офлайн</h1><p class="text-surface-500">Проверьте подключение к интернету. Данные, сохранённые локально, будут синхронизированы при возвращении связи.</p></div></div></body></html>';

function offlineResponse() {
    return new Response(OFFLINE_FALLBACK_HTML, {
        status: 200,
        headers: { 'Content-Type': 'text/html; charset=utf-8' },
    });
}

const SHELL_ASSETS = [
    '/',
    '/static/index.html',
    '/static/manifest.json',
    '/static/css/styles.css',
    '/static/fonts/inter/inter-cyrillic-ext.woff2',
    '/static/fonts/inter/inter-cyrillic.woff2',
    '/static/fonts/inter/inter-latin-ext.woff2',
    '/static/fonts/inter/inter-latin.woff2',
    '/static/js/admin.js',
    '/static/js/admin/shell.js',
    '/static/js/admin/filters.js',
    '/static/js/admin/tabs.js',
    '/static/js/admin/stats.js',
    '/static/js/admin/analytics.js',
    '/static/js/admin/users.js',
    '/static/js/admin/feedback.js',
    '/static/js/admin/images.js',
    '/static/js/admin/icons.js',
    '/static/js/api.js',
    '/static/js/api/constants.js',
    '/static/js/api/realtime.js',
    '/static/js/api/client.js',
    '/static/js/app.js',
    '/static/js/app/realtime.js',
    '/static/js/app/session.js',
    '/static/js/app/workout.js',
    '/static/js/app/sync.js',
    '/static/js/app/ui.js',
    '/static/js/app/actions.js',
    '/static/js/auth.js',
    '/static/js/baseSheet.js',
    '/static/js/camera.js',
    '/static/js/components.js',
    '/static/js/components/auth.js',
    '/static/js/components/charts.js',
    '/static/js/components/forms.js',
    '/static/js/components/meals.js',
    '/static/js/components/synergy.js',
    '/static/js/constants.js',
    '/static/js/db.js',
    '/static/js/html.js',
    '/static/js/landing.js',
    '/static/js/mealCard.js',
    '/static/js/network.js',
    '/static/js/sync.js',
    '/static/js/nutrition.js',
    '/static/js/nutrition/dates.js',
    '/static/js/nutrition/summary.js',
    '/static/js/nutrition/synergy.js',
    '/static/js/nutrition/render.js',
    '/static/js/nutrition/newMeal.js',
    '/static/js/nutrition/meals.js',
    '/static/js/nutrition/editMeal.js',
    '/static/js/profile.js',
    '/static/js/profile/helpers.js',
    '/static/js/profile/render.js',
    '/static/js/profile/persona.js',
    '/static/js/profile/anthro.js',
    '/static/js/profile/feedback.js',
    '/static/js/theme.js',
    '/static/js/utils.js',
    '/static/images/body-map/body-front.svg',
    '/static/images/body-map/body-back.svg',
    '/static/images/body-map/body-front-female.svg',
    '/static/images/body-map/body-back-female.svg',
    '/static/images/body-map/heart.svg',
    '/static/images/body-map/muscles/groups/abs.svg',
    '/static/images/body-map/muscles/groups/back.svg',
    '/static/images/body-map/muscles/groups/biceps.svg',
    '/static/images/body-map/muscles/groups/calves.svg',
    '/static/images/body-map/muscles/groups/chest.svg',
    '/static/images/body-map/muscles/groups/forearms.svg',
    '/static/images/body-map/muscles/groups/glutes.svg',
    '/static/images/body-map/muscles/groups/hamstrings.svg',
    '/static/images/body-map/muscles/groups/quadriceps.svg',
    '/static/images/body-map/muscles/groups/shoulders.svg',
    '/static/images/body-map/muscles/groups/triceps.svg',
    '/static/images/body-map/muscles/regions/adductors.svg',
    '/static/images/body-map/muscles/regions/biceps.svg',
    '/static/images/body-map/muscles/regions/brachioradialis.svg',
    '/static/images/body-map/muscles/regions/calves_lateralis.svg',
    '/static/images/body-map/muscles/regions/calves_medialis.svg',
    '/static/images/body-map/muscles/regions/chest_clavicular.svg',
    '/static/images/body-map/muscles/regions/chest_sternocostal.svg',
    '/static/images/body-map/muscles/regions/chest_abdominal.svg',
    '/static/images/body-map/muscles/regions/deltoid_anterior.svg',
    '/static/images/body-map/muscles/regions/deltoid_lateral.svg',
    '/static/images/body-map/muscles/regions/deltoid_posterior.svg',
    '/static/images/body-map/muscles/regions/erectors.svg',
    '/static/images/body-map/muscles/regions/fibularis.svg',
    '/static/images/body-map/muscles/regions/forearm_extensors.svg',
    '/static/images/body-map/muscles/regions/forearm_flexors.svg',
    '/static/images/body-map/muscles/regions/glute_maximus.svg',
    '/static/images/body-map/muscles/regions/glute_medius.svg',
    '/static/images/body-map/muscles/regions/hamstrings_lateral.svg',
    '/static/images/body-map/muscles/regions/hamstrings_medial.svg',
    '/static/images/body-map/muscles/regions/hamstrings_mid.svg',
    '/static/images/body-map/muscles/regions/lats.svg',
    '/static/images/body-map/muscles/regions/obliques.svg',
    '/static/images/body-map/muscles/regions/quadriceps_lateralis.svg',
    '/static/images/body-map/muscles/regions/quadriceps_medialis.svg',
    '/static/images/body-map/muscles/regions/quadriceps_rectus.svg',
    '/static/images/body-map/muscles/regions/rectus_abdominis.svg',
    '/static/images/body-map/muscles/regions/serratus.svg',
    '/static/images/body-map/muscles/regions/soleus.svg',
    '/static/images/body-map/muscles/regions/teres_major.svg',
    '/static/images/body-map/muscles/regions/trapezius.svg',
    '/static/images/body-map/muscles/regions/triceps_lateral.svg',
    '/static/images/body-map/muscles/regions/triceps_long.svg',
    '/static/images/body-map/muscles/female/groups/abs.svg',
    '/static/images/body-map/muscles/female/groups/back.svg',
    '/static/images/body-map/muscles/female/groups/biceps.svg',
    '/static/images/body-map/muscles/female/groups/calves.svg',
    '/static/images/body-map/muscles/female/groups/chest.svg',
    '/static/images/body-map/muscles/female/groups/forearms.svg',
    '/static/images/body-map/muscles/female/groups/glutes.svg',
    '/static/images/body-map/muscles/female/groups/hamstrings.svg',
    '/static/images/body-map/muscles/female/groups/quadriceps.svg',
    '/static/images/body-map/muscles/female/groups/shoulders.svg',
    '/static/images/body-map/muscles/female/groups/triceps.svg',
    '/static/images/body-map/muscles/female/regions/adductors.svg',
    '/static/images/body-map/muscles/female/regions/biceps.svg',
    '/static/images/body-map/muscles/female/regions/brachioradialis.svg',
    '/static/images/body-map/muscles/female/regions/calves_lateralis.svg',
    '/static/images/body-map/muscles/female/regions/calves_medialis.svg',
    '/static/images/body-map/muscles/female/regions/chest_abdominal.svg',
    '/static/images/body-map/muscles/female/regions/chest_clavicular.svg',
    '/static/images/body-map/muscles/female/regions/chest_sternocostal.svg',
    '/static/images/body-map/muscles/female/regions/deltoid_anterior.svg',
    '/static/images/body-map/muscles/female/regions/deltoid_lateral.svg',
    '/static/images/body-map/muscles/female/regions/deltoid_posterior.svg',
    '/static/images/body-map/muscles/female/regions/erectors.svg',
    '/static/images/body-map/muscles/female/regions/fibularis.svg',
    '/static/images/body-map/muscles/female/regions/forearm_extensors.svg',
    '/static/images/body-map/muscles/female/regions/forearm_flexors.svg',
    '/static/images/body-map/muscles/female/regions/glute_maximus.svg',
    '/static/images/body-map/muscles/female/regions/glute_medius.svg',
    '/static/images/body-map/muscles/female/regions/hamstrings_lateral.svg',
    '/static/images/body-map/muscles/female/regions/hamstrings_medial.svg',
    '/static/images/body-map/muscles/female/regions/hamstrings_mid.svg',
    '/static/images/body-map/muscles/female/regions/lats.svg',
    '/static/images/body-map/muscles/female/regions/obliques.svg',
    '/static/images/body-map/muscles/female/regions/quadriceps_lateralis.svg',
    '/static/images/body-map/muscles/female/regions/quadriceps_medialis.svg',
    '/static/images/body-map/muscles/female/regions/quadriceps_rectus.svg',
    '/static/images/body-map/muscles/female/regions/rectus_abdominis.svg',
    '/static/images/body-map/muscles/female/regions/serratus.svg',
    '/static/images/body-map/muscles/female/regions/soleus.svg',
    '/static/images/body-map/muscles/female/regions/teres_major.svg',
    '/static/images/body-map/muscles/female/regions/trapezius.svg',
    '/static/images/body-map/muscles/female/regions/triceps_lateral.svg',
    '/static/images/body-map/muscles/female/regions/triceps_long.svg',
    '/static/js/workouts.js',
    '/static/js/workouts/ai.js',
    '/static/js/workouts/active/changes.js',
    '/static/js/workouts/active/exerciseActions.js',
    '/static/js/workouts/active/recommendation.js',
    '/static/js/workouts/active/reorderSheet.js',
    '/static/js/workouts/active/restTimerStore.js',
    '/static/js/workouts/active/setSequence.js',
    '/static/js/workouts/bodyMap.js',
    '/static/js/workouts/bodyMapGender.js',
    '/static/js/workouts/builder.js',
    '/static/js/workouts/constants.js',
    '/static/js/workouts/dashboard.js',
    '/static/js/workouts/exerciseCatalogStore.js',
    '/static/js/workouts/exercisePicker.js',
    '/static/js/workouts/exerciseTargets.js',
    '/static/js/workouts/frame.js',
    '/static/js/workouts/history.js',
    '/static/js/workouts/home.js',
    '/static/js/workouts/muscleHero.js',
    '/static/js/workouts/muscleIcon.js',
    '/static/js/workouts/offline.js',
    '/static/js/workouts/program.js',
    '/static/js/workouts/programQuestions.js',
    '/static/js/workouts/programWizard.js',
    '/static/js/workouts/progress.js',
    '/static/js/workouts/questionFlow.js',
    '/static/js/workouts/screen.js',
    '/static/js/workouts/storage.js',
    '/static/js/workouts/templates.js',
    '/static/js/workouts/timer.js',
    '/static/js/workouts/tonnage.js',
    '/static/icons/icon-128.png',
    '/static/icons/icon-152.png',
    '/static/icons/icon-192.png',
    '/static/icons/icon-384.png',
    '/static/icons/icon-512.png',
    '/static/icons/apple-touch-icon.png',
];

// Reference / catalog endpoints are served stale-while-revalidate so the
// exercise picker and macro reference stay usable offline.
const CATALOG_PATHS = new Set([
    '/api/v1/workouts/exercises',
    '/api/v1/workouts/exercises/meta',
]);

// Cross-origin resources (Tailwind CDN) are cached at runtime only, so a
// failed precache of the CDN never blocks the app shell install.
const RUNTIME_HOSTS = ['cdn.tailwindcss.com'];

self.addEventListener('install', (event) => {
    event.waitUntil((async () => {
        const cache = await caches.open(SHELL_CACHE);
        await Promise.all(SHELL_ASSETS.map(async (asset) => {
            try {
                await cache.add(new Request(asset, { cache: 'reload' }));
            } catch (error) {
                console.warn('[SW] Shell asset failed to precache:', asset, error);
            }
        }));
        await self.skipWaiting();
    })());
});

self.addEventListener('activate', (event) => {
    event.waitUntil(
        caches.keys().then((names) => Promise.all(
            names.filter((name) => name.startsWith('mylofi-') && !CURRENT_CACHES.includes(name))
                .map((name) => caches.delete(name))
        ))
    );
    // Deliberately no `clients.claim()`: taking over the page that is already
    // open fires `controllerchange` in the middle of whatever the user is
    // doing, and a fetch that was in flight at that moment can fail (we saw a
    // registration POST and an init request die this way). A newly activated
    // worker already answers the next navigation, including a reload made
    // offline, so the current page can simply keep its network-loaded shell.
});

self.addEventListener('message', (event) => {
    if (event.data?.type === 'SKIP_WAITING') {
        self.skipWaiting();
    }
    if (event.data?.type === 'TRIGGER_SYNC') {
        event.waitUntil(syncPendingPhotos());
    }
});

self.addEventListener('fetch', (event) => {
    const request = event.request;

    if (request.method !== 'GET') return;

    const url = new URL(request.url);

    if (url.origin === self.location.origin && url.pathname.startsWith('/api/')) {
        // API responses are private and user-specific (profile, meals,
        // workouts, even the "catalog" includes personal exercises). A
        // service-worker cache is keyed by URL only and is not cleared on
        // logout, so it used to serve one account's data to the next account
        // on the same device. The app has its own user-scoped offline cache
        // (cleared by App.clearLocalUserData), so the SW stays out of the way.
        event.respondWith(fetch(request));
        return;
    }

    if (request.mode === 'navigate') {
        event.respondWith(handleNavigation(request));
        return;
    }

    if (url.origin === self.location.origin && url.pathname.startsWith('/static/')) {
        event.respondWith(cacheFirst(request, SHELL_CACHE, true));
        return;
    }

    // /uploads/* is private (owner-only). It is deliberately not cached here:
    // a shared browser must not replay one account's meal photo to the next
    // session that signs in on the same device.

    if (RUNTIME_HOSTS.includes(url.hostname)) {
        event.respondWith(staleWhileRevalidate(request, RUNTIME_CACHE));
    }
});

async function handleNavigation(request) {
    const cache = await caches.open(SHELL_CACHE);
    const cached = await cache.match(request, { ignoreSearch: true })
        || await cache.match('/static/index.html', { ignoreSearch: true })
        || await cache.match('/', { ignoreSearch: true });

    // The shell is served instantly from cache; the network copy refreshes in background
    const network = fetch(request)
        .then((response) => {
            if (response && response.ok) {
                cache.put('/static/index.html', response.clone());
            }
            return response;
        })
        .catch((error) => {
            console.warn('[SW] Navigation request failed, serving shell from cache:', error);
            return cached;
        });

    if (cached) {
        network.catch(() => {});
        return cached;
    }
    return network.then(response => response || offlineResponse());
}

async function cacheFirst(request, cacheName, ignoreSearch) {
    const cache = await caches.open(cacheName);
    const cached = await cache.match(request, { ignoreSearch });
    if (cached) {
        revalidate(cache, request);
        return cached;
    }
    try {
        const response = await fetch(request);
        if (response && response.ok && (response.type === 'basic' || response.type === 'cors')) {
            cache.put(request, response.clone());
        }
        return response;
    } catch (error) {
        const fallback = await cache.match(request, { ignoreSearch: true });
        if (fallback) return fallback;
        throw error;
    }
}

async function networkFirst(request, cacheName) {
    const cache = await caches.open(cacheName);
    try {
        const response = await fetch(request);
        // Only cache successful responses — never cache 4xx/5xx errors
        if (response && response.ok && response.type !== 'opaque') {
            cache.put(request, response.clone());
        }
        return response;
    } catch (error) {
        const cached = await cache.match(request);
        if (cached) {
            console.warn('[SW] Serving cached API response (network down):', request.url);
            return cached;
        }
        throw error;
    }
}

async function staleWhileRevalidate(request, cacheName) {
    const cache = await caches.open(cacheName);
    const cached = await cache.match(request);
    if (cached) {
        revalidate(cache, request);
        return cached;
    }
    try {
        const response = await fetch(request);
        if (response && (response.ok || response.type === 'opaque')) {
            cache.put(request, response.clone());
        }
        return response;
    } catch (error) {
        console.warn('[SW] Network failed for runtime asset, no cache available:', request.url, error);
    }
}

function revalidate(cache, request) {
    fetch(request)
        .then((response) => {
            if (response && response.ok) cache.put(request, response.clone());
        })
        .catch(() => {});
}

const SYNC_TAG = 'mylofi-sync';

self.addEventListener('sync', (event) => {
    if (event.tag === 'sync-photos' || event.tag === SYNC_TAG) {
        // Notify all clients to flush queue on main thread
        event.waitUntil(
            self.clients.matchAll({ includeUncontrolled: true }).then((clients) => {
                clients.forEach((client) => {
                    client.postMessage({ type: 'FLUSH_OFFLINE_QUEUE' });
                });
            })
        );
    }
});

async function syncPendingPhotos() {
    try {
        const db = await openIndexedDB();
        const tx = db.transaction('pendingPhotos', 'readonly');
        const photos = await getAll(tx.objectStore('pendingPhotos'));

        for (const photo of photos) {
            try {
                const formData = new FormData();
                formData.append('file', photo.blob, photo.filename || 'photo.png');
                formData.append('eaten_at', photo.eatenAt);
                if (photo.notes) formData.append('notes', photo.notes);

                const response = await fetch('/api/v1/nutrition/photos', {
                    method: 'POST',
                    body: formData,
                    headers: { 'Authorization': `Bearer ${photo.accessToken}` }
                });

                if (response.ok) {
                    const deleteTx = db.transaction('pendingPhotos', 'readwrite');
                    await deleteTx.objectStore('pendingPhotos').delete(photo.id);
                }
            } catch (error) {
                console.error('[SW] Sync photo failed:', error);
            }
        }
    } catch (error) {
        console.error('[SW] Sync photos error:', error);
    }
}

function openIndexedDB() {
    return new Promise((resolve, reject) => {
        const request = indexedDB.open('mylofi-offline', 2);
        request.onupgradeneeded = (event) => {
            const db = event.target.result;
            const oldVersion = event.oldVersion;

            if (!db.objectStoreNames.contains('pendingPhotos')) {
                db.createObjectStore('pendingPhotos', { keyPath: 'id', autoIncrement: true });
            }

            if (oldVersion < 2) {
                if (!db.objectStoreNames.contains('templates')) {
                    const store = db.createObjectStore('templates', { keyPath: 'id' });
                    store.createIndex('updated_at', 'updated_at', { unique: false });
                    store.createIndex('sync_status', 'sync_status', { unique: false });
                }
                if (!db.objectStoreNames.contains('workouts')) {
                    const store = db.createObjectStore('workouts', { keyPath: 'id' });
                    store.createIndex('date', 'date', { unique: false });
                    store.createIndex('sync_status', 'sync_status', { unique: false });
                }
                if (!db.objectStoreNames.contains('meals')) {
                    const store = db.createObjectStore('meals', { keyPath: 'id' });
                    store.createIndex('eaten_at', 'eaten_at', { unique: false });
                    store.createIndex('sync_status', 'sync_status', { unique: false });
                }
                if (!db.objectStoreNames.contains('PRs')) {
                    const store = db.createObjectStore('PRs', { keyPath: 'id' });
                    store.createIndex('exercise_id', 'exercise_id', { unique: false });
                }
                if (!db.objectStoreNames.contains('sync_queue')) {
                    const store = db.createObjectStore('sync_queue', { keyPath: 'id', autoIncrement: true });
                    store.createIndex('status', 'status', { unique: false });
                    store.createIndex('createdAt', 'createdAt', { unique: false });
                }
            }
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });
}

function getAll(store, value) {
    return new Promise((resolve, reject) => {
        const request = value !== undefined
            ? store.getAll(IDBKeyRange.only(value))
            : store.getAll();
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });
}

function getOne(store, key) {
    return new Promise((resolve, reject) => {
        const request = store.get(key);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });
}

function deleteFromStore(store, key) {
    return new Promise((resolve, reject) => {
        const request = store.delete(key);
        request.onsuccess = () => resolve();
        request.onerror = () => reject(request.error);
    });
}

function txDone(tx) {
    return new Promise((resolve, reject) => {
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error);
    });
}
