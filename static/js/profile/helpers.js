/**
 * Shared profile constants and pure render helpers: the account card, the
 * theme switcher, the settings card, the usage/quota rows, the plan cards, the
 * persona card, the anthropometrics block and the feedback modal markup.
 *
 * Kept free of `this` so every profile domain module can import what it needs
 * without creating a cycle.
 */
import { escapeHtml } from '../components.js';
import { Theme } from '../theme.js';
import { Utils } from '../utils.js';

export const THEME_OPTION_BASE = 'profile-segmented__btn';
export const THEME_OPTION_ACTIVE = 'is-active';
export const THEME_OPTION_IDLE = '';

export const THEME_OPTIONS = [
    {
        mode: 'light',
        label: 'Светлая',
        icon: `<svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 3v1m0 16v1m9-9h-1M4 12H3m15.36 6.36l-.7-.7M6.34 6.34l-.7-.7m12.72 0l-.7.7M6.34 17.66l-.7.7M16 12a4 4 0 11-8 0 4 4 0 018 0z"/></svg>`,
    },
    {
        mode: 'dark',
        label: 'Тёмная',
        icon: `<svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M20.354 15.354A9 9 0 018.646 3.646 9.003 9.003 0 0012 21a9.003 9.003 0 008.354-5.646z"/></svg>`,
    },
    {
        mode: 'system',
        label: 'Системная',
        icon: `<svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9.75 17L9 20l-1 1h8l-1-1-.75-3M3 13h18M5 17h14a2 2 0 002-2V5a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z"/></svg>`,
    },
];

export function renderThemeSwitcher() {
    const current = Theme.getMode();
    const options = THEME_OPTIONS.map(({ mode, label, icon }) => {
        const isActive = mode === current;
        const cls = THEME_OPTION_BASE + ' ' + (isActive ? THEME_OPTION_ACTIVE : THEME_OPTION_IDLE);
        return `
            <button type="button" data-action="set-theme" data-theme="${mode}" aria-pressed="${isActive}" class="${cls}">
                <span class="profile-segmented__icon" aria-hidden="true">${icon.replace('class="w-4 h-4"', 'class="profile-segmented__svg"')}</span>
                <span class="truncate">${label}</span>
            </button>
        `;
    }).join('');

    return `
        <div class="profile-theme">
            <div class="profile-theme__head">
                <span class="profile-section-label">Оформление</span>
                <span class="profile-theme__hint">Тема приложения</span>
            </div>
            <div class="profile-segmented profile-segmented--theme" role="group" aria-label="Тема приложения">
                ${options}
            </div>
        </div>
    `;
}

/* ---------- Profile identity and settings ---------- */

function profileInitials(name, email) {
    const source = (name || '').trim();
    if (source) {
        const parts = source.split(/\s+/).filter(Boolean);
        return (parts[0].charAt(0) + (parts[1]?.charAt(0) || '')).toUpperCase();
    }
    return (email || '?').trim().charAt(0).toUpperCase();
}

function formatRegistrationDate(value) {
    if (!value) return null;
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return null;
    return date.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' });
}

/* Shared section heading: an icon tile, title + subtitle and an optional
   trailing action/badge. Keeps every profile card on the same rhythm. */
function renderCardHead({ icon, iconClass = '', title, titleId = '', subtitle = '', action = '', subtitleClass = '' }) {
    return `
        <div class="profile-card-head">
            <span class="profile-icon ${iconClass}" aria-hidden="true">${icon}</span>
            <div class="profile-card-head__text">
                <h3${titleId ? ` id="${titleId}"` : ''} class="profile-card-title">${title}</h3>
                ${subtitle ? `<p class="profile-card-sub ${subtitleClass}">${subtitle}</p>` : ''}
            </div>
            ${action}
        </div>
    `;
}

/**
 * The account card opens the page: who is signed in, their plan and role,
 * and when they joined.
 */
export function renderAccountCard(user) {
    const name = (user.full_name || '').trim();
    const displayName = name || 'Без имени';
    const initials = profileInitials(name, user.email);
    const registered = formatRegistrationDate(user.created_at);
    const planBadge = user.is_premium
        ? '<span class="profile-badge profile-badge--pro">PRO</span>'
        : '<span class="profile-badge profile-badge--free">Free</span>';
    const adminBadge = user.is_admin
        ? '<span class="profile-badge profile-badge--admin">Администратор</span>'
        : '';

    return `
        <section class="glass profile-card profile-hero" aria-label="Аккаунт">
            <div class="profile-hero__row">
                <div class="profile-avatar" aria-hidden="true">${escapeHtml(initials)}</div>
                <div class="min-w-0 flex-1">
                    <h3 class="profile-hero__name">${escapeHtml(displayName)}</h3>
                    <p class="profile-hero__email">${escapeHtml(user.email)}</p>
                    <div class="profile-hero__badges">
                        ${planBadge}
                        ${adminBadge}
                    </div>
                </div>
            </div>
            ${registered ? `
            <div class="profile-hero__foot">
                <svg fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" d="M8 3v3m8-3v3M4 8h16M5 5h14a1 1 0 011 1v13a1 1 0 01-1 1H5a1 1 0 01-1-1V6a1 1 0 011-1z"/></svg>
                <span>В MyLofi с ${registered}</span>
            </div>
            ` : ''}
        </section>
    `;
}

/**
 * Appearance, security and support live together at the bottom of the page:
 * they are set once and used rarely, so they must not push the useful data out
 * of the first screen.
 */
export function renderSettingsCard() {
    const chevron = `<svg class="profile-setting-row__chevron" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 5l7 7-7 7"/></svg>`;
    return `
        <section class="glass profile-card profile-card--settings" aria-labelledby="profile-settings-title">
            ${renderCardHead({
                icon: `<svg fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z"/><path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z"/></svg>`,
                iconClass: 'profile-icon--muted',
                title: 'Настройки',
                titleId: 'profile-settings-title',
                subtitle: 'Оформление, вход и поддержка',
            })}

            ${renderThemeSwitcher()}

            <div class="profile-settings-list">
                <button type="button" data-action="change-password" class="profile-setting-row">
                    <span class="profile-setting-row__icon" aria-hidden="true">
                        <svg fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z"/></svg>
                    </span>
                    <span class="profile-setting-row__label">Сменить пароль</span>
                    ${chevron}
                </button>
                <button type="button" data-action="open-feedback-modal" data-category="question" class="profile-setting-row">
                    <span class="profile-setting-row__icon profile-setting-row__icon--muted" aria-hidden="true">
                        <svg fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z"/></svg>
                    </span>
                    <span class="profile-setting-row__label">Обратная связь и поддержка</span>
                    ${chevron}
                </button>
            </div>
        </section>
    `;
}

