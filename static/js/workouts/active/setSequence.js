/**
 * Pure sequencing rules for the active workout: combo (superset) queues, the
 * next set, rest plans and progress. No DOM, storage or network access lives
 * here so the rules can be unit-tested in Node.
 */

export const CARDIO_TYPES = new Set(['duration_only', 'duration_distance']);
export const DEFAULT_REST_SECONDS = 90;

const numberOrder = (value, fallback = 0) => {
    const n = Number(value);
    return Number.isFinite(n) ? n : fallback;
};

const sortedByOrder = (items = []) => [...items].sort((a, b) => {
    const orderDiff = numberOrder(a?.order, 0) - numberOrder(b?.order, 0);
    if (orderDiff !== 0) return orderDiff;
    return numberOrder(a?.id, 0) - numberOrder(b?.id, 0);
});

const sortedSets = (exercise) => [...(exercise?.sets || [])]
    .sort((a, b) => numberOrder(a?.set_number, 0) - numberOrder(b?.set_number, 0));

export function isCardioExercise(exercise) {
    return CARDIO_TYPES.has(exercise?.exercise_type || 'weight_reps');
}

export function getExerciseRestSeconds(exercise) {
    if (!exercise || isCardioExercise(exercise)) return 0;
    const own = exercise.rest_seconds;
    if (own !== null && own !== undefined && Number.isFinite(Number(own))) {
        return Math.max(0, Math.round(Number(own)));
    }
    const sets = sortedSets(exercise);
    const fromSet = sets.find((s) => s?.rest_seconds !== null && s?.rest_seconds !== undefined);
    if (fromSet) return Math.max(0, Math.round(Number(fromSet.rest_seconds)));
    return DEFAULT_REST_SECONDS;
}

export function getExerciseProgress(exercise) {
    const sets = exercise?.sets || [];
    const total = sets.length;
    const completed = sets.filter((s) => s?.is_completed).length;
    const percent = total > 0 ? Math.round((completed / total) * 100) : 0;
    let state = 'empty';
    if (total > 0 && completed === total) state = 'complete';
    else if (completed > 0) state = 'partial';
    return { completed, total, percent, state };
}

export function getWorkoutProgress(session) {
    let total = 0;
    let completed = 0;
    for (const exercise of session?.exercises || []) {
        const sets = exercise?.sets || [];
        total += sets.length;
        completed += sets.filter((s) => s?.is_completed).length;
    }
    const percent = total > 0 ? Math.round((completed / total) * 100) : 0;
    return { total, completed, percent };
}

/** Exercises of a combo group, in session order. */
export function getComboGroup(session, groupLabel) {
    if (!groupLabel) return [];
    return sortedByOrder(session?.exercises || [])
        .filter((ex) => ex?.superset_group === groupLabel);
}

export function findExercise(session, exerciseId) {
    return (session?.exercises || []).find((ex) => String(ex.id) === String(exerciseId)) || null;
}

/**
 * Deterministic combo queue in "round -> position" order, skipping completed
 * sets. Entries carry the set number/round/position so the UI can build hints.
 */
export function buildComboQueue(exercises) {
    const members = sortedByOrder(exercises || []);
    const rounds = Math.max(0, ...members.map((ex) => (ex?.sets || []).length));
    const queue = [];
    for (let roundIndex = 0; roundIndex < rounds; roundIndex += 1) {
        members.forEach((exercise, position) => {
            const sets = sortedSets(exercise);
            const set = sets[roundIndex];
            if (!set || set.is_completed) return;
            queue.push({
                exercise,
                exerciseId: exercise.id,
                set,
                setId: set.id,
                setNumber: set.set_number,
                round: roundIndex + 1,
                position,
                totalRounds: rounds,
            });
        });
    }
    return queue;
}

/**
 * Next incomplete set in the combo queue. The queue is deterministic even when
 * sets were completed out of order: it is always the first uncompleted entry in
 * "round -> position" order. `currentSet` is accepted for callers that ask
 * before mutating state; when it is still incomplete it is skipped.
 */
