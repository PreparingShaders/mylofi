import test from 'node:test';
import assert from 'node:assert/strict';

import {
    buildComboQueue,
    buildRestPlan,
    getExerciseProgress,
    getNextIncompleteExercise,
    nextInCombo,
    pickInitialExerciseId,
    getComboRoundInfo,
} from '../../static/js/workouts/active/setSequence.js';
import { createRestTimerStore } from '../../static/js/workouts/active/restTimerStore.js';
import { computeRecommendation } from '../../static/js/workouts/active/recommendation.js';
import {
    createBaseline,
    computeSessionChanges,
    buildTemplateExercises,
    buildTemplateUpdatePayload,
    formatChangesList,
} from '../../static/js/workouts/active/changes.js';
import {
    replaceExerciseInLocalSession,
    addToCombo,
    removeFromCombo,
    buildReorderBlocks,
    reorderSessionBlocks,
    normalizeComboOrder,
} from '../../static/js/workouts/active/exerciseActions.js';

const makeSet = (id, num, overrides = {}) => ({
    id,
    set_number: num,
    reps: 10,
    weight_kg: 60,
    rest_seconds: 90,
    is_completed: false,
    set_type: 'normal',
    ...overrides,
});

const makeExercise = (id, name, overrides = {}) => ({
    id,
    name,
    catalog_id: id,
    order: id,
    exercise_type: 'weight_reps',
    equipment: 'barbell',
    rest_seconds: 90,
    superset_group: null,
    sets: [1, 2, 3, 4].map((n) => makeSet(id * 100 + n, n)),
    ...overrides,
});

test('regular exercise rest plan: full rest after a set, none after the last', () => {
    const exercise = makeExercise(1, 'Жим лёжа', {
        sets: [1, 2].map((n) => makeSet(100 + n, n)),
    });
    const session = { exercises: [exercise] };
    const first = buildRestPlan({ session, exercise, set: exercise.sets[0] });
    assert.equal(first.kind, 'rest');
    assert.equal(first.durationSec, 90);
    assert.equal(first.ownerSetId, 101);
    assert.equal(first.nextSetId, 102);
    const last = buildRestPlan({ session, exercise, set: exercise.sets[1] });
    assert.equal(last.kind, 'none');
});

test('exercise rest_seconds=0 or autoStart off disables full rest', () => {
    const exercise = makeExercise(1, 'Жим', {
        rest_seconds: 0,
        sets: [1, 2].map((n) => makeSet(100 + n, n)),
    });
    const session = { exercises: [exercise] };
    assert.equal(buildRestPlan({ session, exercise, set: exercise.sets[0] }).kind, 'none');

    exercise.rest_seconds = 120;
    const autoOff = new Map([[1, false]]);
    assert.equal(buildRestPlan({ session, exercise, set: exercise.sets[0], restAutoStart: autoOff }).kind, 'none');
});

test('drop set as next set gives no rest timer', () => {
    const exercise = makeExercise(1, 'Жим', {
        sets: [makeSet(101, 1), makeSet(102, 2, { set_type: 'drop' })],
    });
    const session = { exercises: [exercise] };
    assert.equal(buildRestPlan({ session, exercise, set: exercise.sets[0] }).kind, 'none');
});

test('combo queue is round -> position and skips completed sets', () => {
    const a = makeExercise(1, 'A', { order: 0, superset_group: 'A', sets: [1, 2, 3].map((n) => makeSet(n, n)) });
    const b = makeExercise(2, 'B', { order: 1, superset_group: 'A', sets: [1, 2].map((n) => makeSet(10 + n, n)) });
    const queue = buildComboQueue([b, a]);
    assert.deepEqual(queue.map((e) => e.setId), [1, 11, 2, 12, 3]);
    a.sets[0].is_completed = true;
    assert.equal(nextInCombo([a, b]).setId, 11);
});