export const USAGE_LABELS = {
    meal_ai: 'Распознавание блюд по фото',
    workout_ai: 'ИИ-анализ тренировки',
    nutrition_ai: 'ИИ-анализ питания',
    program_ai: 'ИИ-план тренировок',
    combined_ai: 'Комбинированный ИИ-анализ',
};

// Quota-backed limits get a progress bar. The rest are weekly cooldowns or
// PRO-only gates, so they read better as a short note than as a near-empty bar.
export const QUOTA_CODES = ['meal_ai'];
export const GATE_CODES = ['workout_ai', 'nutrition_ai', 'program_ai', 'combined_ai'];

export const GENDER_LABELS = {
    male: 'Мужской',
    female: 'Женский',
};

export const ACTIVITY_LABELS = {
    sedentary: 'Минимальная',
    light: 'Низкая',
    moderate: 'Средняя',
    active: 'Высокая',
    athlete: 'Очень высокая',
};

export const GOAL_LABELS = {
    lose: 'Снизить вес',
    maintain: 'Поддерживать',
    gain: 'Набрать вес',
};

/* AI personas. The same key drives both voices - the coach's workout analysis
   and the nutritionist's verdicts - so the card sets one character for the pair
   rather than a nutrition-only tone. The hint is what the user scans before
   picking; the sample is a short line in that voice, shown under the grid so the
   choice can be heard before it is saved. */
export const AI_PERSONAS = [
    {
        value: 'kind',
        label: 'Добрый',
        hint: 'Поддерживает, мягко подсказывает',
        sample: 'Белок на месте, это уже половина дела. Добавь к следующему приёму овощи — и день сложится ровнее.',
        tones: { kindness: 90, directness: 45, humor: 25, sarcasm: 5 },
    },
    {
        value: 'strict',
        label: 'Строгий',
        hint: 'Коротко, по делу, без уступок',
        sample: 'Белка хватает. Овощей нет — добавь салат к следующему приёму, без соусов.',
        tones: { kindness: 20, directness: 90, humor: 5, sarcasm: 10 },
    },
    {
        value: 'sarcastic',
        label: 'Саркастичный',
        hint: 'Подшучивает над блюдом, не над вами',
        sample: 'Белок есть, овощей нет. Салат не кусается — попробуй.',
        tones: { kindness: 55, directness: 60, humor: 60, sarcasm: 70 },
    },
    {
        value: 'jarvis',
        label: 'J.A.R.V.I.S.',
        hint: 'Вежливый дворецкий, отчёт по делу',
        sample: 'Белок в норме. Клетчатки недостаточно — рекомендую овощи к следующему приёму.',
        tones: { kindness: 45, directness: 75, humor: 35, sarcasm: 40 },
    },
    {
        value: 'mentor',
        label: 'Наставник',
        hint: 'Объясняет причины и принципы',
        sample: 'Белок в норме. Овощи нужны ради клетчатки: она сглаживает скачок сахара после еды.',
        tones: { kindness: 80, directness: 60, humor: 20, sarcasm: 0 },
    },
    {
        value: 'motivator',
        label: 'Мотиватор',
        hint: 'Заряжает и держит в тонусе',
        sample: 'Белок закрыт — отлично! Добавь овощи, и сегодняшний день будет сильнее вчерашнего.',
        tones: { kindness: 80, directness: 65, humor: 45, sarcasm: 5 },
    },
    {
        value: 'scientist',
        label: 'Аналитик',
        hint: 'Нейтрально, по механизмам',
        sample: 'Белка достаточно. Клетчатки мало: это ускоряет рост глюкозы. Добавьте овощи.',
        tones: { kindness: 35, directness: 80, humor: 0, sarcasm: 0 },
    },
    {
        value: 'custom',
        label: 'Свой',
        hint: 'Опишите стиль общения сами',
        sample: 'Опишите стиль в поле «Свой стиль» — без текста ИИ ответит нейтрально.',
        tones: { kindness: 60, directness: 60, humor: 30, sarcasm: 10 },
    },
];

/* Four independent tone scales. Keys match the API columns (ai_tone_*) and the
   Python table in app/prompts/text.py; the bands mirror the descriptors the
   prompt uses, so the slider caption and the model instruction always agree. */
export const AI_TONE_SCALES = [
    {
        key: 'kindness',
        field: 'ai_tone_kindness',
        label: 'Доброта',
        bands: [
            { max: 25, label: 'Сухо и холодно, без сюсюканья' },
            { max: 50, label: 'Сдержанно-доброжелательно' },
            { max: 75, label: 'Тепло и поддерживающе' },
            { max: 100, label: 'Мягко, бережно и с терпением' },
        ],
    },
    {
        key: 'directness',
        field: 'ai_tone_directness',
        label: 'Прямота',
        bands: [
            { max: 25, label: 'Юлит, смягчает, говорит намёками' },
            { max: 50, label: 'Говорит по делу, но аккуратно' },
            { max: 75, label: 'Называет вещи прямо, без обиняков' },
            { max: 100, label: 'Режет правду-матку, но не по отношению к человеку' },
        ],
    },
    {
        key: 'humor',
        field: 'ai_tone_humor',
        label: 'Юмор',
        bands: [
            { max: 25, label: 'Не шутит, только серьёзный тон' },
            { max: 50, label: 'Редкие уместные шутки' },
            { max: 75, label: 'Регулярный лёгкий юмор' },
            { max: 100, label: 'Тонкий, сухой, интеллектуальный английский юмор' },
        ],
    },
    {
        key: 'sarcasm',
        field: 'ai_tone_sarcasm',
        label: 'Сарказм',
        bands: [
            { max: 25, label: 'Без сарказма и подколов' },
            { max: 50, label: 'Лёгкая добродушная ирония' },
            { max: 75, label: 'Заметный сарказм без оскорблений личности' },
            { max: 100, label: 'Острый дружеский стёб, красная линия — оскорбление личности' },
        ],
    },
];

export const AI_TONE_DEFAULTS_FALLBACK = { kindness: 60, directness: 60, humor: 30, sarcasm: 10 };

export function getPersonaMeta(persona) {
    return AI_PERSONAS.find((option) => option.value === persona) || AI_PERSONAS[0];
}

export function getToneDefaults(persona) {
    const meta = getPersonaMeta(persona);
    return { ...AI_TONE_DEFAULTS_FALLBACK, ...(meta.tones || {}) };
}