export function nextInCombo(groupOrSession, currentSet = null, groupLabel = null) {
    let members;
    if (Array.isArray(groupOrSession)) {
        members = groupOrSession;
    } else if (groupLabel) {
        members = getComboGroup(groupOrSession, groupLabel);
    } else {
        members = groupOrSession?.exercises || [];
    }
    const currentId = currentSet?.id;
    const rounds = Math.max(0, ...members.map((ex) => (ex?.sets || []).length));
    for (let roundIndex = 0; roundIndex < rounds; roundIndex += 1) {
        const sortedMembers = sortedByOrder(members);
        for (let position = 0; position < sortedMembers.length; position += 1) {
            const exercise = sortedMembers[position];
            const set = sortedSets(exercise)[roundIndex];
            if (!set) continue;
            if (set.is_completed) continue;
            if (currentId != null && String(set.id) === String(currentId)) continue;
            return {
                exercise,
                exerciseId: exercise.id,
                set,
                setId: set.id,
                setNumber: set.set_number,
                round: roundIndex + 1,
                position,
                totalRounds: rounds,
            };
        }
    }
    return null;
}

export function getNextSet(exercise, currentSet) {
    if (!exercise) return null;
    const sets = sortedSets(exercise);
    const currentId = currentSet?.id;
    if (currentId != null) {
        const index = sets.findIndex((s) => String(s.id) === String(currentId));
        if (index >= 0) {
            for (let i = index + 1; i < sets.length; i += 1) {
                if (!sets[i].is_completed) return sets[i];
            }
            return null;
        }
    }
    return sets.find((s) => !s.is_completed) || null;
}

function fullRestPlan({
    ownerExercise,
    ownerSet,
    nextExercise,
    nextSet,
    restAutoStart,
    templateRestSeconds,
}) {
    if (!nextExercise || isCardioExercise(nextExercise)) {
        return null;
    }
    if (nextSet?.set_type === 'drop') return null;
    const nextExerciseId = nextExercise.id;
    if (restAutoStart && restAutoStart.get && restAutoStart.get(Number(nextExerciseId)) === false) {
        return null;
    }
    let durationSec = nextExercise.rest_seconds;
    if (durationSec === null || durationSec === undefined) {
        if (templateRestSeconds && templateRestSeconds.get) {
            const fromTemplate = templateRestSeconds.get(Number(nextExerciseId));
            if (fromTemplate !== null && fromTemplate !== undefined) durationSec = fromTemplate;
        }
    }
    if (durationSec === null || durationSec === undefined) {
        durationSec = getExerciseRestSeconds(nextExercise);
    }
    durationSec = Math.max(0, Math.round(Number(durationSec) || 0));
    if (durationSec <= 0) return null;
    return {
        kind: 'rest',
        durationSec,
        ownerSetId: ownerSet.id,
        ownerExerciseId: ownerExercise.id,
        nextExerciseId: nextExerciseId,
        nextSetId: nextSet ? nextSet.id : null,
    };
}

/**
 * Decide what happens after `completedSet` of `completedExercise` is checked.
 *
 * Options:
 * - `restAutoStart`: Map<exerciseId, boolean> (false disables full rest only)
 * - `templateRestSeconds`: Map<exerciseId, number> fallback from the template
 * - `transitionSeconds`: global preference 0 (default) or 15
 */
