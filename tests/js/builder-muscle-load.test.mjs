import test from 'node:test';
import assert from 'node:assert/strict';

import {
    cardioLoadLevel,
    cardioVolumeStatus,
    computeDraftMuscleLoad,
    draftExerciseGroupLabels,
    formatStimulusSets,
    getDraftExerciseTargets,
    loadLevelForStimulus,
} from '../../static/js/workouts/builderMuscleLoad.js';

const meta = {
    muscle_groups: {
        chest: 'Грудь',
        triceps: 'Трицепсы',
        shoulders: 'Плечи',
        back: 'Спина',
        quadriceps: 'Квадрицепсы',
        cardio: 'Кардио',
    },
    muscle_group_order: ['chest', 'back', 'shoulders', 'biceps', 'triceps', 'forearms', 'abs', 'quadriceps', 'hamstrings', 'glutes', 'calves', 'cardio'],
    body_muscle_groups: ['chest', 'back', 'shoulders', 'biceps', 'triceps', 'forearms', 'abs', 'quadriceps', 'hamstrings', 'glutes', 'calves'],
    equipment: { barbell: 'Штанга', bodyweight: 'Собственный вес' },
    muscle_regions: {
        chest_clavicular: { group: 'chest', label: 'Верх груди' },
        chest_sternocostal: { group: 'chest', label: 'Средняя грудь' },
        chest_abdominal: { group: 'chest', label: 'Низ груди' },
        deltoid_anterior: { group: 'shoulders', label: 'Передняя дельта' },
        triceps_lateral: { group: 'triceps', label: 'Трицепс' },
    },
};

const bench = {
    name: 'Жим штанги лежа',
    exerciseType: 'weight_reps',
    equipment: 'barbell',
    targetSets: 4,
    targetReps: 8,
    muscleTargets: [
        { muscle_group: 'chest', region: 'chest_sternocostal', role: 'primary' },
        { muscle_group: 'chest', region: 'chest_clavicular', role: 'secondary' },
        { muscle_group: 'triceps', region: 'triceps_lateral', role: 'secondary' },
    ],
};

const pushups = {
    name: 'Отжимания от пола',
    exerciseType: 'weight_reps',
    equipment: 'bodyweight',
    targetSets: 3,
    targetReps: 10,
    muscleTargets: [
        { muscle_group: 'chest', region: 'chest_sternocostal', role: 'primary' },
        { muscle_group: 'triceps', region: 'triceps_lateral', role: 'secondary' },
        { muscle_group: 'shoulders', region: 'deltoid_anterior', role: 'secondary' },
    ],
};

test('load level thresholds match the backend body map', () => {
    assert.equal(loadLevelForStimulus(0), 0);
    assert.equal(loadLevelForStimulus(4), 1);
    assert.equal(loadLevelForStimulus(4.5), 2);
    assert.equal(loadLevelForStimulus(8), 2);
    assert.equal(loadLevelForStimulus(12), 3);
    assert.equal(loadLevelForStimulus(12.5), 4);
});

test('draft load sums primary and secondary sets live and keeps regions separate', () => {
    const load = computeDraftMuscleLoad([bench, pushups], meta);

    // Chest: 4 + 3 primary sets. Triceps: 4*0.5 + 3*0.5 = 3.5.
    assert.equal(load.groups.chest.stimulus_sets, 7);
    assert.equal(load.groups.chest.load_level, 2);
    assert.equal(load.groups.triceps.stimulus_sets, 3.5);
    assert.equal(load.groups.triceps.load_level, 1);
    assert.equal(load.groups.shoulders.stimulus_sets, 1.5);

    // Untargeted chest heads stay at level 0 instead of inheriting group load.
    assert.equal(load.regions.chest_sternocostal.load_level, 2);
    assert.equal(load.regions.chest_clavicular.load_level, 1);
    assert.equal(load.regions.chest_abdominal.load_level, 0);

    assert.deepEqual(load.summary.map((row) => row.key), ['chest', 'triceps', 'shoulders']);
    assert.equal(load.summary[0].stimulusSets, 7);
    assert.equal(formatStimulusSets(load.summary[1].stimulusSets), '3,5');
});

