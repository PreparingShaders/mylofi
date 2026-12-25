import test from 'node:test';
import assert from 'node:assert/strict';

import {
    addToCombo,
    deleteExerciseFromSession,
} from '../../static/js/workouts/active/exerciseActions.js';
import {
    DRUM_PRESETS,
    applyDrumWeightDeltaTenths,
    formatDrumPresetLabel,
} from '../../static/js/workouts/constants.js';
import {
    filterExercisesByTarget,
    getMatchedTarget,
} from '../../static/js/workouts/exerciseTargets.js';

const makeSet = (id, num, overrides = {}) => ({
    id,
    set_number: num,
    reps: 10,
    weight_kg: 60,
    is_completed: false,
    ...overrides,
});

const makeExercise = (id, name, overrides = {}) => ({
    id,
    name,
    catalog_id: id,
    order: id,
    exercise_type: 'weight_reps',
    equipment: 'barbell',
    superse_group: null,
    superset_group: null,
    rest_seconds: 90,
    sets: [1, 2].map((n) => makeSet(id * 100 + n, n)),
    ...overrides,
});

test('deleteExerciseFromSession removes the exercise, renumbers order and dissolves lone combos', () => {
    const session = {
        exercises: [
            makeExercise(1, 'A', { order: 0, sets: [makeSet(101, 1), makeSet(102, 2)] }),
            makeExercise(2, 'B', { order: 1, superset_group: 'A', sets: [makeSet(201, 1)] }),
            makeExercise(3, 'C', { order: 2, superset_group: 'A', sets: [makeSet(301, 1)] }),
        ],
    };
    addToCombo(session, 1, 2);
    // 1 + 2 + 3 are in one combo; delete 3 -> remaining combo still has two
    // members, then delete 2 -> 1 must become standalone and orders 0..N.
    const removed = deleteExerciseFromSession(session, 3);
    assert.equal(removed.id, 3);
    assert.deepEqual(session.exercises.map((ex) => ex.id), [1, 2]);
    assert.deepEqual(session.exercises.map((ex) => ex.order), [0, 1]);
    assert.equal(session.exercises.find((ex) => ex.id === 1).superset_group, 'A');

    const removedAgain = deleteExerciseFromSession(session, 2);
    assert.equal(removedAgain.id, 2);
    assert.deepEqual(session.exercises.map((ex) => ex.id), [1]);
    assert.equal(session.exercises[0].superset_group, null);
    assert.equal(session.exercises[0].order, 0);
    assert.equal(deleteExerciseFromSession(session, 999), null);
});

test('deleteExerciseFromSession clears replacement links to the removed exercise', () => {
    const session = {
        exercises: [
            makeExercise(1, 'A', { order: 0 }),
            makeExercise(2, 'B', { order: 1, substituted_for_id: 1 }),
        ],
    };
    deleteExerciseFromSession(session, 1);
    assert.equal(session.exercises.length, 1);
    assert.equal(session.exercises[0].substituted_for_id, null);
    assert.equal(session.exercises[0].order, 0);
});

test('drum presets are symmetric and apply rapidly without losing the target', () => {
    assert.deepEqual(DRUM_PRESETS, [-5, -2.5, -1, 1, 2.5, 5]);
    // Starting at 10.0 kg, two rapid +5 taps must land on 20.0 kg, not on the
    // half-way scroll position (the old "+5 +5 = 13" bug).
    let tenths = 100;
    tenths = applyDrumWeightDeltaTenths(tenths, 5);
    tenths = applyDrumWeightDeltaTenths(tenths, 5);
    assert.equal(tenths, 200);
    // Decimal carry: 12.5 + 2.5 -> 15.0; decrement mirrors it.
    assert.equal(applyDrumWeightDeltaTenths(125, 2.5), 150);
    assert.equal(applyDrumWeightDeltaTenths(150, -2.5), 125);
    assert.equal(applyDrumWeightDeltaTenths(100, -1), 90);
    // Clamped at zero and at the maximum.
    assert.equal(applyDrumWeightDeltaTenths(0, -5), 0);
    assert.equal(applyDrumWeightDeltaTenths(3009, 5), 3009);
    assert.equal(formatDrumPresetLabel(-2.5), '\u22122,5');
    assert.equal(formatDrumPresetLabel(2.5), '+2,5');
    assert.equal(formatDrumPresetLabel(5), '+5');
});

test('hybrid catalog exercise matches body-map targets from load_modes', () => {
    const hybrid = {
        id: 7,
        name: 'Гребной тренажёр',
        muscle_group: 'cardio',
        exercise_type: 'duration_distance',
        exercise_types: ['duration_distance', 'weight_reps'],
        muscle_targets: [],
        load_modes: [
            { exercise_type: 'duration_distance', muscle_targets: [] },
            {
                exercise_type: 'weight_reps',
                muscle_targets: [
                    { muscle_group: 'back', region: null, role: 'primary' },
                    { muscle_group: 'glutes', region: 'glute_maximus', role: 'secondary' },
                ],
            },
        ],
    };
    const matched = getMatchedTarget(hybrid, { group: 'back', role: 'primary' });
    assert.equal(matched?.muscle_group, 'back');
    assert.deepEqual(
        filterExercisesByTarget([hybrid], { group: 'back' }).map((ex) => ex.id),
        [7],
    );
    assert.deepEqual(
        filterExercisesByTarget([hybrid], { group: 'chest' }),
        [],
    );
});
