/**
 * Live muscle-load preview for the workout builder.
 *
 * Pure helpers shared by the configuration screen and its unit tests. The
 * input is the draft (exercises with target sets/reps and muscle targets) plus
 * the catalog meta payload. The calculation mirrors the backend body-map rule:
 * a working set contributes 1 to the primary muscle group and 0.5 to a
 * secondary one, and the 0..4 visual level uses the same thresholds
 * (<=4, <=8, <=12). Cardio exercises are skipped — they do not produce
 * hypertrophy stimulus sets on the body map.
 */

const CARDIO_TYPES = new Set(['duration_only', 'duration_distance']);
const ROLE_WEIGHT = { primary: 1, secondary: 0.5 };
const ROLE_RANK = { primary: 2, secondary: 1 };
const LOAD_LEVEL_THRESHOLDS = [4, 8, 12];
const CARDIO_LOAD_LEVEL_MINUTES = [60, 120, 180];
const CARDIO_WEEKLY_TARGET_MINUTES = [120, 180];

// Mirrors app/services/cardio_muscles.py: approximate shares of each cardio
// minute for the muscle groups doing the work. Kept separate from stimulus
// sets so cardio never masquerades as strength volume.
const CARDIO_EQUIPMENT_MUSCLES = {
    treadmill: [['quadriceps', 0.85], ['glutes', 0.5], ['hamstrings', 0.45], ['calves', 0.55]],
    outdoor: [['quadriceps', 0.75], ['glutes', 0.5], ['hamstrings', 0.4], ['calves', 0.55]],
    bike: [['quadriceps', 0.9], ['glutes', 0.6], ['hamstrings', 0.45], ['calves', 0.35]],
    air_bike: [
        ['quadriceps', 0.7], ['glutes', 0.45], ['hamstrings', 0.35], ['calves', 0.25],
        ['back', 0.35], ['shoulders', 0.25], ['triceps', 0.2], ['abs', 0.2],
    ],
    elliptical: [
        ['quadriceps', 0.7], ['glutes', 0.5], ['hamstrings', 0.4], ['calves', 0.45],
        ['back', 0.2], ['shoulders', 0.2],
    ],
    rower: [
        ['back', 0.8], ['quadriceps', 0.55], ['glutes', 0.45], ['hamstrings', 0.35],
        ['abs', 0.5], ['forearms', 0.4], ['biceps', 0.25], ['shoulders', 0.25],
    ],
    stair_climber: [['quadriceps', 0.85], ['glutes', 0.7], ['calves', 0.5], ['hamstrings', 0.3]],
    jump_rope: [
        ['calves', 0.7], ['quadriceps', 0.4], ['glutes', 0.3], ['shoulders', 0.3],
        ['forearms', 0.3], ['abs', 0.2],
    ],
    skillmill: [['quadriceps', 0.75], ['glutes', 0.5], ['hamstrings', 0.4], ['calves', 0.6]],
    ski_erg: [['back', 0.8], ['triceps', 0.5], ['shoulders', 0.35], ['abs', 0.45], ['forearms', 0.3]],
    bodyweight: [
        ['calves', 0.55], ['quadriceps', 0.3], ['glutes', 0.25], ['shoulders', 0.3],
        ['forearms', 0.2], ['abs', 0.2],
    ],
};

const CARDIO_NAME_HINTS = [
    [['лыж'], 'ski_erg'],
    [['греб'], 'rower'],
    [['аэробайк'], 'air_bike'],
    [['велотренаж', 'велосип', 'велотрен'], 'bike'],
    [['эллип'], 'elliptical'],
    [['степпер', 'лестниц'], 'stair_climber'],
    [['скакал'], 'jump_rope'],
    [['инерцион', 'скиллмилл', 'skillmill'], 'skillmill'],
    [['дорожк'], 'treadmill'],
    [['улиц'], 'outdoor'],
    [['прыжк'], 'bodyweight'],
];

function cardioEquipmentKey(exercise) {
    const equipment = String(exercise?.equipment || '').trim().toLowerCase();
    if (CARDIO_EQUIPMENT_MUSCLES[equipment]) return equipment;
    const name = String(exercise?.name || '').toLowerCase();
    for (const [keywords, key] of CARDIO_NAME_HINTS) {
        if (keywords.some((keyword) => name.includes(keyword))) return key;
    }
    return '';
}

export function cardioMuscleShares(exercise) {
    const key = cardioEquipmentKey(exercise);
    return CARDIO_EQUIPMENT_MUSCLES[key] || [];
}

function roundOne(value) {
    const number = Number(value) || 0;
    return Math.round(number * 10) / 10;
}

export function cardioLoadLevel(minutes) {
    const value = Math.max(0, Number(minutes) || 0);
    if (value <= 0) return 0;
    const [low, mid, high] = CARDIO_LOAD_LEVEL_MINUTES;
    if (value < low) return 1;
    if (value < mid) return 2;
    if (value < high) return 3;
    return 4;
}