test('combo rest plan: transition same round, full rest of next exercise in next round', () => {
    const a = makeExercise(1, 'A', {
        order: 0,
        superset_group: 'A',
        rest_seconds: 120,
        sets: [1, 2, 3, 4].map((n) => makeSet(n, n)),
    });
    const b = makeExercise(2, 'B', {
        order: 1,
        superset_group: 'A',
        rest_seconds: 90,
        sets: [1, 2, 3].map((n) => makeSet(10 + n, n)),
    });
    const session = { exercises: [a, b] };

    // A1 -> B1: transition 0 default -> none
    let plan = buildRestPlan({ session, exercise: a, set: a.sets[0] });
    assert.equal(plan.kind, 'none');

    // transition 15 enabled
    plan = buildRestPlan({ session, exercise: a, set: a.sets[0], transitionSeconds: 15 });
    assert.equal(plan.kind, 'transition');
    assert.equal(plan.durationSec, 15);
    assert.equal(plan.ownerSetId, 1);
    assert.equal(plan.nextExerciseId, 2);
    assert.equal(plan.nextSetId, 11);

    // B1 -> A2: full rest of A (120), owner B1
    a.sets[0].is_completed = true;
    plan = buildRestPlan({ session, exercise: b, set: b.sets[0] });
    assert.equal(plan.kind, 'rest');
    assert.equal(plan.durationSec, 120);
    assert.equal(plan.ownerSetId, 11);
    assert.equal(plan.nextExerciseId, 1);
    assert.equal(plan.nextSetId, 2);

    // B3 -> A4: last round, full rest of A (120) into A4, then A4 final no timer
    for (const s of a.sets.slice(0, 3)) s.is_completed = true;
    for (const s of b.sets.slice(0, 2)) s.is_completed = true;
    plan = buildRestPlan({ session, exercise: b, set: b.sets[2] });
    assert.equal(plan.kind, 'rest');
    assert.equal(plan.durationSec, 120);
    assert.equal(plan.nextSetId, 4);
    a.sets[3].is_completed = true;
    plan = buildRestPlan({ session, exercise: a, set: a.sets[3] });
    assert.equal(plan.kind, 'none');
});

test('out-of-order completion still picks first incomplete in queue', () => {
    const a = makeExercise(1, 'A', { order: 0, superset_group: 'A', sets: [1, 2].map((n) => makeSet(n, n)) });
    const b = makeExercise(2, 'B', { order: 1, superset_group: 'A', sets: [1, 2].map((n) => makeSet(10 + n, n)) });
    b.sets[0].is_completed = true; // B1 done first
    const next = nextInCombo([a, b]);
    assert.equal(next.setId, 1); // A1 is still first in round order
});

test('combo starts as a block and round info reflects completed sets', () => {
    const a = makeExercise(1, 'A', { order: 0, superset_group: 'A', sets: [1, 2, 3].map((n) => makeSet(n, n)) });
    const b = makeExercise(2, 'B', { order: 1, superset_group: 'A', sets: [1, 2].map((n) => makeSet(10 + n, n)) });
    a.sets[0].is_completed = true;
    const info = getComboRoundInfo({ exercises: [a, b] }, a);
    assert.equal(info.group, 'A');
    assert.equal(info.round, 2);
    assert.equal(info.totalRounds, 3);
});

test('progress uses exact percentages (1 of 4 = 25%) and active card selection', () => {
    const ex = makeExercise(1, 'Жим', { sets: [1, 2, 3, 4].map((n) => makeSet(n, n)) });
    ex.sets[0].is_completed = true;
    const progress = getExerciseProgress(ex);
    assert.equal(progress.percent, 25);
    assert.equal(progress.state, 'partial');

    const ex2 = makeExercise(2, 'Тяга');
    let session = { exercises: [ex, ex2] };
    assert.equal(String(pickInitialExerciseId(session)), '1');
    assert.equal(String(getNextIncompleteExercise(session).id), '1');
    assert.equal(pickInitialExerciseId(session, 2), '2');
    ex.sets.forEach((set) => { set.is_completed = true; });
    session = { exercises: [ex, ex2] };
    assert.equal(String(pickInitialExerciseId(session)), '2');
});

