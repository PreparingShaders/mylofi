/**
 * Declarative definitions of the workout-plan wizard: options, defaults,
 * adaptive branches, payload mapping and the five question steps + review.
 *
 * Adding a question means adding an object here, not editing wizard HTML.
 */
import { QuestionFields as F } from './questionFlow.js';

export const GOAL_OPTIONS = [
    {
        value: 'general',
        label: 'Держать себя в тонусе',
        description: 'Простая сбалансированная нагрузка. Хорошо для старта',
    },
    {
        value: 'fat_loss',
        label: 'Похудеть',
        description: 'Силовая работа и умеренное кардио',
    },
    {
        value: 'hypertrophy',
        label: 'Набрать мышцы',
        description: 'Больше объёма, 6–12 повторов',
    },
    {
        value: 'strength',
        label: 'Стать сильнее',
        description: 'Базовые движения, 3–6 повторов',
    },
    {
        value: 'endurance',
        label: 'Развить выносливость',
        description: 'Больше повторов, меньше отдыха',
    },
];

export const EXPERIENCE_OPTIONS = [
    {
        value: 'novice',
        label: 'Почти не тренировался(ась)',
        description: 'Меньше объёма, больше техники',
    },
    {
        value: 'returning',
        label: 'Были перерывы, возвращаюсь',
        description: 'Плавный вход после паузы',
    },
    {
        value: 'intermediate',
        label: 'Тренируюсь регулярно',
        description: 'Уверенно выполняю базовые упражнения',
    },
    {
        value: 'advanced',
        label: 'Тренируюсь давно и уверенно',
        description: 'Знаю упражнения и свой рабочий вес',
    },
];

export const LOCATION_OPTIONS = [
    { value: 'gym', label: 'Тренажёрный зал', description: 'Много тренажёров и свободных весов' },
    { value: 'home', label: 'Дом', description: 'Гантели, резинки, свой вес' },
    { value: 'outdoor', label: 'Улица / площадка', description: 'Свой вес, резинки, гиря' },
    { value: 'minigym', label: 'Мини-зал / офис', description: 'Гантели, пара тренажёров, блоки' },
];

export const EQUIPMENT_GROUPS = [
    {
        title: 'Свободные веса',
        items: [
            { value: 'barbell', label: 'Штанга' },
            { value: 'dumbbell', label: 'Гантели' },
            { value: 'kettlebell', label: 'Гиря' },
            { value: 'ez_bar', label: 'EZ-гриф' },
        ],
    },
    {
        title: 'Тренажёры',
        items: [
            { value: 'machine', label: 'Тренажёр' },
            { value: 'cable', label: 'Блоки' },
            { value: 'smith_machine', label: 'Смит' },
            { value: 'hammer', label: 'Хаммер' },
            { value: 'plate_loaded', label: 'Тренажёр с блинами' },
            { value: 'assisted_machine', label: 'Гравитрон' },
        ],
    },
    {
        title: 'Своё тело и мелочь',
        items: [
            { value: 'bodyweight', label: 'Свой вес' },
            { value: 'resistance_band', label: 'Резинка' },
            { value: 'suspension', label: 'Подвесные петли' },
            { value: 'ab_wheel', label: 'Ролик для пресса' },
            { value: 'weight', label: 'Блин / вес' },
        ],
    },
    {
        title: 'Кардио',
        items: [
            { value: 'treadmill', label: 'Дорожка' },
            { value: 'bike', label: 'Велотренажёр' },
            { value: 'elliptical', label: 'Эллипс' },
            { value: 'rower', label: 'Гребной тренажёр' },
            { value: 'stair_climber', label: 'Степпер' },
            { value: 'air_bike', label: 'Аэробайк' },
            { value: 'ski_erg', label: 'Лыжный тренажёр' },
            { value: 'skillmill', label: 'Инерционная дорожка' },
            { value: 'jump_rope', label: 'Скакалка' },
            { value: 'outdoor', label: 'Улица' },
        ],
    },
];

export const EQUIPMENT_LABELS = Object.fromEntries(
    EQUIPMENT_GROUPS.flatMap((group) => group.items.map((item) => [item.value, item.label]))
);

