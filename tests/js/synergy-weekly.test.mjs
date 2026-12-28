import test from 'node:test';
import assert from 'node:assert/strict';

import { Components } from '../../static/js/components.js';

// nutrition/synergy.js pulls in the API client, whose constants read
// window.location at module load; a minimal browser shell is enough here.
if (!globalThis.window) {
    globalThis.window = { location: { origin: 'http://localhost' } };
}
const { synergyMethods } = await import('../../static/js/nutrition/synergy.js');
const { API } = await import('../../static/js/api.js');

const baseReadiness = (overrides = {}) => ({
    status: 'locked',
    readiness: 31,
    confidence: 40,
    report_state: 'none',
    report_level: 'none',
    report_available: false,
    upgrade_available: false,
    next_report_at: '2026-12-28',
    period: { start: '2026-12-14', end: '2026-12-20', days: 7, effective_days: 7 },
    blocks: [
        { key: 'nutrition', label: 'Питание', current: 1, required: 5, unit: 'дней', valid: false },
        { key: 'training', label: 'Тренировки', current: 0, required: 2, unit: 'сессий', valid: false },
        { key: 'weight', label: 'Вес', current: 4, required: 2, unit: 'взвешиваний', valid: true },
    ],
    hint: 'Питание: 1 из 5 дней. Нужно ещё 4 дня с 3+ приёмами.',
    missing_nutrition_days: ['2026-12-15', '2026-12-18'],
    current_week: {
        start: '2026-12-21', end: '2026-12-24', days_elapsed: 4,
        nutrition_days: 2, workouts: 1, weight_points: 1,
        required_nutrition_days: 5, required_workouts: 2, required_weight_points: 2,
    },
    ...overrides,
});

test('weekly period note explains calendar-week cadence', () => {
    assert.match(Components.aiSynergyPeriodNote('7'), /календарную неделю/);
    assert.match(Components.aiSynergyPeriodNote('7'), /понедельникам/);
    assert.match(Components.aiSynergyPeriodNote('14'), /раз в 7 дней/);

    const filters = Components.aiSynergyFilters({ period: '7' });
    assert.match(filters, />\s*Неделя\s*</);
});

test('locked widget shows capped progress, period range and current-week note', () => {
    const html = Components.aiSynergyWidget({
        isPremium: true,
        readiness: baseReadiness(),
    });

    assert.match(html, /1\/5 дней/);
    assert.match(html, /0\/2 сессий/);
    assert.match(html, /2\/2 взвешиваний/);
    assert.doesNotMatch(html, /4\/2 взвешиваний/);
    assert.match(html, /14 дек\. — 20 дек\./);
    assert.match(html, /Эта неделя: питание 2\/5/);
    assert.match(html, /Отчёт за неё откроется 28 дек\./);
    assert.doesNotMatch(html, /28 дек\.\./);
    assert.match(
        html,
        /data-synergy-block="weight"[\s\S]*?class="ai-synergy__bar" role="progressbar"[^>]*aria-valuenow="100"/,
    );
    assert.doesNotMatch(
        html,
        /data-synergy-block="weight"[\s\S]*?ai-synergy__readiness-row--invalid/,
    );
    assert.match(html, /data-action="synergy-open-checklist"/);
});

test('preliminary-ready widget offers a preliminary launch', () => {
    const readiness = baseReadiness({
        status: 'ready',
        readiness: 54,
        confidence: 65,
        report_level: 'preliminary',
        report_available: true,
    });
    const html = Components.aiSynergyWidget({ isPremium: true, readiness });

    assert.match(html, /Предварительный/);
    assert.match(html, /Запустить предварительный анализ/);
    assert.doesNotMatch(html, /Запустить анализ</);
});

test('fresh full report shows next report date and no re-launch button', () => {
    const readiness = baseReadiness({
        status: 'ready',
        readiness: 100,
        confidence: 92,
        report_state: 'fresh',
        report_level: 'full',
        report_available: false,
    });
    const html = Components.aiSynergyWidget({
        isPremium: true,
        hasResult: true,
        result: {
            report_level: 'full',
            analyzed_at: '2026-12-21T10:00:00Z',
            verdict: { headline: 'Хорошая неделя', overall_score: 8.2 },
        },
        readiness,
    });

    assert.match(html, /Посмотреть отчёт/);
    assert.match(html, /Следующий отчёт — 28 дек\./);
    assert.doesNotMatch(html, /data-action="reanalyze-ai-synergy"/);
});

