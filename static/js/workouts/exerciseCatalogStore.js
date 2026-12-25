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
        generation += 1;
    },
};

if (typeof window !== 'undefined') {
    window.addEventListener('mylofi:clear-catalog-cache', () => ExerciseCatalogStore.invalidate());
}