export function cardioVolumeStatus(minutes) {
    const value = Math.max(0, Number(minutes) || 0);
    const [low, high] = CARDIO_WEEKLY_TARGET_MINUTES;
    if (value < low) return 'below_target';
    if (value >= high) return 'above_target';
    return 'within_target';
}

function strongestRole(current, next) {
    if (!current) return next;
    return (ROLE_RANK[next] || 0) > (ROLE_RANK[current] || 0) ? next : current;
}

export function isCardioDraftExercise(exercise) {
    const type = exercise?.exerciseType || exercise?.exercise_type || 'weight_reps';
    return CARDIO_TYPES.has(type);
}

export function getDraftExerciseTargets(exercise, catalogRow = null) {
    if (Array.isArray(exercise?.muscleTargets) && exercise.muscleTargets.length) {
        return exercise.muscleTargets;
    }
    if (Array.isArray(exercise?.muscle_targets) && exercise.muscle_targets.length) {
        return exercise.muscle_targets;
    }
    if (Array.isArray(catalogRow?.muscle_targets) && catalogRow.muscle_targets.length) {
        return catalogRow.muscle_targets;
    }
    if (catalogRow?.muscle_targets_json) {
        try {
            const parsed = JSON.parse(catalogRow.muscle_targets_json);
            const list = Array.isArray(parsed) ? parsed : parsed?.targets;
            if (Array.isArray(list)) return list;
        } catch (error) {
            // Fall through to the coarse muscle_group fallback.
        }
    }
    const fallbackGroup = exercise?.muscleGroup || exercise?.muscle_group || catalogRow?.muscle_group;
    if (fallbackGroup) {
        return [{ muscle_group: fallbackGroup, region: null, role: 'primary' }];
    }
    return [];
}

export function loadLevelForStimulus(stimulusSets) {
    const value = Number(stimulusSets) || 0;
    if (value <= 0) return 0;
    const [low, mid, high] = LOAD_LEVEL_THRESHOLDS;
    if (value <= low) return 1;
    if (value <= mid) return 2;
    if (value <= high) return 3;
    return 4;
}

export function formatStimulusSets(value) {
    const rounded = roundOne(value);
    return Number.isInteger(rounded) ? String(rounded) : String(rounded).replace('.', ',');
}

export function draftExerciseGroupLabels(exercise, meta = {}, catalogRow = null) {
    const targets = getDraftExerciseTargets(exercise, catalogRow);
    const primaryKeys = [];
    const secondaryKeys = [];
    const seenPrimary = new Set();
    const seenSecondary = new Set();

    for (const target of targets) {
        if (!target) continue;
        const group = target.muscle_group || target.muscleGroup;
        if (!group) continue;
        if (target.role === 'secondary') {
            if (!seenSecondary.has(group)) {
                seenSecondary.add(group);
                secondaryKeys.push(group);
            }
        } else if (!seenPrimary.has(group)) {
            seenPrimary.add(group);
            primaryKeys.push(group);
        }
    }

    if (isCardioDraftExercise(exercise) && !primaryKeys.length && !secondaryKeys.length) {
        const group = exercise?.muscleGroup || catalogRow?.muscle_group || 'cardio';
        primaryKeys.push(group);
    }

    const labelFor = (key) => meta?.muscle_groups?.[key] || key;
    const primaryLabels = primaryKeys.map(labelFor).filter(Boolean);
    const secondaryLabels = secondaryKeys
        .filter((key) => !seenPrimary.has(key))
        .map(labelFor)
        .filter(Boolean);
    const equipmentKey = exercise?.equipment || catalogRow?.equipment || '';
    const equipmentLabel = meta?.equipment?.[equipmentKey] || equipmentKey || '';

    return {
        primaryLabels,
        secondaryLabels,
        equipmentLabel,
    };
}