test('fresh preliminary report can be upgraded to full once data grows', () => {
    const readiness = baseReadiness({
        status: 'ready',
        readiness: 100,
        confidence: 92,
        report_state: 'fresh',
        report_level: 'full',
        report_available: true,
        upgrade_available: true,
    });
    const html = Components.aiSynergyWidget({
        isPremium: true,
        hasResult: true,
        result: {
            report_level: 'preliminary',
            analyzed_at: '2026-12-21T10:00:00Z',
            verdict: { headline: 'Предварительно', overall_score: 6.6 },
        },
        readiness,
    });

    assert.match(html, /Предварительный отчёт/);
    assert.match(html, /Обновить до полного отчёта/);
    assert.match(html, /data-action="reanalyze-ai-synergy"/);
});

test('checklist lists missing days as photo-only quick-fill buttons', () => {
    const html = Components.aiSynergyReadinessSheet(baseReadiness(), {
        period: '7',
        todayISO: '2026-12-24',
    });

    assert.match(html, /data-action="synergy-add-meal" data-date="2026-12-15"/);
    assert.match(html, /data-action="synergy-add-meal" data-date="2026-12-18"/);
    assert.match(html, /только с фото/);
});

test('preliminary modal carries badge, note and next-report cooldown', () => {
    const readiness = baseReadiness({
        status: 'ready',
        confidence: 92,
        report_state: 'fresh',
        report_level: 'full',
        report_available: false,
        upgrade_available: false,
    });
    const html = Components.aiSynergyModal({
        report_level: 'preliminary',
        verdict: {
            headline: 'Осторожный вывод',
            overall_score: 6.5,
            key_findings: [],
            growth_points: [],
            risk_factors: [],
        },
        analyzed_at: '2026-12-21T10:00:00Z',
        period_days: 7,
        start_date: '2026-12-14',
        end_date: '2026-12-20',
    }, { period: '7', readiness });

    assert.match(html, /ai-synergy__confidence--medium">Предварительный/);
    assert.match(html, /ai-synergy-modal__preliminary-note/);
    assert.match(html, /Следующий отчёт — 28 дек\./);
    assert.match(html, /disabled/);
});

test('new meal sheet keeps photo mandatory and adds a past-date field', () => {
    const html = Components.newMealModal({
        selectedDate: '2026-12-15',
        todayISO: '2026-12-24',
    });

    assert.match(html, /id="new-meal-date"/);
    assert.match(html, /value="2026-12-15"/);
    assert.match(html, /max="2026-12-24"/);
    assert.match(html, /new-meal-sheet/);
    assert.match(html, /new-meal__date-wrap/);
    assert.match(html, /new-meal__date-icon/);
    assert.match(html, /только с фото/);
    assert.match(html, /id="new-meal-submit"[^>]*disabled/);
});

test('report page is built from daily and workout summaries', () => {
    const html = Components.aiSynergyModal({
        report_level: 'full',
        confidence: 88,
        analyzed_at: '2026-12-21T10:00:00Z',
        period_days: 7,
        start_date: '2026-12-14',
        end_date: '2026-12-20',
        metrics_snapshot: {
            avg_calories: 2100,
            avg_protein: 150,
            total_workouts: 2,
            tonnage_trend: '+4.2%',
        },
        weight: { start_kg: 80, end_kg: 79.4, trend_kg_week: -0.6, points: 2 },
        daily_summaries: [
            {
                date: '2026-12-15',
                overall_score: 8.2,
                summary: 'Белок в цели, жиров чуть больше.',
                strengths: ['Белок в цели'],
                attention: ['Жиры выше нормы'],
            },
        ],
        workout_summaries: [
            {
                workout_id: 1,
                date: '2026-12-16',
                name: 'Верх тела',
                duration_min: 55,
                overall_score: 7.8,
                summary: 'Хорошая силовая, стоит добавить тягу.',
                highlights: ['Жим вырос'],
                next_workout_focus: ['Тяга'],
            },
        ],
        data_quality: { nutrition_coverage: 0.6 },
        verdict: {
            headline: 'Стабильная неделя с профицитом белка',
            overall_score: 8.4,
            key_findings: [{ text: 'Белок держится в цели', tone: 'success' }],
            growth_points: [{ text: 'Добавить тягу', tone: 'warning' }],
            risk_factors: [{ text: 'Мало клетчатки', tone: 'risk' }],
            nutrition_adjustment: 'Добавить овощи.',
            workout_adjustment: 'Добавить тягу в верх тела.',
        },
    }, {
        targets: { calories: 2400, protein: 160 },
        period: '7',
        readiness: baseReadiness({ status: 'ready', report_state: 'fresh', report_level: 'full' }),
    });

    assert.match(html, /ai-synergy-report__hero/);
    assert.match(html, /ai-synergy-report__score-value">8\.4</);
    assert.match(html, /Основа отчёта/);
    assert.match(html, /Дневные итоги <span>1<\/span>/);
    assert.match(html, /Разборы тренировок <span>1<\/span>/);
    assert.match(html, /Белок в цели, жиров чуть больше\./);
    assert.match(html, /Верх тела/);
    assert.match(html, /Хорошая силовая, стоит добавить тягу\./);
    assert.match(html, /ai-synergy-report__metrics/);
    assert.match(html, /Ключевые выводы/);
    assert.match(html, /Точки роста/);
    assert.match(html, /Факторы риска/);
    assert.match(html, /Рекомендации/);
    assert.match(html, /Качество данных <span>1<\/span>/);
});

test('locked widget marks invalid blocks and explains missing counts', () => {
    const html = Components.aiSynergyWidget({
        isPremium: true,
        readiness: baseReadiness({
            blocks: [
                {
                    key: 'nutrition', label: 'Питание', current: 4, required: 5,
                    unit: 'дней', valid: false, reason: 'Нужно ещё 1 день с 3+ приёмами',
                },
                {
                    key: 'weight', label: 'Вес', current: 4, required: 2,
                    unit: 'взвешиваний', valid: false,
                    reason: 'Нужно взвешивание в начале и в конце периода',
                },
            ],
        }),
    });

    assert.match(html, /data-synergy-block="nutrition"/);
    assert.match(html, /data-synergy-block="weight"/);
    assert.match(html, /ai-synergy__readiness-row--invalid/);
    assert.match(html, /ai-synergy__bar--invalid/);
    assert.match(html, /ai-synergy__readiness-reason">Нужно ещё 1 день с 3\+ приёмами</);
    assert.match(html, /ai-synergy__readiness-reason">Нужно взвешивание в начале и в конце периода</);
    assert.match(html, /aria-valuenow="80"[^>]*aria-valuetext="4\/5 дней — Нужно ещё 1 день с 3\+ приёмами"/);
    // 4 weighings cover the required 2, but the block is still invalid
    // (missing start/end spacing), so it must show 2/2 and never 100%.
    assert.match(
        html,
        /data-synergy-block="weight"[\s\S]*?aria-valuenow="99"[^>]*aria-valuetext="2\/2 взвешиваний — Нужно взвешивание в начале и в конце периода"[\s\S]*?width:99%/,
    );
    assert.doesNotMatch(html, /4\/2 взвешиваний/);
    assert.match(html, /Дозаполнить: питание — не хватает 1 дня/);

    const ctaFor = (block) => Components.aiSynergyWidget({
        isPremium: true,
        readiness: baseReadiness({ blocks: [block] }),
    });
    assert.match(
        ctaFor({
            key: 'training', label: 'Тренировки', current: 0, required: 2,
            unit: 'сессий', valid: false,
        }),
        /Дозаполнить: тренировки — не хватает 2 тренировок/,
    );
    assert.match(
        ctaFor({
            key: 'training', label: 'Тренировки', current: 1, required: 2,
            unit: 'сессий', valid: false,
        }),
        /Дозаполнить: тренировки — не хватает 1 тренировки/,
    );
    assert.match(
        ctaFor({
            key: 'weight', label: 'Вес', current: 1, required: 2,
            unit: 'взвешиваний', valid: false,
        }),
        /Дозаполнить: вес — не хватает 1 взвешивания/,
    );
    const fullButInvalid = ctaFor({
        key: 'weight', label: 'Вес', current: 2, required: 2,
        unit: 'взвешиваний', valid: false,
        reason: 'Нужно взвешивание в начале и в конце периода',
    });
    assert.match(fullButInvalid, /Дозаполнить: вес/);
    assert.doesNotMatch(fullButInvalid, /не хватает/);
    assert.match(
        ctaFor({
            key: 'nutrition', label: 'Питание', current: 2, required: 5,
            unit: 'дней', valid: false,
        }),
        /Дозаполнить: питание — не хватает 3 дней/,
    );
});

test('insufficient activity and no-data copy explain what counts', () => {
    const insufficient = Components.aiSynergyWidget({
        isPremium: true,
        readiness: baseReadiness({ status: 'insufficient_activity', blocks: [] }),
    });
    assert.match(insufficient, /Нет данных за период/);
    assert.doesNotMatch(insufficient, /Нет данных за неделю/);
    assert.match(
        insufficient,
        /Нужны дни с 3\+ приёмами пищи с фото, 2 взвешивания и тренировки\. Начни с одного дня\./,
    );

    const noData = Components.aiSynergyWidget({
        isPremium: true,
        readiness: baseReadiness({
            blocks: [],
            hint: 'За период нет записей. Заполни дни: приёмы пищи с фото, тренировки и взвешивания.',
        }),
    });
    assert.match(noData, /Заполни дни: приёмы пищи с фото, тренировки и взвешивания/);
});

test('checklist backfill buttons default to the end of the period', () => {
    const html = Components.aiSynergyReadinessSheet(baseReadiness({
        checklist: [
            { action: 'add_meal', label: 'Добавить приём пищи' },
            { action: 'add_workout', label: 'Добавить тренировку' },
            { action: 'add_weight', label: 'Добавить взвешивание' },
        ],
    }), { period: '7', todayISO: '2026-12-24' });

    assert.match(html, /data-action="synergy-add-workout" data-date="2026-12-20"/);
    assert.match(html, /data-action="synergy-open-weight" data-date="2026-12-20"/);
    assert.match(html, /data-action="synergy-add-meal" class="ai-synergy__checklist-item"/);
    assert.match(html, /В день нужно 3\+ приёма пищи, каждый добавляется только с фото/);
});

test('weight sheet allows backfilling a past date capped by today', () => {
    const html = Components.synergyWeightSheet({
        value: '79.6',
        measuredOn: '2026-12-20',
        todayISO: '2026-12-24',
    });
    assert.match(html, /data-synergy-weight-date value="2026-12-20" max="2026-12-24"/);
    assert.match(html, /Можно указать прошедшую дату, чтобы дозаполнить период\./);
});

test('workout sheet renders strength defaults and cardio variant', () => {
    const strength = Components.synergyWorkoutSheet({
        date: '2026-12-20',
        todayISO: '2026-12-24',
    });
    assert.match(strength, /data-synergy-workout-date value="2026-12-20" max="2026-12-24"/);
    assert.match(strength, /data-synergy-workout-duration value="45"/);
    assert.match(strength, /min="10" max="1440"/);
    assert.match(strength, /data-synergy-workout-kind="strength"\s+aria-pressed="true"/);
    assert.match(strength, /data-synergy-workout-kind="cardio"\s+aria-pressed="false"/);
    assert.equal((strength.match(/data-synergy-exercise-row/g) || []).length, 3);
    assert.match(strength, /data-workout-strength-fields\s*>/);
    assert.match(strength, /data-workout-cardio-fields hidden>/);
    assert.match(strength, /data-action="synergy-close-workout-sheet"/);
    assert.match(strength, /data-action="synergy-workout-sheet-save"/);
    assert.match(strength, /минимум 3 упражнения и 6 рабочих подходов/);
    assert.match(strength, /разминка не считается/);

    const cardio = Components.synergyWorkoutSheet({
        date: '2026-12-21',
        todayISO: '2026-12-24',
        kind: 'cardio',
        durationMin: 30,
    });
    assert.match(cardio, /data-synergy-workout-kind="strength"\s+aria-pressed="false"/);
    assert.match(cardio, /data-synergy-workout-kind="cardio"\s+aria-pressed="true"/);
    assert.match(cardio, /data-workout-strength-fields hidden>/);
    assert.match(cardio, /data-workout-cardio-fields\s*>/);
    assert.match(cardio, /data-synergy-workout-duration value="30"/);
    assert.match(cardio, /data-synergy-cardio-name/);

    const preset = Components.synergyWorkoutSheet({
        exercises: [{ name: 'Жим лёжа', sets: 3, reps: 8 }],
    });
    assert.match(preset, /data-synergy-exercise-name value="Жим лёжа"/);
    assert.match(preset, /data-synergy-exercise-sets value="3"/);
    assert.match(preset, /data-synergy-exercise-reps value="8"/);
});

test('report modal counts valid workouts and falls back for legacy reports', () => {
    const render = (metrics_snapshot) => Components.aiSynergyModal({
        report_level: 'full',
        analyzed_at: '2026-12-21T10:00:00Z',
        period_days: 7,
        start_date: '2026-12-14',
        end_date: '2026-12-20',
        metrics_snapshot,
        verdict: {
            headline: 'Итог',
            overall_score: 8,
            key_findings: [],
            growth_points: [],
            risk_factors: [],
        },
    }, { period: '7' });

    const current = render({ valid_workouts: 3, total_workouts: 7, tonnage_trend: '+4.2%' });
    assert.match(current, /Тренировки<\/span>\s*<span class="ai-synergy-report__metric-value">\s*3<span/);
    assert.match(current, /тоннаж \+4\.2%/);
    assert.doesNotMatch(current, /metric-value">\s*7<span/);

    const zeroValid = render({ valid_workouts: 0, total_workouts: 5 });
    assert.match(zeroValid, /Тренировки<\/span>\s*<span class="ai-synergy-report__metric-value">\s*—/);

    const legacy = render({ total_workouts: 2, tonnage_trend: '+4.2%' });
    assert.match(legacy, /Тренировки<\/span>\s*<span class="ai-synergy-report__metric-value">\s*2<span/);
});

test('backfill date resolution prefers explicit dates, period end and clamps to today', () => {
    const makeCtx = (readiness, today = '2026-12-24') => ({
        todayISO: () => today,
        _state: { aiSynergy: { readiness } },
        synergyReadinessDateFallback: synergyMethods.synergyReadinessDateFallback,
    });
    const resolve = (readiness, explicit, today) => synergyMethods
        .resolveSynergyBackfillDate
        .call(makeCtx(readiness, today), explicit);

    assert.equal(resolve(null, null), '2026-12-24');
    assert.equal(resolve({ period: { end: '2026-12-20' } }, null), '2026-12-20');
    assert.equal(resolve({ period: { end: '2026-12-30' } }, null), '2026-12-24');
    assert.equal(resolve({ period: { end: '2026-12-20' } }, '2026-12-18'), '2026-12-18');
    assert.equal(resolve({ period: { end: '2026-12-20' } }, '2026-12-27'), '2026-12-24');
    assert.equal(resolve({ period: { end: '2026-12-20' } }, 'not-a-date'), '2026-12-20');
    assert.equal(resolve({ period: { end: '2026-12-20' } }, '2026-02-31'), '2026-12-20');
    assert.equal(
        resolve({ missing_nutrition_days: ['2026-12-18', '2026-12-15'] }, ''),
        '2026-12-18',
    );
    assert.equal(
        resolve({ missing_nutrition_days: ['2026-12-18', '2026-12-29'] }, ''),
        '2026-12-24',
    );
});

test('client session ids fit the offline sync contract', () => {
    const first = synergyMethods.newSynergyClientId();
    const second = synergyMethods.newSynergyClientId();
    assert.match(first, /^[A-Za-z0-9-]+$/);
    assert.ok(first.length >= 8 && first.length <= 64);
    assert.notEqual(first, second);
});

const makeWorkoutModal = ({
    kind = 'strength',
    date = '2026-12-20',
    duration = '45',
    name = '',
    cardioName = '',
    rows = [
        { name: 'Жим лёжа', sets: 2, reps: 10 },
        { name: 'Тяга', sets: 2, reps: 10 },
        { name: 'Присед', sets: 2, reps: 10 },
    ],
} = {}) => ({
    dataset: { synergyWorkoutKind: kind },
    querySelector(selector) {
        if (selector === '[data-synergy-workout-date]') return { value: date };
        if (selector === '[data-synergy-workout-duration]') return { value: duration };
        if (selector === '[data-synergy-workout-kind][aria-pressed="true"]') {
            return { dataset: { synergyWorkoutKind: kind } };
        }
        if (selector === '[data-synergy-workout-name]') return { value: name };
        if (selector === '[data-synergy-cardio-name]') return { value: cardioName };
        return null;
    },
    querySelectorAll(selector) {
        if (selector !== '[data-workout-strength-fields] [data-synergy-exercise-row]') return [];
        return rows.map((row) => ({
            querySelector(field) {
                if (field === '[data-synergy-exercise-name]') return { value: row.name };
                if (field === '[data-synergy-exercise-sets]') return { value: String(row.sets ?? '') };
                if (field === '[data-synergy-exercise-reps]') return { value: String(row.reps ?? '') };
                return null;
            },
        }));
    },
});

const makeWeightModal = (weight, date) => ({
    querySelector(selector) {
        if (selector === '[data-synergy-weight-input]') return { value: weight };
        if (selector === '[data-synergy-weight-date]') return { value: date };
        return null;
    },
});

const overlaySaveContext = (modal, { today = '2026-12-24', token = 'token' } = {}) => {
    const toasts = [];
    const state = { closed: 0, reloads: 0, renders: 0 };
    const weightTile = { due: true, lastWeight: 80 };
    const ctx = {
        ...synergyMethods,
        _workoutSheetEl: modal,
        _weightSheetEl: modal,
        todayISO: () => today,
        _state: { weightTile },
        app: {
            state: {
                tokens: token ? { access: token } : {},
                user: { weight_kg: 80 },
            },
            showToast: (message, type) => toasts.push({ message, type }),
        },
        closeSynergyWorkoutSheet() {
            state.closed += 1;
            this._workoutSheetEl = null;
        },
        closeSynergyWeightSheet() {
            state.closed += 1;
            this._weightSheetEl = null;
        },
        renderWeightTile() { state.renders += 1; },
        async loadAiSynergyReadiness() { state.reloads += 1; },
    };
    return { ctx, toasts, state, weightTile };
};

async function withApiPost(handler, fn) {
    const original = API.post;
    const hadOwn = Object.prototype.hasOwnProperty.call(API, 'post');
    API.post = handler;
    try {
        return await fn();
    } finally {
        if (hadOwn) API.post = original;
        else delete API.post;
    }
}

test('workout backfill save posts valid strength and cardio sessions', async () => {
    const calls = [];
    const strength = overlaySaveContext(makeWorkoutModal());
    await withApiPost(async (path, payload, token) => {
        calls.push({ path, payload, token });
        return { id: 1 };
    }, () => strength.ctx.saveSynergyWorkoutSheet());

    assert.equal(calls.length, 1);
    assert.equal(calls[0].path, '/workouts/sessions/sync-offline');
    assert.equal(calls[0].token, 'token');
    const payload = calls[0].payload;
    assert.equal(payload.name, 'Силовая тренировка');
    assert.equal(payload.duration_seconds, 45 * 60);
    assert.match(payload.client_session_id, /^[A-Za-z0-9-]{8,64}$/);
    assert.equal(payload.exercises.length, 3);
    assert.deepEqual(payload.exercises.map((e) => e.name), ['Жим лёжа', 'Тяга', 'Присед']);
    assert.deepEqual(payload.exercises.map((e) => e.order), [0, 1, 2]);
    for (const exercise of payload.exercises) {
        assert.equal(exercise.catalog_id, null);
        assert.equal(exercise.exercise_type, 'weight_reps');
        assert.equal(exercise.sets.length, 2);
        assert.deepEqual(exercise.sets, [
            {
                set_number: 1, weight_kg: null, reps: 10,
                is_completed: true, set_type: 'normal',
            },
            {
                set_number: 2, weight_kg: null, reps: 10,
                is_completed: true, set_type: 'normal',
            },
        ]);
    }
    const strengthStart = new Date(payload.started_at);
    assert.equal(strengthStart.getFullYear(), 2026);
    assert.equal(strengthStart.getMonth(), 11);
    assert.equal(strengthStart.getDate(), 20);
    assert.equal(
        new Date(payload.completed_at).getTime() - strengthStart.getTime(),
        45 * 60 * 1000,
    );
    assert.equal(strength.state.closed, 1);
    assert.equal(strength.state.reloads, 1);
    assert.deepEqual(strength.toasts.at(-1), {
        message: 'Тренировка добавлена',
        type: 'success',
    });

    const cardioCalls = [];
    const cardio = overlaySaveContext(makeWorkoutModal({
        kind: 'cardio',
        date: '2026-12-21',
        duration: '30',
        name: 'Утреннее кардио',
        cardioName: 'Бег',
    }));
    await withApiPost(async (path, payload) => {
        cardioCalls.push({ path, payload });
        return { id: 2 };
    }, () => cardio.ctx.saveSynergyWorkoutSheet());

    const cardioPayload = cardioCalls[0].payload;
    assert.equal(cardioPayload.name, 'Утреннее кардио');
    assert.equal(cardioPayload.duration_seconds, 1800);
    assert.equal(cardioPayload.exercises.length, 1);
    assert.equal(cardioPayload.exercises[0].name, 'Бег');
    assert.equal(cardioPayload.exercises[0].exercise_type, 'duration_distance');
    assert.deepEqual(cardioPayload.exercises[0].sets, [{
        set_number: 1,
        is_completed: true,
        set_type: 'normal',
        duration_seconds: 1800,
    }]);
    const cardioStart = new Date(cardioPayload.started_at);
    assert.equal(cardioStart.getDate(), 21);
    assert.equal(
        new Date(cardioPayload.completed_at).getTime() - cardioStart.getTime(),
        30 * 60 * 1000,
    );
    assert.equal(cardio.state.closed, 1);
    assert.equal(cardio.state.reloads, 1);
});

test('workout backfill save validates inputs before posting', async () => {
    let posts = 0;
    await withApiPost(async () => {
        posts += 1;
        return {};
    }, async () => {
        const cases = [
            [{ token: null }, 'Сначала войдите в аккаунт', 'info'],
            [{ modal: makeWorkoutModal({ date: '' }) }, 'Укажите корректную дату тренировки', 'error'],
            [{ modal: makeWorkoutModal({ date: '2026-02-31' }) }, 'Укажите корректную дату тренировки', 'error'],
            [{ modal: makeWorkoutModal({ date: '2026-12-25' }) }, 'Дата тренировки не может быть в будущем', 'error'],
            [{ modal: makeWorkoutModal({ duration: '' }) }, 'Длительность должна быть от 10 до 1440 минут', 'error'],
            [{ modal: makeWorkoutModal({ duration: '5' }) }, 'Длительность должна быть от 10 до 1440 минут', 'error'],
            [{ modal: makeWorkoutModal({ duration: '1441' }) }, 'Длительность должна быть от 10 до 1440 минут', 'error'],
            [{
                modal: makeWorkoutModal({
                    rows: [
                        { name: 'Жим', sets: 2, reps: 10 },
                        { name: 'Тяга', sets: 2, reps: 10 },
                        { name: '', sets: 2, reps: 10 },
                    ],
                }),
            }, 'Для силовой тренировки нужно минимум 3 упражнения', 'error'],
            [{
                modal: makeWorkoutModal({
                    rows: [
                        { name: 'Жим', sets: 0, reps: 10 },
                        { name: 'Тяга', sets: 3, reps: 10 },
                        { name: 'Присед', sets: 3, reps: 10 },
                    ],
                }),
            }, 'В каждом упражнении должно быть от 1 до 20 подходов', 'error'],
            [{
                modal: makeWorkoutModal({
                    rows: [
                        { name: 'Жим', sets: 21, reps: 10 },
                        { name: 'Тяга', sets: 3, reps: 10 },
                        { name: 'Присед', sets: 3, reps: 10 },
                    ],
                }),
            }, 'В каждом упражнении должно быть от 1 до 20 подходов', 'error'],
            [{
                modal: makeWorkoutModal({
                    rows: [
                        { name: 'Жим', sets: 2, reps: 0 },
                        { name: 'Тяга', sets: 2, reps: 10 },
                        { name: 'Присед', sets: 2, reps: 10 },
                    ],
                }),
            }, 'В каждом упражнении должно быть от 1 до 500 повторений', 'error'],
            [{
                modal: makeWorkoutModal({
                    rows: [
                        { name: 'Жим', sets: 2, reps: 501 },
                        { name: 'Тяга', sets: 2, reps: 10 },
                        { name: 'Присед', sets: 2, reps: 10 },
                    ],
                }),
            }, 'В каждом упражнении должно быть от 1 до 500 повторений', 'error'],
            [{
                modal: makeWorkoutModal({
                    rows: [
                        { name: 'Жим', sets: 1, reps: 10 },
                        { name: 'Тяга', sets: 1, reps: 10 },
                        { name: 'Присед', sets: 1, reps: 10 },
                    ],
                }),
            }, 'Нужно минимум 6 рабочих подходов (сейчас 3)', 'error'],
        ];

        for (const [opts, message, type] of cases) {
            const modal = opts.modal || makeWorkoutModal();
            const { ctx, toasts, state } = overlaySaveContext(modal, {
                today: opts.today,
                token: opts.token,
            });
            await ctx.saveSynergyWorkoutSheet();
            assert.equal(posts, 0);
            assert.equal(state.closed, 0);
            assert.deepEqual(toasts.at(-1), { message, type });
        }
    });
    assert.equal(posts, 0);

    const failed = overlaySaveContext(makeWorkoutModal());
    await withApiPost(async () => {
        throw { data: { detail: 'Сервер занят' } };
    }, () => failed.ctx.saveSynergyWorkoutSheet());
    assert.equal(failed.state.closed, 0);
    assert.deepEqual(failed.toasts.at(-1), { message: 'Сервер занят', type: 'error' });
});

test('weight backfill validates dates and clears the daily tile only for today', async () => {
    const calls = [];
    const respond = async (path, payload, token) => {
        calls.push({ path, payload, token });
        return { weight_kg: payload.weight_kg };
    };

    const past = overlaySaveContext(makeWeightModal('79.6', '2026-12-20'));
    await withApiPost(respond, () => past.ctx.saveSynergyWeightSheet());
    assert.equal(calls.length, 1);
    assert.equal(calls[0].path, '/users/me/weight');
    assert.equal(calls[0].payload.weight_kg, 79.6);
    assert.equal(calls[0].payload.measured_on, '2026-12-20');
    assert.equal(typeof calls[0].payload.tz_offset, 'number');
    assert.equal(past.weightTile.due, true);
    assert.equal(past.state.closed, 1);
    assert.equal(past.state.renders, 1);
    assert.equal(past.state.reloads, 1);
    assert.equal(past.ctx.app.state.user.weight_kg, 79.6);
    assert.deepEqual(past.toasts.at(-1), { message: 'Вес сохранён', type: 'success' });

    const today = overlaySaveContext(makeWeightModal('79.4', '2026-12-24'));
    await withApiPost(respond, () => today.ctx.saveSynergyWeightSheet());
    assert.equal(today.weightTile.due, false);
    assert.equal(today.state.closed, 1);

    const invalidCases = [
        [makeWeightModal('79.4', '2026-12-25'), 'Дата взвешивания не может быть в будущем'],
        [makeWeightModal('79.4', '2026-02-31'), 'Укажите корректную дату взвешивания'],
        [makeWeightModal('79.4', '2026-13-40'), 'Укажите корректную дату взвешивания'],
        [makeWeightModal('20', '2026-12-24'), 'Вес должен быть в диапазоне 30–300 кг'],
    ];
    for (const [modal, message] of invalidCases) {
        const before = calls.length;
        const ctx = overlaySaveContext(modal);
        await withApiPost(respond, () => ctx.ctx.saveSynergyWeightSheet());
        assert.equal(calls.length, before);
        assert.equal(ctx.state.closed, 0);
        assert.equal(ctx.weightTile.due, true);
        assert.deepEqual(ctx.toasts.at(-1), { message, type: 'error' });
    }
});
