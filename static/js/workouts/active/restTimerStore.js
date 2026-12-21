/**
 * Persisted rest timer engine.
 *
 * The timer is a standalone object saved in localStorage keyed by session, so
 * navigating away, reloading the page or backgrounding the tab never loses it.
 * Absolute `startedAt` / `targetAt` timestamps make the displayed value correct
 * after any amount of interval throttling. This module has no DOM or network
 * dependencies; the workout layer supplies storage, clock and settle callback.
 */

export const REST_TIMER_STORAGE_PREFIX = 'workout_rest_timer_v1:';
export const REST_TIMER_CAP_SECONDS = 1800;
export const REST_TIMER_TICK_MS = 250;

function memoryStorage() {
    const map = new Map();
    return {
        getItem: (key) => (map.has(key) ? map.get(key) : null),
        setItem: (key, value) => { map.set(key, String(value)); },
        removeItem: (key) => { map.delete(key); },
    };
}

function defaultStorage() {
    try {
        if (typeof globalThis !== 'undefined' && globalThis.localStorage) {
            return globalThis.localStorage;
        }
    } catch (error) {
        // Access to localStorage can throw in private mode.
    }
    return memoryStorage();
}

export function sessionKeyOf(session) {
    if (!session) return null;
    if (session.isLocal) return session.key ? String(session.key) : null;
    return session.id != null ? String(session.id) : null;
}

export function findSetInSession(session, setId) {
    if (!session || setId == null) return null;
    for (const exercise of session.exercises || []) {
        for (const set of exercise.sets || []) {
            if (String(set.id) === String(setId)) return { exercise, set };
        }
    }
    return null;
}