export const LOCATION_PRESETS = {
    gym: [
        'barbell', 'dumbbell', 'kettlebell', 'ez_bar',
        'machine', 'cable', 'smith_machine', 'hammer', 'plate_loaded', 'assisted_machine',
        'bodyweight', 'weight', 'suspension', 'ab_wheel',
        'treadmill', 'bike', 'elliptical', 'rower', 'stair_climber', 'air_bike', 'ski_erg', 'skillmill', 'jump_rope',
    ],
    home: [
        'dumbbell', 'resistance_band', 'bodyweight', 'kettlebell', 'weight', 'ab_wheel',
        'treadmill', 'bike', 'elliptical', 'jump_rope', 'outdoor',
    ],
    outdoor: ['bodyweight', 'resistance_band', 'kettlebell', 'outdoor'],
    minigym: [
        'dumbbell', 'machine', 'cable', 'hammer', 'plate_loaded', 'assisted_machine',
        'bodyweight', 'weight', 'kettlebell', 'resistance_band', 'treadmill', 'bike',
    ],
};

export const CARDIO_EQUIPMENT = new Set([
    'treadmill', 'bike', 'elliptical', 'rower', 'stair_climber',
    'air_bike', 'ski_erg', 'skillmill', 'jump_rope', 'outdoor',
]);

export const LIMITATION_OPTIONS = [
    { value: 'none', label: 'Нет' },
    { value: 'knees', label: 'Колени' },
    { value: 'lower_back', label: 'Нижняя часть спины' },
    { value: 'shoulders', label: 'Плечи' },
    { value: 'elbows_wrists', label: 'Локти / запястья' },
    { value: 'heart_pressure', label: 'Сердце / давление' },
    { value: 'other', label: 'Другое' },
];

export const LIMITATION_LABELS = Object.fromEntries(
    LIMITATION_OPTIONS.map((item) => [item.value, item.label])
);

export const FOCUS_OPTIONS = [
    { value: 'none', label: 'Без акцента' },
    { value: 'chest', label: 'Грудь' },
    { value: 'back', label: 'Спина' },
    { value: 'shoulders', label: 'Плечи' },
    { value: 'arms', label: 'Руки' },
    { value: 'abs', label: 'Пресс' },
    { value: 'glutes', label: 'Ягодицы' },
    { value: 'legs', label: 'Ноги' },
    { value: 'cardio', label: 'Кардио' },
];

export const FOCUS_LABELS = Object.fromEntries(
    FOCUS_OPTIONS.filter((item) => item.value !== 'none').map((item) => [item.value, item.label])
);

export const CARDIO_OPTIONS = [
    { value: 'auto', label: 'Как решит ИИ' },
    { value: 'after_strength', label: 'Добавить в конце силовой' },
    { value: 'separate_days', label: 'Отдельные дни' },
    { value: 'none', label: 'Без кардио' },
];

export const FORMAT_LABELS = {
    auto: 'ИИ подберёт',
    full_body: 'Всё тело за тренировку',
    split: 'Разные группы мышц по дням',
    ppl: 'Тяни / Толкай / Ноги',
};

export const DURATION_OPTIONS = [30, 45, 60, 75, 90];
export const DAYS_OPTIONS = [1, 2, 3, 4, 5, 6];

export function mapProfileGoal(goal) {
    if (goal === 'gain') return 'hypertrophy';
    if (goal === 'lose') return 'fat_loss';
    if (goal === 'maintain') return 'general';
    return 'general';
}

export function presetEquipment(location) {
    return [...(LOCATION_PRESETS[location] || LOCATION_PRESETS.gym)];
}

export function hasCardioInventory(equipment) {
    return (equipment || []).some((item) => CARDIO_EQUIPMENT.has(item));
}

export function showCardioField(answers) {
    return hasCardioInventory(answers?.available_equipment) ||
        ['fat_loss', 'endurance'].includes(answers?.goal);
}

function nearestDuration(minutes) {
    const numeric = Number(minutes);
    if (!Number.isFinite(numeric) || numeric <= 0) return 45;
    return DURATION_OPTIONS.reduce((best, item) =>
        Math.abs(item - numeric) < Math.abs(best - numeric) ? item : best, 45);
}