test('rest timer store persists, restores, handles overtime and caps measured rest', () => {
    const data = new Map();
    const storage = {
        getItem: (k) => (data.has(k) ? data.get(k) : null),
        setItem: (k, v) => data.set(k, String(v)),
        removeItem: (k) => data.delete(k),
    };
    let now = 1_000_000;
    const settled = [];
    const store = createRestTimerStore({
        storage,
        now: () => now,
        setInterval: () => 1,
        clearInterval: () => {},
        onSettle: (info) => settled.push(info),
    });
    const session = { id: 7, status: 'active', exercises: [makeExercise(1, 'A', { sets: [makeSet(101, 1, { is_completed: true }), makeSet(102, 2)] })] };

    const vm = store.start({
        sessionKey: '7',
        kind: 'rest',
        mode: 'timer',
        durationSec: 90,
        ownerSetId: 101,
        ownerExerciseId: 1,
        nextExerciseId: 1,
        nextSetId: 102,
    });
    assert.equal(vm.active, true);
    assert.equal(vm.remainingSeconds, 90);
    assert.ok(data.get('workout_rest_timer_v1:7'));

    // Reload -> restore keeps running
    const store2 = createRestTimerStore({ storage, now: () => now, setInterval: () => 1, clearInterval: () => {} });
    now += 30_000;
    const restored = store2.restore(session);
    assert.equal(restored.active, true);
    assert.equal(restored.remainingSeconds, 60);

    // Expire -> overtime
    now += 120_000;
    const overtime = store2.getViewModel();
    assert.equal(overtime.overtime, true);
    assert.equal(overtime.overtimeSeconds, 60);

    // Cap at 30 minutes on settle
    now += 4_000_000;
    store2.settle();
    assert.equal(settled.length, 0); // store2 has no callback
    assert.equal(data.has('workout_rest_timer_v1:7'), false);

    // Start a long timer on a fresh store with callback and settle -> capped
    const store3 = createRestTimerStore({
        storage,
        now: () => now,
        setInterval: () => 1,
        clearInterval: () => {},
        onSettle: (info) => settled.push(info),
    });
    store3.start({ sessionKey: '7', kind: 'rest', mode: 'timer', durationSec: 90, ownerSetId: 101 });
    now += 5_000_000;
    const result = store3.settle();
    assert.equal(result.elapsedSeconds, 1800);
    assert.equal(settled.length, 1);
    assert.equal(settled[0].ownerSetId, 101);
});

test('rest timer restore rejects a timer whose owner set was unchecked', () => {
    const data = new Map();
    const storage = {
        getItem: (k) => (data.has(k) ? data.get(k) : null),
        setItem: (k, v) => data.set(k, String(v)),
        removeItem: (k) => data.delete(k),
    };
    let now = 1000;
    const store = createRestTimerStore({ storage, now: () => now, setInterval: () => 1, clearInterval: () => {} });
    store.start({ sessionKey: '7', kind: 'rest', mode: 'timer', durationSec: 60, ownerSetId: 101 });
    const session = { id: 7, status: 'active', exercises: [makeExercise(1, 'A', { sets: [makeSet(101, 1, { is_completed: false })] })] };
    assert.equal(store.restore(session), null);
    assert.equal(store.isActive(), false);
    assert.equal(data.size, 0);
});

test('rest timer adjust changes current countdown and settle clears persisted state', () => {
    const data = new Map();
    const storage = {
        getItem: (k) => (data.has(k) ? data.get(k) : null),
        setItem: (k, v) => data.set(k, String(v)),
        removeItem: (k) => data.delete(k),
    };
    let now = 1000;
    const store = createRestTimerStore({ storage, now: () => now, setInterval: () => 1, clearInterval: () => {} });
    store.start({ sessionKey: 's', kind: 'rest', mode: 'timer', durationSec: 90, ownerSetId: 1 });
    now += 10_000;
    store.adjust(15);
    assert.equal(store.getViewModel().remainingSeconds, 95);
    // Starting a second timer settles the first one.
    const settled = [];
    const store2 = createRestTimerStore({
        storage,
        now: () => now,
        setInterval: () => 1,
        clearInterval: () => {},
        onSettle: (info) => settled.push(info),
    });
    store2.restore({ id: 's', status: 'active', exercises: [{ id: 1, sets: [{ id: 1, is_completed: true }] }] });
    store2.start({ sessionKey: 's2', kind: 'rest', mode: 'timer', durationSec: 60, ownerSetId: 2 });
    assert.equal(settled.length, 1);
    assert.equal(settled[0].ownerSetId, 1);
});