export function createRestTimerStore(options = {}) {
    const storage = options.storage || defaultStorage();
    const now = options.now || (() => Date.now());
    const setIntervalFn = options.setInterval || ((fn, ms) => setInterval(fn, ms));
    const clearIntervalFn = options.clearInterval || ((id) => clearInterval(id));

    let state = null;
    let tickHandle = null;
    const listeners = new Set();

    const notify = () => {
        const vm = computeViewModel();
        listeners.forEach((listener) => {
            try {
                listener(vm);
            } catch (error) {
                console.warn('[RestTimerStore] subscriber failed:', error);
            }
        });
    };

    const stopTicker = () => {
        if (tickHandle != null) {
            clearIntervalFn(tickHandle);
            tickHandle = null;
        }
    };

    const startTicker = () => {
        if (tickHandle != null) return;
        tickHandle = setIntervalFn(() => {
            if (!state) {
                stopTicker();
                return;
            }
            notify();
        }, REST_TIMER_TICK_MS);
    };

    const storageKey = (sessionKey) => `${REST_TIMER_STORAGE_PREFIX}${sessionKey}`;

    const save = () => {
        if (!state || !state.sessionKey) return;
        try {
            storage.setItem(storageKey(state.sessionKey), JSON.stringify(state));
        } catch (error) {
            console.warn('[RestTimerStore] Failed to persist timer:', error);
        }
    };

    const removePersisted = (sessionKey) => {
        if (!sessionKey) return;
        try {
            storage.removeItem(storageKey(sessionKey));
        } catch (error) {
            // Best-effort cleanup.
        }
    };

    const stateFromPlan = (plan) => ({
        version: 1,
        sessionKey: plan.sessionKey,
        kind: plan.kind === 'transition' ? 'transition' : 'rest',
        mode: plan.mode === 'stopwatch' ? 'stopwatch' : 'timer',
        ownerSetId: plan.ownerSetId ?? null,
        ownerExerciseId: plan.ownerExerciseId ?? null,
        nextExerciseId: plan.nextExerciseId ?? null,
        nextSetId: plan.nextSetId ?? null,
        startedAt: plan.startedAt ?? now(),
        targetAt: null,
        durationSec: plan.durationSec ?? null,
    });

    const computeState = () => {
        const current = state;
        const currentNow = now();
        if (!current) {
            return {
                active: false,
                hasTimer: false,
                overtime: false,
                progress: 0,
                remainingSeconds: 0,
                elapsedSeconds: 0,
                overtimeSeconds: 0,
                valueSeconds: 0,
                kind: null,
                mode: null,
                state: null,
            };
        }
        const elapsedMs = Math.max(0, currentNow - Number(current.startedAt || currentNow));
        const elapsedSeconds = Math.floor(elapsedMs / 1000);
        if (current.mode === 'stopwatch') {
            return {
                active: true,
                hasTimer: true,
                overtime: false,
                progress: 0,
                remainingSeconds: 0,
                elapsedSeconds,
                overtimeSeconds: 0,
                valueSeconds: elapsedSeconds,
                kind: current.kind,
                mode: 'stopwatch',
                state: current,
            };
        }
        const targetAt = Number(current.targetAt ?? currentNow);
        const remainingMs = targetAt - currentNow;
        if (remainingMs <= 0) {
            const overtimeSeconds = Math.max(0, Math.floor((currentNow - targetAt) / 1000));
            return {
                active: true,
                hasTimer: true,
                overtime: true,
                progress: 100,
                remainingSeconds: 0,
                elapsedSeconds,
                overtimeSeconds,
                valueSeconds: overtimeSeconds,
                kind: current.kind,
                mode: 'timer',
                state: current,
            };
        }
        const durationSec = Number(current.durationSec) || 0;
        const progress = durationSec > 0
            ? Math.min(100, Math.max(0, (elapsedMs / (targetAt - Number(current.startedAt))) * 100))
            : 0;
        return {
            active: true,
            hasTimer: true,
            overtime: false,
            progress,
            remainingSeconds: Math.ceil(remainingMs / 1000),
            elapsedSeconds,
            overtimeSeconds: 0,
            valueSeconds: Math.ceil(remainingMs / 1000),
            kind: current.kind,
            mode: 'timer',
            state: current,
        };
    };

    function computeViewModel() {
        return computeState();
    }

    const settle = () => {
        if (!state) {
            stopTicker();
            return null;
        }
        const previous = state;
        const elapsed = Math.max(0, Math.floor((now() - Number(previous.startedAt || now())) / 1000));
        const capped = Math.min(REST_TIMER_CAP_SECONDS, elapsed);
        state = null;
        stopTicker();
        removePersisted(previous.sessionKey);
        const result = {
            sessionKey: previous.sessionKey,
            ownerSetId: previous.ownerSetId,
            ownerExerciseId: previous.ownerExerciseId,
            nextExerciseId: previous.nextExerciseId,
            nextSetId: previous.nextSetId,
            kind: previous.kind,
            elapsedSeconds: capped,
            rawElapsedSeconds: elapsed,
        };
        try {
            options.onSettle?.(result);
        } catch (error) {
            console.warn('[RestTimerStore] onSettle callback failed:', error);
        }
        notify();
        return result;
    };

    const start = (plan = {}) => {
        if (state) {
            settle();
        }
        if (!plan.sessionKey) return null;
        const durationSec = plan.durationSec != null
            ? Math.max(0, Math.round(Number(plan.durationSec) || 0))
            : null;
        const nextState = stateFromPlan({ ...plan, durationSec });
        if (nextState.mode === 'timer') {
            nextState.targetAt = nextState.startedAt + (durationSec || 0) * 1000;
        } else {
            nextState.targetAt = null;
            nextState.durationSec = null;
        }
        state = nextState;
        save();
        startTicker();
        notify();
        return computeViewModel();
    };

    const cancel = () => {
        const previous = state;
        state = null;
        stopTicker();
        if (previous?.sessionKey) removePersisted(previous.sessionKey);
        notify();
    };

    /** Clear without saving even if another session key is passed. */
    const clearSession = (sessionKey) => {
        if (!sessionKey) {
            cancel();
            return;
        }
        removePersisted(sessionKey);
        if (state && String(state.sessionKey) === String(sessionKey)) {
            state = null;
            stopTicker();
            notify();
        }
    };

    const adjust = (deltaSeconds) => {
        if (!state) return null;
        const delta = Math.round(Number(deltaSeconds) || 0);
        if (!delta) return computeViewModel();
        if (state.mode === 'stopwatch') return computeViewModel();
        const baseTarget = Number(state.targetAt ?? (Number(state.startedAt) + (Number(state.durationSec) || 0) * 1000));
        state.targetAt = baseTarget + delta * 1000;
        if (state.durationSec != null) {
            state.durationSec = Math.max(0, Number(state.durationSec) + delta);
        }
        save();
        notify();
        return computeViewModel();
    };

    /** Re-target a running timer while preserving startedAt (exercise rest edit). */
    const setDuration = (seconds) => {
        if (!state) return null;
        const durationSec = Math.max(0, Math.round(Number(seconds) || 0));
        if (state.mode === 'stopwatch') {
            state.durationSec = durationSec;
        } else {
            state.durationSec = durationSec;
            state.targetAt = Number(state.startedAt) + durationSec * 1000;
        }
        save();
        notify();
        return computeViewModel();
    };

    const changeMode = (mode, fallbackDurationSec = null) => {
        const nextMode = mode === 'stopwatch' ? 'stopwatch' : 'timer';
        if (!state) {
            options.onModeChange?.(nextMode);
            return null;
        }
        if (state.mode === nextMode) return computeViewModel();
        state.mode = nextMode;
        if (nextMode === 'stopwatch') {
            state.targetAt = null;
            state.durationSec = state.durationSec ?? fallbackDurationSec;
        } else {
            const durationSec = Math.max(1, Number(state.durationSec ?? fallbackDurationSec ?? 90));
            state.durationSec = durationSec;
            state.targetAt = Number(state.startedAt) + durationSec * 1000;
        }
        options.onModeChange?.(nextMode);
        save();
        notify();
        return computeViewModel();
    };

    const restore = (session) => {
        const key = sessionKeyOf(session);
        if (!key) return null;
        // Another session's timer must never be shown on this one. The
        // persisted copy stays under its own key so returning restores it.
        if (state && String(state.sessionKey) !== String(key)) {
            state = null;
            stopTicker();
            notify();
        }
        if (session?.status && session.status !== 'active') {
            removePersisted(key);
            return null;
        }
        let stored = null;
        try {
            const raw = storage.getItem(storageKey(key));
            if (raw) stored = JSON.parse(raw);
        } catch (error) {
            stored = null;
        }
        const clearActiveForKey = () => {
            if (state && String(state.sessionKey) === String(key)) {
                state = null;
                stopTicker();
                notify();
            }
        };
        if (!stored || stored.version !== 1 || String(stored.sessionKey) !== String(key)) {
            removePersisted(key);
            clearActiveForKey();
            return null;
        }
        const owner = findSetInSession(session, stored.ownerSetId);
        const validOwner = owner && owner.set?.is_completed;
        const nextFound = stored.nextSetId == null
            ? true
            : (() => {
                const next = findSetInSession(session, stored.nextSetId);
                return next && !next.set?.is_completed;
            })();
        if (!validOwner || !nextFound) {
            removePersisted(key);
            clearActiveForKey();
            return null;
        }
        state = stored;
        startTicker();
        notify();
        return computeViewModel();
    };

    const suspendTicker = () => {
        stopTicker();
    };

    const resumeTicker = () => {
        if (!state) return computeViewModel();
        startTicker();
        notify();
        return computeViewModel();
    };

    const subscribe = (listener) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
    };

    return {
        start,
        settle,
        cancel,
        clearSession,
        adjust,
        setDuration,
        changeMode,
        restore,
        suspendTicker,
        resumeTicker,
        subscribe,
        getViewModel: computeViewModel,
        computeViewModel,
        getState: () => (state ? { ...state } : null),
        isActive: () => Boolean(state),
        removePersisted,
    };
}