export function clampToneLevel(value, fallback = 50) {
    const number = Number(value);
    if (!Number.isFinite(number)) return fallback;
    return Math.max(0, Math.min(100, Math.round(number)));
}

export function toneBand(scaleKey, value) {
    const scale = AI_TONE_SCALES.find((item) => item.key === scaleKey);
    if (!scale) return { label: '' };
    const level = clampToneLevel(value, 50);
    return scale.bands.find((band) => level <= band.max) || scale.bands[scale.bands.length - 1];
}

/* Resolve the stored profile into the values the card starts with. NULL means
   "use the persona preset"; legacy ai_humor_enabled=false pins humour and
   sarcasm to zero, exactly like the backend prompt does. "tuned" is derived
   from the actual values, so returning a slider to the preset value clears it. */
export function resolveToneState(user, persona) {
    const defaults = getToneDefaults(persona);
    const forcedOff = user?.ai_humor_enabled === false;
    const tones = {};
    AI_TONE_SCALES.forEach(({ key, field }) => {
        const raw = user?.[field];
        if (raw !== null && raw !== undefined && raw !== '' && Number.isFinite(Number(raw))) {
            tones[key] = clampToneLevel(raw, defaults[key]);
        } else {
            tones[key] = defaults[key];
        }
    });
    if (forcedOff) {
        tones.humor = 0;
        tones.sarcasm = 0;
    }
    if (tones.humor === 0) tones.sarcasm = 0;
    const tuned = AI_TONE_SCALES.some(({ key }) => tones[key] !== defaults[key]);
    return { tones, tuned };
}

/* The preview line for a persona: its label plus a sample reply, and a meta
   line that always spells out the active preset, tone state, address and length.
   Pure, so the first render and every change build the exact same text. */
export function personaPreview(persona, options = {}) {
    const meta = getPersonaMeta(persona);
    const isCustom = meta.value === 'custom';
    const tones = { ...getToneDefaults(meta.value), ...(options.tones || {}) };
    if (tones.humor === 0) tones.sarcasm = 0;
    const tuned = !!options.tuned;
    const address = AI_ADDRESS_STYLES.find((item) => item.value === options.address)?.label || 'Авто';
    const length = AI_RESPONSE_LENGTHS.find((item) => item.value === options.length)?.label || 'Обычно';
    const customText = String(options.customText || '').trim();
    const previewText = isCustom && customText
        ? `Ваш стиль: «${customText.length > 120 ? `${customText.slice(0, 120)}…` : customText}»`
        : (isCustom ? meta.sample : `«${meta.sample}»`);
    const metaParts = [
        meta.label,
        tuned ? 'настроен' : '',
        address,
        length,
    ].filter(Boolean);
    return {
        label: isCustom ? 'Как это работает' : `Пример реплики · ${meta.label}`,
        text: previewText,
        meta: metaParts.join(' · '),
    };
}

/* Manner filters refine any persona instead of adding another one. Keys are
   stored on the user and read by every prompt; "auto"/"normal" and the default
   humour state are what an untouched profile keeps, so existing users see no
   change until they pick something. */
export const AI_ADDRESS_STYLES = [
    { value: 'auto', label: 'Авто', hint: 'Обращение — как у выбранного характера' },
    { value: 'ty', label: 'На «ты»', hint: 'Просто, без формальностей' },
    { value: 'vy', label: 'На «вы»', hint: 'Вежливо, на дистанции' },
    { value: 'name', label: 'По имени', hint: 'ИИ будет называть вас по имени из профиля' },
];

export const AI_RESPONSE_LENGTHS = [
    { value: 'short', label: 'Коротко', hint: 'Только суть и одно действие' },
    { value: 'normal', label: 'Обычно', hint: 'Как в примере реплики' },
    { value: 'detailed', label: 'Подробно', hint: 'С коротким пояснением причины' },
];

function mannerOptions(options, current, action) {
    return options.map(({ value, label }) => {
        const active = value === current;
        return `
            <button type="button" data-action="${action}" data-value="${value}" aria-pressed="${active}"
                    class="profile-manner-option">${label}</button>
        `;
    }).join('');
}

function mannerHint(options, current) {
    return options.find((option) => option.value === current)?.hint || '';
}

function renderToneRows(tones) {
    return AI_TONE_SCALES.map(({ key, label }) => {
        const value = tones[key];
        const band = toneBand(key, value);
        const aria = `${label}: ${value} из 100. ${band.label}`;
        const locked = key === 'sarcasm' && tones.humor === 0;
        return `
            <div class="profile-tone-row${locked ? ' is-locked' : ''}" data-tone-row="${key}">
                <div class="profile-tone-head">
                    <div class="profile-tone-title">
                        <label class="profile-tone-label" for="tone-${key}">${escapeHtml(label)}</label>
                        <span id="tone-${key}-desc" class="profile-tone-desc">${escapeHtml(band.label)}</span>
                    </div>
                    <span class="profile-tone-level">
                        <output id="tone-${key}-value" for="tone-${key}" class="profile-tone-value">${value}</output>
                    </span>
                </div>
                <input type="range" id="tone-${key}" data-tone="${key}" min="0" max="100" step="1" value="${value}"
                       aria-valuetext="${escapeHtml(aria)}" class="profile-tone-range"${locked ? ' disabled aria-disabled="true"' : ''}>
                ${key === 'sarcasm' ? `<p id="tone-${key}-locked" class="profile-tone-locked${locked ? '' : ' hidden'}">Недоступно при нулевом юморе</p>` : ''}
            </div>
        `;
    }).join('');
}

function renderPersonaManner(address, length) {
    return `
        <div class="profile-persona-manner">
            <div class="profile-manner-group">
                <span class="profile-section-label">Обращение</span>
                <div class="profile-manner-track profile-manner-track--grid" role="group" aria-label="Обращение ИИ">
                    ${mannerOptions(AI_ADDRESS_STYLES, address, 'set-ai-address')}
                </div>
                <p id="persona-address-hint" class="profile-manner-hint">${mannerHint(AI_ADDRESS_STYLES, address)}</p>
            </div>
            <div class="profile-manner-group">
                <span class="profile-section-label">Длина ответа</span>
                <div class="profile-manner-track" role="group" aria-label="Длина ответа ИИ">
                    ${mannerOptions(AI_RESPONSE_LENGTHS, length, 'set-ai-length')}
                </div>
                <p id="persona-length-hint" class="profile-manner-hint">${mannerHint(AI_RESPONSE_LENGTHS, length)}</p>
            </div>
        </div>
    `;
}