test('recommendation: no data, calibrating, plateau ready, stalled, regress, progress, identity', () => {
    const exercise = {
        id: 7,
        catalog_id: 501,
        name: 'Жим лёжа',
        equipment: 'barbell',
        muscle_targets: [{ muscle_group: 'chest', role: 'primary' }],
    };
    const sessionWith = (id, sets, date = '2026-12-01T10:00:00Z') => ({
        id,
        status: 'completed',
        started_at: date,
        completed_at: date,
        exercises: [{
            id,
            catalog_id: 501,
            name: 'Жим лёжа',
            exercise_type: 'weight_reps',
            sets: sets.map((s, i) => ({
                set_number: i + 1,
                weight_kg: s[0],
                reps: s[1],
                rpe: s[2] ?? null,
                is_completed: true,
                set_type: 'normal',
            })),
        }],
    });

    let rec = computeRecommendation({ sessions: [], exercise, targetReps: 10 });
    assert.equal(rec.status, 'no_data');
    assert.equal(rec.weightKg, null);

    rec = computeRecommendation({ sessions: [sessionWith(1, [[60, 10]])], exercise, targetReps: 10 });
    assert.equal(rec.status, 'calibrating');
    assert.equal(rec.weightKg, 60);

    const threeSame = [1, 2, 3].map((i) => sessionWith(i, [[60, 10], [60, 10], [60, 10]], `2026-12-0${i}T10:00:00Z`));
    rec = computeRecommendation({ sessions: threeSame, exercise, targetReps: 10, now: new Date('2026-12-10').getTime() });
    assert.equal(rec.status, 'plateau_ready');
    assert.equal(rec.weightKg, 62.5);
    assert.equal(rec.deltaKg, 2.5);

    const threeBelow = [1, 2, 3].map((i) => sessionWith(i, [[60, 8]], `2026-12-0${i}T10:00:00Z`));
    rec = computeRecommendation({ sessions: threeBelow, exercise, targetReps: 10, now: new Date('2026-12-10').getTime() });
    assert.ok(['plateau_stalled', 'calibrating'].includes(rec.status));
    if (rec.status === 'plateau_stalled') {
        assert.equal(rec.weightKg, 60);
    }

    const regress = [
        sessionWith(1, [[70, 10]], '2026-12-01T10:00:00Z'),
        sessionWith(2, [[70, 10]], '2026-12-02T10:00:00Z'),
        sessionWith(3, [[70, 10]], '2026-12-03T10:00:00Z'),
        sessionWith(4, [[60, 8, 9.5]], '2026-12-04T10:00:00Z'),
    ];
    rec = computeRecommendation({ sessions: regress, exercise, targetReps: 10, now: new Date('2026-12-10').getTime() });
    assert.equal(rec.status, 'regress');
    assert.equal(rec.weightKg, 55);

    const progress = [
        sessionWith(1, [[60, 10]], '2026-12-01T10:00:00Z'),
        sessionWith(2, [[62.5, 10]], '2026-12-02T10:00:00Z'),
        sessionWith(3, [[65, 10]], '2026-12-03T10:00:00Z'),
    ];
    rec = computeRecommendation({ sessions: progress, exercise, targetReps: 10, now: new Date('2026-12-10').getTime() });
    assert.equal(rec.status, 'progress');
    assert.equal(rec.weightKg, 67.5);

    // Break > 28 days -> no increase
    const old = [1, 2, 3].map((i) => sessionWith(i, [[60, 10]], `2026-10-0${i}T10:00:00Z`));
    rec = computeRecommendation({ sessions: old, exercise, targetReps: 10, now: new Date('2026-12-10').getTime() });
    assert.equal(rec.status, 'calibrating');
    assert.equal(rec.weightKg, 60);

    // Different catalog exercise with the same name never supplies history.
    const other = { ...exercise, catalog_id: 999 };
    rec = computeRecommendation({ sessions: threeSame, exercise: other, targetReps: 10 });
    assert.equal(rec.status, 'no_data');

    // Lower-body barbell step is 5 kg.
    const squat = {
        id: 9,
        catalog_id: 900,
        name: 'Присед',
        equipment: 'barbell',
        muscle_targets: [{ muscle_group: 'quadriceps', role: 'primary' }],
    };
    const squatSession = {
        id: 10,
        status: 'completed',
        started_at: '2026-12-01T10:00:00Z',
        completed_at: '2026-12-01T10:00:00Z',
        exercises: [{
            catalog_id: 900,
            name: 'Присед',
            sets: [1, 2, 3, 4].map((n) => ({ set_number: n, weight_kg: 100, reps: 10, is_completed: true, set_type: 'normal' })),
        }],
    };
    const squatThree = [1, 2, 3].map((i) => ({ ...squatSession, id: i, started_at: `2026-12-0${i}T10:00:00Z`, completed_at: `2026-12-0${i}T10:00:00Z` }));
    rec = computeRecommendation({ sessions: squatThree, exercise: squat, targetReps: 10, now: new Date('2026-12-10').getTime() });
    assert.equal(rec.status, 'plateau_ready');
    assert.equal(rec.weightKg, 105);
});

