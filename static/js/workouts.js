
import { API } from './api.js';
import { DB } from './db.js';
import { tonnageMethods } from './workouts/tonnage.js';
import { historyMethods } from './workouts/history.js';
import { aiMethods } from './workouts/ai.js';
import { builderMethods } from './workouts/builder.js';
import { storageMethods } from './workouts/storage.js';
import { offlineMethods } from './workouts/offline.js';
import { timerMethods } from './workouts/timer.js';
import { screenMethods } from './workouts/screen.js';
import { frameMethods } from './workouts/frame.js';
import { diaryMethods } from './workouts/diary.js';
import { templateMethods } from './workouts/templates.js';
import { progressMethods } from './workouts/progress.js';
import { dashboardMethods } from './workouts/dashboard.js';

/**
 * Core of the workouts module: the shared singleton state plus the few helpers
 * every screen relies on (HTML escaping, the session transition, the catalog
 * fetch and the workout clock).
 *
 * The rest of the module lives in ./workouts/*.js and is mixed into this object
 * below. Those domains call each other and these helpers through `this`, so the
 * split does not change any of the runtime relationships.
 */
export const Workouts = {
    app: null,
    workoutTimerInterval: null,
    // The session the tracking screen is showing. A backgrounded app has its
    // timers suspended, so the resume handler uses this to wake the timer
    // up without re-rendering the screen.
    currentSession: null,
    recentSessions: [],
    stats: null,

    // Coach plan for the session in progress, { focus, motivation,
    // recommendations } as the /ai/workout-preview response. Kept on the instance
    // rather than on the session object because it describes the workout the user
    // is doing right now and must not survive into the next one.
    aiPlan: null,
    // Whether the set structure of any exercise was changed (add/remove set)
    // during this session - used to prompt for a template update on completion.
    exercisesModified: false,
    // Analysis request in flight: the trigger on the workout card disables
    // itself while the cascade is running, so a second tap cannot spend the
    // weekly allowance twice.
    _aiAnalysisLoading: false,
    isGeneratingPreview: false,
    // Timestamp of the last verdict ask, per session id: the client-side
    // half of the anti-spam, so the trigger stays quiet for half a minute
    // after a press no matter which surface asked.
    _aiAnalysisCooldowns: new Map(),
    // Wall-clock anchor for the session so workout duration travels with
    // completion. Sourced from the server's started_at when available.
    sessionStartTimestamp: null,

    // Rest timer: a count-up stopwatch that runs between two completed sets of
    // a workout. It starts when a set is completed (except the last of an
    // exercise) and stops — saving the elapsed seconds onto that set's
    // rest_time_seconds — when the next set is completed, or when the workout
    // is finished.
    // `activeRestForSetId` is the set the currently-running timer belongs to
    // (the set that was just completed; the elapsed time is its rest period).
    // `restTimerStartTime` is a Date.now() anchor so the displayed value never
    // drifts when the tab is backgrounded — only the interval needs rearming.
    // `lastSavedRestSetId` / `restSavedBySetId` remember the most recent save so
    // unchecking the set that triggered it can undo the written value.
    restTimerInterval: null,
    restTimerStartTime: null,
    // Absolute target timestamp the rest timer is counting down towards.
    // Using an absolute anchor (instead of elapsed-time arithmetic) means the
    // value is correct immediately after a backgrounded/frozen tab resumes,
    // without drift from the interval having been suspended.
    restTimerTargetTimestamp: null,
    // Planned duration in milliseconds — restored alongside the target so
    // the progress bar and save logic keep working on resume.
    restTimerPlannedDuration: null,
    // Dual-mode rest timer: 'timer' (countdown with presets) or
    // 'stopwatch' (count-up). Mode and last-used preset are persisted to
    // localStorage so the user's preference survives across workouts.
    restTimerMode: null,
    restTimerPresetSeconds: null,
    // True when the countdown has reached zero and is now counting overtime.
    restTimerOvertime: false,
    activeRestForSetId: null,
    activeRestExerciseId: null,
    lastSavedRestSetId: null,
    restSavedBySetId: null,
    // Per-exercise auto-start preference for the rest timer. Stored as a Map
    // keyed by exercise id; missing entries default to true (auto-start on).
    restAutoStart: null,
    // Cached completed history sessions, available to computePrevText for
    // dynamically inserted set rows that are added outside of renderWorkoutScreen.
    completedHistorySessions: [],

    // name (lower-case) → catalog row. Used to repair local workouts saved
    // before cardio types existed: their exercises only carry a name, so the
    // type and equipment must be recovered from the catalog before rendering.
    _exerciseMetaByName: null,

    // Timer ID for pollForAiPlan polling, so it can be cancelled on unmount
    _aiPlanPollTimer: null,

    escapeHtml(value) {
        return String(value ?? '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    },

    /**
     * Centralized session state transition. Ensures consistent cleanup and
     * updates across all session changes.
     */
    setCurrentSession(session) {
        this.currentSession = session;
        this.sessionStartTimestamp = session?.started_at ? new Date(session.started_at).getTime() : null;
        if (session?.isLocal) {
            this.restAutoStart = this.restAutoStart || new Map();
        }
    },

    // Fetch the exercise catalog, caching to IndexedDB on success and
    // falling back to the local cache when the network is unavailable.
    async fetchExerciseCatalog(token) {
        try {
            const [meta, exercises] = await Promise.all([
                API.get('/workouts/exercises/meta', token),
                API.get('/workouts/exercises', token),
            ]);
            // Persist to IndexedDB for offline use (best-effort, never blocks the UI)
            try {
                await DB.saveExerciseCatalog(exercises);
                if (meta) await DB.saveExerciseCatalogMeta(meta);
            } catch (cacheError) {
                console.warn('[Workouts] Failed to cache exercise catalog:', cacheError);
            }
            // The name → type/equipment lookup used by session hydration must
            // see the fresh catalog, including renamed or retyped rows.
            this._exerciseMetaByName = this.indexExerciseMeta(exercises);
            return { meta, exercises, fromCache: false };
        } catch (error) {
            console.warn('[Workouts] Exercise catalog fetch failed, trying cache:', error);
            try {
                const [cachedExercises, cachedMeta] = await Promise.all([
                    DB.getExerciseCatalog(),
                    DB.getExerciseCatalogMeta(),
                ]);
                if (cachedExercises && cachedExercises.length > 0) {
                    return {
                        meta: cachedMeta || { muscle_groups: {}, equipment: {} },
                        exercises: cachedExercises,
                        fromCache: true,
                    };
                }
            } catch (cacheError) {
                console.error('[Workouts] Failed to read cached exercise catalog:', cacheError);
            }
            throw error;
        }
    },

    // Catalog rows keyed by lower-cased name. The live catalog is preferred so
    // a cached copy from a pre-cardio build (rows without `exercise_type`)
    // cannot hide the new metrics; the IndexedDB copy is the offline fallback.
    // Returns an empty map rather than throwing: hydration is a best-effort
    // repair.
    async getExerciseMetaByName() {
        if (this._exerciseMetaByName) return this._exerciseMetaByName;

        try {
            const result = await this.fetchExerciseCatalog(this.app?.state?.tokens?.access);
            if (result?.exercises?.length) {
                this._exerciseMetaByName = this.indexExerciseMeta(result.exercises);
                return this._exerciseMetaByName;
            }
        } catch (error) {
            console.warn('[Workouts] Failed to load exercise catalog for hydration:', error);
        }

        let exercises = [];
        try {
            exercises = await DB.getExerciseCatalog();
        } catch (error) {
            console.warn('[Workouts] Failed to read cached exercise catalog:', error);
        }
        this._exerciseMetaByName = this.indexExerciseMeta(exercises || []);
        return this._exerciseMetaByName;
    },

    indexExerciseMeta(exercises) {
        const byName = new Map();
        for (const exercise of exercises || []) {
            const key = String(exercise?.name || '').trim().toLowerCase();
            if (key && !byName.has(key)) byName.set(key, exercise);
        }
        return byName;
    },

    getElapsedSeconds(session) {
        if (!session || !session.started_at) return 0;
        const startTime = new Date(session.started_at).getTime();
        if (isNaN(startTime)) return 0;
        return Math.max(0, Math.floor((Date.now() - startTime) / 1000));
    },
    formatTimer(seconds) {
        const h = Math.floor(seconds / 3600);
        const m = Math.floor((seconds % 3600) / 60);
        const s = Math.floor(seconds % 60);
        if (h > 0) {
            return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
        }
        return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
    },

    startWorkoutTimer(session, elementId = 'workout-timer') {
        // Only clear the workout timer interval — do NOT dismiss the rest timer.
        // The rest timer state survives across re-renders and resumes; dismissing
        // it here would wipe the target timestamp just restored by the caller.
        if (this.workoutTimerInterval) {
            clearInterval(this.workoutTimerInterval);
            this.workoutTimerInterval = null;
        }
        if (!session || !session.started_at) return;

        const startTime = new Date(session.started_at).getTime();
        if (isNaN(startTime)) return;
        const timerEl = document.getElementById(elementId);
        if (!timerEl) return;

        const updateTimer = () => {
            const el = document.getElementById(elementId);
            if (!el) {
                this.stopWorkoutTimer();
                return;
            }
            el.textContent = this.formatTimer(Math.floor((Date.now() - startTime) / 1000));
        };

        updateTimer();
        this.workoutTimerInterval = setInterval(updateTimer, 1000);
    },

    stopWorkoutTimer() {
        if (this.workoutTimerInterval) {
            clearInterval(this.workoutTimerInterval);
            this.workoutTimerInterval = null;
        }
        // Full cleanup of the rest timer on screen unmount: discard any running
        // stopwatch without persisting and clear all timer state so a fresh
        // workout screen starts from a clean slate.
        this.dismissRestTimer();
        // Any RPE popover belongs to the screen that is being replaced.
        this.closeRpePicker();
    },

    /**
     * Full cleanup for the Workouts module. Call on logout, page unload,
     * or when the workout screen is permanently closed.
     */
    destroy() {
        // Stop workout timer
        this.stopWorkoutTimer();
        
        // Cancel any in-flight AI plan polling
        this.cancelAiPlanPoll();
        
        // Release the drum picker's global key listener if it survived.
        this.cleanupDrumPicker();
        // Drop an open RPE popover and its global listeners.
        this.closeRpePicker();
        
        // Clear current session reference
        this.setCurrentSession(null);
    },
};

Object.assign(
    Workouts,
    tonnageMethods,
    historyMethods,
    aiMethods,
    builderMethods,
    storageMethods,
    offlineMethods,
    timerMethods,
    screenMethods,
    frameMethods,
    diaryMethods,
    templateMethods,
    progressMethods,
    dashboardMethods,
);