export const FEEDBACK_CATEGORIES = [
    { value: 'pro_request', label: 'Получить PRO / Запрос на PRO', emoji: '⭐' },
    { value: 'bug', label: 'Ошибка / Баг', emoji: '🐛' },
    { value: 'question', label: 'Вопрос / Предложение', emoji: '❓' },
];

export const FEEDBACK_CATEGORY_BASE = 'flex items-center gap-2 px-3 py-2 rounded-xl border text-left transition-all min-w-0';
export const FEEDBACK_CATEGORY_ACTIVE = 'bg-lime-500/10 border-lime-500/50 text-surface-900 dark:text-zinc-100 shadow-[0_0_0_1px_rgba(132,204,22,0.35)]';
export const FEEDBACK_CATEGORY_IDLE = 'bg-surface-100/70 dark:bg-white/5 border-surface-200 dark:border-white/10 text-surface-600 dark:text-zinc-300 hover:border-lime-500/40';

export const MAX_FEEDBACK_IMAGES = 3;
export const MAX_FEEDBACK_IMAGE_SIZE = 10 * 1024 * 1024; // 10MB

/* Textarea cap, mirrored by max_length on the API and by the prompt builder's
   bound: the field's own maxlength is what stops the counter and the server from
   ever disagreeing about how much wording is allowed. */
export const PERSONA_TEXT_MAX = 1000;

function resolveStyleCardState(user) {
    const current = AI_PERSONAS.some((p) => p.value === user.ai_persona) ? user.ai_persona : 'kind';
    const isCustom = current === 'custom';
    const text = user.ai_persona_custom_text || '';
    const address = AI_ADDRESS_STYLES.some((o) => o.value === user.ai_address_style)
        ? user.ai_address_style
        : 'auto';
    const length = AI_RESPONSE_LENGTHS.some((o) => o.value === user.ai_response_length)
        ? user.ai_response_length
        : 'normal';
    const initialTone = resolveToneState(user, current);
    const preview = personaPreview(current, {
        tones: initialTone.tones,
        tuned: initialTone.tuned,
        address,
        length,
        customText: isCustom ? text : '',
    });
    const initialState = {
        persona: current,
        address,
        length,
        tuned: initialTone.tuned,
        tones: initialTone.tones,
        customText: isCustom ? text : '',
    };
    return { current, isCustom, text, address, length, initialTone, preview, initialState };
}

export function renderPersonaCard(user) {
    const { current, address, length, initialTone } = resolveStyleCardState(user);
    const meta = getPersonaMeta(current);
    const addressLabel = AI_ADDRESS_STYLES.find((item) => item.value === address)?.label || 'Авто';
    const lengthLabel = AI_RESPONSE_LENGTHS.find((item) => item.value === length)?.label || 'Обычно';
    const toneMeters = AI_TONE_SCALES.map(({ key, label }) => {
        const value = initialTone.tones[key];
        const band = toneBand(key, value);
        const width = Math.max(0, Math.min(100, value));
        return `
            <div class="profile-tone-meter" role="meter" aria-label="${escapeHtml(label)}"
                 aria-valuemin="0" aria-valuemax="100" aria-valuenow="${value}"
                 aria-valuetext="${escapeHtml(band.label)}" title="${escapeHtml(band.label)}">
                <div class="profile-tone-meter__top">
                    <span class="profile-tone-meter__label">${escapeHtml(label)}</span>
                    <span class="profile-tone-meter__value">${value}</span>
                </div>
                <div class="profile-tone-meter__track" aria-hidden="true">
                    <span class="profile-tone-meter__fill" style="width: ${width}%"></span>
                </div>
            </div>
        `;
    }).join('');

    return `
        <section id="ai-style-summary" class="glass profile-card profile-card--style"
                 aria-labelledby="profile-persona-title">
            ${renderCardHead({
                icon: `<svg fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" d="M12 3l1.8 4.4L18 9l-4.2 1.6L12 15l-1.8-4.4L6 9l4.2-1.6L12 3z"/><path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" d="M18.5 15.5l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8.8-2z"/></svg>`,
                title: 'Стиль ИИ',
                titleId: 'profile-persona-title',
                subtitle: 'Характер, тон и манера ответов',
                action: `<button type="button" data-action="open-ai-style-modal" class="profile-action-btn">Настроить</button>`,
            })}
            <div class="profile-style-summary">
                <div class="profile-style-summary__head">
                    <span class="profile-style-summary__persona">${escapeHtml(meta.label)}</span>
                    <span class="profile-tuned-badge ${initialTone.tuned ? '' : 'hidden'}">настроен</span>
                    <span class="profile-style-summary__pills">
                        <span>${escapeHtml(addressLabel)}</span>
                        <span>${escapeHtml(lengthLabel)}</span>
                    </span>
                </div>
                <div class="profile-style-tones">${toneMeters}</div>
            </div>
        </section>
    `;
}