test('changes: diff baseline -> current, chain collapse and template payload keeps original set count', () => {
    const baseSession = {
        id: 1,
        template_id: 55,
        name: 'День 2',
        exercises: [
            makeExercise(1, 'Жим на наклонной', {
                order: 0,
                catalog_id: 101,
                rest_seconds: 90,
                sets: [1, 2, 3, 4].map((n) => makeSet(11 + n, n)),
            }),
            makeExercise(2, 'Тяга блока', {
                order: 1,
                catalog_id: 102,
                rest_seconds: 90,
                sets: [1, 2, 3].map((n) => makeSet(21 + n, n)),
            }),
        ],
    };
    const baseline = createBaseline(baseSession);
    assert.equal(computeSessionChanges(baseline, baseSession).length, 0);

    // Replace A with 2 completed + B with 2 remaining sets, rest on B to 120,
    // reorder B slot? Keep order; chain A -> B.
    const session = structuredClone(baseSession);
    const a = session.exercises[0];
    a.sets[0].is_completed = true;
    a.sets[1].is_completed = true;
    a.sets = a.sets.slice(0, 2).map((s, i) => ({ ...s, set_number: i + 1 }));
    const b = {
        ...makeExercise(3, 'Жим в хаммере', {
            order: 1,
            catalog_id: 202,
            rest_seconds: 120,
            substituted_for_id: 1,
            sets: [1, 2].map((n) => makeSet(31 + n, n, { weight_kg: null })),
        }),
    };
    const traction = session.exercises[1];
    traction.order = 2;
    traction.rest_seconds = 150;
    traction.sets.push(makeSet(24, 4));
    session.exercises = [a, b, traction];

    const changes = computeSessionChanges(baseline, session);
    const types = changes.map((c) => c.type);
    assert.ok(types.includes('replace'));
    assert.ok(types.includes('rest'));
    assert.ok(types.includes('set_added'));
    const lines = formatChangesList(changes);
    assert.ok(lines.some((line) => line.includes('Жим на склон' ) || line.includes('Жим на наклонной')));
    assert.ok(lines.some((line) => line.includes('Жим в хаммере')));
    assert.ok(lines.some((line) => line.includes('Отдых') && line.includes('2:30')));

    const payload = buildTemplateUpdatePayload(session, baseline, changes);
    assert.equal(payload.templateId, 55);
    const ex0 = payload.payload.exercises.find((ex) => ex.catalog_id === 202);
    assert.ok(ex0, 'template should contain B in A slot');
    assert.equal(ex0.target_sets, 4, 'original template set count is preserved');
    assert.equal(ex0.rest_seconds, 120);
    assert.equal(payload.payload.exercises.length, 2);

    // No changes -> no modal payload.
    assert.equal(buildTemplateUpdatePayload(baseSession, baseline, []), null);
});

