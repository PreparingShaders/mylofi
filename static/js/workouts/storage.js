/**
 * Local persistence for the workout screen: the active session cache, the
 * completed/cancelled session copies that survive a reload, the closed-session
 * tombstones, and the cached AI plan/verdict per session.
 *
 * Methods are mixed into the `Workouts` singleton, so `this` and shared state
 * resolve exactly as before.
 */
import { API } from '../api.js';
import { DB } from '../db.js';
import {
    LOCAL_SESSION_KEY,
    LOCAL_CLOSED_SESSIONS_KEY,
    LOCAL_AI_PLAN_KEY,
    LOCAL_AI_ANALYSIS_KEY,
    LOCAL_SESSION_PLACEHOLDER,
} from './constants.js';

export const storageMethods = {
    getLocalSession() {
        try {
            const raw = localStorage.getItem(LOCAL_SESSION_KEY);
            return raw ? JSON.parse(raw) : null;
        } catch (error) {
            console.warn('[Workouts] Failed to read local session:', error);
            return null;
        }
    },

    getActiveLocalSession() {
        const session = this.getLocalSession();
        return session && session.status === 'active' ? session : null;
    },

    saveLocalSession(session) {
        try {
            localStorage.setItem(LOCAL_SESSION_KEY, JSON.stringify(session));
        } catch (error) {
            console.error('[Workouts] Failed to persist local session:', error);
        }
    },

    // Persists live UI edits of a local session without dropping queued patch payloads
    persistLocalSession(session) {
        const stored = this.getLocalSession();
        if (!stored || stored.key !== session.key) return;
        this.saveLocalSession({ ...stored, name: session.name, exercises: session.exercises });
    },

    /**
     * Auto-save any session (local or server) to localStorage under a
     * session-specific key so progress survives network drops and page reloads.
     * Called on every weight/reps/toggle change so nothing is lost mid-workout.
     */
    autoSaveSession(session) {
        if (!session) return;
        const sessionId = session.isLocal ? session.key : String(session.id);
        if (!sessionId) return;
        try {
            localStorage.setItem(`session_${sessionId}`, JSON.stringify(session));
        } catch (error) {
            console.error('[Workouts] Failed to auto-save session:', error);
        }
    },

    /**
     * Restore a previously auto-saved session from localStorage. Used as a
     * fallback when the server is unreachable on page load / resume.
     */
    restoreSessionFromLocalStorage(sessionId) {
        if (!sessionId) return null;
        try {
            const raw = localStorage.getItem(`session_${sessionId}`);
            return raw ? JSON.parse(raw) : null;
        } catch (error) {
            console.warn('[Workouts] Failed to restore session from localStorage:', error);
            return null;
        }
    },

    clearLocalSession() {
        localStorage.removeItem(LOCAL_SESSION_KEY);
    },

    getLocallyClosedSessions() {
        try {
            const raw = localStorage.getItem(LOCAL_CLOSED_SESSIONS_KEY);
            const parsed = raw ? JSON.parse(raw) : [];
            return Array.isArray(parsed) ? parsed : [];
        } catch (error) {
            return [];
        }
    },

    // Server sessions finished/cancelled while offline must not show as active once back online
    markSessionClosedLocally(sessionId) {
        if (!sessionId) return;
        const closed = this.getLocallyClosedSessions();
        if (!closed.includes(sessionId)) closed.push(sessionId);
        try {
            localStorage.setItem(LOCAL_CLOSED_SESSIONS_KEY, JSON.stringify(closed.slice(-50)));
        } catch (error) {
            console.warn('[Workouts] Failed to persist locally closed sessions:', error);
        }
    },

    isSessionClosedLocally(sessionId) {
        return this.getLocallyClosedSessions().includes(sessionId);
    },

    forgetLocallyClosedSession(sessionId) {
        const closed = this.getLocallyClosedSessions();
        if (!closed.includes(sessionId)) return;
        localStorage.setItem(LOCAL_CLOSED_SESSIONS_KEY, JSON.stringify(closed.filter(id => id !== sessionId)));
    },

    markSessionCompletedLocally(sessionId) {
        this.markSessionClosedLocally(sessionId);
    },

    /**
     * Persist a completed server session to localStorage so its real tonnage and
     * set data survive a completion request that the server never saw (offline,
     * token expiry, network failure). The session can later be re-synced when the
     * connection returns.
     */
    persistCompletedSessionLocally(sessionId, session) {
        if (!sessionId || !session) return;
        try {
            // Use the passed session (already synced from DOM before clearing state)
            const payload = { ...session };
            payload.status = 'completed';
            payload.completed_at = new Date().toISOString();
            payload.duration_seconds = this.getElapsedSeconds(payload);

            // Use consistent string key for both local and server sessions
            const storageKey = `completed_session_${String(sessionId)}`;
            localStorage.setItem(storageKey, JSON.stringify(payload));
            this.markSessionClosedLocally(sessionId);
        } catch (error) {
            console.error('[Workouts] Failed to persist completed session locally:', error);
        }
    },

    markSessionCancelledLocally(sessionId) {
        this.markSessionClosedLocally(sessionId);
    },

    /**
     * Detect and sync completed sessions from localStorage on app load.
     * Tries to sync to server if online, otherwise leaves them for later.
     */
    async recoverCompletedSessions(app) {
        try {
            // Check completed_session_* keys
            const keys = Object.keys(localStorage).filter(k => k.startsWith('completed_session_'));
            await Promise.all(keys.map(async key => {
                const sessionId = key.replace('completed_session_', '');
                const session = JSON.parse(localStorage.getItem(key));
                if (session && session.status === 'completed') {
                    await this.trySyncCompletedSession(app, sessionId, session, key);
                }
            }));

            // ALSO check offline_local_session for completed local sessions
            const localSessionRaw = localStorage.getItem(LOCAL_SESSION_KEY);
            if (localSessionRaw) {
                const localSession = JSON.parse(localSessionRaw);
                if (localSession && localSession.status === 'completed' && localSession.key) {
                    await this.trySyncCompletedSession(app, localSession.key, localSession, LOCAL_SESSION_KEY);
                }
            }
        } catch (err) {
            console.warn('[Workouts] Failed to recover completed sessions:', err);
        }
    },

    // Transform local session to match OfflineSessionSyncRequest schema
    buildOfflineSyncPayload(session) {
        return {
            name: session.name || 'Свободная тренировка',
            client_session_id: session.key || (session.id != null ? String(session.id) : null),
            template_id: session.template_id || null,
            notes: session.notes || null,
            started_at: session.started_at,
            completed_at: session.completed_at,
            duration_seconds: session.duration_seconds || 0,
            exercises: (session.exercises || []).map(ex => {
                const exerciseType = ex.exercise_type || 'weight_reps';
                const cardio = exerciseType !== 'weight_reps';
                return {
                    name: ex.name,
                    catalog_id: ex.catalog_id ?? null,
                    order: ex.order || 0,
                    notes: ex.notes || null,
                    exercise_type: exerciseType,
                    equipment: ex.equipment ?? null,
                    rest_seconds: cardio ? null : (ex.rest_seconds ?? null),
                    superset_group: ex.superset_group ?? null,
                    sets: (ex.sets || []).map(set => ({
                        set_number: set.set_number,
                        weight_kg: cardio ? null : (set.weight_kg ?? null),
                        // Duration-based sets have no repetitions at all; a
                        // strength set without one keeps the historical default.
                        reps: cardio ? null : (set.reps ?? 10),
                        rpe: set.rpe ?? null,
                        is_completed: set.is_completed ?? false,
                        rest_seconds: set.rest_seconds ?? null,
                        rest_time_seconds: set.rest_time_seconds ?? null,
                        duration_seconds: set.duration_seconds ?? null,
                        distance_m: set.distance_m ?? null,
                        incline_percent: set.incline_percent ?? null,
                        resistance_level: set.resistance_level ?? null,
                        calories: set.calories ?? null,
                        avg_heart_rate: set.avg_heart_rate ?? null,
                    })).filter(set => set.set_number > 0)
                };
            }).filter(ex => ex.sets.length > 0)
        };
    },

    // Helper to avoid duplication
    async trySyncCompletedSession(app, sessionId, session, storageKey) {
        const token = app?.state?.tokens?.access;
        if (token && navigator.onLine) {
            // The durable sync queue may already carry this session (free-form
            // completions enqueue sync-offline). Don't create a second copy -
            // the queue will upload it. Also drop any legacy stuck
            // `__local_session__/complete` placeholder so it stops blocking the
            // queue, then fall through and sync via sync-offline below.
            try {
                const key = session.key || sessionId;
                const queue = await API.readQueue();
                // Any queued completion for this session (including the one
                // auto-enqueued by the API layer, which has no
                // offlineSessionKey) means the server already has a request
                // that will close it. Syncing the same data through
                // /sync-offline would create a second workout in history.
                const completionQueued = queue.some((item) => {
                    if (item.method !== 'POST') return false;
                    const endpoint = item.endpoint || '';
                    return endpoint.endsWith('/sync-offline')
                        || endpoint === `/workouts/sessions/${sessionId}/complete`
                        || (item.offlineSessionKey === key && endpoint.endsWith('/complete'));
                });
                if (completionQueued) {
                    return;
                }
                for (const item of queue) {
                    if ((item.endpoint || '').includes(LOCAL_SESSION_PLACEHOLDER)) {
                        await DB.deleteSyncQueue(item.id);
                    }
                }
            } catch (queueError) {
                console.warn('[Workouts] Failed to inspect queue before recovery:', queueError);
            }

            try {
                // Transform session to match backend schema
                const syncPayload = this.buildOfflineSyncPayload(session);

                // Use the sync-offline endpoint that accepts full session data
                const response = await API.post(`/workouts/sessions/sync-offline`, syncPayload, token);
                localStorage.removeItem(storageKey);
                Workouts.forgetLocallyClosedSession(sessionId);
                // Dispatch event so any pending patches in queue get remapped via resolveQueuedItem
                window.dispatchEvent(new CustomEvent('mylofi:local-session-synced', {
                    detail: { sessionId: response.id },
                }));
            } catch (err) {
                console.log('[Workouts] Will retry sync later:', err);
            }
        }
    },

    // AI coaching plan (the pre-workout preview) is cached per session so it
    // survives backgrounding, screen lock and reconnections: the user typed
    // nothing worth losing, but the plan is the coach's answer and should not
    // be re-fetched every time the screen re-appears online.
    persistAiPlan(sessionId, plan) {
        if (!sessionId || !plan) return;
        try {
            localStorage.setItem(`${LOCAL_AI_PLAN_KEY}${sessionId}`, JSON.stringify(plan));
        } catch (err) {
            console.warn('[Workouts] Failed to cache AI plan:', err);
        }
    },

    restoreAiPlan(sessionId) {
        if (!sessionId) return null;
        try {
            const raw = localStorage.getItem(`${LOCAL_AI_PLAN_KEY}${sessionId}`);
            return raw ? JSON.parse(raw) : null;
        } catch (err) {
            console.warn('[Workouts] Failed to read cached AI plan:', err);
            return null;
        }
    },

    forgetAiPlan(sessionId) {
        if (sessionId) {
            try { localStorage.removeItem(`${LOCAL_AI_PLAN_KEY}${sessionId}`); } catch (err) {}
        }
    },

    async clearActiveSessionState(app) {
        // Remember which session was just closed so resolveActiveWorkout() does
        // not restore it from localStorage after a network error.
        // Use the session ID from localStorage if app state is already cleared
        const lastClosedId = app?.state?.currentSessionId
            ?? localStorage.getItem('active_session_id')
            ?? null;
        try {
            if (lastClosedId) {
                localStorage.setItem('last_closed_session_id', String(lastClosedId));
                localStorage.removeItem(`session_${lastClosedId}`);
            }
            localStorage.removeItem('active_session_id');
            localStorage.removeItem('active_workout');
            // A server session cached under LOCAL_SESSION_KEY is just a copy; once
            // it is closed the copy is stale and would resurrect the active card.
            // Local completed sessions are kept for recoverCompletedSessions().
            const cachedRaw = localStorage.getItem(LOCAL_SESSION_KEY);
            if (cachedRaw) {
                const cached = JSON.parse(cachedRaw);
                if (cached && !cached.isLocal) localStorage.removeItem(LOCAL_SESSION_KEY);
            }
        } catch (e) {}
        this.setCurrentSession(null);
        this.restTimerStore?.suspendTicker?.();
        // Single source of truth: also null the app-level mirrors so a later
        // saveState() (navigation/showPage) cannot re-persist the closed
        // session's active_session_id / active_workout and resurrect the card.
        if (app?.state) {
            app.state.currentSessionId = null;
            app.state.activeWorkout = null;
            app.state.workoutScreenDismissed = false;
        }
        // Small delay to ensure localStorage writes complete before any subsequent reads
        await new Promise(r => setTimeout(r, 0));
    },

    // AI verdict/summary (recovery advice, intensity conclusions, etc.) is
    // written by the background analysis task; caching it locally lets the
    // history card and the analysis modal render immediately after a
    // reconnect or background resume, before the read-only endpoint is polled.
    persistAiAnalysis(sessionId, payload) {
        if (!sessionId || !payload) return;
        try {
            localStorage.setItem(`${LOCAL_AI_ANALYSIS_KEY}${sessionId}`, JSON.stringify(payload));
        } catch (err) {
            console.warn('[Workouts] Failed to cache AI analysis:', err);
        }
    },

    restoreAiAnalysis(sessionId) {
        if (!sessionId) return null;
        try {
            const raw = localStorage.getItem(`${LOCAL_AI_ANALYSIS_KEY}${sessionId}`);
            return raw ? JSON.parse(raw) : null;
        } catch (err) {
            console.warn('[Workouts] Failed to read cached AI analysis:', err);
            return null;
        }
    },

    forgetAiAnalysis(sessionId) {
        if (sessionId) {
            try { localStorage.removeItem(`${LOCAL_AI_ANALYSIS_KEY}${sessionId}`); } catch (err) {}
        }
    },
};
