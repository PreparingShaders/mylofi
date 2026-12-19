/**
 * Single catalog/meta loader shared by the workout screens and ExercisePicker.
 *
 * Loads the live global+personal catalog, persists it to IndexedDB for offline
 * use, and falls back to that cache when the network is unavailable. It has no
 * import on Workouts, so ExercisePicker can use it without a circular module
 * dependency.
 */
import { API } from '../api.js';
import { DB } from '../db.js';

const MEMORY_TTL_MS = 30_000;

let memoryEntry = null;
let inflightPromise = null;
let generation = 0;

function validMemory() {
    if (!memoryEntry) return null;
    if (Date.now() - memoryEntry.loadedAt > MEMORY_TTL_MS) {
        memoryEntry = null;
        return null;
    }
    return memoryEntry.value;
}

export const ExerciseCatalogStore = {
    async load(token, { force = false } = {}) {
        if (!force) {
            const cached = validMemory();
            if (cached) return cached;
        }
        if (inflightPromise && !force) return inflightPromise;
        const tokenGeneration = generation;
        const request = (async () => {
            try {
                const [meta, exercises] = await Promise.all([
                    API.get('/workouts/exercises/meta', token),
                    API.get('/workouts/exercises', token),
                ]);
                const value = {
                    meta: meta || {},
                    exercises: Array.isArray(exercises) ? exercises : [],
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
            } catch (error) {
                console.warn('[ExerciseCatalogStore] Live catalog failed, trying cache:', error);
                try {
                    const [cachedExercises, cachedMeta] = await Promise.all([
                        DB.getExerciseCatalog(),
                        DB.getExerciseCatalogMeta(),
                    ]);
                    if (cachedExercises?.length) {
                        return {
                            meta: cachedMeta || { muscle_groups: {}, muscle_group_order: [], equipment: {} },
                            exercises: cachedExercises,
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
        generation += 1;
    },
};

if (typeof window !== 'undefined') {
    window.addEventListener('mylofi:clear-catalog-cache', () => ExerciseCatalogStore.invalidate());
}