test('local replacement mode A and mode B never mix sets between exercises', () => {
    const session = {
        key: 'local-1',
        isLocal: true,
        template_id: 1,
        name: 'T',
        exercises: [
            makeExercise(1, 'Жим на наклонной', {
                order: 0,
                catalog_id: 101,
                rest_seconds: 120,
                sets: [1, 2, 3, 4].map((n) => makeSet(11 + n, n)),
            }),
        ],
    };
    const hammer = {
        id: 202,
        name: 'Жим в хаммере',
        exercise_type: 'weight_reps',
        equipment: 'machine',
        muscle_group: 'chest',
        muscle_targets: [{ muscle_group: 'chest', region: null, role: 'primary' }],
    };
    // Mode A: no completed sets -> same position
    const resA = replaceExerciseInLocalSession(session, 1, hammer, []);
    assert.equal(resA.mode, 'inplace');
    assert.equal(resA.source.name, 'Жим в хаммере');
    assert.equal(resA.source.catalog_id, 202);
    assert.equal(resA.source.rest_seconds, 120);
    assert.equal(resA.source.sets.length, 4);
    assert.equal(resA.source.sets[0].weight_kg, null);

    // Mode B: 2 completed sets stay with A, B gets the remaining 2
    const sessionB = {
        key: 'local-2',
        isLocal: true,
        name: 'T',
        exercises: [
            makeExercise(1, 'Жим на наклонной', {
                order: 0,
                catalog_id: 101,
                rest_seconds: 120,
                superset_group: 'A',
                sets: [1, 2, 3, 4].map((n) => makeSet(11 + n, n, { is_completed: n <= 2 })),
            }),
            makeExercise(2, 'Тяга', { order: 1, catalog_id: 102 }),
        ],
    };
    const resB = replaceExerciseInLocalSession(
        sessionB,
        1,
        hammer,
        [{ id: 9, status: 'completed', started_at: '2026-12-01T10:00:00Z', exercises: [{ catalog_id: 202, name: 'Жим в хаммере', sets: [makeSet(1, 1, { weight_kg: 80, reps: 8, is_completed: true })] }] }],
    );
    assert.equal(resB.mode, 'split');
    assert.equal(resB.source.sets.length, 2);
    assert.equal(resB.source.sets[0].weight_kg, 60);
    assert.equal(resB.replacement.sets.length, 2);
    assert.equal(resB.replacement.sets[0].weight_kg, 80);
    assert.equal(resB.replacement.substituted_for_id, 1);
    assert.equal(resB.replacement.order, 1);
    assert.equal(resB.replacement.superset_group, 'A');
    assert.equal(resB.replacement.rest_seconds, 120);
    assert.equal(sessionB.exercises.find((ex) => ex.id === 2).order, 2);
});

test('combo editing creates groups, keeps blocks contiguous and dissolves singletons', () => {
    const session = {
        exercises: [
            makeExercise(1, 'A', { order: 0 }),
            makeExercise(2, 'B', { order: 1 }),
            makeExercise(3, 'C', { order: 2 }),
        ],
    };
    addToCombo(session, 1, 3);
    assert.equal(session.exercises.find((e) => e.id === 1).superset_group, 'A');
    assert.equal(session.exercises.find((e) => e.id === 3).superset_group, 'A');
    // Contiguous: A group members follow each other.
    const ordered = [...session.exercises].sort((a, b) => a.order - b.order).map((e) => e.id);
    assert.deepEqual(ordered, [1, 3, 2]);
    const blocks = buildReorderBlocks(session.exercises);
    assert.deepEqual(blocks.map((b) => b.type), ['combo', 'single']);

    // Moving the combo block moves both exercises together.
    const reordered = reorderSessionBlocks(session, ['ex-2', 'combo-A']);
    assert.deepEqual(reordered.map((e) => e.id), [2, 1, 3]);
    assert.equal(session.exercises.find((e) => e.id === 3).superset_group, 'A');

    removeFromCombo(session, 3);
    assert.equal(session.exercises.find((e) => e.id === 1).superset_group, null);
    assert.equal(session.exercises.find((e) => e.id === 3).superset_group, null);
});
