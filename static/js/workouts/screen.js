/**
 * Workout tracking screen: the previous-set hints, set rows and their events,
 * the session carousel and exercise track, the reorder sheet, the weight/reps
 * drum picker and the completion countdown.
 *
 * Methods are mixed into the `Workouts` singleton, so `this` and shared state
 * (currentSession, app, rest timer helpers) resolve exactly as before.
 */
import { API } from '../api.js';
import { Components, escapeHtml } from '../components.js';
import { ExercisePicker } from './exercisePicker.js';
import { decorateZoneSvg, exerciseZonePreviewHtml, fitZonePreviewSvgs, muscleZoneThumbHtml, zoneEntryForExercise } from './muscleIcon.js';
import { resolveBodyMapGender } from './bodyMapGender.js';
import {
    buildRestPlan,
    getComboNextExerciseId,
    getComboRoundInfo,
    getExerciseProgress,
    getExerciseRestSeconds,
    getNextIncompleteExercise,
    getWorkoutProgress,
    pickInitialExerciseId,
} from './active/setSequence.js';
import { buildSessionRecommendations, computeRecommendation, pickTargetReps } from './active/recommendation.js';
import {
    addToCombo,
    COMBO_GROUPS,
    deleteExerciseFromSession,
    getComboGroupMembers,
    normalizeComboOrder,
    removeFromCombo,
    reorderSessionBlocks,
    replaceExerciseInLocalSession,
} from './active/exerciseActions.js';
import { openReorderSheet } from './active/reorderSheet.js';
import { formatChangesList } from './active/changes.js';
import {
    AI_START_ICON,
    applyDrumWeightDeltaTenths,
    CAROUSEL_GAP_PX,
    DRUM_ITEM_HEIGHT,
    DRUM_PRESETS,
    DRUM_REPS_MAX,
    DRUM_TENTHS,
    DRUM_WEIGHT_MAX,
    DRUM_WEIGHT_MAX_TENTHS,
    formatDrumPresetLabel,
    LOCK_ICON,
    SET_ADVANCE_DELAY_MS,
    SET_DIM,
    SET_NUMBER_IDLE,
    SET_SAVED_FLASH_MS,
    TEMP_SET_ID_BASE,
    TOGGLE_BASE,
    TOGGLE_COMPLETED,
    TOGGLE_UNCOMPLETED,
} from './constants.js';

// Cardio sets are measured in time and distance. Seconds and metres are the
// stored units; the row shows minutes and kilometres, so every conversion lives
// here instead of being spread across the render and event code.
const CARDIO_TYPES = new Set(['duration_only', 'duration_distance']);
const RESISTANCE_EQUIPMENT = new Set([
    'bike',
    'elliptical',
    'rower',
    'stair_climber',
    'air_bike',
    'ski_erg',
    'skillmill',
]);

const isCardioExercise = (exercise) => CARDIO_TYPES.has(exercise?.exercise_type || '');

const cardioSeconds = (set) => Number(set?.duration_seconds) || 0;
const cardioMeters = (set) => Number(set?.distance_m) || 0;

const formatClock = (seconds) => {
    const total = Math.max(0, Math.round(Number(seconds) || 0));
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    return h > 0
        ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
        : `${m}:${String(s).padStart(2, '0')}`;
};

const formatKm = (meters) => {
    const km = (Number(meters) || 0) / 1000;
    if (km <= 0) return '';
    return `${Number(km.toFixed(2))} км`;
};

const formatPace = (seconds, meters) => {
    if (!seconds || !meters) return '';
    const paceSeconds = Math.round(seconds / (meters / 1000));
    return `${formatClock(paceSeconds)} /км`;
};

const cardioSetText = (set) => {
    const parts = [];
    const clock = formatClock(cardioSeconds(set));
    if (cardioSeconds(set) > 0) parts.push(clock);
    const km = formatKm(cardioMeters(set));
    if (km) parts.push(km);
    const pace = formatPace(cardioSeconds(set), cardioMeters(set));
    if (pace) parts.push(pace);
    return parts.join(' · ');
};

const cardioSummaryText = (exercise) => {
    const sets = exercise?.sets || [];
    const seconds = sets.reduce((sum, set) => sum + cardioSeconds(set), 0);
    const meters = sets.reduce((sum, set) => sum + cardioMeters(set), 0);
    if (!seconds && !meters) return 'Всего: —';
    const parts = [];
    if (seconds) parts.push(formatClock(seconds));
    if (meters) parts.push(formatKm(meters));
    const pace = formatPace(seconds, meters);
    if (pace) parts.push(`темп ${pace}`);
    return `Всего: ${parts.join(' · ')}`;
};

// Which model column each editable field writes, and how its DOM value maps to
// the stored unit. Duration is typed in minutes, distance in kilometres.
const SET_FIELD_MODEL = {
    weight: 'weight_kg',
    reps: 'reps',
    rpe: 'rpe',
    duration: 'duration_seconds',
    distance: 'distance_m',
    incline: 'incline_percent',
    resistance: 'resistance_level',
    calories: 'calories',
    heart_rate: 'avg_heart_rate',
};

const parseSetField = (field, raw, durationUnit = 'minutes') => {
    const text = String(raw ?? '').trim();
    if (field === 'duration') {
        const value = parseFloat(text);
        if (isNaN(value) || value <= 0) return null;
        return durationUnit === 'seconds' ? Math.round(value) : Math.round(value * 60);
    }
    if (field === 'distance') {
        const km = parseFloat(text);
        return isNaN(km) || km <= 0 ? null : Math.round(km * 1000);
    }
    if (field === 'weight' || field === 'incline') {
        const value = parseFloat(text);
        return isNaN(value) ? null : value;
    }
    const value = parseInt(text, 10);
    return isNaN(value) ? null : value;
};

const minutesValue = (set) => {
    if (!cardioSeconds(set)) return '';
    return Number((cardioSeconds(set) / 60).toFixed(1));
};

const secondsValue = (set) => {
    if (!cardioSeconds(set)) return '';
    return Math.round(cardioSeconds(set));
};

const kmValue = (set) => {
    if (!cardioMeters(set)) return '';
    return Number((cardioMeters(set) / 1000).toFixed(2));
};

const drumClampTenths = (tenths) => Math.min(DRUM_WEIGHT_MAX_TENTHS, Math.max(0, Math.round(tenths)));
const drumTenthsToWeight = (tenths) => drumClampTenths(tenths) / 10;
const drumWeightToTenths = (weight) => drumClampTenths((Number(weight) || 0) * 10);
const drumWholeFromTenths = (tenths) => Math.floor(drumClampTenths(tenths) / 10);
const drumTenthsFromTenths = (tenths) => drumClampTenths(tenths) % 10;

// Global keydown handler installed while the drum picker sheet is open.
let DRUM_KEYDOWN_HANDLER = null;

