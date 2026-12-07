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
