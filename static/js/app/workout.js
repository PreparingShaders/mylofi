/**
 * Workout tracking screen and the resume path: resolving the active workout
 * (server, local offline session, localStorage fallback), opening the screen and
 * bringing the app back after the browser froze it — without re-rendering the
 * view, so typed weights, the carousel position and the timer survive.
 *
 * Methods are mixed into the `App` singleton, so `this.state` and the sibling
 * helpers resolve exactly as before.
 */
import { API } from '../api.js';
import { Workouts } from '../workouts.js';
import { SyncEngine } from '../sync.js';

// How long a resume is considered to be the same resume. The app comes back
// through `visibilitychange` and through `focus`, and both fire within a
// fraction of a second of each other.
const RESUME_DEBOUNCE_MS = 1000;

export const workoutMethods = {
    async renderWorkoutScreenSafe(sessionId) {
        if (!sessionId) return;
        if (window.Workouts && typeof window.Workouts.renderWorkoutScreen === 'function') {
            let id = sessionId;
            if (typeof id === 'string') {
                if (id.startsWith('local-')) {
                    id = id;
                } else if (!isNaN(parseInt(id))) {
                    id = parseInt(id);
                }
            }
            try {
                await window.Workouts.renderWorkoutScreen(this.elements.pageContent, this, id);
            } catch (e) {
                console.warn('[App] Failed to auto-resume workout session:', e);
            }
        }
    },

    /**
     * Whether the workout tracking screen is the view on top.
     *
     * The tracking screen is the one view whose state must never be lost:
     * it holds the weights and reps the user typed, the scroll position of
     * the exercise carousel and the running timer. Every re-render of the
     * page throws all of that away, so the resume handler asks this
     * question before it touches anything.
     */
    isWorkoutScreenOpen() {
        return !!this.elements.pageContent?.querySelector('#workout-container');
    },

    /**
     * Resolve the active workout with retry logic to handle DB replication lag.
     *
     * The server may return a session that was just completed but hasn't been
     * marked as COMPLETED in the read replica yet. Retry a few times with
     * exponential backoff to wait for the status to propagate.
     */
    async resolveActiveWorkout() {
        const token = this.state.tokens?.access || null;

        // Приоритетная блокировка воскрешения сессии: если last_closed_session_id
        // совпадает с текущим ID сессии (или текущий ID отсутствует), сессия
        // была только что завершена/отменена офлайн и физически не может быть
        // восстановлена из любого локального кеша.
        const currentSessionId = this.state.currentSessionId;
        const lastClosedId = localStorage.getItem('last_closed_session_id');
        if (lastClosedId && (String(currentSessionId) === String(lastClosedId) || !currentSessionId)) {
            localStorage.removeItem('active_session_id');
            localStorage.removeItem('active_workout');
            if (currentSessionId) localStorage.removeItem(`session_${currentSessionId}`);
            console.log('[App] resolveActiveWorkout blocked: session closed locally, returning null');
            return null;
        }

        let serverSession = null;

        // Retry logic for DB replication lag
        let retries = 5;
        let delay = 300;
        while (retries > 0) {
            try {
                serverSession = await API.getFresh('/workouts/sessions/active', token);
                break;
            } catch (error) {
                console.warn('[App] Active workout lookup failed:', error);
                break;
            }

            // If we got a session but it's not ACTIVE, wait and retry
            if (serverSession && serverSession.status !== 'active') {
                console.log(`[App] Server session status is "${serverSession.status}", retrying after ${delay}ms... (${retries} retries left)`);
                await new Promise(r => setTimeout(r, delay));
                retries--;
                delay = Math.min(delay * 1.5, 2000);
                continue;
            }
            break;
        }

        // If server returns a session that is not ACTIVE after retries, treat as null.
        if (serverSession && serverSession.status !== 'active') {
            console.log(`[App] Server session status is "${serverSession.status}" after retries, ignoring`);
            serverSession = null;
        }

        // A workout started offline lives only in the local storage until
        // the queue syncs it, so both sides are consulted.
        const localSession = Workouts.getActiveLocalSession();
        let active = serverSession;
        let isLocal = false;
        if (!active) {
            active = localSession;
            isLocal = !!active;
        } else if (active.id && Workouts.isSessionClosedLocally(active.id)) {
            // Completed or cancelled offline and not yet replayed on the
            // server: the local decision wins.
            active = null;
        }

        // Fallback: restore a server session previously auto-saved to
        // localStorage when the server is unreachable (network drop mid-workout).
        // Do NOT restore a session the user just completed/cancelled offline —
        // it is recorded in last_closed_session_id.
        if (!active && this.state.currentSessionId) {
            const lastClosedId = localStorage.getItem('last_closed_session_id');
            if (lastClosedId && lastClosedId === String(this.state.currentSessionId)) {
                console.log('[App] Skipping localStorage restore: session was just closed locally');
            } else {
                const restored = Workouts.restoreSessionFromLocalStorage(this.state.currentSessionId);
                if (restored) {
                    console.log('[App] Restored session from localStorage due to server unreachable:', restored.id);
                    active = restored;
                    isLocal = false;
                }
            }
        }

        if (!active) return null;
        return {
            sessionId: active.isLocal ? active.key : active.id,
            session: active,
            isLocal,
        };
    },

    /**
     * Bring the app back after it was in the background.
     *
     * Single flight: `visibilitychange` and `focus` both report the same
     * resume, and only one of them may run the sequence.
     */
    async handleAppResume(source = 'resume') {
        if (this._resumePromise) return this._resumePromise;
        this._resumePromise = this.runAppResume(source)
            .catch((error) => console.warn('[App] Resume handling failed:', error))
            .finally(() => {
                this._resumePromise = null;
            });
        return this._resumePromise;
    },

    /**
     * The resume sequence itself.
     *
     * A backgrounded tab is frozen by the browser and the socket it held is
     * usually gone, so the resume re-establishes the channel and the
     * session. What it does NOT do is re-render the view: the page the
     * user left is the page they come back to, and the workout tracking
     * screen keeps the values they typed, the position of the carousel and
     * the running timer.
     */
    async runAppResume(source) {
        // A resume is reported by several events in a row; the second one
        // must not start a second sequence.
        const now = Date.now();
        if (now - this._lastResumeAt < RESUME_DEBOUNCE_MS) {
            console.log(`[App] Resume already handled, ignoring "${source}"`);
            return;
        }
        this._lastResumeAt = now;

        if (this.state.currentScreen !== 'main' || !this.state.tokens?.access) return;

        // If the sync engine already flagged the session as invalid (e.g.
        // a 401 on /auth/refresh), don't waste more requests — the user has
        // already been redirected to the landing screen.
        if (SyncEngine.authFailed) return;

        console.log(`[App] App resumed (${source})`);

        // A backgrounded tab can have its socket suspended or dropped by the
        // mobile browser; reconnecting is cheap and the channel heals itself.
        this.connectRealtime();

        // WebSocket 'open' event will trigger flush when connected
        // Just rearm workout timer if on workout screen
        if (this.isWorkoutScreenOpen()) {
            this.rearmWorkoutTimer();
        }
        
        if (!await this.ensureSessionAlive()) return;

        // The active workout is looked up before anything is rendered: the
        // server knows whether a session is still running, and the local
        // storage knows about the ones that were started offline.
        const active = await this.resolveActiveWorkout();

        if (this.isWorkoutScreenOpen()) {
            if (!active) {
                // The session was completed or cancelled elsewhere - the
                // tracking screen is stale, so fall back to the dashboard.
                console.log('[App] The active workout is gone, leaving the tracking screen');
                this.state.currentSessionId = null;
                this.state.activeWorkout = null;
                this.state.workoutScreenDismissed = false;
                this.saveState();
                this.renderPage('workouts');
                return;
            }

            if (this.isSameActiveSession(active)) {
                // The very same workout is on screen: the DOM stays exactly
                // as it is, and the timer is woken up.
                this.rearmWorkoutTimer(active.session);
                return;
            }

            if (this.state.workoutScreenDismissed) {
                // The user closed the workout on purpose - do not pull them back.
                return;
            }

            // Another workout is running now: the tracking screen is
            // re-rendered for it, still without leaving the page.
            console.log('[App] Another workout is active, switching the tracking screen');
            await this.openWorkoutScreen(active);
            return;
        }

        // The tracking screen is not on top, so the page the user is on
        // stays exactly as it is. The only exception is the workout
        // dashboard with a running workout: the tracking screen is then
        // opened, the same way a cold start opens it.
        if (!active) return;
        if (this.state.currentPage !== 'workouts') return;
        if (this.state.workoutScreenDismissed) return;
        await this.openWorkoutScreen(active);
    },

    /**
     * Open the tracking screen of a workout.
     *
     * The dashboard is skipped on purpose: it would flash up in between and
     * the scroll position of the exercise carousel would be lost.
     */
    async openWorkoutScreen(active) {
        if (active.isLocal) {
            this.state.activeWorkout = this.localWorkoutMarker();
        }
        this.markPageActive('workouts');
        this.saveState();
        await Workouts.renderWorkoutScreen(this.elements.pageContent, this, active.sessionId);
    },

    /**
     * Whether two session references point at the same workout.
     *
     * A server session is a number and a session started offline is a
     * string key, so they are compared as text.
     */
    sameSession(a, b) {
        if (a == null || b == null) return false;
        return String(a) === String(b);
    },

    /**
     * Whether the workout on screen is the one that is still running.
     *
     * A workout started offline keeps its local key until the server knows
     * the session, so the two sides have to be compared through the local
     * session as well - otherwise a synced workout would look like a
     * different one and the tracking screen would be re-rendered.
     */
    isSameActiveSession(active) {
        if (!active) return false;
        if (this.sameSession(active.sessionId, this.state.currentSessionId)) return true;

        const localSession = Workouts.getActiveLocalSession();
        if (!localSession) return false;
        if (active.isLocal) {
            return this.sameSession(localSession.key, active.sessionId);
        }
        // The workout was started offline and has been synced since: the
        // local key and the server id point at the same workout.
        return !!localSession.remoteSessionId
            && this.sameSession(localSession.remoteSessionId, active.sessionId);
    },

    /**
     * Wake the workout timer up after the app was frozen.
     *
     * A backgrounded tab has its timers throttled or suspended by the
     * browser, so the interval that ticks the elapsed time is not running
     * any more. The tick itself is computed from the start of the session,
     * so restarting the interval is enough to get the right value back.
     */
     rearmWorkoutTimer(session = null) {
        if (!this.isWorkoutScreenOpen()) return;
        const active = session || Workouts.currentSession;
        if (!active) return;
        // startWorkoutTimer → stopWorkoutTimer → dismissRestTimer clears the
        // rest timer state, so snapshot it here and restore after so the
        // count-down target survives the resume.
        const savedRestTimer = {
            restTimerStartTime: Workouts.restTimerStartTime,
            restTimerTargetTimestamp: Workouts.restTimerTargetTimestamp,
            restTimerPlannedDuration: Workouts.restTimerPlannedDuration,
            activeRestForSetId: Workouts.activeRestForSetId,
            lastSavedRestSetId: Workouts.lastSavedRestSetId,
            restSavedBySetId: Workouts.restSavedBySetId,
        };
        Workouts.startWorkoutTimer(active);
        // Restore the snapshot dismissed by stopWorkoutTimer
        Workouts.restTimerStartTime = savedRestTimer.restTimerStartTime;
        Workouts.restTimerTargetTimestamp = savedRestTimer.restTimerTargetTimestamp;
        Workouts.restTimerPlannedDuration = savedRestTimer.restTimerPlannedDuration;
        Workouts.activeRestForSetId = savedRestTimer.activeRestForSetId;
        Workouts.lastSavedRestSetId = savedRestTimer.lastSavedRestSetId;
        Workouts.restSavedBySetId = savedRestTimer.restSavedBySetId;
        Workouts.rearmRestTimer();
    },

    /**
     * The marker of a workout that was started offline, if there is one.
     *
     * The marker is what tells a cold start that a workout is still
     * running, so it has to survive every navigation.
     */
    localWorkoutMarker() {
        const localSession = Workouts.getActiveLocalSession();
        if (!localSession) return null;
        return { isLocal: true, key: localSession.key };
    },
};