export function buildDefaultAnswers(ctx = {}) {
    const saved = ctx.preferences || null;
    const profile = ctx.profile || {};
    const history = ctx.history || {};
    const location = saved?.location || 'gym';
    const equipment = saved?.available_equipment?.length
        ? [...saved.available_equipment]
        : presetEquipment(location);
    if (!equipment.includes('bodyweight')) equipment.push('bodyweight');

    let days = Number(saved?.days_per_week);
    if (!days) {
        const perWeek = Number(history.sessions_per_week);
        days = perWeek > 0 ? Math.max(1, Math.min(6, Math.round(perWeek))) : 3;
    }
    const duration = saved?.duration_minutes || nearestDuration(history.avg_duration_minutes);
    const savedLimits = saved?.limitations || {};
    const tags = Array.isArray(savedLimits.tags) && savedLimits.tags.length
        ? [...savedLimits.tags]
        : ['none'];

    return {
        goal: saved?.goal || mapProfileGoal(profile.goal),
        experience: saved?.experience || 'novice',
        location,
        available_equipment: equipment,
        days_per_week: days,
        duration_minutes: duration,
        split_preference: saved?.split_preference || 'auto',
        limitations: {
            tags: tags.some((tag) => tag !== 'none') ? tags : ['none'],
            note: tags.some((tag) => tag !== 'none') ? (savedLimits.note || '') : '',
        },
        preferred_exercise_ids: Array.isArray(saved?.preferred_exercise_ids) ? [...saved.preferred_exercise_ids] : [],
        excluded_exercise_ids: Array.isArray(saved?.excluded_exercise_ids) ? [...saved.excluded_exercise_ids] : [],
        focus_muscles: Array.isArray(saved?.focus_muscles) && saved.focus_muscles.length
            ? [...saved.focus_muscles]
            : ['none'],
        cardio_preference: saved?.cardio_preference || 'auto',
        notes: saved?.notes || '',
    };
}

export function normalizedAnswers(answers) {
    const result = JSON.parse(JSON.stringify(answers || {}));
    if (!Array.isArray(result.limitations?.tags) || !result.limitations.tags.length) {
        result.limitations = { tags: ['none'], note: result.limitations?.note || '' };
    }
    if (!Array.isArray(result.focus_muscles)) result.focus_muscles = ['none'];
    return result;
}

export function toPayload(answers) {
    const clean = normalizedAnswers(answers);
    const tags = clean.limitations.tags.filter((tag) => tag && tag !== 'none');
    const focus = (clean.focus_muscles || []).filter((item) => item && item !== 'none').slice(0, 2);
    return {
        goal: clean.goal || 'general',
        experience: clean.experience || 'novice',
        location: clean.location || 'gym',
        available_equipment: (clean.available_equipment || []).length
            ? clean.available_equipment
            : ['bodyweight'],
        days_per_week: Math.max(1, Math.min(6, Number(clean.days_per_week) || 3)),
        duration_minutes: Math.max(20, Math.min(120, Number(clean.duration_minutes) || 45)),
        split_preference: clean.split_preference || 'auto',
        limitations: {
            tags: tags.length ? tags : ['none'],
            // A note only belongs to an active limitation; with "Нет" the
            // field is hidden and stale text must not be sent to the AI.
            note: tags.length
                ? ((clean.limitations?.note || '').trim().slice(0, 200) || null)
                : null,
        },
        preferred_exercise_ids: (clean.preferred_exercise_ids || []).map(Number).filter((n) => n > 0).slice(0, 50),
        excluded_exercise_ids: (clean.excluded_exercise_ids || []).map(Number).filter((n) => n > 0).slice(0, 100),
        focus_muscles: focus,
        cardio_preference: clean.cardio_preference || 'auto',
        notes: String(clean.notes || '').trim().slice(0, 250),
    };
}

export function autoFormatDescription(answers) {
    const days = Number(answers.days_per_week) || 3;
    const advanced = ['intermediate', 'advanced'].includes(answers.experience);
    if (days === 1) return 'Одна тренировка на всё тело';
    if (days === 2) return advanced ? 'Верх тела и низ тела в разные дни' : 'Две тренировки на всё тело';
    if (days === 3) return advanced ? 'Тяни / толкай / ноги — по одному дню' : 'Три тренировки на всё тело A/B/C';
    if (days === 4) return 'Верх и низ тела по два раза в неделю';
    return 'Разные группы мышц по дням, 5–6 занятий в неделю';
}

export function getFormatOptions(answers) {
    const days = Number(answers.days_per_week) || 3;
    const advanced = ['intermediate', 'advanced'].includes(answers.experience);
    const options = [
        {
            value: 'auto',
            label: 'ИИ подберёт (рекомендуем)',
            description: autoFormatDescription(answers),
        },
    ];
    if (days <= 4) {
        options.push({
            value: 'full_body',
            label: 'Всё тело за тренировку',
            description: 'Каждая тренировка прорабатывает всё тело. Удобно новичкам и при 1–3 занятиях в неделю',
        });
    }
    if (days >= 2) {
        options.push({
            value: 'split',
            label: 'Разные группы мышц по дням',
            description: days === 2
                ? 'Верх тела и низ тела в разные дни'
                : 'Например, верх тела и низ в разные дни. Обычно 3–6 занятий в неделю',
        });
    }
    if (days >= 3 && advanced) {
        options.push({
            value: 'ppl',
            label: 'Тяни / Толкай / Ноги',
            description: 'Отдельные дни на спину и бицепс, грудь и плечи, ноги',
        });
    }
    return options;
}

