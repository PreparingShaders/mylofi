/**
 * Single catalog/meta loader shared by the workout screens and ExercisePicker.
 *
 * Loads the live global+personal catalog, persists it to IndexedDB for offline
 * use, and falls back to that cache when the network is unavailable. It has no
 * import on Workouts, so ExercisePicker can use it without a circular module
 * dependency.
 *
 * The IndexedDB copy is also the first-paint cache: when it exists, `load()`
 * returns it immediately and refreshes the live catalog in the background, so
 * a cold start does not hold the workouts home behind two large requests.
 */
import { API } from '../api.js';
import { DB } from '../db.js';

const MEMORY_TTL_MS = 30_000;

function normalizeCatalogName(name) {
    return String(name || '')
        .trim()
        .toLowerCase()
        .replace(/ё/g, 'е')
        .replace(/\s+/g, ' ');
}

function modeTypesOf(exercise) {
    const types = Array.isArray(exercise?.exercise_types) && exercise.exercise_types.length
        ? exercise.exercise_types
        : [exercise?.exercise_type || 'weight_reps'];
    return types.map((type) => String(type || 'weight_reps'));
}

// A hybrid catalog row (e.g. Гребной тренажёр) owns both of its load modes.
// Older cached catalogs may still contain the legacy personal strength clone
// next to it; hide that duplicate in the UI without touching stored history.
export function dedupeCatalogExercises(exercises) {
    const list = Array.isArray(exercises) ? exercises : [];
    const owners = new Map();
    for (const exercise of list) {
        const types = modeTypesOf(exercise);
        if (types.length > 1) {
            const key = normalizeCatalogName(exercise?.name);
            if (key && !owners.has(key)) owners.set(key, exercise);
        }
    }
    if (!owners.size) return list;
    return list.filter((exercise) => {
        const owner = owners.get(normalizeCatalogName(exercise?.name));
        if (!owner || owner === exercise) return true;
        const ownerTypes = modeTypesOf(owner);
        return !modeTypesOf(exercise).some((type) => ownerTypes.includes(type));
    });
}

let memoryEntry = null;
let inflightPromise = null;
let refreshPromise = null;
let generation = 0;

function validMemory() {
    if (!memoryEntry) return null;
    if (Date.now() - memoryEntry.loadedAt > MEMORY_TTL_MS) {
        memoryEntry = null;
        return null;
    }
    return memoryEntry.value;
}

function defaultMeta() {
    return { muscle_groups: {}, muscle_group_order: [], equipment: {} };
}

async function fetchLiveCatalog(token, tokenGeneration) {
    const [meta, exercises] = await Promise.all([
        API.get('/workouts/exercises/meta', token),
        API.get('/workouts/exercises', token),
    ]);
    const value = {
        meta: meta || {},
        exercises: dedupeCatalogExercises(Array.isArray(exercises) ? exercises : []),
        fromCache: false,
    };
    if (tokenGeneration === generation) {
        memoryEntry = { loadedAt: Date.now(), value };
    }
    try {
        await DB.saveExerciseCatalog(value.exercises);
        if (meta) await DB.saveExerciseCatalogMeta(meta);
    } catch (cacheError) {
        console.warn('[ExerciseCatalogStore] Failed to cache catalog:', cacheError);
    }
    return value;
}

function catalogsDiffer(previous, next) {
    if (!previous) return true;
    try {
        return JSON.stringify(previous.meta || {}) !== JSON.stringify(next.meta || {})
            || JSON.stringify(previous.exercises || []) !== JSON.stringify(next.exercises || []);
    } catch (error) {
        return true;
    }
}

function refreshCatalogInBackground(token, tokenGeneration) {
    if (refreshPromise) return refreshPromise;
    const request = (async () => {
        const previous = memoryEntry?.value || null;
        try {
            const value = await fetchLiveCatalog(token, tokenGeneration);
            const changed = catalogsDiffer(previous, value);
            if (changed && tokenGeneration === generation
                && typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
                try {
                    window.dispatchEvent(new CustomEvent('mylofi:cache-updated', {
                        detail: { endpoint: '/workouts/exercises' },
                    }));
                } catch (error) {
                    // CustomEvent is unavailable in non-browser test hosts.
                }
            }
            return value;
        } catch (error) {
            console.warn('[ExerciseCatalogStore] Background catalog refresh failed:', error);
            return previous;
        } finally {
            if (refreshPromise === request) refreshPromise = null;
        }
    })();
    refreshPromise = request;
    return request;
}

export const ExerciseCatalogStore = {
    async load(token, { force = false } = {}) {
        if (!force) {
            const cached = validMemory();
            if (cached) return cached;
        }
        if (inflightPromise && !force) return inflightPromise;
        const tokenGeneration = generation;

        if (!force) {
            // Fast path: return the persisted catalog immediately and refresh
            // the live copy in the background.
            try {
                const [cachedExercises, cachedMeta] = await Promise.all([
                    DB.getExerciseCatalog(),
                    DB.getExerciseCatalogMeta(),
                ]);
                if (cachedExercises?.length) {
                    const cachedValue = {
                        meta: cachedMeta || defaultMeta(),
                        exercises: dedupeCatalogExercises(cachedExercises),
                        fromCache: true,
                    };
                    if (tokenGeneration === generation) {
                        memoryEntry = { loadedAt: Date.now(), value: cachedValue };
                    }
                    refreshCatalogInBackground(token, tokenGeneration);
                    return cachedValue;
                }
            } catch (cacheError) {
                console.warn('[ExerciseCatalogStore] Failed to read cached catalog:', cacheError);
            }
        }

        const request = (async () => {
            try {
                return await fetchLiveCatalog(token, tokenGeneration);
            } catch (error) {
                console.warn('[ExerciseCatalogStore] Live catalog failed, trying cache:', error);
                try {
                    const [cachedExercises, cachedMeta] = await Promise.all([
                        DB.getExerciseCatalog(),
                        DB.getExerciseCatalogMeta(),
                    ]);
                    if (cachedExercises?.length) {
                        return {
                            meta: cachedMeta || defaultMeta(),
                            exercises: dedupeCatalogExercises(cachedExercises),
                            fromCache: true,
                        };
                    }
                } catch (cacheError) {
                    console.error('[ExerciseCatalogStore] Failed to read cached catalog:', cacheError);
                }
                throw error;
            } finally {
                if (inflightPromise === request) inflightPromise = null;
            }
        })();
        if (!force) inflightPromise = request;
        return request;
    },

    invalidate() {
        memoryEntry = null;
        inflightPromise = null;
        refreshPromise = null;
        generation += 1;
    },
};

if (typeof window !== 'undefined') {
    window.addEventListener('mylofi:clear-catalog-cache', () => ExerciseCatalogStore.invalidate());
}
