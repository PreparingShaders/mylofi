/**
 * Shared profile constants and pure render helpers: the theme switcher, the
 * usage/quota rows, the plan cards, the persona card, the anthropometrics block
 * and the feedback modal markup.
 *
 * Kept free of `this` so every profile domain module can import what it needs
 * without creating a cycle.
 */
import { Components, escapeHtml } from '../components.js';
import { Theme } from '../theme.js';

export const THEME_OPTION_BASE = 'flex items-center justify-center gap-1 px-1 py-2 rounded-lg text-[11px] sm:text-xs font-medium transition-all min-w-0';
export const THEME_OPTION_ACTIVE = 'bg-surface-200 dark:bg-zinc-800 text-surface-900 dark:text-zinc-100 shadow-sm';
export const THEME_OPTION_IDLE = 'text-surface-500 dark:text-zinc-400 hover:text-surface-900 dark:hover:text-zinc-200';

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
                <span class="flex-shrink-0">${icon.replace('class="w-4 h-4"', 'class="w-3.5 h-3.5"')}</span>
                <span class="truncate">${label}</span>
            </button>
        `;
    }).join('');

    return `
        <div class="glass rounded-2xl p-3 mb-4">
            <h3 class="font-semibold mb-2 px-1">Оформление</h3>
            <div class="grid grid-cols-3 gap-1 p-1 text-xs rounded-xl bg-surface-100 dark:bg-zinc-800/60 border border-surface-200 dark:border-white/5">
                ${options}
            </div>
        </div>
    `;
}

export const USAGE_LABELS = {
    meal_ai: 'Распознавание блюд по фото',
    workout_ai: 'ИИ-анализ тренировки',
    nutrition_ai: 'ИИ-анализ питания',
    combined_ai: 'Комбинированный ИИ-анализ',
};

// Quota-backed limits get a progress bar. The rest are weekly cooldowns or
// PRO-only gates, so they read better as a short note than as a near-empty bar.
export const QUOTA_CODES = ['meal_ai'];
export const GATE_CODES = ['workout_ai', 'nutrition_ai', 'combined_ai'];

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

/* AI nutritionist personas. The one-line hint is what the user reads before
   picking, so it describes the voice and not the feature: the prompt itself is
   built on the server from the same key. */
export const AI_PERSONAS = [
    { value: 'kind', emoji: '😊', label: 'Добрый', hint: 'Поддерживает, мягко подсказывает' },
    { value: 'strict', emoji: '🧊', label: 'Строгий', hint: 'Коротко, по делу, без уступок' },
    { value: 'sarcastic', emoji: '😏', label: 'Саркастичный', hint: 'С юмором, но по делу' },
    { value: 'custom', emoji: '🎭', label: 'Свой', hint: 'Опишите стиль общения сами' },
];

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

export const PERSONA_OPTION_BASE = 'flex flex-col items-start gap-0.5 px-2.5 py-2 rounded-xl border text-left transition-all min-w-0';
export const PERSONA_OPTION_ACTIVE = 'bg-lime-500/10 border-lime-500/50 text-surface-900 dark:text-zinc-100 shadow-[0_0_0_1px_rgba(132,204,22,0.35)]';
export const PERSONA_OPTION_IDLE = 'bg-surface-100/70 dark:bg-white/5 border-surface-200 dark:border-white/10 text-surface-600 dark:text-zinc-300 hover:border-lime-500/40';

/* Textarea cap, mirrored by max_length on the API and by the prompt builder's
   bound: the field's own maxlength is what stops the counter and the server from
   ever disagreeing about how much wording is allowed. */
export const PERSONA_TEXT_MAX = 1000;

export function renderPersonaCard(user) {
    const current = AI_PERSONAS.some((p) => p.value === user.ai_persona) ? user.ai_persona : 'kind';
    const isCustom = current === 'custom';
    const text = user.ai_persona_custom_text || '';

    const options = AI_PERSONAS.map(({ value, emoji, label, hint }) => {
        const active = value === current;
        const cls = PERSONA_OPTION_BASE + ' ' + (active ? PERSONA_OPTION_ACTIVE : PERSONA_OPTION_IDLE);
        return `
            <button type="button" data-action="set-ai-persona" data-value="${value}" aria-pressed="${active}"
                    aria-label="${label}: ${hint}" class="${cls}">
                <span class="text-[13px] font-semibold leading-tight">${emoji} ${label}</span>
                <span class="text-[10px] leading-tight opacity-70">${hint}</span>
            </button>
        `;
    }).join('');

    return `
        <div class="glass rounded-2xl p-4 mb-4">
            <div class="flex items-baseline justify-between gap-3 mb-1">
                <h3 class="font-semibold">ИИ-нутрициолог</h3>
                <button type="button" data-action="save-ai-persona" class="text-xs font-semibold text-lime-600 dark:text-lime-400 flex-shrink-0">
                    Сохранить
                </button>
            </div>
            <p class="text-xs text-surface-500 dark:text-surface-400 mb-3">
                В каком тоне нутрициолог оценивает блюдо. На цифры не влияет.
            </p>
            <div class="grid grid-cols-2 gap-1.5" role="group" aria-label="Стиль ИИ-нутрициолога">
                ${options}
            </div>
            <div id="persona-custom-field" class="mt-3 ${isCustom ? '' : 'hidden'}">
                <label for="persona-custom-text" class="block text-[11px] uppercase tracking-wider text-surface-500 dark:text-zinc-400 font-semibold mb-1.5">
                    Как к вам обращаться
                </label>
                <textarea id="persona-custom-text" data-field="persona-custom-text" rows="3" maxlength="${PERSONA_TEXT_MAX}"
                          placeholder="Например: говори как спокойный диетолог, без сленга и восклицательных знаков"
                          class="w-full px-3 py-2.5 rounded-xl bg-surface-100 dark:bg-white/5 border border-surface-200 dark:border-white/10 text-sm text-surface-900 dark:text-zinc-100 placeholder:text-surface-400 dark:placeholder:text-zinc-500 focus:border-lime-500 focus:outline-none resize-y">${escapeHtml(text)}</textarea>
                <div class="flex items-baseline justify-between gap-2 mt-1">
                    <p id="persona-custom-hint" class="text-[11px] text-surface-500 dark:text-surface-400">Опишите тон, обращение и длину ответа</p>
                    <span id="persona-custom-count" class="text-[11px] tabular-nums text-surface-400 dark:text-zinc-500">${text.length}/${PERSONA_TEXT_MAX}</span>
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
        <div class="mb-3 last:mb-0">
            <div class="flex items-baseline justify-between gap-3 mb-1.5">
                <span class="text-sm font-medium text-surface-700 dark:text-zinc-200 truncate">${label}</span>
                <span class="text-[11px] text-surface-500 dark:text-zinc-400 flex-shrink-0">${meta}</span>
            </div>
            <div class="usage-bar" role="progressbar" aria-label="${label}" aria-valuenow="${percent}" aria-valuemin="0" aria-valuemax="100">
                <div class="${barClass}" style="width: ${percent}%"></div>
            </div>
            ${entry.allowed === false ? `<p class="text-[11px] text-surface-500 dark:text-zinc-400 mt-1">${entry.message}</p>` : ''}
        </div>
    `;
}

export function renderGateRow(entry) {
    const label = USAGE_LABELS[entry.code] || entry.code;
    const tone = entry.allowed === false
        ? 'text-surface-500 dark:text-zinc-400'
        : 'text-surface-600 dark:text-zinc-300';

    return `
        <li class="flex items-start gap-2 text-xs">
            <span class="${tone} mt-0.5 flex-shrink-0">
                <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="${entry.allowed === false ? 'M12 9v2m0 4h.01M5.07 19h13.86c1.54 0 2.5-1.67 1.73-3L13.73 4c-.77-1.33-2.69-1.33-3.46 0L3.34 16c-.77 1.33.19 3 1.73 3z' : 'M5 13l4 4L19 7'}"/></svg>
            </span>
            <span class="min-w-0">
                <span class="font-medium text-surface-700 dark:text-zinc-200">${label}.</span>
                <span class="${tone}">${entry.message}</span>
            </span>
        </li>
    `;
}

export const PRO_FEATURES = [
    'Безлимитное распознавание блюд по фото',
    'ИИ-анализ тренировки и питания без недельного ожидания',
    'Комбинированный ИИ-анализ',
    'Полная история дневных итогов, а не только последняя неделя',
];

export function renderProPlan() {
    const features = PRO_FEATURES.map((feature) => `
        <li class="flex items-start gap-2 text-sm text-surface-600 dark:text-zinc-300">
            <span class="text-lime-500 dark:text-lime-400 mt-0.5 flex-shrink-0">
                <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 13l4 4L19 7"/></svg>
            </span>
            <span class="min-w-0">${feature}</span>
        </li>
    `).join('');

    return `
        <div class="glass tariff-pro-card rounded-2xl p-4 mb-4">
            <div class="flex items-center justify-between gap-3 mb-3">
                <h3 class="font-semibold">Тариф</h3>
                <span class="plan-badge plan-badge--pro">PRO Member</span>
            </div>
            <p class="text-sm text-surface-600 dark:text-zinc-300 mb-3">
                Все ограничения сняты. Работайте без лимитов и очередей.
            </p>
            <ul class="flex flex-col gap-2">${features}</ul>
        </div>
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
        <div class="glass rounded-2xl p-4 mb-4">
            <div class="flex items-center justify-between gap-3 mb-3">
                <h3 class="font-semibold">Тариф</h3>
                <span class="plan-badge plan-badge--free">Free Plan</span>
            </div>
            <div class="usage-list">${quotaRows}</div>
            ${gateRows ? `<ul class="flex flex-col gap-2 pt-1">${gateRows}</ul>` : ''}
            <button type="button" data-action="open-feedback-modal" data-category="pro_request"
                    class="w-full mt-4 flex items-center justify-center gap-2 py-3 rounded-xl bg-lime-500 hover:bg-lime-400 text-zinc-950 font-semibold text-sm transition-all btn-press">
                <svg class="w-4 h-4 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z"/></svg>
                <span>Получить PRO / Написать в поддержку</span>
            </button>
        </div>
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

