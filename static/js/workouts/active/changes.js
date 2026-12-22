/**
 * Session structural changes relative to the template baseline:
 * baseline snapshot, persisted events, human-readable diff and template payload
 * builder (collapsing replacement chains A -> B -> C into one slot).
 *
 * Pure helpers accept an injected storage (localStorage-compatible) for tests.
 */

export const CHANGES_STORAGE_PREFIX = 'workout_changes_v1:';

const CARDIO_TYPES = new Set(['duration_only', 'duration_distance']);
const isCardio = (exercise) => CARDIO_TYPES.has(exercise?.exercise_type || 'weight_reps');

const normalizeGroup = (value) => {
    if (value == null) return null;
    const text = String(value).trim().toUpperCase();
    return text || null;
};

const sortedExercises = (session) => [...(session?.exercises || [])]
    .sort((a, b) => (Number(a.order) || 0) - (Number(b.order) || 0) || (Number(a.id) || 0) - (Number(b.id) || 0));

const sortedSets = (exercise) => [...(exercise?.sets || [])]
    .sort((a, b) => (Number(a.set_number) || 0) - (Number(b.set_number) || 0));

export function formatRestClock(seconds) {
    const total = Math.max(0, Math.round(Number(seconds) || 0));
    return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

function resolveExerciseRest(exercise) {
    if (!exercise || isCardio(exercise)) return null;
    if (exercise.rest_seconds != null && Number.isFinite(Number(exercise.rest_seconds))) {
        return Math.max(0, Math.round(Number(exercise.rest_seconds)));
    }
    const firstSet = sortedSets(exercise).find((s) => s.rest_seconds != null);
    return firstSet ? Math.max(0, Math.round(Number(firstSet.rest_seconds))) : 90;
}

export function createBaseline(session) {
    const exercises = sortedExercises(session).map((exercise) => ({
        sessionExerciseId: exercise.id,
        catalogId: exercise.catalog_id ?? null,
        name: exercise.name,
        order: Number(exercise.order) || 0,
        restSeconds: resolveExerciseRest(exercise),
        supersetGroup: normalizeGroup(exercise.superset_group),
        setCount: (exercise.sets || []).length,
        setTypes: (exercise.sets || []).map((set) => set.set_type || 'normal'),
    }));
    return {
        version: 1,
        templateId: session?.template_id ?? null,
        sessionName: session?.name || '',
        savedAt: Date.now(),
        exercises,
        events: [],
    };
}

function readStored(storage, sessionKey) {
    if (!storage || !sessionKey) return null;
    try {
        const raw = storage.getItem(`${CHANGES_STORAGE_PREFIX}${sessionKey}`);
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        if (!parsed || parsed.version !== 1) return null;
        return parsed;
    } catch (error) {
        return null;
    }
}

function writeStored(storage, sessionKey, state) {
    if (!storage || !sessionKey) return;
    try {
        storage.setItem(`${CHANGES_STORAGE_PREFIX}${sessionKey}`, JSON.stringify(state));
    } catch (error) {
        console.warn('[Changes] Failed to persist changes state:', error);
    }
}

export function clearChangesState(storage, sessionKey) {
    if (!storage || !sessionKey) return;
    try {
        storage.removeItem(`${CHANGES_STORAGE_PREFIX}${sessionKey}`);
    } catch (error) {
        // Best-effort.
    }
}

/** Load baseline or create/save it on first open of a session. */
export function ensureChangesState(storage, session, sessionKey = null) {
    if (!session) return null;
    const key = sessionKey ?? (session.isLocal ? session.key : String(session.id ?? ''));
    const existing = readStored(storage, key);
    if (existing) {
        // Persisted baseline is the reference for the whole session.
        return { ...existing, sessionKey: key };
    }
    const state = { ...createBaseline(session), sessionKey: key };
    writeStored(storage, key, state);
    return state;
}

export function loadChangesState(storage, sessionKey) {
    const state = readStored(storage, sessionKey);
    return state ? { ...state, sessionKey } : null;
}

export function saveChangesState(storage, sessionKey, state) {
    writeStored(storage, sessionKey, state);
}

export function recordChangeEvent(storage, sessionKey, event) {
    if (!storage || !sessionKey || !event) return;
    const state = readStored(storage, sessionKey);
    if (!state) return;
    const events = Array.isArray(state.events) ? state.events : [];
    events.push({ ...event, at: event.at ?? Date.now() });
    state.events = events.slice(-100);
    writeStored(storage, sessionKey, state);
}

function chainForRoot(session, root) {
    const exercises = session?.exercises || [];
    const chain = [root];
    let current = root;
    const seen = new Set([String(root.id)]);
    for (let guard = 0; guard < 20; guard += 1) {
        const child = exercises.find((ex) => (
            String(ex.substituted_for_id) === String(current.id)
            && !seen.has(String(ex.id))
        ));
        if (!child) break;
        seen.add(String(child.id));
        chain.push(child);
        current = child;
    }
    return chain;
}

function findRootForExercise(session, exercise) {
    const byId = new Map((session?.exercises || []).map((ex) => [String(ex.id), ex]));
  let current = exercise;
    const seen = new Set();
    while (current?.substituted_for_id != null && !seen.has(String(current.id))) {
        seen.add(String(current.id));
        const parent = byId.get(String(current.substituted_for_id));
        if (!parent) break;
        current = parent;
    }
    return current;
}

/** Build effective slots: replacement chains collapse to the final exercise. */
export function buildSessionSlots(session) {
    const roots = sortedExercises(session).filter((exercise) => {
        if (exercise.substituted_for_id == null) return true;
        return !(session?.exercises || []).some(
            (other) => String(other.id) === String(exercise.substituted_for_id)
        );
    });
    const seenRoots = new Set();
    const slots = [];
    for (const root of roots) {
        if (seenRoots.has(String(root.id))) continue;
        seenRoots.add(String(root.id));
        const chain = chainForRoot(session, root);
        const final = chain[chain.length - 1];
        slots.push({
            root,
            final,
            chain,
            order: Number(root.order) || 0,
            supersetGroup: normalizeGroup(final.superset_group ?? root.superset_group),
        });
    }
    slots.sort((a, b) => a.order - b.order || Number(a.root.id) - Number(b.root.id));
    return slots;
}

function computeReorderChanges(baselineExercises, session, slots) {
    const baselineById = new Map(
        (baselineExercises || []).map((slot) => [String(slot.sessionExerciseId), slot])
    );
    const baselineOrder = [...(baselineExercises || [])]
        .sort((a, b) => (Number(a.order) || 0) - (Number(b.order) || 0))
        .map((slot) => String(slot.sessionExerciseId));
    const currentOrder = slots.map((slot) => String(slot.root.id));
    if (baselineOrder.length === 0) return [];
    const commonBaseline = baselineOrder.filter((id) => currentOrder.includes(id));
    const commonCurrent = currentOrder.filter((id) => commonBaseline.includes(id));
    if (commonBaseline.join('|') === commonCurrent.join('|')) return [];
    const changes = [];
    commonCurrent.forEach((id, index) => {
        const baseIndex = commonBaseline.indexOf(id);
        if (baseIndex !== index) {
            const slot = slots.find((s) => String(s.root.id) === id);
            changes.push({
                type: 'reorder',
                exerciseId: id,
                name: slot?.final?.name || 'Упражнение',
                from: baseIndex + 1,
                to: index + 1,
                text: `${slot?.final?.name || 'Упражнение'} — на ${index + 1}-е место`,
            });
        }
    });
    return changes;
}

/**
 * Human-readable structural diff baseline -> current session.
 * Normal set completion and typed weights produce no changes.
 */
export function computeSessionChanges(baseline, session) {
    if (!baseline) return [];
    const baselineExercises = baseline.exercises || [];
    const baselineById = new Map(
        baselineExercises.map((slot) => [String(slot.sessionExerciseId), slot])
    );
    const slots = buildSessionSlots(session);
    const changes = [];

    for (const slot of slots) {
        const base = baselineById.get(String(slot.root.id));
        const chain = slot.chain;
        const final = slot.final;

        // Replacement: chain root -> final, or in-place identity change.
        if (chain.length > 1 || (base && (
            (base.catalogId != null && final.catalog_id != null && Number(base.catalogId) !== Number(final.catalog_id))
            || (base.catalogId == null && base.name !== final.name)
        ))) {
            const replacedNames = chain.map((ex) => ex.name).filter((name, i, arr) => i === 0 || name !== arr[i - 1]);
            const originalSets = base?.setCount ?? chain.reduce((sum, ex) => sum + (ex.sets || []).length, 0);
            const replacedSets = chain.length > 1
                ? (slot.root.sets || []).length
                : originalSets;
            changes.push({
                type: 'replace',
                fromId: slot.root.id,
                toId: final.id,
                fromName: base?.name || slot.root.name,
                toName: final.name,
                chainNames: replacedNames,
                replacedSets,
                originalSets,
                text: replacedNames.join(' → '),
            });
        }

        // Rest target changed (only when kept/changed on the slot).
        const baseRest = base ? base.restSeconds : null;
        const currentRest = resolveExerciseRest(final);
        if (base && baseRest != null && currentRest != null && Number(baseRest) !== Number(currentRest)) {
            changes.push({
                type: 'rest',
                exerciseId: final.id,
                name: final.name,
                from: baseRest,
                to: currentRest,
                text: `Отдых: ${final.name} — ${formatRestClock(baseRest)} → ${formatRestClock(currentRest)}`,
            });
        }

        // Set count changes for the slot (chain totals only for replacement?).
        const currentSetCount = chain.length > 1
            ? chain.reduce((sum, ex) => sum + (ex.sets || []).length, 0)
            : (final.sets || []).length;
        if (base && currentSetCount !== base.setCount && chain.length === 1) {
            const diff = currentSetCount - base.setCount;
            changes.push({
                type: diff > 0 ? 'set_added' : 'set_removed',
                exerciseId: final.id,
                name: final.name,
                delta: diff,
                from: base.setCount,
                to: currentSetCount,
                text: diff > 0
                    ? `+${diff} ${diff === 1 ? 'подход' : 'подхода'} в ${final.name}`
                    : `${diff} ${Math.abs(diff) === 1 ? 'подход' : 'подхода'} в ${final.name}`,
            });
        }

        // Combo membership changes.
        const baseGroup = base ? normalizeGroup(base.supersetGroup) : null;
        const currentGroup = normalizeGroup(final.superset_group ?? slot.root.superset_group);
        if (base && baseGroup !== currentGroup) {
            if (currentGroup && !baseGroup) {
                changes.push({
                    type: 'combo',
                    action: 'added',
                    exerciseId: final.id,
                    name: final.name,
                    group: currentGroup,
                    text: `Супер-сет ${currentGroup}: ${final.name} добавлен${/а$/.test(final.name) ? 'а' : ''}`,
                });
            } else if (!currentGroup && baseGroup) {
                changes.push({
                    type: 'combo',
                    action: 'removed',
                    exerciseId: final.id,
                    name: final.name,
                    group: baseGroup,
                    text: `Супер-сет ${baseGroup}: ${final.name} убран${/а$/.test(final.name) ? 'а' : ''}`,
                });
            } else if (currentGroup !== baseGroup) {
                changes.push({
                    type: 'combo',
                    action: 'moved',
                    exerciseId: final.id,
                    name: final.name,
                    group: currentGroup,
                    fromGroup: baseGroup,
                    text: `Супер-сет ${baseGroup} → ${currentGroup}: ${final.name}`,
                });
            }
        }
    }

    // Added / removed exercises relative to baseline.
    const baselineIds = new Set(baselineExercises.map((slot) => String(slot.sessionExerciseId)));
    for (const slot of slots) {
        if (slot.root.substituted_for_id != null) continue;
        if (!baselineIds.has(String(slot.root.id)) && !baselineById.has(String(slot.root.id))) {
            changes.push({
                type: 'exercise_added',
                exerciseId: slot.final.id,
                name: slot.final.name,
                text: `+ ${slot.final.name}`,
            });
        }
    }
    const currentIds = new Set(slots.map((slot) => String(slot.root.id)));
    for (const base of baselineExercises) {
        if (!currentIds.has(String(base.sessionExerciseId))) {
            changes.push({
                type: 'exercise_removed',
                exerciseId: base.sessionExerciseId,
                name: base.name,
                text: `− ${base.name}`,
            });
        }
    }

    // Reorder of remaining slots.
    const reordered = computeReorderChanges(baselineExercises, session, slots);
    changes.push(...reordered);

    return changes;
}

export function formatChangeLine(change) {
    if (!change) return '';
    if (change.type === 'replace') {
        const detail = change.chainNames?.length > 1
            ? change.chainNames.join(' → ')
            : `${change.fromName} → ${change.toName}`;
        if (change.replacedSets != null && change.originalSets != null) {
            return `${detail} (${change.replacedSets} ${pluralSets(change.replacedSets)} заменено; в шаблоне — ${change.originalSets} ${pluralSets(change.originalSets)})`;
        }
        return detail;
    }
    if (change.type === 'reorder') {
        return `Порядок: ${change.text}`;
    }
    if (change.type === 'combo' && change.action === 'added') {
        return `Супер-сет ${change.group}: добавлен ${change.name}`;
    }
    return change.text || '';
}

export function pluralSets(count) {
    const n = Math.abs(Number(count) || 0);
    const mod10 = n % 10;
    const mod100 = n % 100;
    if (mod10 === 1 && mod100 !== 11) return 'подход';
    if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return 'подхода';
    return 'подходов';
}

export function formatChangesList(changes) {
    return (changes || []).map(formatChangeLine).filter(Boolean);
}

function workingSets(exercise) {
    return sortedSets(exercise).filter((set) => (
        (set.set_type || 'normal') !== 'warmup' && (set.set_type || 'normal') !== 'drop'
    ));
}

function referenceSet(exercise) {
    const working = workingSets(exercise);
    const completed = working.filter((set) => set.is_completed && (
        Number(set.weight_kg) > 0 || Number(set.reps) > 0
        || Number(set.duration_seconds) > 0 || Number(set.distance_m) > 0
    ));
    return completed[completed.length - 1] || working[0] || sortedSets(exercise)[0] || null;
}

/**
 * Build the template `exercises` payload from the current session.
 * Chains A -> B -> C collapse to one slot at A's position with C's data and the
 * original slot's set count.
 */
export function buildTemplateExercises(session, baseline = null) {
    const baselineById = new Map(
        (baseline?.exercises || []).map((slot) => [String(slot.sessionExerciseId), slot])
    );
    const slots = buildSessionSlots(session);
    return slots.map((slot, index) => {
        const final = slot.final;
        const base = baselineById.get(String(slot.root.id));
        const cardio = isCardio(final);
        const reference = referenceSet(final);
        const baselineCount = base?.setCount;
        let targetSets;
        if (cardio) {
            targetSets = Math.max(1, (final.sets || []).length || baselineCount || 1);
        } else if (baselineCount != null) {
            targetSets = Math.max(1, baselineCount);
        } else if (slot.chain.length > 1) {
            targetSets = Math.max(1, slot.chain.reduce((sum, ex) => sum + (ex.sets || []).length, 0));
        } else {
            targetSets = Math.max(1, (final.sets || []).length);
        }
        let restSeconds;
        if (cardio) {
            restSeconds = 0;
        } else if (final.rest_seconds != null) {
            restSeconds = Math.max(0, Math.round(Number(final.rest_seconds)));
        } else if (base?.restSeconds != null) {
            restSeconds = Math.max(0, Math.round(Number(base.restSeconds)));
        } else {
            restSeconds = Math.max(0, Math.round(Number(resolveExerciseRest(final) ?? 90)));
        }
        const completedWeight = Number(reference?.weight_kg);
        return {
            name: final.name,
            catalog_id: final.catalog_id ?? null,
            order: index,
            target_sets: targetSets,
            target_reps: cardio ? null : (reference?.reps != null ? Math.round(Number(reference.reps)) : 10),
            target_weight_kg: cardio ? null : (completedWeight > 0 ? completedWeight : null),
            target_duration_seconds: cardio
                ? (reference?.duration_seconds != null ? Math.round(Number(reference.duration_seconds)) : null)
                : null,
            target_distance_m: cardio && (final.exercise_type || '') === 'duration_distance'
                ? (reference?.distance_m != null ? Math.round(Number(reference.distance_m)) : null)
                : null,
            exercise_type: final.exercise_type || 'weight_reps',
            rest_seconds: restSeconds,
            superset_group: normalizeGroup(final.superset_group ?? slot.root.superset_group),
            notes: final.notes ?? null,
        };
    });
}

/**
 * Build the "update template?" payload for either the existing template or a
 * new free-form template. Returns null when there are no changes to offer.
 */
export function buildTemplateUpdatePayload(session, baseline, changes = null) {
    const list = changes || computeSessionChanges(baseline, session);
    if (!list.length) return null;
    const templateId = (session?.template_id ?? baseline?.templateId ?? null);
    const exercises = buildTemplateExercises(session, baseline);
    if (!exercises.length) return null;
    if (templateId) {
        return {
            kind: 'update',
            templateId,
            title: `Изменить шаблон «${baseline?.sessionName || session?.name || 'Тренировка'}»?`,
            lines: formatChangesList(list),
            changes: list,
            payload: { exercises },
        };
    }
    return {
        kind: 'create',
        templateId: null,
        title: `Сохранить тренировку как шаблон «${session?.name || 'Моя тренировка'}»?`,
        lines: formatChangesList(list),
        changes: list,
        payload: { name: session?.name || 'Моя тренировка', exercises },
    };
}
