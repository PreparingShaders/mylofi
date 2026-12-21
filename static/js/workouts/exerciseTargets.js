/**
 * Pure exercise target helpers shared by the online catalog, offline cache and
 * the body-map picker. No DOM or API access lives here.
 */

const ROLE_RANK = { primary: 0, secondary: 1 };

function targetsOf(exercise) {
    const targets = exercise?.muscle_targets;
    return Array.isArray(targets) ? targets : [];
}

export function getMatchedTarget(exercise, { group = null, region = null, role = 'any' } = {}) {
    let matches = targetsOf(exercise).filter((target) => {
        if (!target) return false;
        if (region) {
            if (target.region !== region) return false;
            if (group && target.muscle_group !== group) return false;
            return true;
        }
        if (group) return target.muscle_group === group;
        return true;
    });
    if (role && role !== 'any') {
        matches = matches.filter((target) => target.role === role);
    }
    if (!matches.length) return null;
    return [...matches].sort((a, b) => {
        const rankDiff = (ROLE_RANK[a.role] ?? 9) - (ROLE_RANK[b.role] ?? 9);
        if (rankDiff !== 0) return rankDiff;
        return String(a.region || '').localeCompare(String(b.region || ''));
    })[0];
}

export function filterExercisesByTarget(
    exercises,
    { group = null, region = null, role = 'any' } = {}
) {
    const list = Array.isArray(exercises) ? exercises : [];
    const targetActive = Boolean(group || region);
    if (!targetActive && (!role || role === 'any')) {
        return [...list];
    }
    const rows = [];
    for (const exercise of list) {
        const matched = getMatchedTarget(exercise, { group, region, role });
        if (!matched) continue;
        rows.push({ exercise, matched });
    }
    rows.sort((a, b) => {
        const roleDiff = (ROLE_RANK[a.matched.role] ?? 9) - (ROLE_RANK[b.matched.role] ?? 9);
        if (roleDiff !== 0) return roleDiff;
        return String(a.exercise?.name || '').localeCompare(String(b.exercise?.name || ''), 'ru');
    });
    return rows.map((row) => row.exercise);
}

export function sortExercisesByMatchedRole(exercises, targetOptions = {}) {
    const list = Array.isArray(exercises) ? exercises : [];
    const rows = list.map((exercise) => ({
        exercise,
        matched: getMatchedTarget(exercise, targetOptions),
    }));
    rows.sort((a, b) => {
        const roleDiff = (ROLE_RANK[a.matched?.role] ?? 9) - (ROLE_RANK[b.matched?.role] ?? 9);
        if (roleDiff !== 0) return roleDiff;
        return String(a.exercise?.name || '').localeCompare(String(b.exercise?.name || ''), 'ru');
    });
    return rows.map((row) => row.exercise);
}