test('changing sets updates the estimated muscle load immediately', () => {
    const heavier = computeDraftMuscleLoad([{ ...bench, targetSets: 10 }, pushups], meta);
    assert.equal(heavier.groups.chest.stimulus_sets, 13);
    assert.equal(heavier.groups.chest.load_level, 4);
});

test('cardio exercises do not add strength stimulus', () => {
    const cardio = {
        name: 'Бег',
        exerciseType: 'duration_distance',
        targetSets: 1,
        muscleTargets: [{ muscle_group: 'cardio', role: 'primary' }],
    };
    const load = computeDraftMuscleLoad([cardio], meta);
    assert.equal(load.summary.length, 0);
    assert.equal(load.groups.chest.load_level, 0);
});

test('cardio minutes map to the 0..4 load scale in the builder preview', () => {
    assert.deepEqual(
        [0, 0.1, 59.9, 60, 119.9, 120, 179.9, 180].map(cardioLoadLevel),
        [0, 1, 1, 2, 2, 3, 3, 4],
    );
    assert.deepEqual(
        [0, 119.9, 120, 179.9, 180].map(cardioVolumeStatus),
        ['below_target', 'below_target', 'within_target', 'within_target', 'above_target'],
    );

    const rowing = {
        name: 'Гребной тренажёр',
        exerciseType: 'duration_distance',
        muscleGroup: 'cardio',
        targetSets: 1,
        targetDurationSeconds: 600,
    };
    const load = computeDraftMuscleLoad([rowing], meta);
    assert.equal(load.summary.length, 0);
    assert.equal(load.cardio.minutes, 10);
    assert.equal(load.cardio.seconds, 600);
    assert.equal(load.cardio.load_level, 1);
    assert.equal(load.cardio.volume_status, 'below_target');
    assert.equal(load.cardio.exercises_count, 1);
    assert.equal(load.cardio.muscles.back.minutes_7d, 8);
    assert.equal(load.cardio.muscles.back.load_level, 1);
    assert.equal(load.cardio.muscles.quadriceps.minutes_7d, 5.5);
    assert.equal(load.cardio.muscles.chest.minutes_7d, 0);
    assert.equal(load.cardio.muscles.chest.load_level, 0);
    // Cardio is a separate layer: strength stimulus sets stay untouched.
    assert.equal(load.groups.back.stimulus_sets, 0);
    assert.equal(load.groups.quadriceps.stimulus_sets, 0);

    const longer = computeDraftMuscleLoad([{ ...rowing, targetDurationSeconds: 7200 }], meta);
    assert.equal(longer.cardio.minutes, 120);
    assert.equal(longer.cardio.load_level, 3);
    assert.equal(longer.cardio.volume_status, 'within_target');
});

test('group labels expose primary muscle group and equipment', () => {
    const labels = draftExerciseGroupLabels(bench, meta);
    assert.deepEqual(labels.primaryLabels, ['Грудь']);
    assert.deepEqual(labels.secondaryLabels, ['Трицепсы']);
    assert.equal(labels.equipmentLabel, 'Штанга');
});

test('targets fall back to catalog row and coarse muscle_group', () => {
    const draft = { name: 'Старое упражнение', muscleGroup: 'back' };
    assert.deepEqual(getDraftExerciseTargets(draft), [
        { muscle_group: 'back', region: null, role: 'primary' },
    ]);
    const fromCatalog = getDraftExerciseTargets(
        { name: 'Без снимка' },
        { muscle_targets: [{ muscle_group: 'back', region: null, role: 'primary' }] },
    );
    assert.equal(fromCatalog[0].muscle_group, 'back');
});