export function ensureValidFormat(answers) {
    const values = getFormatOptions(answers).map((item) => item.value);
    if (!values.includes(answers.split_preference)) answers.split_preference = 'auto';
}

export function formatAnswersSummary(answers, ctx = {}) {
    const clean = normalizedAnswers(answers);
    const goal = GOAL_OPTIONS.find((item) => item.value === clean.goal)?.label || 'Тонус';
    const experience = EXPERIENCE_OPTIONS.find((item) => item.value === clean.experience)?.label || '';
    const location = LOCATION_OPTIONS.find((item) => item.value === clean.location)?.label || '';
    const tags = (clean.limitations?.tags || ['none']).filter((tag) => tag !== 'none')
        .map((tag) => LIMITATION_LABELS[tag] || tag);
    const note = (clean.limitations?.note || '').trim();
    const limitationText = tags.length
        ? `${tags.join(', ')}${note ? ` · ${note}` : ''}`
        : 'Нет';
    const format = FORMAT_LABELS[clean.split_preference] || FORMAT_LABELS.auto;
    const formatText = clean.split_preference === 'auto'
        ? `${format} (${autoFormatDescription(clean)})`
        : format;
    const instrumentCount = (clean.available_equipment || []).length;
    const catalogById = ctx.catalogById || new Map();
    const nameFor = (id) => catalogById.get(Number(id))?.name || `Упражнение #${id}`;
    const preferred = (clean.preferred_exercise_ids || []).map(nameFor);
    const excluded = (clean.excluded_exercise_ids || []).map(nameFor);
    const focus = (clean.focus_muscles || []).filter((item) => item !== 'none')
        .map((item) => FOCUS_LABELS[item] || item);
    const prefParts = [];
    if (preferred.length) prefParts.push(`Хочу видеть: ${preferred.join(', ')}`);
    if (excluded.length) prefParts.push(`Не включать: ${excluded.join(', ')}`);
    if (focus.length) prefParts.push(`Акцент: ${focus.join(', ')}`);
    if (clean.cardio_preference && clean.cardio_preference !== 'auto') {
        prefParts.push(`Кардио: ${CARDIO_OPTIONS.find((o) => o.value === clean.cardio_preference)?.label || clean.cardio_preference}`);
    }
    if ((clean.notes || '').trim()) prefParts.push(`Пожелания: ${clean.notes.trim()}`);

    return {
        goal: `${goal} · ${experience}`,
        equipment: `${location} · ${instrumentCount} ${instrumentCount === 1 ? 'вид' : 'вида'} инвентаря`,
        schedule: `${clean.days_per_week} тренировок в неделю · ${clean.duration_minutes} минут · ${formatText}`,
        limitations: limitationText,
        preferences: prefParts.length ? prefParts.join(' · ') : 'Пропущено',
    };
}

export function formatLimit(limit) {
    if (!limit) return { text: 'Лимит недоступен', disabled: true };
    const resets = limit.resets_at ? new Date(limit.resets_at) : null;
    const resetText = resets && !Number.isNaN(resets.getTime())
        ? resets.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' })
        : '';
    if (limit.limit === null || limit.limit === undefined) {
        return { text: 'PRO: безлимитно', disabled: false };
    }
    const remaining = limit.remaining ?? Math.max(0, (limit.limit || 0) - (limit.used || 0));
    if (remaining <= 0) {
        return {
            text: `Лимит исчерпан${resetText ? ` · обновится ${resetText}` : ''}`,
            disabled: true,
        };
    }
    const noun = remaining === 1 ? 'ИИ-план' : 'ИИ-плана';
    return {
        text: `Доступно: ${remaining} ${noun}${resetText ? ` · обновится ${resetText}` : ''}`,
        disabled: false,
    };
}

// ---------------------------------------------------------------------------
// Step binders
// ---------------------------------------------------------------------------

