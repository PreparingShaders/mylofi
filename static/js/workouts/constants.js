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