export function renderStyleModal(user) {
    const { current, isCustom, text, address, length, initialTone, preview, initialState } =
        resolveStyleCardState(user);
    const meta = getPersonaMeta(current);

    const options = AI_PERSONAS.map(({ value, label, hint }) => {
        const active = value === current;
        return `
            <button type="button" data-action="set-ai-persona" data-value="${value}" aria-pressed="${active}"
                    title="${escapeHtml(hint)}" class="profile-persona-option">
                <span class="profile-persona-option__label">${escapeHtml(label)}</span>
            </button>
        `;
    }).join('');

    return `
        <div class="style-modal fixed inset-0 z-[70] flex items-end sm:items-center justify-center sm:p-4"
             role="dialog" aria-modal="true" aria-labelledby="style-modal-title">
            <div class="style-modal__backdrop absolute inset-0 bg-black/45 dark:bg-black/65"
                 data-action="close-ai-style-modal"></div>
            <div class="style-modal__panel relative w-full sm:max-w-4xl max-h-[92dvh] sm:max-h-[88dvh]
                        bg-white text-zinc-900 dark:bg-zinc-900 dark:text-zinc-100 rounded-t-2xl sm:rounded-2xl
                        border-t sm:border border-zinc-200 dark:border-white/10 flex flex-col overflow-hidden"
                 role="document">
                <div class="style-modal__handle" aria-hidden="true"></div>
                <div class="style-modal__header">
                    <div class="min-w-0">
                        <h3 id="style-modal-title" class="text-base font-bold leading-tight">Стиль ИИ</h3>
                        <p class="text-[11px] leading-snug text-zinc-500 dark:text-zinc-400 mt-0.5">
                            Характер и манера ИИ. На расчёты и цифры не влияет.
                        </p>
                    </div>
                    <button type="button" data-action="close-ai-style-modal" aria-label="Закрыть"
                            class="style-modal__close">
                        <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 6l12 12M18 6L6 18"/></svg>
                    </button>
                </div>
                <div class="style-modal__body">
                    <div id="ai-style-card" data-initial-style="${escapeHtml(JSON.stringify(initialState))}">
                        <div class="style-modal__layout">
                            <aside class="style-modal__aside">
                                <div class="profile-persona-preview" aria-live="polite">
                                    <div id="persona-preview-label" class="profile-persona-preview__label">${escapeHtml(preview.label)}</div>
                                    <p id="persona-preview-text" class="profile-persona-preview__text">${escapeHtml(preview.text)}</p>
                                    <p id="persona-preview-meta" class="profile-persona-preview__meta">${escapeHtml(preview.meta)}</p>
                                </div>
                            </aside>
                            <div class="style-modal__main">
                                <div class="profile-persona-grid" role="group" aria-label="Характер ИИ-тренера и нутрициолога">
                                    ${options}
                                </div>
                                <div class="profile-tone-summary">
                                    <span id="persona-selected-name" class="profile-tone-summary__name">${escapeHtml(meta.label)}</span>
                                    <span id="persona-selected-hint" class="profile-tone-summary__hint">${escapeHtml(meta.hint)}</span>
                                    <span id="persona-tuned-badge" class="profile-tuned-badge ${initialTone.tuned ? '' : 'hidden'}">настроен</span>
                                    <button type="button" id="persona-reset-tone" data-action="reset-ai-tone"
                                            class="profile-reset-tone ${initialTone.tuned ? '' : 'hidden'}">Сбросить тон</button>
                                    <span id="persona-tone-reset-note" class="profile-tone-reset-note hidden" role="status">Тон сброшен к значениям пресета</span>
                                </div>
                                <div class="profile-tone-section">
                                    <span class="profile-section-label">Тон</span>
                                    <div class="profile-tone-list">
                                        ${renderToneRows(initialTone.tones)}
                                    </div>
                                </div>
                                <div id="persona-custom-field" class="profile-persona-custom ${isCustom ? '' : 'hidden'}">
                                    <label for="persona-custom-text" class="profile-section-label block mb-1.5">Свой стиль</label>
                                    <textarea id="persona-custom-text" data-field="persona-custom-text" rows="3" maxlength="${PERSONA_TEXT_MAX}"
                                              placeholder="Например: говори спокойно, обращайся по имени, без сленга и восклицательных знаков"
                                              class="profile-persona-textarea">${escapeHtml(text)}</textarea>
                                    <div class="flex items-baseline justify-between gap-2 mt-1">
                                        <p class="text-[11px] text-zinc-500 dark:text-zinc-400">Тон, обращение и длина ответа</p>
                                        <span id="persona-custom-count" class="text-[11px] tabular-nums text-zinc-400 dark:text-zinc-500">${text.length}/${PERSONA_TEXT_MAX}</span>
                                    </div>
                                    <p class="profile-style-note mt-1">Тона выше важнее свободного текста при конфликте.</p>
                                </div>
                                ${renderPersonaManner(address, length)}
                                <details class="profile-style-help">
                                    <summary>Как это работает</summary>
                                    <div class="profile-style-help__body">
                                        <p>Стиль применяется к новым ответам ИИ. Старые карточки останутся прежними — их можно пересчитать вручную.</p>
                                        <p>Уровни тона влияют на формулировки, но не на цифры, расчёты и формат. Пересчёт расходует квоту соответствующего AI-действия.</p>
                                    </div>
                                </details>
                            </div>
                        </div>
                    </div>
                </div>
                <div class="style-modal__footer">
                    <p id="persona-dirty" class="profile-dirty-indicator hidden" role="status">Есть несохранённые изменения</p>
                    <div class="style-modal__actions">
                        <button type="button" data-action="close-ai-style-modal" class="style-modal__cancel">Отмена</button>
                        <button type="button" data-action="save-ai-persona" class="style-modal__save">Сохранить</button>
                    </div>
                </div>
            </div>
        </div>
    `;
}