function bindChoice(root, name, answers, api, { after } = {}) {
    root.querySelectorAll(`[data-qf-choice="${name}"]`).forEach((btn) => {
        btn.addEventListener('click', () => {
            answers[name] = btn.dataset.value;
            after?.();
            api.update();
            api.rerender();
        });
    });
}

function bindChips(root, name, answers, api, handler) {
    root.querySelectorAll(`[data-qf-chip="${name}"]`).forEach((btn) => {
        btn.addEventListener('click', () => {
            handler(btn.dataset.value);
            api.update();
            api.rerender();
        });
    });
}

function bindStepper(root, name, answers, api, { after } = {}) {
    root.querySelectorAll(`[data-qf-segment="${name}"]`).forEach((btn) => {
        btn.addEventListener('click', () => {
            answers[name] = Number(btn.dataset.value);
            after?.();
            api.update();
            api.rerender();
        });
    });
}

function bindTextFields(root, answers, api) {
    root.querySelectorAll('[data-qf-text]').forEach((input) => {
        const name = input.dataset.qfText;
        input.addEventListener('input', () => {
            const value = input.value;
            if (name === 'notes') answers.notes = value;
            else if (name === 'limitations_note') answers.limitations.note = value;
            const counter = root.querySelector(`[data-qf-counter="${name}"]`);
            if (counter) counter.textContent = `${value.length}/${input.maxLength || 250}`;
            api.update();
        });
    });
}

function ensureNoneTag(answers) {
    if (!Array.isArray(answers.limitations?.tags) || !answers.limitations.tags.length) {
        answers.limitations = { ...(answers.limitations || {}), tags: ['none'] };
    }
}

function ensureFocus(answers) {
    if (!Array.isArray(answers.focus_muscles) || !answers.focus_muscles.length) {
        answers.focus_muscles = ['none'];
    }
}

// ---------------------------------------------------------------------------
// Steps
// ---------------------------------------------------------------------------