export function formatMacro(value, unit) {
    if (value === null || value === undefined) return '—';
    // Stored targets are grams with one decimal; drop a trailing ",0" so
    // whole numbers read the same as the live preview in the sheet.
    const rounded = Math.round(Number(value) * 10) / 10;
    const text = Number.isInteger(rounded) ? String(rounded) : String(rounded).replace('.', ',');
    return `${text} ${unit}`;
}

export function renderAnthropometrics(user) {
    const gender = user.gender || null;
    const activity = user.activity_level || null;
    const goal = user.goal || null;
    const isComplete = !!(gender && user.age && user.height_cm && user.weight_kg);

    const rows = isComplete ? [
        anthropometricRow('Пол', GENDER_LABELS[gender] || '—'),
        anthropometricRow('Возраст', `${user.age} лет`),
        anthropometricRow('Рост', `${user.height_cm} см`),
        anthropometricRow('Вес', `${user.weight_kg} кг`),
        anthropometricRow('Целевой вес', user.target_weight_kg ? `${user.target_weight_kg} кг` : '—'),
        anthropometricRow('Активность', ACTIVITY_LABELS[activity] || '—'),
        anthropometricRow('Цель', GOAL_LABELS[goal] || '—'),
    ].join('') : '';

    const targets = [
        anthropometricRow('Калории', user.target_calories ? `${user.target_calories} ккал` : '—'),
        anthropometricRow('Белки', formatMacro(user.target_protein_g, 'г')),
        anthropometricRow('Жиры', formatMacro(user.target_fat_g, 'г')),
        anthropometricRow('Углеводы', formatMacro(user.target_carbs_g, 'г')),
    ].join('');

    return `
        <div class="glass rounded-2xl p-4 mb-4">
            <div class="flex items-center justify-between gap-3 mb-3">
                <h3 class="font-semibold">Антропометрия и КБЖУ</h3>
                <button type="button" data-action="edit-anthropometrics"
                        class="text-xs font-semibold text-lime-600 dark:text-lime-400 flex-shrink-0">
                    ${isComplete ? 'Изменить' : 'Заполнить'}
                </button>
            </div>
            ${isComplete
                ? `<div class="divide-y divide-surface-200 dark:divide-white/5">${rows}</div>`
                : '<p class="text-sm text-surface-500 dark:text-zinc-400 mb-3">Укажите пол, возраст, рост и вес, чтобы рассчитать норму по формуле Миффлина-Сан Жеора.</p>'
            }
            <div class="divide-y divide-surface-200 dark:divide-white/5 ${isComplete ? 'mt-3 pt-1 border-t border-surface-200 dark:border-white/10' : ''}">
                ${targets}
            </div>
        </div>
    `;
}

export function renderTargetPreview(targets) {
    if (!targets) {
        return `
            <p class="text-xs text-surface-500 dark:text-zinc-400 text-center">
                Заполните пол, возраст, рост и вес, чтобы увидеть расчёт.
            </p>
        `;
    }

    const cell = (label, value, strong) => `
        <div class="text-center">
            <div class="text-[11px] uppercase tracking-wider text-surface-500 dark:text-zinc-400 font-semibold">${label}</div>
            <div class="${strong
                ? 'text-lg font-bold text-lime-600 dark:text-lime-400'
                : 'text-sm font-semibold text-surface-800 dark:text-zinc-100'} mt-0.5">${value}</div>
        </div>
    `;

    return `
        <div class="grid grid-cols-3 gap-2">
            ${cell('Калории', `${targets.calories} ккал`, true)}
            ${cell('Белки', `${targets.protein_g} г`)}
            ${cell('Жиры', `${targets.fat_g} г`)}
            ${cell('Углеводы', `${targets.carbs_g} г`)}
            ${cell('Базовый обмен', `${targets.bmr} ккал`)}
            ${cell('С учётом активности', `${targets.tdee} ккал`)}
        </div>
    `;
}
