import test from 'node:test';
import assert from 'node:assert/strict';

import { Components } from '../../static/js/components.js';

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