export const screenMethods = {
    // Shared previous-set text computation from completed history sessions.
    // Used by both the initial render and dynamic set insertion so "ПРЕД." values match.
    computePrevText(exercise, setIndex, completedHistorySessions) {
        let prevText = '\u2014';
        const sortedSessions = [...(completedHistorySessions || [])].sort((a, b) => new Date(b.started_at) - new Date(a.started_at));
        const prevSession = sortedSessions.find(s =>
            s.id !== this.currentSession?.id &&
            (s.exercises || []).some(e => e.name.trim().toLowerCase() === exercise.name.trim().toLowerCase())
        );
        if (prevSession) {
            const pastEx = (prevSession.exercises || []).find(e => e.name.trim().toLowerCase() === exercise.name.trim().toLowerCase());
            if (pastEx) {
                const pastSets = [...(pastEx.sets || [])].sort((a, b) => a.set_number - b.set_number);
                const pastSet = pastSets.find(s => s.set_number === setIndex + 1) || pastSets[setIndex];
                if (pastSet && CARDIO_TYPES.has(pastEx.exercise_type || '')) {
                    const text = cardioSetText(pastSet);
                    if (text) prevText = text;
                } else if (pastSet && pastSet.weight_kg != null && pastSet.reps != null) {
                    const w = pastSet.weight_kg;
                    const r = pastSet.reps;
                    prevText = w > 0 ? `${w}\u00d7${r}` : `${r} повт.`;
                }
            }
        }
        return prevText;
    },

    // Bind all events for a single set row (shared by initial render and dynamic insert):
    // drum picker, weight/reps persistence, and set completion toggle.
    bindSetRowEvents(row, session, exercise, app) {
        if (!row) return;
        const isLocal = session ? this.isLocalSession(session) : false;
        const token = app?.state?.tokens?.access;
        const exerciseType = exercise?.exercise_type || 'weight_reps';
        const isCardio = CARDIO_TYPES.has(exerciseType);
        const DEBOUNCE_MS = 400;
        const pendingTimers = new Map();

        // Every editable field of the row: weight/reps/rpe for strength,
        // time/distance/incline/resistance/calories/heart rate for cardio.
        const inputs = row.querySelectorAll('[data-field]');

        // --- Persistence handlers (input/change/blur) ---
        const applyLocalValue = (input) => {
            const r = input.closest('[data-set-id]');
            if (!r) return null;
            const setId = parseInt(r.dataset.setId);
            const field = input.dataset.field;
            const modelKey = SET_FIELD_MODEL[field];
            if (!modelKey) return null;
            const value = parseSetField(field, input.value, input.dataset.durationUnit || 'minutes');

            if (session) {
                const sessionSet = this.findSetInSession(session, setId);
                if (sessionSet) {
                    sessionSet[modelKey] = value;
                    if (isCardio) {
                        this.updateCardioSummaryUI(session);
                        this.updateCardioPaceUI(r, sessionSet);
                    }
                    this.updateWorkoutMetricsUI(session);
                }
            }
            return { row: r, setId, field, modelKey, value };
        };

        const propagateWeightReps = (r, weightVal, repsVal) => {
            const exerciseContainer = r.closest('[data-exercise-id]');
            if (!exerciseContainer) return;
            const rows = exerciseContainer.querySelectorAll('.set-row[data-set-id]');
            let foundCurrent = false;
            for (const otherRow of rows) {
                if (foundCurrent) {
                    const nextWeightInput = otherRow.querySelector('[data-field="weight"]');
                    const nextRepsInput = otherRow.querySelector('[data-field="reps"]');
                    const weightEmpty = !nextWeightInput || !nextWeightInput.value || parseFloat(nextWeightInput.value) === 0;
                    const repsEmpty = !nextRepsInput || !nextRepsInput.value || parseInt(nextRepsInput.value) === 0;
                    if (weightEmpty && repsEmpty) {
                        if (nextWeightInput && weightVal != null) {
                            nextWeightInput.value = weightVal;
                        }
                        if (nextRepsInput && repsVal != null) {
                            nextRepsInput.value = repsVal;
                        }
                        const nextSetId = parseInt(otherRow.dataset.setId);
                        const patch = {};
                        if (weightVal != null) patch.weight_kg = weightVal;
                        if (repsVal != null) patch.reps = repsVal;
                        if (session) {
                            const nextSessionSet = this.findSetInSession(session, nextSetId);
                            if (nextSessionSet) {
                                if (weightVal != null) nextSessionSet.weight_kg = weightVal;
                                if (repsVal != null) nextSessionSet.reps = repsVal;
                            }
                        }
                        if (isLocal && session) {
                            this.persistLocalSession(session);
                            this.recordLocalSetPatch(session.key, nextSetId, patch);
                        } else if (token && this.isRealSetId(nextSetId)) {
                            API.patch(`/workouts/sets/${nextSetId}`, patch, token).catch(() => {});
                        }
                    }
                }
                if (otherRow === r) foundCurrent = true;
            }
        };

        // Detect the "first filled set" — the earliest set in this exercise where
        // both weight AND reps are non-empty. Returns the row element or null.
        const findFirstFilledSet = (exerciseContainer) => {
            const rows = exerciseContainer.querySelectorAll('.set-row[data-set-id]');
            for (const otherRow of rows) {
                const w = otherRow.querySelector('[data-field="weight"]');
                const rp = otherRow.querySelector('[data-field="reps"]');
                if (w && w.value && rp && rp.value) return otherRow;
            }
            return null;
        };

        const persistSet = async (input) => {
            const parsed = applyLocalValue(input);
            if (!parsed) return;
            const { row: r, setId, field, modelKey, value } = parsed;

            if (field === 'weight' || field === 'reps') {
                const exerciseContainer = r.closest('[data-exercise-id]');
                const firstFilled = exerciseContainer ? findFirstFilledSet(exerciseContainer) : null;
                if (firstFilled && firstFilled === r) {
                    const wInput = r.querySelector('[data-field="weight"]');
                    const rpInput = r.querySelector('[data-field="reps"]');
                    propagateWeightReps(r,
                        wInput && wInput.value ? parseFloat(wInput.value) : null,
                        rpInput && rpInput.value ? parseInt(rpInput.value) : null);
                }
            }

            if (isLocal && session) {
                this.persistLocalSession(session);
                this.recordLocalSetPatch(session.key, setId, { [modelKey]: value });
                this.autoSaveSession(session);
                return;
            }

            // Auto-save server sessions to localStorage so progress survives
            // network drops mid-workout.
            if (session) {
                this.autoSaveSession(session);
            }

            if (app?.ensureFreshToken) await app.ensureFreshToken();
            try {
                await API.patch(`/workouts/sets/${setId}`, { [modelKey]: value }, token);
            } catch (err) {
                if (!err?.offlineQueued) app?.showToast(err.message || 'Ошибка сохранения', 'error');
            }
        };

        const scheduleSave = (input, immediate) => {
            const r = input.closest('[data-set-id]');
            if (!r) return;
            const key = `${r.dataset.setId}:${input.dataset.field}`;

            const run = () => {
                pendingTimers.delete(key);
                return persistSet(input);
            };

            const existing = pendingTimers.get(key);
            if (existing) {
                clearTimeout(existing);
                pendingTimers.delete(key);
            }

            if (immediate) {
                run();
            } else {
                pendingTimers.set(key, setTimeout(run, DEBOUNCE_MS));
            }
        };

        inputs.forEach(input => {
            input.addEventListener('input', () => applyLocalValue(input));
            input.addEventListener('change', () => scheduleSave(input, false));
            input.addEventListener('blur', () => scheduleSave(input, true));
        });

        // --- Drum picker handlers ---
        inputs.forEach(input => {
            if (input.dataset.field !== 'weight' && input.dataset.field !== 'reps') return;
            const openPicker = (e) => {
                e?.preventDefault();
                // Completed sets stay editable: correcting a weight or rep count
                // should not force an uncheck/recheck that restarts the rest timer.
                input.blur();
                this.openDrumPicker(input, { app });
            };
            input.addEventListener('click', openPicker);
            input.addEventListener('keydown', (e) => {
                if (e.key === 'Enter' || e.key === ' ') openPicker(e);
            });
        });

        // --- RPE picker ---
        const rpeButton = row.querySelector('[data-action="rpe-picker"]');
        if (rpeButton) {
            rpeButton.addEventListener('click', (e) => {
                e.stopPropagation();
                this.openRpePicker(rpeButton, { app });
            });
        }

        // --- Cardio "Доп." block: optional calories and average heart rate ---
        const extraBtn = row.querySelector('[data-action="toggle-cardio-extra"]');
        if (extraBtn) {
            extraBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                const panel = row.querySelector('[data-cardio-extra]');
                if (!panel) return;
                const visible = panel.classList.toggle('hidden') === false;
                extraBtn.setAttribute('aria-expanded', String(visible));
            });
        }

        // --- Toggle set completion handler ---
        const toggleBtn = row.querySelector('[data-action="toggle-set"]');
        if (toggleBtn) {
            toggleBtn.addEventListener('click', async (e) => {
                e.stopPropagation();
                const button = e.currentTarget;
                const setId = parseInt(row.dataset.setId, 10);
                if (isNaN(setId)) return;

                // Read every editable field of this row, so a cardio set sends
                // its time/distance and a strength set keeps sending weight/reps.
                const fieldPayload = {};
                row.querySelectorAll('[data-field]').forEach(inp => {
                    const modelKey = SET_FIELD_MODEL[inp.dataset.field];
                    if (!modelKey) return;
                    fieldPayload[modelKey] = parseSetField(
                        inp.dataset.field,
                        inp.value,
                        inp.dataset.durationUnit || 'minutes',
                    );
                });

                const wasCompleted = button.dataset.completed === 'true';
                const isCompleted = !wasCompleted;

                const applyToggleState = (completed) => {
                    if (session) {
                        const sessionSet = this.findSetInSession(session, setId);
                        if (sessionSet) {
                            Object.assign(sessionSet, fieldPayload);
                            sessionSet.is_completed = completed;
                            if (!completed) sessionSet.rest_time_seconds = null;
                            if (isCardio) this.updateCardioSummaryUI(session);
                        }
                        this.updateWorkoutMetricsUI(session);
                    }
                    if (completed) {
                        button.dataset.completed = 'true';
                        button.className = TOGGLE_BASE + ' ' + TOGGLE_COMPLETED;
                        button.textContent = '\u2713';
                        row.classList.add('is-completed');
                        row.querySelector('[data-set-number]')?.classList.add(...SET_DIM);
                        row.querySelectorAll('input').forEach(inp => inp.classList.add(...SET_DIM));
                        row.querySelectorAll('label').forEach(lbl => lbl.classList.add(...SET_DIM));
                        button.disabled = false;
                    } else {
                        button.dataset.completed = 'false';
                        button.className = TOGGLE_BASE + ' ' + TOGGLE_UNCOMPLETED;
                        row.classList.remove('is-completed');
                        const setNumberSpan = row.querySelector('[data-set-number]');
                        setNumberSpan?.classList.remove(...SET_DIM);
                        setNumberSpan?.classList.add(SET_NUMBER_IDLE);
                        row.querySelectorAll('input').forEach(inp => inp.classList.remove(...SET_DIM));
                        row.querySelectorAll('label').forEach(lbl => lbl.classList.remove(...SET_DIM));
                        button.textContent = '\u2713';
                        button.disabled = false;
                    }
                };

                button.disabled = true;
                button.textContent = '...';
                applyToggleState(isCompleted);

                const store = this.ensureRestTimerStore();
                const activeTimer = store.getState();
                let startedByThisToggle = false;
                if (isCompleted) {
                    this.flashSetSaved(row);
                    const found = session ? this.findExerciseOfSet(session, setId) : { exercise: null, set: null };
                    if (found.exercise && found.set) {
                        if (activeTimer && String(activeTimer.ownerSetId) !== String(setId)) {
                            // A new completion settles the previous owner's rest.
                            store.settle();
                        } else if (activeTimer && String(activeTimer.ownerSetId) === String(setId)) {
                            store.cancel();
                        }
                        startedByThisToggle = Boolean(this.startRestTimerForSet(session, found.exercise, found.set));
                        this.scheduleCarouselAdvance(session, row, found.exercise, found.set);
                        if (startedByThisToggle) {
                            const nextIncomplete = (found.exercise.sets || []).find(
                                (candidate) => !candidate.is_completed && String(candidate.id) !== String(setId)
                            );
                            const nextRow = nextIncomplete
                                ? document.querySelector(`.set-row[data-set-id="${nextIncomplete.id}"]`)
                                : null;
                            if (nextRow) this.revealAboveRestBar(nextRow);
                        }
                    }
                } else if (session) {
                    const sessionSet = this.findSetInSession(session, setId);
                    if (sessionSet) sessionSet.rest_time_seconds = null;
                    this.applyRestTimeInline(setId, null);
                    if (activeTimer && String(activeTimer.ownerSetId) === String(setId)) {
                        store.cancel();
                    }
                    this.undoRestTimeSave(session, setId, isLocal, token);
                    this.updateWorkoutMetricsUI(session);
                }

                const payload = { ...fieldPayload, is_completed: isCompleted };
                if (isLocal && session) {
                    this.persistLocalSession(session);
                    this.recordLocalSetPatch(session.key, setId, payload);
                    this.autoSaveSession(session);
                    button.disabled = false;
                    button.textContent = '\u2713';
                    return;
                }

                if (session) this.autoSaveSession(session);

                try {
                    app?._pendingToggleSetIds?.add(setId);
                    if (this.isRealSetId(setId)) {
                        await API.patch(`/workouts/sets/${setId}`, payload, token);
                    }
                } catch (err) {
                    if (err?.offlineQueued) {
                        // Silent: the global network banner reflects offline/syncing status
                    } else {
                        applyToggleState(wasCompleted);
                        if (session) {
                            const sessionSet = this.findSetInSession(session, setId);
                            if (sessionSet && !wasCompleted) sessionSet.rest_time_seconds = null;
                            this.undoRestTimeSave(session, setId, isLocal, token);
                        }
                        const currentTimer = store.getState();
                        if (startedByThisToggle && currentTimer && String(currentTimer.ownerSetId) === String(setId)) {
                            store.cancel();
                        }
                        app?.showToast(err.message || 'Ошибка', 'error');
                    }
                    button.disabled = false;
                    button.textContent = '\u2713';
                } finally {
                    app?._pendingToggleSetIds?.delete(setId);
                }
            });
        }
    },

    // Undo the most recent rest-time save: reverts the rest_time_seconds that was
    // written to `lastSavedRestSetId` when `setId` was completed. Called on
    // uncheck or when a completion PATCH fails after the save already happened.
    undoRestTimeSave(session, setId, isLocal, token) {
        if (this.restSavedBySetId !== setId || !this.lastSavedRestSetId) return;
        const savedSetId = this.lastSavedRestSetId;
        const savedSet = this.findSetInSession(session, savedSetId);
        if (savedSet) {
            savedSet.rest_time_seconds = null;
        }
        if (isLocal && session) {
            this.persistLocalSession(session);
            this.recordLocalSetPatch(session.key, savedSetId, { rest_time_seconds: null });
        } else if (token && this.isRealSetId(savedSetId)) {
            API.patch(`/workouts/sets/${savedSetId}`, { rest_time_seconds: null }, token).catch(() => {});
        }
        this.applyRestTimeInline(savedSetId, null);
        this.lastSavedRestSetId = null;
        this.restSavedBySetId = null;
    },

    // Quick launch transition: a lime burst + "Старт" pill (~650 ms) instead of
    // the old 3-2-1 countdown with a blurred screen. Non-blocking and removed
    // automatically; the screen itself also gets a subtle entrance animation.
    playWorkoutLaunchTransition() {
        document.getElementById('workout-launch-transition')?.remove();
        const overlay = document.createElement('div');
        overlay.id = 'workout-launch-transition';
        overlay.className = 'workout-launch-transition';
        overlay.setAttribute('aria-hidden', 'true');
        overlay.innerHTML = `
            <span class="workout-launch-transition__burst"></span>
            <span class="workout-launch-transition__ring"></span>
            <span class="workout-launch-transition__pill">
                <span class="workout-launch-transition__icon">
                    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M13 2L4.5 13H11l-1 9 8.5-11H12l1-9z"/></svg>
                </span>
                <span class="workout-launch-transition__label">Старт</span>
            </span>
        `;
        document.body.appendChild(overlay);
        setTimeout(() => overlay.remove(), 760);
    },

    async renderCountdown(container, onComplete) {
        this.playWorkoutLaunchTransition();
        onComplete?.();
    },

    // ===== AI workout coach =====

    // Render a single set row's HTML (set row div + optional inline rest time)
    // so it can be reused both in full screen renders and in DOM insertions.
     renderSetRowHtml(set, setIndex, setsArr, prevText, exercise = null) {
        if (isCardioExercise(exercise)) {
            return this.renderCardioSetRowHtml(set, setIndex, setsArr, prevText, exercise);
        }
        return `
            <div class="set-row set-row--grid${set.is_completed ? ' is-completed' : ''}" data-set-id="${set.id}">
                <button type="button"
                        data-action="delete-set"
                        data-set-id="${set.id}"
                        class="set-row__delete"
                        aria-label="Удалить подход">
                    <span aria-hidden="true">✕</span>
                </button>
                <span class="set-row__num ${set.is_completed ? SET_DIM.join(' ') : SET_NUMBER_IDLE}" data-set-number="${set.set_number}">${set.set_number}</span>
                <span class="set-row__prev" title="Прошлый подход">${prevText}</span>
                <div class="set-field set-row__weight">
                    <input type="number" min="0" step="0.1" placeholder="—" inputmode="none" readonly
                           value="${set.weight_kg != null && set.weight_kg > 0 ? set.weight_kg : ''}"
                           class="set-row__input ${set.is_completed ? SET_DIM.join(' ') : ''}"
                           aria-label="Вес подхода ${set.set_number}"
                           data-field="weight">
                </div>
                <div class="set-field set-row__reps">
                    <input type="number" min="1" placeholder="—" inputmode="none" readonly
                           value="${set.reps != null && set.reps > 0 ? set.reps : ''}"
                           class="set-row__input ${set.is_completed ? SET_DIM.join(' ') : ''}"
                           aria-label="Повторения подхода ${set.set_number}"
                           data-field="reps">
                </div>
                <div class="set-field set-row__rpe">
                    <div class="set-rpe">
                        <button type="button" data-action="rpe-picker"
                                class="set-rpe__btn glass-input${set.is_completed ? ' ' + SET_DIM.join(' ') : ''}"
                                aria-haspopup="listbox" aria-expanded="false"
                                aria-label="RPE подхода ${set.set_number}">
                            <span data-rpe-value>${set.rpe != null ? set.rpe : '—'}</span>
                            <svg class="set-rpe__chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>
                        </button>
                        <input type="hidden" data-field="rpe" value="${set.rpe != null ? set.rpe : ''}">
                    </div>
                </div>
                <button data-action="toggle-set" data-completed="${set.is_completed ? 'true' : 'false'}"
                        class="${TOGGLE_BASE} ${set.is_completed ? TOGGLE_COMPLETED : TOGGLE_UNCOMPLETED}">
                    ✓
                </button>
            </div>
            ${set.rest_time_seconds != null && setIndex < setsArr.length - 1 ? this.renderRestTimeInline(set) : ''}
        `;
    },

    // Cardio row: a small header (number, previous result, done) above a tidy
    // two-column field grid, so time/distance and the optional incline or
    // resistance stay aligned instead of floating around the tile.
    renderCardioSetRowHtml(set, setIndex, setsArr, prevText, exercise) {
        const equipment = exercise?.equipment || '';
        const hasDistance = (exercise?.exercise_type || '') === 'duration_distance';
        const durationInSeconds = (exercise?.exercise_type || '') === 'duration_only';
        const showIncline = equipment === 'treadmill' && hasDistance;
        const showResistance = RESISTANCE_EQUIPMENT.has(equipment);
        const dim = set.is_completed ? SET_DIM.join(' ') : '';
        const pace = formatPace(cardioSeconds(set), cardioMeters(set));
        const fieldCount = 2 + (hasDistance ? 1 : 0)
            + (showIncline ? 1 : 0) + (showResistance ? 1 : 0); // time + RPE + optional
        const rpeWide = fieldCount % 2 === 1;
        const fieldClass = `w-full h-9 text-center text-base font-bold rounded-xl glass-input focus:border-primary-500 focus:outline-none ${dim}`;
        const labelClass = 'text-[9px] text-surface-500 uppercase font-semibold text-center';
        const previous = prevText && prevText !== '—'
            ? `<span class="min-w-0 flex-1 truncate text-[10px] font-medium text-surface-500 dark:text-surface-400" title="Прошлый подход">Пред.: ${prevText}</span>`
            : '<span class="flex-1"></span>';
        return `
            <div class="set-row cardio-set flex flex-col gap-1.5 glass p-2 rounded-2xl relative" data-set-id="${set.id}">
                <div class="flex items-center gap-1.5 w-full">
                    <button type="button"
                            data-action="delete-set"
                            data-set-id="${set.id}"
                            class="delete-set-btn-start w-7 h-7 rounded-xl glass text-surface-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 flex-shrink-0 flex items-center justify-center transition-colors"
                            aria-label="Удалить подход">
                        <span class="text-xs font-bold leading-none">✕</span>
                    </button>

                    <span class="font-bold w-6 text-center text-xs ${set.is_completed ? dim : SET_NUMBER_IDLE}" data-set-number="${set.set_number}">${set.set_number}</span>
                    ${previous}

                    <button data-action="toggle-set" data-completed="${set.is_completed ? 'true' : 'false'}"
                            class="${TOGGLE_BASE} ${set.is_completed ? TOGGLE_COMPLETED : TOGGLE_UNCOMPLETED}">
                        ✓
                    </button>
                </div>

                <div class="grid grid-cols-2 gap-1.5 w-full">
                    <div class="set-field flex flex-col gap-1 min-w-0">
                        <label class="${labelClass}">${durationInSeconds ? 'Время, с' : 'Время, мин'}</label>
                        <input type="number" min="0" step="${durationInSeconds ? '1' : '0.5'}" placeholder="—" inputmode="${durationInSeconds ? 'numeric' : 'decimal'}"
                               value="${durationInSeconds ? secondsValue(set) : minutesValue(set)}"
                               class="${fieldClass}"
                               data-field="duration"
                               data-duration-unit="${durationInSeconds ? 'seconds' : 'minutes'}">
                    </div>
                    ${hasDistance ? `
                    <div class="set-field flex flex-col gap-1 min-w-0">
                        <label class="${labelClass}">Дистанция, км</label>
                        <input type="number" min="0" step="0.01" placeholder="—" inputmode="decimal"
                               value="${kmValue(set)}"
                               class="${fieldClass}"
                               data-field="distance">
                    </div>` : ''}

                    ${showIncline ? `
                    <div class="set-field flex flex-col gap-1 min-w-0">
                        <label class="${labelClass}">Наклон, %</label>
                        <input type="number" min="0" max="30" step="0.5" placeholder="—" inputmode="decimal"
                               value="${set.incline_percent != null ? Number(set.incline_percent) : ''}"
                               class="${fieldClass}"
                               data-field="incline">
                    </div>` : ''}
                    ${showResistance ? `
                    <div class="set-field flex flex-col gap-1 min-w-0">
                        <label class="${labelClass}">Сопр.</label>
                        <input type="number" min="0" max="50" step="1" placeholder="—" inputmode="numeric"
                               value="${set.resistance_level != null ? set.resistance_level : ''}"
                               class="${fieldClass}"
                               data-field="resistance">
                    </div>` : ''}

                    <div class="set-field set-field--rpe flex flex-col gap-1 min-w-0${rpeWide ? ' col-span-2' : ''}">
                        <label class="${labelClass}">RPE</label>
                        <div class="set-rpe${rpeWide ? ' mx-auto w-full max-w-[150px]' : ''}">
                            <button type="button" data-action="rpe-picker"
                                    class="set-rpe__btn glass-input${set.is_completed ? ' ' + dim : ''}"
                                    aria-haspopup="listbox" aria-expanded="false"
                                    aria-label="RPE подхода ${set.set_number}">
                                <span data-rpe-value>${set.rpe != null ? set.rpe : '—'}</span>
                                <svg class="set-rpe__chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>
                            </button>
                            <input type="hidden" data-field="rpe" value="${set.rpe != null ? set.rpe : ''}">
                        </div>
                    </div>
                </div>

                <div class="flex items-center gap-2 w-full">
                    <button type="button" data-action="toggle-cardio-extra"
                            class="px-2 h-7 rounded-xl glass text-[10px] font-semibold text-surface-500 hover:text-primary-600 transition-colors"
                            aria-expanded="false">Доп.</button>
                    <span data-cardio-pace class="ml-auto text-[10px] font-semibold text-surface-500 dark:text-surface-400 truncate">${pace ? `темп ${pace}` : ''}</span>
                </div>

                <div data-cardio-extra class="hidden grid grid-cols-2 gap-1.5 w-full">
                    <div class="set-field flex flex-col gap-1 min-w-0">
                        <label class="${labelClass}">Калории</label>
                        <input type="number" min="0" max="10000" step="1" placeholder="—" inputmode="numeric"
                               value="${set.calories != null ? set.calories : ''}"
                               class="${fieldClass}"
                               data-field="calories">
                    </div>
                    <div class="set-field flex flex-col gap-1 min-w-0">
                        <label class="${labelClass}">Пульс, уд/мин</label>
                        <input type="number" min="30" max="250" step="1" placeholder="—" inputmode="numeric"
                               value="${set.avg_heart_rate != null ? set.avg_heart_rate : ''}"
                               class="${fieldClass}"
                               data-field="heart_rate">
                    </div>
                </div>
            </div>
            ${set.rest_time_seconds != null && setIndex < setsArr.length - 1 ? this.renderRestTimeInline(set) : ''}
        `;
    },

    // Resolve the exercise card for an id. The exercise track circles above the
    // carousel also carry `data-exercise-id`, and they come first in the DOM, so
    // a plain `[data-exercise-id="..."]` query picks the circle instead of the
    // card. Every card lookup has to be scoped to `.workout-card`.
    findExerciseCard(exId, root = document) {
        if (!root || exId == null) return null;
        return root.querySelector(`.workout-card[data-exercise-id="${exId}"]`);
    },

    // Insert a single set row into an exercise card with a slide-down animation
    // and keep rest-time lines in sync (the prior last set may now show one).
    insertSetRow(container, exId, set, exercise) {
        const card = this.findExerciseCard(exId, container);
        if (!card) {
            console.warn('[insertSetRow] Exercise card not found for exId:', exId);
            return false;
        }
        const setsContainer = card.querySelector('[data-set-container]') || card.querySelector('.space-y-1\\.5') || card.querySelector('[class*="space-y-"]');
        if (!setsContainer) {
            console.warn('[insertSetRow] Sets container not found for exId:', exId);
            return false;
        }
        const buttons = setsContainer.querySelector('[data-add-set-buttons]');
        if (!buttons) {
            console.warn('[insertSetRow] Add-set button container not found for exId:', exId);
            return false;
        }
        const idx = exercise.sets.length - 1;
        // Compute prevText using the shared helper so it matches the full render
        const prevText = this.computePrevText(exercise, idx, this.completedHistorySessions);
        const wrapper = document.createElement('div');
        wrapper.innerHTML = this.renderSetRowHtml(set, idx, exercise.sets, prevText, exercise);
        const rowEl = wrapper.firstElementChild;
        rowEl.classList.add('set-row-enter');
        buttons.parentNode.insertBefore(rowEl, buttons);
        const prevSet = exercise.sets[exercise.sets.length - 2];
        if (prevSet) {
            this.applyRestTimeInline(prevSet.id, prevSet.rest_time_seconds != null ? prevSet.rest_time_seconds : null);
        }
        // Force reflow before adding 'active'
        rowEl.offsetHeight;
        requestAnimationFrame(() => {
            rowEl.classList.add('active');
            this.revealAboveRestBar(rowEl);
        });
        // bindSetRowEvents attaches drum picker, persistence, and toggle handlers
        this.bindSetRowEvents(rowEl, this.currentSession, exercise, this.app);
        return true;
    },

    // Renumber the visible set numbers within one exercise card after a removal.
    renumberSetRows(card) {
        if (!card) return;
        // The removed row stays in the DOM during its exit animation; it must
        // not consume an index or the next row would jump (1, 2, 3, 5).
        card.querySelectorAll('.set-row[data-set-id]:not(.set-row-exit)').forEach((row, i) => {
            const span = row.querySelector('[data-set-number]');
            if (span) span.textContent = String(i + 1);
        });
    },

    // Remove a single set row with a slide-up animation, then renumber and
    // clear any rest-time line that now sits after the new last set.
    async removeSetRow(card, row, removedSet, exercise) {
        const session = this.currentSession;
        if (!row) {
            this.updateWorkoutMetricsUI(session);
            return;
        }
        row.classList.add('set-row-exit');
        requestAnimationFrame(() => row.classList.add('active'));
        await new Promise(resolve => {
            const handler = () => {
                row.removeEventListener('transitionend', handler);
                resolve();
            };
            row.addEventListener('transitionend', handler);
            setTimeout(handler, 300);
        });
        row.remove();
        const newLast = exercise.sets[exercise.sets.length - 1];
        if (newLast && card) {
            const newLastRow = card.querySelector(`.set-row[data-set-id="${newLast.id}"]`);
            if (newLastRow) this.applyRestTimeInline(newLast.id, null);
        }
        this.renumberSetRows(card);
        this.updateWorkoutMetricsUI(session);
    },

    async renderWorkoutScreen(container, app, sessionId) {
        if (!container) {
            console.error('[Workouts] renderWorkoutScreen: container is null/undefined');
            return;
        }
        this.app = app;
        try {
        const incomingKey = sessionId === undefined || sessionId === null
            ? 'active'
            : String(sessionId);
        const currentKey = this.currentSession
            ? (this.currentSession.isLocal ? this.currentSession.key : String(this.currentSession.id))
            : null;
        const wasSameSession = incomingKey === currentKey;

        this.stopWorkoutTimer();
        // Reset the modified flag when loading a different session (new workout),
        // so the template-update prompt only fires for changes made this run.
        if (!wasSameSession) {
            this.exercisesModified = false;
        }
        let session;
        let historyData = { sessions: [] };
        const localSession = this.getActiveLocalSession();
        const wantsLocal = localSession && (sessionId === localSession.key || !sessionId);

        if (wantsLocal) {
            session = localSession;
            historyData = await API.get('/workouts/history?limit=50', app.state.tokens.access).catch(() => ({ sessions: [] }));
        } else {
            try {
                const url = sessionId ? `/workouts/sessions/${sessionId}` : '/workouts/sessions/active';
                [session, historyData] = await Promise.all([
                    API.get(url, app.state.tokens.access),
                    API.get('/workouts/history?limit=50', app.state.tokens.access).catch(() => ({ sessions: [] }))
                ]);
            } catch (error) {
                console.error('[Workouts] Session/History load error:', error);
                // Mid-workout network drop: fall back to the session auto-saved
                // after the last local edit before giving up on the screen.
                session = this.restoreSessionFromLocalStorage(sessionId) || this.getActiveLocalSession();
                if (!session) {
                    app.showToast('Ошибка загрузки данных', 'error');
                    return;
                }
            }
        }
        if (!session) {
            app.showToast('Нет активной тренировки', 'info');
            return;
        }
        // CRITICAL FIX: Ensure session has exercises — recover from template or
        // local session when the server returns an active session without them.
        // BUT: Allow empty exercises for LOCAL free-form sessions (no template_id)
        // where user adds exercises on the fly.
        const isFreeFormLocal = this.isLocalSession(session) && !session.template_id;
        if ((!session.exercises || session.exercises.length === 0) && !isFreeFormLocal) {
            console.warn('[Workouts] Session has no exercises, attempting recovery...');

            // Try to get exercises from local session if this is a local session
            if (this.isLocalSession(session)) {
                const localSession = this.getActiveLocalSession();
                if (localSession && localSession.exercises && localSession.exercises.length > 0) {
                    session.exercises = localSession.exercises;
                }
            }

            // If still no exercises and session has template_id, load from template
            if ((!session.exercises || session.exercises.length === 0) && session.template_id) {
                try {
                    const template = await API.get(`/workouts/templates/${session.template_id}`, app.state.tokens.access);
                    if (template && template.exercises && template.exercises.length > 0) {
                        session.exercises = template.exercises.map((ex, index) => {
                            const targetSets = Math.max(1, ex.target_sets || 1);
                            const exerciseType = ex.exercise_type || 'weight_reps';
                            const cardio = exerciseType !== 'weight_reps';
                            return {
                                id: ex.id || `temp-${index}`,
                                catalog_id: ex.catalog_id ?? null,
                                name: ex.name,
                                order: ex.order ?? index,
                                target_sets: ex.target_sets || targetSets,
                                target_reps: cardio ? null : (ex.target_reps || 10),
                                target_weight_kg: cardio ? null : (ex.target_weight_kg || 0),
                                target_duration_seconds: ex.target_duration_seconds ?? null,
                                target_distance_m: ex.target_distance_m ?? null,
                                exercise_type: exerciseType,
                                equipment: ex.equipment ?? null,
                                rest_seconds: cardio ? null : (ex.rest_seconds || 90),
                                notes: ex.notes ?? null,
                                sets: Array.from({ length: targetSets }, (_, i) => (cardio ? {
                                    id: `temp-set-${index}-${i}`,
                                    exercise_id: ex.id || `temp-${index}`,
                                    set_number: i + 1,
                                    weight_kg: null,
                                    reps: null,
                                    duration_seconds: ex.target_duration_seconds ?? null,
                                    distance_m: ex.target_distance_m ?? null,
                                    rest_seconds: null,
                                    is_completed: false,
                                } : {
                                    id: `temp-set-${index}-${i}`,
                                    exercise_id: ex.id || `temp-${index}`,
                                    set_number: i + 1,
                                    weight_kg: i === 0 ? (ex.target_weight_kg || 0) : 0,
                                    reps: ex.target_reps || 10,
                                    rest_seconds: ex.rest_seconds || 90,
                                    is_completed: false,
                                })),
                            };
                        });
                    }
                } catch (e) {
                    console.warn('[Workouts] Failed to load template exercises:', e);
                }
            }

            // If the template was deleted (or an empty session somehow
            // exists), still open the tracking screen with the empty state so
            // the user can add exercises or cancel/reset the session.
            if (!session.exercises) {
                session.exercises = [];
            }
        }

        // Allow the empty state for every session: local free-form sessions
        // create it from scratch, and a server session whose template is gone
        // must stay cancellable instead of trapping the user on the home card.
        if (!session.exercises) {
            session.exercises = [];
        }
        // Local workouts saved before the cardio release only carry exercise
        // names, so recover their type/equipment from the catalog before the
        // cards decide between weight/reps and time/distance fields.
        await this.hydrateSessionExerciseMeta(session);
        // Catalog meta (muscle icons/labels) powers the card mini-map and meta line.
        try {
            const catalogResult = await this.fetchExerciseCatalog(app.state.tokens.access);
            this.catalogMeta = catalogResult?.meta || this.catalogMeta || {};
        } catch (error) {
            this.catalogMeta = this.catalogMeta || {};
        }

        app.state.currentSessionId = session.isLocal ? session.key : session.id;
        // The tracking screen is on top again, so the user is inside the
        // workout once more.
        this.setCurrentSession(session);
        if (app.state) app.state.workoutScreenDismissed = false;

        try {
            if (app.saveState) {
                app.saveState();
            }
            localStorage.setItem('active_session_id', String(app.state.currentSessionId));
            if (session.isLocal) {
                localStorage.setItem('active_workout', JSON.stringify({ isLocal: true, key: session.key }));
            }
        } catch (e) {}

        // Anchor the workout duration clock to when the session started, falling
        // back to the local clock for sessions that never got a server timestamp.
        // (setCurrentSession already set sessionStartTimestamp)

        const completedHistorySessions = [...(historyData?.sessions || [])]
            .filter(s => s.status === 'completed')
            .sort((a, b) => new Date(a.started_at) - new Date(b.started_at));
        this.completedHistorySessions = completedHistorySessions;

        const isLocal = this.isLocalSession(session);
        const sessionKey = session.isLocal ? session.key : session.id;
        if (Array.isArray(session.exercises) && session.exercises.length) {
            session.exercises.sort((a, b) => (Number(a.order) || 0) - (Number(b.order) || 0)
                || (Number(a.id) || 0) - (Number(b.id) || 0));
        }

        // Recommendations are deterministic and frozen for this session: once
        // computed for an exercise they are not recomputed after each set.
        const recommendationKey = String(sessionKey);
        if (this._recommendationsSessionKey !== recommendationKey) {
            this.recommendations = new Map();
            this._recommendationsSessionKey = recommendationKey;
        }
        for (const ex of session.exercises || []) {
            if (!this.recommendations.has(String(ex.id))) {
                this.recommendations.set(String(ex.id), computeRecommendation({
                    sessions: completedHistorySessions,
                    exercise: ex,
                    targetReps: pickTargetReps(ex),
                    now: Date.now(),
                    currentSessionId: isLocal ? null : session.id,
                }));
            }
        }

        // Baseline for the end-of-workout "update template?" diff.
        this.ensureSessionChangesState(session);
        const sessionChanges = this.getSessionChanges(session);

        const savedActiveId = this._pendingActiveExerciseId ?? this.getSavedActiveExerciseId(session);
        this._pendingActiveExerciseId = null;
        const initialActiveId = pickInitialExerciseId(session, savedActiveId);
        this.activeExerciseId = initialActiveId;
        this.saveActiveExerciseId(session, initialActiveId);

        await this.preloadMuscleZoneSvgs(session);
        const exerciseCards = (session.exercises || []).map((ex) =>
            this.renderExerciseCardHtml(ex, session, completedHistorySessions)
        ).join('');

        // Cards
        const initialMetrics = this.getWorkoutMetrics(session);
        const initialPercent = initialMetrics.total > 0
            ? Math.round((initialMetrics.completed / initialMetrics.total) * 100)
            : 0;
        const hasExercises = (session.exercises || []).length > 0;
        const finishChangesHtml = this.renderFinishChangesHtml(sessionChanges);
        const completeCard = `
            <div class="workout-card snap-center glass rounded-2xl workout-finish-card${initialPercent === 100 ? ' is-complete' : ''}">
                <div class="workout-finish-card__mark" aria-hidden="true">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M5 13l4 4L19 7"/></svg>
                </div>
                <h3 class="workout-finish-card__title">Готовы завершить?</h3>
                <p class="workout-finish-card__meta" id="workout-finish-meta">${initialMetrics.completed} из ${initialMetrics.total} подходов · ${initialPercent}%</p>
                ${finishChangesHtml}
                <button data-action="complete-workout" data-session-id="${sessionKey}"
                        class="workout-complete-pill btn-press w-full">
                    <span>Завершить тренировку</span>
                </button>
            </div>
        `;
        const emptyCard = `
            <div class="workout-card snap-center glass rounded-2xl workout-empty-card" data-workout-empty>
                <div class="workout-empty-card__icon" aria-hidden="true">+</div>
                <h3 class="workout-empty-card__title">Тренировка пуста</h3>
                <p class="workout-empty-card__text">Добавьте первое упражнение — его можно будет настроить в конструкторе.</p>
                <button type="button" data-action="add-exercise" class="workout-complete-pill btn-press w-full">
                    <span>Добавить упражнение</span>
                </button>
            </div>
        `;
        const allCards = hasExercises ? [...exerciseCards, completeCard] : [emptyCard];

        let html = `
            <div class="p-3 pt-6${!wasSameSession ? ' workout-screen-enter' : ''}" id="workout-container">
                <div class="workout-topbar">
                    <button type="button" data-action="back-to-workouts" class="workout-topbar__icon" aria-label="Назад к тренировкам" title="Назад">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 18l-6-6 6-6"/></svg>
                    </button>
                    <div class="workout-topbar__title">
                        <h2>${this.escapeHtml(session.name || 'Тренировка')}</h2>
                        ${session.program_id != null ? `<span class="workout-topbar__plan">День ${(session.program_day_index ?? 0) + 1} плана</span>` : ''}
                        <span id="workout-progress-text" class="workout-topbar__sub">Сделано ${initialMetrics.completed} из ${initialMetrics.total} · ${initialPercent}%</span>
                    </div>
                    <div class="workout-topbar__actions">
                        <span id="workout-timer" class="workout-topbar__clock">00:00</span>
                        <button type="button" data-action="cancel-workout" data-session-id="${sessionKey}"
                                class="workout-topbar__icon workout-topbar__icon--danger"
                                aria-label="Сбросить тренировку" title="Сбросить тренировку">
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M6 18L18 6M6 6l12 12"/></svg>
                        </button>
                    </div>
                    <div class="workout-topbar__progress" aria-hidden="true">
                        <span id="workout-progress-bar" style="width: ${initialPercent}%"></span>
                    </div>
                </div>

                <div class="workout-track-row">
                    ${this.buildExerciseTrackHtml(session)}
                </div>

                 <div class="flex overflow-x-auto gap-3 pb-4 px-4 workout-carousel" id="carousel">
${allCards.join('')}
              </div>
              ${this.renderPinnedRestBarHtml()}
        `;
        container.innerHTML = html;
        this.applyMuscleHighlights(container, session);

        // Scroll to the active card (saved id, else first incomplete, else finish).
        requestAnimationFrame(() => {
            const carousel = document.getElementById('carousel');
            if (!carousel) return;
            const cards = [...carousel.querySelectorAll('.workout-card')];
            const targetCard = initialActiveId != null
                ? cards.find((card) => String(card.dataset.exerciseId) === String(initialActiveId))
                : cards.find((card) => card.classList.contains('workout-finish-card'));
            if (targetCard) {
                carousel.scrollLeft = targetCard.offsetLeft - (carousel.clientWidth - targetCard.offsetWidth) / 2;
            }
            this.setupCarouselTracking(carousel, session);
            this.updateExerciseTrack(session, { rebuild: false });
        });

        // Event listeners for workout screen
        this.bindWorkoutScreenEvents(container, app, session);
        // Restore the persisted rest timer for this session (if still valid).
        this.restoreRestTimer(session);

        // Start live workout clock (rest timer is independent and persisted).
        this.startWorkoutTimer(session);
        } catch (error) {
            console.error('[Workouts] Workout screen render error:', error);
            container.innerHTML = Components.errorState('Ошибка загрузки тренировки');
        }
    },

    // ===== Active workout card helpers =====

    getExerciseCatalogRow(exercise) {
        if (!exercise) return null;
        if (exercise.catalog_id != null && this._exerciseMetaById) {
            const byId = this._exerciseMetaById.get(String(exercise.catalog_id));
            if (byId) return byId;
        }
        const key = String(exercise.name || '').trim().toLowerCase();
        return this._exerciseMetaByName?.get(key) || null;
    },

    getExerciseTargets(exercise) {
        if (Array.isArray(exercise?.muscle_targets) && exercise.muscle_targets.length) {
            return exercise.muscle_targets;
        }
        if (exercise?.muscle_targets_json) {
            try {
                const parsed = JSON.parse(exercise.muscle_targets_json);
                const list = Array.isArray(parsed) ? parsed : parsed?.targets;
                if (Array.isArray(list)) return list;
            } catch (error) {}
        }
        const catalogRow = this.getExerciseCatalogRow(exercise);
        return Array.isArray(catalogRow?.muscle_targets) ? catalogRow.muscle_targets : [];
    },

    getTargetLabel(target) {
        const meta = this.catalogMeta || {};
        if (!target) return '';
        if (target.region && meta.muscle_regions?.[target.region]?.label) {
            return meta.muscle_regions[target.region].label;
        }
        return meta.muscle_groups?.[target.muscle_group] || target.muscle_group || '';
    },

    async preloadMuscleZoneSvgs(session) {
        this._zoneSvgCache = this._zoneSvgCache || new Map();
        const meta = this.catalogMeta || {};
        const gender = resolveBodyMapGender(this.app);
        const sources = new Set();
        for (const exercise of session?.exercises || []) {
            const targets = this.getExerciseTargets(exercise);
            const entry = zoneEntryForExercise({ ...exercise, muscle_targets: targets }, meta, { gender });
            if (entry?.src && !this._zoneSvgCache.has(entry.src)) sources.add(entry.src);
        }
        if (!sources.size) return;
        await Promise.all([...sources].map(async (src) => {
            try {
                const response = await fetch(src, { credentials: 'same-origin' });
                if (!response.ok) return;
                const text = await response.text();
                const sanitized = text
                    .replace(/<title[\s\S]*?<\/title>\s*/g, '')
                    .replace(/\saria-labelledby="[^"]*"/g, '')
                    .replace(/role="img"/g, 'role="presentation"')
                    .replace('<svg ', '<svg aria-hidden="true" focusable="false" ');
                this._zoneSvgCache.set(src, sanitized);
            } catch (error) {
                // Fallback to the static <img> thumbnail below.
            }
        }));
    },

    applyMuscleHighlights(container, session) {
        if (!container) return;
        const meta = this.catalogMeta || {};
        const exercises = session?.exercises || [];
        const safeAttr = (value) => String(value || '').replace(/["\\]/g, '');
        const targetElements = (svg, target) => {
            if (!target) return [];
            if (target.region) {
                // Region ids are view-specific (e.g. deltoid_anterior exists
                // only on the front view). Never fall back to the whole group:
                // on the back view that would light the posterior deltoid
                // instead of silently skipping the front head.
                const svgRegions = meta.muscle_regions?.[target.region]?.svg_regions
                    || [target.region];
                const result = [];
                svgRegions.forEach((regionId) => {
                    svg.querySelectorAll(`[data-region="${safeAttr(regionId)}"]`).forEach((el) => result.push(el));
                });
                return result;
            }
            return [...svg.querySelectorAll(`[data-muscle="${safeAttr(target.muscle_group)}"] path`)];
        };
        container.querySelectorAll('.workout-card[data-exercise-id]').forEach((card) => {
            const exercise = exercises.find((ex) => String(ex.id) === String(card.dataset.exerciseId));
            if (!exercise) return;
            const targets = this.getExerciseTargets(exercise);
            if (!targets.length) return;
            const svg = card.querySelector('.workout-card__muscle svg');
            if (!svg) return;
            const primary = targets.filter((t) => (t?.role || 'primary') === 'primary');
            const secondary = targets.filter((t) => t?.role === 'secondary');
            primary.forEach((target) => {
                targetElements(svg, target).forEach((el) => el.classList.add('mz-primary-path'));
            });
            secondary.forEach((target) => {
                targetElements(svg, target).forEach((el) => {
                    if (el.closest?.('.muscle-zone__target')) return;
                    if (el.classList.contains('mz-primary-path')) return;
                    el.classList.add('mz-secondary-path');
                });
            });
        });
        fitZonePreviewSvgs(container);
    },

    getExerciseMuscleThumbHtml(exercise, { inlineSvg = true } = {}) {
        const meta = this.catalogMeta || {};
        const gender = resolveBodyMapGender(this.app);
        const targets = this.getExerciseTargets(exercise);
        const probe = { ...exercise, muscle_targets: targets };
        const entry = zoneEntryForExercise(probe, meta, { gender });
        if (!entry) return '';
        const primaryTargets = targets.filter((t) => (t?.role || 'primary') === 'primary');
        const secondaryTargets = targets.filter((t) => t?.role === 'secondary');
        const primaryLabel = [...new Set(primaryTargets.map((t) => this.getTargetLabel(t)).filter(Boolean))].join(', ')
            || entry.label || '';
        const secondaryLabel = [...new Set(secondaryTargets.map((t) => this.getTargetLabel(t)).filter(Boolean))].join(', ');
        const title = [
            primaryLabel,
            secondaryLabel ? `Синергисты: ${secondaryLabel}` : '',
        ].filter(Boolean).join(' · ');
        if (inlineSvg) {
            const svgText = this._zoneSvgCache?.get(entry.src);
            if (svgText) {
                const decorated = decorateZoneSvg(svgText, targets, meta);
                return `<span class="workout-card__muscle workout-card__muscle--svg" title="${this.escapeHtml(title)}">${decorated}</span>`;
            }
        }
        const thumb = muscleZoneThumbHtml(entry, { className: 'workout-card__muscle-thumb' });
        return `<span class="workout-card__muscle" title="${this.escapeHtml(title)}">${thumb}</span>`;
    },

    getExerciseMetaParts(exercise) {
        const meta = this.catalogMeta || {};
        const catalogRow = this.getExerciseCatalogRow(exercise);
        const equipmentKey = exercise?.equipment || catalogRow?.equipment || '';
        const equipmentLabel = meta.equipment?.[equipmentKey] || equipmentKey || '';
        if (isCardioExercise(exercise)) {
            return {
                role: '',
                parts: ['Кардио', equipmentLabel].filter(Boolean),
            };
        }
        const targets = this.getExerciseTargets(exercise);
        const primaryTargets = targets.filter((t) => (t?.role || 'primary') === 'primary');
        const first = primaryTargets[0] || targets[0] || null;
        const groupKey = first?.muscle_group
            || (exercise?.notes ? String(exercise.notes).split('/')[0].trim() : null);
        const groupLabel = meta.muscle_groups?.[groupKey] || groupKey || '';
        const extraPrimary = primaryTargets.length > 1 ? ` +${primaryTargets.length - 1}` : '';
        const roleLabel = first && first.role === 'secondary' ? 'Вспомогательная' : 'Основная';
        return {
            role: roleLabel,
            parts: [`${groupLabel}${extraPrimary}`.trim(), equipmentLabel].filter(Boolean),
        };
    },

    getExerciseMetaLine(exercise) {
        const { role, parts } = this.getExerciseMetaParts(exercise);
        return [role, ...parts].filter(Boolean).join(' · ');
    },

    getExerciseMetaHtml(exercise) {
        const { role, parts } = this.getExerciseMetaParts(exercise);
        const chunks = [];
        if (role) {
            const roleClass = role === 'Вспомогательная'
                ? 'workout-card__meta-role workout-card__meta-role--secondary'
                : 'workout-card__meta-role';
            chunks.push(`<span class="${roleClass}">${this.escapeHtml(role)}</span>`);
        }
        parts.forEach((part) => {
            chunks.push(`<span>${this.escapeHtml(part)}</span>`);
        });
        return chunks.join('<span class="workout-card__meta-sep" aria-hidden="true">·</span>');
    },

    getExerciseLegendHtml(exercise, secondaryLabels = []) {
        const primaryLabels = [...new Set(
            this.getExerciseTargets(exercise)
                .filter((t) => (t?.role || 'primary') === 'primary')
                .map((t) => this.getTargetLabel(t))
                .filter(Boolean)
        )];
        const hasSecondary = secondaryLabels.length > 0;
        return `
            <div class="ep-zone-legend workout-card__legend">
                <span class="ep-zone-legend__item" title="Основные: ${this.escapeHtml(primaryLabels.join(', ') || '—')}">
                    <span class="ep-zone-legend__dot ep-zone-legend__dot--primary"></span>Основные
                </span>
                ${hasSecondary ? `
                    <span class="ep-zone-legend__item" title="Синергисты: ${this.escapeHtml(secondaryLabels.join(', '))}">
                        <span class="ep-zone-legend__dot ep-zone-legend__dot--secondary"></span>Синергисты
                    </span>
                ` : ''}
            </div>
        `;
    },

    formatKgValue(value) {
        if (value == null || !Number.isFinite(Number(value))) return '';
        return Number(Number(value).toFixed(2)).toString().replace('.', ',');
    },

    renderRecommendationChart(values, exerciseId) {
        const nums = (values || []).map(Number).filter((v) => Number.isFinite(v));
        if (nums.length < 2) return '';
        const width = 300;
        const height = 56;
        const padX = 8;
        const padTop = 7;
        const padBottom = 9;
        const min = Math.min(...nums);
        const max = Math.max(...nums);
        const range = max - min || 1;
        const pts = nums.map((value, index) => ({
            x: padX + (index / (nums.length - 1)) * (width - padX * 2),
            y: height - padBottom - ((value - min) / range) * (height - padTop - padBottom),
        }));
        const line = pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');
        const area = `${line} L${pts[pts.length - 1].x.toFixed(1)} ${height} L${pts[0].x.toFixed(1)} ${height} Z`;
        const last = pts[pts.length - 1];
        const safeId = String(exerciseId).replace(/[^a-zA-Z0-9_-]/g, '_');
        const gradId = `rec-chart-grad-${safeId}`;
        const gridLines = [0.22, 0.5, 0.78].map((fraction) => {
            const y = padTop + (height - padTop - padBottom) * fraction;
            return `<line x1="${padX}" y1="${y.toFixed(1)}" x2="${width - padX}" y2="${y.toFixed(1)}" stroke="currentColor" stroke-opacity="0.10" stroke-width="1" vector-effect="non-scaling-stroke"/>`;
        }).join('');
        return `
            <div class="exercise-rec__chart" role="img" aria-label="График динамики e1RM по тренировкам">
                <div class="exercise-rec__chart-head">
                    <span>Динамика e1RM</span>
                    <span class="exercise-rec__chart-last tabular-nums">≈ ${this.formatKgValue(nums[nums.length - 1])} кг</span>
                </div>
                <svg viewBox="0 0 ${width} ${height}" preserveAspectRatio="none" aria-hidden="true">
                    <defs>
                        <linearGradient id="${gradId}" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0%" stop-color="currentColor" stop-opacity="0.26"/>
                            <stop offset="100%" stop-color="currentColor" stop-opacity="0"/>
                        </linearGradient>
                    </defs>
                    ${gridLines}
                    <path d="${area}" fill="url(#${gradId})"/>
                    <path d="${line}" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>
                    <circle cx="${last.x.toFixed(1)}" cy="${last.y.toFixed(1)}" r="3" fill="currentColor" stroke="var(--ws-bg, #18181b)" stroke-width="1.5"/>
                </svg>
            </div>
        `;
    },

    renderRecommendationHtml(exercise, recommendation) {
        if (isCardioExercise(exercise) || recommendation?.applicable === false) return '';
        const rec = recommendation || { status: 'no_data', weightKg: null, reps: pickTargetReps(exercise), deltaKg: 0, sparkline: [] };
        const hasWeight = rec.status !== 'no_data' && rec.weightKg != null;
        const arrow = !hasWeight ? '—' : (rec.deltaKg > 0 ? '↗' : (rec.deltaKg < 0 ? '↓' : '→'));
        const trendClass = hasWeight && rec.deltaKg > 0 ? 'is-up' : (hasWeight && rec.deltaKg < 0 ? 'is-down' : 'is-flat');
        const valueText = hasWeight
            ? `${this.formatKgValue(rec.weightKg)} кг × ${rec.reps}`
            : 'Нет истории';
        return `
            <div class="exercise-rec" data-rec-for="${exercise.id}" data-rec-status="${this.escapeHtml(rec.status || 'no_data')}">
                <div class="exercise-rec__main">
                    <span class="exercise-rec__arrow ${trendClass}" aria-hidden="true">${arrow}</span>
                    <span class="exercise-rec__value tabular-nums">${valueText}</span>
                    ${hasWeight ? `<button type="button" class="exercise-rec__apply" data-action="apply-recommendation" data-ex-id="${exercise.id}">Подставить</button>` : ''}
                </div>
                ${this.renderRecommendationChart(rec.sparkline, exercise.id)}
            </div>
        `;
    },

    renderExerciseCardHtml(ex, session, completedHistorySessions) {
        const cardio = isCardioExercise(ex);
        const exercises = session?.exercises || [];
        const substitutedBy = exercises.find((other) => String(other.substituted_for_id) === String(ex.id));
        const replacesExercise = ex.substituted_for_id != null
            ? exercises.find((other) => String(other.id) === String(ex.substituted_for_id))
            : null;
        const comboInfo = getComboRoundInfo(session, ex);
        const comboGroup = ex.superset_group || null;
        const rec = this.recommendations.get(String(ex.id));
        const secondaryLabels = [...new Set(
            this.getExerciseTargets(ex)
                .filter((t) => t?.role === 'secondary')
                .map((t) => this.getTargetLabel(t))
                .filter(Boolean)
        )];
        const muscleThumb = this.getExerciseMuscleThumbHtml(ex);
        // Same visual language as the exercise picker: the dot legend belongs
        // to the muscle illustration. Without an illustration (no catalog
        // meta yet) fall back to the plain synergist line so the info is kept.
        const legendHtml = muscleThumb
            ? this.getExerciseLegendHtml(ex, secondaryLabels)
            : (secondaryLabels.length
                ? `<div class="workout-card__synergists" title="Синергисты: ${this.escapeHtml(secondaryLabels.join(', '))}">Синергисты: ${this.escapeHtml(secondaryLabels.join(', '))}</div>`
                : '');
        const sets = ex.sets || [];
        const setsHtml = sets.map((set, setIndex, setsArr) => {
            const prevText = this.computePrevText(ex, setIndex, completedHistorySessions);
            return this.renderSetRowHtml(set, setIndex, setsArr, prevText, ex);
        }).join('');
        return `
            <div class="workout-card snap-center glass rounded-3xl${comboGroup ? ` combo-card combo--${comboGroup}` : ''}"
                 data-exercise-id="${ex.id}"
                 ${comboGroup ? `data-superset-group="${comboGroup}"` : ''}
                 data-has-history="${(rec?.sparkline || []).length > 0 ? 'true' : 'false'}">
                <div class="workout-card__head">
                    ${muscleThumb}
                    <div class="workout-card__title-block">
                        <h3 class="workout-card__title" data-exercise-name title="${this.escapeHtml(ex.name)}">${this.escapeHtml(ex.name)}</h3>
                        <div class="workout-card__meta">${this.getExerciseMetaHtml(ex)}</div>
                        ${legendHtml}
                    </div>
                    <button type="button" data-action="open-exercise-menu" data-ex-id="${ex.id}"
                            class="workout-card__tool" aria-label="Настройки упражнения" title="Настройки упражнения">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.87-.34 1.7 1.7 0 0 0-1 1.54V21a2 2 0 1 1-4 0v-.09a1.7 1.7 0 0 0-1.11-1.54 1.7 1.7 0 0 0-1.87.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.7 1.7 0 0 0 4.6 15a1.7 1.7 0 0 0-1.54-1H3a2 2 0 1 1 0-4h.09A1.7 1.7 0 0 0 4.6 8.9a1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.7 1.7 0 0 0 8.96 4.6H9a1.7 1.7 0 0 0 1-1.54V3a2 2 0 1 1 4 0v.09a1.7 1.7 0 0 0 1 1.54 1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.7 1.7 0 0 0-.34 1.87v.05a1.7 1.7 0 0 0 1.54 1H21a2 2 0 1 1 0 4h-.09a1.7 1.7 0 0 0-1.51 1z"/></svg>
                    </button>
                </div>
                ${comboInfo ? `<div class="workout-card__combo-badge combo--${this.escapeHtml(comboInfo.group)}">СУПЕР-СЕТ ${this.escapeHtml(comboInfo.group)} · круг ${comboInfo.round} из ${comboInfo.totalRounds}</div>` : ''}
                ${substitutedBy ? `<div class="workout-card__replace-note">Заменено на «${this.escapeHtml(substitutedBy.name)}»</div>` : ''}
                ${replacesExercise ? `<div class="workout-card__replace-note">Замена: «${this.escapeHtml(replacesExercise.name)}»</div>` : ''}
                ${this.renderRecommendationHtml(ex, rec)}
                ${cardio ? '' : `
                <div class="set-table-head" aria-hidden="true">
                    <span></span><span>#</span><span>ПРЕД.</span><span>ВЕС</span><span>ПОВТ</span><span>RPE</span><span></span>
                </div>`}
                <div class="space-y-1.5 set-rows" data-set-container>
                    ${setsHtml}
                    <div class="flex items-center justify-between gap-2 pt-1.5" data-add-set-buttons>
                        <button type="button" data-action="add-set" data-ex-id="${ex.id}"
                                class="workout-card__add-set">
                            <span>+</span><span>Добавить подход</span>
                        </button>
                    </div>
                </div>
                ${cardio ? `<div class="pt-1.5 pl-1 text-[11px] font-semibold text-sky-600 dark:text-sky-300" data-cardio-summary>${cardioSummaryText(ex)}</div>` : ''}
            </div>
        `;
    },

    renderFinishChangesHtml(changes) {
        const list = changes || [];
        if (!list.length) return '';
        const lines = formatChangesList(list);
        if (!lines.length) return '';
        return `
            <div class="workout-finish-changes" data-finish-changes>
                <div class="workout-finish-changes__title">Изменить шаблон?</div>
                <ul class="workout-finish-changes__list">
                    ${lines.map((line) => `<li>${this.escapeHtml(line)}</li>`).join('')}
                </ul>
            </div>
        `;
    },

    setupCarouselTracking(carousel, session) {
        this._carouselTrackingCleanup?.();
        let rafId = null;
        let settleTimer = null;
        const readActive = () => {
            const cards = [...carousel.querySelectorAll('.workout-card')];
            if (!cards.length) return;
            const center = carousel.scrollLeft + carousel.clientWidth / 2;
            let closest = null;
            let bestDistance = Infinity;
            for (const card of cards) {
                const cardCenter = card.offsetLeft + card.offsetWidth / 2;
                const distance = Math.abs(cardCenter - center);
                if (distance < bestDistance) {
                    bestDistance = distance;
                    closest = card;
                }
            }
            const nextId = closest?.dataset.exerciseId ?? null;
            this.setActiveExercise(nextId, session);
        };
        const scheduleRead = () => {
            if (rafId != null) return;
            rafId = requestAnimationFrame(() => {
                rafId = null;
                readActive();
            });
            clearTimeout(settleTimer);
            settleTimer = setTimeout(() => {
                settleTimer = null;
                readActive();
            }, 140);
        };
        carousel.addEventListener('scroll', scheduleRead, { passive: true });
        carousel.addEventListener('scrollend', scheduleRead);
        if (typeof window !== 'undefined' && 'onscrollend' in window) {
            // Scrollend is supported and handled above; no extra fallback needed.
        }
        this._carouselTrackingCleanup = () => {
            if (rafId != null) cancelAnimationFrame(rafId);
            clearTimeout(settleTimer);
            carousel.removeEventListener('scroll', scheduleRead);
            carousel.removeEventListener('scrollend', scheduleRead);
        };
        readActive();
    },

    setActiveExercise(exerciseId, session = this.currentSession) {
        const normalized = exerciseId != null ? String(exerciseId) : null;
        this.activeExerciseId = normalized;
        this.saveActiveExerciseId(session, normalized);
        const track = document.getElementById('exercise-track-circles');
        if (!track) return;
        let activeCircle = null;
        track.querySelectorAll('[data-exercise-id]').forEach((circle) => {
            const isActive = normalized != null && String(circle.dataset.exerciseId) === normalized;
            circle.classList.toggle('active', isActive);
            circle.setAttribute('aria-current', String(isActive));
            if (isActive) activeCircle = circle;
        });
        this.centerActiveTrackCircle(activeCircle);
    },

    centerActiveTrackCircle(activeCircle = null) {
        const track = document.getElementById('exercise-track-circles');
        if (!track) return;
        const circle = activeCircle || track.querySelector('.exercise-track-circle.active');
        if (!circle) return;
        const scroller = track.closest('.exercise-track-indicator') || track.parentElement;
        if (!scroller) return;
        const trackRect = scroller.getBoundingClientRect();
        const circleRect = circle.getBoundingClientRect();
        const offset = circleRect.left - trackRect.left - (trackRect.width / 2 - circleRect.width / 2);
        if (Math.abs(offset) > 4) scroller.scrollBy({ left: offset, behavior: 'smooth' });
    },

    getWorkoutMetrics(session) {
        let total = 0;
        let completed = 0;
        let tonnage = 0;
        let cardioSeconds = 0;
        let cardioMeters = 0;
        (session.exercises || []).forEach(ex => {
            const cardio = (ex.exercise_type || 'weight_reps') !== 'weight_reps';
            (ex.sets || []).forEach(set => {
                total += 1;
                if (set.is_completed) {
                    completed += 1;
                    tonnage += (set.weight_kg || 0) * (set.reps || 0);
                }
                if (cardio) {
                    cardioSeconds += Number(set.duration_seconds) || 0;
                    cardioMeters += Number(set.distance_m) || 0;
                }
            });
        });
        return { total, completed, tonnage, cardioSeconds, cardioMeters };
    },

    // Compact tonnage trend for the merged exercise module. The full sparkline
    // component carries a header, dates and a label; the card only needs the
    // shape, the last value and the direction, all in a 64x24 box.
    renderExerciseDynamics(points) {
        const values = (points || [])
            .map(p => typeof p === 'number' ? p : Number(p?.value ?? p))
            .filter(v => Number.isFinite(v) && v > 0);

        if (values.length === 0) {
            return '<span class="exercise-module__empty">Нет истории</span>';
        }

        const min = Math.min(...values);
        const max = Math.max(...values);
        const range = max - min || 1;
        const width = 64;
        const height = 24;
        const pad = 3;
        const coords = values.map((value, index) => ({
            x: values.length > 1
                ? pad + (index / (values.length - 1)) * (width - pad * 2)
                : width / 2,
            y: height - pad - ((value - min) / range) * (height - pad * 2),
        }));

        const line = coords
            .map((point, index) => `${index === 0 ? 'M' : 'L'}${point.x.toFixed(1)} ${point.y.toFixed(1)}`)
            .join(' ');
        const lastPoint = coords[coords.length - 1];
        const area = `${line} L${lastPoint.x.toFixed(1)} ${height} L${coords[0].x.toFixed(1)} ${height} Z`;
        const last = values[values.length - 1];
        const previous = values.length > 1 ? values[values.length - 2] : last;
        const delta = last - previous;
        const trend = delta > 0.5 ? '↑' : delta < -0.5 ? '↓' : '→';
        const trendClass = delta > 0.5 ? 'is-up' : delta < -0.5 ? 'is-down' : 'is-flat';

        return `
            <svg class="exercise-mini-spark" viewBox="0 0 ${width} ${height}" preserveAspectRatio="none" aria-hidden="true">
                <path d="${area}" fill="currentColor" opacity="0.12"/>
                <path d="${line}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>
                <circle cx="${lastPoint.x.toFixed(1)}" cy="${lastPoint.y.toFixed(1)}" r="1.8" fill="currentColor"/>
            </svg>
            <span class="exercise-module__trend ${trendClass}">${this.formatTonnage(last)} ${trend}</span>
        `;
    },

    formatTonnage(value) {
        const n = Number(value) || 0;
        if (n >= 1000) {
            return `${(Math.round((n / 1000) * 10) / 10).toFixed(1).replace(/\.0$/, '')} т`;
        }
        return `${Math.round(n)} кг`;
    },

    findSetInSession(session, setId) {
        for (const ex of (session.exercises || [])) {
            const set = (ex.sets || []).find(s => s.id === setId);
            if (set) return set;
        }
        return null;
    },

    findExerciseOfSet(session, setId) {
        for (const ex of (session.exercises || [])) {
            const set = (ex.sets || []).find(s => s.id === setId);
            if (set) return { exercise: ex, set };
        }
        return { exercise: null, set: null };
    },

    // ===== Exercise Track Indicator (circles) =====

    // Returns the index of the first exercise that still has incomplete sets,
    // i.e. the exercise the user is currently working on. Falls back to the
    // last exercise when everything is done.
    findActiveExerciseIndex(session) {
        const exercises = session.exercises || [];
        for (let i = 0; i < exercises.length; i++) {
            const sets = exercises[i].sets || [];
            if (sets.length > 0 && sets.some(s => !s.is_completed)) {
                return i;
            }
        }
        return exercises.length - 1;
    },

    // Compute the circle state for a single exercise.
    // Returns one of: 'complete', 'active', 'partial', 'empty'
    getExerciseTrackState(exercise) {
        const sets = exercise.sets || [];
        const total = sets.length;
        if (total === 0) return 'empty';
        const completed = sets.filter(s => s.is_completed).length;
        if (completed === total) return 'complete';
        if (completed > 0) return 'partial';
        return 'empty';
    },

    getSortedExercises(session = this.currentSession) {
        return [...(session?.exercises || [])].sort((a, b) => (
            (Number(a.order) || 0) - (Number(b.order) || 0)
            || (Number(a.id) || 0) - (Number(b.id) || 0)
        ));
    },

    // Build the HTML for the horizontal circle track. One circle = one exercise;
    // combo members are grouped under a coloured bracket.
    buildExerciseTrackHtml(session) {
        const circles = this.buildExerciseTrackCircles(session);
        if (!circles) return '';
        return `
            <div class="exercise-track-indicator overflow-x-auto pb-2 px-1" aria-label="Прогресс упражнений">
                <div class="exercise-track-circles" id="exercise-track-circles">
                    ${circles}
                </div>
            </div>
        `;
    },

    buildExerciseTrackCircles(session) {
        const exercises = this.getSortedExercises(session);
        const activeId = this.activeExerciseId;
        const parts = [];
        let index = 0;
        while (index < exercises.length) {
            const exercise = exercises[index];
            const group = exercise.superset_group || null;
            if (group) {
                const members = [];
                let cursor = index;
                while (cursor < exercises.length && exercises[cursor].superset_group === group) {
                    members.push({ exercise: exercises[cursor], index: cursor });
                    cursor += 1;
                }
                const circlesHtml = members.map(({ exercise: member, index: memberIndex }) =>
                    this.renderExerciseCircle(member, memberIndex, activeId)
                ).join('');
                if (members.length > 1) {
                    parts.push(`<div class="exercise-track-combo combo--${this.escapeHtml(group)}" data-combo-group="${this.escapeHtml(group)}">${circlesHtml}</div>`);
                } else {
                    parts.push(circlesHtml);
                }
                index = cursor;
                continue;
            }
            parts.push(this.renderExerciseCircle(exercise, index, activeId));
            index += 1;
        }
        parts.push(this.renderAddCircle());
        return parts.join('');
    },

    renderExerciseCircle(ex, i, activeId) {
        const progress = getExerciseProgress(ex);
        const state = progress.state;
        const percent = progress.percent;
        const isActive = activeId != null && String(activeId) === String(ex.id);
        const radius = 16.5;
        const circumference = 2 * Math.PI * radius;
        const dashOffset = circumference * (1 - percent / 100);
        return `
            <button type="button"
                    data-exercise-index="${i}"
                    data-exercise-id="${ex.id}"
                    aria-label="Упражнение ${i + 1}: ${this.escapeHtml(ex.name)}, выполнено ${percent}%"
                    aria-current="${isActive ? 'true' : 'false'}"
                    class="exercise-track-circle ${state}${isActive ? ' active' : ''}"
                    data-track-state="${state}"
                    data-track-percent="${percent}">
                <svg class="track-ring" viewBox="0 0 40 40" aria-hidden="true">
                    <circle class="track-ring__bg" cx="20" cy="20" r="${radius}"></circle>
                    <circle class="track-ring__fill" cx="20" cy="20" r="${radius}"
                            stroke-dasharray="${circumference.toFixed(2)}"
                            stroke-dashoffset="${dashOffset.toFixed(2)}"></circle>
                </svg>
                <span class="circle-content">
                    <span class="exercise-circle-main">${state === 'complete'
                        ? '<svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2.8" d="M5 13l4 4L19 7"/></svg>'
                        : `<span class="exercise-number">${i + 1}</span>`}</span>
                    <span class="exercise-percent">${percent}%</span>
                </span>
            </button>
        `;
    },

    // Render the add (+) circle at the end of the track.
    renderAddCircle() {
        return `
            <button type="button"
                    data-action="add-exercise-from-track"
                    aria-label="Добавить упражнение"
                    class="exercise-track-circle add">
                <div class="circle-content">
                    <svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                        <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 4v16m8-8H4"/>
                    </svg>
                </div>
            </button>
        `;
    },

    bindTrackCircleEvents(container, session) {
        if (!container) return;
        container.querySelectorAll('[data-exercise-id]').forEach((circle) => {
            if (circle._trackBound) return;
            circle._trackBound = true;
            circle.addEventListener('click', () => {
                this.scrollToExerciseCardById(circle.dataset.exerciseId);
            });
        });
        const addCircle = container.querySelector('[data-action="add-exercise-from-track"]');
        if (addCircle && !addCircle._trackBound) {
            addCircle._trackBound = true;
            addCircle.addEventListener('click', async (event) => {
                event.stopPropagation();
                event.preventDefault();
                await this.showAddExerciseModal(this.app, session, session.isLocal ? session.key : session.id);
            });
        }
    },

    // Pointwise track update: percentages/classes change without rebuilding the
    // track, so horizontal scroll position is preserved.
    updateExerciseTrack(session, { rebuild = false } = {}) {
        const container = document.getElementById('exercise-track-circles');
        if (!container) return;
        const exercises = this.getSortedExercises(session);
        const existingIds = [...container.querySelectorAll('[data-exercise-id]')]
            .map((circle) => String(circle.dataset.exerciseId));
        const desiredIds = exercises.map((exercise) => String(exercise.id));
        const comboSignature = () => this.buildExerciseTrackCircles(session);
        const needsRebuild = rebuild
            || existingIds.join('|') !== desiredIds.join('|')
            || !container.querySelector('[data-action="add-exercise-from-track"]');
        if (needsRebuild) {
            const scrollHost = container.closest('.exercise-track-indicator');
            const previousScroll = scrollHost ? scrollHost.scrollLeft : 0;
            container.innerHTML = comboSignature();
            this.bindTrackCircleEvents(container, session);
            if (scrollHost) scrollHost.scrollLeft = previousScroll;
            this.centerActiveTrackCircle();
            return;
        }
        const activeId = this.activeExerciseId;
        exercises.forEach((exercise, i) => {
            const circle = container.querySelector(`[data-exercise-id="${exercise.id}"]`);
            if (!circle) return;
            const progress = getExerciseProgress(exercise);
            const state = progress.state;
            const percent = progress.percent;
            const isActive = activeId != null && String(activeId) === String(exercise.id);
            circle.classList.remove('empty', 'partial', 'complete');
            circle.classList.add(state);
            circle.classList.toggle('active', isActive);
            circle.setAttribute('aria-current', String(isActive));
            circle.dataset.trackState = state;
            circle.dataset.trackPercent = String(percent);
            const radius = 16.5;
            const circumference = 2 * Math.PI * radius;
            const fill = circle.querySelector('.track-ring__fill');
            if (fill) {
                fill.setAttribute('stroke-dasharray', circumference.toFixed(2));
                fill.setAttribute('stroke-dashoffset', (circumference * (1 - percent / 100)).toFixed(2));
            }
            const percentEl = circle.querySelector('.exercise-percent');
            if (percentEl) percentEl.textContent = `${percent}%`;
            const mainEl = circle.querySelector('.exercise-circle-main');
            if (mainEl) {
                mainEl.innerHTML = state === 'complete'
                    ? '<svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2.8" d="M5 13l4 4L19 7"/></svg>'
                    : `<span class="exercise-number">${i + 1}</span>`;
            }
            circle.setAttribute('aria-label', `Упражнение ${i + 1}: ${exercise.name}, выполнено ${percent}%`);
        });
        this.centerActiveTrackCircle();
    },

    scrollToExerciseCardById(exerciseId, { smooth = true } = {}) {
        const carousel = document.getElementById('carousel');
        if (!carousel) return;
        const cards = [...carousel.querySelectorAll('.workout-card')];
        const targetCard = exerciseId == null
            ? cards.find((card) => card.classList.contains('workout-finish-card'))
            : cards.find((card) => String(card.dataset.exerciseId) === String(exerciseId));
        if (!targetCard) return;
        const scrollLeft = targetCard.offsetLeft - (carousel.clientWidth - targetCard.offsetWidth) / 2;
        if (smooth && typeof carousel.scrollTo === 'function') {
            carousel.scrollTo({ left: scrollLeft, behavior: 'smooth' });
        } else {
            carousel.scrollLeft = scrollLeft;
        }
    },

    // Backwards-compatible wrapper for index-based callers.
    scrollToExerciseCard(exerciseIndex) {
        const exercises = this.getSortedExercises(this.currentSession);
        const exercise = exercises[exerciseIndex];
        if (exercise) this.scrollToExerciseCardById(exercise.id);
    },

    // ===== Exercise Track Indicator ends =====

    // ===== Exercise menu, replacement, combo and order =====

    showUndoToast(message, onUndo) {
        const container = this.app?.elements?.toastContainer || document.getElementById('toast-container');
        if (!container) return;
        const toast = document.createElement('div');
        toast.className = 'toast toast-enter px-4 py-2 rounded-xl text-sm font-medium shadow-lg pointer-events-auto bg-primary-600 text-white dark:bg-zinc-100 dark:text-zinc-950 flex items-center gap-3';
        const text = document.createElement('span');
        text.textContent = message;
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'font-bold underline underline-offset-2';
        button.textContent = 'Вернуть';
        button.addEventListener('click', () => {
            toast.remove();
            onUndo?.();
        });
        toast.append(text, button);
        container.appendChild(toast);
        setTimeout(() => {
            toast.classList.remove('toast-enter');
            toast.classList.add('toast-exit');
            setTimeout(() => toast.remove(), 200);
        }, 4500);
    },

    showReorderExercisesModal(app, session, sessionId) {
        if (!session?.exercises?.length) return;
        this._reorderSheetHandle?.close?.();
        const handle = openReorderSheet({
            session,
            activeExerciseId: this.activeExerciseId,
            iconFor: (exercise) => this.getExerciseMuscleThumbHtml(exercise, { inlineSvg: true }),
            onCommit: (orderedBlockIds, previousBlockIds) => {
                this.commitReorderExercises(app, session, sessionId, orderedBlockIds, previousBlockIds);
            },
            onClose: () => { this._reorderSheetHandle = null; },
        });
        this._reorderSheetHandle = handle;
    },

    applyOrderToDom(session) {
        const carousel = document.getElementById('carousel');
        if (!carousel) return;
        const cards = [...carousel.querySelectorAll('.workout-card[data-exercise-id]')];
        if (!cards.length) return;
        const byId = new Map(cards.map((card) => [String(card.dataset.exerciseId), card]));
        const finishCard = carousel.querySelector('.workout-finish-card');
        const activeId = this.activeExerciseId;
        for (const exercise of this.getSortedExercises(session)) {
            const card = byId.get(String(exercise.id));
            if (card) {
                card.classList.remove('combo-card');
                if (exercise.superset_group) card.classList.add(`combo-card`, `combo--${exercise.superset_group}`);
                carousel.appendChild(card);
            }
        }
        if (finishCard) carousel.appendChild(finishCard);
        this.updateExerciseTrack(session, { rebuild: true });
        if (activeId != null) {
            this.scrollToExerciseCardById(activeId, { smooth: false });
        }
        this.setActiveExercise(activeId, session);
    },

    async commitReorderExercises(app, session, sessionId, orderedBlockIds, previousBlockIds) {
        if (orderedBlockIds.join('|') === previousBlockIds.join('|')) return;
        const applyOrder = (blockIds) => {
            reorderSessionBlocks(session, blockIds);
            this.applyOrderToDom(session);
            this.refreshFinishChangesUI(session);
            return this.getSortedExercises(session).map((exercise, index) => ({
                id: exercise.id,
                order: index,
                superset_group: exercise.superset_group || null,
            }));
        };
        const persist = async (payload) => {
            if (this.isLocalSession(session)) {
                this.persistLocalSession(session);
                this.autoSaveSession(session);
                return;
            }
            const token = app?.state?.tokens?.access;
            if (!token) throw new Error('Нет авторизации');
            await API.patch(`/workouts/sessions/${session.id}`, { exercises: payload }, token);
        };
        let payload = applyOrder(orderedBlockIds);
        try {
            await persist(payload);
        } catch (error) {
            applyOrder(previousBlockIds);
            app?.showToast?.(error?.message || 'Ошибка изменения порядка', 'error');
            return;
        }
        this.showUndoToast('Порядок сохранён', async () => {
            try {
                const undoPayload = applyOrder(previousBlockIds);
                await persist(undoPayload);
            } catch (error) {
                app?.showToast?.(error?.message || 'Не удалось вернуть порядок', 'error');
            }
        });
        this.updateWorkoutMetricsUI(session);
    },

    openExerciseMenu(app, session, exercise) {
        if (!exercise) return;
        document.getElementById('exerciseMenuSheet')?.remove();
        const isCardio = isCardioExercise(exercise);
        const restSeconds = getExerciseRestSeconds(exercise);
        const restLabel = restSeconds > 0 ? this.formatTimer(restSeconds) : 'Выкл';
        const sheet = document.createElement('div');
        sheet.id = 'exerciseMenuSheet';
        sheet.className = 'exercise-menu-sheet fixed inset-0 z-[84] pointer-events-auto';
        sheet.innerHTML = `
            <div class="exercise-menu-sheet__backdrop absolute inset-0 bg-black/40 dark:bg-black/65" data-ex-menu-close></div>
            <div class="exercise-menu-sheet__panel absolute bottom-0 left-0 right-0" role="dialog" aria-modal="true" aria-label="Настройки упражнения">
                <div class="exercise-menu-sheet__handle" aria-hidden="true"></div>
                <div class="exercise-menu-sheet__head">
                    <span class="exercise-menu-sheet__title truncate">${this.escapeHtml(exercise.name)}</span>
                    <button type="button" class="rest-settings-sheet__close" data-ex-menu-close aria-label="Закрыть">✕</button>
                </div>
                <div class="exercise-menu-sheet__list">
                    ${isCardio ? '' : `
                    <button type="button" class="exercise-menu-sheet__item exercise-menu-sheet__item--row" data-ex-menu-action="rest">
                        <span>Настройки таймера</span>
                        <span class="exercise-menu-sheet__value tabular-nums">${restLabel}</span>
                    </button>`}
                    <button type="button" class="exercise-menu-sheet__item" data-ex-menu-action="replace">Заменить упражнение</button>
                    <button type="button" class="exercise-menu-sheet__item" data-ex-menu-action="reorder">Изменить порядок</button>
                    ${isCardio ? '' : (exercise.superset_group
                        ? '<button type="button" class="exercise-menu-sheet__item" data-ex-menu-action="combo-remove">Убрать из супер-сета</button>'
                        : '<button type="button" class="exercise-menu-sheet__item" data-ex-menu-action="combo-add">Добавить в супер-сет</button>')}
                    <button type="button" class="exercise-menu-sheet__item exercise-menu-sheet__item--danger" data-ex-menu-action="delete">Удалить упражнение</button>
                </div>
            </div>
        `;
        const close = () => {
            document.removeEventListener('keydown', onKey);
            sheet.remove();
        };
        const onKey = (event) => { if (event.key === 'Escape') close(); };
        document.addEventListener('keydown', onKey);
        sheet.addEventListener('click', async (event) => {
            if (event.target.closest('[data-ex-menu-close]')) {
                close();
                return;
            }
            const actionBtn = event.target.closest('[data-ex-menu-action]');
            if (!actionBtn) return;
            const action = actionBtn.dataset.exMenuAction;
            close();
            if (action === 'rest') this.openRestSettingsSheet(app, session, exercise);
            else if (action === 'replace') await this.openReplaceExercise(app, session, exercise);
            else if (action === 'reorder') this.showReorderExercisesModal(app, session, session.isLocal ? session.key : session.id);
            else if (action === 'combo-remove') await this.applyComboAction(app, session, exercise.id, () => removeFromCombo(session, exercise.id), `Убрано из супер-сета: ${exercise.name}`);
            else if (action === 'combo-add') this.openComboPicker(app, session, exercise);
            else if (action === 'delete') await this.confirmDeleteExercise(app, session, exercise);
        });
        (document.getElementById('modals') || document.body).appendChild(sheet);
    },

    async confirmDeleteExercise(app, session, exercise) {
        if (!session || !exercise) return;
        const sets = Array.isArray(exercise.sets) ? exercise.sets : [];
        const completed = sets.filter((set) => set.is_completed).length;
        const pluralSets = (count) => {
            const mod10 = count % 10;
            const mod100 = count % 100;
            if (mod10 === 1 && mod100 !== 11) return 'подход';
            if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return 'подхода';
            return 'подходов';
        };
        const removedSummary = sets.length === 1
            ? 'Его единственный подход будет удалён'
            : `Все его ${sets.length} ${pluralSets(sets.length)} будут удалены`;
        const details = sets.length
            ? (completed > 0
                ? `${removedSummary}, включая ${completed} ${pluralSets(completed)} с результатами.`
                : `${removedSummary}.`)
            : 'Упражнение будет удалено из тренировки.';
        const confirmed = await Components.confirmModal({
            title: 'Удалить упражнение?',
            message: `${details} Это действие нельзя отменить.`,
            confirmText: 'Удалить',
            confirmClass: 'bg-red-600 hover:bg-red-700 text-white font-semibold shadow-md',
            cancelText: 'Отмена',
            instantClose: true,
        });
        if (!confirmed) return;
        document.querySelector('.modal-container')?.remove();
        await this.deleteExercise(app, session, exercise);
    },

    async deleteExercise(app, session, exercise) {
        if (!session || !exercise) return;
        const isLocal = this.isLocalSession(session);
        const token = app?.state?.tokens?.access;
        const exerciseId = exercise.id;
        const setIds = new Set((exercise.sets || []).map((set) => String(set.id)));
        const sessionKey = isLocal ? session.key : session.id;
        const snapshot = JSON.parse(JSON.stringify(session.exercises || []));

        // Stop a rest timer that belongs to the exercise being removed.
        const timerStore = this.ensureRestTimerStore();
        const timerState = timerStore.getState();
        if (timerState && (
            String(timerState.ownerExerciseId) === String(exerciseId)
            || String(timerState.nextExerciseId) === String(exerciseId)
        )) {
            timerStore.cancel();
        }

        const removed = deleteExerciseFromSession(session, exerciseId);
        if (!removed) return;
        this.recommendations.delete(String(exerciseId));
        let queuedOffline = false;

        if (isLocal) {
            // Drop queued edits for the removed sets (the sets no longer exist
            // in the local payload that will be synced).
            const stored = this.getLocalSession();
            if (stored && stored.key === session.key && Array.isArray(stored.pendingPatches)) {
                stored.pendingPatches = stored.pendingPatches.filter(
                    (item) => !setIds.has(String(item.setId))
                );
                if (stored.setIdMap) {
                    setIds.forEach((id) => { delete stored.setIdMap[String(id)]; });
                }
                this.saveLocalSession(stored);
            }
            this.persistLocalSession(session);
            this.autoSaveSession(session);
        } else {
            try {
                await app?.ensureFreshToken?.();
                await API.delete(`/workouts/sessions/${session.id}/exercises/${exerciseId}`, token);
            } catch (error) {
                if (error?.offlineQueued) {
                    queuedOffline = true;
                } else {
                    // Restore the previous exercise order and state on failure.
                    session.exercises = snapshot;
                    app?.showToast?.(error?.message || 'Не удалось удалить упражнение', 'error');
                    return;
                }
            }
            this.autoSaveSession(session);
            if (queuedOffline) {
                app?.showToast?.('Упражнение удалено. Изменение синхронизируется при появлении связи', 'info');
            }
        }

        const remaining = session.exercises || [];
        if (remaining.length === 0) {
            // Keep the tracker's template-recovery path from re-adding the
            // exercises the user just deleted.
            session.template_id = null;
            if (isLocal) {
                const stored = this.getLocalSession();
                if (stored && stored.key === session.key) {
                    stored.template_id = null;
                    stored.exercises = [];
                    this.saveLocalSession(stored);
                }
            }
        }
        const nextExercise = remaining.find((ex) => (ex.sets || []).some((set) => !set.is_completed))
            || remaining[0]
            || null;
        this._pendingActiveExerciseId = nextExercise ? nextExercise.id : null;
        if (!nextExercise) {
            this.saveActiveExerciseId(session, null);
        }
        if (isLocal || remaining.length === 0 || app?.state?.isOnline !== false) {
            app?.showToast?.(
                queuedOffline
                    ? 'Упражнение удалено. Изменение синхронизируется при появлении связи'
                    : 'Упражнение удалено',
                queuedOffline ? 'info' : 'success',
            );
            await this.renderWorkoutScreen(app.elements.pageContent, app, sessionKey);
        } else {
            // Offline server-session fallback: update the visible DOM without a
            // network reload (the queued DELETE will sync later).
            this.removeExerciseCardFromDom(session, exerciseId, nextExercise?.id ?? null);
            app?.showToast?.('Упражнение удалено. Изменение синхронизируется при появлении связи', 'info');
        }
    },

    removeExerciseCardFromDom(session, exerciseId, nextExerciseId = null) {
        const card = this.findExerciseCard(exerciseId);
        card?.remove();
        this.updateWorkoutMetricsUI(session);
        this.updateExerciseTrack(session, { rebuild: true });
        if (nextExerciseId != null) {
            this.setActiveExercise(nextExerciseId, session);
            this.scrollToExerciseCardById(nextExerciseId, { smooth: false });
        } else {
            const finish = document.querySelector('.workout-finish-card');
            if (finish) {
                this.setActiveExercise(null, session);
                finish.scrollIntoView({ block: 'center', behavior: 'smooth' });
            }
        }
    },

    openComboPicker(app, session, exercise) {
        document.getElementById('comboPickerSheet')?.remove();
        const ordered = this.getSortedExercises(session);
        const existingGroups = COMBO_GROUPS
            .map((group) => ({ group, members: getComboGroupMembers(session, group) }))
            .filter((entry) => entry.members.length > 0);
        const singles = ordered.filter((other) => (
            String(other.id) !== String(exercise.id)
            && !other.superset_group
            && !isCardioExercise(other)
        ));
        const sheet = document.createElement('div');
        sheet.id = 'comboPickerSheet';
        sheet.className = 'exercise-menu-sheet fixed inset-0 z-[84] pointer-events-auto';
        sheet.innerHTML = `
            <div class="exercise-menu-sheet__backdrop absolute inset-0 bg-black/40 dark:bg-black/65" data-combo-picker-close></div>
            <div class="exercise-menu-sheet__panel absolute bottom-0 left-0 right-0" role="dialog" aria-modal="true" aria-label="Добавить в супер-сет">
                <div class="exercise-menu-sheet__handle" aria-hidden="true"></div>
                <div class="exercise-menu-sheet__head">
                    <span class="exercise-menu-sheet__title">Добавить в супер-сет</span>
                    <button type="button" class="rest-settings-sheet__close" data-combo-picker-close aria-label="Закрыть">✕</button>
                </div>
                <div class="exercise-menu-sheet__list">
                    ${existingGroups.length ? `
                        <div class="exercise-menu-sheet__label">Существующие группы</div>
                        ${existingGroups.map(({ group, members }) => `
                            <button type="button" class="exercise-menu-sheet__item" data-combo-group="${group}">
                                Супер-сет ${group} · ${members.map((m) => this.escapeHtml(m.name)).join(', ')}
                            </button>
                        `).join('')}
                    ` : ''}
                    <div class="exercise-menu-sheet__label">Второе упражнение</div>
                    ${singles.length ? singles.map((other) => `
                        <button type="button" class="exercise-menu-sheet__item" data-combo-partner="${other.id}">
                            ${this.escapeHtml(other.name)}
                        </button>
                    `).join('') : '<div class="exercise-menu-sheet__empty">Нет подходящих одиночных упражнений</div>'}
                </div>
            </div>
        `;
        const close = () => {
            document.removeEventListener('keydown', onKey);
            sheet.remove();
        };
        const onKey = (event) => { if (event.key === 'Escape') close(); };
        document.addEventListener('keydown', onKey);
        sheet.addEventListener('click', async (event) => {
            if (event.target.closest('[data-combo-picker-close]')) {
                close();
                return;
            }
            const groupBtn = event.target.closest('[data-combo-group]');
            if (groupBtn) {
                const group = groupBtn.dataset.comboGroup;
                close();
                await this.applyComboAction(app, session, exercise.id,
                    () => addToCombo(session, exercise.id, group),
                    `Добавлено в супер-сет ${group}`);
                return;
            }
            const partnerBtn = event.target.closest('[data-combo-partner]');
            if (partnerBtn) {
                const partnerId = partnerBtn.dataset.comboPartner;
                close();
                await this.applyComboAction(app, session, exercise.id,
                    () => addToCombo(session, exercise.id, partnerId),
                    'Супер-сет создан');
            }
        });
        (document.getElementById('modals') || document.body).appendChild(sheet);
    },

    async applyComboAction(app, session, activeExerciseId, mutate, successMessage) {
        const snapshot = JSON.parse(JSON.stringify(session.exercises || []));
        try {
            mutate();
        } catch (error) {
            app?.showToast?.(error?.message || 'Не удалось изменить супер-сет', 'error');
            return;
        }
        const sessionId = session.isLocal ? session.key : session.id;
        if (this.isLocalSession(session)) {
            this.persistLocalSession(session);
            this.autoSaveSession(session);
        } else {
            const payload = this.getSortedExercises(session).map((exercise, index) => ({
                id: exercise.id,
                order: index,
                superset_group: exercise.superset_group || null,
            }));
            try {
                await API.patch(`/workouts/sessions/${session.id}`, { exercises: payload }, app.state.tokens.access);
            } catch (error) {
                session.exercises = snapshot;
                app?.showToast?.(error?.message || 'Не удалось сохранить супер-сет', 'error');
                return;
            }
        }
        this._pendingActiveExerciseId = activeExerciseId;
        app?.showToast?.(successMessage, 'success');
        await this.renderWorkoutScreen(app.elements.pageContent, app, sessionId);
    },

    async openReplaceExercise(app, session, exercise) {
        if (!exercise || !session) return;
        if (!this.isLocalSession(session)
            && (window.App?.state?.isOnline === false || navigator.onLine === false)) {
            app?.showToast?.('Замена упражнения требует подключения к интернету', 'info');
            return;
        }
        const token = app?.state?.tokens?.access;
        const picked = await ExercisePicker.open({
            app,
            token,
            title: 'Замена упражнения',
            replaceContext: { exercise },
        });
        const catalogEx = Array.isArray(picked) ? picked[0] : picked;
        if (!catalogEx) return;
        const totalSets = (exercise.sets || []).length;
        const completedSets = (exercise.sets || []).filter((set) => set.is_completed).length;
        if (completedSets > 0) {
            const remaining = totalSets - completedSets;
            const plural = (n) => {
                const mod10 = n % 10;
                const mod100 = n % 100;
                if (mod10 === 1 && mod100 !== 11) return 'подход';
                if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return 'подхода';
                return 'подходов';
            };
            const confirmed = await Components.confirmModal({
                title: 'Заменить оставшиеся подходы?',
                message: `${completedSets} ${plural(completedSets)} уже ${completedSets === 1 ? 'выполнен' : 'выполнены'}. Они останутся в истории как «${exercise.name}». Оставшиеся ${remaining} ${plural(remaining)} будут заменены на «${catalogEx.name}».`,
                confirmText: 'Заменить оставшиеся',
                cancelText: 'Отмена',
            });
            if (!confirmed) return;
        }
        const clientRequestId = (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function')
            ? crypto.randomUUID()
            : `replace-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

        if (this.isLocalSession(session)) {
            try {
                const result = replaceExerciseInLocalSession(
                    session,
                    exercise.id,
                    catalogEx,
                    this.completedHistorySessions,
                    { clientRequestId },
                );
                const target = result.replacement;
                this.recommendations.set(
                    String(target.id),
                    computeRecommendation({
                        sessions: this.completedHistorySessions,
                        exercise: target,
                        targetReps: pickTargetReps(target),
                        now: Date.now(),
                    }),
                );
                this.persistLocalSession(session);
                this.autoSaveSession(session);
                this._pendingActiveExerciseId = target.id;
                const remaining = totalSets - completedSets;
                app?.showToast?.(
                    completedSets > 0
                        ? `Оставшиеся ${remaining} подх. заменены на ${catalogEx.name}`
                        : `Упражнение заменено на ${catalogEx.name}`,
                    'success',
                );
                await this.renderWorkoutScreen(app.elements.pageContent, app, session.key);
            } catch (error) {
                app?.showToast?.(error?.message || 'Не удалось заменить упражнение', 'error');
            }
            return;
        }

        try {
            await app.ensureFreshToken?.();
            const updatedSession = await API.post(
                `/workouts/sessions/${session.id}/exercises/${exercise.id}/replace`,
                {
                    catalog_id: catalogEx.id,
                    client_request_id: clientRequestId,
                    exercise_type: catalogEx.selected_exercise_type || catalogEx.exercise_type,
                },
                token,
            );
            const newExercise = updatedSession?.exercises?.find((ex) => (
                completedSets > 0
                    ? String(ex.substituted_for_id) === String(exercise.id)
                    : String(ex.id) === String(exercise.id)
            )) || updatedSession?.exercises?.find((ex) => String(ex.catalog_id) === String(catalogEx.id));
            if (newExercise) {
                this.recommendations.set(
                    String(newExercise.id),
                    computeRecommendation({
                        sessions: this.completedHistorySessions,
                        exercise: newExercise,
                        targetReps: pickTargetReps(newExercise),
                        now: Date.now(),
                        currentSessionId: updatedSession.id,
                    }),
                );
                this._pendingActiveExerciseId = newExercise.id;
                // Keep the fresh server session cached for immediate re-render.
                try { localStorage.setItem(`session_${updatedSession.id}`, JSON.stringify(updatedSession)); } catch (e) {}
            }
            const remaining = totalSets - completedSets;
            app?.showToast?.(
                completedSets > 0
                    ? `Оставшиеся ${remaining} подх. заменены на ${catalogEx.name}`
                    : `Упражнение заменено на ${catalogEx.name}`,
                'success',
            );
            await this.renderWorkoutScreen(app.elements.pageContent, app, session.id);
        } catch (error) {
            app?.showToast?.(error?.message || 'Не удалось заменить упражнение', 'error');
        }
    },

    async applyRecommendationToExercise(app, session, exercise) {
        if (!session || !exercise) return;
        const rec = this.recommendations.get(String(exercise.id));
        if (!rec || rec.weightKg == null) return;
        const isLocal = this.isLocalSession(session);
        const token = app?.state?.tokens?.access;
        const patches = [];
        for (const set of exercise.sets || []) {
            if (set.is_completed || set.set_type === 'warmup') continue;
            set.weight_kg = rec.weightKg;
            set.reps = rec.reps;
            const row = document.querySelector(`.set-row[data-set-id="${String(set.id)}"]`);
            if (row) {
                const weightInput = row.querySelector('[data-field="weight"]');
                const repsInput = row.querySelector('[data-field="reps"]');
                if (weightInput) weightInput.value = String(rec.weightKg);
                if (repsInput) repsInput.value = String(rec.reps);
            }
            if (isLocal) {
                this.recordLocalSetPatch(session.key, set.id, { weight_kg: rec.weightKg, reps: rec.reps });
            } else if (this.isRealSetId(set.id) && token) {
                patches.push(API.patch(`/workouts/sets/${set.id}`, { weight_kg: rec.weightKg, reps: rec.reps }, token).catch(() => {}));
            }
        }
        if (isLocal) this.persistLocalSession(session);
        this.autoSaveSession(session);
        if (patches.length) await Promise.all(patches);
        this.updateWorkoutMetricsUI(session);
        app?.showToast?.(`Подставлено: ${this.formatKgValue(rec.weightKg)} кг × ${rec.reps}`, 'success');
    },

    refreshFinishChangesUI(session) {
        const finishCard = document.querySelector('.workout-finish-card');
        if (!finishCard) return;
        const html = this.renderFinishChangesHtml(this.getSessionChanges(session));
        const existing = finishCard.querySelector('[data-finish-changes]');
        if (existing) {
            if (html) existing.outerHTML = html;
            else existing.remove();
        } else if (html) {
            const button = finishCard.querySelector('.workout-complete-pill');
            if (button) button.insertAdjacentHTML('beforebegin', html);
        }
    },

    updateWorkoutMetricsUI(session) {
        const { total, completed } = this.getWorkoutMetrics(session);
        const percent = total > 0 ? Math.round((completed / total) * 100) : 0;

        const bar = document.getElementById('workout-progress-bar');
        if (bar) bar.style.width = `${percent}%`;

        const text = document.getElementById('workout-progress-text');
        if (text) text.textContent = `Сделано ${completed} из ${total} · ${percent}%`;

        const finishMeta = document.getElementById('workout-finish-meta');
        if (finishMeta) finishMeta.textContent = `${completed} из ${total} подходов · ${percent}%`;
        const finishCard = document.querySelector('.workout-finish-card');
        if (finishCard) finishCard.classList.toggle('is-complete', total > 0 && percent === 100);

        // Pointwise track update (no innerHTML rebuild, keeps horizontal scroll).
        this.updateExerciseTrack(session);
        this.refreshFinishChangesUI(session);
    },

    // Live "Всего: 30:00 · 5.2 км · темп 5:46 /км" line under a cardio card.
    updateCardioSummaryUI(session) {
        if (!session) return;
        (session.exercises || []).forEach(exercise => {
            if (!isCardioExercise(exercise)) return;
            const card = this.findExerciseCard(exercise.id);
            const el = card?.querySelector('[data-cardio-summary]');
            if (el) el.textContent = cardioSummaryText(exercise);
        });
    },

    // Pace is derived from the row's own time and distance, so it updates while
    // the user types without waiting for a server round-trip.
    updateCardioPaceUI(row, set) {
        const el = row?.querySelector('[data-cardio-pace]');
        if (!el) return;
        const pace = formatPace(cardioSeconds(set), cardioMeters(set));
        el.textContent = pace ? `темп ${pace}` : '';
    },

    // Lime pulse on a set row confirming the save. The class is dropped after
    // SET_SAVED_FLASH_MS, and the reflow lets a second save restart the keyframe.
    flashSetSaved(row) {
        if (!row) return;
        row.classList.remove('set-row--saved');
        void row.offsetWidth;
        row.classList.add('set-row--saved');
        clearTimeout(row._savedFlashTimer);
        row._savedFlashTimer = setTimeout(() => {
            row.classList.remove('set-row--saved');
            row._savedFlashTimer = null;
        }, SET_SAVED_FLASH_MS);
    },

    isExerciseComplete(session, exerciseId) {
        const exercise = (session.exercises || []).find(ex => String(ex.id) === String(exerciseId));
        const sets = exercise?.sets || [];
        return sets.length > 0 && sets.every(set => set.is_completed);
    },

    // Moves the snap carousel one card forward, clamped so it never overshoots
    // the last card (the "complete workout" card closes the carousel).
    advanceCarousel(card) {
        const carousel = document.getElementById('carousel');
        if (!carousel || !card) return;
        const max = carousel.scrollWidth - carousel.clientWidth;
        if (max <= 0) return;
        const left = Math.min(card.offsetWidth + CAROUSEL_GAP_PX, max - carousel.scrollLeft);
        if (left <= 0) return;
        carousel.scrollBy({ left, behavior: 'smooth' });
    },

    // Combo: scroll to the next exercise immediately after completing a set.
    // Regular exercise: advance only once the whole exercise is done.
    scheduleCarouselAdvance(session, row, exercise = null, set = null) {
        const card = row?.closest('[data-exercise-id]');
        if (!card || !session) return;
        const exerciseId = card.dataset.exerciseId;
        setTimeout(() => {
            if (!card.isConnected || !this.currentSession) return;
            const currentExercise = (session.exercises || []).find((ex) => String(ex.id) === String(exerciseId))
                || exercise;
            if (!currentExercise) return;
            if (currentExercise.superset_group && set) {
                const nextExerciseId = getComboNextExerciseId(session, currentExercise, set);
                if (nextExerciseId != null) {
                    this.scrollToExerciseCardById(nextExerciseId);
                    return;
                }
            }
            if (!this.isExerciseComplete(session, exerciseId)) return;
            const nextExercise = getNextIncompleteExercise(session, { afterExerciseId: exerciseId });
            this.scrollToExerciseCardById(nextExercise ? nextExercise.id : null);
        }, SET_ADVANCE_DELAY_MS);
    },

    bindWorkoutScreenEvents(container, app, session) {
        if (!container) {
            console.warn('[Workouts] bindWorkoutScreenEvents: container is null/undefined');
            return;
        }
        // Remove any existing delegated listeners to prevent duplicates on re-render
        container.removeEventListener('click', this._boundWorkoutClickHandler);
        // Remove previous set delete handler to prevent duplicate modals on click
        container.removeEventListener('click', this._boundSetDeleteHandler);

        // Store bound handlers for cleanup
        this._boundWorkoutClickHandler = this._handleWorkoutClick.bind(this);

        container.addEventListener('click', this._boundWorkoutClickHandler);

        console.log('[Workouts] bindWorkoutScreenEvents called, container:', container.tagName, container.id);
        const isLocal = this.isLocalSession(session);
        const sessionId = isLocal ? session.key : session.id;
        const token = app.state.tokens.access;

        // Exercise track circle click handlers (combo blocks included)
        this.bindTrackCircleEvents(container.querySelector('#exercise-track-circles'), session);

        // Bind per-row event handlers (toggle completion, drum picker, persistence)
        container.querySelectorAll('.set-row[data-set-id]').forEach(rowEl => {
            const exId = rowEl.closest('[data-exercise-id]')?.dataset.exerciseId;
            const exercise = (session.exercises || []).find(ex => String(ex.id) === String(exId));
            this.bindSetRowEvents(rowEl, session, exercise, app);
        });

        // Complete workout
        // Handled by App.js

        // Cancel workout
        // Handled by App.js

        // Open reorder menu for an exercise card — opens the full reordering modal
        container.querySelectorAll('[data-action="open-reorder-menu"]').forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                this.showReorderExercisesModal(app, session, sessionId);
            });
        });

        // Timer auto-start toggle. The button lives inside the rest-timer panel,
        // which is re-rendered when the tab switches, so the click is handled by
        // the delegated listener in _handleWorkoutClick. Here we only sync the
        // stored per-exercise state onto the freshly rendered buttons.
        container.querySelectorAll('[data-action="toggle-rest-auto"]').forEach(btn => {
            const exId = parseInt(btn.dataset.exId);
            const isOff = this.restAutoStart && this.restAutoStart.get(exId) === false;
            btn.setAttribute('aria-pressed', String(!isOff));
        });

        // Add/Remove Set buttons
        container.querySelectorAll('[data-action="add-set"]').forEach(btn => {
            btn.addEventListener('click', async (e) => {
                e.stopPropagation();
                const exId = parseInt(e.currentTarget.dataset.exId);
                const exercise = (session.exercises || []).find(ex => ex.id === exId);
                if (!exercise) return;
                this.exercisesModified = true;
                const lastSet = (exercise.sets || [])[(exercise.sets || []).length - 1] || { set_number: 0, weight_kg: null, reps: 10, rest_seconds: 90 };
                const cardio = isCardioExercise(exercise);
                const exerciseRest = getExerciseRestSeconds(exercise);
                const newSet = {
                    id: isLocal ? TEMP_SET_ID_BASE - Math.floor(Math.random() * 999999) : null,
                    exercise_id: exercise.id,
                    set_number: (lastSet.set_number || 0) + 1,
                    // Copy weight if previous set had weight > 0, otherwise null
                    weight_kg: cardio ? null : ((lastSet.weight_kg !== null && lastSet.weight_kg > 0) ? lastSet.weight_kg : null),
                    // Copy reps if previous set had reps > 0, otherwise default to 10
                    reps: cardio ? null : ((lastSet.reps !== null && lastSet.reps > 0) ? lastSet.reps : 10),
                    // Cardio intervals copy the previous time/distance and never
                    // start a rest timer on their own.
                    duration_seconds: cardio ? (lastSet.duration_seconds ?? null) : undefined,
                    distance_m: cardio ? (lastSet.distance_m ?? null) : undefined,
                    incline_percent: cardio ? (lastSet.incline_percent ?? null) : undefined,
                    resistance_level: cardio ? (lastSet.resistance_level ?? null) : undefined,
                    rest_seconds: cardio ? null : exerciseRest,
                    is_completed: false,
                };
                exercise.sets = [...(exercise.sets || []), newSet];

                if (isLocal) {
                    this.persistLocalSession(session);
                    const inserted = this.insertSetRow(container, exId, newSet, exercise);
                    if (!inserted) {
                        await this.renderWorkoutScreen(container, app, sessionId);
                    }
                    this.updateWorkoutMetricsUI(session);
                    return;
                }

                try {
                    await app.ensureFreshToken();
                    const created = await API.post('/workouts/sets', {
                        exercise_id: exercise.id,
                        set_number: newSet.set_number,
                        weight_kg: newSet.weight_kg,
                        reps: newSet.reps,
                        rest_seconds: newSet.rest_seconds,
                        ...(cardio ? {
                            duration_seconds: newSet.duration_seconds,
                            distance_m: newSet.distance_m,
                            incline_percent: newSet.incline_percent,
                            resistance_level: newSet.resistance_level,
                        } : {}),
                    }, token);
                    newSet.id = created.id;
                    const inserted = this.insertSetRow(container, exId, newSet, exercise);
                    if (!inserted) {
                        await this.renderWorkoutScreen(container, app, sessionId);
                    }
                } catch (err) {
                    if (!err?.offlineQueued) {
                        exercise.sets.pop();
                        app.showToast(err.message || 'Ошибка добавления подхода', 'error');
                        return;
                    }
                    const inserted = this.insertSetRow(container, exId, newSet, exercise);
                    if (!inserted) {
                        await this.renderWorkoutScreen(container, app, sessionId);
                    }
                }
                this.updateWorkoutMetricsUI(session);
            });
        });

        // Set row delete handler (event delegation for dynamically inserted rows)
        const handleSetDelete = async (e) => {
            const btn = e.target.closest('[data-action="delete-set"]');
            if (!btn) return;
            e.stopPropagation();
            const setId = parseInt(btn.dataset.setId);
            if (isNaN(setId)) return;
            const card = btn.closest('[data-exercise-id]');
            const exId = parseInt(card?.dataset.exerciseId);
            const exercise = (session.exercises || []).find(ex => ex.id === exId);
            if (!exercise || !exercise.sets || exercise.sets.length === 0) return;

            const removedSet = exercise.sets.find(s => s.id === setId);
            if (!removedSet) return;
            const setIndex = exercise.sets.indexOf(removedSet);

            if (isLocal && exercise.sets.length <= 1) {
                app.showToast('Нужен минимум один подход', 'info');
                return;
            }

             const confirmed = await Components.confirmModal({
                title: 'Удалить подход?',
                message: 'Это действие необратимо. Вы уверены, что хотите удалить подход?',
                confirmText: 'Удалить',
                confirmClass: 'bg-red-600 hover:bg-red-700 text-white font-semibold shadow-md',
                cancelText: 'Отмена',
                instantClose: true
            });
            if (!confirmed) return;

            // Immediately remove the modal if Components.confirmModal didn't do it automatically
            const modal = document.querySelector('.modal-container');
            if (modal) modal.remove();


            // Stop/cancel the rest timer if it references the removed set.
            const store = this.ensureRestTimerStore();
            const timerState = store.getState();
            if (timerState && (
                String(timerState.ownerSetId) === String(removedSet.id)
                || String(timerState.nextSetId) === String(removedSet.id)
            )) {
                store.cancel();
            }

            // Remove from state immediately
            exercise.sets = exercise.sets.filter((s, i) => i !== setIndex);
            exercise.sets.forEach((s, i) => { s.set_number = i + 1; });
            this.exercisesModified = true;

            // Remove DOM row immediately (with CSS transition fallback)
            const row = card.querySelector(`.set-row[data-set-id="${removedSet.id}"]`);
            const prevSet = setIndex > 0 ? exercise.sets[setIndex - 1] : null;
            // Clear rest time on the preceding set if the removed one was completed
            if (removedSet.is_completed && prevSet && prevSet.rest_time_seconds != null) {
                prevSet.rest_time_seconds = null;
                this.applyRestTimeInline(prevSet.id, null);
            }
            if (row) {
                row.classList.add('set-row-exit');
                requestAnimationFrame(() => row.classList.add('active'));
                row.addEventListener('transitionend', () => row.remove(), { once: true });
                setTimeout(() => row.remove(), 300);
            }

            // Renumber and update metrics
            this.renumberSetRows(card);
            this.updateWorkoutMetricsUI(session);
            this.refreshFinishChangesUI(session);

            // Persist/deletion via API — fire and forget, ignore "not found"
            if (isLocal) {
                this.persistLocalSession(session);
                this.recordLocalSetPatch(session.key, removedSet.id, { _deleted: true });
            } else if (token && this.isRealSetId(removedSet.id)) {
                API.delete(`/workouts/sets/${removedSet.id}`, token)
                    .catch(err => {
                        if (err?.offlineQueued) {
                            // The deletion is queued; keep the row removed in UI.
                            app.showToast('Удаление подхода сохранено локально и выполнится при появлении связи', 'info');
                            return;
                        }
                        const msg = err?.message || '';
                        const isNotFound = err?.status === 404
                            || msg.toLowerCase().includes('not found')
                            || msg.includes('не найден');
                        if (isNotFound) {
                            return;
                        }
                        app.showToast(err.message || 'Ошибка удаления подхода', 'error');
                        // Restore state on error
                        exercise.sets.splice(setIndex, 0, removedSet);
                        exercise.sets.forEach((s, i) => { s.set_number = i + 1; });
                        this.renderWorkoutScreen(container, app, sessionId);
                    });
            }
        };

        // Store bound handler for cleanup on re-render
        this._boundSetDeleteHandler = handleSetDelete;
        container.addEventListener('click', this._boundSetDeleteHandler);

        // Add Exercise button (before completion card)
        container.querySelector('[data-action="add-exercise"]')?.addEventListener('click', async (e) => {
            e.stopPropagation();
            await this.showAddExerciseModal(app, session, sessionId);
        });

        // Back button
        container.querySelector('[data-action="back-to-workouts"]')?.addEventListener('click', (e) => {
            e.stopPropagation();
            this.stopWorkoutTimer();
            // The user closed the workout on purpose: the resume handler
            // must not pull them back into it.
            if (app.state) app.state.workoutScreenDismissed = true;
            app.showPage('workouts');
        });

        // Rest timer action delegation handled by _handleWorkoutClick (bound at top of bindWorkoutScreenEvents)

    },

    _handleWorkoutClick(e) {
        const adjustBtn = e.target.closest('[data-action="rest-adjust"]');
        if (adjustBtn) {
            e.stopPropagation();
            const step = parseInt(adjustBtn.dataset.step, 10);
            if (!isNaN(step)) {
                try { this._timerAudioCtx?.resume?.(); } catch (error) {}
                this.ensureRestTimerStore().adjust(step);
            }
            return;
        }

        const skipBtn = e.target.closest('[data-action="rest-skip"]');
        if (skipBtn) {
            e.stopPropagation();
            this.stopAndSaveRestTimer(this.currentSession);
            return;
        }

        const openRestBtn = e.target.closest('[data-action="open-rest-settings"]');
        if (openRestBtn) {
            e.stopPropagation();
            const exId = openRestBtn.dataset.exId;
            const exercise = (this.currentSession?.exercises || []).find((ex) => String(ex.id) === String(exId));
            if (exercise) this.openRestSettingsSheet(this.app, this.currentSession, exercise);
            return;
        }

        const menuBtn = e.target.closest('[data-action="open-exercise-menu"]');
        if (menuBtn) {
            e.stopPropagation();
            const exId = menuBtn.dataset.exId;
            const exercise = (this.currentSession?.exercises || []).find((ex) => String(ex.id) === String(exId));
            if (exercise) this.openExerciseMenu(this.app, this.currentSession, exercise);
            return;
        }

        const applyRecBtn = e.target.closest('[data-action="apply-recommendation"]');
        if (applyRecBtn) {
            e.stopPropagation();
            const exId = applyRecBtn.dataset.exId;
            const exercise = (this.currentSession?.exercises || []).find((ex) => String(ex.id) === String(exId));
            if (exercise) this.applyRecommendationToExercise(this.app, this.currentSession, exercise);
            return;
        }

        const reasonBtn = e.target.closest('[data-action="toggle-rec-reason"]');
        if (reasonBtn) {
            e.stopPropagation();
            const exId = reasonBtn.dataset.exId;
            const reason = document.querySelector(`[data-rec-reason="${exId}"]`);
            if (!reason) return;
            const willShow = reason.hidden;
            reason.hidden = !willShow;
            reasonBtn.setAttribute('aria-expanded', String(willShow));
        }
    },

    // Writes a value into a set input and replays the native input/change events
    // so the debounced persistence pipeline of bindWorkoutScreenEvents runs.
    setInputValue(input, value) {
        if (!input) return;
        const next = value == null ? '' : String(value);
        if (input.value === next) return;
        input.value = next;
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.dispatchEvent(new Event('change', { bubbles: true }));
    },

    // Renders a weight in tenths without float noise: 12.5 -> "12.5", 12 -> "12".
    formatDrumWeight(value) {
        return drumTenthsToWeight(drumWeightToTenths(value)).toFixed(1).replace(/\.0$/, '') || '0';
    },

    // Close the custom RPE picker and detach its global listeners.
    closeRpePicker() {
        document.getElementById('rpePickerPopover')?.remove();
        const backdrop = document.querySelector('.rpe-popover-backdrop');
        if (backdrop) backdrop.remove();
        document.querySelectorAll('[data-action="rpe-picker"][aria-expanded="true"]').forEach(btn => {
            btn.setAttribute('aria-expanded', 'false');
        });
        if (this._rpePickerCleanup) {
            this._rpePickerCleanup();
            this._rpePickerCleanup = null;
        }
    },

    // App-styled alternative to the native <select>: a small glass popover with
    // the RPE scale. Writes into the hidden input so the regular persistence
    // pipeline (input/change → scheduleSave) keeps working untouched.
    openRpePicker(button, { app } = {}) {
        if (!button) return;
        const row = button.closest('[data-set-id]');
        const input = row?.querySelector('[data-field="rpe"]');
        if (!input) return;

        this.closeRpePicker();

        const options = [null, 6, 7, 8, 9, 10];
        const current = input.value ? parseInt(input.value, 10) : null;

        const backdrop = document.createElement('div');
        backdrop.className = 'rpe-popover-backdrop';
        document.body.appendChild(backdrop);

        const panel = document.createElement('div');
        panel.id = 'rpePickerPopover';
        panel.className = 'rpe-popover';
        panel.setAttribute('role', 'listbox');
        panel.setAttribute('aria-label', 'RPE подхода');
        panel.innerHTML = options.map(value => `
            <button type="button" role="option"
                    class="rpe-popover__option${value === current ? ' is-selected' : ''}"
                    data-rpe-option="${value == null ? '' : value}"
                    aria-selected="${value === current}">
                ${value == null ? '—' : value}
            </button>
        `).join('');
        document.body.appendChild(panel);

        // Anchor to the button, but keep the whole menu on screen: the card can
        // sit near either edge of a phone viewport.
        const rect = button.getBoundingClientRect();
        const panelW = panel.offsetWidth || 112;
        const panelH = panel.offsetHeight || 236;
        const margin = 8;
        const left = Math.min(
            Math.max(margin, rect.right - panelW),
            window.innerWidth - panelW - margin
        );
        let top = rect.bottom + 6;
        if (top + panelH > window.innerHeight - margin) {
            top = Math.max(margin, rect.top - panelH - 6);
        }
        panel.style.left = `${left}px`;
        panel.style.top = `${top}px`;

        button.setAttribute('aria-expanded', 'true');

        const onScroll = () => this.closeRpePicker();
        const onResize = () => this.closeRpePicker();
        const onKey = (event) => {
            if (event.key === 'Escape') this.closeRpePicker();
        };
        this._rpePickerCleanup = () => {
            document.removeEventListener('scroll', onScroll, true);
            window.removeEventListener('resize', onResize);
            document.removeEventListener('keydown', onKey);
        };
        document.addEventListener('scroll', onScroll, true);
        window.addEventListener('resize', onResize);
        document.addEventListener('keydown', onKey);

        backdrop.addEventListener('click', (event) => {
            event.preventDefault();
            this.closeRpePicker();
        });

        panel.querySelectorAll('[data-rpe-option]').forEach(optionEl => {
            optionEl.addEventListener('click', (event) => {
                event.preventDefault();
                event.stopPropagation();
                const raw = optionEl.dataset.rpeOption;
                input.value = raw || '';
                input.dispatchEvent(new Event('input', { bubbles: true }));
                input.dispatchEvent(new Event('change', { bubbles: true }));
                const label = button.querySelector('[data-rpe-value]');
                if (label) label.textContent = raw || '—';
                this.closeRpePicker();
            });
        });
    },

    // Drum picker bottom sheet: whole weight (0-300), tenths (.0-.9) and reps (1-50).
    openDrumPicker(input, { app } = {}) {
        if (!input) return;
        if (this._drumPickerCleanup) {
            this._drumPickerCleanup();
            this._drumPickerCleanup = null;
        }
        document.getElementById('drumPickerModal')?.remove();
        if (DRUM_KEYDOWN_HANDLER) {
            document.removeEventListener('keydown', DRUM_KEYDOWN_HANDLER);
            DRUM_KEYDOWN_HANDLER = null;
        }

        const field = input.dataset.field === 'reps' ? 'reps' : 'weight';
        const row = input.closest('[data-set-id]');
        const card = input.closest('[data-exercise-id]');
        const weightInput = row?.querySelector('[data-field="weight"]') || null;
        const repsInput = row?.querySelector('[data-field="reps"]') || null;

        const exerciseName = (card?.querySelector('h3')?.textContent || '').trim();
        const setNumber = (row?.querySelector('[data-set-number]')?.textContent || '').trim();

        const startWeight = Math.max(0, parseFloat(weightInput?.value) || 0);
        const startReps = Math.min(DRUM_REPS_MAX, Math.max(1, parseInt(repsInput?.value, 10) || 1));

        let weightTenths = drumWeightToTenths(startWeight);
        let reps = startReps;

        // Lock the real scroll container (#page-content) and body while the
        // sheet is open. Setting only body overflow did not stop iOS from
        // scrolling the page behind the fixed sheet when a touch landed above
        // the drums; restore the exact prior inline values on close.
        const pageContent = document.getElementById('page-content');
        const scrollLock = {
            bodyOverflow: document.body.style.overflow,
            bodyTouchAction: document.body.style.touchAction,
            pageOverflow: pageContent ? pageContent.style.overflow : null,
            pageOverscroll: pageContent ? pageContent.style.overscrollBehavior : null,
            pageTouchAction: pageContent ? pageContent.style.touchAction : null,
        };
        let scrollLockReleased = false;
        const applyScrollLock = () => {
            document.body.style.overflow = 'hidden';
            document.body.style.touchAction = 'none';
            if (pageContent) {
                pageContent.style.overflow = 'hidden';
                pageContent.style.overscrollBehavior = 'contain';
                pageContent.style.touchAction = 'none';
            }
        };
        const releaseScrollLock = () => {
            if (scrollLockReleased) return;
            scrollLockReleased = true;
            document.body.style.overflow = scrollLock.bodyOverflow;
            document.body.style.touchAction = scrollLock.bodyTouchAction;
            if (pageContent) {
                pageContent.style.overflow = scrollLock.pageOverflow;
                pageContent.style.overscrollBehavior = scrollLock.pageOverscroll;
                pageContent.style.touchAction = scrollLock.pageTouchAction;
            }
        };
        applyScrollLock();

        const modal = document.createElement('div');
        modal.id = 'drumPickerModal';
        modal.className = 'drum-sheet fixed inset-0 z-[60] pointer-events-auto';
        modal.innerHTML = `
            <div class="drum-sheet-backdrop absolute inset-0 bg-black/40 dark:bg-black/60" data-action="drum-picker-close"></div>
            <div class="drum-sheet-panel absolute bottom-0 left-0 right-0 bg-white text-zinc-900 dark:bg-zinc-900 dark:text-zinc-100 rounded-t-2xl border-t border-zinc-200 dark:border-white/10 flex flex-col drum-sheet-safe">
                <div class="w-10 h-1 rounded-full bg-zinc-300 dark:bg-white/20 mx-auto drum-sheet-handle flex-shrink-0"></div>
                <div class="flex items-start justify-between gap-3 px-4 pt-1 pb-2 drum-sheet-header">
                    <div class="min-w-0">
                        <div class="drum-sheet-eyebrow text-[11px] uppercase tracking-wider text-zinc-500 dark:text-zinc-500 font-semibold truncate">${escapeHtml(exerciseName)}</div>
                        <div class="drum-sheet-title text-base font-bold text-zinc-900 dark:text-zinc-100 truncate">${field === 'reps' ? 'Повторения' : 'Вес'}${setNumber ? ` · подход ${escapeHtml(setNumber)}` : ''}</div>
                    </div>
                    <button type="button" data-action="drum-picker-close" class="w-8 h-8 rounded-xl bg-zinc-100 text-zinc-500 dark:bg-white/5 dark:text-zinc-400 text-sm flex-shrink-0">✕</button>
                </div>

                <div class="px-4 drum-sheet-presets ${field === 'reps' ? 'hidden' : ''}" data-role="drum-presets">
                    <div class="flex gap-1.5">
                        ${DRUM_PRESETS.map(delta => {
                            const label = formatDrumPresetLabel(delta);
                            const abs = String(Math.abs(delta)).replace('.', ',');
                            const verb = delta > 0 ? 'Увеличить' : 'Уменьшить';
                            return `
                                <button type="button" data-preset="${delta}"
                                        aria-label="${verb} вес на ${abs} кг"
                                        title="${verb} на ${abs} кг"
                                        class="drum-preset-btn flex-1 min-w-0 whitespace-nowrap py-2 rounded-xl bg-zinc-100 border border-zinc-200 text-zinc-700 dark:bg-white/5 dark:border-white/10 dark:text-zinc-200 text-[12px] font-semibold btn-press disabled:opacity-35 disabled:cursor-not-allowed">
                                    ${label}
                                </button>
                            `;
                        }).join('')}
                    </div>
                </div>

                <div class="flex gap-3 px-5 mt-2 mb-1 drum-sheet-labels">
                    <div class="flex-1 text-[10px] uppercase tracking-wider text-zinc-500 text-center font-semibold">Вес</div>
                    <div class="flex-1 text-[10px] uppercase tracking-wider text-zinc-500 text-center font-semibold">Повторения</div>
                </div>

                <div class="relative px-4 drum-sheet-picker">
                    <div class="drum-overlay-line"></div>
                    <div class="flex gap-3">
                        <div class="flex-1 flex gap-1 min-w-0 ${field === 'reps' ? 'drum-group-dim' : ''}" data-drum-group="weight">
                            <div class="flex-1 min-w-0 drum drum-value text-2xl" data-drum="whole"></div>
                            <div class="w-12 flex-shrink-0 drum drum-value text-2xl" data-drum="tenths"></div>
                        </div>
                        <div class="flex-1 min-w-0 drum drum-value text-2xl ${field === 'weight' ? 'drum-group-dim' : ''}" data-drum-group="reps" data-drum="reps"></div>
                    </div>
                    <div class="drum-mask drum-mask-top"></div>
                    <div class="drum-mask drum-mask-bottom"></div>
                </div>

                <div class="px-4 mt-2 drum-sheet-actions">
                    <button type="button" data-action="drum-picker-save" class="drum-save-btn w-full py-3 rounded-2xl bg-lime-500 text-zinc-950 font-bold text-sm shadow-md btn-press">
                        Сохранить подход
                    </button>
                </div>
            </div>
        `;

        // While a preset smooth-scroll is animating, scroll events report the
        // intermediate drum position. Treat `weightTenths` as the source of
        // truth until the animation settles (or the user grabs the drum), so
        // rapid +5 / −1 taps accumulate from the intended target instead of
        // overwriting it with a half-finished scroll index.
        let presetScrollActive = false;
        let presetSettleTimer = null;
        let closed = false;
        const stopPresetScroll = () => {
            presetScrollActive = false;
            if (presetSettleTimer) {
                clearTimeout(presetSettleTimer);
                presetSettleTimer = null;
            }
        };
        const holdPresetScroll = () => {
            presetScrollActive = true;
            if (presetSettleTimer) clearTimeout(presetSettleTimer);
            presetSettleTimer = setTimeout(() => {
                presetSettleTimer = null;
                presetScrollActive = false;
            }, 450);
        };

        const onKeydown = (e) => {
            if (e.key === 'Escape') close();
        };

        const close = () => {
            if (closed) return;
            closed = true;
            stopPresetScroll();
            if (DRUM_KEYDOWN_HANDLER) document.removeEventListener('keydown', DRUM_KEYDOWN_HANDLER);
            DRUM_KEYDOWN_HANDLER = null;
            input.classList.remove('drum-source-active');
            modal.remove();
            releaseScrollLock();
            this._drumPickerCleanup = null;
        };
        // Workouts.destroy() can run while the sheet is open (logout / screen
        // teardown); it must release the scroll lock and timers too.
        this._drumPickerCleanup = () => {
            stopPresetScroll();
            releaseScrollLock();
        };

        const fillDrum = (name, values, formatter) => {
            const drum = modal.querySelector(`[data-drum="${name}"]`);
            if (!drum) return null;
            drum.innerHTML = values.map((v, i) => `<div class="drum-item">${formatter(v, i)}</div>`).join('');
            return drum;
        };

        const wholeDrum = fillDrum('whole', Array.from({ length: DRUM_WEIGHT_MAX + 1 }, (_, i) => i), v => String(v));
        const tenthsDrum = fillDrum('tenths', DRUM_TENTHS, v => `.${v}`);
        const repsDrum = fillDrum('reps', Array.from({ length: DRUM_REPS_MAX }, (_, i) => i + 1), v => String(v));

        // Live item height so the compact (36px) layout keeps index math exact.
        const getItemHeight = (drum) => {
            const css = parseFloat(getComputedStyle(drum).getPropertyValue('--drum-item-height'));
            return Number.isFinite(css) && css > 0 ? css : DRUM_ITEM_HEIGHT;
        };

        // Snap offset: with padding == (clientHeight - itemHeight) / 2 the first and
        // last items both reach the indicator, so index maps linearly to scrollTop.
        const getBaseOffset = (drum) => {
            const padTop = parseFloat(getComputedStyle(drum).paddingTop) || 0;
            return padTop + getItemHeight(drum) / 2 - drum.clientHeight / 2;
        };

        const getIndex = (drum) => {
            const count = drum?.children.length || 0;
            if (!count) return 0;
            const itemHeight = getItemHeight(drum);
            return Math.min(count - 1, Math.max(0, Math.round((drum.scrollTop - getBaseOffset(drum)) / itemHeight)));
        };

        const scrollToIndex = (drum, index, smooth = true) => {
            const count = drum?.children.length || 0;
            if (!count) return;
            const clamped = Math.min(count - 1, Math.max(0, index));
            drum.scrollTo({ top: getBaseOffset(drum) + clamped * getItemHeight(drum), behavior: smooth ? 'smooth' : 'auto' });
        };

        // Opacity/scale fade around the centered selection
        const refreshDrum = (drum) => {
            const count = drum?.children.length || 0;
            if (!count) return 0;
            const index = getIndex(drum);
            Array.from(drum.children).forEach((item, i) => {
                const distance = Math.abs(i - index);
                item.style.opacity = Math.max(0.15, 1 - distance * 0.28).toFixed(2);
                item.style.transform = `scale(${(1 - Math.min(distance, 4) * 0.06).toFixed(3)})`;
                item.classList.toggle('is-selected', distance === 0);
            });
            return index;
        };

        const readWeightTenthsFromDrums = () => drumClampTenths(
            getIndex(wholeDrum) * 10 + getIndex(tenthsDrum)
        );
        const readRepsFromDrum = () => {
            const count = repsDrum?.children.length || 0;
            return count ? Math.min(DRUM_REPS_MAX, Math.max(1, getIndex(repsDrum) + 1)) : reps;
        };
        const updatePresetButtons = () => {
            if (!modal.isConnected) return;
            modal.querySelectorAll('[data-preset]').forEach((btn) => {
                const delta = parseFloat(btn.dataset.preset);
                if (!Number.isFinite(delta)) return;
                const atLimit = delta < 0
                    ? weightTenths <= 0
                    : weightTenths >= DRUM_WEIGHT_MAX_TENTHS;
                btn.disabled = atLimit;
            });
        };
        const syncWeightFromDrums = () => {
            weightTenths = readWeightTenthsFromDrums();
            updatePresetButtons();
            return weightTenths;
        };
        const syncRepsFromDrum = () => {
            reps = readRepsFromDrum();
            return reps;
        };
        const syncFromDrums = ({ forceWeight = false } = {}) => {
            if (forceWeight || !presetScrollActive) {
                weightTenths = readWeightTenthsFromDrums();
            }
            reps = readRepsFromDrum();
            updatePresetButtons();
            return weightTenths;
        };

        const onScroll = (drum) => {
            if (drum._drumRaf) return;
            drum._drumRaf = requestAnimationFrame(() => {
                drum._drumRaf = null;
                refreshDrum(drum);
                if (drum === repsDrum) {
                    // Scrolling repetitions never changes the weight target.
                    syncRepsFromDrum();
                    return;
                }
                if (!presetScrollActive) {
                    syncWeightFromDrums();
                }
            });
        };

        [wholeDrum, tenthsDrum, repsDrum].forEach(drum => {
            if (!drum) return;
            drum.addEventListener('scroll', () => onScroll(drum), { passive: true });
        });

        // A real touch/wheel on the weight columns cancels pending preset
        // motion so the user's drag wins immediately.
        const onWeightInteract = () => {
            if (presetScrollActive) stopPresetScroll();
        };
        [wholeDrum, tenthsDrum].forEach((drum) => {
            if (!drum) return;
            drum.addEventListener('touchstart', onWeightInteract, { passive: true });
            drum.addEventListener('pointerdown', onWeightInteract);
            drum.addEventListener('wheel', onWeightInteract, { passive: true });
        });

        // Presets move the weight in tenths, carrying into the next whole kg
        // automatically (e.g. 9.7 + 5 -> 14.7). Negative deltas mirror them.
        const applyPreset = (delta) => {
            const step = Number(delta);
            if (!Number.isFinite(step) || step === 0) return;
            // Do not round-trip through the drum scroll position here: smooth
            // scrolling is asynchronous and a rapid second tap would read a
            // half-way index (the old +5 +5 -> wrong weight bug).
            const nextTenths = applyDrumWeightDeltaTenths(weightTenths, step);
            if (nextTenths === weightTenths) {
                updatePresetButtons();
                return;
            }
            weightTenths = nextTenths;
            holdPresetScroll();
            scrollToIndex(wholeDrum, drumWholeFromTenths(nextTenths), true);
            scrollToIndex(tenthsDrum, drumTenthsFromTenths(nextTenths), true);
            updatePresetButtons();
        };

        const save = async () => {
            // While the preset animation is running `weightTenths` is already
            // the final value; otherwise commit whatever the user scrolled to.
            if (!presetScrollActive) weightTenths = readWeightTenthsFromDrums();
            reps = readRepsFromDrum();
            const weight = drumTenthsToWeight(weightTenths);
            const setId = row?.dataset.setId ? parseInt(row.dataset.setId, 10) : null;
            if (field === 'weight' && weightInput) this.setInputValue(weightInput, this.formatDrumWeight(weight));
            if (repsInput) this.setInputValue(repsInput, reps);
            // Persist immediately so a completion that races the 400ms debounced
            // save never loses the just-picked weight or reps.
            if (setId && app?.state?.tokens?.access && this.isRealSetId(setId)) {
                const patch = {};
                if (field === 'weight') patch.weight_kg = weight;
                else if (field === 'reps') patch.reps = reps;
                await API.patch(`/workouts/sets/${setId}`, patch, app.state.tokens.access).catch(() => {});
            }
            // No toast and no focus/scroll jump: the sheet closes in place, the
            // row keeps its completed state and the pulse confirms the write.
            this.flashSetSaved(row);
            close();
        };

        modal.addEventListener('click', (e) => {
            const action = e.target.closest('[data-action]')?.dataset.action;
            if (action === 'drum-picker-close') close();
            if (action === 'drum-picker-save') save();
            const preset = e.target.closest('[data-preset]')?.dataset.preset;
            if (preset != null) applyPreset(parseFloat(preset));
        });
        DRUM_KEYDOWN_HANDLER = onKeydown;
        document.addEventListener('keydown', onKeydown);

        (document.getElementById('modals') || document.body).appendChild(modal);
        input.classList.add('drum-source-active');

        // Position drums on the current values without animation, then paint.
        // Double rAF so the sheet has been laid out before clientHeight is read.
        requestAnimationFrame(() => requestAnimationFrame(() => {
            if (closed) return;
            const startTenths = drumWeightToTenths(startWeight);
            scrollToIndex(wholeDrum, drumWholeFromTenths(startTenths), false);
            scrollToIndex(tenthsDrum, drumTenthsFromTenths(startTenths), false);
            scrollToIndex(repsDrum, startReps - 1, false);
            [wholeDrum, tenthsDrum, repsDrum].forEach(refreshDrum);
            syncFromDrums({ forceWeight: true });
        }));
    },

    // Remove the drum picker's global keydown listener (and release any open
    // sheet state such as the page scroll lock / preset timer) on teardown.
    cleanupDrumPicker() {
        if (DRUM_KEYDOWN_HANDLER) {
            document.removeEventListener('keydown', DRUM_KEYDOWN_HANDLER);
            DRUM_KEYDOWN_HANDLER = null;
        }
        if (this._drumPickerCleanup) {
            this._drumPickerCleanup();
            this._drumPickerCleanup = null;
        }
        document.getElementById('drumPickerModal')?.remove();
        document.querySelectorAll('.drum-source-active').forEach((el) => {
            el.classList.remove('drum-source-active');
        });
    },
};