export function buildRestPlan({
    session,
    exercise,
    set: completedSet,
    restAutoStart = null,
    templateRestSeconds = null,
    transitionSeconds = 0,
}) {
    if (!session || !exercise || !completedSet) return { kind: 'none' };
    if (isCardioExercise(exercise)) return { kind: 'none' };

    // Treat the just-completed set as completed even if the caller asks before
    // mutating the object.
    const snapshot = {
        ...session,
        exercises: (session.exercises || []).map((ex) => {
            if (String(ex.id) !== String(exercise.id)) return ex;
            return {
                ...ex,
                sets: (ex.sets || []).map((s) => (
                    String(s.id) === String(completedSet.id)
                        ? { ...s, is_completed: true }
                        : s
                )),
            };
        }),
    };

    const group = exercise.superset_group || null;
    if (group) {
        const memberIds = new Set(
            getComboGroup(snapshot, group).map((ex) => String(ex.id))
        );
        const memberExercises = (snapshot.exercises || []).filter((ex) =>
            memberIds.has(String(ex.id))
        );
        if (memberExercises.length >= 2) {
            const queue = buildComboQueue(memberExercises);
            const nextEntry = queue[0] || null;
            if (!nextEntry) return { kind: 'none', reason: 'combo_complete' };
            const nextExercise = nextEntry.exercise;
            const nextSet = nextEntry.set;
            if (nextSet?.set_type === 'drop') return { kind: 'none' };
            if (String(nextExercise.id) === String(exercise.id)) {
                const plan = fullRestPlan({
                    ownerExercise: exercise,
                    ownerSet: completedSet,
                    nextExercise,
                    nextSet,
                    restAutoStart,
                    templateRestSeconds,
                });
                return plan || { kind: 'none' };
            }
            // Round of the completed set in the combo's own round order.
            const sortedCurrentSets = sortedSets(exercise);
            const currentRoundIndex = sortedCurrentSets.findIndex(
                (s) => String(s.id) === String(completedSet.id)
            );
            const currentRound = currentRoundIndex >= 0 ? currentRoundIndex + 1 : 1;
            if (nextEntry.round > currentRound) {
                // Next round: full rest of the exercise we are returning to.
                const plan = fullRestPlan({
                    ownerExercise: exercise,
                    ownerSet: completedSet,
                    nextExercise,
                    nextSet,
                    restAutoStart,
                    templateRestSeconds,
                });
                return plan || { kind: 'none' };
            }
            // Same round, another exercise: short transition (0 or 15 sec).
            const seconds = Math.max(0, Math.round(Number(transitionSeconds) || 0));
            if (seconds <= 0) return { kind: 'none' };
            return {
                kind: 'transition',
                durationSec: seconds,
                ownerSetId: completedSet.id,
                ownerExerciseId: exercise.id,
                nextExerciseId: nextExercise.id,
                nextSetId: nextSet ? nextSet.id : null,
            };
        }
    }

    // Regular exercise: rest only when another set of the same exercise remains.
    const nextSet = getNextSet(exercise, completedSet);
    if (!nextSet) return { kind: 'none' };
    const plan = fullRestPlan({
        ownerExercise: exercise,
        ownerSet: completedSet,
        nextExercise: exercise,
        nextSet,
        restAutoStart,
        templateRestSeconds,
    });
    return plan || { kind: 'none' };
}

/** First exercise that still has an incomplete set, or null when all done. */
export function getNextIncompleteExercise(session, { afterExerciseId = null } = {}) {
    const exercises = sortedByOrder(session?.exercises || []);
    const startIndex = afterExerciseId == null
        ? 0
        : Math.max(0, exercises.findIndex((ex) => String(ex.id) === String(afterExerciseId)) + 1);
    const ordered = afterExerciseId == null
        ? exercises
        : [...exercises.slice(startIndex), ...exercises.slice(0, startIndex)];
    for (const exercise of ordered) {
        if ((exercise?.sets || []).some((s) => !s.is_completed)) return exercise;
    }
    return null;
}

/** Initial carousel target: saved id, else first incomplete, else finish card. */
export function pickInitialExerciseId(session, savedExerciseId = null) {
    const exercises = sortedByOrder(session?.exercises || []);
    if (savedExerciseId != null && exercises.some((ex) => String(ex.id) === String(savedExerciseId))) {
        return String(savedExerciseId);
    }
    const next = getNextIncompleteExercise({ ...session, exercises });
    return next ? String(next.id) : null;
}

/**
 * After completing a set inside a combo, decide which card should be brought
 * into focus (only when the next set belongs to another exercise).
 */
export function getComboNextExerciseId(session, exercise, completedSet) {
    if (!exercise?.superset_group) return null;
    const group = getComboGroup({ ...session, exercises: (session.exercises || []).map((ex) => (
        String(ex.id) === String(exercise.id)
            ? {
                ...ex,
                sets: (ex.sets || []).map((s) => (
                    String(s.id) === String(completedSet.id)
                        ? { ...s, is_completed: true }
                        : s
                )),
            }
            : ex
    )) }, exercise.superset_group);
    if (group.length < 2) return null;
    const nextEntry = buildComboQueue(group)[0];
    if (!nextEntry) return null;
    if (String(nextEntry.exerciseId) === String(exercise.id)) return null;
    return nextEntry.exerciseId;
}

export function getComboRoundInfo(session, exercise) {
    if (!exercise?.superset_group) return null;
    const group = getComboGroup(session, exercise.superset_group);
    if (group.length < 2) return null;
    const sets = sortedSets(exercise);
    const incomplete = sets.findIndex((s) => !s.is_completed);
    const completed = sets.filter((s) => s.is_completed).length;
    const maxRounds = Math.max(...group.map((ex) => (ex?.sets || []).length), sets.length);
    const round = incomplete >= 0 ? incomplete + 1 : Math.min(sets.length || 1, maxRounds);
    return {
        group: exercise.superset_group,
        round,
        totalRounds: maxRounds,
        completed,
        totalSets: sets.length,
    };
}