export function computeDraftMuscleLoad(exercises, meta = {}) {
    const groupStimulus = new Map();
    const regionStimulus = new Map();
    const groupExerciseCount = new Map();
    let cardioSeconds = 0;
    let cardioExerciseCount = 0;
    const cardioMuscleMinutes = new Map();

    for (const exercise of exercises || []) {
        if (!exercise) continue;
        if (isCardioDraftExercise(exercise)) {
            const targets = getDraftExerciseTargets(exercise, null);
            const group = exercise.muscleGroup
                || exercise.muscle_group
                || targets[0]?.muscle_group
                || null;
            if (group === 'cardio') {
                cardioExerciseCount += 1;
                const sets = Math.max(1, Number(exercise.targetSets ?? exercise.target_sets ?? 1) || 1);
                const seconds = Math.max(
                    0,
                    Number(exercise.targetDurationSeconds ?? exercise.target_duration_seconds ?? 0) || 0,
                );
                cardioSeconds += seconds * sets;
                const minutes = (seconds * sets) / 60;
                for (const [muscleGroup, share] of cardioMuscleShares(exercise)) {
                    cardioMuscleMinutes.set(
                        muscleGroup,
                        (cardioMuscleMinutes.get(muscleGroup) || 0) + minutes * share,
                    );
                }
            }
            continue;
        }
        const sets = Number(exercise.targetSets ?? exercise.target_sets ?? 0);
        if (!Number.isFinite(sets) || sets <= 0) continue;
        const targets = getDraftExerciseTargets(exercise, null);
        if (!targets.length) continue;

        const groupRoles = new Map();
        const regionRoles = new Map();
        for (const target of targets) {
            if (!target) continue;
            const group = target.muscle_group || target.muscleGroup;
            if (!group) continue;
            const role = target.role === 'secondary' ? 'secondary' : 'primary';
            groupRoles.set(group, strongestRole(groupRoles.get(group), role));
            if (target.region) {
                regionRoles.set(target.region, strongestRole(regionRoles.get(target.region), role));
            }
        }

        for (const [group, role] of groupRoles) {
            groupStimulus.set(group, (groupStimulus.get(group) || 0) + sets * ROLE_WEIGHT[role]);
            groupExerciseCount.set(group, (groupExerciseCount.get(group) || 0) + 1);
        }
        for (const [region, role] of regionRoles) {
            regionStimulus.set(region, (regionStimulus.get(region) || 0) + sets * ROLE_WEIGHT[role]);
        }
    }

    const metaGroups = meta?.muscle_groups || {};
    const regionMeta = meta?.muscle_regions || {};
    const bodyGroups = Array.isArray(meta?.body_muscle_groups) && meta.body_muscle_groups.length
        ? meta.body_muscle_groups
        : Object.keys(metaGroups).filter((key) => key !== 'cardio' && key !== 'full_body');

    const groupKeys = new Set([...bodyGroups, ...groupStimulus.keys()]);
    const groups = {};
    for (const key of groupKeys) {
        const stimulus = roundOne(groupStimulus.get(key) || 0);
        groups[key] = {
            stimulus_sets: stimulus,
            stimulus_sets_7d: stimulus,
            load_level: loadLevelForStimulus(stimulus),
            exercises_count: groupExerciseCount.get(key) || 0,
        };
    }

    const regions = {};
    if (Object.keys(regionMeta).length) {
        for (const [region, entry] of Object.entries(regionMeta)) {
            const stimulus = roundOne(regionStimulus.get(region) || 0);
            regions[region] = {
                group: entry?.group || null,
                stimulus_sets: stimulus,
                stimulus_sets_7d: stimulus,
                load_level: loadLevelForStimulus(stimulus),
            };
        }
        for (const region of regionStimulus.keys()) {
            if (regions[region]) continue;
            const stimulus = roundOne(regionStimulus.get(region) || 0);
            regions[region] = {
                group: regionMeta[region]?.group || null,
                stimulus_sets: stimulus,
                stimulus_sets_7d: stimulus,
                load_level: loadLevelForStimulus(stimulus),
            };
        }
    }

    const order = Array.isArray(meta?.muscle_group_order) ? meta.muscle_group_order : [];
    const orderIndex = (key) => {
        const index = order.indexOf(key);
        return index === -1 ? 999 : index;
    };

    const summary = [...groupStimulus.entries()]
        .filter(([, stimulus]) => stimulus > 0)
        .map(([key, stimulus]) => {
            const rounded = roundOne(stimulus);
            return {
                key,
                label: metaGroups[key] || key,
                stimulusSets: rounded,
                level: loadLevelForStimulus(rounded),
                exercisesCount: groupExerciseCount.get(key) || 0,
            };
        })
        .sort((a, b) => (
            b.stimulusSets - a.stimulusSets
            || orderIndex(a.key) - orderIndex(b.key)
            || String(a.label).localeCompare(String(b.label), 'ru')
        ));

    const cardioMinutes = roundOne(cardioSeconds / 60);
    const cardioMuscles = {};
    for (const key of bodyGroups) {
        const groupMinutes = roundOne(cardioMuscleMinutes.get(key) || 0);
        cardioMuscles[key] = {
            minutes_7d: groupMinutes,
            load_level: cardioLoadLevel(groupMinutes),
        };
    }
    const cardio = {
        minutes: cardioMinutes,
        seconds: cardioSeconds,
        load_level: cardioLoadLevel(cardioMinutes),
        volume_status: cardioVolumeStatus(cardioMinutes),
        exercises_count: cardioExerciseCount,
        muscles: cardioMuscles,
    };

    return {
        groups,
        regions,
        summary,
        cardio,
        activeGroups: summary.length,
    };
}
