/**
 * Deterministic recommended-weight calculation for the active workout.
 *
 * Pure module: the input is the user's completed history (already loaded by
 * the workout screen), the session exercise and a target rep count. No LLM, no
 * network. Different exercises never share history: matching is strict by
 * catalog id with a normalized-name fallback only for legacy rows without ids.
 */

const LOWER_BODY_GROUPS = new Set([
    'quadriceps',
    'hamstrings',
    'glutes',
    'calves',
    'adductors',
    'legs',
]);
const BARBELL_EQUIPMENT = new Set(['barbell', 'smith_machine', 'ez_bar']);
const CARDIO_TYPES = new Set(['duration_only', 'duration_distance']);
const DAY_MS = 24 * 60 * 60 * 1000;

export function normalizeName(name) {
    return String(name || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

function roundToStep(value, step) {
    if (!Number.isFinite(value)) return 0;
    const rounded = Math.round(value / step) * step;
    return Number(rounded.toFixed(2));
}

function median(values) {
    const nums = values.filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
    if (!nums.length) return null;
    const mid = Math.floor(nums.length / 2);
    return nums.length % 2 ? nums[mid] : (nums[mid - 1] + nums[mid]) / 2;
}

export function exerciseStepKg(exercise) {
    const targets = Array.isArray(exercise?.muscle_targets) ? exercise.muscle_targets : [];
    const primaries = targets.filter((t) => t?.role !== 'secondary');
    const groups = new Set((primaries.length ? primaries : targets).map((t) => t?.muscle_group));
    const isLower = [...groups].some((g) => LOWER_BODY_GROUPS.has(g));
    const equipment = String(exercise?.equipment || '');
    if (isLower && BARBELL_EQUIPMENT.has(equipment)) return 5;
    return 2.5;
}

function matchesExercise(candidate, exercise) {
    if (!candidate || !exercise) return false;
    const targetCatalogId = exercise.catalog_id != null ? Number(exercise.catalog_id) : null;
    const candidateCatalogId = candidate.catalog_id != null ? Number(candidate.catalog_id) : null;
    if (targetCatalogId != null && candidateCatalogId != null) {
        return targetCatalogId === candidateCatalogId;
    }
    return normalizeName(candidate.name) === normalizeName(exercise.name);
}

function timestampOf(session) {
    const raw = session?.completed_at || session?.started_at;
    const ts = raw ? new Date(raw).getTime() : NaN;
    return Number.isFinite(ts) ? ts : 0;
}

function extractWorkSets(sets) {
    return (sets || []).filter((set) => {
        const type = String(set?.set_type || 'normal').toLowerCase();
        return (
            set?.is_completed
            && type !== 'warmup'
            && type !== 'drop'
            && Number(set?.weight_kg) > 0
            && Number.isFinite(Number(set?.reps))
            && Number(set.reps) > 0
        );
    });
}

function bestSet(sets) {
    return [...sets].sort((a, b) => {
        const weightDiff = Number(b.weight_kg) - Number(a.weight_kg);
        if (weightDiff !== 0) return weightDiff;
        return Number(b.reps) - Number(a.reps);
    })[0];
}

function estimateE1rm(set) {
    const weight = Number(set.weight_kg) || 0;
    const reps = Number(set.reps) || 0;
    return weight * (1 + reps / 30);
}

function formatKg(value) {
    return Number(value.toFixed(2)).toString().replace('.', ',');
}

export function buildExerciseHistory(sessions, exercise, { currentSessionId = null } = {}) {
    const entries = [];
    for (const session of sessions || []) {
        if (!session) continue;
        if (session.status && session.status !== 'completed') continue;
        if (currentSessionId != null && String(session.id) === String(currentSessionId)) continue;
        const match = (session.exercises || []).find((ex) => matchesExercise(ex, exercise));
        if (!match) continue;
        const workSets = extractWorkSets(match.sets);
        if (!workSets.length) continue;
        const top = bestSet(workSets);
        entries.push({
            sessionId: session.id,
            timestamp: timestampOf(session),
            sets: workSets,
            e1rm: Math.max(...workSets.map(estimateE1rm)),
            top: { weight: Number(top.weight_kg), reps: Number(top.reps) },
            topWeight: Number(top.weight_kg),
            rpes: workSets
                .map((s) => (s.rpe != null && Number.isFinite(Number(s.rpe)) ? Number(s.rpe) : null))
                .filter((v) => v != null),
            repsValues: workSets.map((s) => Number(s.reps)),
            targetReps: null,
        });
    }
    entries.sort((a, b) => a.timestamp - b.timestamp);
    return entries;
}

/**
 * Compute the recommendation for one session exercise.
 *
 * @returns {{
 *   status: 'no_data'|'calibrating'|'regress'|'plateau_ready'|'plateau_stalled'|'progress'|'normal',
 *   statusLabel: string,
 *   weightKg: number|null,
 *   reps: number,
 *   deltaKg: number,
 *   reason: string,
 *   sparkline: number[],
 *   applicable: boolean,
 *   lastWeightKg: number|null,
 *   stepKg: number,
 * }}
 */
export function computeRecommendation({
    sessions = [],
    exercise = null,
    targetReps = null,
    now = Date.now(),
    currentSessionId = null,
} = {}) {
    const stepKg = exerciseStepKg(exercise || {});
    const isCardio = CARDIO_TYPES.has(exercise?.exercise_type || 'weight_reps');
    const isBodyweight = String(exercise?.equipment || '') === 'bodyweight';
    const base = {
        status: 'no_data',
        statusLabel: 'Нет истории',
        weightKg: null,
        reps: targetReps != null ? Number(targetReps) : 10,
        deltaKg: 0,
        reason: 'Впишите рабочий вес — история появится после первой тренировки.',
        sparkline: [],
        applicable: !isCardio && !isBodyweight,
        lastWeightKg: null,
        stepKg,
    };
    if (isCardio) {
        return { ...base, statusLabel: 'Кардио', reason: '' };
    }

    const entries = buildExerciseHistory(sessions, exercise, { currentSessionId });
    base.sparkline = entries.slice(-8).map((entry) => Math.round(entry.e1rm * 10) / 10);
    if (!entries.length) {
        return base;
    }

    const last = entries[entries.length - 1];
    const derivedTargetReps = targetReps != null && Number.isFinite(Number(targetReps))
        ? Math.round(Number(targetReps))
        : (median(last.repsValues) || last.top.reps || 10);
    const reps = Math.max(1, derivedTargetReps);
    for (const entry of entries) {
        entry.achieved = entry.repsValues.every((value) => value >= reps);
        entry.maxRpe = entry.rpes.length ? Math.max(...entry.rpes) : null;
    }

    const lastWeight = last.topWeight;
    const daysSinceLast = last.timestamp > 0
        ? Math.max(0, Math.floor((now - last.timestamp) / DAY_MS))
        : 0;
    const lastRepsText = last.repsValues.length
        ? `${last.sets.length}×${last.repsValues[0]}`
        : `×${reps}`;
    const result = {
        ...base,
        reps,
        weightKg: lastWeight,
        lastWeightKg: lastWeight,
        reason: '',
    };

    // 1. Calibrating: too little history, or coming back after a long break.
    if (entries.length < 3) {
        return {
            ...result,
            status: 'calibrating',
            statusLabel: 'Калибровка',
            deltaKg: 0,
            reason: `История: ${entries.length} ${entries.length === 1 ? 'тренировка' : 'тренировки'}. Пока без повышения.`,
        };
    }
    if (daysSinceLast > 28) {
        return {
            ...result,
            status: 'calibrating',
            statusLabel: 'После перерыва',
            deltaKg: 0,
            reason: `Последняя тренировка была ${daysSinceLast} дн. назад — сначала вернём рабочий вес.`,
        };
    }

    const previousThree = entries.slice(-4, -1).slice(-3);
    const prevMaxE1rm = previousThree.length
        ? Math.max(...previousThree.map((entry) => entry.e1rm))
        : 0;
    const lastE1rm = last.e1rm;
    const e1rmDrop = prevMaxE1rm > 0 ? (prevMaxE1rm - lastE1rm) / prevMaxE1rm : 0;
    const lastRpe = last.maxRpe;

    // 2. Regression: e1RM fell by >= 3%. It does not require RPE or missed
    // reps: most users never fill RPE, and a real 10% drop must not be ignored.
    if (prevMaxE1rm > 0 && e1rmDrop >= 0.03) {
        const weightKg = roundToStep(lastWeight * 0.9, stepKg);
        return {
            ...result,
            status: 'regress',
            statusLabel: 'Разгрузка',
            weightKg,
            deltaKg: Number((weightKg - lastWeight).toFixed(2)),
            reason: `e1RM упал на ${Math.round(e1rmDrop * 100)}%${lastRpe != null ? `, RPE ${lastRpe}` : ''} — снижаем вес на 10%.`,
        };
    }

    // 3. Plateau: last three sessions stayed within ±1% of top weight/e1RM.
    // A decrease is regression, not a plateau to "increase" from.
    const lastThree = entries.slice(-3);
    const firstOfThree = lastThree[0];
    const topFlat = firstOfThree.topWeight > 0
        ? Math.abs(last.topWeight - firstOfThree.topWeight) / firstOfThree.topWeight <= 0.01
        : true;
    const e1rmFlat = firstOfThree.e1rm > 0
        ? Math.abs(last.e1rm - firstOfThree.e1rm) / firstOfThree.e1rm <= 0.01
        : true;
    const plateau = topFlat || e1rmFlat;

    if (plateau && last.achieved && (lastRpe == null || lastRpe <= 9)) {
        const weightKg = roundToStep(lastWeight + stepKg, stepKg);
        return {
            ...result,
            status: 'plateau_ready',
            statusLabel: 'Плато 3 тр.',
            weightKg,
            deltaKg: Number((weightKg - lastWeight).toFixed(2)),
            reason: `${formatKg(lastWeight)} кг × ${reps} три тренировки подряд → повышаем до ${formatKg(weightKg)} кг.`,
        };
    }
    if (plateau && !last.achieved) {
        return {
            ...result,
            status: 'plateau_stalled',
            statusLabel: 'Плато 3 тр.',
            weightKg: lastWeight,
            deltaKg: 0,
            reason: `Держим ${formatKg(lastWeight)} кг, цель ${last.sets.length}×${reps}: повторы пока не добраны.`,
        };
    }

    // 4. Progress: e1RM or top weight is above the previous sessions.
    const previousMaxTop = entries.slice(0, -1).reduce((max, entry) => Math.max(max, entry.topWeight), 0);
    const previousMaxE1rmAll = entries.slice(0, -1).reduce((max, entry) => Math.max(max, entry.e1rm), 0);
    const growing = last.topWeight > previousMaxTop || lastE1rm > previousMaxE1rmAll + 0.01;
    if (growing) {
        const canIncrease = last.achieved && (lastRpe == null || lastRpe <= 9);
        const weightKg = canIncrease ? roundToStep(lastWeight + stepKg, stepKg) : lastWeight;
        return {
            ...result,
            status: 'progress',
            statusLabel: 'Прогресс',
            weightKg,
            deltaKg: Number((weightKg - lastWeight).toFixed(2)),
            reason: canIncrease
                ? `e1RM растёт (${Math.round(lastE1rm)} кг), все подходы на цели — повышаем вес.`
                : 'e1RM растёт, вес пока не повышаем.',
        };
    }

    // 5. Normal: enough history but no clear plateau/progress signal.
    const canIncrease = last.achieved && (lastRpe == null || lastRpe <= 8.5);
    const weightKg = canIncrease ? roundToStep(lastWeight + stepKg, stepKg) : lastWeight;
    return {
        ...result,
        status: 'normal',
        statusLabel: 'Обычный режим',
        weightKg,
        deltaKg: Number((weightKg - lastWeight).toFixed(2)),
        reason: canIncrease
            ? `Все подходы на цели, RPE ${lastRpe ?? '—'} — можно добавить ${formatKg(stepKg)} кг.`
            : `${formatKg(lastWeight)} кг × ${lastRepsText} — держим рабочий вес.`,
    };
}

/** Convenience helper for a recommendation frozen for the whole session. */
export function buildSessionRecommendations({
    sessions,
    exercises,
    now = Date.now(),
    currentSessionId = null,
}) {
    const map = new Map();
    for (const exercise of exercises || []) {
        const targetReps = pickTargetReps(exercise);
        map.set(String(exercise.id), computeRecommendation({
            sessions,
            exercise,
            targetReps,
            now,
            currentSessionId,
        }));
    }
    return map;
}

export function pickTargetReps(exercise) {
    const sets = [...(exercise?.sets || [])]
        .filter((set) => !set.is_completed && set.set_type !== 'warmup' && set.set_type !== 'drop' && Number(set.reps) > 0)
        .sort((a, b) => Number(a.set_number) - Number(b.set_number));
    if (!sets.length) {
        const any = (exercise?.sets || []).find((set) => Number(set.reps) > 0);
        if (any) return Math.round(Number(any.reps));
        return 10;
    }
    return Math.round(Number(sets[0].reps));
}