export function renderFeedbackModal({ category = 'question', isGuest = false, userEmail = '' } = {}) {
    const categoryOptions = FEEDBACK_CATEGORIES.map(({ value, label, emoji }) => {
        const active = value === category;
        const cls = FEEDBACK_CATEGORY_BASE + ' ' + (active ? FEEDBACK_CATEGORY_ACTIVE : FEEDBACK_CATEGORY_IDLE);
        return `
            <button type="button" data-action="set-feedback-category" data-value="${value}" aria-pressed="${active}"
                    class="${cls}">
                <span class="text-[14px]">${emoji}</span>
                <span class="text-sm font-medium leading-tight">${label}</span>
            </button>
        `;
    }).join('');

    return `
        <div class="fixed inset-0 z-[120] pointer-events-none transition-opacity duration-200" id="feedback-modal-backdrop">
            <div class="fixed inset-x-0 bottom-0 z-[130] glass-strong rounded-t-2xl max-h-[90vh] overflow-y-auto transform transition-transform duration-200 translate-y-full pointer-events-auto" id="feedback-modal-panel">
                <div class="w-12 h-1.5 bg-zinc-700 rounded-full mx-auto my-3"></div>

                <div class="flex items-center justify-between mb-4 px-4">
                    <h3 class="text-lg font-bold text-surface-900 dark:text-zinc-100">Обратная связь</h3>
                    <button type="button" data-action="close-feedback-modal" class="min-w-[44px] min-h-[44px] p-2.5 rounded-lg flex items-center justify-center text-surface-500 dark:text-surface-400 hover:bg-surface-100 dark:hover:bg-white/5 transition-colors">
                        <svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12"/></svg>
                    </button>
                </div>

                <div class="space-y-4 px-4 pb-6">
                    <p class="text-sm text-surface-600 dark:text-zinc-300">
                        ${isGuest
                            ? 'Напишите нам — мы ответим на email. Для авторизованных пользователей email подставится автоматически.'
                            : 'Ваш email уже известен, просто выберите тему и напишите сообщение.'
                        }
                    </p>

                    <div class="space-y-2">
                        <label class="block text-xs font-semibold text-surface-500 dark:text-zinc-400 uppercase tracking-wider mb-1.5">Категория</label>
                        <div class="grid grid-cols-1 gap-1.5" role="group" aria-label="Категория обращения">
                            ${categoryOptions}
                        </div>
                    </div>

                    ${isGuest ? `
                    <div class="space-y-2">
                        <label for="feedback-email" class="block text-xs font-semibold text-surface-500 dark:text-zinc-400 uppercase tracking-wider mb-1.5">Email *</label>
                        <input type="email" id="feedback-email" data-field="email" autocomplete="email"
                               value="${escapeHtml(userEmail)}" placeholder="your@email.com"
                               class="w-full px-3 py-2.5 rounded-xl glass-input text-sm text-surface-900 dark:text-zinc-100 placeholder-surface-400 dark:placeholder-surface-500 focus:outline-none focus:ring-2 focus:ring-lime-500/30"
                               required>
                    </div>
                    ` : ''}

                    <div class="space-y-2">
                        <label for="feedback-message" class="block text-xs font-semibold text-surface-500 dark:text-zinc-400 uppercase tracking-wider mb-1.5">Сообщение *</label>
                        <textarea id="feedback-message" data-field="message" rows="4" maxlength="5000"
                                  placeholder="Опишите проблему, предложение или вопрос..."
                                  class="w-full px-3 py-2.5 rounded-xl glass-input text-sm text-surface-900 dark:text-zinc-100 placeholder-surface-400 dark:placeholder-surface-500 focus:outline-none focus:ring-2 focus:ring-lime-500/30 resize-y"
                                  required></textarea>
                        <p class="text-[11px] text-surface-400 dark:text-surface-500 text-right" id="feedback-message-count">0/5000</p>
                    </div>

                    <div class="space-y-2">
                        <label class="block text-xs font-semibold text-surface-500 dark:text-zinc-400 uppercase tracking-wider mb-1.5">
                            Скриншоты (максимум ${MAX_FEEDBACK_IMAGES}, до 10 Мб каждый)
                        </label>
                        <input type="file" id="feedback-images" data-field="images" accept="image/*" multiple
                               class="w-full px-3 py-2 rounded-xl glass-input text-sm text-surface-900 dark:text-zinc-100 file:mr-3 file:py-1 file:px-3 file:rounded-lg file:border-0 file:text-sm file:font-semibold file:bg-lime-500 file:text-zinc-950"
                               style="display: none;">
                        <button type="button" data-action="pick-feedback-images" class="w-full px-3 py-2 rounded-xl glass border border-surface-200 dark:border-white/10 text-sm font-medium hover:bg-surface-100 dark:hover:bg-white/5 transition-all flex items-center justify-center gap-2">
                            <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z"/></svg>
                            <span>Прикрепить фото</span>
                        </button>
                        <div id="feedback-image-previews" class="flex flex-wrap gap-2 min-h-[48px]"></div>
                        <p class="text-[11px] text-surface-400 dark:text-surface-500" id="feedback-image-count">0 / ${MAX_FEEDBACK_IMAGES}</p>
                    </div>

                    <button type="button" data-action="submit-feedback"
                            class="w-full mt-4 py-3 rounded-xl bg-lime-500 hover:bg-lime-400 text-zinc-950 font-semibold text-sm transition-all btn-press flex items-center justify-center gap-2"
                            disabled>
                        <svg class="w-4 h-4 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 19l9 2-9-18-9 18 9-2zm0 0v-8"/></svg>
                        <span>Отправить</span>
                    </button>
                </div>
            </div>
        </div>
    `;
}

export function formatQuota(entry) {
    if (entry.limit === null || entry.limit === undefined) {
        return 'Без ограничений';
    }
    return `${entry.used} из ${entry.limit}`;
}

export function formatReset(entry) {
    if (!entry.resets_at) return '';
    const date = new Date(entry.resets_at);
    if (Number.isNaN(date.getTime())) return '';
    return `Обновление: ${date.toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}`;
}

export function renderUsageRow(entry) {
    const label = USAGE_LABELS[entry.code] || entry.code;
    const percent = Math.max(0, Math.min(entry.percent_used || 0, 100));
    const barClass = entry.allowed === false
        ? 'usage-bar__fill usage-bar__fill--limit'
        : (percent >= 80 ? 'usage-bar__fill usage-bar__fill--warn' : 'usage-bar__fill');
    const meta = [formatQuota(entry), formatReset(entry)].filter(Boolean).join(' · ');

    return `
        <div class="profile-usage">
            <div class="profile-usage__head">
                <span class="profile-usage__label">${escapeHtml(label)}</span>
                <span class="profile-usage__meta">${escapeHtml(meta)}</span>
            </div>
            <div class="usage-bar" role="progressbar" aria-label="${escapeHtml(label)}" aria-valuenow="${percent}" aria-valuemin="0" aria-valuemax="100">
                <div class="${barClass}" style="width: ${percent}%"></div>
            </div>
            ${entry.allowed === false ? `<p class="profile-usage__note">${escapeHtml(entry.message || '')}</p>` : ''}
        </div>
    `;
}

export function renderGateRow(entry) {
    const label = USAGE_LABELS[entry.code] || entry.code;
    const message = entry.message || '';
    // Some API messages already name the feature ("ИИ-анализ тренировки
    // доступен"). Repeating the label in front of them read as a stutter.
    const showLabel = !message.toLowerCase().startsWith(label.toLowerCase());
    const iconPath = entry.allowed === false
        ? 'M12 9v2m0 4h.01M5.07 19h13.86c1.54 0 2.5-1.67 1.73-3L13.73 4c-.77-1.33-2.69-1.33-3.46 0L3.34 16c-.77 1.33.19 3 1.73 3z'
        : 'M5 13l4 4L19 7';

    return `
        <li class="profile-gate">
            <span class="profile-gate__icon${entry.allowed === false ? '' : ' profile-gate__icon--ok'}" aria-hidden="true">
                <svg fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="${iconPath}"/></svg>
            </span>
            <span class="profile-gate__text">
                ${showLabel ? `<strong>${escapeHtml(label)}.</strong> ` : ''}${escapeHtml(message)}
            </span>
        </li>
    `;
}

export const PRO_FEATURES = [
    'Безлимитное распознавание блюд по фото',
    'ИИ-план тренировок и ИИ-анализ без недельного ожидания',
    'Комбинированный ИИ-анализ',
    'Полная история дневных итогов, а не только последняя неделя',
];

