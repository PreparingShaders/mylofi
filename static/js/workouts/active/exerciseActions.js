/**
 * Session-level exercise actions shared by local and server sessions:
 * replacement (mode A in place / mode B remaining sets) and explicit combo
 * (superset) group editing. Pure data transforms; DOM/network work stays in
 * the workout screen/actions layer.
 */

import { TEMP_EXERCISE_ID_BASE, TEMP_SET_ID_BASE } from '../constants.js';

const CARDIO_TYPES = new Set(['duration_only', 'duration_distance']);
export const COMBO_GROUPS = ['A', 'B', 'C', 'D'];
export const MAX_COMBO_GROUPS = 4;

const isCardio = (type) => CARDIO_TYPES.has(type || 'weight_reps');
const normalizeGroup = (value) => {
    if (value == null) return null;
    const text = String(value).trim().toUpperCase();
    return text || null;
};
const sortedExercises = (session) => [...(session?.exercises || [])]
    .sort((a, b) => (Number(a.order) || 0) - (Number(b.order) || 0)
        || (Number(a.id) || 0) - (Number(b.id) || 0));
const sortedSets = (exercise) => [...(exercise?.sets || [])]
    .sort((a, b) => (Number(a.set_number) || 0) - (Number(b.set_number) || 0));

export function normalizeName(name) {
    return String(name || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

export function exerciseMatchesHistory(candidate, exercise) {
    if (!candidate || !exercise) return false;
    const a = exercise.catalog_id != null ? Number(exercise.catalog_id) : null;
    const b = candidate.catalog_id != null ? Number(candidate.catalog_id) : null;
    if (a != null && b != null) return a === b;
    return normalizeName(candidate.name) === normalizeName(exercise.name);
}

/** Last completed session's sets for the strict identity of `catalogExercise`. */
export function findHistorySetsForCatalogExercise(historySessions, catalogExercise, currentSessionId = null) {
    const sessions = [...(historySessions || [])]
        .filter((s) => s && (!s.status || s.status === 'completed'))
        .filter((s) => currentSessionId == null || String(s.id) !== String(currentSessionId))
        .sort((a, b) => new Date(b.started_at || 0) - new Date(a.started_at || 0));
    const probe = {
        catalog_id: catalogExercise?.id ?? catalogExercise?.catalog_id ?? null,
        name: catalogExercise?.name,
    };
    for (const session of sessions) {
        const match = (session.exercises || []).find((ex) => exerciseMatchesHistory(ex, probe));
        if (!match) continue;
        const sets = sortedSets(match).filter((set) => (set.set_type || 'normal') !== 'warmup');
        if (sets.some((set) => Number(set.weight_kg) > 0 || Number(set.duration_seconds) > 0 || Number(set.distance_m) > 0)) {
            return sets;
        }
    }
    for (const session of sessions) {
        const match = (session.exercises || []).find((ex) => exerciseMatchesHistory(ex, probe));
        if (match) return sortedSets(match);
    }
    return [];
}

function nextTempExerciseId(session) {
    const ids = (session?.exercises || []).map((ex) => Number(ex.id)).filter((id) => id < 0);
    const min = ids.length ? Math.min(...ids) : TEMP_EXERCISE_ID_BASE;
    return Math.min(TEMP_EXERCISE_ID_BASE, min - 1);
}

function nextTempSetId(session, offset) {
    const ids = (session?.exercises || [])
        .flatMap((ex) => (ex.sets || []).map((s) => Number(s.id)))
        .filter((id) => id < 0);
    const min = ids.length ? Math.min(...ids) : TEMP_SET_ID_BASE;
    return Math.min(TEMP_SET_ID_BASE, min - 1) - offset;
}

function catalogMeta(ex, catalog) {
    const targets = Array.isArray(catalog?.muscle_targets) ? catalog.muscle_targets : [];
    const notes = catalog?.muscle_group
        ? `${catalog.muscle_group} / ${catalog.equipment || ''}${catalog.description ? ` | ${catalog.description}` : ''}`
        : ex?.notes ?? null;
    return {
        catalog_id: catalog?.id ?? catalog?.catalog_id ?? null,
        name: catalog?.name || ex?.name,
        exercise_type: catalog?.exercise_type || catalog?.exerciseType || 'weight_reps',
        equipment: catalog?.equipment ?? null,
        muscle_targets: targets,
        muscle_targets_json: catalog?.muscle_targets_json ?? (targets.length ? JSON.stringify({ version: 1, targets }) : null),
        notes,
    };
}

function seedSets({
    session,
    exerciseId,
    count,
    referenceSets,
    historySets,
    exerciseType,
    restSeconds,
    idBase,
}) {
    const cardio = isCardio(exerciseType);
    const targetReps = (() => {
        const withReps = referenceSets.find((s) => Number(s.reps) > 0);
        return withReps ? Math.round(Number(withReps.reps)) : 10;
    })();
    const sets = [];
    for (let index = 0; index < count; index += 1) {
        const past = historySets[index] || null;
        const reference = referenceSets[index] || referenceSets[referenceSets.length - 1] || null;
        let newSet;
        if (cardio) {
            newSet = {
                id: idBase - index,
                exercise_id: exerciseId,
                set_number: index + 1,
                weight_kg: null,
                reps: null,
                duration_seconds: past?.duration_seconds ?? reference?.duration_seconds ?? null,
                distance_m: past?.distance_m ?? reference?.distance_m ?? null,
                incline_percent: past?.incline_percent ?? reference?.incline_percent ?? null,
                resistance_level: past?.resistance_level ?? reference?.resistance_level ?? null,
                rest_seconds: null,
                is_completed: false,
            };
        } else {
            const weight = past && Number(past.weight_kg) > 0 ? Number(past.weight_kg) : null;
            const reps = past && Number(past.reps) > 0
                ? Math.round(Number(past.reps))
                : (reference && Number(reference.reps) > 0 ? Math.round(Number(reference.reps)) : targetReps);
            newSet = {
                id: idBase - index,
                exercise_id: exerciseId,
                set_number: index + 1,
                weight_kg: weight,
                reps: reps || 10,
                rpe: null,
                rest_seconds: restSeconds,
                is_completed: false,
            };
        }
        sets.push(newSet);
    }
    return sets;
}

/**
 * Replace an exercise in a local session (or optimistically in memory).
 * Returns { session, mode, source, replacement } where replacement is the new
 * exercise for mode B or the updated source for mode A.
 */
export function replaceExerciseInLocalSession(
    session,
    sourceExerciseId,
    catalogExercise,
    historySessions = [],
    { clientRequestId = null } = {},
) {
    if (!session || !catalogExercise) return null;
    const exercises = sortedExercises(session);
    const source = exercises.find((ex) => String(ex.id) === String(sourceExerciseId));
    if (!source) throw new Error('Упражнение не найдено');
    const sourceType = source.exercise_type || 'weight_reps';
    const targetType = catalogExercise.exercise_type || 'weight_reps';
    if (isCardio(sourceType) !== isCardio(targetType)) {
        throw new Error('Нельзя заменить силовое упражнение на кардио или наоборот');
    }
    if (
        source.catalog_id != null
        && catalogExercise.id != null
        && Number(source.catalog_id) === Number(catalogExercise.id)
    ) {
        throw new Error('Упражнение уже выбрано');
    }

    const sourceSets = sortedSets(source);
    const completed = sourceSets.filter((s) => s.is_completed);
    const incomplete = sourceSets.filter((s) => !s.is_completed);
    if (!incomplete.length) throw new Error('Нет незавершённых подходов для замены');
    if (clientRequestId && source.substitution_request_id === clientRequestId) {
        return { session, mode: 'noop', source, replacement: source };
    }

    const meta = catalogMeta(source, catalogExercise);
    const metaExercise = {
        id: catalogExercise.id ?? null,
        catalog_id: catalogExercise.id ?? catalogExercise.catalog_id ?? null,
        name: catalogExercise.name,
        exercise_type: targetType,
    };
    const applicableHistory = findHistorySetsForCatalogExercise(historySessions, metaExercise, session.isLocal ? null : session.id);

    if (!completed.length) {
        // Mode A: replace in the same position.
        const rest = isCardio(targetType)
            ? null
            : (source.rest_seconds != null ? Number(source.rest_seconds) : 90);
        Object.assign(source, meta, { exercise_type: targetType, rest_seconds: rest });
        if (clientRequestId) source.substitution_request_id = clientRequestId;
        source.sets = seedSets({
            session,
            exerciseId: source.id,
            count: sourceSets.length,
            referenceSets: sourceSets,
            historySets: applicableHistory,
            exerciseType: targetType,
            restSeconds: rest,
            idBase: nextTempSetId(session, 0),
        });
        return { session, mode: 'inplace', source, replacement: source };
    }

    // Mode B: keep A's completed sets, create B for the remaining sets.
    const newId = nextTempExerciseId(session);
    const remainingRest = isCardio(targetType)
        ? null
        : (source.rest_seconds != null ? Number(source.rest_seconds) : 90);
    source.sets = completed.map((set, index) => ({
        ...set,
        set_number: index + 1,
        rest_time_seconds: set.rest_time_seconds ?? null,
    }));
    const order = Number(source.order) || 0;
    for (const other of session.exercises || []) {
        if (String(other.id) !== String(source.id) && (Number(other.order) || 0) > order) {
            other.order = (Number(other.order) || 0) + 1;
        }
    }
    const replacement = {
        ...meta,
        id: newId,
        exercise_id: newId,
        order: order + 1,
        exercise_type: targetType,
        equipment: meta.equipment,
        muscle_targets: meta.muscle_targets,
        rest_seconds: remainingRest,
        superset_group: source.superset_group ?? null,
        substituted_for_id: source.id,
        substitution_request_id: clientRequestId,
        sets: [],
    };
    replacement.sets = seedSets({
        session,
        exerciseId: newId,
        count: incomplete.length,
        referenceSets: incomplete,
        historySets: applicableHistory,
        exerciseType: targetType,
        restSeconds: remainingRest,
        idBase: nextTempSetId(session, 100),
    });
    session.exercises = [...(session.exercises || []), replacement];
    session.exercises.sort((a, b) => (Number(a.order) || 0) - (Number(b.order) || 0));
    return { session, mode: 'split', source, replacement };
}

/**
 * Remove an exercise (with its sets) from a session, closing the order gap,
 * unlinking replacement chains that pointed at it and dissolving a superset
 * left with a single member. Mutates and returns the removed exercise, or
 * null when it was not found.
 */
export function deleteExerciseFromSession(session, exerciseId) {
    if (!session?.exercises) return null;
    const index = session.exercises.findIndex((ex) => String(ex.id) === String(exerciseId));
    if (index < 0) return null;
    const [removed] = session.exercises.splice(index, 1);
    for (const other of session.exercises) {
        if (other.substituted_for_id != null && String(other.substituted_for_id) === String(removed.id)) {
            other.substituted_for_id = null;
        }
    }
    const ordered = sortedExercises(session);
    ordered.forEach((exercise, order) => { exercise.order = order; });
    session.exercises = ordered;
    dissolveSingletonCombos(session);
    return removed;
}

export function getComboGroupMembers(session, group) {
    const label = normalizeGroup(group);
    if (!label) return [];
    return sortedExercises(session).filter((ex) => ex.superset_group === label);
}

export function nextAvailableComboGroup(session) {
    const used = new Set(
        sortedExercises(session)
            .map((ex) => normalizeGroup(ex.superset_group))
            .filter(Boolean)
    );
    for (const group of COMBO_GROUPS) {
        if (!used.has(group)) return group;
    }
    return null;
}

/** Make combo members contiguous, preserving relative order and block position. */
export function normalizeComboOrder(session) {
    if (!session?.exercises) return session;
    const ordered = sortedExercises(session);
    const result = [];
    const emittedGroups = new Set();
    for (const exercise of ordered) {
        const group = normalizeGroup(exercise.superset_group);
        if (!group) {
            result.push(exercise);
            continue;
        }
        if (emittedGroups.has(group)) continue;
        emittedGroups.add(group);
        const members = ordered.filter((ex) => normalizeGroup(ex.superset_group) === group);
        result.push(...members);
    }
    result.forEach((exercise, index) => {
        exercise.order = index;
    });
    session.exercises = result;
    return session;
}

/** Remove lone-member groups and renumber orders sequentially. */
export function dissolveSingletonCombos(session) {
    if (!session?.exercises) return session;
    const counts = new Map();
    for (const exercise of session.exercises) {
        const group = normalizeGroup(exercise.superset_group);
        if (group) counts.set(group, (counts.get(group) || 0) + 1);
    }
    for (const exercise of session.exercises) {
        const group = normalizeGroup(exercise.superset_group);
        if (group && (counts.get(group) || 0) < 2) {
            exercise.superset_group = null;
        } else if (group) {
            exercise.superset_group = group;
        }
    }
    return normalizeComboOrder(session);
}

export function addToCombo(session, exerciseId, partnerIdOrGroup) {
    const exercises = session?.exercises || [];
    const exercise = exercises.find((ex) => String(ex.id) === String(exerciseId));
    if (!exercise) throw new Error('Упражнение не найдено');
    if (isCardio(exercise.exercise_type)) throw new Error('Супер-сет доступен только для силовых упражнений');
    const existingGroup = normalizeGroup(partnerIdOrGroup);
    if (existingGroup && COMBO_GROUPS.includes(existingGroup)) {
        const members = getComboGroupMembers(session, existingGroup);
        if (members.length < 1) throw new Error('Группа не найдена');
        exercise.superset_group = existingGroup;
        return dissolveSingletonCombos(session);
    }
    const partner = exercises.find((ex) => String(ex.id) === String(partnerIdOrGroup));
    if (!partner || String(partner.id) === String(exercise.id)) {
        throw new Error('Выберите второе упражнение для супер-сета');
    }
    if (isCardio(partner.exercise_type)) throw new Error('Супер-сет доступен только для силовых упражнений');
    let group = normalizeGroup(partner.superset_group) || normalizeGroup(exercise.superset_group);
    if (!group) {
        group = nextAvailableComboGroup(session);
        if (!group) throw new Error('Можно создать не больше 4 супер-сетов');
    }
    exercise.superset_group = group;
    partner.superset_group = group;
    return dissolveSingletonCombos(session);
}

export function removeFromCombo(session, exerciseId) {
    const exercises = session?.exercises || [];
    const exercise = exercises.find((ex) => String(ex.id) === String(exerciseId));
    if (!exercise) return session;
    exercise.superset_group = null;
    return dissolveSingletonCombos(session);
}

/** Apply a reorder where combos are moved as whole blocks. */
export function buildReorderBlocks(exercises) {
    const ordered = sortedExercises({ exercises });
    const blocks = [];
    const byGroup = new Map();
    for (const exercise of ordered) {
        const group = normalizeGroup(exercise.superset_group);
        if (!group) {
            blocks.push({ type: 'single', id: `ex-${exercise.id}`, group: null, exercises: [exercise] });
            continue;
        }
        if (byGroup.has(group)) continue;
        const members = ordered.filter((ex) => normalizeGroup(ex.superset_group) === group);
        const block = { type: 'combo', id: `combo-${group}`, group, exercises: members };
        byGroup.set(group, block);
        blocks.push(block);
    }
    return blocks;
}

/** Reorder blocks (array of block ids) and return id order + group order. */
export function reorderSessionBlocks(session, orderedBlockIds) {
    if (!session?.exercises) return [];
    const blocks = buildReorderBlocks(session.exercises);
    const byId = new Map(blocks.map((block) => [block.id, block]));
    const arranged = [];
    for (const id of orderedBlockIds) {
        const block = byId.get(id);
        if (block) {
            arranged.push(block);
            byId.delete(id);
        }
    }
    for (const block of blocks) {
        if (byId.has(block.id)) arranged.push(block);
    }
    const orderedExercises = arranged.flatMap((block) => block.exercises);
    orderedExercises.forEach((exercise, index) => {
        exercise.order = index;
    });
    session.exercises = orderedExercises;
    return orderedExercises.map((exercise, index) => ({
        id: exercise.id,
        order: index,
        superset_group: normalizeGroup(exercise.superset_group),
    }));
}