export const PROGRAM_STEPS = [
    {
        id: 'goal',
        title: 'Цель и опыт',
        subtitle: 'Выберите, что важнее сейчас. Это можно изменить — подстроим объём и упражнения.',
        body(answers, ctx) {
            const profileGoal = mapProfileGoal(ctx?.profile?.goal);
            const historyHint = ctx?.history?.suggested_experience === 'intermediate'
                && ctx?.history?.total_workouts >= 8;
            const goalOptions = GOAL_OPTIONS.map((option) => ({
                ...option,
                badge: option.value === profileGoal ? 'из профиля' : '',
            }));
            return `
                <div class="qf-question">
                    <div class="qf-field-label">Какая у вас цель?</div>
                    ${F.choiceCards('goal', goalOptions, answers.goal)}
                </div>
                <div class="qf-question">
                    <div class="qf-field-label">Опыт тренировок</div>
                    ${F.choiceCards('experience', EXPERIENCE_OPTIONS, answers.experience, { columns: 2, compact: true })}
                    ${historyHint
                        ? '<p class="qf-hint mt-2">По истории — уверенно: у вас уже много завершённых тренировок.</p>'
                        : ''}
                </div>
            `;
        },
        bind(root, answers, ctx, api) {
            bindChoice(root, 'goal', answers, api);
            bindChoice(root, 'experience', answers, api, {
                after: () => ensureValidFormat(answers),
            });
        },
        validate(answers) {
            if (!answers.goal) return 'Выберите цель';
            if (!answers.experience) return 'Выберите опыт тренировок';
            return null;
        },
    },
    {
        id: 'equipment',
        title: 'Где и с чем тренироваться',
        subtitle: 'Покажем только упражнения с этим инвентарём.',
        body(answers) {
            const selected = new Set(answers.available_equipment || []);
            return `
                <div class="qf-question">
                    <div class="qf-field-label">Место</div>
                    ${F.choiceCards('location', LOCATION_OPTIONS, answers.location, { columns: 1 })}
                </div>
                <div class="qf-question">
                    <div class="qf-field-label">Инвентарь</div>
                    <p class="qf-hint mb-2">Пресет подставлен по месту — снимите лишнее или добавьте своё.</p>
                    ${EQUIPMENT_GROUPS.map((group) => `
                        <div class="qf-equipment-group">
                            <div class="qf-equipment-title">${group.title}</div>
                            <div class="qf-chips" role="group" aria-label="${group.title}">
                                ${group.items.map((item) => {
                                    const active = selected.has(item.value);
                                    return `
                                        <button type="button" role="checkbox" aria-checked="${active}"
                                                data-qf-chip="available_equipment" data-value="${item.value}"
                                                class="qf-chip ${active ? 'is-active' : ''}">
                                            ${item.label}
                                        </button>
                                    `;
                                }).join('')}
                            </div>
                        </div>
                    `).join('')}
                </div>
            `;
        },
        bind(root, answers, ctx, api) {
            bindChoice(root, 'location', answers, api, {
                after: () => {
                    answers.available_equipment = presetEquipment(answers.location);
                },
            });
            bindChips(root, 'available_equipment', answers, api, (value) => {
                const list = Array.isArray(answers.available_equipment) ? [...answers.available_equipment] : [];
                const index = list.indexOf(value);
                if (index >= 0) {
                    if (list.length === 1) {
                        api.setError('Оставьте хотя бы один инвентарь — своё тело доступно всегда');
                        return;
                    }
                    list.splice(index, 1);
                } else {
                    list.push(value);
                }
                answers.available_equipment = list;
            });
        },
        validate(answers) {
            if (!answers.location) return 'Выберите место тренировок';
            if (!Array.isArray(answers.available_equipment) || !answers.available_equipment.length) {
                return 'Выберите хотя бы один вариант инвентаря';
            }
            return null;
        },
    },
    {
        id: 'schedule',
        title: 'График',
        subtitle: 'Сколько времени готовы уделять тренировкам?',
        body(answers) {
            ensureValidFormat(answers);
            const formats = getFormatOptions(answers);
            const noviceWarning = Number(answers.days_per_week) >= 5
                && ['novice', 'returning'].includes(answers.experience);
            return `
                <div class="qf-question">
                    <div class="qf-field-label">Тренировок в неделю</div>
                    ${F.stepperRow('days_per_week', DAYS_OPTIONS, answers.days_per_week, { label: '' })}
                </div>
                <div class="qf-question">
                    <div class="qf-field-label">Сколько времени на тренировку</div>
                    ${F.stepperRow('duration_minutes', DURATION_OPTIONS, answers.duration_minutes, { label: '', unit: ' мин' })}
                </div>
                <div class="qf-question">
                    <div class="qf-field-label">Как тренироваться</div>
                    ${F.choiceCards('split_preference', formats, answers.split_preference)}
                </div>
                ${noviceWarning ? `
                    <div class="qf-note qf-note--warn">
                        Рекомендуем 3 дня, но можно продолжить: план подстроится под выбранный график.
                    </div>
                ` : ''}
            `;
        },
        bind(root, answers, ctx, api) {
            bindStepper(root, 'days_per_week', answers, api, {
                after: () => ensureValidFormat(answers),
            });
            bindStepper(root, 'duration_minutes', answers, api);
            bindChoice(root, 'split_preference', answers, api);
        },
        validate(answers) {
            if (!(Number(answers.days_per_week) >= 1 && Number(answers.days_per_week) <= 6)) {
                return 'Выберите от 1 до 6 тренировок в неделю';
            }
            if (!Number(answers.duration_minutes)) return 'Выберите длительность тренировки';
            const values = getFormatOptions(answers).map((item) => item.value);
            if (!values.includes(answers.split_preference)) return 'Выберите формат тренировок';
            return null;
        },
    },
    {
        id: 'health',
        title: 'Здоровье и ограничения',
        subtitle: 'Есть ли травмы или ограничения, которые нужно учесть?',
        body(answers) {
            ensureNoneTag(answers);
            const tags = answers.limitations.tags;
            const hasLimits = tags.some((tag) => tag !== 'none');
            return `
                <div class="qf-question">
                    ${F.chipMulti('limitations', LIMITATION_OPTIONS, tags, { exclusiveValue: 'none' })}
                </div>
                ${hasLimits ? `
                    <div class="qf-note qf-note--warn">
                        Это не медицинская рекомендация. Мы аккуратно исключим часть упражнений;
                        при боли или заболеваниях обратитесь к врачу. Упражнение всегда можно убрать в редакторе.
                    </div>
                    ${F.textField('limitations_note', answers.limitations.note || '', {
                        label: 'Комментарий (необязательно)',
                        placeholder: 'Например: после старой травмы колена',
                        maxLength: 200,
                        multiline: true,
                    })}
                ` : ''}
            `;
        },
        bind(root, answers, ctx, api) {
            bindChips(root, 'limitations', answers, api, (value) => {
                ensureNoneTag(answers);
                const current = [...answers.limitations.tags];
                if (value === 'none') {
                    answers.limitations.tags = ['none'];
                    answers.limitations.note = '';
                    return;
                }
                const withoutNone = current.filter((tag) => tag !== 'none');
                if (withoutNone.includes(value)) {
                    const next = withoutNone.filter((tag) => tag !== value);
                    answers.limitations.tags = next.length ? next : ['none'];
                } else {
                    answers.limitations.tags = [...withoutNone, value];
                }
            });
            bindTextFields(root, answers, api);
        },
        validate(answers) {
            ensureNoneTag(answers);
            return null;
        },
    },
    {
        id: 'preferences',
        title: 'Упражнения и акценты',
        subtitle: 'Можно пропустить — ИИ подберёт упражнения сам.',
        optional: true,
        body(answers, ctx) {
            ensureFocus(answers);
            const catalogById = ctx?.catalogById || new Map();
            const nameFor = (id) => catalogById.get(Number(id))?.name || `Упражнение #${id}`;
            const preferred = answers.preferred_exercise_ids || [];
            const excluded = answers.excluded_exercise_ids || [];
            const focus = answers.focus_muscles?.length ? answers.focus_muscles : ['none'];
            const showCardio = showCardioField(answers);
            return `
                <div class="qf-question">
                    <div class="qf-field-label">Хочу видеть в плане</div>
                    <div class="qf-picked-chips">
                        ${preferred.map((id) => `
                            <span class="qf-picked-chip">
                                ${escapeText(nameFor(id))}
                                <button type="button" data-qf-remove-catalog="preferred" data-id="${Number(id)}" aria-label="Убрать">×</button>
                            </span>
                        `).join('')}
                    </div>
                    <button type="button" class="qf-outline-btn" data-qf-catalog="preferred">Выбрать упражнения</button>
                </div>
                <div class="qf-question">
                    <div class="qf-field-label">Не включать</div>
                    <div class="qf-picked-chips">
                        ${excluded.map((id) => `
                            <span class="qf-picked-chip qf-picked-chip--muted">
                                ${escapeText(nameFor(id))}
                                <button type="button" data-qf-remove-catalog="excluded" data-id="${Number(id)}" aria-label="Убрать">×</button>
                            </span>
                        `).join('')}
                    </div>
                    <button type="button" class="qf-outline-btn" data-qf-catalog="excluded">Выбрать упражнения</button>
                </div>
                <div class="qf-question">
                    <div class="qf-field-label">Акцент (до двух)</div>
                    ${F.chipMulti('focus_muscles', FOCUS_OPTIONS, focus, { exclusiveValue: 'none', max: 2 })}
                </div>
                ${showCardio ? `
                    <div class="qf-question">
                        <div class="qf-field-label">Кардио в плане</div>
                        ${F.choiceCards('cardio_preference', CARDIO_OPTIONS, answers.cardio_preference, { columns: 2, compact: true })}
                    </div>
                ` : ''}
                <div class="qf-question">
                    ${F.textField('notes', answers.notes || '', {
                        label: 'Пожелания',
                        placeholder: 'Например: без бега, мало времени на разминку',
                        maxLength: 250,
                        multiline: true,
                    })}
                </div>
            `;
        },
        bind(root, answers, ctx, api) {
            ensureFocus(answers);
            root.querySelectorAll('[data-qf-catalog]').forEach((btn) => {
                btn.addEventListener('click', () => api.openCatalog(btn.dataset.qfCatalog));
            });
            root.querySelectorAll('[data-qf-remove-catalog]').forEach((btn) => {
                btn.addEventListener('click', () => {
                    const mode = btn.dataset.qfRemoveCatalog;
                    const id = Number(btn.dataset.id);
                    if (mode === 'preferred') {
                        answers.preferred_exercise_ids = (answers.preferred_exercise_ids || []).filter((item) => Number(item) !== id);
                    } else {
                        answers.excluded_exercise_ids = (answers.excluded_exercise_ids || []).filter((item) => Number(item) !== id);
                    }
                    api.update();
                    api.rerender();
                });
            });
            bindChips(root, 'focus_muscles', answers, api, (value) => {
                ensureFocus(answers);
                const current = (answers.focus_muscles || []).filter((item) => item !== 'none');
                if (value === 'none') {
                    answers.focus_muscles = ['none'];
                    return;
                }
                if (current.includes(value)) {
                    const next = current.filter((item) => item !== value);
                    answers.focus_muscles = next.length ? next : ['none'];
                } else {
                    if (current.length >= 2) {
                        api.setError('Можно выбрать не больше двух акцентов');
                        return;
                    }
                    answers.focus_muscles = [...current, value];
                }
            });
            bindChoice(root, 'cardio_preference', answers, api);
            bindTextFields(root, answers, api);
        },
        validate() {
            return null;
        },
    },
    {
        id: 'review',
        title: 'Проверьте план',
        subtitle: 'Всё можно изменить перед созданием.',
        secondary: { label: 'Собрать вручную' },
        body(answers, ctx) {
            const summary = formatAnswersSummary(answers, ctx);
            const profile = ctx?.profile || {};
            const history = ctx?.history || {};
            const limitInfo = formatLimit(ctx?.limit);
            const profileParts = [];
            if (profile.gender) profileParts.push(profile.gender === 'female' ? 'Женщина' : 'Мужчина');
            if (profile.age) profileParts.push(`${profile.age} лет`);
            if (profile.height_cm) profileParts.push(`${Math.round(profile.height_cm)} см`);
            if (profile.weight_kg) profileParts.push(`${Number(profile.weight_kg).toFixed(1)} кг`);
            if (profile.summary) profileParts.push(profile.summary);
            const profileText = profile.summary
                || (profileParts.length ? profileParts.join(', ') : 'Пока не указано в профиле — можно заполнить позже');
            const frequent = (history.frequent_exercises || [])
                .map((item) => item.name)
                .filter(Boolean)
                .slice(0, 4);
            const historyLines = [];
            if (history.total_workouts) {
                const bits = [`${history.total_workouts} тренировок`];
                if (history.sessions_per_week) bits.push(`обычно ${history.sessions_per_week} в неделю`);
                if (history.avg_duration_minutes) bits.push(`средняя длительность ${history.avg_duration_minutes} мин`);
                historyLines.push(bits.join(', '));
            }
            if (frequent.length) historyLines.push(`Чаще всего: ${frequent.join(', ')}`);
            const offline = ctx?.online === false;
            return `
                <div class="qf-review-card">
                    ${F.reviewRow('Цель · Опыт', summary.goal, 'goal')}
                    ${F.reviewRow('Место · Инвентарь', summary.equipment, 'equipment')}
                    ${F.reviewRow('График', summary.schedule, 'schedule')}
                    ${F.reviewRow('Ограничения', summary.limitations, 'health')}
                    ${F.reviewRow('Пожелания', summary.preferences, 'preferences')}
                </div>

                <div class="qf-review-block">
                    <div class="qf-review-block__head">
                        <span class="qf-field-label">Используем из профиля</span>
                        <button type="button" class="qf-link" data-qf-open-profile>Профиль</button>
                    </div>
                    <p class="qf-review-text">${escapeText(profileText)}</p>
                </div>

                ${historyLines.length ? `
                    <div class="qf-review-block">
                        <div class="qf-field-label">Учтём из истории</div>
                        <p class="qf-review-text">${escapeText(historyLines.join('. '))}</p>
                    </div>
                ` : ''}

                <div class="qf-review-limit ${limitInfo.disabled || offline ? 'is-disabled' : ''}">
                    ${offline
                        ? 'Нужен интернет, чтобы создать план с ИИ. Ответы сохранены; доступен ручной способ.'
                        : `${escapeText(limitInfo.text)}. Ручной конструктор и пресеты плана без ограничений.`}
                </div>
                <p class="qf-hint">План — это совет, а не медицинская рекомендация. При боли или заболеваниях обратитесь к врачу.</p>
            `;
        },
        bind(root, answers, ctx, api) {
            root.querySelector('[data-qf-open-profile]')?.addEventListener('click', () => {
                api.close();
                ctx?.app?.showPage?.('profile');
            });
        },
        nextLabel: 'Создать план тренировок',
        nextDisabled(answers, ctx) {
            if (ctx?.online === false) return true;
            const limitInfo = formatLimit(ctx?.limit);
            return Boolean(limitInfo.disabled || ctx?.limit?.allowed === false);
        },
        validate(answers, ctx) {
            if (ctx?.online === false) return 'Нужен интернет. Ответы сохранены — доступен ручной способ.';
            const limitInfo = formatLimit(ctx?.limit);
            if (limitInfo.disabled || ctx?.limit?.allowed === false) {
                return limitInfo.text || 'Лимит ИИ-плана исчерпан';
            }
            return null;
        },
    },
];

function escapeText(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

export function buildProgramSteps() {
    return PROGRAM_STEPS;
}
