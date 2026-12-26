/**
 * Shared labels and formatters for the admin panel modules.
 *
 * The backend sends machine keys (task, source, kind) so it stays independent
 * of the UI language; every human-readable label lives here.
 */

export const number = (value) => Number(value || 0).toLocaleString('ru-RU');

export const percent = (value) => `${Number(value || 0).toLocaleString('ru-RU', {
    maximumFractionDigits: 1,
})}%`;

/** Russian plural picker: plural(2, ['вызов', 'вызова', 'вызовов']) -> 'вызова'. */
export function plural(count, forms) {
    const n = Math.abs(Number(count) || 0);
    const mod10 = n % 10;
    const mod100 = n % 100;
    if (mod10 === 1 && mod100 !== 11) return forms[0];
    if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return forms[1];
    return forms[2];
}

export const callsLabel = (count) => `${number(count)} ${plural(count, ['вызов', 'вызова', 'вызовов'])}`;
export const attemptsLabel = (count) => `${number(count)} ${plural(count, ['попытка', 'попытки', 'попыток'])}`;

export const shortDate = (value) => (value ? new Date(value).toLocaleDateString('ru-RU') : '—');

export const fullDate = (value) => (value ? new Date(value).toLocaleString('ru-RU') : '—');

export const timeOnly = (value) => {
    if (!value) return '—';
    return new Date(value).toLocaleTimeString('ru-RU', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
    });
};

export const dateTimeShort = (value) => {
    if (!value) return '—';
    const date = new Date(value);
    const now = new Date();
    const sameDay = date.toDateString() === now.toDateString();
    const time = date.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
    if (sameDay) return `Сегодня, ${time}`;
    return `${date.toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit' })}, ${time}`;
};

export const relativeTime = (value) => {
    if (!value) return '—';
    const date = new Date(value);
    const diffMs = Date.now() - date.getTime();
    if (Number.isNaN(diffMs)) return '—';
    if (diffMs < 60_000) return 'только что';
    const minutes = Math.floor(diffMs / 60_000);
    if (minutes < 60) return `${minutes} мин назад`;
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return `${hours} ч назад`;
    const days = Math.floor(hours / 24);
    if (days === 1) return 'вчера';
    if (days < 7) return `${days} дн назад`;
    return date.toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit' });
};

/** Format a duration in milliseconds as "850 мс" / "3.4 с" / "1 мин 5 с". */
export function formatMs(ms) {
    const value = Number(ms);
    if (!Number.isFinite(value) || value <= 0) return '—';
    if (value < 1000) return `${Math.round(value)} мс`;
    const seconds = value / 1000;
    if (seconds < 60) {
        return `${seconds.toLocaleString('ru-RU', { maximumFractionDigits: 1 })} с`;
    }
    const minutes = Math.floor(seconds / 60);
    const rest = Math.round(seconds % 60);
    return `${minutes} мин ${rest} с`;
}

/** Format seconds as "3.4 с" / "1 мин 12 с". */
export function formatSeconds(seconds) {
    const value = Number(seconds);
    if (!Number.isFinite(value) || value <= 0) return '—';
    return formatMs(value * 1000);
}

export const dayLabel = (value) => {
    if (!value) return '';
    return new Date(value).toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit' });
};

export const AI_TASK_ORDER = [
    'meal',
    'meal_clarification',
    'habit_insight',
    'daily_summary',
    'synergy',
    'workout_preview',
    'workout_summary',
    'workout_program',
    'other',
];

export const AI_TASK_LABELS = {
    meal: 'Еда по фото',
    meal_clarification: 'Уточняющий вопрос',
    habit_insight: 'Инсайт по привычкам',
    daily_summary: 'Итог дня',
    synergy: 'Синергия',
    workout_preview: 'План тренировки',
    workout_summary: 'Разбор тренировки',
    workout_program: 'Программа тренировок',
    other: 'Другое',
};

export const AI_TASK_HINTS = {
    meal: 'Распознавание фото приёма пищи',
    meal_clarification: 'Текстовый вопрос о скрытом нутриенте',
    habit_insight: 'Текст инсайта по привычкам питания',
    daily_summary: 'Текстовый отчёт по дню',
    synergy: 'Разбор периода питания и тренировок',
    workout_preview: 'AI-план перед началом тренировки',
    workout_summary: 'Оценка завершённой тренировки',
    workout_program: 'Генерация программы тренировок',
    other: 'Прочие вызовы',
};

export const ERROR_SOURCE_LABELS = {
    client: 'Клиент',
    network: 'Сеть',
    ai: 'ИИ',
    server: 'Сервер',
};

export const ERROR_KIND_LABELS = {
    network: 'Нет соединения',
    timeout: 'Таймаут',
    http: 'HTTP ошибка',
    js: 'JS ошибка',
    unhandled_rejection: 'Promise rejection',
    websocket: 'WebSocket',
    other: 'Другое',
    ai_cascade_failed: 'Все модели упали',
    ai_budget_exhausted: 'Бюджет ИИ исчерпан',
    ai_misconfigured: 'ИИ не настроен',
    meal_analysis_timeout: 'Таймаут анализа еды',
    meal_invalid_image: 'Битое фото',
    meal_photo_missing: 'Фото не найдено',
    meal_analysis_failed: 'Сбой анализа еды',
    unhandled_exception: 'Исключение сервера',
    background_job_failed: 'Фоновая задача',
};

export const ERROR_KIND_OPTIONS = [
    'network',
    'timeout',
    'http',
    'js',
    'unhandled_rejection',
    'websocket',
    'ai_cascade_failed',
    'ai_budget_exhausted',
    'ai_misconfigured',
    'unhandled_exception',
    'background_job_failed',
    'meal_analysis_timeout',
    'meal_invalid_image',
    'meal_photo_missing',
    'meal_analysis_failed',
    'other',
];

export const AI_ERROR_LABELS = {
    timeout: 'Таймаут',
    http_status: 'HTTP ошибка',
    credentials: 'Ключ API',
    invalid_response: 'Некорректный ответ',
    network: 'Сеть',
    protocol: 'Протокол',
    unexpected: 'Сбой',
    cancelled: 'Отмена',
    budget_exhausted: 'Бюджет',
};

export const taskLabel = (task) => AI_TASK_LABELS[task] || task || 'Другое';
export const sourceLabel = (source) => ERROR_SOURCE_LABELS[source] || source || 'Другое';
export const kindLabel = (kind) => ERROR_KIND_LABELS[kind] || kind || 'unknown';
export const aiErrorLabel = (type) => AI_ERROR_LABELS[type] || type || 'Ошибка';
