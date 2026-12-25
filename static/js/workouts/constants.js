/**
 * Constants shared by the workout modules.
 *
 * Kept out of the `Workouts` singleton so extracted domain modules can import
 * them directly without a circular dependency on workouts.js.
 */
export const LOCK_ICON = '<svg class="w-3.5 h-3.5 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z"/></svg>';
export const LOCAL_SESSION_KEY = 'offline_local_session';
export const OFFLINE_COMPLETE_MESSAGE = 'Тренировка завершена! Сеть недоступна, данные будут синхронизированы при появлении связи';
export const TEMP_EXERCISE_ID_BASE = -1000;
export const TEMP_SET_ID_BASE = -100000;
export const LOCAL_CLOSED_SESSIONS_KEY = 'offline_closed_sessions';
export const LOCAL_SESSION_PLACEHOLDER = '__local_session__';
// Coaching plan and AI verdict are cached per session id so a backgrounded,
// screen-locked, or reconnected tab can re-hydrate them without re-asking the
// model. The plan (pre-session targets) and the verdict (recovery_advice and
// the rest of the breakdown) are read-heavy and user-facing, so the local copy
// is preferred for the first paint and refreshed behind it.
export const LOCAL_AI_PLAN_KEY = 'ai_plan_session_';
export const LOCAL_AI_ANALYSIS_KEY = 'ai_analysis_session_';
export const OFFLINE_START_MESSAGE = 'Нет подключения к интернету. Тренировка создана локально и будет синхронизирована при появлении связи';
export const REST_TIMER_MODE_KEY = 'restTimerMode';
export const REST_TIMER_PRESET_KEY = 'restTimerLastPreset';
export const SUPERSET_TRANSITION_KEY = 'supersetTransitionSeconds';
export const REST_AUTO_START_KEY = 'workoutRestAutoStart_v1';
export const ACTIVE_EXERCISE_KEY_PREFIX = 'workout_active_exercise_v1:';

// Styles and geometry for the workout screen and the weight/reps drum picker.
export const TOGGLE_BASE = 'flex-shrink-0 w-9 h-9 rounded-2xl text-lg font-bold transition-all flex items-center justify-center';
export const TOGGLE_COMPLETED = 'bg-lime-400 text-zinc-950 border-lime-400 shadow-[0_0_12px_rgba(163,230,53,0.4)]';
export const TOGGLE_UNCOMPLETED = 'glass text-surface-400 dark:text-surface-500';
export const SET_DIM = ['text-surface-400', 'dark:text-surface-600'];
export const SET_NUMBER_IDLE = 'text-surface-500';

// Drum picker geometry: must stay in sync with .drum / .drum-item in styles.css.
// The live item height is read from --drum-item-height so compact viewports can
// shrink it without breaking the scroll-snap index math.
export const DRUM_ITEM_HEIGHT = 40;
export const DRUM_WEIGHT_MAX = 300;
// Decimal drum holds integer tenths (0-9) instead of quarter fractions, so every
// step is exactly representable and never produces `undefined` labels.
const DRUM_TENTHS_MAX = 9;
export const DRUM_TENTHS = Array.from({ length: DRUM_TENTHS_MAX + 1 }, (_, i) => i);
export const DRUM_WEIGHT_MAX_TENTHS = DRUM_WEIGHT_MAX * 10 + DRUM_TENTHS_MAX;
export const DRUM_REPS_MAX = 50;
// Symmetric quick adjustments: decrements mirror the increments so a mistyped
// or over-scrolled weight can be corrected without dragging the whole drum.
export const DRUM_PRESETS = [-5, -2.5, -1, 1, 2.5, 5];
export const SET_SAVED_FLASH_MS = 1000;

/** Apply one preset (kg, may be negative) to a weight stored in tenths. */
export function applyDrumWeightDeltaTenths(currentTenths, deltaKg) {
    const current = Math.min(DRUM_WEIGHT_MAX_TENTHS, Math.max(0, Math.round(Number(currentTenths) || 0)));
    const step = Math.round(Number(deltaKg) * 10);
    if (!Number.isFinite(step) || step === 0) return current;
    return Math.min(DRUM_WEIGHT_MAX_TENTHS, Math.max(0, current + step));
}

/** Human label for a quick-adjust button: \"+2,5\", \"−1\", \"+5\". */
export function formatDrumPresetLabel(deltaKg) {
    const value = Number(deltaKg) || 0;
    const sign = value < 0 ? '\u2212' : '+';
    const text = String(Math.abs(value)).replace('.', ',');
    return `${sign}${text}`;
}
export const SET_ADVANCE_DELAY_MS = 350;
export const CAROUSEL_GAP_PX = 16;
// Icon-only split action next to "Начать тренировку": the label lives in the
// title and the aria-label so the button is not a mystery on a phone.
export const AI_START_ICON = '\u{1F916}';

// Single source of truth for the AI program disclaimer shown on cards, in the
// template detail and before the first launch of an AI-generated workout.
export const AI_PROGRAM_DISCLAIMER =
    'Тренировка составлена ИИ-тренером в информационных целях. Это совет, ' +
    'а не медицинская рекомендация и не гарантия результата. Выполняйте ' +
    'упражнения с учётом состояния здоровья; при боли или ухудшении ' +
    'самочувствия остановитесь и обратитесь к врачу. Ответственность за ' +
    'выполнение и последствия лежит на пользователе.';

export const AI_PROGRAM_BADGE = '✦ ИИ-тренер составил программу';
export const AI_PROGRAM_BADGE_SHORT = '✦ От ИИ-тренера';
export const AI_TEMPLATE_ACK_KEY = 'ai_template_disclaimer_ack_v1';
export const PROGRAM_WIZARD_DRAFT_KEY = 'workout_program_wizard_draft_v1';
export const PROGRAM_WIZARD_DRAFT_TTL_MS = 30 * 24 * 60 * 60 * 1000;