export function renderProPlan() {
    const features = PRO_FEATURES.map((feature) => `
        <div class="profile-perk">
            <span class="profile-perk__check" aria-hidden="true">
                <svg fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2.4" d="M5 13l4 4L19 7"/></svg>
            </span>
            <span class="profile-perk__text">${escapeHtml(feature)}</span>
        </div>
    `).join('');

    return `
        <section class="glass profile-card profile-card--pro tariff-pro-card" aria-labelledby="profile-plan-title">
            ${renderCardHead({
                icon: `<svg fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" d="M11.049 2.927c.3-.921 1.603-.921 1.902 0l1.519 4.674a1 1 0 00.95.69h4.915c.969 0 1.371 1.24.588 1.81l-3.976 2.888a1 1 0 00-.364 1.118l1.518 4.674c.3.922-.755 1.688-1.538 1.118l-3.976-2.888a1 1 0 00-1.176 0l-3.976 2.888c-.783.57-1.838-.196-1.538-1.118l1.518-4.674a1 1 0 00-.364-1.118L2.98 10.1c-.783-.57-.38-1.81.588-1.81h4.915a1 1 0 00.95-.69l1.519-4.674z"/></svg>`,
                iconClass: 'profile-icon--pro',
                title: 'Тариф',
                titleId: 'profile-plan-title',
                subtitle: 'Все возможности открыты',
                subtitleClass: 'profile-card-sub--accent',
                action: '<span class="plan-badge plan-badge--pro">PRO Member</span>',
            })}
            <p class="profile-plan-lead">Все ограничения сняты. Работайте без лимитов и очередей.</p>
            <div class="profile-perks">${features}</div>
        </section>
    `;
}

export function renderFreePlan(usage) {
    const limits = usage?.limits || {};
    const quotaRows = QUOTA_CODES
        .filter((code) => limits[code])
        .map((code) => renderUsageRow(limits[code]))
        .join('');
    const gateRows = GATE_CODES
        .filter((code) => limits[code])
        .map((code) => renderGateRow(limits[code]))
        .join('');

    return `
        <section class="glass profile-card profile-card--free" aria-labelledby="profile-plan-title">
            ${renderCardHead({
                icon: `<svg fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" d="M13 3l5.5 5.5a2 2 0 010 2.8l-7.2 7.2a2 2 0 01-2.8 0L3 13V3h10z"/><path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" d="M7.5 7.5h.01"/></svg>`,
                iconClass: 'profile-icon--muted',
                title: 'Тариф',
                titleId: 'profile-plan-title',
                subtitle: 'Базовые возможности',
                action: '<span class="plan-badge plan-badge--free">Free Plan</span>',
            })}
            <div class="profile-usage-list">${quotaRows}</div>
            ${gateRows ? `<ul class="profile-gate-list">${gateRows}</ul>` : ''}
            <button type="button" data-action="open-feedback-modal" data-category="pro_request"
                    class="profile-cta profile-cta--primary">
                <svg fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z"/></svg>
                <span>Получить PRO / Написать в поддержку</span>
            </button>
        </section>
    `;
}

export function renderPlan(usage) {
    return usage?.is_premium ? renderProPlan() : renderFreePlan(usage);
}

export function anthropometricRow(label, value) {
    return `
        <div class="flex items-baseline justify-between gap-3 py-1.5">
            <span class="text-xs text-surface-500 dark:text-zinc-400 flex-shrink-0">${label}</span>
            <span class="text-sm font-medium text-surface-700 dark:text-zinc-200 text-right min-w-0 truncate">${value}</span>
        </div>
    `;
}

function formatNumber(value) {
    if (value === null || value === undefined || value === '') return '—';
    const rounded = Math.round(Number(value) * 10) / 10;
    if (!Number.isFinite(rounded)) return '—';
    return Number.isInteger(rounded) ? String(rounded) : String(rounded).replace('.', ',');
}

function yearsWord(age) {
    const n = Math.abs(Number(age)) % 100;
    const n1 = n % 10;
    if (n > 10 && n < 20) return 'лет';
    if (n1 === 1) return 'год';
    if (n1 >= 2 && n1 <= 4) return 'года';
    return 'лет';
}

export function formatMacro(value, unit) {
    if (value === null || value === undefined) return '—';
    // Stored targets are grams with one decimal; drop a trailing ",0" so
    // whole numbers read the same as the live preview in the sheet.
    return `${formatNumber(value)} ${unit}`;
}

function anthropometricStat(label, value, unit = '') {
    return `
        <div class="profile-stat">
            <div class="profile-stat__label">${label}</div>
            <div class="profile-stat__value">${value}${unit ? `<span class="profile-stat__unit">${unit}</span>` : ''}</div>
        </div>
    `;
}

function macroStat(label, value, macro) {
    return `
        <div class="profile-macro profile-macro--${macro}">
            <div class="profile-macro__label">
                <span class="profile-macro__dot" aria-hidden="true"></span>${label}
            </div>
            <div class="profile-macro__value">${formatNumber(value)}<span>г</span></div>
        </div>
    `;
}

export function renderAnthropometrics(user) {
    const gender = user.gender || null;
    const activity = user.activity_level || null;
    const goal = user.goal || null;
    const isComplete = !!(gender && user.age && user.height_cm && user.weight_kg);
    const isManual = !!user.targets_manual;
    const hasTargets = !!(user.target_calories || user.target_protein_g || user.target_fat_g || user.target_carbs_g);
    const positiveNumber = (value) => {
        if (value === null || value === undefined || value === '') return null;
        const number = Number(value);
        return Number.isFinite(number) && number > 0 ? number : null;
    };
    const storedFiber = positiveNumber(user.target_fiber_g);
    const storedSugar = positiveNumber(user.target_sugar_g);
    const storedSodium = positiveNumber(user.target_sodium_mg);
    const reference = Utils.referenceNutrientTargets(user.target_calories || null, {
        fiber_g: storedFiber,
        sugar_g: storedSugar,
        sodium_mg: storedSodium,
    });
    const hasCustomReference = storedFiber !== null || storedSugar !== null || storedSodium !== null;
    const referenceValue = (value, unit) => (
        value === null || value === undefined ? '—' : `${formatNumber(value)} ${unit}`
    );
    const referenceItems = [
        ['Клетчатка', referenceValue(reference.fiber_g, 'г')],
        ['Сахар', referenceValue(reference.sugar_g, 'г')],
        ['Натрий', referenceValue(reference.sodium_mg, 'мг')],
    ];
    const referenceItemsHtml = referenceItems.map(([label, value], index) => (
        `<span class="profile-reference__item"><span class="profile-reference__label">${label}</span> <strong>${value}</strong>${index < referenceItems.length - 1 ? ' <span class="profile-reference__sep" aria-hidden="true">·</span>' : ''}</span>`
    )).join(' ');

    const stats = isComplete ? `
        <div class="profile-stat-grid">
            ${anthropometricStat('Вес', formatNumber(user.weight_kg), 'кг')}
            ${anthropometricStat('Целевой вес', user.target_weight_kg ? formatNumber(user.target_weight_kg) : '—', user.target_weight_kg ? 'кг' : '')}
            ${anthropometricStat('Рост', formatNumber(user.height_cm), 'см')}
            ${anthropometricStat('Возраст', user.age, yearsWord(user.age))}
        </div>
        <div class="profile-facts">
            <span class="profile-fact">${GENDER_LABELS[gender] || '—'}</span>
            <span class="profile-fact">${ACTIVITY_LABELS[activity] || '—'} активность</span>
            <span class="profile-fact">${GOAL_LABELS[goal] || '—'}</span>
        </div>
    ` : '';

    const emptyState = !isComplete && !hasTargets ? `
        <div class="profile-empty">
            <p class="profile-empty__text">
                Укажите пол, возраст, рост и вес — рассчитаем норму по формуле Миффлина — Сан Жеора. Или задайте свои КБЖУ вручную.
            </p>
            <button type="button" data-action="edit-anthropometrics" class="profile-cta profile-cta--soft">
                <svg fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 5v14m-7-7h14"/></svg>
                <span>Заполнить параметры</span>
            </button>
        </div>
    ` : '';

    const targets = `
        <div class="profile-targets">
            <div class="profile-targets__head">
                <div class="profile-targets__title">
                    <span class="profile-section-label">Норма в день</span>
                    ${isManual ? '<span class="profile-targets__manual">Своя норма</span>' : ''}
                </div>
                <div class="profile-targets__value">
                    ${user.target_calories ? formatNumber(user.target_calories) : '—'}<span>ккал</span>
                </div>
            </div>
            <div class="profile-macro-grid">
                ${macroStat('Белки', user.target_protein_g, 'protein')}
                ${macroStat('Жиры', user.target_fat_g, 'fat')}
                ${macroStat('Углеводы', user.target_carbs_g, 'carbs')}
            </div>
            <div class="profile-reference">
                <div class="profile-reference__items">${referenceItemsHtml}</div>
                ${hasCustomReference ? '<span class="profile-reference__badge">своя норма</span>' : ''}
            </div>
        </div>
    `;

    const action = (isComplete || hasTargets)
        ? `<button type="button" data-action="edit-anthropometrics" class="profile-action-btn">Изменить</button>`
        : '';

    return `
        <section class="glass profile-card profile-card--anthro" aria-labelledby="profile-anthro-title">
            ${renderCardHead({
                icon: `<svg fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" d="M3 12h4l2.5-7L13 19l2.5-7H21"/></svg>`,
                title: 'Антропометрия',
                titleId: 'profile-anthro-title',
                subtitle: 'Тело и норма КБЖУ',
                action,
            })}
            ${stats}
            ${emptyState}
            ${hasTargets || isComplete ? targets : ''}
        </section>
    `;
}

export function renderTargetPreview(targets, options = {}) {
    const manual = !!options.manual;

    if (!targets) {
        return `
            <p class="text-xs text-surface-500 dark:text-zinc-400 text-center">
                ${manual
                    ? 'Укажите калории, белки, жиры и углеводы, чтобы увидеть свою норму.'
                    : 'Заполните пол, возраст, рост и вес, чтобы увидеть расчёт.'}
            </p>
        `;
    }

    const cell = (label, value, strong) => `
        <div class="anthro-preview__cell${strong ? ' anthro-preview__cell--accent' : ''}">
            <div class="anthro-preview__label">${label}</div>
            <div class="anthro-preview__value">${value}</div>
        </div>
    `;
    const reference = options.reference
        || (targets.calories ? Utils.referenceNutrientTargets(targets.calories) : null);
    const referenceText = (value, unit) => (
        value === null || value === undefined ? '—' : `${formatNumber(value)} ${unit}`
    );
    const referenceBlock = reference ? `
        <div class="anthro-preview__refs">
            <div class="anthro-preview__ref-head">
                <span class="anthro-preview__title">Доп. лимиты</span>
                ${options.referenceNote ? `<span class="anthro-preview__ref-note">${escapeHtml(options.referenceNote)}</span>` : ''}
            </div>
            <div class="grid grid-cols-3 gap-2">
                ${cell('Клетчатка', referenceText(reference.fiber_g, 'г'))}
                ${cell('Сахар', referenceText(reference.sugar_g, 'г'))}
                ${cell('Натрий', referenceText(reference.sodium_mg, 'мг'))}
            </div>
        </div>
    ` : '';

    if (manual) {
        const calories = Number(targets.calories) || 0;
        const protein = Number(targets.protein_g) || 0;
        const fat = Number(targets.fat_g) || 0;
        const carbs = Number(targets.carbs_g) || 0;
        const macroKcal = Math.round(protein * 4 + fat * 9 + carbs * 4);
        const diff = macroKcal - calories;
        const mismatch = calories > 0 && Math.abs(diff) > Math.max(30, calories * 0.05);

        return `
            <div class="flex items-center justify-between gap-2 mb-2">
                <span class="anthro-preview__title">Ваша норма</span>
                <span class="anthro-preview__badge">Вручную</span>
            </div>
            <div class="grid grid-cols-2 gap-2">
                ${cell('Калории', `${Math.round(calories)} ккал`, true)}
                ${cell('Белки', `${Math.round(protein)} г`)}
                ${cell('Жиры', `${Math.round(fat)} г`)}
                ${cell('Углеводы', `${Math.round(carbs)} г`)}
            </div>
            ${mismatch ? `
                <p class="anthro-preview__hint">
                    Сумма БЖУ даёт ≈${macroKcal} ккал — на ${Math.abs(diff)} ккал ${diff > 0 ? 'больше' : 'меньше'} указанной цели.
                </p>
            ` : ''}
            ${referenceBlock}
        `;
    }

    return `
        <div class="flex items-center justify-between gap-2 mb-2">
            <span class="anthro-preview__title">Расчёт по формуле</span>
        </div>
        <div class="grid grid-cols-3 gap-2">
            ${cell('Калории', `${targets.calories} ккал`, true)}
            ${cell('Белки', `${targets.protein_g} г`)}
            ${cell('Жиры', `${targets.fat_g} г`)}
            ${cell('Углеводы', `${targets.carbs_g} г`)}
            ${cell('Базовый обмен', `${targets.bmr} ккал`)}
            ${cell('С учётом активности', `${targets.tdee} ккал`)}
        </div>
        ${referenceBlock}
    `;
}
