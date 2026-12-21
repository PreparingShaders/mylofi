
import { API } from './api.js';
import { DB } from './db.js';
import { tonnageMethods } from './workouts/tonnage.js';
import { historyMethods } from './workouts/history.js';
import { aiMethods } from './workouts/ai.js';
import { builderMethods, setWorkoutBuilderHost } from './workouts/builder.js';
import { storageMethods } from './workouts/storage.js';
import { offlineMethods } from './workouts/offline.js';
import { timerMethods } from './workouts/timer.js';
import { screenMethods } from './workouts/screen.js';
import { frameMethods } from './workouts/frame.js';
import { templateMethods } from './workouts/templates.js';
import { progressMethods } from './workouts/progress.js';
import { dashboardMethods } from './workouts/dashboard.js';
import { ExerciseCatalogStore } from './workouts/exerciseCatalogStore.js';
import { muscleHeroMethods } from './workouts/muscleHero.js';
import { homeMethods } from './workouts/home.js';
import { programMethods } from './workouts/program.js';
import {
    clearChangesState,
    computeSessionChanges,
    ensureChangesState,
    recordChangeEvent,
} from './workouts/active/changes.js';
import { ACTIVE_EXERCISE_KEY_PREFIX } from './workouts/constants.js';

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

    // Active workout UI state (the AI pre-workout plan was removed from the
    // active session; the post-workout analysis in history is unchanged).
    aiPlan: null,
    activeExerciseId: null,
    recommendations: new Map(),
    sessionChanges: [],
    _changesState: null,
    supersetTransitionSeconds: null,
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
    restTimerStore: null,
    _restTimerUnsubscribe: null,
    _lastTimerOvertime: false,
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
        if (session) this.loadRestAutoStartPrefs();
    },

    getActiveExerciseStorageKey(session = this.currentSession) {
        if (!session) return null;
        const key = session.isLocal ? session.key : session.id;
        return key != null ? `${ACTIVE_EXERCISE_KEY_PREFIX}${key}` : null;
    },

    getSavedActiveExerciseId(session = this.currentSession) {
        try {
            const key = this.getActiveExerciseStorageKey(session);
            return key ? localStorage.getItem(key) : null;
        } catch (error) {
            return null;
        }
    },

    saveActiveExerciseId(session, exerciseId) {
        this.activeExerciseId = exerciseId != null ? String(exerciseId) : null;
        try {
            const key = this.getActiveExerciseStorageKey(session);
            if (!key) return;
            if (exerciseId == null) localStorage.removeItem(key);
            else localStorage.setItem(key, String(exerciseId));
        } catch (error) {}
    },

    ensureSessionChangesState(session = this.currentSession) {
        if (!session) return null;
        const key = session.isLocal ? session.key : String(session.id ?? '');
        if (this._changesState?.sessionKey === key) return this._changesState;
        this._changesState = ensureChangesState(window.localStorage, session, key);
        return this._changesState;
    },

    getSessionChanges(session = this.currentSession) {
        const baseline = this.ensureSessionChangesState(session);
        if (!baseline || !session) return [];
        this.sessionChanges = computeSessionChanges(baseline, session);
        return this.sessionChanges;
    },

    recordSessionChangeEvent(event) {
        const session = this.currentSession;
        if (!session) return;
        const key = session.isLocal ? session.key : String(session.id ?? '');
        this.ensureSessionChangesState(session);
        if (this._changesState) {
            const events = Array.isArray(this._changesState.events) ? this._changesState.events : [];
            events.push({ ...event, at: Date.now() });
            this._changesState.events = events.slice(-100);
        }
        recordChangeEvent(window.localStorage, key, event);
        this.sessionChanges = this.getSessionChanges(session);
    },

    clearSessionChangesState(session = this.currentSession) {
        const key = session ? (session.isLocal ? session.key : String(session.id ?? '')) : null;
        if (key) clearChangesState(window.localStorage, key);
        this._changesState = null;
        this.sessionChanges = [];
    },

    // Fetch the exercise catalog through the shared store used by ExercisePicker
    // too (live fetch -> IndexedDB save -> offline fallback).
    async fetchExerciseCatalog(token) {
        const result = await ExerciseCatalogStore.load(token);
        const exercises = Array.isArray(result.exercises) ? result.exercises : [];
        // The name → type/equipment lookup used by session hydration must see
        // the fresh catalog, including renamed or retyped rows.
        this.indexExerciseMeta(exercises);
        return result;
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
                this.indexExerciseMeta(result.exercises);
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
        this.indexExerciseMeta(exercises || []);
        return this._exerciseMetaByName;
    },

    indexExerciseMeta(exercises) {
        const byName = new Map();
        const byId = new Map();
        for (const exercise of exercises || []) {
            const key = String(exercise?.name || '').trim().toLowerCase();
            if (key && !byName.has(key)) byName.set(key, exercise);
            if (exercise?.id != null) byId.set(String(exercise.id), exercise);
        }
        this._exerciseMetaByName = byName;
        this._exerciseMetaById = byId;
        return byName;
    },

    async getExerciseMetaById() {
        if (this._exerciseMetaById) return this._exerciseMetaById;
        await this.getExerciseMetaByName();
        return this._exerciseMetaById || new Map();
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
        // The rest timer is persisted per session and must survive leaving the
        // screen; only the UI ticker is suspended here.
        this.teardownRestTimerUi();
        this.closeRpePicker();
    },

    /**
     * Full cleanup for the Workouts module. Call on logout, page unload,
     * or when the workout screen is permanently closed.
     */
    destroy() {
        this.stopWorkoutTimer();
        this.teardownRestTimerUi();
        this.cancelAiPlanPoll();
        this.cleanupDrumPicker();
        this.closeRpePicker();
        this.stopProgramWatch?.();
        this.closeStartSheet?.();
        this.closeManualPlanSheet?.();
        this.closeBuildModal?.();
        this._restSettingsSheet?.close?.();
        this._reorderSheet?.remove?.();
        this._reorderSheet = null;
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
    templateMethods,
    progressMethods,
    dashboardMethods,
    muscleHeroMethods,
    homeMethods,
    programMethods,
);
setWorkoutBuilderHost(Workouts);
