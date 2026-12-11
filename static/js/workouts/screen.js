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
import {
    AI_START_ICON,
    CAROUSEL_GAP_PX,
    DRUM_ITEM_HEIGHT,
    DRUM_PRESETS,
    DRUM_REPS_MAX,
    DRUM_TENTHS,
    DRUM_WEIGHT_MAX,
    DRUM_WEIGHT_MAX_TENTHS,
    LOCK_ICON,
    SET_ADVANCE_DELAY_MS,
    SET_DIM,
    SET_LOCKED_MESSAGE,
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
const RESISTANCE_EQUIPMENT = new Set(['bike', 'elliptical', 'rower', 'stair_climber']);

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

const parseSetField = (field, raw) => {
    const text = String(raw ?? '').trim();
    if (field === 'duration') {
        const minutes = parseFloat(text);
        return isNaN(minutes) || minutes <= 0 ? null : Math.round(minutes * 60);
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
            const value = parseSetField(field, input.value);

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
            const rows = exerciseContainer.querySelectorAll('[data-set-id]');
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
            const rows = exerciseContainer.querySelectorAll('[data-set-id]');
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
                const toggle = row.querySelector('[data-action="toggle-set"]');
                if (toggle?.dataset.completed === 'true') {
                    app?.showToast(SET_LOCKED_MESSAGE, 'info');
                    return;
                }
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
                const setId = parseInt(row.dataset.setId);
                if (isNaN(setId)) {
                    console.error('Invalid setId found:', row.dataset.setId);
                    return;
                }

                // Read every editable field of this row, so a cardio set sends
                // its time/distance and a strength set keeps sending weight/reps.
                const fieldPayload = {};
                row.querySelectorAll('[data-field]').forEach(inp => {
                    const modelKey = SET_FIELD_MODEL[inp.dataset.field];
                    if (!modelKey) return;
                    fieldPayload[modelKey] = parseSetField(inp.dataset.field, inp.value);
                });

                const wasCompleted = button.dataset.completed === 'true';
                const isCompleted = !wasCompleted;

                const applyToggleState = (completed) => {
                    if (session) {
                        const sessionSet = this.findSetInSession(session, setId);
                        if (sessionSet) {
                            Object.assign(sessionSet, fieldPayload);
                            sessionSet.is_completed = completed;
                            if (isCardio) this.updateCardioSummaryUI(session);
                        }
                        this.updateWorkoutMetricsUI(session);
                    }
                    if (completed) {
                        button.dataset.completed = 'true';
                        button.className = TOGGLE_BASE + ' ' + TOGGLE_COMPLETED;
                        button.textContent = '\u2713';

                        row.querySelector('[data-set-number]').classList.add(...SET_DIM);
                        row.querySelectorAll('input').forEach(inp => inp.classList.add(...SET_DIM));
                        row.querySelectorAll('label').forEach(lbl => lbl.classList.add(...SET_DIM));

                        button.disabled = false;
                    } else {
                        button.dataset.completed = 'false';
                        button.className = TOGGLE_BASE + ' ' + TOGGLE_UNCOMPLETED;

                        const setNumberSpan = row.querySelector('[data-set-number]');
                        setNumberSpan.classList.remove(...SET_DIM);
                        setNumberSpan.classList.add(SET_NUMBER_IDLE);
                        row.querySelectorAll('input').forEach(inp => inp.classList.remove(...SET_DIM));
                        row.querySelectorAll('label').forEach(lbl => lbl.classList.remove(...SET_DIM));

                        button.textContent = '\u2713';
                        button.disabled = false;
                    }
                };

                button.disabled = true;
                button.textContent = '...';
                applyToggleState(isCompleted);
                if (isCompleted) {
                    this.flashSetSaved(row);
                    this.scheduleCarouselAdvance(session, row);
                    if (this.activeRestForSetId) {
                        this.restSavedBySetId = setId;
                        await this.stopAndSaveRestTimer(session);
                        const savedSet = this.lastSavedRestSetId
                            ? this.findSetInSession(session, this.lastSavedRestSetId) : null;
                        if (savedSet && savedSet.rest_time_seconds != null) {
                            this.applyRestTimeInline(this.lastSavedRestSetId, savedSet.rest_time_seconds);
                        }
                    }
                    if (session) {
                        const { exercise: ex, set: sessionSet } = this.findExerciseOfSet(session, setId);
                        // Cardio is a continuous effort, not a set/reps cycle, so
                        // the rest timer never starts on its own between intervals.
                        // Only start it if this is NOT the last set of the exercise.
                        if (!isCardio && ex && sessionSet && sessionSet.set_number < (ex.sets || []).length) {
                            if (!(this.restAutoStart && this.restAutoStart.get(ex.id) === false)) {
                                this.startRestTimer(sessionSet, ex, session);
                            }
                        }
                    }
                } else {
                    if (session) {
                        this.undoRestTimeSave(session, setId, isLocal, token);
                    }
                    if (this.activeRestForSetId === setId) {
                        this.dismissRestTimer();
                    }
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

                // Auto-save server sessions to localStorage so progress survives
                // network drops mid-workout.
                if (session) {
                    this.autoSaveSession(session);
                }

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
                        if (session) this.undoRestTimeSave(session, setId, isLocal, token);
                        if (this.activeRestForSetId === setId) {
                            this.dismissRestTimer();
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

    async renderCountdown(container, onComplete) {
        const overlay = document.createElement('div');
        overlay.className = 'fixed inset-0 z-[100] flex items-center justify-center modal-backdrop transition-opacity';
        overlay.innerHTML = `
            <div id="countdown" class="text-7xl font-bold text-white tabular-nums animate-pulse">3</div>
        `;
        document.body.appendChild(overlay);

        let count = 3;
        const display = overlay.querySelector('#countdown');
        
        const interval = setInterval(() => {
            count--;
            if (count > 0) {
                display.textContent = count;
            } else {
                clearInterval(interval);
                document.body.removeChild(overlay);
                onComplete();
            }
        }, 1000);
    },

    // ===== AI workout coach =====

    /**
     * The coach's plan for one session, kept on the instance so the exercise
     * cards can look up their own targets while the screen renders. Returns the
         * payload on success and null on anything else - offline, quota, a model
         * that did not answer - because the workout starts with or without it.
         */
    async renderTemplateDetails(container, app, template) {
        this.app = app;
        const html = `
            <div class="p-4">
                <div class="flex items-center justify-between mb-4">
                    <button data-action="back-to-workouts" class="text-surface-500 hover:text-surface-900">←</button>
                    <h2 class="text-xl font-bold">${this.escapeHtml(template.name)}</h2>
                    <div class="flex gap-2">
                        <button data-action="edit-template" data-template-id="${template.id}" class="text-surface-500 hover:text-primary-600">✏️</button>
                        <button data-action="delete-template" data-template-id="${template.id}" class="text-surface-500 hover:text-red-500">🗑️</button>
                    </div>
                </div>

                <div class="glass rounded-xl p-4">
                    <h3 class="font-semibold mb-3">Упражнения (${template.exercises.length})</h3>
                    <ul class="space-y-2">
                        ${template.exercises.map(ex => {
                            const cardio = (ex.exercise_type || 'weight_reps') !== 'weight_reps';
                            const target = cardio
                                ? [
                                    ex.target_duration_seconds ? formatClock(ex.target_duration_seconds) : null,
                                    ex.target_distance_m ? formatKm(ex.target_distance_m) : null,
                                ].filter(Boolean).join(' · ') || '—'
                                : `${ex.target_reps ?? '—'} повт.`;
                            return `
                            <li class="text-sm py-2 border-b  last:border-0">
                                ${this.escapeHtml(ex.name)} - ${ex.target_sets} подх. × ${target}
                            </li>`;
                        }).join('')}
                    </ul>
                </div>
            </div>
        `;
        container.innerHTML = html;

        container.querySelector('[data-action="back-to-workouts"]').addEventListener('click', () => {
            this.render(container, app);
        });

        container.querySelector('[data-action="edit-template"]').addEventListener('click', () => {
            this.showEditTemplateModal(app, template);
        });

        container.querySelector('[data-action="delete-template"]').addEventListener('click', async () => {
            if (!await Components.confirmModal({
                title: 'Удалить шаблон?',
                message: `Шаблон «${template.name}» будет удалён безвозвратно.`,
                confirmText: 'Удалить',
                confirmClass: 'bg-red-600 hover:bg-red-700 text-white shadow-md',
                cancelText: 'Назад'
            })) return;
            try {
                await API.delete(`/workouts/templates/${template.id}`, app.state.tokens.access);
                app.showToast('Шаблон удален', 'info');
                this.render(container, app);
            } catch (err) {
                app.showToast(err.message || 'Ошибка удаления', 'error');
            }
        });
    },

    // Render a single set row's HTML (set row div + optional inline rest time)
    // so it can be reused both in full screen renders and in DOM insertions.
     renderSetRowHtml(set, setIndex, setsArr, prevText, exercise = null) {
        if (isCardioExercise(exercise)) {
            return this.renderCardioSetRowHtml(set, setIndex, setsArr, prevText, exercise);
        }
        return `
            <div class="set-row flex items-center gap-2 glass p-1.5 rounded-2xl relative" data-set-id="${set.id}">
                
                    <button type="button"
                            data-action="delete-set"
                            data-set-id="${set.id}"
                            class="delete-set-btn-start w-7 h-7 rounded-xl glass text-surface-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 flex-shrink-0 flex items-center justify-center transition-colors"
                            aria-label="Удалить подход">
                        <span class="text-xs font-bold leading-none">✕</span>
                    </button>
                
                <span class="font-bold w-6 text-center text-xs ${set.is_completed ? SET_DIM.join(' ') : SET_NUMBER_IDLE}" data-set-number="${set.set_number}">${set.set_number}</span>
                <div class="set-prev w-14 flex flex-col items-center justify-center flex-shrink-0" title="Прошлый подход">
                    <label class="text-[9px] text-surface-500 uppercase font-semibold text-center">Пред.</label>
                    <span class="text-[11px] font-semibold text-surface-600 dark:text-surface-300 h-8 flex items-center justify-center truncate leading-tight">${prevText}</span>
                </div>

                <div class="set-field flex-1 min-w-[60px] flex flex-col">
                    <label class="text-[9px] text-surface-500 uppercase font-semibold text-center">Вес</label>
                    <input type="number" min="0" step="0.1" placeholder="—" inputmode="none" readonly
                           value="${set.weight_kg != null && set.weight_kg > 0 ? set.weight_kg : ''}"
                           class="w-full h-10 text-center text-lg font-bold rounded-xl glass-input focus:border-primary-500 focus:outline-none cursor-pointer ${set.is_completed ? SET_DIM.join(' ') : ''}"
                           data-field="weight">
                </div>

                <div class="set-field flex-1 min-w-[60px] flex flex-col">
                    <label class="text-[9px] text-surface-500 uppercase font-semibold text-center">Повт</label>
                    <input type="number" min="1" placeholder="—" inputmode="none" readonly
                           value="${set.reps != null && set.reps > 0 ? set.reps : ''}"
                           class="w-full h-10 text-center text-lg font-bold rounded-xl glass-input focus:border-primary-500 focus:outline-none cursor-pointer ${set.is_completed ? SET_DIM.join(' ') : ''}"
                           data-field="reps">
                </div>

                <div class="set-field set-field--rpe flex-1 min-w-[50px] flex flex-col">
                    <label class="text-[9px] text-surface-500 uppercase font-semibold text-center">RPE</label>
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

    // Cardio row: time and distance replace weight and reps, and the secondary
    // measurements sit on a second line so the row still fits a phone.
    renderCardioSetRowHtml(set, setIndex, setsArr, prevText, exercise) {
        const equipment = exercise?.equipment || '';
        const hasDistance = (exercise?.exercise_type || '') === 'duration_distance';
        const showIncline = equipment === 'treadmill' && (exercise?.exercise_type || '') === 'duration_distance';
        const showResistance = RESISTANCE_EQUIPMENT.has(equipment);
        const dim = set.is_completed ? SET_DIM.join(' ') : '';
        const pace = formatPace(cardioSeconds(set), cardioMeters(set));
        return `
            <div class="set-row flex flex-col gap-1.5 glass p-1.5 rounded-2xl relative" data-set-id="${set.id}">
                <div class="flex items-center gap-1.5 w-full">
                    <button type="button"
                            data-action="delete-set"
                            data-set-id="${set.id}"
                            class="delete-set-btn-start w-7 h-7 rounded-xl glass text-surface-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 flex-shrink-0 flex items-center justify-center transition-colors"
                            aria-label="Удалить подход">
                        <span class="text-xs font-bold leading-none">✕</span>
                    </button>

                    <span class="font-bold w-6 text-center text-xs ${set.is_completed ? dim : SET_NUMBER_IDLE}" data-set-number="${set.set_number}">${set.set_number}</span>
                    <div class="set-prev w-16 flex flex-col items-center justify-center flex-shrink-0" title="Прошлый подход">
                        <label class="text-[9px] text-surface-500 uppercase font-semibold text-center">Пред.</label>
                        <span class="text-[10px] font-semibold text-surface-600 dark:text-surface-300 h-8 flex items-center justify-center truncate leading-tight text-center">${prevText}</span>
                    </div>

                    <div class="flex-1 grid ${hasDistance ? 'grid-cols-2' : 'grid-cols-1'} gap-1.5 min-w-0">
                        <div class="set-field flex flex-col min-w-0">
                            <label class="text-[9px] text-surface-500 uppercase font-semibold text-center">Время, мин</label>
                            <input type="number" min="0" step="0.5" placeholder="—" inputmode="decimal"
                                   value="${minutesValue(set)}"
                                   class="w-full h-10 text-center text-lg font-bold rounded-xl glass-input focus:border-primary-500 focus:outline-none ${dim}"
                                   data-field="duration">
                        </div>
                        ${hasDistance ? `
                        <div class="set-field flex flex-col min-w-0">
                            <label class="text-[9px] text-surface-500 uppercase font-semibold text-center">Дистанция, км</label>
                            <input type="number" min="0" step="0.01" placeholder="—" inputmode="decimal"
                                   value="${kmValue(set)}"
                                   class="w-full h-10 text-center text-lg font-bold rounded-xl glass-input focus:border-primary-500 focus:outline-none ${dim}"
                                   data-field="distance">
                        </div>` : ''}
                    </div>

                    <button data-action="toggle-set" data-completed="${set.is_completed ? 'true' : 'false'}"
                            class="${TOGGLE_BASE} ${set.is_completed ? TOGGLE_COMPLETED : TOGGLE_UNCOMPLETED}">
                        ✓
                    </button>
                </div>

                <div class="flex items-center gap-1.5 pl-7 pr-0.5">
                    ${showIncline ? `
                    <div class="set-field flex flex-col w-20 flex-shrink-0">
                        <label class="text-[9px] text-surface-500 uppercase font-semibold text-center">Наклон, %</label>
                        <input type="number" min="0" max="30" step="0.5" placeholder="—" inputmode="decimal"
                               value="${set.incline_percent != null ? Number(set.incline_percent) : ''}"
                               class="w-full h-8 text-center text-sm font-semibold rounded-xl glass-input focus:border-primary-500 focus:outline-none ${dim}"
                               data-field="incline">
                    </div>` : ''}
                    ${showResistance ? `
                    <div class="set-field flex flex-col w-20 flex-shrink-0">
                        <label class="text-[9px] text-surface-500 uppercase font-semibold text-center">Сопр.</label>
                        <input type="number" min="0" max="50" step="1" placeholder="—" inputmode="numeric"
                               value="${set.resistance_level != null ? set.resistance_level : ''}"
                               class="w-full h-8 text-center text-sm font-semibold rounded-xl glass-input focus:border-primary-500 focus:outline-none ${dim}"
                               data-field="resistance">
                    </div>` : ''}

                    <div class="set-field set-field--rpe w-16 flex-shrink-0">
                        <label class="text-[9px] text-surface-500 uppercase font-semibold text-center">RPE</label>
                        <div class="set-rpe">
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

                    <button type="button" data-action="toggle-cardio-extra"
                            class="px-2 h-8 rounded-xl glass text-[10px] font-semibold text-surface-500 hover:text-primary-600 transition-colors"
                            aria-expanded="false">Доп.</button>
                    <span data-cardio-pace class="ml-auto text-[10px] font-semibold text-surface-500 dark:text-surface-400 truncate">${pace ? `темп ${pace}` : ''}</span>
                </div>

                <div data-cardio-extra class="hidden grid grid-cols-2 gap-1.5 pl-7 pr-0.5">
                    <div class="set-field flex flex-col min-w-0">
                        <label class="text-[9px] text-surface-500 uppercase font-semibold text-center">Калории</label>
                        <input type="number" min="0" max="10000" step="1" placeholder="—" inputmode="numeric"
                               value="${set.calories != null ? set.calories : ''}"
                               class="w-full h-8 text-center text-sm rounded-xl glass-input focus:border-primary-500 focus:outline-none ${dim}"
                               data-field="calories">
                    </div>
                    <div class="set-field flex flex-col min-w-0">
                        <label class="text-[9px] text-surface-500 uppercase font-semibold text-center">Пульс, уд/мин</label>
                        <input type="number" min="30" max="250" step="1" placeholder="—" inputmode="numeric"
                               value="${set.avg_heart_rate != null ? set.avg_heart_rate : ''}"
                               class="w-full h-8 text-center text-sm rounded-xl glass-input focus:border-primary-500 focus:outline-none ${dim}"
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
        });
        // bindSetRowEvents attaches drum picker, persistence, and toggle handlers
        this.bindSetRowEvents(rowEl, this.currentSession, exercise, this.app);
        return true;
    },

    // Renumber the visible set numbers within one exercise card after a removal.
    renumberSetRows(card) {
        if (!card) return;
        card.querySelectorAll('[data-set-id]').forEach((row, i) => {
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
            const newLastRow = card.querySelector(`[data-set-id="${newLast.id}"]`);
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
        const savedRestState = wasSameSession && this.restTimerStartTime != null ? {
            restTimerStartTime: this.restTimerStartTime,
            restTimerTargetTimestamp: this.restTimerTargetTimestamp,
            restTimerPlannedDuration: this.restTimerPlannedDuration,
            restTimerMode: this.restTimerMode,
            restTimerPresetSeconds: this.restTimerPresetSeconds,
            restTimerOvertime: this.restTimerOvertime,
            activeRestForSetId: this.activeRestForSetId,
            activeRestExerciseId: this.activeRestExerciseId,
            lastSavedRestSetId: this.lastSavedRestSetId,
            restSavedBySetId: this.restSavedBySetId,
        } : null;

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
                session = this.getActiveLocalSession();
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
        // Extract ai_plan from session if backend includes it (cold start / resume)
        if (session.ai_plan_json && (!this.aiPlan || this.aiPlan.sessionId !== session.id)) {
            try {
                const parsedPlan = JSON.parse(session.ai_plan_json);
                this.aiPlan = { ...parsedPlan, sessionId: session.id };
                this.persistAiPlan(session.id, this.aiPlan);
            } catch (e) {
                console.warn('[Workouts] Failed to parse ai_plan_json:', e);
            }
        } else if (session.ai_plan && (!this.aiPlan || this.aiPlan.sessionId !== session.id)) {
            // Fallback for backward compatibility
            this.aiPlan = { ...session.ai_plan, sessionId: session.id };
            this.persistAiPlan(session.id, this.aiPlan);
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

            // Final fallback — if still empty (and not free-form), show error
            if (!session.exercises || session.exercises.length === 0) {
                app.showToast('Ошибка: в тренировке нет упражнений', 'error');
                return;
            }
        }

        // For free-form local sessions, ensure exercises array exists (empty is OK)
        if (isFreeFormLocal && !session.exercises) {
            session.exercises = [];
        }
        // Local workouts saved before the cardio release only carry exercise
        // names, so recover their type/equipment from the catalog before the
        // cards decide between weight/reps and time/distance fields.
        await this.hydrateSessionExerciseMeta(session);
        // The plan belongs to the session it was made for: resuming that one keeps
        // the badges, and starting any other workout drops them.
        if (this.aiPlan && String(this.aiPlan.sessionId) !== String(session.id)) {
            this.aiPlan = null;
        }
        // A backgrounded/screen-locked tab lost the in-memory plan; re-hydrate
        // it from the cache so the badges survive the resume before any network
        // round-trip. The live plan is still refreshed when it is asked for.
        if (!this.aiPlan) {
            const cachedPlan = this.restoreAiPlan(session.id || session.key);
            if (cachedPlan) this.aiPlan = { ...cachedPlan, sessionId: session.id || session.key };
        }

        // Handle pending AI plan status. Prefer the WebSocket push the backend
        // already emits (workout_plan_ready); poll only as a fallback when the
        // socket is not connected, and with fewer attempts than the start path.
        const sessionIdForPolling = session.isLocal ? session.key : session.id;
        if (session.ai_plan_status === 'pending' && sessionIdForPolling && !this.isLocalSession(session)) {
            if (window.App?.state?.isOnline !== false && navigator.onLine !== false) {
                let wsCleanup = null;
                const applyPlan = (plan) => {
                    if (wsCleanup) { wsCleanup(); wsCleanup = null; }
                    this.cancelAiPlanPoll();
                    this.aiPlan = plan ? { ...plan, sessionId: sessionIdForPolling } : null;
                    if (this.aiPlan) this.persistAiPlan(sessionIdForPolling, this.aiPlan);
                    this.updateAiPlanBadges(container, session);
                };
                if (app.realtime) {
                    const wsHandler = (payload) => {
                        if (payload && String(payload.session_id) === String(sessionIdForPolling)) {
                            applyPlan(payload.plan);
                        }
                    };
                    wsCleanup = app.realtime.on('workout_plan_ready', wsHandler);
                }
                // Fallback poll only when there is no live socket to receive the
                // push; the WS handler cancels it the moment a plan lands.
                if (!app.realtime || !app.realtime.isConnected()) {
                    this.pollForAiPlan(app, sessionIdForPolling, container, { maxAttempts: 8 }).catch(err => {
                        console.warn('[Workouts] AI plan polling failed:', err);
                    });
                }
            }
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

const exerciseCards = (session.exercises || []).map((ex, index, arr) => {
            const historyPoints = completedHistorySessions
                .map(s => {
                    const matchEx = (s.exercises || []).find(e => e.name.trim().toLowerCase() === ex.name.trim().toLowerCase());
                    if (!matchEx) return null;
                    const tonnage = (matchEx.sets || []).reduce((sum, set) => sum + ((set.weight_kg || 0) * (set.reps || 0)), 0);
                    return tonnage > 0 ? tonnage : null;
                })
                .filter(v => v != null && v > 0)
                .slice(-10);

            const dynamicsHtml = this.renderExerciseDynamics(historyPoints);

             return `
              <div class="workout-card snap-center glass rounded-3xl p-3 flex flex-col" data-exercise-id="${ex.id}" data-has-history="${historyPoints.length > 0 ? 'true' : 'false'}">
                <div class="workout-card__head">
                    <div class="workout-card__title-row">
                        <h3 class="workout-card__title" title="${this.escapeHtml(ex.name)}">${this.escapeHtml(ex.name)}</h3>
                        ${isCardioExercise(ex) ? `<span class="ml-1 flex-shrink-0 px-1.5 py-0.5 rounded-full text-[9px] font-semibold uppercase tracking-wide bg-sky-500/10 text-sky-600 dark:text-sky-300 border border-sky-500/20">Кардио</span>` : ''}
                        <button type="button" data-action="open-reorder-menu" data-ex-id="${ex.id}"
                                class="workout-card__tool"
                                aria-label="Изменить порядок упражнений" title="Порядок упражнений">
                            <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 8h16M4 16h16"/></svg>
                        </button>
                    </div>
                </div>

                <div class="exercise-module">
                    <div class="exercise-module__insight">
                        <div class="exercise-module__dynamics" aria-label="Динамика упражнения">
                            <span class="exercise-module__label">Динамика</span>
                            ${dynamicsHtml}
                        </div>
                        <div class="exercise-module__ai" data-ai-analysis>
                            <span class="exercise-module__label">ИИ</span>
                            <span class="exercise-module__ai-value" data-ai-badge>&mdash;</span>
                        </div>
                    </div>
                    <div class="exercise-module__ai-tip" data-ai-tip hidden>
                        <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2l1.6 5.2L19 9l-5.4 1.8L12 16l-1.6-5.2L5 9l5.4-1.8L12 2zm7 11l.9 2.6L22 16.5l-2.1.9L19 20l-.9-2.6L16 16.5l2.1-.9L19 13z"/></svg>
                        <span data-ai-tip-text></span>
                    </div>
                    <div class="exercise-module__timer" data-timer-panel-content>
                        ${this.renderTimerPanel(ex)}
                    </div>
                </div>

                   <div class="space-y-1.5" data-set-container>
                      ${(ex.sets || []).map((set, setIndex, setsArr) => {
                          const prevText = this.computePrevText(ex, setIndex, completedHistorySessions);
                          return this.renderSetRowHtml(set, setIndex, setsArr, prevText, ex);
                      }).join('')}
                    ${isCardioExercise(ex) ? `<div class="pt-0.5 text-[11px] font-semibold text-sky-600 dark:text-sky-300" data-cardio-summary>${cardioSummaryText(ex)}</div>` : ''}
                    <div class="flex items-center justify-between gap-2 pt-1.5" data-add-set-buttons>
                        <button type="button" data-action="add-set" data-ex-id="${ex.id}"
                                class="flex items-center gap-1 text-xs font-semibold text-lime-600 dark:text-lime-400 hover:text-lime-700 dark:hover:text-lime-300 py-1 px-2 rounded-xl glass transition-colors">
                            <span>+</span><span>Добавить подход</span>
                        </button>
                    </div>
                 </div>
             </div>
         `}).join('');

        // Cards
        const sessionKey = session.isLocal ? session.key : session.id;
        const initialMetrics = this.getWorkoutMetrics(session);
        const initialPercent = initialMetrics.total > 0
            ? Math.round((initialMetrics.completed / initialMetrics.total) * 100)
            : 0;
         const completeCard = `
            <div class="workout-card snap-center glass rounded-2xl workout-finish-card">
                <div class="workout-finish-card__mark" aria-hidden="true">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M5 13l4 4L19 7"/></svg>
                </div>
                <h3 class="workout-finish-card__title">Готовы завершить?</h3>
                <p class="workout-finish-card__meta" id="workout-finish-meta">${initialMetrics.completed} из ${initialMetrics.total} подходов · ${initialPercent}%</p>
                <button data-action="complete-workout" data-session-id="${sessionKey}"
                        class="workout-complete-pill btn-press w-full">
                    <span>Завершить тренировку</span>
                </button>
            </div>
        `;
        const allCards = [...exerciseCards, completeCard];

        const hasExercises = (session.exercises || []).length > 0;

        let html = `
            <div class="p-3 pt-6" id="workout-container">
                <div class="workout-topbar">
                    <button type="button" data-action="back-to-workouts" class="workout-topbar__icon" aria-label="Назад к тренировкам" title="Назад">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 18l-6-6 6-6"/></svg>
                    </button>
                    <div class="workout-topbar__title">
                        <h2>${this.escapeHtml(session.name || 'Тренировка')}</h2>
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
        `;
        console.log('[Workouts] renderWorkoutScreen inserting HTML, container:', container?.tagName, container?.id);
        container.innerHTML = html;
        // The previous timer faces are gone; force the tick to re-query the DOM.
        this._restTimerDisplayEls = null;
        console.log('[Workouts] HTML inserted, calling bindWorkoutScreenEvents');

        // Scroll to first exercise card (exercises are the first cards now)
        requestAnimationFrame(() => {
            const carousel = document.getElementById('carousel');
            if (carousel) {
                const firstExerciseCard = carousel.querySelector('.workout-card[data-exercise-id]');
                if (firstExerciseCard) {
                    // Scroll so first exercise card is centered in the carousel
                    carousel.scrollLeft = firstExerciseCard.offsetLeft - (carousel.clientWidth - firstExerciseCard.offsetWidth) / 2;
                }
            }
        });

        // Event listeners for workout screen
        this.bindWorkoutScreenEvents(container, app, session);

        // The merged module shows dynamics, the coach's target and the timer at
        // once, so hydrate the badges for whatever plan is already cached and
        // fetch the plan for a resumed server session without a tab switch.
        const planPromise = (!this.isLocalSession(session)
            && !this.aiPlan
            && session.ai_plan_status !== 'pending'
            && session.ai_plan_status !== 'failed'
            && session.ai_plan_status !== 'no_exercises'
            && window.App?.state?.isOnline !== false
            && navigator.onLine !== false)
            ? this.ensureAiPlanLoaded(app, session.id)
            : null;
        // Render after starting the fetch so an in-flight plan shows the loading
        // dot instead of briefly claiming there is no advice.
        this.updateAiPlanBadges(container, session);
        if (planPromise) {
            planPromise
                .then(() => {
                    if (this.currentSession && String(this.currentSession.id) === String(session.id)) {
                        this.updateAiPlanBadges(container, this.currentSession);
                    }
                })
                .catch(() => {});
        }

        // Restore rest timer state if re-rendering the same session —
        // stopWorkoutTimer() at the top dismissed it, but the stopwatch
        // anchor and owning set are still valid for this session.
        if (savedRestState && savedRestState.restTimerStartTime != null) {
            this.restTimerStartTime = savedRestState.restTimerStartTime;
            this.restTimerMode = savedRestState.restTimerMode || this.getStoredRestTimerMode();
            this.restTimerPresetSeconds = savedRestState.restTimerPresetSeconds || this.getStoredRestTimerPreset();
            this.restTimerOvertime = savedRestState.restTimerOvertime || false;
            this.activeRestForSetId = savedRestState.activeRestForSetId;
            this.activeRestExerciseId = savedRestState.activeRestExerciseId;
            this.lastSavedRestSetId = savedRestState.lastSavedRestSetId;
            this.restSavedBySetId = savedRestState.restSavedBySetId;
            this.restTimerTargetTimestamp = savedRestState.restTimerTargetTimestamp;
            this.restTimerPlannedDuration = savedRestState.restTimerPlannedDuration;
            this.rearmRestTimer();
        }

        // Start live timer
        this.startWorkoutTimer(session);
        } catch (error) {
            console.error('[Workouts] Workout screen render error:', error);
            container.innerHTML = Components.errorState('Ошибка загрузки тренировки');
        }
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

    // Build the HTML for the horizontal circle track that replaces the
    // linear progress bar. One circle per exercise, horizontally scrollable
    // with scroll-snap.
     buildExerciseTrackHtml(session) {
        const exercises = session.exercises || [];
        const circles = this.buildExerciseTrackCircles(session);
        // circles always includes the trailing "+" add-exercise circle, so the
        // track renders even when the session has no exercises yet.
        if (!circles) return '';

        return `
            <div class="exercise-track-indicator overflow-x-auto flex items-center gap-2 pb-2 px-1" aria-label="Прогресс упражнений">
                <div class="flex items-center gap-2" id="exercise-track-circles">
                    ${circles}
                </div>
            </div>
        `;
    },

    // Just the circle buttons for a session — used both during initial render
    // and by updateExerciseTrack to rebuild the circles in place.
     buildExerciseTrackCircles(session) {
        const exercises = this.currentSession?.exercises || session.exercises || [];
        const activeIdx = this.findActiveExerciseIndex(session);

        const circles = [];

        // 1. Exercise circles (liquid fill)
        exercises.forEach((ex, i) => {
            circles.push(this.renderExerciseCircle(ex, i, activeIdx));
        });

        // 2. Add exercise button (always last)
        circles.push(this.renderAddCircle());

        return circles.join('');
    },



    // Render a single exercise circle with liquid-fill progress.
    renderExerciseCircle(ex, i, activeIdx) {
        const state = this.getExerciseTrackState(ex);
        const sets = ex.sets || [];
        const completed = sets.filter(s => s.is_completed).length;
        const total = sets.length;
        const percent = total > 0 ? Math.round((completed / total) * 100) : 0;
        const isActive = i === activeIdx;
        const fillPercent = state === 'complete' ? 100 : percent;

        return `
            <button type="button"
                    data-exercise-index="${i}"
                    data-exercise-id="${ex.id}"
                    aria-label="Упражнение ${i + 1}: ${this.escapeHtml(ex.name)}"
                    aria-current="${isActive ? 'true' : 'false'}"
                    class="exercise-track-circle ${state} ${isActive ? 'active' : ''}"
                    style="--fill-percent: ${fillPercent}%; --fill-color: ${this.getFillColor(state)}; --border-color: ${this.getBorderColor(state, isActive)};"
                    data-track-state="${state}"
                    data-track-percent="${percent}">
                <div class="circle-content">
                    ${state === 'complete'
                        ? '<svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2.5" d="M5 13l4 4L19 7"/></svg>'
                        : `<span class="exercise-number">${i + 1}</span>`}
                </div>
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

    // Resolve the liquid-fill color for a given state.
    getFillColor(state) {
        const colors = {
            empty: 'transparent',
            partial: '#1a2e05',
            active: '#1a2e05',
            complete: '#4d7c0c',
        };
        return colors[state] || 'transparent';
    },

    // Resolve the border color for a given state (active gets the accent).
    getBorderColor(state, isActive) {
        const colors = {
            empty: '#3f3f46',
            partial: '#4d7c0c',
            active: '#84cc16',
            complete: '#4d7c0c',
        };
        return (isActive && state !== 'complete') ? '#84cc16' : (colors[state] || '#3f3f46');
    },

    // Re-render the exercise track circles after a set toggle or exercise add/remove.
    updateExerciseTrack(session) {
        const container = document.getElementById('exercise-track-circles');
        if (!container) return;
        container.innerHTML = this.buildExerciseTrackCircles(session);

        // Bind click handlers
        container.querySelectorAll('[data-exercise-index]').forEach(circle => {
            circle.addEventListener('click', () => {
                const index = parseInt(circle.dataset.exerciseIndex);
                this.scrollToExerciseCard(index);
            });
        });

        // "+" circle opens the add-exercise modal
        const addCircle = container.querySelector('[data-action="add-exercise-from-track"]');
        if (addCircle) {
            addCircle.addEventListener('click', async (e) => {
                e.stopPropagation();
                e.preventDefault();
                await this.showAddExerciseModal(this.app, session, session.isLocal ? session.key : session.id);
            });
        }

        // Auto-center the active exercise circle in the scroll port
        const track = container.parentElement;
        if (!track || !track.parentElement) return;
        const activeCircle = container.querySelector('.exercise-track-circle.active');
        if (activeCircle) {
            const trackRect = track.parentElement.getBoundingClientRect();
            const circleRect = activeCircle.getBoundingClientRect();
            const offset = circleRect.left - trackRect.left - (trackRect.width / 2 - circleRect.width / 2);
            track.scrollBy({ left: offset, behavior: 'smooth' });
        }
    },

    // Smooth-scroll the carousel so the card for the given exercise index is centered.
    scrollToExerciseCard(exerciseIndex) {
        const carousel = document.getElementById('carousel');
        if (!carousel) return;
        const cards = carousel.querySelectorAll('.workout-card[data-exercise-id]');
        // Cards array: [...exerciseCards, completeCard]
        // Exercise at index `exerciseIndex` is at position exerciseIndex in the carousel
        const targetCard = cards[exerciseIndex];
        if (!targetCard) return;
        const cardLeft = targetCard.offsetLeft;
        const cardWidth = targetCard.offsetWidth;
        const scrollLeft = cardLeft - (carousel.clientWidth - cardWidth) / 2;
        carousel.scrollTo({ left: scrollLeft, behavior: 'smooth' });
    },

    // ===== Exercise Track Indicator ends =====

    // Full interactive reordering modal: lists every exercise in the current
    // workout as a draggable row with up/down move controls. Smooth position
    // adjustments with live renumbering; the list is committed on save.
    showReorderExercisesModal(app, session, sessionId) {
        const exercises = session.exercises || [];
        if (exercises.length === 0) return;

        // Close any existing reorder sheet
        if (this._reorderSheet) {
            this._reorderSheet.remove();
            this._reorderSheet = null;
        }

        const sheet = document.createElement('div');
        sheet.id = 'exerciseReorderSheet';
        sheet.className = 'drum-sheet fixed inset-0 z-[70] pointer-events-auto';
        sheet.innerHTML = `
            <div class="drum-sheet-backdrop absolute inset-0 bg-black/40 dark:bg-black/60" data-action="reorder-close"></div>
            <div class="drum-sheet-panel absolute bottom-0 left-0 right-0 bg-white text-zinc-900 dark:bg-zinc-900 dark:text-zinc-100 rounded-t-2xl border-t border-zinc-200 dark:border-white/10 flex flex-col drum-sheet-safe" role="dialog" aria-modal="true" aria-labelledby="reorder-title">
                <div class="w-10 h-1 rounded-full bg-zinc-300 dark:bg-white/20 mx-auto drum-sheet-handle flex-shrink-0"></div>
                <div class="flex items-center justify-between gap-3 px-4 pt-1 pb-2 flex-shrink-0">
                    <div class="min-w-0">
                        <div class="text-[11px] uppercase tracking-wider text-zinc-500 dark:text-zinc-400 font-semibold">Порядок упражнений</div>
                        <div id="reorder-title" class="text-base font-bold">Перетащите или используйте кнопки</div>
                    </div>
                    <button type="button" data-action="reorder-close" class="w-8 h-8 rounded-xl bg-zinc-100 text-zinc-500 dark:bg-white/5 dark:text-zinc-400 text-sm flex-shrink-0">✕</button>
                </div>

                <div class="px-4 pb-4 overflow-y-auto" id="reorder-list">
                    <div class="space-y-1.5" id="reorder-items">
                        ${exercises.map((ex, i) => this.renderReorderItem(ex, i, exercises.length)).join('')}
                    </div>
                </div>

                <div class="px-4 pb-4 pt-2 flex gap-2 border-t border-zinc-200 dark:border-white/10 flex-shrink-0">
                    <button type="button" data-action="reorder-reset"
                            class="flex-1 py-3 rounded-2xl glass text-sm font-semibold">Сбросить</button>
                    <button type="button" data-action="reorder-save"
                            class="flex-1 py-3 rounded-2xl bg-lime-500 text-zinc-950 font-bold text-sm shadow-md">Готово</button>
                </div>
            </div>
        `;

        const onKeydown = (e) => {
            if (e.key === 'Escape') close();
        };
        const bodyWasLocked = document.body.classList.contains('overflow-hidden');
        let closed = false;
        const close = () => {
            if (closed) return;
            closed = true;
            document.removeEventListener('keydown', onKeydown);
            if (this._drumKeydown) {
                document.removeEventListener('keydown', this._drumKeydown);
                this._drumKeydown = null;
            }
            if (!bodyWasLocked) document.body.classList.remove('overflow-hidden');
            sheet.remove();
            this._reorderSheet = null;
        };

        // Escape to close
        sheet.addEventListener('click', (e) => {
            const action = e.target.closest('[data-action]')?.dataset.action;
            if (action === 'reorder-close') {
                close();
                return;
            }
        });

        // Move up/down buttons (per-item)
        const listContainer = sheet.querySelector('#reorder-items');

        const updateMoveButtonStates = () => {
            const allItems = listContainer.querySelectorAll('[data-ex-id]');
            allItems.forEach((it, i) => {
                const isFirst = i === 0;
                const isLast = i === allItems.length - 1;
                it.querySelectorAll('[data-action="reorder-item-move"]').forEach(b => {
                    const dir = b.dataset.direction;
                    const disabled = (dir === 'up' && isFirst) || (dir === 'down' && isLast);
                    b.disabled = disabled;
                    if (disabled) {
                        b.classList.add('text-surface-300', 'dark:text-surface-600', 'cursor-not-allowed');
                        b.classList.remove('text-surface-600', 'dark:text-surface-300', 'hover:text-surface-900', 'dark:hover:text-surface-100');
                    } else {
                        b.classList.remove('text-surface-300', 'dark:text-surface-600', 'cursor-not-allowed');
                        b.classList.add('text-surface-600', 'dark:text-surface-300', 'hover:text-surface-900', 'dark:hover:text-surface-100');
                    }
                });
            });
        };

        listContainer.addEventListener('click', (e) => {
            const btn = e.target.closest('[data-action="reorder-item-move"]');
            if (!btn) return;
            const direction = btn.dataset.direction;
            const item = btn.closest('[data-ex-id]');
            const items = Array.from(listContainer.querySelectorAll('[data-ex-id]'));
            const idx = items.indexOf(item);
            const targetIdx = direction === 'up' ? idx - 1 : idx + 1;
            if (targetIdx < 0 || targetIdx >= items.length) return;

            item.classList.add('scale-[1.02]', 'bg-primary-50/50', 'dark:bg-primary-900/20', 'transition-all', 'duration-300');
            const targetItem = items[targetIdx];
            targetItem.classList.add('transition-all', 'duration-300');

            if (direction === 'up') {
                targetItem.before(item);
            } else {
                targetItem.after(item);
            }

            requestAnimationFrame(() => {
                renumberItems();
                updateMoveButtonStates();
                setTimeout(() => {
                    item.classList.remove('scale-[1.02]', 'bg-primary-50/50', 'dark:bg-primary-900/20');
                    targetItem.classList.remove('transition-all', 'duration-300');
                }, 400);
            });
        });

        // Drag-and-drop reordering — disabled on touch devices where it is
        // unreliable on mobile WebKit; button controls remain available.
        const isTouch = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
        let dragSrcEl = null;
        if (!isTouch) {
            listContainer.addEventListener('dragstart', (e) => {
                const item = e.target.closest('[data-ex-id]');
                if (!item) return;
                dragSrcEl = item;
                item.classList.add('opacity-40');
                e.dataTransfer.effectAllowed = 'move';
            });
            listContainer.addEventListener('dragover', (e) => {
                e.preventDefault();
                const afterElement = getDragAfter(listContainer, e.clientY);
                const draggable = document.querySelector('.drag-over');
                if (draggable) draggable.classList.remove('drag-over');
                if (afterElement) {
                    afterElement.before(dragSrcEl);
                } else {
                    listContainer.appendChild(dragSrcEl);
                }
            });
            listContainer.addEventListener('dragend', (e) => {
                if (dragSrcEl) dragSrcEl.classList.remove('opacity-40');
                dragSrcEl = null;
                const overItems = listContainer.querySelectorAll('.drag-over');
                overItems.forEach(i => i.classList.remove('drag-over'));
                renumberItems();
                updateMoveButtonStates();
            });
        }

        const getDragAfter = (container, y) => {
            const draggableElements = container.querySelectorAll('[data-ex-id]:not(.drag-over)');
            let closest = null;
            let closestOffset = null;
            const after = [...draggableElements].find(el => {
                const box = el.getBoundingClientRect();
                const offset = y - box.top - box.height / 2;
                if (offset < 0 && (closestOffset === null || offset > closestOffset)) {
                    closestOffset = offset;
                    closest = el;
                }
                return closest !== null;
            });
            return after || null;
        };

        const renumberItems = () => {
            listContainer.querySelectorAll('[data-ex-id]').forEach((item, i) => {
                const numEl = item.querySelector('.reorder-item-num');
                if (numEl) numEl.textContent = i + 1;
            });
        };

        // Save button — persist new order and re-render
        sheet.querySelector('[data-action="reorder-save"]')?.addEventListener('click', async () => {
            const orderedIds = [...listContainer.querySelectorAll('[data-ex-id]')].map(el => parseInt(el.dataset.exId));
            const orderedExercises = orderedIds.map((id, i) => {
                const ex = exercises.find(e => e.id === id);
                return { ...ex, order: i };
            });

            // Optimistically update the session and re-render immediately
            session.exercises = orderedExercises;
            this.exercisesModified = true;

            const isLocal = this.isLocalSession(session);
            const token = app?.state?.tokens?.access;

            if (isLocal) {
                this.persistLocalSession(session);
                close();
                await this.renderWorkoutScreen(app.elements.pageContent, app, sessionId);
                return;
            }

            close();

            try {
                await app.ensureFreshToken();
                await API.patch(`/workouts/sessions/${sessionId}`, {
                    exercises: orderedExercises.map((ex, i) => ({ id: ex.id, order: i }))
                }, token);
                await this.renderWorkoutScreen(app.elements.pageContent, app, sessionId);
            } catch (err) {
                app.showToast(err.message || 'Ошибка изменения порядка', 'error');
                // Revert on error
                session.exercises = exercises;
                await this.renderWorkoutScreen(app.elements.pageContent, app, sessionId);
            }
        });

        // Reset button — restore original order
        sheet.querySelector('[data-action="reorder-reset"]')?.addEventListener('click', () => {
            listContainer.innerHTML = exercises.map((ex, i) => this.renderReorderItem(ex, i, exercises.length)).join('');
            renumberItems();
            updateMoveButtonStates();
        });

        document.addEventListener('keydown', onKeydown);
        (document.getElementById('modals') || document.body).appendChild(sheet);
        document.body.classList.add('overflow-hidden');
        this._reorderSheet = sheet;
    },

    // Render a single draggable exercise item row in the reorder modal.
    renderReorderItem(ex, index, total) {
        const isFirst = index === 0;
        const isLast = index === total - 1;
        const sets = ex.sets || [];
        const completed = sets.filter(s => s.is_completed).length;
        const isComplete = sets.length > 0 && completed === sets.length;
        const statusColor = isComplete ? 'text-lime-600 dark:text-lime-400'
            : sets.length > 0 ? 'text-amber-500 dark:text-amber-400'
            : 'text-surface-400 dark:text-surface-500';
        const statusDot = isComplete ? '●' : sets.some(s => s.is_completed) ? '●' : '○';

        return `
            <div class="reorder-item flex items-center gap-2 p-2.5 glass rounded-xl" data-ex-id="${ex.id}">
                <div class="reorder-drag-handle flex-shrink-0" title="Перетащить">
                    <svg class="w-3.5 h-3.5 text-surface-400 dark:text-surface-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M7 3v2m0 4v2m0 4v2m0 4v2M13 3v2m0 4v2m0 4v2m0 4v2"/>
                    </svg>
                </div>
                <span class="reorder-item-num w-6 text-center text-xs font-bold text-surface-500 dark:text-surface-400 flex-shrink-0">${index + 1}</span>
                <div class="flex-1 min-w-0 mr-3">
                    <span class="font-medium text-sm text-surface-900 dark:text-surface-100 truncate">${this.escapeHtml(ex.name)}</span>
                    <span class="ml-1 text-xs ${statusColor}">${statusDot} ${completed}/${sets.length} подх.</span>
                </div>
                <div class="reorder-move-btns flex flex-col gap-1 flex-shrink-0">
                    <button type="button" data-action="reorder-item-move" data-direction="up"
                            class="w-10 h-10 min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl ${isFirst ? 'text-surface-300 dark:text-surface-600 cursor-not-allowed' : 'text-surface-600 dark:text-surface-300 hover:text-surface-900 dark:hover:text-surface-100'}"
                            ${isFirst ? 'disabled' : ''}>
                        <svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 15l7-7 7 7"/>
                        </svg>
                    </button>
                    <button type="button" data-action="reorder-item-move" data-direction="down"
                            class="w-10 h-10 min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl ${isLast ? 'text-surface-300 dark:text-surface-600 cursor-not-allowed' : 'text-surface-600 dark:text-surface-300 hover:text-surface-900 dark:hover:text-surface-100'}"
                            ${isLast ? 'disabled' : ''}>
                        <svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 9l-7 7-7-7"/>
                        </svg>
                    </button>
                </div>
            </div>
        `;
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

        // Refresh exercise track circles after a set toggle
        this.updateExerciseTrack(session);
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

    // Scrolls forward only when the toggled set finished the whole exercise.
    // Completion is re-checked when the timer fires, so a reverted patch or a
    // quick uncheck cancels the move, and a re-rendered card is skipped.
    scheduleCarouselAdvance(session, row) {
        const card = row?.closest('[data-exercise-id]');
        if (!card) return;
        const exerciseId = card.dataset.exerciseId;
        setTimeout(() => {
            if (!card.isConnected) return;
            if (!this.isExerciseComplete(session, exerciseId)) return;
            this.advanceCarousel(card);
        }, SET_ADVANCE_DELAY_MS);
    },

    bindWorkoutScreenEvents(container, app, session) {
        if (!container) {
            console.warn('[Workouts] bindWorkoutScreenEvents: container is null/undefined');
            return;
        }
        // Remove any existing delegated listeners to prevent duplicates on re-render
        container.removeEventListener('click', this._boundWorkoutClickHandler);
        container.removeEventListener('input', this._boundWorkoutInputHandler);
        container.removeEventListener('change', this._boundWorkoutChangeHandler);
        // Remove previous set delete handler to prevent duplicate modals on click
        container.removeEventListener('click', this._boundSetDeleteHandler);

        // Store bound handlers for cleanup
        this._boundWorkoutClickHandler = this._handleWorkoutClick.bind(this);
        this._boundWorkoutInputHandler = this._handleWorkoutInput.bind(this);
        this._boundWorkoutChangeHandler = this._handleWorkoutChange.bind(this);

        container.addEventListener('click', this._boundWorkoutClickHandler);
        container.addEventListener('input', this._boundWorkoutInputHandler);
        container.addEventListener('change', this._boundWorkoutChangeHandler);

        console.log('[Workouts] bindWorkoutScreenEvents called, container:', container.tagName, container.id);
        const isLocal = this.isLocalSession(session);
        const sessionId = isLocal ? session.key : session.id;
        const token = app.state.tokens.access;

        // Exercise track circle click handlers
        container.querySelectorAll('[data-exercise-index]').forEach(circle => {
            circle.addEventListener('click', () => {
                console.log('[Workouts] Exercise track circle clicked:', circle.dataset.exerciseIndex);
                const index = parseInt(circle.dataset.exerciseIndex);
                this.scrollToExerciseCard(index);
            });
        });

        // "+" circle (add exercise from track)
        container.querySelector('[data-action="add-exercise-from-track"]')?.addEventListener('click', async (e) => {
            console.log('[Workouts] Add exercise from track clicked');
            e.stopPropagation();
            e.preventDefault();
            await this.showAddExerciseModal(app, session, sessionId);
        });

        // Re-hydrate AI analysis badges on carousel scroll so they persist
        // reliably across scroll events and any deferred DOM mutations.
        const carouselEl = container.querySelector('#carousel');
        if (carouselEl && !carouselEl._aiBadgeScrollBound) {
            let aiScrollT = null;
            carouselEl._aiBadgeScrollBound = true;
            carouselEl.addEventListener('scroll', () => {
                if (this.aiPlan) {
                    if (aiScrollT) clearTimeout(aiScrollT);
                    aiScrollT = setTimeout(() => {
                        this.updateAiPlanBadges(container);
                        aiScrollT = null;
                    }, 150);
                }
            }, { passive: true });
        }

        // Bind per-row event handlers (toggle completion, drum picker, persistence)
        container.querySelectorAll('[data-set-id]').forEach(rowEl => {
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
                    rest_seconds: cardio ? null : (lastSet.rest_seconds || 90),
                    is_completed: false,
                };
                exercise.sets = [...(exercise.sets || []), newSet];

                if (isLocal) {
                    this.persistLocalSession(session);
                    const inserted = this.insertSetRow(container, exId, newSet, exercise);
                    if (!inserted) {
                        await this.renderWorkoutScreen(container, app, sessionId);
                    }
                    this.updateAiPlanBadges(container);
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
                this.updateAiPlanBadges(container);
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


            // If the removed set owns the running rest timer, stop it before the
            // set disappears from the session — otherwise the timer keeps ticking
            // against a row that no longer exists.
            if (this.activeRestForSetId === removedSet.id) {
                this.dismissRestTimer();
            }

            // Remove from state immediately
            exercise.sets = exercise.sets.filter((s, i) => i !== setIndex);
            exercise.sets.forEach((s, i) => { s.set_number = i + 1; });
            this.exercisesModified = true;

            // Remove DOM row immediately (with CSS transition fallback)
            const row = card.querySelector(`[data-set-id="${removedSet.id}"]`);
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
            // Re-hydrate AI analysis badges after the DOM mutation
            this.updateAiPlanBadges(container);

            // Persist/deletion via API — fire and forget, ignore "not found"
            if (isLocal) {
                this.persistLocalSession(session);
                this.recordLocalSetPatch(session.key, removedSet.id, { _deleted: true });
            } else if (token && this.isRealSetId(removedSet.id)) {
                API.delete(`/workouts/sets/${removedSet.id}`, token)
                    .catch(err => {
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
        const autoBtn = e.target.closest('[data-action="toggle-rest-auto"]');
        if (autoBtn) {
            e.stopPropagation();
            const exIdNum = parseInt(autoBtn.dataset.exId);
            const isOn = autoBtn.getAttribute('aria-pressed') === 'true';
            autoBtn.setAttribute('aria-pressed', String(!isOn));
            if (this.restAutoStart) this.restAutoStart.set(exIdNum, !isOn);
            return;
        }

        const modeBtn = e.target.closest('[data-action="rest-timer-mode"]');
        if (modeBtn) {
            e.stopPropagation();
            const mode = modeBtn.dataset.mode;
            this.saveRestTimerMode(mode);
            this.updateAllTimerControlsUI();
            return;
        }

        const adjustBtn = e.target.closest('[data-action="rest-timer-adjust"]');
        if (adjustBtn) {
            e.stopPropagation();
            const step = parseInt(adjustBtn.dataset.step, 10);
            if (!isNaN(step)) {
                const current = this.restTimerPresetSeconds || this.getStoredRestTimerPreset();
                const next = Math.min(600, Math.max(15, current + step));
                this.updateTimerDuration(next);
            }
            return;
        }

        const presetBtn = e.target.closest('[data-action="rest-timer-preset"]');
        if (presetBtn) {
            e.stopPropagation();
            const seconds = parseInt(presetBtn.dataset.preset, 10);
            if (!isNaN(seconds)) {
                this.updateTimerDuration(seconds);
                this.updateAllTimerControlsUI();
            }
            return;
        }

        const dismissBtn = e.target.closest('[data-action="dismiss-rest-timer"]');
        if (dismissBtn) {
            e.stopPropagation();
            this.stopAndSaveRestTimer(null);
            return;
        }

        const startTimerBtn = e.target.closest('[data-action="start-rest-timer"]');
        if (startTimerBtn) {
            e.stopPropagation();
            const exId = startTimerBtn.dataset.exId;
            const exercise = this.currentSession?.exercises?.find(ex => String(ex.id) === String(exId));
            if (exercise) {
                this.startRestTimer(null, exercise, this.currentSession);
            }
            return;
        }
    },

    // Handles the custom rest-duration field: typing only syncs the chips, the
    // value is committed on change/blur so a partially typed number never
    // becomes the preset.
    _handleWorkoutInput(e) {
        const customInput = e.target.closest('[data-action="rest-timer-custom"]');
        if (customInput) {
            this.syncRestTimerPresetChips(customInput);
        }
    },

    _handleWorkoutChange(e) {
        const customInput = e.target.closest('[data-action="rest-timer-custom"]');
        if (!customInput) return;
        const seconds = parseInt(customInput.value, 10);
        if (isNaN(seconds) || seconds < 1) return;
        const next = Math.min(600, Math.max(15, seconds));
        this.updateTimerDuration(next);
        this.updateAllTimerControlsUI();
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

        const toggle = row.querySelector('[data-action="toggle-set"]');
        if (toggle?.dataset.completed === 'true') {
            app?.showToast(SET_LOCKED_MESSAGE, 'info');
            return;
        }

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
                    <div class="flex flex-wrap gap-2">
                        ${DRUM_PRESETS.map(delta => `
                            <button type="button" data-preset="${delta}" class="drum-preset-btn flex-1 min-w-0 whitespace-nowrap py-2 rounded-xl bg-zinc-100 border border-zinc-200 text-zinc-700 dark:bg-white/5 dark:border-white/10 dark:text-zinc-200 text-sm font-semibold btn-press">
                                +${String(delta).replace('.', ',')} кг
                            </button>
                        `).join('')}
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

        const onKeydown = (e) => {
            if (e.key === 'Escape') close();
        };

        const close = () => {
            if (DRUM_KEYDOWN_HANDLER) document.removeEventListener('keydown', DRUM_KEYDOWN_HANDLER);
            DRUM_KEYDOWN_HANDLER = null;
            input.classList.remove('drum-source-active');
            modal.remove();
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

        const syncFromDrums = () => {
            weightTenths = drumClampTenths(getIndex(wholeDrum) * 10 + getIndex(tenthsDrum));
            reps = getIndex(repsDrum) + 1;
            return weightTenths;
        };

        const onScroll = (drum) => {
            if (drum._drumRaf) return;
            drum._drumRaf = requestAnimationFrame(() => {
                drum._drumRaf = null;
                refreshDrum(drum);
                syncFromDrums();
            });
        };

        [wholeDrum, tenthsDrum, repsDrum].forEach(drum => {
            if (!drum) return;
            drum.addEventListener('scroll', () => onScroll(drum), { passive: true });
        });

        // Presets move the weight in tenths, carrying into the next whole kg
        // automatically (e.g. 9.7 + 5 -> 14.7).
        const applyPreset = (delta) => {
            const nextTenths = drumClampTenths(weightTenths + drumWeightToTenths(delta));
            scrollToIndex(wholeDrum, drumWholeFromTenths(nextTenths));
            scrollToIndex(tenthsDrum, drumTenthsFromTenths(nextTenths));
            syncFromDrums();
        };

        const save = async () => {
            syncFromDrums();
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
            if (preset) applyPreset(parseFloat(preset));
        });
        DRUM_KEYDOWN_HANDLER = onKeydown;
        document.addEventListener('keydown', onKeydown);

        (document.getElementById('modals') || document.body).appendChild(modal);
        input.classList.add('drum-source-active');

        // Position drums on the current values without animation, then paint.
        // Double rAF so the sheet has been laid out before clientHeight is read.
        requestAnimationFrame(() => requestAnimationFrame(() => {
            const startTenths = drumWeightToTenths(startWeight);
            scrollToIndex(wholeDrum, drumWholeFromTenths(startTenths), false);
            scrollToIndex(tenthsDrum, drumTenthsFromTenths(startTenths), false);
            scrollToIndex(repsDrum, startReps - 1, false);
            [wholeDrum, tenthsDrum, repsDrum].forEach(refreshDrum);
            syncFromDrums();
        }));
    },

    // Remove the drum picker's global keydown listener on teardown.
    cleanupDrumPicker() {
        if (DRUM_KEYDOWN_HANDLER) {
            document.removeEventListener('keydown', DRUM_KEYDOWN_HANDLER);
            DRUM_KEYDOWN_HANDLER = null;
        }
    },
};
